-- =====================================================================
-- AMBIT Intelligence update 0167 - Fill drums into totes (Foam lots > Change product)
-- Javier at Arlington pours ISO from drums into totes (20 Huntsman drums into 4 Huntsman ISO totes). Change
-- product only moved drums to another drum product, one for one. Now it can change to a tote product too:
-- so many drums out of the lot, so many totes in, under the same lot #. Optional: the empty totes used
-- come off the shelf (New Tote (empty)) in the same step.
-- * inventory_lot_changes.qty_to: how many came in when it isn't one for one (drums -> totes).
-- * inventory_lot_repack(): drums out, totes in (same lot #), with who and why; the spreadsheet catches up.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

alter table public.inventory_lot_changes add column if not exists qty_to numeric;

create or replace function public.inventory_lot_repack(p_lot bigint, p_qty numeric, p_product uuid, p_into numeric, p_note text, p_empty uuid default null)
returns text
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  s public.inventory_lots; t public.inventory_lots; sp public.products; tp public.products; e public.inventory;
  free numeric; tid bigint; made boolean := false; who text := coalesce(public.my_name(), 'AMBIT A.I.');
  lot text;
begin
  if not (public.is_admin() or public.has_perm('item_variance')) then
    raise exception 'Only admins (or people with the Item variance box) can change lots.';
  end if;
  if p_qty is null or p_qty <= 0 or p_qty <> round(p_qty, 2) then raise exception 'Type how many to take out of the lot.'; end if;
  if p_into is null or p_into <= 0 or p_into <> round(p_into, 2) then raise exception 'Type how many they fill.'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why (for example: poured 20 drums into 4 totes).'; end if;
  select * into s from public.inventory_lots where id = p_lot for update;
  if s.id is null or not s.on_sheet then raise exception 'That lot isn''t on FOAM LOTS any more.'; end if;
  if s.product_id = p_product then raise exception 'Pick a different product.'; end if;
  select * into sp from public.products where id = s.product_id;
  select * into tp from public.products where id = p_product;
  if tp.id is null or not (tp.active or tp.stock_of is not null) then raise exception 'Pick the product they''re going into.'; end if;
  if coalesce(lower(sp.unit), '') = coalesce(lower(tp.unit), '') then
    raise exception 'Both come by the %: use Change product (one for one).', coalesce(sp.unit, '?');
  end if;
  if (upper(sp.sku) like '%ISO%') <> (upper(tp.sku) like '%ISO%') then raise exception 'ISO can only go into ISO, and resin into resin.'; end if;
  if not exists (select 1 from public.inventory i where i.branch_id = s.branch_id and i.product_id = p_product and i.on_sheet) then
    raise exception '% isn''t on this location''s COUNT SHEET yet. Add it there first.', tp.sku;
  end if;
  free := public.inventory_lot_free(s.id);
  if p_qty > free then
    raise exception 'Only % free on lot % (the rest is on open orders or held for a customer).', trim_scale(greatest(free, 0)), coalesce(nullif(s.lot_no, ''), '(no lot #)');
  end if;
  lot := coalesce(nullif(s.lot_no, ''), '(no lot #)');

  -- The empty totes used, off the shelf (an item counted by the each, not by lot).
  if p_empty is not null then
    select * into e from public.inventory where branch_id = s.branch_id and product_id = p_empty and on_sheet for update;
    if e.product_id is null then raise exception 'The empty totes aren''t on this location''s COUNT SHEET.'; end if;
    if exists (select 1 from public.inventory_lots x where x.branch_id = s.branch_id and x.product_id = p_empty) then
      raise exception 'The empty totes are counted by lot here; untick "Take the empty totes off the shelf".';
    end if;
    if coalesce(e.on_hand, 0) < p_into then
      raise exception 'Only % empty totes on the shelf. Untick "Take the empty totes off the shelf", or count them first.', trim_scale(coalesce(e.on_hand, 0));
    end if;
  end if;

  update public.inventory_lots set adj_unsynced = adj_unsynced - p_qty, updated_at = now() where id = s.id;

  -- The same lot # under the tote product: on FOAM LOTS already, or waiting to be added.
  select * into t from public.inventory_lots x
   where x.branch_id = s.branch_id and x.product_id = p_product and (x.on_sheet or x.add_to_sheet)
     and public.lot_key(x.lot_no) = public.lot_key(s.lot_no)
   order by x.on_sheet desc, x.id limit 1 for update;
  if t.id is not null and t.on_sheet then
    update public.inventory_lots set adj_unsynced = adj_unsynced + p_into, updated_at = now() where id = t.id;
    tid := t.id;
  elsif t.id is not null then
    update public.inventory_lots set starting = starting + p_into, updated_at = now() where id = t.id;
    tid := t.id;
  else
    insert into public.inventory_lots (branch_id, product_id, sku, lot_no, mfg, exp, starting, label, notes, on_sheet, add_to_sheet, sort)
    values (s.branch_id, p_product, tp.sku, s.lot_no, coalesce(s.mfg_set, s.mfg), coalesce(s.exp_set, s.exp), p_into, tp.name,
            'Filled from ' || trim_scale(p_qty) || ' ' || coalesce(sp.unit, '') || 's of ' || sp.sku || ' in the app', false, true, 100000)
    returning id into tid;
    made := true;
  end if;

  if p_empty is not null then
    update public.inventory set on_hand = coalesce(on_hand, 0) - p_into, updated_at = now(), updated_by_name = who
     where branch_id = s.branch_id and product_id = p_empty;
    insert into public.inventory_log (branch_id, kind, sku, message, qty_before, qty_after, by_name)
    values (s.branch_id, 'removed', e.sku, 'Removed ' || trim_scale(p_into) || ': filled with ' || tp.sku || ' lot ' || lot || '.', e.on_hand, coalesce(e.on_hand, 0) - p_into, who);
  end if;

  insert into public.inventory_lot_changes (branch_id, kind, lot_no, from_lot_id, to_lot_id, from_sku, to_sku, qty, qty_to, note, by_id, by_name)
  values (s.branch_id, 'product', s.lot_no, s.id, tid, sp.sku, tp.sku, p_qty, p_into, left(trim(p_note), 300), auth.uid(), who);
  insert into public.inventory_log (branch_id, kind, sku, message, by_name)
  values (s.branch_id, 'adjust', sp.sku, 'Lot ' || lot || ': ' || trim_scale(p_qty) || ' ' || coalesce(sp.unit, '') || 's poured into ' || trim_scale(p_into) || ' '
          || coalesce(tp.unit, '') || 's of ' || tp.sku || ' (Adj on FOAM LOTS). ' || left(trim(p_note), 200), who),
         (s.branch_id, 'adjust', tp.sku, 'Lot ' || lot || ': ' || trim_scale(p_into) || ' filled from ' || trim_scale(p_qty) || ' ' || coalesce(sp.unit, '') || 's of ' || sp.sku
          || case when made then ' (new row on FOAM LOTS).' else ' (Adj on FOAM LOTS).' end, who);
  update public.inventory_sheets set sync_wanted_at = now() where branch_id = s.branch_id;
  return trim_scale(p_qty) || ' ' || coalesce(sp.unit, '') || 's of lot ' || lot || ' went into ' || trim_scale(p_into) || ' ' || tp.sku || ' '
         || coalesce(tp.unit, '') || 's' || case when p_empty is not null then ', and ' || trim_scale(p_into) || ' empty totes came off the shelf' else '' end
         || '. The spreadsheet catches up within 2 minutes.';
end $fn$;

revoke all on function public.inventory_lot_repack(bigint, numeric, uuid, numeric, text, uuid) from public, anon;
grant execute on function public.inventory_lot_repack(bigint, numeric, uuid, numeric, text, uuid) to authenticated;

-- Check: should say 1 and 1.
select (select count(*) from pg_proc where proname = 'inventory_lot_repack') as "repack function (should be 1)",
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'inventory_lot_changes' and column_name = 'qty_to') as "qty_to column (should be 1)";
