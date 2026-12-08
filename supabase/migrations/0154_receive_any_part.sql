-- 0154: Receiving takes any part in A.I., and the two Graco reports from Dec 8 get their missing lines.
--  * A Receiving Report can now have a part that isn't on that location's list yet (the app lets you pick any part).
--    When the report is approved, the part is added to the location's list with what came in, and its COUNT SHEET
--    row is written within 2 minutes (the same as Inventory > Stock > Add).
--  * Receiving Reports #114 (Oklahoma City, Graco PO 56226) and #115 (Jacksonville, Graco PO 56233): 248131
--    (Fusion PC air cap O-ring kit) and PC42RD (Fusion PC round chamber .042) came in, 1 of each, but couldn't be
--    picked because they weren't on those locations' lists. They're added to both reports and to both locations'
--    stock (1 each), and onto each COUNT SHEET.
-- Run BEFORE the 1205b update goes live (the new Receiving screen needs this). Safe to run again.

-- ---------------------------------------------------------------- receiving: a part not on the list is added
create or replace function public.inbound_receive(p_id bigint, p_lines jsonb)
returns integer
language plpgsql security definer set search_path = public as $fn$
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
    if lotted then
      ln_lot := nullif(upper(trim(coalesce(l.lot_no, ''))), '');
      select * into lot from public.inventory_lots where branch_id = d.branch_id and product_id = l.product_id and upper(lot_no) = ln_lot;
      if lot.id is not null then
        update public.inventory_lots set in_unsynced = in_unsynced + g, updated_at = now() where id = lot.id;
      else
        insert into public.inventory_lots (branch_id, product_id, sku, lot_no, mfg, exp, starting, label, notes, on_sheet, add_to_sheet, sort)
        values (d.branch_id, l.product_id, l.sku, ln_lot, l.mfg, l.exp, g, l.name, 'Received in the app from ' || src, false, true, 100000);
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

-- ---------------------------------------------------------------- reports #114 and #115: the 2 missing lines
do $fn$
declare
  v_fix    record;
  v_d      public.inbound_deliveries;
  v_p      public.products;
  v_before numeric;
  v_vendor text;
  v_lead   int;
  v_who    text;
begin
  for v_fix in
    select * from (values (114::bigint, '248131'), (114::bigint, 'PC42RD'), (115::bigint, '248131'), (115::bigint, 'PC42RD')) t(delivery_id, sku)
  loop
    select * into v_d from public.inbound_deliveries where id = v_fix.delivery_id;
    select * into v_p from public.products where upper(sku) = v_fix.sku;
    continue when v_d.id is null or v_p.id is null or v_d.status <> 'received';
    -- Already on the report (this was run before, or someone added it): nothing to do.
    continue when exists (select 1 from public.inbound_lines x where x.delivery_id = v_d.id and x.product_id = v_p.id);
    v_who := coalesce(v_d.approved_by_name, 'AMBIT A.I.');

    insert into public.inbound_lines (delivery_id, product_id, sku, name, unit, qty, received_qty, damaged_qty, note)
    values (v_d.id, v_p.id, v_p.sku, v_p.name, v_p.unit, 1, 1, 0, 'Added Dec 8: it wasn''t on this location''s list, so it couldn''t be picked on the report.');

    update public.inventory set on_hand = coalesce(on_hand, 0) + 1, updated_at = now(), updated_by_name = v_who
     where branch_id = v_d.branch_id and product_id = v_p.id
    returning on_hand - 1 into v_before;
    if not found then
      -- Same vendor and lead time as the location's other Graco PC chambers (PC47RD).
      select x.vendor, x.lead_days into v_vendor, v_lead
        from public.inventory x join public.products y on y.id = x.product_id
       where x.branch_id = v_d.branch_id and upper(y.sku) = 'PC47RD';
      insert into public.inventory (branch_id, product_id, sku, on_hand, synced_on_hand, vendor, lead_days, on_sheet, add_to_sheet, added_by_name, updated_by_name)
      values (v_d.branch_id, v_p.id, v_p.sku, 1, 1, coalesce(v_vendor, v_p.vendor_name), coalesce(v_lead, v_p.vendor_lead_days), false, true, v_who, v_who);
      v_before := 0;
      insert into public.inventory_log (branch_id, kind, sku, message, qty_after, by_name)
      values (v_d.branch_id, 'new_item', v_p.sku, v_p.sku || ' added to this location from Receiving Report #' || v_d.id || ' (its COUNT SHEET row is added within 2 minutes).', 1, v_who);
    end if;
    insert into public.inventory_log (branch_id, kind, sku, message, qty_before, qty_after, by_name)
    values (v_d.branch_id, 'received', v_p.sku, 'Received 1 from ' || v_d.vendor || ' (added to Receiving Report #' || v_d.id || ').', v_before, v_before + 1, v_who);
    update public.inventory_sheets set sync_wanted_at = now() where branch_id = v_d.branch_id;
  end loop;
end $fn$;

-- Check: each report now has both parts (2 and 2), and each location has 1 of each (or more if more came since).
select d.id as "Report", d.branch_id as "Location",
       (select count(*) from public.inbound_lines l join public.products p on p.id = l.product_id
         where l.delivery_id = d.id and upper(p.sku) in ('248131', 'PC42RD')) as "Lines added (2)",
       (select string_agg(i.sku || ' = ' || trim_scale(i.on_hand), ', ' order by i.sku) from public.inventory i join public.products p on p.id = i.product_id
         where i.branch_id = d.branch_id and upper(p.sku) in ('248131', 'PC42RD')) as "In stock there"
  from public.inbound_deliveries d
 where d.id in (114, 115)
 order by d.id;
