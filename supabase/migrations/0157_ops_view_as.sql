-- 0157: AMBIT-OPS "View as contractor" for screen-share calls.
--  * Admin > AMBIT-OPS > "View as contractor": if the workspace is an AMBIT demo, or its owner has "Let AMBIT help"
--    on, it opens right away. Otherwise a pop-up on the contractor's screen asks "Jeremiah from AMBIT wants to join".
--    The owner or office manager taps Allow, and the AMBIT admin works in the workspace (as the owner sees it) until
--    either of them ends it (at most 12 hours). Asking, allowing, saying not now and ending all show in the owner's
--    log (Settings > Let AMBIT help).
--  * Live: while people are in the same workspace, each screen updates within a few seconds when someone else changes
--    something, and shows who else is in it and which page they're on.
-- Run BEFORE the 1205f update goes live. Safe to run again.

-- ---------------------------------------------------------------- join requests (one per "View as contractor")
create table if not exists public.ops_join_requests (
  id               bigint generated always as identity primary key,
  company_id       uuid not null references public.companies(id) on delete cascade,
  staff_id         uuid not null references public.profiles(id) on delete cascade,
  staff_name       text,
  status           text not null default 'asked' check (status in ('asked', 'allowed', 'declined', 'ended')),
  asked_at         timestamptz not null default now(),
  decided_at       timestamptz,
  decided_by       uuid references public.profiles(id) on delete set null,
  decided_by_name  text,
  ended_at         timestamptz,
  ended_by_name    text
);
create index if not exists ops_join_requests_company_idx on public.ops_join_requests (company_id, status);
create index if not exists ops_join_requests_staff_idx on public.ops_join_requests (staff_id, status);
alter table public.ops_join_requests enable row level security;
-- No policies: only the functions below read or change it.

-- Who's in a workspace right now, and on which page (a heartbeat every few seconds while it's open).
create table if not exists public.ops_here (
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text,
  ambit       boolean not null default false,
  path        text,
  last_seen   timestamptz not null default now(),
  primary key (profile_id, company_id)
);
alter table public.ops_here enable row level security;

-- When anything in a workspace last changed, and by whom (so the other screens know to update).
create table if not exists public.ops_live (
  company_id       uuid primary key references public.companies(id) on delete cascade,
  changed_at       timestamptz not null default now(),
  changed_by       uuid,
  changed_by_name  text
);
alter table public.ops_live enable row level security;

-- ---------------------------------------------------------------- the workspace an admin may be in
-- An admin is in a contractor's workspace when it's a demo, the owner turned on "Let AMBIT help", or (0157) the
-- owner or office manager allowed this admin to join (for up to 12 hours, until either of them ends it).
create or replace function public.ops_company()
returns uuid
language sql stable security definer set search_path = public as $fn$
  select case
           when p.role = 'customer' and p.ops_role is not null then
             (select c.id from public.companies c where c.id = p.company_id and c.ops_enabled)
           when p.role in ('employee', 'admin') and p.ops_workspace is not null then
             (select c.id from public.companies c
               where c.id = p.ops_workspace and c.ops_enabled
                 and (c.ops_demo or coalesce(c.ops_support_until, '-infinity'::timestamptz) > now()
                      or exists (select 1 from public.ops_join_requests j
                                  where j.company_id = c.id and j.staff_id = p.id and j.status = 'allowed'
                                    and j.decided_at > now() - interval '12 hours')))
         end
    from public.profiles p
   where p.id = auth.uid() and p.status = 'active'
$fn$;

-- Opening a workspace (Open / Leave on the admin screens). Leaving, or switching, ends any call this admin was on.
create or replace function public.ops_open_workspace(p_company uuid)
returns void
language plpgsql security definer set search_path = public as $fn$
declare
  c      public.companies;
  v_live boolean;
begin
  if not public.is_admin() then raise exception 'Only AMBIT admins can open a contractor''s workspace.'; end if;
  -- 0157: a call this admin joined somewhere else is over (and the owner's log says so).
  insert into public.ops_support_log (company_id, staff_id, staff_name, action)
  select j.company_id, auth.uid(), public.my_name(), 'ended call: ' || coalesce(j.staff_name, 'AMBIT')
    from public.ops_join_requests j
   where j.staff_id = auth.uid() and j.status = 'allowed' and j.company_id is distinct from p_company
     and j.decided_at > now() - interval '12 hours';
  update public.ops_join_requests
     set status = 'ended', ended_at = now(), ended_by_name = public.my_name()
   where staff_id = auth.uid() and status = 'allowed' and company_id is distinct from p_company;
  if p_company is null then
    update public.profiles set ops_workspace = null where id = auth.uid();
    return;
  end if;
  select * into c from public.companies where id = p_company;
  if c.id is null or not c.ops_enabled then raise exception 'That contractor doesn''t have AMBIT-OPS turned on.'; end if;
  v_live := exists (select 1 from public.ops_join_requests j
                     where j.company_id = c.id and j.staff_id = auth.uid() and j.status = 'allowed'
                       and j.decided_at > now() - interval '12 hours');
  if not c.ops_demo and coalesce(c.ops_support_until, '-infinity'::timestamptz) <= now() and not v_live then
    raise exception 'The owner hasn''t turned on "Let AMBIT help" for %. Use View as contractor to ask them on your call.', c.name;
  end if;
  update public.profiles set ops_workspace = p_company where id = auth.uid();
  if not c.ops_demo then
    insert into public.ops_support_log (company_id, staff_id, staff_name, action) values (p_company, auth.uid(), public.my_name(), 'opened');
  end if;
end $fn$;

-- ---------------------------------------------------------------- View as contractor (the admin's button)
-- Returns {state: 'open'} when the admin can go straight in (and puts them in), or {state: 'asked', id} when the
-- contractor has to allow it first (a request they see as a pop-up for the next 10 minutes).
create or replace function public.ops_view_as(p_company uuid)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  c      public.companies;
  v_id   bigint;
begin
  if not public.is_admin() then raise exception 'Only AMBIT admins can view a contractor''s workspace.'; end if;
  select * into c from public.companies where id = p_company;
  if c.id is null or not c.ops_enabled then raise exception 'That contractor doesn''t have AMBIT-OPS turned on.'; end if;
  if c.ops_demo or coalesce(c.ops_support_until, '-infinity'::timestamptz) > now()
     or exists (select 1 from public.ops_join_requests j
                 where j.company_id = c.id and j.staff_id = auth.uid() and j.status = 'allowed'
                   and j.decided_at > now() - interval '12 hours') then
    perform public.ops_open_workspace(p_company);
    return jsonb_build_object('state', 'open');
  end if;
  select id into v_id from public.ops_join_requests
   where company_id = c.id and staff_id = auth.uid() and status = 'asked' and asked_at > now() - interval '10 minutes'
   order by id desc limit 1;
  if v_id is null then
    insert into public.ops_join_requests (company_id, staff_id, staff_name)
    values (c.id, auth.uid(), coalesce(public.my_name(), 'AMBIT'))
    returning id into v_id;
    insert into public.ops_support_log (company_id, staff_id, staff_name, action) values (c.id, auth.uid(), public.my_name(), 'asked to join');
  end if;
  return jsonb_build_object('state', 'asked', 'id', v_id, 'company', c.name);
end $fn$;

-- The admin's waiting screen: asked, allowed, declined, ended, or expired (no answer in 10 minutes).
create or replace function public.ops_join_check(p_id bigint)
returns jsonb
language sql stable security definer set search_path = public as $fn$
  select jsonb_build_object(
           'status', case when j.status = 'asked' and j.asked_at <= now() - interval '10 minutes' then 'expired' else j.status end,
           'company_id', j.company_id,
           'company', (select coalesce(nullif(c.ops_settings ->> 'display_name', ''), c.name) from public.companies c where c.id = j.company_id),
           'by', j.decided_by_name)
    from public.ops_join_requests j
   where j.id = p_id and j.staff_id = auth.uid() and public.is_admin()
$fn$;

-- The contractor's pop-up: the owner or office manager allows it (or says not now).
create or replace function public.ops_join_answer(p_id bigint, p_allow boolean)
returns void
language plpgsql security definer set search_path = public as $fn$
declare
  j      public.ops_join_requests;
  v_me   text := coalesce(public.my_name(), 'The contractor');
begin
  select * into j from public.ops_join_requests where id = p_id for update;
  if j.id is null then raise exception 'That request is gone.'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'customer')
     or public.ops_company() is distinct from j.company_id or not public.ops_is('owner', 'office') then
    raise exception 'Only the owner or office manager can let AMBIT in.';
  end if;
  if j.status <> 'asked' or j.asked_at <= now() - interval '10 minutes' then
    raise exception 'That request ran out. Ask AMBIT to tap View as contractor again.';
  end if;
  update public.ops_join_requests
     set status = case when p_allow then 'allowed' else 'declined' end,
         decided_at = now(), decided_by = auth.uid(), decided_by_name = v_me
   where id = p_id;
  insert into public.ops_support_log (company_id, staff_id, staff_name, action)
  values (j.company_id, auth.uid(), v_me, case when p_allow then 'allowed call: ' else 'declined call: ' end || coalesce(j.staff_name, 'AMBIT'));
end $fn$;

-- End a call: the AMBIT admin (their own) or the contractor's owner / office manager (any call in their workspace).
create or replace function public.ops_join_end(p_id bigint)
returns void
language plpgsql security definer set search_path = public as $fn$
declare
  j     public.ops_join_requests;
  v_me  text := coalesce(public.my_name(), 'Someone');
begin
  select * into j from public.ops_join_requests where id = p_id for update;
  if j.id is null or j.status <> 'allowed' then return; end if;
  if not (j.staff_id = auth.uid()
          or (exists (select 1 from public.profiles where id = auth.uid() and role = 'customer')
              and public.ops_company() = j.company_id and public.ops_is('owner', 'office'))) then
    raise exception 'You can''t end this visit.';
  end if;
  update public.ops_join_requests set status = 'ended', ended_at = now(), ended_by_name = v_me where id = p_id;
  -- Their screen goes back to AMBIT (unless the owner also has "Let AMBIT help" on).
  update public.profiles p set ops_workspace = null
   where p.id = j.staff_id and p.ops_workspace = j.company_id
     and not exists (select 1 from public.companies c where c.id = j.company_id
                      and (c.ops_demo or coalesce(c.ops_support_until, '-infinity'::timestamptz) > now()));
  insert into public.ops_support_log (company_id, staff_id, staff_name, action)
  values (j.company_id, auth.uid(), v_me, 'ended call: ' || coalesce(j.staff_name, 'AMBIT'));
end $fn$;

-- ---------------------------------------------------------------- live: who's here, and what changed
-- Called every few seconds by each open AMBIT-OPS screen: says "I'm here, on this page", and returns when the
-- workspace last changed (and by whom), who else is in it, the AMBIT visits, and (for the owner or office manager)
-- any AMBIT request waiting for an answer. {gone: true} when this person isn't in a workspace any more.
create or replace function public.ops_live_state(p_path text)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  me     public.profiles;
  v_co   uuid;
  v_amb  boolean;
  v_live public.ops_live;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then return null; end if;
  v_co := public.ops_company();
  if v_co is null then return jsonb_build_object('gone', true); end if;
  v_amb := me.role in ('admin', 'employee');
  insert into public.ops_here (profile_id, company_id, name, ambit, path, last_seen)
  values (me.id, v_co, coalesce(nullif(me.full_name, ''), split_part(me.email, '@', 1)), v_amb,
          case when coalesce(p_path, '') like '/ops%' then left(p_path, 200) end, now())
  on conflict (profile_id, company_id) do update
     set name = excluded.name, ambit = excluded.ambit, path = excluded.path, last_seen = now();
  select * into v_live from public.ops_live where company_id = v_co;
  return jsonb_build_object(
    'me', me.id,
    'changed_at', v_live.changed_at,
    'changed_by', v_live.changed_by,
    'changed_by_name', v_live.changed_by_name,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', h.profile_id, 'name', h.name, 'ambit', h.ambit, 'path', h.path) order by h.ambit desc, h.name)
                          from public.ops_here h
                         where h.company_id = v_co and h.profile_id <> me.id and h.last_seen > now() - interval '25 seconds'), '[]'::jsonb),
    'visits', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'name', j.staff_name, 'since', j.decided_at) order by j.id)
                          from public.ops_join_requests j
                         where j.company_id = v_co and j.status = 'allowed' and j.decided_at > now() - interval '12 hours'
                           and (not v_amb or j.staff_id = me.id)), '[]'::jsonb),
    'asking', case when not v_amb and public.ops_is('owner', 'office') then
                coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'name', j.staff_name, 'at', j.asked_at) order by j.id)
                            from public.ops_join_requests j
                           where j.company_id = v_co and j.status = 'asked' and j.asked_at > now() - interval '10 minutes'), '[]'::jsonb)
              else '[]'::jsonb end);
end $fn$;

-- Any change to a workspace's data marks it changed (once per transaction, so a big import costs one update).
create or replace function public.ops_live_touch()
returns trigger
language plpgsql security definer set search_path = public as $fn$
declare v_co uuid;
begin
  if tg_op = 'DELETE' then v_co := old.company_id; else v_co := new.company_id; end if;
  if v_co is null then return null; end if;
  insert into public.ops_live (company_id, changed_at, changed_by, changed_by_name)
  values (v_co, now(), auth.uid(), public.my_name())
  on conflict (company_id) do update
     set changed_at = excluded.changed_at, changed_by = excluded.changed_by, changed_by_name = excluded.changed_by_name
   where public.ops_live.changed_at < excluded.changed_at;
  return null;
exception when others then
  -- Live updates must never stop someone's work from saving.
  return null;
end $fn$;

do $fn$
declare v_t text;
begin
  for v_t in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.table_name like 'ops\_%' and c.column_name = 'company_id' and c.data_type = 'uuid'
       and c.table_name not in ('ops_board_comments', 'ops_board_posts', 'ops_presence', 'ops_support_log', 'ops_nda_signatures',
                                'ops_qbo_log', 'ops_counters', 'ops_here', 'ops_live', 'ops_join_requests')
  loop
    execute format('drop trigger if exists ops_live_touch on public.%I', v_t);
    execute format('create trigger ops_live_touch after insert or update or delete on public.%I for each row execute function public.ops_live_touch()', v_t);
  end loop;
end $fn$;

revoke all on function public.ops_view_as(uuid) from public, anon;
revoke all on function public.ops_join_check(bigint) from public, anon;
revoke all on function public.ops_join_answer(bigint, boolean) from public, anon;
revoke all on function public.ops_join_end(bigint) from public, anon;
revoke all on function public.ops_live_state(text) from public, anon;
revoke all on function public.ops_live_touch() from public, anon, authenticated;
grant execute on function public.ops_view_as(uuid) to authenticated;
grant execute on function public.ops_join_check(bigint) to authenticated;
grant execute on function public.ops_join_answer(bigint, boolean) to authenticated;
grant execute on function public.ops_join_end(bigint) to authenticated;
grant execute on function public.ops_live_state(text) to authenticated;

notify pgrst, 'reload schema';

-- Check: the new tables, and how many AMBIT-OPS tables now tell other screens when they change (about 45).
select (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('ops_join_requests', 'ops_here', 'ops_live')) as "New tables (3)",
       (select count(*) from pg_trigger where tgname = 'ops_live_touch') as "Tables with live updates";
