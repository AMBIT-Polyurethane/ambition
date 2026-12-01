-- =====================================================================
-- AMBIT Intelligence update 0125 - Submit Drop Ship Order
-- * A drop ship order keeps the AMBIT location that sold it (the "Sold from" location), so it's invoiced from
--   that location like any other sale. CFS still ships it straight to the customer, and it never holds or takes
--   that location's stock.
-- * Edit details: an admin can set or change a drop ship's "Sold from" location at any time (no stock moves).
-- * The order desk's "Drop ship" filter counts every drop ship, with or without a location.
-- Run once in Supabase > SQL Editor, BEFORE pushing the code. Safe to run again.
-- =====================================================================

create or replace function public.place_order(
  p_items           jsonb,
  p_delivery_method text,
  p_branch_id       text default null,
  p_ship_address    text default null,
  p_po_number       text default null,
  p_needed_by       date default null,
  p_notes           text default null,
  p_company_id      uuid default null,
  p_customer_name   text default null,
  p_lots            jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  me       public.profiles;
  co       public.companies;
  new_id   uuid;
  item     jsonb;
  pr       record;
  q        numeric;
  subtotal numeric := 0;
  any_cp   boolean := false;
  n        int := 0;
  v_branch text;
  v_item   bigint;
  v_lots   jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.status <> 'active' then
    raise exception 'Your account is not active yet.';
  end if;

  if me.role = 'customer' then
    if me.company_id is null then
      raise exception 'Your account is not linked to a company yet. Please contact AMBIT.';
    end if;
    select * into co from public.companies where id = me.company_id;
  elsif p_company_id is not null then
    select * into co from public.companies where id = p_company_id;
  end if;

  if p_delivery_method is null or p_delivery_method not in ('pickup', 'jobsite', 'dropship') then
    raise exception 'Choose how you want the order delivered.';
  end if;
  if p_delivery_method = 'pickup' and not exists (select 1 from public.branches where id = p_branch_id) then
    raise exception 'Choose a pickup branch.';
  end if;
  if p_delivery_method <> 'pickup' and coalesce(trim(p_ship_address), '') = '' then
    raise exception 'Enter the delivery address.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your order is empty.';
  end if;
  if p_lots is not null and jsonb_typeof(p_lots) = 'array' and jsonb_array_length(p_lots) > 0
     and me.role not in ('admin', 'employee') then
    raise exception 'Only AMBIT staff can pick lots.';
  end if;

  v_branch := case
    -- 0125: a drop ship keeps the AMBIT location that sold it (it's invoiced from there; CFS ships it).
    when p_delivery_method in ('pickup', 'jobsite', 'dropship') and exists (select 1 from public.branches where id = p_branch_id) then p_branch_id
  end;

  insert into public.orders (
    placed_by, company_id, company_name, account_no,
    placed_by_name, placed_by_email, placed_by_phone, placed_by_role,
    delivery_method, branch_id, ship_address, po_number, needed_by, notes)
  values (
    me.id, co.id,
    coalesce(co.name, nullif(trim(p_customer_name), ''), 'AMBIT (internal)'),
    co.account_no,
    me.full_name, me.email, me.phone, me.role,
    p_delivery_method,
    v_branch,
    case when p_delivery_method <> 'pickup' then trim(p_ship_address) end,
    nullif(trim(p_po_number), ''),
    p_needed_by,
    nullif(trim(p_notes), ''))
  returning id into new_id;

  for item in select * from jsonb_array_elements(p_items) loop
    q := nullif(item->>'qty', '')::numeric;
    if q is null or q <= 0 then continue; end if;

    -- A product on sale is charged its sale price, and the sale price shows even on
    -- products that are normally priced to the customer's account.
    select p.id, p.sku, p.name, p.unit,
           case when public.sale_on(p.sale_price, p.sale_ends) then p.sale_price else p.list_price end as list_price,
           coalesce(p.customer_priced, c.customer_priced, false)
             and not public.sale_on(p.sale_price, p.sale_ends) as cp
      into pr
      from public.products p
      left join public.categories c on c.id = p.category_id
     where p.id = (item->>'product_id')::uuid
       and (p.active or (p.stock_of is not null and me.role in ('admin', 'employee')));
    if not found then
      raise exception 'An item in your order is no longer available. Please refresh and try again.';
    end if;

    insert into public.order_items (order_id, product_id, sku, name, unit, qty, unit_price, customer_priced, line_total)
    values (new_id, pr.id, pr.sku, pr.name, pr.unit, q,
            case when pr.cp then null else pr.list_price end,
            pr.cp,
            case when pr.cp or pr.list_price is null then null else round(pr.list_price * q, 2) end)
    returning id into v_item;

    -- Staff picked the exact lots (custom foam order): hold those drums.
    if p_lots is not null and jsonb_typeof(p_lots) = 'array' and me.role in ('admin', 'employee') then
      select jsonb_agg(x) into v_lots from jsonb_array_elements(p_lots) x where x ->> 'product_id' = pr.id::text;
      if v_lots is not null then perform public.order_item_pick_lots(v_item, v_lots); end if;
    end if;

    if pr.cp then
      any_cp := true;
    elsif pr.list_price is not null then
      subtotal := subtotal + round(pr.list_price * q, 2);
    end if;
    n := n + 1;
  end loop;

  if n = 0 then
    raise exception 'Your order is empty.';
  end if;

  update public.orders
     set est_subtotal = subtotal,
         has_customer_pricing = any_cp,
         approval_ref = 'APV-' || order_no || '-' || upper(substr(md5(id::text || clock_timestamp()::text), 1, 4))
   where id = new_id;

  -- A contractor ordering for their own company approves it by placing it.
  if me.role = 'customer' then
    update public.orders
       set approval_status = 'approved', approval_method = 'in_app',
           approved_at = now(), approved_by_name = coalesce(me.full_name, me.email)
     where id = new_id;
  end if;
  return new_id;
end $fn$;

create or replace function public.order_edit_details(p_order uuid, p_set jsonb, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  o        public.orders;
  n        public.orders;
  admin    boolean := public.is_admin();
  who      text := coalesce(public.my_name(), 'AMBIT');
  ch       jsonb := '[]'::jsonb;
  k        text;
  c        record;
  b_old    text;
  restock  boolean := false;
  it       record;
  dropship_before boolean;
  dropship_after  boolean;
  label    text;
  house    boolean;
begin
  if not public.is_employee() or not (admin or public.has_perm('ordering') or public.has_perm('order_desk')) then
    raise exception 'You don''t have access to edit orders.';
  end if;
  if jsonb_typeof(p_set) is distinct from 'object' then raise exception 'Nothing to save.'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  for k in select jsonb_object_keys(p_set) loop
    if k not in ('ship_address', 'company_id', 'delivery_method', 'branch_id', 'po_number', 'needed_by', 'notes',
                 'ambit_po', 'invoice_no', 'pay_cod', 'pay_no_checks', 'pay_prepaid') then
      raise exception 'Unknown detail: %', k;
    end if;
    if k <> 'ship_address' and not admin then raise exception 'Only an admin can change that. Staff can change the ship-to address.'; end if;
  end loop;
  if not admin and o.status = 'cancelled' then raise exception 'This order was cancelled.'; end if;

  n := o;
  house := o.house_account;
  if p_set ? 'ship_address' then n.ship_address := nullif(left(trim(coalesce(p_set ->> 'ship_address', '')), 500), ''); end if;
  if p_set ? 'delivery_method' then n.delivery_method := p_set ->> 'delivery_method'; end if;
  if p_set ? 'branch_id' then n.branch_id := nullif(lower(trim(coalesce(p_set ->> 'branch_id', ''))), ''); end if;
  if p_set ? 'po_number' then n.po_number := nullif(left(trim(coalesce(p_set ->> 'po_number', '')), 80), ''); end if;
  if p_set ? 'needed_by' then n.needed_by := nullif(p_set ->> 'needed_by', '')::date; end if;
  if p_set ? 'notes' then n.notes := nullif(left(trim(coalesce(p_set ->> 'notes', '')), 2000), ''); end if;
  if p_set ? 'pay_cod' then n.pay_cod := coalesce((p_set ->> 'pay_cod')::boolean, false); end if;
  if p_set ? 'pay_no_checks' then n.pay_no_checks := coalesce((p_set ->> 'pay_no_checks')::boolean, false); end if;
  if p_set ? 'pay_prepaid' then n.pay_prepaid := coalesce((p_set ->> 'pay_prepaid')::boolean, false); end if;
  if p_set ? 'ambit_po' then
    n.ambit_po := nullif(left(trim(coalesce(p_set ->> 'ambit_po', '')), 40), '');
    if o.ambit_po is null and n.ambit_po is not null then raise exception 'Enter the Sales Order # with the order desk step on the order, not here.'; end if;
    if o.ambit_po is not null and n.ambit_po is null then raise exception 'The Sales Order # can be changed but not cleared.'; end if;
  end if;
  if p_set ? 'invoice_no' then
    n.invoice_no := nullif(left(trim(coalesce(p_set ->> 'invoice_no', '')), 40), '');
    if o.invoice_no is null and n.invoice_no is not null then raise exception 'Enter the Invoice # with the order desk step on the order, not here.'; end if;
    if o.invoice_no is not null and n.invoice_no is null then raise exception 'The Invoice # can be changed but not cleared.'; end if;
  end if;
  if p_set ? 'company_id' then
    select id, name, account_no, coalesce(house_account, false) as house_account into c
      from public.companies where id = nullif(p_set ->> 'company_id', '')::uuid;
    if c.id is null then raise exception 'Pick the customer.'; end if;
    n.company_id := c.id;
    n.company_name := c.name;
    n.account_no := c.account_no;
    if c.id is distinct from o.company_id then house := c.house_account; end if;
  end if;

  -- Where it ships from and to has to make sense.
  if n.delivery_method not in ('pickup', 'jobsite', 'dropship') then raise exception 'Pick pickup, delivery or ship from supplier.'; end if;
  if n.delivery_method = 'dropship' then
    -- 0125: a drop ship keeps the AMBIT location that sold it (or none). It never holds that location's stock.
    if n.branch_id is not null and not exists (select 1 from public.branches where id = n.branch_id) then raise exception 'That location doesn''t exist.'; end if;
  else
    if n.branch_id is null then raise exception 'Pick the AMBIT location it % from.', case when n.delivery_method = 'pickup' then 'is picked up' else 'ships' end; end if;
    if not exists (select 1 from public.branches where id = n.branch_id) then raise exception 'That location doesn''t exist.'; end if;
  end if;
  if n.delivery_method = 'pickup' then n.ship_address := null;
  elsif n.ship_address is null then raise exception 'Enter the ship-to address.';
  end if;

  -- What changed, in words.
  if n.company_id is distinct from o.company_id then
    ch := ch || jsonb_build_object('label', 'Customer', 'from', o.company_name || coalesce(' ' || chr(183) || ' ' || o.account_no, ''), 'to', n.company_name || coalesce(' ' || chr(183) || ' ' || n.account_no, ''));
  end if;
  if n.delivery_method is distinct from o.delivery_method then
    ch := ch || jsonb_build_object('label', 'Delivery',
      'from', case o.delivery_method when 'pickup' then 'Pickup' when 'jobsite' then 'Delivery' else 'Ship from supplier' end,
      'to',   case n.delivery_method when 'pickup' then 'Pickup' when 'jobsite' then 'Delivery' else 'Ship from supplier' end);
  end if;
  if n.branch_id is distinct from o.branch_id then
    ch := ch || jsonb_build_object('label', case when n.delivery_method = 'dropship' then 'Sold from' else 'Location' end,
      'from', coalesce((select name from public.branches where id = o.branch_id), '(none)'),
      'to',   coalesce((select name from public.branches where id = n.branch_id), '(none)'));
  end if;
  if n.ship_address is distinct from o.ship_address then ch := ch || jsonb_build_object('label', 'Ship to', 'from', coalesce(o.ship_address, '(none)'), 'to', coalesce(n.ship_address, '(none)')); end if;
  if n.po_number is distinct from o.po_number then ch := ch || jsonb_build_object('label', 'Customer PO', 'from', coalesce(o.po_number, '(none)'), 'to', coalesce(n.po_number, '(none)')); end if;
  if n.needed_by is distinct from o.needed_by then ch := ch || jsonb_build_object('label', 'Needed by', 'from', coalesce(to_char(o.needed_by, 'Mon DD, YYYY'), '(none)'), 'to', coalesce(to_char(n.needed_by, 'Mon DD, YYYY'), '(none)')); end if;
  if n.notes is distinct from o.notes then ch := ch || jsonb_build_object('label', 'Notes', 'from', coalesce(o.notes, '(none)'), 'to', coalesce(n.notes, '(none)')); end if;
  if n.ambit_po is distinct from o.ambit_po then ch := ch || jsonb_build_object('label', 'Sales Order #', 'from', o.ambit_po, 'to', n.ambit_po); end if;
  if n.invoice_no is distinct from o.invoice_no then ch := ch || jsonb_build_object('label', 'Invoice #', 'from', o.invoice_no, 'to', n.invoice_no); end if;
  foreach k in array array['pay_cod', 'pay_no_checks', 'pay_prepaid'] loop
    label := case k when 'pay_cod' then 'COD' when 'pay_no_checks' then 'No checks' else 'Customer has already paid' end;
    if (case k when 'pay_cod' then n.pay_cod when 'pay_no_checks' then n.pay_no_checks else n.pay_prepaid end)
       is distinct from (case k when 'pay_cod' then o.pay_cod when 'pay_no_checks' then o.pay_no_checks else o.pay_prepaid end) then
      ch := ch || jsonb_build_object('label', label,
        'from', case when (case k when 'pay_cod' then o.pay_cod when 'pay_no_checks' then o.pay_no_checks else o.pay_prepaid end) then 'Yes' else 'No' end,
        'to',   case when (case k when 'pay_cod' then n.pay_cod when 'pay_no_checks' then n.pay_no_checks else n.pay_prepaid end) then 'Yes' else 'No' end);
    end if;
  end loop;
  if jsonb_array_length(ch) = 0 then raise exception 'Nothing changed.'; end if;

  -- Moving where it ships from (or to / from the supplier) moves the stock it holds.
  dropship_before := o.delivery_method = 'dropship';
  dropship_after := n.delivery_method = 'dropship';
  -- 0125: changing only where a drop ship was sold from moves no stock (and can be done any time).
  if (n.branch_id is distinct from o.branch_id and not (dropship_before and dropship_after)) or dropship_before <> dropship_after then
    if o.status = 'completed' and o.branch_id is null and n.branch_id is not null and not dropship_after
       and not exists (select 1 from public.inventory_lines where order_id = p_order and state <> 'cancelled') then
      -- 0084: an order that went out with no location on it (an older order): say where it went out from.
      -- No stock moves; record its lots afterwards with "What went out, lot by lot".
      restock := false;
    else
      if o.status not in ('new', 'processing') then
        raise exception 'This order is %: the location and Ship from supplier can''t be changed now.', o.status;
      end if;
      if exists (select 1 from public.inventory_lines where order_id = p_order and state = 'done') then
        raise exception 'Some of this order was already picked up on the spreadsheet, so its location can''t be changed.';
      end if;
      restock := true;
    end if;
  end if;

  b_old := o.branch_id;
  update public.orders
     set ship_address = n.ship_address, delivery_method = n.delivery_method, branch_id = n.branch_id,
         po_number = n.po_number, needed_by = n.needed_by, notes = n.notes,
         ambit_po = n.ambit_po, invoice_no = n.invoice_no,
         pay_cod = n.pay_cod, pay_no_checks = n.pay_no_checks, pay_prepaid = n.pay_prepaid,
         company_id = n.company_id, company_name = n.company_name, account_no = n.account_no,
         house_account = house
   where id = p_order;

  if restock then
    update public.inventory_lines set state = 'cancelled', done_by = 'edit', needs_write = true, updated_at = now()
     where order_id = p_order and state = 'reserved';
    if b_old is not null then
      update public.inventory_sheets set sync_wanted_at = now() where branch_id = b_old;
      insert into public.inventory_log (branch_id, kind, message, by_name)
      values (b_old, 'order', 'ORD-' || o.order_no || ' moved ' || case when dropship_after then 'to ship from the supplier' else 'to ' || upper(n.branch_id) end || ': its stock here is released.', who);
    end if;
    for it in select id from public.order_items where order_id = p_order order by id loop
      perform public.inventory_pick(it.id);
    end loop;
  end if;

  insert into public.order_detail_changes (order_id, changed_by, changed_by_name, changes, note, restocked)
  values (p_order, auth.uid(), who, ch, nullif(left(trim(coalesce(p_note, '')), 500), ''), restock);

  return jsonb_build_object('changes', ch, 'restocked', restock, 'stage', o.stage,
                            'customer', n.company_id is distinct from o.company_id,
                            'approval_pending', o.approval_status in ('pending', 'changes_requested'),
                            'scheduled', o.scheduled_for is not null and o.status in ('new', 'processing'));
end $fn$;

create or replace function public.order_desk_stats(p_days int default 30, p_branch text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare
  tz     text := 'America/Chicago';
  today  date := (now() at time zone 'America/Chicago')::date;
  d0     date;
  since  timestamptz;
  weekly boolean;
  res    jsonb;
  mine   boolean;
begin
  -- Everyone who works orders sees all of them; a sales rep sees the orders they placed and their customers' orders.
  if not public.is_employee() then raise exception 'You don''t have access to the order desk.'; end if;
  mine := not (public.is_admin() or public.has_perm('order_desk') or public.has_perm('credit_check') or public.has_perm('inventory'));
  if mine and not public.has_perm('ordering') then raise exception 'You don''t have access to the order desk.'; end if;
  d0 := case when coalesce(p_days, 30) <= 0 then date_trunc('year', today)::date else today - (least(p_days, 366) - 1) end;
  since := d0::timestamp at time zone tz;
  weekly := coalesce(p_days, 30) <= 0 or p_days > 45;

  with o as (
    select x.*,
           (x.created_at at time zone tz)::date as placed_day
      from public.orders x
     where (p_branch is null
            or (p_branch = 'dropship' and (x.branch_id is null or x.delivery_method = 'dropship'))
            or x.branch_id = p_branch)
       and (not mine or x.placed_by = auth.uid() or x.sales_rep_id = auth.uid())
  ),
  opn as (
    select o.*,
           case o.stage
             when 'customer'  then coalesce(o.approval_sent_at, o.created_at)
             when 'needs_po'  then coalesce(o.approved_at, o.created_at)
             when 'credit'    then coalesce(o.po_at, o.created_at)
             when 'hold'      then coalesce(o.credit_at, o.created_at)
             when 'schedule'  then coalesce(o.credit_at, o.created_at)
             when 'scheduled' then case when o.scheduled_for < today then (o.scheduled_for + 1)::timestamp at time zone tz end
           end as waiting_since
      from o
     where o.stage not in ('completed', 'cancelled')
  ),
  buckets as (
    select g::date as d
      from generate_series(
             case when weekly then date_trunc('week', d0)::date else d0 end,
             today,
             case when weekly then interval '1 week' else interval '1 day' end) g
  ),
  steps as (
    select 'customer' as k, extract(epoch from approved_at - approval_sent_at) / 3600.0 as h
      from o where approval_sent_at is not null and approved_at >= since
    union all
    select 'po', extract(epoch from po_at - coalesce(approved_at, created_at)) / 3600.0
      from o where po_at >= since
    union all
    select 'credit', extract(epoch from credit_at - po_at) / 3600.0
      from o where credit_at >= since and po_at is not null and credit_status in ('approved', 'hold')
    union all
    select 'schedule', extract(epoch from scheduled_at - credit_at) / 3600.0
      from o where scheduled_at >= since and credit_at is not null and credit_status = 'approved'
  )
  select jsonb_build_object(
    'first', d0,
    'since', since,
    'today', today,
    'bucket', case when weekly then 'week' else 'day' end,
    'open', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) as n from opn group by stage) s), '{}'::jsonb),
    'by_branch', coalesce((select jsonb_agg(jsonb_build_object('branch', b, 'stage', stage, 'n', n))
                             from (select coalesce(branch_id, 'dropship') as b, stage, count(*) as n from opn group by 1, 2) s), '[]'::jsonb),
    'placed', (select count(*) from o where created_at >= since),
    'completed', (select count(*) from o where status = 'completed' and completed_at >= since),
    'cancelled', (select count(*) from o where status = 'cancelled' and coalesce(cancelled_at, created_at) >= since),
    'series', (select jsonb_agg(jsonb_build_object('d', b.d, 'n',
                 (select count(*) from o
                   where case when weekly then date_trunc('week', o.placed_day)::date else o.placed_day end = b.d
                     and o.placed_day >= d0))
                 order by b.d) from buckets b),
    'steps', coalesce((select jsonb_object_agg(k, jsonb_build_object('n', n, 'avg', round(avg_h::numeric, 2), 'median', round(med_h::numeric, 2)))
                         from (select k, count(*) as n, avg(h) as avg_h, percentile_cont(0.5) within group (order by h) as med_h
                                 from steps where h >= 0 group by k) s), '{}'::jsonb),
    'cycle', (select jsonb_build_object('n', count(*),
                       'avg', round((avg(extract(epoch from completed_at - created_at)) / 3600.0)::numeric, 2),
                       'median', round((percentile_cont(0.5) within group (order by extract(epoch from completed_at - created_at)) / 3600.0)::numeric, 2))
                from o where status = 'completed' and completed_at >= since and completed_at > created_at),
    'stuck', (select count(*) from opn where waiting_since is not null and (stage = 'scheduled' or waiting_since < now() - interval '24 hours')),
    'waiting', coalesce((select jsonb_agg(w) from (
                  select jsonb_build_object('id', id, 'order_no', order_no, 'company', company_name, 'stage', stage,
                                            'branch', branch_id, 'since', waiting_since,
                                            'hours', round((extract(epoch from now() - waiting_since) / 3600.0)::numeric, 1),
                                            'late', stage = 'scheduled', 'scheduled_for', scheduled_for) as w
                    from opn where waiting_since is not null
                   order by waiting_since
                   limit 8) t), '[]'::jsonb)
  ) into res;
  return res;
end $fn$;

revoke all on function public.place_order(jsonb, text, text, text, text, date, text, uuid, text, jsonb) from public, anon;
grant execute on function public.place_order(jsonb, text, text, text, text, date, text, uuid, text, jsonb) to authenticated;
revoke all on function public.order_edit_details(uuid, jsonb, text) from public, anon;
grant execute on function public.order_edit_details(uuid, jsonb, text) to authenticated;
revoke all on function public.order_desk_stats(int, text) from public, anon;
grant execute on function public.order_desk_stats(int, text) to authenticated;

select 'Drop ship orders keep their location' as "Check",
       (select count(*) from pg_proc where proname = 'place_order' and pg_get_functiondef(oid) like '%''jobsite'', ''dropship'') and exists%') as "Count";
