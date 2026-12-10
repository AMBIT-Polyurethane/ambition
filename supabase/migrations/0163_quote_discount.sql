-- 0163: a discount % on AMBIT-OPS quotes, with the contractor's own description.
--
-- Each quote can carry a discount: a description the customer reads ("Veteran discount", "Spring special") and a %.
-- It comes off the price before the surcharge and the tax, and shows on the customer's proposal, its PDF and the
-- invoices as its own line: "Veteran discount (10%)  -$420.00". The margin on the quote is after the discount, so a
-- discount that takes a quote under the lowest margin needs the owner's OK like any other low price.
-- Safe to run again.

alter table public.ops_quotes add column if not exists discount_pct numeric;
alter table public.ops_quotes add column if not exists discount_label text;

-- ---------------------------------------------------------------- saving a quote: the discount too
create or replace function public.ops_quote_save(p_quote uuid, p_fields jsonb, p_options jsonb, p_lines jsonb)
returns void
language plpgsql
set search_path to 'public'
as $fn$
declare
  q public.ops_quotes;
  co uuid := public.ops_company();
  o jsonb;
  l jsonb;
begin
  select * into q from public.ops_quotes where id = p_quote for update;
  if q.id is null then raise exception 'Quote not found.'; end if;
  if q.status = 'signed' then raise exception 'This quote is signed. Make a copy to change it.'; end if;
  update public.ops_quotes set
    title = left(nullif(trim(coalesce(p_fields->>'title', '')), ''), 140),
    property_id = nullif(p_fields->>'property_id', '')::uuid,
    price_level = case when p_fields->>'price_level' = 'builder' then 'builder' else 'retail' end,
    target_margin = nullif(p_fields->>'target_margin', '')::numeric,
    floor_margin = nullif(p_fields->>'floor_margin', '')::numeric,
    burden_pct = nullif(p_fields->>'burden_pct', '')::numeric,
    tax_rate = nullif(p_fields->>'tax_rate', '')::numeric,
    tax_labor = coalesce((p_fields->>'tax_labor')::boolean, false),
    tax_exempt = coalesce((p_fields->>'tax_exempt')::boolean, false),
    deposit_pct = nullif(p_fields->>'deposit_pct', '')::numeric,
    -- 0161: the surcharge (left as it is when the app doesn't send it).
    surcharge_pct = case when p_fields ? 'surcharge_pct'
                         then nullif(greatest(0, least(50, coalesce(nullif(p_fields->>'surcharge_pct', '')::numeric, 0))), 0)
                         else surcharge_pct end,
    surcharge_show = case when p_fields ? 'surcharge_show' then coalesce((p_fields->>'surcharge_show')::boolean, true) else surcharge_show end,
    surcharge_label = case when p_fields ? 'surcharge_label' then left(nullif(trim(coalesce(p_fields->>'surcharge_label', '')), ''), 60) else surcharge_label end,
    -- 0163: the discount (left as it is when the app doesn't send it).
    discount_pct = case when p_fields ? 'discount_pct'
                        then nullif(greatest(0, least(100, coalesce(nullif(p_fields->>'discount_pct', '')::numeric, 0))), 0)
                        else discount_pct end,
    discount_label = case when p_fields ? 'discount_label' then left(nullif(trim(coalesce(p_fields->>'discount_label', '')), ''), 80) else discount_label end,
    intro = left(nullif(p_fields->>'intro', ''), 4000),
    terms = left(nullif(p_fields->>'terms', ''), 8000),
    rep_id = nullif(p_fields->>'rep_id', '')::uuid,
    needs_approval = coalesce((p_fields->>'needs_approval')::boolean, false),
    -- A change after the owner's OK needs a new OK if it's still under the floor.
    approved_at = case when coalesce((p_fields->>'needs_approval')::boolean, false) then null else approved_at end,
    approved_by_name = case when coalesce((p_fields->>'needs_approval')::boolean, false) then null else approved_by_name end,
    totals = coalesce(p_fields->'totals', '{}'::jsonb)
  where id = p_quote;

  delete from public.ops_quote_lines where quote_id = p_quote;
  delete from public.ops_quote_options where quote_id = p_quote;
  for o in select * from jsonb_array_elements(coalesce(p_options, '[]'::jsonb)) loop
    insert into public.ops_quote_options (id, company_id, quote_id, name, note, sort)
    values ((o->>'id')::uuid, co, p_quote, left(coalesce(nullif(trim(o->>'name'), ''), 'Option'), 60), left(nullif(o->>'note', ''), 500), coalesce((o->>'sort')::int, 0));
  end loop;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    insert into public.ops_quote_lines (id, company_id, quote_id, option_id, sort, area_code, product_id, kind, name, detail, measure,
                                        sqft, lf, height_ft, qty, depth_in, r_value, framing, hours, waste_pct, units, unit, bf,
                                        cost_material, cost_labor, price, price_locked, takeoff_item_id)
    values ((l->>'id')::uuid, co, p_quote, nullif(l->>'option_id', '')::uuid, coalesce((l->>'sort')::int, 0), left(nullif(l->>'area_code', ''), 12),
            nullif(l->>'product_id', '')::uuid, coalesce(nullif(l->>'kind', ''), 'other'), left(coalesce(nullif(trim(l->>'name'), ''), 'Item'), 160),
            left(nullif(l->>'detail', ''), 400), coalesce(nullif(l->>'measure', ''), 'sqft'),
            nullif(l->>'sqft', '')::numeric, nullif(l->>'lf', '')::numeric, nullif(l->>'height_ft', '')::numeric, nullif(l->>'qty', '')::numeric,
            nullif(l->>'depth_in', '')::numeric, nullif(l->>'r_value', '')::numeric, left(nullif(l->>'framing', ''), 10), nullif(l->>'hours', '')::numeric,
            nullif(l->>'waste_pct', '')::numeric, nullif(l->>'units', '')::numeric, left(nullif(l->>'unit', ''), 20), nullif(l->>'bf', '')::numeric,
            coalesce(nullif(l->>'cost_material', '')::numeric, 0), coalesce(nullif(l->>'cost_labor', '')::numeric, 0),
            coalesce(nullif(l->>'price', '')::numeric, 0), coalesce((l->>'price_locked')::boolean, false), nullif(l->>'takeoff_item_id', '')::uuid);
  end loop;
end $fn$;

-- ---------------------------------------------------------------- the customer's proposal: the discount too
create or replace function public.ops_proposal_json(p_quote uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $fn$
declare
  q      public.ops_quotes;
  co     public.companies;
  v_pct  numeric;
  v_hide boolean;
  v_f    numeric;
  v_tot  jsonb;
  v_lines jsonb;
begin
  select * into q from public.ops_quotes where id = p_quote;
  if q.id is null then return null; end if;
  select * into co from public.companies where id = q.company_id and ops_enabled;
  if co.id is null then return null; end if;
  v_pct  := coalesce(q.surcharge_pct, 0);
  v_hide := v_pct > 0 and not coalesce(q.surcharge_show, true);
  v_f    := 1 + v_pct / 100;

  v_tot := jsonb_build_object(
    'options', coalesce((
      select jsonb_object_agg(e.k, jsonb_build_object(
               'price', case when v_hide then round(coalesce((e.v->>'price')::numeric, 0) - coalesce((e.v->>'discount')::numeric, 0)
                                                    + coalesce((e.v->>'surcharge')::numeric, 0), 2)
                                              + round(coalesce((e.v->>'discount')::numeric, 0) * v_f, 2)
                             else coalesce((e.v->>'price')::numeric, 0) end,
               'discount', case when v_hide then round(coalesce((e.v->>'discount')::numeric, 0) * v_f, 2) else coalesce((e.v->>'discount')::numeric, 0) end,
               'surcharge', case when v_hide then 0 else coalesce((e.v->>'surcharge')::numeric, 0) end,
               'min_adj', case when v_hide then round(coalesce((e.v->>'min_adj')::numeric, 0) * v_f, 2) else coalesce((e.v->>'min_adj')::numeric, 0) end,
               'tax', coalesce((e.v->>'tax')::numeric, 0),
               'total', coalesce((e.v->>'total')::numeric, 0),
               'deposit', coalesce((e.v->>'deposit')::numeric, 0)))
        from jsonb_each(coalesce(q.totals->'options', '{}'::jsonb)) as e(k, v)), '{}'::jsonb),
    'addons', coalesce((
      select jsonb_object_agg(e.k, jsonb_build_object(
               'price', case when v_hide then round(coalesce((e.v->>'price')::numeric, 0) - coalesce((e.v->>'discount')::numeric, 0)
                                                    + coalesce((e.v->>'surcharge')::numeric, 0), 2)
                                              + round(coalesce((e.v->>'discount')::numeric, 0) * v_f, 2)
                             else coalesce((e.v->>'price')::numeric, 0) end,
               'discount', case when v_hide then round(coalesce((e.v->>'discount')::numeric, 0) * v_f, 2) else coalesce((e.v->>'discount')::numeric, 0) end,
               'surcharge', case when v_hide then 0 else coalesce((e.v->>'surcharge')::numeric, 0) end,
               'tax', coalesce((e.v->>'tax')::numeric, 0),
               'total', coalesce((e.v->>'total')::numeric, 0)))
        from jsonb_each(coalesce(q.totals->'addons', '{}'::jsonb)) as e(k, v)), '{}'::jsonb),
    'surcharge', case when v_pct > 0 and not v_hide
                      then jsonb_build_object('pct', v_pct, 'label', coalesce(nullif(trim(q.surcharge_label), ''), 'Surcharge'))
                      else null end,
    -- 0163: the discount's name and % (its amount is in each option and add-on).
    'discount', case when coalesce(q.discount_pct, 0) > 0
                     then jsonb_build_object('pct', q.discount_pct, 'label', coalesce(nullif(trim(q.discount_label), ''), 'Discount'))
                     else null end);

  with base as (
    select l.*, case when v_hide then round(l.price * v_f, 2) else l.price end as sp,
           row_number() over (partition by l.option_id order by abs(l.price) desc, l.sort, l.id) as rn
      from public.ops_quote_lines l
     where l.quote_id = q.id
  ), fix as (
    -- What rounding left over on each option (only when the surcharge is hidden, and only cents).
    select b.option_id,
           round(coalesce((v_tot->'options'->(b.option_id::text)->>'price')::numeric, 0)
                 - coalesce((v_tot->'options'->(b.option_id::text)->>'min_adj')::numeric, 0) - sum(b.sp), 2) as d
      from base b
     where v_hide and b.option_id is not null
     group by b.option_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'option_id', b.option_id, 'area_code', b.area_code, 'kind', b.kind, 'name', b.name,
           'detail', b.detail, 'measure', b.measure, 'sqft', b.sqft, 'lf', b.lf, 'qty', b.qty, 'bf', b.bf, 'depth_in', b.depth_in,
           'r_value', b.r_value,
           'price', b.sp + case when b.rn = 1 and abs(coalesce(f.d, 0)) < 1 then coalesce(f.d, 0) else 0 end,
           'product_id', b.product_id, 'description', b.description, 'sku', b.sku,
           'rate', case when v_hide and b.rate is not null then round(b.rate * v_f, 4) else b.rate end,
           'unit', b.unit) order by b.sort), '[]'::jsonb)
    into v_lines
    from base b left join fix f on f.option_id = b.option_id;

  return jsonb_build_object(
    'quote', jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'status', q.status, 'intro', q.intro, 'terms', q.terms,
               'valid_until', q.valid_until, 'sent_at', q.sent_at, 'tax_rate', q.tax_rate, 'tax_exempt', q.tax_exempt, 'deposit_pct', q.deposit_pct,
               'totals', v_tot, 'signed_at', q.signed_at, 'signed_name', q.signed_name, 'signature', q.signature,
               'signed_option_id', q.signed_option_id, 'signed_addons', q.signed_addons, 'signed_total', q.signed_total,
               'declined_at', q.declined_at, 'bid_style', q.bid_style,
               -- 0162: a color-coded takeoff report is attached (the customer opens it from the proposal).
               'report', exists (select 1 from public.takeoffs t where t.id = q.report_takeoff_id and t.ops_company_id = q.company_id)),
    'company', jsonb_build_object('name', coalesce(nullif(co.ops_settings->>'display_name', ''), co.name), 'logo_path', co.ops_logo_path,
               'phone', co.ops_settings->>'phone', 'email', co.ops_settings->>'email', 'website', co.ops_settings->>'website',
               'address', co.ops_settings->>'address', 'license_no', co.ops_settings->>'license_no', 'color', co.ops_settings->>'color',
               'show_line_prices', coalesce(case q.bid_style when 'lines' then true when 'lump' then false end,
                                            (co.ops_settings->>'show_line_prices')::boolean, false),
               'work_areas', coalesce(co.ops_settings->'work_areas', 'null'::jsonb)),
    'customer', (select jsonb_build_object('name', c.name, 'email', c.email, 'phone', c.phone) from public.ops_customers c where c.id = q.customer_id),
    'property', (select jsonb_build_object('street', p.street, 'city', p.city, 'state', p.state, 'zip', p.zip) from public.ops_properties p where p.id = q.property_id),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'note', o.note, 'scope', o.scope) order by o.sort)
                           from public.ops_quote_options o where o.quote_id = q.id), '[]'::jsonb),
    'lines', v_lines);
end $fn$;
revoke all on function public.ops_proposal_json(uuid) from public, anon, authenticated;

-- Status: the new columns are in and the functions know about them.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_quotes'
          and column_name in ('discount_pct', 'discount_label')) as discount_columns,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('ops_quote_save', 'ops_proposal_json')
           and pg_get_functiondef(p.oid) like '%discount%') as functions_updated;
