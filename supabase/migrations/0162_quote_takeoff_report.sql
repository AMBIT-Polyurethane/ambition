-- 0162: attach a takeoff's color-coded report to an AMBIT-OPS quote.
--
-- On the quote screen, "Attach a takeoff report" picks one of the company's takeoffs. The customer's proposal then
-- has a button that opens the report (the envelope painted on the elevations, the 3D envelope and, if the
-- contractor wants, what was measured), with the contractor's name on it. Only the company's own takeoffs can be
-- attached. Safe to run again.

alter table public.ops_quotes add column if not exists report_takeoff_id uuid references public.takeoffs(id) on delete set null;
alter table public.ops_quotes add column if not exists report_measures boolean not null default true;

-- Attach (or, with a null takeoff, take off) the report. Owner, office, sales and dispatch can.
create or replace function public.ops_quote_attach_report(p_quote uuid, p_takeoff uuid, p_measures boolean default true)
returns text
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  q public.ops_quotes;
  v_name text;
begin
  select * into q from public.ops_quotes where id = p_quote for update;
  if q.id is null or q.company_id is distinct from public.ops_company() then raise exception 'Quote not found.'; end if;
  if not public.ops_is('owner', 'office', 'sales', 'dispatcher') then raise exception 'You can''t change quotes.'; end if;
  if p_takeoff is not null then
    select t.name into v_name from public.takeoffs t where t.id = p_takeoff and t.ops_company_id = q.company_id and not t.is_template;
    if v_name is null then raise exception 'That takeoff isn''t one of your company''s.'; end if;
  end if;
  update public.ops_quotes set report_takeoff_id = p_takeoff, report_measures = coalesce(p_measures, true) where id = q.id;
  return coalesce(v_name, '');
end $fn$;
revoke all on function public.ops_quote_attach_report(uuid, uuid, boolean) from public, anon;
grant execute on function public.ops_quote_attach_report(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- the customer's proposal says when a report is attached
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
               'price', case when v_hide then round(coalesce((e.v->>'price')::numeric, 0) + coalesce((e.v->>'surcharge')::numeric, 0), 2)
                             else coalesce((e.v->>'price')::numeric, 0) end,
               'surcharge', case when v_hide then 0 else coalesce((e.v->>'surcharge')::numeric, 0) end,
               'min_adj', case when v_hide then round(coalesce((e.v->>'min_adj')::numeric, 0) * v_f, 2) else coalesce((e.v->>'min_adj')::numeric, 0) end,
               'tax', coalesce((e.v->>'tax')::numeric, 0),
               'total', coalesce((e.v->>'total')::numeric, 0),
               'deposit', coalesce((e.v->>'deposit')::numeric, 0)))
        from jsonb_each(coalesce(q.totals->'options', '{}'::jsonb)) as e(k, v)), '{}'::jsonb),
    'addons', coalesce((
      select jsonb_object_agg(e.k, jsonb_build_object(
               'price', case when v_hide then round(coalesce((e.v->>'price')::numeric, 0) + coalesce((e.v->>'surcharge')::numeric, 0), 2)
                             else coalesce((e.v->>'price')::numeric, 0) end,
               'surcharge', case when v_hide then 0 else coalesce((e.v->>'surcharge')::numeric, 0) end,
               'tax', coalesce((e.v->>'tax')::numeric, 0),
               'total', coalesce((e.v->>'total')::numeric, 0)))
        from jsonb_each(coalesce(q.totals->'addons', '{}'::jsonb)) as e(k, v)), '{}'::jsonb),
    'surcharge', case when v_pct > 0 and not v_hide
                      then jsonb_build_object('pct', v_pct, 'label', coalesce(nullif(trim(q.surcharge_label), ''), 'Surcharge'))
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

-- Status: the new columns and the attach function are in.
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_quotes'
          and column_name in ('report_takeoff_id', 'report_measures')) as report_columns,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'ops_quote_attach_report') as attach_function;
