-- 0160: the first time a spray foam is received at a location, it starts its own lot on FOAM LOTS.
--
-- 1. inbound_receive: spray foam counted by lot (lot-tracked drums and totes of AMBIT foam or Alpha chemicals)
--    received where it has no lots yet gets its first lot on FOAM LOTS (and its COUNT SHEET row when the
--    location doesn't have one), so orders can pick it. Before, it went in as a plain count with no lot, and
--    orders had nothing to pick. A location that already counts it as a plain number (no lots, some in stock)
--    keeps doing that, so the stock it has isn't lost.
-- 2. stock_for: an item added to a location in the app (waiting for its spreadsheet row) is on that
--    location's list right away, so it can be ordered before the spreadsheet catches up.
-- 3. Arlington: the 32 AMBI-ROOF 2.9 drums received on Receiving Report #130 (Dec 10) go onto lot LW8058.
--
-- Safe to run again.

-- ---------------------------------------------------------------- 1. receiving
create or replace function public.inbound_receive(p_id bigint, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  d      public.inbound_deliveries;
  ln     jsonb;
  l      public.inbound_lines;
  p      public.products;
  q      numeric;
  dq     numeric;
  g      numeric;
  lot    public.inventory_lots;
  ln_lot text;
  who    text := coalesce(public.my_name(), 'AMBITION');
  admin  boolean := public.is_admin();
  b      numeric;
  n      int := 0;
  lotted boolean;
  src    text;
  v_day  date;
  v_vendor text;
  v_lead   int;
  v_first  boolean;
begin
  if not public.can_receive() then raise exception 'You don''t have access to receiving.'; end if;
  select * into d from public.inbound_deliveries where id = p_id for update;
  if d.id is null then raise exception 'Delivery not found.'; end if;
  if d.status = 'submitted' and not admin then raise exception 'This Receiving Report is waiting for an admin to approve it.'; end if;
  if d.status not in ('expected', 'submitted') then raise exception 'This delivery was already %.', d.status; end if;
  src := case when d.transfer_id is not null then d.vendor || ' (transfer T-' || d.transfer_id || ')' else d.vendor end;

  -- 1. What came, line by line.
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into l from public.inbound_lines where id = (ln ->> 'id')::bigint and delivery_id = p_id;
    if l.id is null then continue; end if;
    q  := round(coalesce(nullif(ln ->> 'received_qty', '')::numeric, l.qty), 2);
    dq := round(coalesce(nullif(ln ->> 'damaged_qty', '')::numeric, 0), 2);
    if q < 0 or dq < 0 then raise exception 'Quantities can''t be below zero (%).', l.sku; end if;
    if dq > q then raise exception 'More % arrived damaged (%) than came (%).', l.sku, trim_scale(dq), trim_scale(q); end if;
    update public.inbound_lines
       set received_qty = q, damaged_qty = dq,
           lot_no = coalesce(nullif(upper(trim(coalesce(ln ->> 'lot_no', ''))), ''), lot_no),
           mfg = coalesce(nullif(ln ->> 'mfg', '')::date, mfg),
           exp = coalesce(nullif(ln ->> 'exp', '')::date, exp)
     where id = l.id;
  end loop;

  -- 2. Lot numbers and expirations on everything that goes into stock.
  for l in select * from public.inbound_lines where delivery_id = p_id order by id loop
    g := coalesce(l.received_qty, 0) - coalesce(l.damaged_qty, 0);
    if g <= 0 then continue; end if;
    select * into p from public.products where id = l.product_id;
    lotted := exists (select 1 from public.inventory_lots x where x.branch_id = d.branch_id and x.product_id = l.product_id);
    if nullif(trim(coalesce(l.lot_no, '')), '') is null and (lotted or coalesce(p.track_lots, false)) then
      raise exception 'Enter the lot / batch # for %.', l.sku;
    end if;
    if not lotted and coalesce(p.track_lots, false) then
      if l.exp is null and l.mfg is not null and p.shelf_life_months is not null then
        update public.inbound_lines set exp = (l.mfg + make_interval(months => p.shelf_life_months))::date where id = l.id;
      elsif l.exp is null then
        raise exception 'Enter the expiration date for % (or its Mfg date%).', l.sku,
          case when p.shelf_life_months is null then ' and a shelf life in Admin > Products' else '' end;
      end if;
    end if;
  end loop;

  -- 3. Not an admin: it waits for one.
  if not admin then
    update public.inbound_deliveries
       set status = 'submitted', submitted_at = now(), submitted_by_name = who, received_by_name = who,
           sent_back_at = null, sent_back_by_name = null, sent_back_note = null
     where id = p_id;
    insert into public.inventory_log (branch_id, kind, message, by_name)
    values (d.branch_id, 'received', 'Receiving Report from ' || src || ' sent to an admin for approval (stock changes once it''s approved).', who);
    return (select count(*) from public.inbound_lines where delivery_id = p_id and coalesce(received_qty, 0) > 0)::int;
  end if;

  -- 4. An admin: into stock (and the spreadsheet).
  v_day := coalesce((d.submitted_at at time zone 'America/Chicago')::date, (now() at time zone 'America/Chicago')::date);
  for l in select * from public.inbound_lines where delivery_id = p_id order by id loop
    q  := coalesce(l.received_qty, 0);
    dq := coalesce(l.damaged_qty, 0);
    g  := q - dq;
    if dq > 0 then
      insert into public.inventory_log (branch_id, kind, sku, message, by_name)
      values (d.branch_id, 'received', l.sku, trim_scale(dq) || ' arrived damaged from ' || src || ' (not put in stock).', who);
    end if;
    if g <= 0 then continue; end if;
    select * into p from public.products where id = l.product_id;
    lotted := exists (select 1 from public.inventory_lots x where x.branch_id = d.branch_id and x.product_id = l.product_id);
    -- 0160: spray foam counted by lot, received here for the first time, starts its first lot on FOAM LOTS
    -- (unless this location already counts it as a plain number with some in stock: that stock isn't lost).
    v_first := not lotted
      and coalesce(p.track_lots, false)
      and coalesce(p.category_id, '') in ('ambit-foam', 'alpha-chemicals')
      and lower(coalesce(p.unit, '')) ~ '^(drum|tote)s?$'
      and coalesce((select i.on_hand from public.inventory i where i.branch_id = d.branch_id and i.product_id = l.product_id), 0) <= 0;
    if lotted or v_first then
      ln_lot := nullif(upper(trim(coalesce(l.lot_no, ''))), '');
      select * into lot from public.inventory_lots where branch_id = d.branch_id and product_id = l.product_id and upper(lot_no) = ln_lot;
      if lot.id is not null then
        update public.inventory_lots set in_unsynced = in_unsynced + g, updated_at = now() where id = lot.id;
      else
        insert into public.inventory_lots (branch_id, product_id, sku, lot_no, mfg, exp, starting, label, notes, on_sheet, add_to_sheet, sort)
        values (d.branch_id, l.product_id, l.sku, ln_lot, l.mfg, l.exp, g, coalesce(l.name, p.name), 'Received in the app from ' || src, false, true, 100000);
      end if;
      -- Its COUNT SHEET row, when this location doesn't list it yet (the row's TOTAL IN STOCK then adds up its lots).
      if v_first and not exists (select 1 from public.inventory i where i.branch_id = d.branch_id and i.product_id = l.product_id) then
        if p.stock_of is not null then
          raise exception '% isn''t on this location''s inventory sheet. Add it to the COUNT SHEET first.', l.sku;
        end if;
        select x.vendor, x.lead_days into v_vendor, v_lead
          from public.inventory x
         where x.product_id = l.product_id and x.vendor is not null
         order by x.updated_at desc nulls last
         limit 1;
        insert into public.inventory (branch_id, product_id, sku, on_hand, synced_on_hand, vendor, lead_days, on_sheet, add_to_sheet, added_by_name, updated_by_name)
        values (d.branch_id, l.product_id, p.sku, g, g, coalesce(v_vendor, p.vendor_name), coalesce(v_lead, p.vendor_lead_days), false, true, who, who);
        insert into public.inventory_log (branch_id, kind, sku, message, qty_after, by_name)
        values (d.branch_id, 'new_item', l.sku, l.sku || ' added to this location from a Receiving Report (its COUNT SHEET row is added within 2 minutes).', g, who);
      end if;
      insert into public.inventory_log (branch_id, kind, sku, message, by_name)
      values (d.branch_id, 'received', l.sku, 'Received ' || trim_scale(g) || ' from ' || src || ', lot ' || ln_lot || ' (goes onto FOAM LOTS).', who);
    else
      update public.inventory set on_hand = coalesce(on_hand, 0) + g, updated_at = now(), updated_by_name = who
       where branch_id = d.branch_id and product_id = l.product_id
      returning on_hand - g into b;
      if not found then
        -- 0154: not on this location's list yet. It's added with what came in; its COUNT SHEET row is written
        -- within 2 minutes (like Inventory > Stock > Add). Vendor and lead time come from another location's row.
        if p.id is null or p.stock_of is not null then
          raise exception '% isn''t on this location''s inventory sheet. Add it to the COUNT SHEET first.', l.sku;
        end if;
        select x.vendor, x.lead_days into v_vendor, v_lead
          from public.inventory x
         where x.product_id = l.product_id and x.vendor is not null
         order by x.updated_at desc nulls last
         limit 1;
        insert into public.inventory (branch_id, product_id, sku, on_hand, synced_on_hand, vendor, lead_days, on_sheet, add_to_sheet, added_by_name, updated_by_name)
        values (d.branch_id, l.product_id, p.sku, g, g, coalesce(v_vendor, p.vendor_name), coalesce(v_lead, p.vendor_lead_days), false, true, who, who);
        b := 0;
        insert into public.inventory_log (branch_id, kind, sku, message, qty_after, by_name)
        values (d.branch_id, 'new_item', l.sku, l.sku || ' added to this location from a Receiving Report (its COUNT SHEET row is added within 2 minutes).', g, who);
      end if;
      insert into public.inventory_log (branch_id, kind, sku, message, qty_before, qty_after, by_name)
      values (d.branch_id, 'received', l.sku,
              'Received ' || trim_scale(g) || ' from ' || src || coalesce(', lot ' || nullif(upper(trim(coalesce(l.lot_no, ''))), ''), '') || '.',
              b, b + g, who);
      if coalesce(p.track_lots, false) and nullif(trim(coalesce(l.lot_no, '')), '') is not null then
        insert into public.inventory_batches (branch_id, product_id, sku, name, lot_no, mfg, exp, qty, received_on, delivery_id,
                                              vendor, bol_no, received_by_name, approved_by_name)
        values (d.branch_id, l.product_id, l.sku, l.name, upper(trim(l.lot_no)), l.mfg, l.exp, g, v_day, d.id,
                src, d.bol_no, coalesce(d.submitted_by_name, who), who);
      end if;
    end if;
    n := n + 1;
  end loop;
  update public.inbound_deliveries
     set status = 'received', received_at = now(), received_by_name = coalesce(d.submitted_by_name, who),
         approved_at = now(), approved_by_name = who, sent_back_at = null, sent_back_by_name = null, sent_back_note = null
   where id = p_id;
  if d.transfer_id is not null then
    update public.inventory_transfers set status = 'received', received_at = now(), received_by_name = coalesce(d.submitted_by_name, who)
     where id = d.transfer_id and status = 'in_transit';
  end if;
  update public.inventory_sheets set sync_wanted_at = now() where branch_id = d.branch_id;
  return n;
end $fn$;

-- ---------------------------------------------------------------- 2. a location's list includes items waiting for their row
create or replace function public.stock_for(p_branch text)
returns table(product_id uuid, on_hand numeric, pending numeric, net numeric, reorder_point numeric, label text)
language sql
stable security definer
set search_path to 'public'
as $fn$
  with me as materialized (
    select public.is_employee() as emp, public.is_active() as act, public.my_company_id() as co
  ), r as (
    select l.product_id, sum(l.qty) as q
      from public.inventory_lines l
     where l.branch_id = p_branch and l.state = 'reserved'
     group by l.product_id
  ), hd as (
    select x.product_id, sum(public.inventory_hold_left(h)) as q
      from public.inventory_holds h
      join public.inventory_lots x on x.id = h.lot_id
      cross join me
     where h.branch_id = p_branch and h.released_at is null and h.until >= (now() at time zone 'America/Chicago')::date
       and not public.inventory_hold_mine(h, me.co)
     group by x.product_id
  ), v0 as (
    select i.product_id, i.on_hand, i.reorder_point,
           i.sheet_pending + coalesce(r.q, 0) as pending,
           i.on_hand - i.sheet_pending - coalesce(r.q, 0) - coalesce(hd.q, 0) as net
      from public.inventory i
      left join r on r.product_id = i.product_id
      left join hd on hd.product_id = i.product_id
     -- 0160: an item added in the app counts as carried while its spreadsheet row is on the way.
     where i.branch_id = p_branch and (i.on_sheet or i.add_to_sheet)
       and exists (select 1 from public.inventory_sheets s where s.branch_id = p_branch and s.enabled)
  ), g as (
    select p.stock_of as product_id, sum(v0.on_hand) as on_hand, sum(v0.reorder_point) as reorder_point,
           sum(v0.pending) as pending, sum(v0.net) as net
      from v0 join public.products p on p.id = v0.product_id
     where p.stock_of is not null
     group by p.stock_of
  ), v as (
    select v0.product_id, v0.on_hand, v0.reorder_point, v0.pending, v0.net from v0
    union all
    select g.product_id, g.on_hand, g.reorder_point, g.pending, g.net from g
     where not exists (select 1 from v0 where v0.product_id = g.product_id)
  )
  select v.product_id,
         case when me.emp then v.on_hand end,
         case when me.emp then v.pending end,
         case when me.emp then v.net end,
         case when me.emp then v.reorder_point end,
         case when v.on_hand is null then null
              when v.net <= 0 then 'out'
              when v.net <= coalesce(v.reorder_point, 0) then 'low'
              else 'in' end
    from v cross join me
   where me.act
$fn$;

-- ---------------------------------------------------------------- 3. Arlington: AMBI-ROOF 2.9, lot LW8058
do $fn$
declare
  v_pid uuid;
  v_n   int;
begin
  select id into v_pid from public.products where upper(sku) = 'AMB-ROOF-29';
  if v_pid is null then return; end if;
  if exists (select 1 from public.inventory_lots x where x.branch_id = 'atx' and x.product_id = v_pid and upper(x.lot_no) = 'LW8058') then return; end if;
  -- Only the drums from Receiving Report #130 (and nothing taken out of them since).
  if not exists (select 1 from public.inbound_deliveries d join public.inbound_lines l on l.delivery_id = d.id
                  where d.id = 130 and d.branch_id = 'atx' and d.status = 'received' and l.product_id = v_pid and upper(l.lot_no) = 'LW8058') then
    return;
  end if;
  insert into public.inventory_lots (branch_id, product_id, sku, lot_no, mfg, exp, starting, label, notes, on_sheet, add_to_sheet, sort)
  values ('atx', v_pid, 'AMB-ROOF-29', 'LW8058', date '2026-12-09', date '2027-12-09', 32, 'AMBI-ROOF 2.9 Spray Foam',
          'Received in the app from Ambit Polyurethane LLC (2925 Galleria Dr)', false, true, 100000);
  -- The same 32 drums were also written down as a plain batch (for the RECEIVED LOTS tab): the lot replaces it.
  delete from public.inventory_batches
   where branch_id = 'atx' and product_id = v_pid and upper(lot_no) = 'LW8058' and delivery_id = 130 and not on_sheet;
  get diagnostics v_n = row_count;
  insert into public.inventory_log (branch_id, kind, sku, message, by_name)
  values ('atx', 'received', 'AMB-ROOF-29',
          'The 32 AMBI-ROOF 2.9 received on Receiving Report #130 are now lot LW8058 (goes onto FOAM LOTS), so orders can pick them.', 'AMBIT A.I.');
  update public.inventory_sheets set sync_wanted_at = now() where branch_id = 'atx';
end $fn$;

-- Status: Arlington's AMBI-ROOF 2.9 lots, and whether it's on Arlington's list for ordering.
select (select string_agg(x.lot_no || ' = ' || trim_scale(x.remaining), ', ') from public.inventory_lots x join public.products p on p.id = x.product_id
         where x.branch_id = 'atx' and upper(p.sku) = 'AMB-ROOF-29') as arlington_lots,
       (select count(*) from public.inventory i join public.products p on p.id = i.product_id
         where i.branch_id = 'atx' and upper(p.sku) = 'AMB-ROOF-29' and (i.on_sheet or i.add_to_sheet)) as on_arlington_list;
