-- 0158: The Graco and Binks shipments Arlington and Jacksonville received, entered as Receiving Reports.
--  * The same Graco and Binks orders came to Oklahoma City, Arlington and Jacksonville. OKC's Graco (#114) and Binks
--    (#52) and Jacksonville's Graco (#115) reports are in A.I.; these three weren't, so they're copied:
--      - Arlington, Graco: a copy of Jacksonville's report #115 (62 parts, including 24R894).
--      - Arlington, Binks: a copy of Oklahoma City's report #52 (17 parts).
--      - Jacksonville, Binks: a copy of Oklahoma City's report #52 (17 parts).
--  * Each goes in as received and approved by Jeremiah Bryant: the parts go into that location's stock (a part not on
--    its list yet is added, and its COUNT SHEET row follows within 2 minutes). No packing list is attached to the copies.
-- Run once in Supabase > SQL Editor. Safe to run again (a copy that's already there isn't made twice).

do $fn$
declare
  v_job   record;
  v_src   public.inbound_deliveries;
  v_id    bigint;
  v_l     record;
  v_before numeric;
  v_vendor text;
  v_lead  int;
  v_who   text := 'Jeremiah Bryant';
  v_tag   text;
  v_src_name text;
begin
  for v_job in
    select * from (values (115::bigint, 'atx'), (52::bigint, 'atx'), (52::bigint, 'jax')) t(src, branch)
  loop
    select * into v_src from public.inbound_deliveries where id = v_job.src;
    continue when v_src.id is null;
    v_tag := 'Copy of report #' || v_job.src;
    -- Already copied here (this was run before): skip.
    continue when exists (select 1 from public.inbound_deliveries d where d.branch_id = v_job.branch and d.ref = v_tag);
    select name into v_src_name from public.branches where id = v_src.branch_id;

    insert into public.inbound_deliveries (branch_id, vendor, expected_on, ref, note, status, created_by_name,
                                           received_at, received_by_name, approved_at, approved_by_name, po_no)
    values (v_job.branch, v_src.vendor, (now() at time zone 'America/Chicago')::date, v_tag,
            'The same shipment ' || coalesce(v_src_name, v_src.branch_id) || ' received on report #' || v_job.src
            || ', entered from that report at Jeremiah''s request (Dec 9). No packing list attached.',
            'received', v_who, now(), v_who, now(), v_who, v_src.po_no)
    returning id into v_id;

    for v_l in
      select l.product_id, l.sku, l.name, l.unit, coalesce(l.received_qty, l.qty) - coalesce(l.damaged_qty, 0) as q
        from public.inbound_lines l
       where l.delivery_id = v_job.src and coalesce(l.received_qty, l.qty) - coalesce(l.damaged_qty, 0) > 0
       order by l.id
    loop
      insert into public.inbound_lines (delivery_id, product_id, sku, name, unit, qty, received_qty, damaged_qty, note)
      values (v_id, v_l.product_id, v_l.sku, v_l.name, v_l.unit, v_l.q, v_l.q, 0, null);

      update public.inventory set on_hand = coalesce(on_hand, 0) + v_l.q, updated_at = now(), updated_by_name = v_who
       where branch_id = v_job.branch and product_id = v_l.product_id
      returning on_hand - v_l.q into v_before;
      if not found then
        -- Not on this location's list yet: added with what came in (vendor and lead time from another location).
        select x.vendor, x.lead_days into v_vendor, v_lead
          from public.inventory x where x.product_id = v_l.product_id and x.vendor is not null
         order by x.updated_at desc nulls last limit 1;
        insert into public.inventory (branch_id, product_id, sku, on_hand, synced_on_hand, vendor, lead_days, on_sheet, add_to_sheet, added_by_name, updated_by_name)
        select v_job.branch, p.id, p.sku, v_l.q, v_l.q, coalesce(v_vendor, p.vendor_name), coalesce(v_lead, p.vendor_lead_days), false, true, v_who, v_who
          from public.products p where p.id = v_l.product_id;
        v_before := 0;
        insert into public.inventory_log (branch_id, kind, sku, message, qty_after, by_name)
        values (v_job.branch, 'new_item', v_l.sku, v_l.sku || ' added to this location from Receiving Report #' || v_id || ' (its COUNT SHEET row is added within 2 minutes).', v_l.q, v_who);
      end if;
      insert into public.inventory_log (branch_id, kind, sku, message, qty_before, qty_after, by_name)
      values (v_job.branch, 'received', v_l.sku, 'Received ' || trim_scale(v_l.q) || ' from ' || v_src.vendor || ' (report #' || v_id || ', copied from #' || v_job.src || ').',
              v_before, v_before + v_l.q, v_who);
    end loop;
    update public.inventory_sheets set sync_wanted_at = now() where branch_id = v_job.branch;
  end loop;
end $fn$;

-- Check: the three new reports (Arlington Graco 62 parts, Arlington Binks 17, Jacksonville Binks 17).
select d.id as "Report", d.branch_id as "Location", d.vendor as "From", count(l.id) as "Parts", sum(l.received_qty) as "Units"
  from public.inbound_deliveries d join public.inbound_lines l on l.delivery_id = d.id
 where d.ref in ('Copy of report #115', 'Copy of report #52')
 group by d.id, d.branch_id, d.vendor
 order by d.id;
