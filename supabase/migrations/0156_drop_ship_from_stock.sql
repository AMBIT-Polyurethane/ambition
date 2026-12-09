-- 0156: Gun parts come from our own shelf when the location has them.
--  * A part tagged "Drop shipped by CFS" is now held from the order's location like any other item when that location
--    has enough free stock (on hand, minus pending pickup, minus what's already held for other orders) for the whole
--    line. Then it goes on PENDING ORDERS and never goes to CFS. Not enough for the whole line: CFS ships it, as before.
--  * Always CFS: orders delivered "Ship from supplier" (dropship), and staff "Submit Drop Ship Order" orders (marked
--    on the order from now on), and any line that's already on a live CFS order.
--  * Editing an order (changing a quantity, swapping an item, changing the location) checks the location's stock
--    again the same way.
-- Run BEFORE the 1205e update goes live (it sends "Submit Drop Ship Order" with the new mark). Safe to run again.

-- ---------------------------------------------------------------- the "Submit Drop Ship Order" mark
alter table public.orders add column if not exists drop_ship_order boolean not null default false;
comment on column public.orders.drop_ship_order is 'Staff "Submit Drop Ship Order" (0156): every line goes to the drop-ship partner, never from stock.';

-- place_order gets p_drop_ship (staff only). The old 10-argument version is replaced so calls stay unambiguous.
drop function if exists public.place_order(jsonb, text, text, text, text, date, text, uuid, text, jsonb);
create or replace function public.place_order(p_items jsonb, p_delivery_method text, p_branch_id text default null::text, p_ship_address text default null::text,
  p_po_number text default null::text, p_needed_by date default null::date, p_notes text default null::text, p_company_id uuid default null::uuid,
  p_customer_name text default null::text, p_lots jsonb default null::jsonb, p_drop_ship boolean default false)
returns uuid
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
    delivery_method, branch_id, ship_address, po_number, needed_by, notes, drop_ship_order)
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
    nullif(trim(p_notes), ''),
    -- 0156: staff "Submit Drop Ship Order": every line goes to CFS, never from the location's stock.
    coalesce(p_drop_ship, false) and me.role in ('admin', 'employee'))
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
revoke all on function public.place_order(jsonb, text, text, text, text, date, text, uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.place_order(jsonb, text, text, text, text, date, text, uuid, text, jsonb, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------- holding stock for an order line
create or replace function public.inventory_pick(p_item bigint)
returns void
language plpgsql security definer set search_path = public as $fn$
declare
  it      public.order_items;
  o       record;
  cand    uuid[];
  need    numeric;
  take    numeric;
  lot     record;
  first   record;
  today   date := (now() at time zone 'America/Chicago')::date;
  v_ds    text;      -- the part's drop-ship partner (gun parts: 'cfs'), or null
  v_free  numeric;
begin
  select * into it from public.order_items where id = p_item;
  if it.id is null or it.product_id is null then return; end if;
  select id, order_no, branch_id, delivery_method, status, company_id, coalesce(drop_ship_order, false) as drop_ship_order
    into o from public.orders where id = it.order_id;
  if o.branch_id is null or o.delivery_method = 'dropship' or o.status = 'cancelled' then return; end if;
  -- Drop-ship parts (0104, 0156): from the location's own stock only when it can cover the whole line (checked
  -- below). Never on a staff "Submit Drop Ship Order", and never when the line is already on a live partner order.
  select p.drop_ship_partner into v_ds from public.products p where p.id = it.product_id;
  if v_ds is not null then
    if o.drop_ship_order then return; end if;
    if exists (select 1 from public.partner_orders po cross join lateral jsonb_array_elements(coalesce(po.items, '[]'::jsonb)) e
                where po.ambit_order_id = it.order_id and po.status <> 'cancelled' and upper(e ->> 'sku') = upper(it.sku)) then
      return;
    end if;
  end if;
  -- A completed order only holds stock while an admin corrects it (order_edit turns it into stock taken).
  if o.status = 'completed' and coalesce(current_setting('ambit.pick_closed', true), '') <> 'on' then return; end if;
  if not exists (select 1 from public.inventory_sheets x where x.branch_id = o.branch_id and x.enabled) then return; end if;
  if exists (select 1 from public.inventory_lines
              where order_item_id = p_item and not (state = 'cancelled' and done_by in ('swap', 'edit'))) then return; end if;

  perform pg_advisory_xact_lock(hashtext('inventory_pick:' || o.branch_id));

  select array_agg(p.id) into cand from public.products p where p.stock_of = it.product_id;
  if cand is null then cand := array[it.product_id]; end if;

  if exists (select 1 from public.inventory_lots l where l.branch_id = o.branch_id and l.product_id = any(cand) and l.on_sheet) then
    if v_ds is not null then
      -- A drop-ship part counted by lot: only when the lots here cover the whole line.
      select coalesce(sum(greatest(x.avail, 0)), 0) into v_free from (
        select l.remaining - l.sheet_pending
                 - coalesce((select sum(r.qty) from public.inventory_lines r where r.lot_id = l.id and r.state = 'reserved'), 0)
                 - public.inventory_lot_held(l.id, o.company_id) as avail
          from public.inventory_lots l
         where l.branch_id = o.branch_id and l.product_id = any(cand) and l.on_sheet
           and (l.use_by is null or l.use_by >= today)) x;
      if v_free < it.qty then return; end if;
    end if;
    need := it.qty;
    for lot in
      select l.id, l.product_id, l.sku, l.lot_no,
             l.remaining - l.sheet_pending
               - coalesce((select sum(x.qty) from public.inventory_lines x where x.lot_id = l.id and x.state = 'reserved'), 0)
               - public.inventory_lot_held(l.id, o.company_id) as avail
        from public.inventory_lots l
        join public.products p on p.id = l.product_id
       where l.branch_id = o.branch_id and l.product_id = any(cand) and l.on_sheet
         and (l.use_by is null or l.use_by >= today)
       order by (public.inventory_lot_mine(l.id, o.company_id) > 0) desc,
                p.pick_rank, l.use_by nulls last, l.mfg nulls last, upper(l.lot_no), l.id
    loop
      exit when need <= 0;
      continue when lot.avail <= 0;
      take := least(need, lot.avail);
      insert into public.inventory_lines (order_item_id, order_id, branch_id, product_id, sku, qty, lot_id, lot_no)
      values (it.id, it.order_id, o.branch_id, lot.product_id, lot.sku, take, lot.id, nullif(lot.lot_no, ''));
      need := need - take;
    end loop;
    if need > 0 then
      select l.product_id, l.sku into first
        from public.inventory_lots l join public.products p on p.id = l.product_id
       where l.branch_id = o.branch_id and l.product_id = any(cand) and l.on_sheet
       order by p.pick_rank, l.use_by nulls last, l.id
       limit 1;
      insert into public.inventory_lines (order_item_id, order_id, branch_id, product_id, sku, qty)
      values (it.id, it.order_id, o.branch_id, first.product_id, first.sku, need);
    end if;
  elsif v_ds is not null then
    -- A drop-ship part: the first row here whose free stock (on hand - pending pickup - held for orders) covers the
    -- whole line. None: CFS ships it (nothing is held).
    select i.product_id, i.sku into first
      from public.inventory i join public.products p on p.id = i.product_id
     where i.branch_id = o.branch_id and i.product_id = any(cand) and i.on_sheet
       and coalesce(i.on_hand, 0) - coalesce(i.sheet_pending, 0)
           - coalesce((select sum(r.qty) from public.inventory_lines r
                        where r.branch_id = o.branch_id and r.product_id = i.product_id and r.state = 'reserved'), 0) >= it.qty
     order by p.pick_rank, i.on_hand desc nulls last
     limit 1;
    if first.product_id is null then return; end if;
    insert into public.inventory_lines (order_item_id, order_id, branch_id, product_id, sku, qty)
    values (it.id, it.order_id, o.branch_id, first.product_id, first.sku, it.qty);
    insert into public.inventory_log (branch_id, kind, sku, message, by_name)
    values (o.branch_id, 'order', it.sku, 'ORD-' || o.order_no || ': ' || trim_scale(it.qty) || ' ' || it.sku
            || ' held from stock here (in stock, so it isn''t drop shipped by ' || upper(v_ds) || ').', coalesce(public.my_name(), 'AMBIT A.I.'));
  else
    select i.product_id, i.sku into first
      from public.inventory i join public.products p on p.id = i.product_id
     where i.branch_id = o.branch_id and i.product_id = any(cand) and i.on_sheet
     order by p.pick_rank, i.on_hand desc nulls last
     limit 1;
    if first.product_id is null then return; end if;
    insert into public.inventory_lines (order_item_id, order_id, branch_id, product_id, sku, qty)
    values (it.id, it.order_id, o.branch_id, first.product_id, first.sku, it.qty);
  end if;
  update public.inventory_sheets set sync_wanted_at = now() where branch_id = o.branch_id;
end $fn$;

notify pgrst, 'reload schema';

-- Check: the new mark exists, place_order takes it, and order #1226's 19Y308 is still held at OKC (not sent again).
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'orders' and column_name = 'drop_ship_order') as "Mark added (1)",
       (select count(*) from pg_proc where proname = 'place_order') as "place_order versions (1)",
       (select count(*) from public.inventory_lines where id = 1060 and state = 'reserved') as "ORD-1226 19Y308 still held (1)";
