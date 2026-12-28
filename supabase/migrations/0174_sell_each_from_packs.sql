-- 0174: an item sold by the bundle can also be sold one at a time (Dec 28, 2026).
--
-- First item: VB22X48, GreenGuard foam attic rafter vents, 50 vents per bundle. The warehouses already count
-- single vents (1,350-1,600 at each location), so the item's unit becomes "each" and stock stays as counted.
-- The each price is the bundle price split evenly (no markup for breaking a bundle): $41.80 / 50 = $0.836.
-- pack_qty / pack_unit let people still order whole bundles: the order screen and ADC turn "2 bundles" into 100.
--
-- Prices can now be a fraction of a cent, so the price columns keep 4 decimals (no view uses them).
-- The location spreadsheets keep their Sell Price and Weight per bundle; the sync divides by pack_qty.

alter table public.products alter column list_price type numeric(12,4);
alter table public.products alter column sale_price type numeric(12,4);
alter table public.products alter column msrp type numeric(12,4);
alter table public.inventory alter column sell_price type numeric(12,4);
alter table public.web_sale_items alter column price type numeric(12,4);

alter table public.products add column if not exists pack_qty integer;
alter table public.products add column if not exists pack_unit text;
do $$ begin
  alter table public.products add constraint products_pack_qty_ck check (pack_qty is null or pack_qty between 2 and 100000);
exception when duplicate_object then null; end $$;
comment on column public.products.pack_qty is
  'Sold one at a time (unit = each, priced each) and also by the pack: how many come in one pack (VB22X48: 50).';
comment on column public.products.pack_unit is
  'What one pack is called: bundle, box, bag, case. The order screen and ADC offer "Each" or this.';

-- VB22X48: bundle -> each. Only runs once (while the item is still sold by the bundle).
do $$
declare v_id uuid;
begin
  select id into v_id from public.products where sku = 'VB22X48' and unit = 'bundle';
  if v_id is null then return; end if;
  update public.products
     set unit = 'each', pack_qty = 50, pack_unit = 'bundle',
         list_price = round(list_price / 50, 4),
         sale_price = round(sale_price / 50, 4),
         msrp = round(msrp / 50, 4),
         updated_at = now()
   where id = v_id;
  update public.inventory
     set sell_price = round(sell_price / 50, 4),
         unit_weight = round(unit_weight / 50, 3)
   where product_id = v_id;
  update public.web_sale_items set price = round(price / 50, 4) where product_id = v_id;
end $$;

-- ADC: how many come in a pack, so the store can offer "Each" or "Bundle of 50" (read next to adc_catalog()).
create or replace function public.adc_packs()
returns table (id uuid, pack_qty integer, pack_unit text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select pr.id, pr.pack_qty, coalesce(nullif(trim(pr.pack_unit), ''), 'pack')
    from public.products pr
    left join public.categories c on c.id = pr.category_id
   where pr.pack_qty is not null and pr.active
     and not coalesce(pr.admin_only, false) and not coalesce(c.admin_only, false) and not pr.adc_hide
$function$;
grant execute on function public.adc_packs() to anon, authenticated, service_role;

select 'Update 0174 done: VB22X48 sells by the vent or by the bundle of 50.' as status;
