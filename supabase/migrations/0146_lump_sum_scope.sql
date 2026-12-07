-- 0146: Lump sum quotes. Each option can keep its own "scope of work" (the one description a lump sum proposal shows
-- under its one price), typed or changed on the quote's Lump sum view. Empty means the proposal builds it from the
-- lines (each line's wording). The proposal page and PDF read it.
-- Run once in the Supabase SQL editor (new tab, paste, Run).

alter table public.ops_quote_options add column if not exists scope text;

-- The quote screen saves options by replacing them, so it sends each option's scope again after every save.
create or replace function public.ops_quote_options_scope(p_quote uuid, p_opts jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare
  v_co uuid := public.ops_company();
  v_o jsonb;
begin
  if not public.ops_is('owner', 'office', 'dispatcher', 'sales') then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from public.ops_quotes where id = p_quote and company_id = v_co) then raise exception 'Quote not found.'; end if;
  if exists (select 1 from public.ops_quotes where id = p_quote and status = 'signed') then raise exception 'This quote is signed.'; end if;
  for v_o in select * from jsonb_array_elements(coalesce(p_opts, '[]'::jsonb)) loop
    update public.ops_quote_options
       set scope = nullif(left(coalesce(v_o->>'scope', ''), 8000), '')
     where id = (v_o->>'id')::uuid and quote_id = p_quote and company_id = v_co;
  end loop;
end $fn$;
revoke all on function public.ops_quote_options_scope(uuid, jsonb) from public, anon;
grant execute on function public.ops_quote_options_scope(uuid, jsonb) to authenticated;

-- The proposal (the customer's link): the same as 0137, plus each option's scope.
create or replace function public.ops_proposal(p_token text, p_count boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  q public.ops_quotes;
  co public.companies;
  out jsonb;
begin
  if coalesce(length(p_token), 0) < 32 then return null; end if;
  select * into q from public.ops_quotes where public_token = p_token;
  if q.id is null then return null; end if;
  select * into co from public.companies where id = q.company_id and ops_enabled;
  if co.id is null then return null; end if;
  if p_count and q.status in ('sent', 'viewed') then
    update public.ops_quotes set view_count = view_count + 1, viewed_at = coalesce(viewed_at, now()),
           status = case when status = 'sent' then 'viewed' else status end
     where id = q.id;
    if q.viewed_at is null and q.lead_id is not null then
      insert into public.ops_notes (company_id, lead_id, customer_id, kind, body, created_by_name)
      values (q.company_id, q.lead_id, q.customer_id, 'system', 'The customer opened quote #' || q.number, 'Proposal');
    end if;
  end if;
  select jsonb_build_object(
    'quote', jsonb_build_object('id', q.id, 'number', q.number, 'title', q.title, 'status', q.status, 'intro', q.intro, 'terms', q.terms,
               'valid_until', q.valid_until, 'sent_at', q.sent_at, 'tax_rate', q.tax_rate, 'tax_exempt', q.tax_exempt, 'deposit_pct', q.deposit_pct,
               'totals', q.totals, 'signed_at', q.signed_at, 'signed_name', q.signed_name, 'signature', q.signature,
               'signed_option_id', q.signed_option_id, 'signed_addons', q.signed_addons, 'signed_total', q.signed_total,
               'declined_at', q.declined_at, 'bid_style', q.bid_style),
    'company', jsonb_build_object('name', coalesce(nullif(co.ops_settings->>'display_name', ''), co.name), 'logo_path', co.ops_logo_path,
               'phone', co.ops_settings->>'phone', 'email', co.ops_settings->>'email', 'website', co.ops_settings->>'website',
               'address', co.ops_settings->>'address', 'license_no', co.ops_settings->>'license_no', 'color', co.ops_settings->>'color',
               'show_line_prices', coalesce(case q.bid_style when 'lines' then true when 'lump' then false end,
                                            (co.ops_settings->>'show_line_prices')::boolean, false),
               'work_areas', coalesce(co.ops_settings->'work_areas', 'null'::jsonb)),
    'customer', (select jsonb_build_object('name', c.name, 'email', c.email, 'phone', c.phone) from public.ops_customers c where c.id = q.customer_id),
    'property', (select jsonb_build_object('street', p.street, 'city', p.city, 'state', p.state, 'zip', p.zip) from public.ops_properties p where p.id = q.property_id),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'note', o.note, 'scope', o.scope) order by o.sort) from public.ops_quote_options o where o.quote_id = q.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'option_id', l.option_id, 'area_code', l.area_code, 'kind', l.kind, 'name', l.name,
               'detail', l.detail, 'measure', l.measure, 'sqft', l.sqft, 'lf', l.lf, 'qty', l.qty, 'bf', l.bf, 'depth_in', l.depth_in,
               'r_value', l.r_value, 'price', l.price, 'product_id', l.product_id, 'description', l.description, 'sku', l.sku,
               'rate', l.rate, 'unit', l.unit) order by l.sort) from public.ops_quote_lines l where l.quote_id = q.id), '[]'::jsonb)
  ) into out;
  return out;
end $fn$;
revoke all on function public.ops_proposal(text, boolean) from public;
grant execute on function public.ops_proposal(text, boolean) to anon, authenticated;

-- New quotes start as line-item bids (the quote screen's "View as" switch changes it).
alter table public.ops_quotes alter column bid_style set default 'lines';

notify pgrst, 'reload schema';

select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_quote_options' and column_name = 'scope')
             and position('scope' in pg_get_functiondef('public.ops_proposal(text, boolean)'::regprocedure)) > 0
            then 'lump sum ready' else 'NOT updated' end as status;
