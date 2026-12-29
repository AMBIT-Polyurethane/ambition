-- 0175: an admin can type a custom price on a line when placing an order (Dec 29, 2026).
--
-- First use: a drop ship of 3 mil 20' x 100' poly sheeting from AFCAT to Kool Foam at $45.68 a roll.
-- The order screen sends the typed prices right after place_order; this function puts them on the lines
-- (price_source = 'custom') before the customer's approval email or the order desk email goes out.
-- order_autoprice now leaves those lines alone, so changing the quantity later keeps the custom price.
-- The order desk still sees the price filled in on Sales Order # & prices, and tax and freight stay on the invoice.
-- Nothing else changes: no line has price_source = 'custom' until an admin types one.

create or replace function public.order_custom_prices(p_order uuid, p_prices jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  o   public.orders;
  e   jsonb;
  pid uuid;
  pr  numeric;
  hit int;
  n   int := 0;
begin
  if not public.is_admin() then raise exception 'Only an admin can set a custom price.'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status in ('cancelled', 'completed') then raise exception 'This order is %.', o.status; end if;
  if o.priced_at is not null then raise exception 'The order desk already entered the invoice prices. Change them in Sales Order # & prices.'; end if;
  if jsonb_typeof(p_prices) is distinct from 'array' then raise exception 'Prices are missing.'; end if;
  for e in select * from jsonb_array_elements(p_prices) loop
    begin
      pid := (e->>'product_id')::uuid;
      pr := round((e->>'price')::numeric, 4);
    exception when others then
      raise exception 'A custom price isn''t a number: %', e->>'price';
    end;
    if pid is null or pr is null then continue; end if;
    if pr < 0 then raise exception 'A price can''t be below zero.'; end if;
    if pr > 1000000 then raise exception 'That custom price is too big: %', pr; end if;
    update public.order_items
       set unit_price = pr, line_total = round(pr * qty, 2), price_parts = null, price_source = 'custom'
     where order_id = p_order and product_id = pid;
    get diagnostics hit = row_count;
    n := n + hit;
  end loop;
  update public.orders
     set est_subtotal = coalesce((select sum(i.line_total) from public.order_items i where i.order_id = p_order and i.line_total is not null), 0),
         has_customer_pricing = exists (select 1 from public.order_items i where i.order_id = p_order and i.customer_priced and i.unit_price is null)
   where id = p_order;
  return jsonb_build_object('lines', n);
end $function$;

revoke all on function public.order_custom_prices(uuid, jsonb) from public, anon;
grant execute on function public.order_custom_prices(uuid, jsonb) to authenticated;

-- order_autoprice: the same as before, except lines with a custom price are skipped.
CREATE OR REPLACE FUNCTION public.order_autoprice(p_order uuid, p_item bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o      public.orders;
  it     record;
  pr     record;
  u      numeric;
  day    date;
  resins jsonb := '[]'::jsonb;
  rs     jsonb;
  iso    record;
  left_q numeric;
  take   numeric;
  parts  jsonb;
  tot    numeric;
  first_lb numeric;
  own_lb numeric;
  iso_lbs numeric;
  same   boolean;
  p0     numeric;
begin
  select * into o from public.orders where id = p_order;
  if o.id is null or o.company_id is null or o.status = 'cancelled' or coalesce(o.kind, 'sale') <> 'sale' then return; end if;
  perform public.price_apply_due();
  day := (o.created_at at time zone 'America/Chicago')::date;
  if day < (now() at time zone 'America/Chicago')::date then day := (now() at time zone 'America/Chicago')::date; end if;

  -- Every line but ISO (and keep each resin's $/lb for the ISO that goes with it).
  for it in
    select i.id, i.qty, i.unit_price, i.product_id, i.sku, i.unit, p.category_id, i.price_source
      from public.order_items i left join public.products p on p.id = i.product_id
     where i.order_id = p_order order by i.id
  loop
    if it.product_id is null then continue; end if;
    select * into pr from public.price_for(o.company_id, it.product_id, day);
    if it.category_id = 'ambit-foam' and it.unit ~* '^drums?$' then
      if it.sku ~* '^ISO' then continue; end if;
      resins := resins || jsonb_build_object('id', it.id, 'qty', it.qty, 'lb', case when pr.basis = 'lb' then pr.price end);
    end if;
    -- 0175: a custom price an admin typed when placing the order stays put.
    if it.price_source = 'custom' then continue; end if;
    if not (o.priced_at is null or it.id = p_item) then continue; end if;
    if pr.price is null or (pr.source = 'base' and pr.basis = 'unit') then continue; end if;
    u := public.price_per_unit(pr.price, pr.basis, it.product_id);
    if u is null then continue; end if;
    update public.order_items set unit_price = u, line_total = round(u * qty, 2), price_parts = null, price_source = pr.source
     where id = it.id and (unit_price is distinct from u or line_total is distinct from round(u * qty, 2) or price_source is distinct from pr.source);
  end loop;

  -- ISO drums, by the resin each goes with (in order), like the order sheet pairs them.
  for iso in
    select i.id, i.qty, i.product_id, p.category_id
      from public.order_items i join public.products p on p.id = i.product_id
     where i.order_id = p_order and p.category_id = 'ambit-foam' and i.unit ~* '^drums?$' and i.sku ~* '^ISO'
       and i.price_source is distinct from 'custom'
     order by i.id
  loop
    if not (o.priced_at is null or iso.id = p_item) then continue; end if;
    iso_lbs := coalesce(public.price_lbs(iso.product_id), 500);
    select case when x.basis = 'lb' then x.price end into own_lb from public.price_for(o.company_id, iso.product_id, day) x where x.source = 'customer';
    first_lb := (select (r->>'lb')::numeric from jsonb_array_elements(resins) r where r->>'lb' is not null limit 1);
    left_q := iso.qty; parts := '[]'::jsonb; tot := 0;
    for rs in select * from jsonb_array_elements(resins) loop
      exit when left_q <= 0;
      take := least(left_q, (rs->>'qty')::numeric);
      if take <= 0 then continue; end if;
      if rs->>'lb' is null then parts := null; exit; end if;
      parts := parts || jsonb_build_object('with', (rs->>'id')::bigint, 'qty', take, 'price', round((rs->>'lb')::numeric * iso_lbs, 2));
      tot := tot + round((rs->>'lb')::numeric * iso_lbs, 2) * take;
      -- that resin's drums now have their ISO
      resins := (select jsonb_agg(case when (r->>'id') = (rs->>'id') then jsonb_set(r, '{qty}', to_jsonb((r->>'qty')::numeric - take)) else r end) from jsonb_array_elements(resins) r);
      left_q := left_q - take;
    end loop;
    if parts is null then continue; end if;
    if left_q > 0 then
      if coalesce(own_lb, first_lb) is null then continue; end if;
      parts := parts || jsonb_build_object('with', null, 'qty', left_q, 'price', round(coalesce(own_lb, first_lb) * iso_lbs, 2));
      tot := tot + round(coalesce(own_lb, first_lb) * iso_lbs, 2) * left_q;
    end if;
    if jsonb_array_length(parts) = 0 then continue; end if;
    p0 := (parts->0->>'price')::numeric;
    same := not exists (select 1 from jsonb_array_elements(parts) x where (x->>'price')::numeric <> p0);
    update public.order_items
       set unit_price = case when same then p0 else round(tot / qty, 2) end,
           line_total = round(tot, 2),
           price_parts = case when same or jsonb_array_length(parts) < 2 then null else parts end,
           price_source = 'customer'
     where id = iso.id;
  end loop;

  if o.priced_at is null then
    update public.orders
       set est_subtotal = coalesce((select sum(i.line_total) from public.order_items i where i.order_id = p_order and i.line_total is not null), 0),
           has_customer_pricing = exists (select 1 from public.order_items i where i.order_id = p_order and i.customer_priced and i.unit_price is null)
     where id = p_order
       and (est_subtotal, has_customer_pricing) is distinct from (
            coalesce((select sum(i.line_total) from public.order_items i where i.order_id = p_order and i.line_total is not null), 0),
            exists (select 1 from public.order_items i where i.order_id = p_order and i.customer_priced and i.unit_price is null));
  end if;
end $function$;
