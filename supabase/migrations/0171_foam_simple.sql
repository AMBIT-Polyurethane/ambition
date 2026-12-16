-- 0171  Contractors bid and stock foam simply (Dec 16 2026).
--   * One Cost HUB product per foam line: "Open Cell (AMBI-SEAL 5.0)" and "Closed Cell (AMBI-TITE 204 HFO)".
--     Each contractor's Winter and Summer items are merged into one (the one their quotes use, or the one with a
--     cost), keeping its cost and depth chart. Quotes, jobs, work orders, services, saved groups and packages that
--     used the other one now use the kept one; the other is turned off and named "(merged)". Both blends' SKUs stay
--     on the product, so only the AMBIT order asks Winter or Summer.
--   * Roofing foam: "Roofing Foam (AMBI-ROOF 2.8)" for every contractor that doesn't have one, at AMBIT's 2,800
--     board feet a set, with its coverage chart (1/2" to 4" by the half inch; sq ft per set comes from the yield).
--   * Stock: foam is ISO, Open Cell, Closed Cell and Roofing Foam in drums, with no maker, lot or blend.
--     ops_stock_norm() maps an item to its group; AMBIT deliveries, "Add stock" and work orders use it. Rows already
--     there are folded into their group (an emptied row is left at 0 and isn't listed).
-- Safe to run more than once. ASCII only.

-- ---------- stock groups ----------
create or replace function public.ops_stock_norm(p_item jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  k text := upper(trim(coalesce(p_item->>'item_key', '')));
  n text := coalesce(p_item->>'name', '');
  g text;
  nm text;
begin
  if k like 'FOAM:%' then return p_item; end if;
  if k = 'ISO' or k like 'ISO-%' or n ~* '(^|[^a-z])(iso|pmdi|mdi)([^a-z]|$)' or n ~* 'a[- ]side' then g := 'FOAM:ISO'; nm := 'ISO';
  elsif k like 'AMB-SEAL%' or k like 'AMBI-SEAL%' or n ~* 'ambi-?seal|open[- ]cell' then g := 'FOAM:OC'; nm := 'Open Cell';
  elsif k like 'AMB-TITE%' or k like 'AMBI-TITE%' or n ~* 'ambi-?tite|closed[- ]cell' then g := 'FOAM:CC'; nm := 'Closed Cell';
  elsif k like 'AMB-ROOF%' or n ~* 'ambi-?roof|roofing foam' then g := 'FOAM:ROOF'; nm := 'Roofing Foam';
  else return p_item;
  end if;
  return jsonb_build_object('item_key', g, 'product_id', null, 'ops_product_id', null, 'name', nm, 'unit', 'drum');
end $$;

-- "Add stock" by hand: foam goes in by its group, no maker or lot.
create or replace function public.ops_stock_add(p_kind text, p_place uuid, p_item jsonb, p_maker text, p_lot text, p_qty numeric, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  co uuid := public.ops_company();
  it jsonb := public.ops_stock_norm(p_item);
  foam boolean := (it->>'item_key') like 'FOAM:%';
begin
  if not public.ops_is('owner', 'office', 'dispatcher') then raise exception 'Only the office or dispatch can change stock.'; end if;
  if not public.ops_place_ok(co, p_kind, p_place) then raise exception 'Pick the shop or rig.'; end if;
  if coalesce(p_qty, 0) <= 0 or p_qty > 100000 then raise exception 'Type how many.'; end if;
  perform public.ops_stock_bump(co, p_kind, p_place, it, case when foam then '' else p_maker end, case when foam then '' else p_lot end,
          p_qty, 'received', coalesce(nullif(trim(p_note), ''), 'Added by hand'), null, null, public.my_name());
end $$;

-- AMBIT orders land in the contractor's shop: foam by its group (ISO, Open Cell, Closed Cell, Roofing Foam).
create or replace function public.ops_ambit_delivery(p_order uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  loc uuid;
  it record;
  ln record;
  rest numeric;
  n int := 0;
  base text;
  item jsonb;
  foam boolean;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null or o.company_id is null or o.status <> 'completed' then return 0; end if;
  if not exists (select 1 from public.companies where id = o.company_id and ops_enabled) then return 0; end if;
  if exists (select 1 from public.ops_stock_moves where order_id = o.id and kind = 'ambit_delivery') then return 0; end if;
  select id into loc from public.ops_locations where company_id = o.company_id order by sort, created_at limit 1;
  if loc is null then return 0; end if;
  for it in
    select i.* from public.order_items i
      left join public.products p on p.id = i.product_id
     where i.order_id = o.id and coalesce(i.qty, 0) > 0
       and coalesce(p.category_id, '') not in ('guns-and-parts', 'guns-parts', 'tools-and-accessories')
  loop
    base := upper(trim(coalesce(it.sku, '')));
    if base = '' then continue; end if;
    item := public.ops_stock_norm(jsonb_build_object('item_key', case when base like 'ISO-%' then 'ISO' else base end,
                                                      'product_id', it.product_id, 'name', it.name, 'unit', it.unit));
    foam := (item->>'item_key') like 'FOAM:%';
    rest := it.qty;
    if not foam then
      for ln in
        select l.sku, coalesce(l.lot_no, '') as lot_no, sum(l.qty) as qty
          from public.inventory_lines l
         where l.order_item_id = it.id and coalesce(l.state, '') <> 'cancelled' and coalesce(l.lot_no, '') <> ''
         group by l.sku, coalesce(l.lot_no, '')
      loop
        perform public.ops_stock_bump(o.company_id, 'location', loc, item, '', ln.lot_no, least(ln.qty, rest),
                'ambit_delivery', 'AMBIT order ORD-' || o.order_no, o.id, null, 'AMBIT');
        rest := rest - least(ln.qty, rest);
        n := n + 1;
      end loop;
    end if;
    if rest > 0 then
      perform public.ops_stock_bump(o.company_id, 'location', loc, item, '', '', rest,
              'ambit_delivery', 'AMBIT order ORD-' || o.order_no, o.id, null, 'AMBIT');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.ops_ambit_delivery(uuid) from public, anon, authenticated;

-- A work order takes foam off the rig (or its shop) by its group; the lots the crew typed stay on the work order.
create or replace function public.ops_wo_take(p_co uuid, p_trip uuid, p_rig uuid, p_job_no int, p_lines jsonb, p_qty numeric, p_by text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  shop  uuid;
  ln    jsonb;
  nk    jsonb;
  k     text;
  mk    text;
  lt    text;
  st    public.ops_stock;
  out   jsonb := '[]'::jsonb;
begin
  if p_rig is null or coalesce(p_qty, 0) <= 0 then return out; end if;
  select location_id into shop from public.ops_rigs where id = p_rig;
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    st := null;
    nk := public.ops_stock_norm(jsonb_build_object('item_key', ln->>'item_key', 'name', coalesce(ln->>'name', '')));
    k := nk->>'item_key';
    mk := case when k like 'FOAM:%' then '' else coalesce(ln->>'maker', '') end;
    lt := case when k like 'FOAM:%' then '' else coalesce(ln->>'lot', '') end;
    select * into st from public.ops_stock
     where company_id = p_co and place_kind = 'rig' and place_id = p_rig and item_key = k and maker = mk and lot_no = lt and qty > 0 limit 1;
    if st.id is null and shop is not null then
      select * into st from public.ops_stock
       where company_id = p_co and place_kind = 'location' and place_id = shop and item_key = k and maker = mk and lot_no = lt and qty > 0 limit 1;
    end if;
    if st.id is null then continue; end if;   -- not in the app's stock: recorded on the work order only
    perform public.ops_stock_bump(p_co, st.place_kind, st.place_id,
            jsonb_build_object('item_key', st.item_key, 'product_id', st.product_id, 'ops_product_id', st.ops_product_id, 'name', st.name, 'unit', st.unit),
            st.maker, st.lot_no, -p_qty, 'used', 'Job #' || p_job_no || ' work order', null, p_trip, p_by);
    out := out || jsonb_build_object('place', st.place_kind, 'place_id', st.place_id, 'item_key', st.item_key, 'product_id', st.product_id,
                                     'ops_product_id', st.ops_product_id, 'name', st.name, 'unit', st.unit, 'maker', st.maker, 'lot', st.lot_no, 'qty', p_qty);
  end loop;
  return out;
end $$;

-- Stock already there: each place's foam folded into one row per group.
create temp table _st on commit drop as
  select s.id, s.company_id, s.place_kind, s.place_id, s.item_key, s.qty,
         public.ops_stock_norm(jsonb_build_object('item_key', s.item_key, 'name', s.name)) as j
    from public.ops_stock s;
with grp as (
  select company_id, place_kind, place_id, j->>'item_key' as gk, j->>'name' as nm,
         (array_agg(id order by (item_key = j->>'item_key') desc, id))[1] as keep, sum(qty) as total
    from _st where (j->>'item_key') like 'FOAM:%'
   group by 1, 2, 3, 4, 5
)
update public.ops_stock s
   set item_key = grp.gk, name = grp.nm, unit = 'drum', maker = '', lot_no = '', product_id = null, ops_product_id = null,
       qty = grp.total, updated_at = now()
  from grp
 where s.id = grp.keep;
update public.ops_stock s set qty = 0, updated_at = now()
  from _st t
 where s.id = t.id and (t.j->>'item_key') like 'FOAM:%' and s.item_key not like 'FOAM:%';
update public.ops_stock_min m
   set item_key = public.ops_stock_norm(jsonb_build_object('item_key', m.item_key, 'name', m.name))->>'item_key',
       name = public.ops_stock_norm(jsonb_build_object('item_key', m.item_key, 'name', m.name))->>'name',
       unit = 'drum', product_id = null
 where m.item_key not like 'FOAM:%'
   and (public.ops_stock_norm(jsonb_build_object('item_key', m.item_key, 'name', m.name))->>'item_key') like 'FOAM:%'
   and not exists (select 1 from public.ops_stock_min x where x.company_id = m.company_id
                    and x.item_key = public.ops_stock_norm(jsonb_build_object('item_key', m.item_key, 'name', m.name))->>'item_key');

-- ---------- one Open Cell and one Closed Cell per contractor ----------
create temp table _pair on commit drop as
  select p.company_id, p.kind,
         (array_agg(p.id order by (select count(*) from public.ops_quote_lines l where l.product_id = p.id) desc,
                                  (p.cost is not null) desc, (p.name ~* 'summer') desc, p.created_at))[1] as keep,
         array_agg(p.id) as ids,
         array_agg(distinct p.sku) filter (where p.sku is not null) as skus
    from public.ops_products p
   where p.active and p.kind in ('foam_oc', 'foam_cc') and p.name ~* '(winter|summer)'
   group by 1, 2;
update public.ops_products p
   set name = case p.kind when 'foam_oc' then 'Open Cell (AMBI-SEAL 5.0)' else 'Closed Cell (AMBI-TITE 204 HFO)' end,
       ambit_skus = array['ISO'] || coalesce((select array_agg(x order by x) from unnest(x2.skus) x), array[]::text[]),
       updated_at = now()
  from _pair x2
 where p.id = x2.keep;
update public.ops_quote_lines l set product_id = x.keep from _pair x where l.product_id = any(x.ids) and l.product_id <> x.keep;
update public.ops_job_lines l set product_id = x.keep from _pair x where l.product_id = any(x.ids) and l.product_id <> x.keep;
update public.ops_wo_materials l set ops_product_id = x.keep from _pair x where l.ops_product_id = any(x.ids) and l.ops_product_id <> x.keep;
update public.ops_wo_areas l set ops_product_id = x.keep from _pair x where l.ops_product_id = any(x.ids) and l.ops_product_id <> x.keep;
update public.ops_stock l set ops_product_id = x.keep from _pair x where l.ops_product_id = any(x.ids) and l.ops_product_id <> x.keep;
update public.ops_service_templates l set product_id = x.keep from _pair x where l.product_id = any(x.ids) and l.product_id <> x.keep;
update public.ops_cost_package_items l set product_id = x.keep from _pair x where l.product_id = any(x.ids) and l.product_id <> x.keep;
update public.ops_packages pk
   set lines = replace(pk.lines::text, d.id::text, x.keep::text)::jsonb
  from _pair x cross join lateral unnest(x.ids) as d(id)
 where x.kind = 'foam_oc' and d.id <> x.keep and pk.company_id = x.company_id and pk.lines::text like '%' || d.id::text || '%';
update public.ops_packages pk
   set lines = replace(pk.lines::text, d.id::text, x.keep::text)::jsonb
  from _pair x cross join lateral unnest(x.ids) as d(id)
 where x.kind = 'foam_cc' and d.id <> x.keep and pk.company_id = x.company_id and pk.lines::text like '%' || d.id::text || '%';
update public.ops_products p set active = false, name = p.name || ' (merged)', updated_at = now()
  from _pair x where p.id = any(x.ids) and p.id <> x.keep;

-- ---------- roofing foam with its coverage chart ----------
insert into public.ops_products (company_id, product_id, ambit_skus, kind, name, sku, unit, cost, cost_source, cost_note, yield_bf, lb_per_set,
                                 waste_pct, price_unit, active, sort, item_type, category, buy_unit, buy_per_stock, labor_rate, labor_unit, margin_pct, preset)
select c.company_id, (select id from public.products where upper(sku) = 'AMB-ROOF-28' limit 1), array['ISO', 'AMB-ROOF-28'], 'foam_roof',
       'Roofing Foam (AMBI-ROOF 2.8)', 'AMB-ROOF-28', 'set', null, 'manual', 'Type your AMBIT cost', 2800, coalesce(cc.lb_per_set, 975),
       coalesce(cc.waste_pct, 10), 'bf', true, coalesce(cc.sort, 0) + 1, 'product', 'foam', coalesce(cc.buy_unit, 'lb'),
       coalesce(cc.buy_per_stock, cc.lb_per_set, 975), cc.labor_rate, coalesce(cc.labor_unit, 'set'), cc.margin_pct, 'foam_roof'
  from (select distinct company_id from public.ops_products where kind in ('foam_oc', 'foam_cc')) c
  left join lateral (select * from public.ops_products o where o.company_id = c.company_id and o.kind = 'foam_cc' and o.active order by o.created_at limit 1) cc on true
 where not exists (select 1 from public.ops_products r where r.company_id = c.company_id and r.kind = 'foam_roof');
insert into public.ops_cost_depths (company_id, product_id, depth_in, r_value, labor_sqft, coverage_sqft)
select r.company_id, r.id, d, null, null, null
  from public.ops_products r cross join unnest(array[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]::numeric[]) as d
 where r.kind = 'foam_roof'
on conflict (product_id, depth_in) do nothing;

select
  (select count(*) from public.ops_products where active and kind = 'foam_oc') as "open cell products (one per contractor)",
  (select count(*) from public.ops_products where active and kind = 'foam_cc') as "closed cell products",
  (select count(*) from public.ops_products where active and kind = 'foam_roof') as "roofing foam products",
  (select count(*) from public.ops_stock where qty <> 0 and item_key like 'FOAM:%') as "foam stock rows";
