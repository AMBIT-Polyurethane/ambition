-- =====================================================================
-- AMBIT Intelligence update 0124 - Paid orders skip the credit check
-- * An order marked "Customer has already paid" releases its own credit as soon as its Invoice # is entered:
--   it goes straight to "Released, needs a date" instead of waiting on the credit team. Marking a waiting order
--   (or one on credit hold) as paid releases it right then.
-- * The note in the order's chat says so: "Invoice # 17771 has been entered. The customer already paid, so credit was
--   released automatically. @Orders Group, it's ready to be scheduled whenever you are."
-- * The credit team can still put a paid order on hold by hand; the app won't undo that.
-- * This also carries update 0121's wording (Invoice # instead of Sales Order # in those chat notes), so 0121 doesn't
--   need to be run on its own.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create or replace function public.orders_paid_release() returns trigger
language plpgsql as $fn$
begin
  if new.pay_prepaid and new.ambit_po is not null and new.status not in ('cancelled', 'completed')
     and (coalesce(new.credit_status, 'pending') = 'pending'
          or (tg_op = 'UPDATE' and new.credit_status = 'hold' and not coalesce(old.pay_prepaid, false))) then
    new.credit_status := 'approved';
    new.credit_by_name := 'Automatic (already paid)';
    new.credit_at := now();
    new.credit_note := 'Released automatically: the customer already paid.';
    new.credit_auto_note := null;
  end if;
  return new;
end $fn$;
drop trigger if exists orders_paid_release on public.orders;
create trigger orders_paid_release before insert or update of pay_prepaid, ambit_po, credit_status, status on public.orders
  for each row execute function public.orders_paid_release();

-- The chat note when a paid order is released this way (the rest is update 0121's note, unchanged).
create or replace function public.order_handoff_note(o public.orders, p_old text) returns void
language plpgsql security definer set search_path = public as $fn$
declare
  v_chan uuid;
  v_msg bigint;
  v_people uuid[] := '{}';
  v_groups text[] := '{}';
  v_all uuid[] := '{}';
  v_text text;
  v_ask text;
  v_todo text;
  v_tags text;
  v_when text := case when o.scheduled_for is null then null
                      when o.scheduled_for = (now() at time zone 'America/Chicago')::date then 'today'
                      when o.scheduled_for = (now() at time zone 'America/Chicago')::date + 1 then 'tomorrow'
                      else to_char(o.scheduled_for, 'FMDay, Mon FMDD') end;
  v_ref text := 'ORD-' || o.order_no || ' ' || chr(183) || ' ' || coalesce(o.company_name, '');
  v_note text;
begin
  if o.stage = 'needs_po' and p_old is distinct from 'invoice_update' then
    v_groups := array['orders'];
    v_text := case when p_old = 'customer' then 'The customer approved this order.' else 'A new order just came in.' end;
    v_ask := 'when you get a chance, please add the Invoice # and prices.';
    v_todo := 'Add the Invoice # and prices';
  elsif o.stage = 'credit' then
    v_groups := array['credit'];
    v_text := case when p_old = 'invoice_update' then 'The invoice has been updated.'
                   when nullif(trim(o.invoice_no), '') is not null then 'Invoice # ' || trim(o.invoice_no) || ' has been entered.'
                   else 'The Invoice # has been entered.' end;
    v_ask := 'could you please check credit and release it when you have a moment?';
    v_todo := 'Check credit and release';
  elsif o.stage = 'schedule' then
    v_groups := array['orders'];
    if o.pay_prepaid and o.credit_by_name = 'Automatic (already paid)' and p_old is distinct from 'scheduled' then
      -- 0124: a paid order skips the credit check.
      v_text := case when p_old in ('credit', 'hold') then 'Marked as already paid, so credit was released automatically.'
                     when nullif(trim(o.invoice_no), '') is not null then 'Invoice # ' || trim(o.invoice_no) || ' has been entered. The customer already paid, so credit was released automatically.'
                     else 'The Invoice # has been entered. The customer already paid, so credit was released automatically.' end;
      v_ask := 'it''s ready to be scheduled whenever you are.';
      v_todo := 'Schedule it';
    elsif p_old in ('credit', 'hold') then
      v_text := 'Credit has been released.';
      v_ask := 'it''s ready to be scheduled whenever you are.';
      v_todo := 'Schedule it';
    else
      v_text := 'This order needs a new date.';
      v_ask := 'could you please pick a new one when you get a chance?';
      v_todo := 'Pick a new date';
    end if;
  elsif o.stage = 'hold' then
    v_groups := array['orders'];
    v_people := coalesce(array[o.sales_rep_id], '{}');
    v_note := rtrim(nullif(trim(o.credit_note), ''), '.!? ');
    v_text := 'This order is on credit hold' || coalesce(': ' || v_note, '') || '.';
    v_ask := 'could you please reach out to the customer?';
    v_todo := 'Talk to the customer';
  elsif o.stage = 'scheduled' and p_old is distinct from 'scheduled' then
    if o.delivery_method = 'dropship' then
      v_groups := array['orders'];
      v_text := 'This order ships from the supplier' || coalesce(case when v_when in ('today', 'tomorrow') then ' ' else ' on ' end || v_when, '') || '.';
      v_ask := 'could you please keep an eye on it and make sure it ships?';
      v_todo := 'Make sure it ships';
    else
      -- Only the warehouse manager at this order's location.
      v_people := array(select p.id from public.profiles p
                         where p.status = 'active' and p.role in ('employee', 'admin') and coalesce(p.demo, false) = false
                           and p.job_role = 'warehouse' and o.branch_id is not null and p.branch_id = o.branch_id);
      if coalesce(cardinality(v_people), 0) = 0 then v_groups := array['orders']; end if;
      if o.delivery_method = 'pickup' then
        v_text := 'Pickup is set' || coalesce(' for ' || v_when, '') || '.';
        v_ask := 'could you please have it ready and get the pickup slip signed?';
        v_todo := 'Have it ready and get the pickup slip signed';
      else
        v_text := 'Delivery is scheduled' || coalesce(' for ' || v_when, '') || '.';
        v_ask := 'could you please load it and get the delivery slip signed?';
        v_todo := 'Load it and get the delivery slip signed';
      end if;
    end if;
  elsif o.stage = 'invoice_update' then
    v_groups := array['orders'];
    v_text := 'This order was edited.';
    v_ask := 'could you please update the invoice when you get a chance?';
    v_todo := 'Update the invoice';
  elsif o.stage = 'completed' and p_old is distinct from 'invoice_update' then
    v_text := chr(10003) || ' ' || case o.delivery_method when 'pickup' then 'Picked up.' when 'dropship' then 'Shipped.' else 'Delivered.' end || ' Thanks for the teamwork, everyone!';
  elsif o.stage = 'cancelled' then
    v_note := rtrim(nullif(trim(o.cancel_reason), ''), '.!? ');
    v_text := 'This order was cancelled' || coalesce(': ' || v_note, '') || '.';
  else
    return;
  end if;

  -- A group nobody is in yet: tag @Admins instead, so the note never goes to no one.
  if cardinality(v_groups) > 0 and not exists (select 1 from unnest(v_groups) k where cardinality(public.chat_group_members(k)) > 0) then
    v_groups := array['admins'];
  end if;
  -- People tagged by name: real, active staff.
  select coalesce(array_agg(distinct p.id), '{}') into v_people from public.profiles p
   where p.id = any(coalesce(v_people, '{}')) and p.status = 'active' and p.role in ('employee', 'admin');
  -- The tags: each group once ("@Orders Group"), then each person.
  select string_agg(t, ' ') into v_tags from (
    select '@' || g.name as t from public.chat_groups g where g.key = any(v_groups)
    union all
    select '@' || coalesce(p.full_name, p.email) from public.profiles p where p.id = any(v_people) and p.id is distinct from auth.uid()
  ) x;
  -- Everyone notified: the people, and everyone in the groups, but not the person who just did it.
  select coalesce(array_agg(distinct u), '{}') into v_all from (
    select unnest(v_people) as u
    union all
    select unnest(public.chat_group_members(k)) from unnest(v_groups) k
  ) z where u is distinct from auth.uid();

  select id into v_chan from public.chat_channels where order_id = o.id;
  if v_chan is null then
    insert into public.chat_channels (kind, name, order_id, created_by)
    values ('order', v_ref, o.id, auth.uid()) on conflict (order_id) do nothing returning id into v_chan;
    if v_chan is null then select id into v_chan from public.chat_channels where order_id = o.id; end if;
  end if;
  if v_chan is null then return; end if;

  update public.chat_todos t set done_at = now()
   where t.done_at is null and t.source = 'handoff' and t.channel_id = v_chan;

  insert into public.chat_messages (channel_id, user_id, body, mentions, kind)
  values (v_chan, auth.uid(), v_text || case when v_tags is not null and v_ask is not null then ' ' || v_tags || ', ' || v_ask || ' Thank you!' else '' end, v_all, 'handoff')
  returning id into v_msg;
  update public.chat_channels set last_message_at = now() where id = v_chan;

  if coalesce(array_length(v_all, 1), 0) > 0 and v_todo is not null then
    insert into public.chat_members (channel_id, user_id, notify)
    select v_chan, x, 'all' from unnest(v_all) x on conflict do nothing;
    insert into public.chat_todos (user_id, text, channel_id, message_id, from_name, created_by, source)
    select x, left('ORD-' || o.order_no || ' ' || coalesce(o.company_name, '') || ': ' || v_todo, 200), v_chan, v_msg, 'AMBIT', auth.uid(), 'handoff'
      from unnest(v_all) x;
  end if;
end $fn$;
revoke all on function public.order_handoff_note(public.orders, text) from public, anon, authenticated;

-- Any paid order waiting on the credit check right now is released.
update public.orders set credit_status = credit_status
 where pay_prepaid and ambit_po is not null and status in ('new', 'processing') and coalesce(credit_status, 'pending') = 'pending';

notify pgrst, 'reload schema';

-- Check: should say 1 for each.
select 'Paid orders skip credit' as "Check", count(*) as "Count" from pg_trigger where tgname = 'orders_paid_release'
union all
select 'Chat note says so', count(*) from pg_proc where proname = 'order_handoff_note' and prosrc like '%so credit was released automatically%';
