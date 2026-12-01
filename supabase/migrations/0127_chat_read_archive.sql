-- =====================================================================
-- AMBIT Intelligence update 0127 - Chat: completed orders archive, Mark as read
-- * When an order is completed, its chat is marked read for everyone and archived (it leaves Order boards and goes to
--   Archived). Reopening the order, or anyone posting in its chat, brings the chat back.
-- * Every order that's already completed gets the same now.
-- * Chat board: Mark as read (one conversation) and Mark all as read.
-- Run once in Supabase > SQL Editor, BEFORE pushing the code. Safe to run again.
-- =====================================================================

-- Mark read: one conversation, or (no channel) every conversation I'm in, up to its newest message.
create or replace function public.chat_mark_read(p_channel uuid default null) returns int
language sql security definer set search_path = public as $fn$
  with upd as (
    update public.chat_members m
       set last_read_id = greatest(m.last_read_id, coalesce((select max(x.id) from public.chat_messages x where x.channel_id = m.channel_id), 0))
     where m.user_id = auth.uid() and (p_channel is null or m.channel_id = p_channel)
    returning 1)
  select count(*)::int from upd
$fn$;
revoke all on function public.chat_mark_read(uuid) from public, anon;
grant execute on function public.chat_mark_read(uuid) to authenticated;

-- A completed order's chat: read for everyone, then archived. Reopened: back again.
create or replace function public.orders_chat_archive() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    update public.chat_members m
       set last_read_id = greatest(m.last_read_id, coalesce((select max(x.id) from public.chat_messages x where x.channel_id = m.channel_id), 0))
     where m.channel_id in (select c.id from public.chat_channels c where c.order_id = new.id and c.kind = 'order');
    update public.chat_channels set archived_at = coalesce(archived_at, now()) where order_id = new.id and kind = 'order';
  elsif old.status = 'completed' and new.status in ('new', 'processing') then
    update public.chat_channels set archived_at = null where order_id = new.id and kind = 'order';
  end if;
  return null;
exception when others then
  -- The chat must never stop an order from moving on.
  raise warning 'orders_chat_archive: %', sqlerrm;
  return null;
end $fn$;
-- Named to run after orders_handoff, so the "Picked up / Delivered" note is read too.
drop trigger if exists orders_zz_chat_archive on public.orders;
create trigger orders_zz_chat_archive after update of status on public.orders
  for each row execute function public.orders_chat_archive();

create or replace function public.chat_post(p_channel uuid, p_body text, p_parent bigint default null, p_files jsonb default '[]'::jsonb, p_mentions uuid[] default '{}', p_kind text default 'text')
returns bigint
language plpgsql security definer set search_path = public as $fn$
declare
  c public.chat_channels;
  v_id bigint;
  v_body text := left(coalesce(p_body, ''), 8000);
  v_files jsonb := case when jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end;
  v_m uuid[];
begin
  select * into c from public.chat_channels where id = p_channel;
  if c.id is null or not public.chat_can_see(p_channel) then raise exception 'Conversation not found.'; end if;
  -- 0127: a completed order's chat is archived; posting in it brings it back.
  if c.archived_at is not null and c.kind = 'order' then
    update public.chat_channels set archived_at = null where id = p_channel;
  elsif c.archived_at is not null then
    raise exception 'This channel is archived.';
  end if;
  if trim(v_body) = '' and jsonb_array_length(v_files) = 0 then raise exception 'Type a message.'; end if;
  if exists (select 1 from jsonb_array_elements(v_files) f where coalesce(f ->> 'path', '') not like p_channel::text || '/%') then
    raise exception 'One of the files isn''t from this conversation.';
  end if;
  if p_parent is not null and not exists (select 1 from public.chat_messages where id = p_parent and channel_id = p_channel and parent_id is null) then
    raise exception 'That thread isn''t in this conversation.';
  end if;
  -- Mentions: employees who can be in this conversation (private ones: only its people).
  select coalesce(array_agg(distinct p.id), '{}') into v_m from public.profiles p
   where p.id = any(coalesce(p_mentions, '{}')) and p.role in ('employee', 'admin') and p.status = 'active'
     and (c.kind in ('channel', 'order') and not c.private
          or exists (select 1 from public.chat_members m where m.channel_id = p_channel and m.user_id = p.id));
  insert into public.chat_messages (channel_id, user_id, parent_id, body, files, mentions, kind)
  values (p_channel, auth.uid(), p_parent, v_body, v_files, v_m, case when p_kind = 'ai' then 'ai' else 'text' end)
  returning id into v_id;
  update public.chat_channels set last_message_at = now() where id = p_channel;
  if p_parent is not null then
    update public.chat_messages set reply_count = reply_count + 1, last_reply_at = now() where id = p_parent;
  end if;
  -- Whoever posts (or is mentioned) on an open channel or an order board is in it from now on.
  if c.kind in ('channel', 'order') and not c.private then
    insert into public.chat_members (channel_id, user_id, last_read_id, notify)
    values (p_channel, auth.uid(), v_id, case when c.kind = 'channel' then 'mentions' else 'all' end) on conflict do nothing;
    insert into public.chat_members (channel_id, user_id, notify)
    select p_channel, x, case when c.kind = 'channel' then 'mentions' else 'all' end from unnest(v_m) x on conflict do nothing;
  end if;
  update public.chat_members set last_read_id = greatest(last_read_id, v_id) where channel_id = p_channel and user_id = auth.uid();
  return v_id;
end $fn$;


-- Orders already completed: their chats are read for everyone and archived.
update public.chat_members m
   set last_read_id = greatest(m.last_read_id, coalesce((select max(x.id) from public.chat_messages x where x.channel_id = m.channel_id), 0))
 where m.channel_id in (select c.id from public.chat_channels c join public.orders o on o.id = c.order_id
                         where c.kind = 'order' and o.status = 'completed' and c.archived_at is null);
update public.chat_channels c set archived_at = now()
  from public.orders o
 where o.id = c.order_id and c.kind = 'order' and o.status = 'completed' and c.archived_at is null;

select 'Chat read and archive ready' as "Check",
       (select count(*) from pg_proc where proname in ('chat_mark_read', 'orders_chat_archive')) as "Functions (2)",
       (select count(*) from public.chat_channels c join public.orders o on o.id = c.order_id
         where c.kind = 'order' and o.status = 'completed' and c.archived_at is null) as "Completed order chats still open (0)";
