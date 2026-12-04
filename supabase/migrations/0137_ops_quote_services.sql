-- 0137  AMBIT-OPS quotes: services with work areas and descriptions, custom entries, lump sum or line-item
--       bids, product documents with a quote, and costs filled in from AMBIT's pricing.
--   * ops_service_templates: services a quote line starts from ("Closed Cell Foam Insulation"): the product it
--     uses (or what kind), and its descriptions ({depth}, {product}, {area}, {code}, {r} fill in).
--   * ops_quote_lines: the line's own description (editable on each quote), SKU, rate and cost per unit (custom
--     entries), "attach product documents", and the service it came from.
--   * ops_quotes.bid_style: sent as a lump sum (option totals only) or line-item (a price on every line).
--   * ops_proposal: the bid style, each line's description, and the product documents (TDS, ESR / code report)
--     for lines marked to attach them.
--   * ops_ambit_prices: a contractor's own AMBIT prices (their price list, else AMBIT's base price), for the
--     Cost HUB to fill in costs.
-- Safe to run more than once. ASCII only.

create table if not exists public.ops_service_templates (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  name          text not null,
  uses          text not null default 'product',
  product_id    uuid references public.ops_products(id) on delete set null,
  descriptions  jsonb not null default '[]'::jsonb,
  areas         text[] not null default '{}',
  preset        text,
  active        boolean not null default true,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
do $fn$ begin
  alter table public.ops_service_templates add constraint ops_service_templates_uses_check
    check (uses in ('product', 'foam_oc', 'foam_cc', 'batt', 'loose_fg', 'loose_cell', 'package', 'service', 'other'));
exception when duplicate_object then null; end $fn$;
create unique index if not exists ops_service_templates_preset_idx on public.ops_service_templates(company_id, preset) where preset is not null;
alter table public.ops_service_templates enable row level security;
drop policy if exists ops_service_templates_read on public.ops_service_templates;
create policy ops_service_templates_read on public.ops_service_templates for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher', 'sales', 'accounting'));
drop policy if exists ops_service_templates_write on public.ops_service_templates;
create policy ops_service_templates_write on public.ops_service_templates for all to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office'))
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office'));

alter table public.ops_quote_lines add column if not exists description text;
alter table public.ops_quote_lines add column if not exists sku text;
alter table public.ops_quote_lines add column if not exists rate numeric(12,4);
alter table public.ops_quote_lines add column if not exists unit_cost numeric(12,4);
-- Product documents: lines already on quotes keep showing theirs (they always did before this update).
do $fn$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_quote_lines' and column_name = 'attach_docs') then
    alter table public.ops_quote_lines add column attach_docs boolean not null default false;
    update public.ops_quote_lines set attach_docs = true where product_id is not null;
  end if;
end $fn$;
alter table public.ops_quote_lines add column if not exists service_id uuid references public.ops_service_templates(id) on delete set null;

alter table public.ops_quotes add column if not exists bid_style text;
do $fn$ begin
  alter table public.ops_quotes add constraint ops_quotes_bid_style_check check (bid_style is null or bid_style in ('lump', 'lines'));
exception when duplicate_object then null; end $fn$;

-- The line extras (0136 package and margin, and now these), saved right after ops_quote_save.
create or replace function public.ops_quote_lines_extra(p_quote uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); l jsonb;
begin
  if not public.ops_is('owner', 'office', 'dispatcher', 'sales') then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from public.ops_quotes where id = p_quote and company_id = co) then raise exception 'Quote not found.'; end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    update public.ops_quote_lines
       set package_id = (select p.id from public.ops_cost_packages p where p.id = nullif(l->>'package_id', '')::uuid and p.company_id = co),
           margin_pct = case when nullif(l->>'margin_pct', '') is null then null else greatest(0, least(99, (l->>'margin_pct')::numeric)) end,
           description = left(nullif(l->>'description', ''), 2000),
           sku = left(nullif(l->>'sku', ''), 40),
           rate = case when nullif(l->>'rate', '') is null then null else (l->>'rate')::numeric end,
           unit_cost = case when nullif(l->>'unit_cost', '') is null then null else (l->>'unit_cost')::numeric end,
           attach_docs = coalesce((l->>'attach_docs')::boolean, false),
           service_id = (select s.id from public.ops_service_templates s where s.id = nullif(l->>'service_id', '')::uuid and s.company_id = co)
     where id = (l->>'id')::uuid and quote_id = p_quote;
  end loop;
end $fn$;
revoke all on function public.ops_quote_lines_extra(uuid, jsonb) from public, anon;
grant execute on function public.ops_quote_lines_extra(uuid, jsonb) to authenticated;

-- How the quote was sent (lump sum or line-item).
create or replace function public.ops_quote_bid_style(p_quote uuid, p_style text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.ops_is('owner', 'office', 'dispatcher', 'sales') then raise exception 'Not allowed.'; end if;
  update public.ops_quotes set bid_style = case when p_style in ('lump', 'lines') then p_style end
   where id = p_quote and company_id = public.ops_company();
end $fn$;
revoke all on function public.ops_quote_bid_style(uuid, text) from public, anon;
grant execute on function public.ops_quote_bid_style(uuid, text) to authenticated;

-- The proposal: as 0032, plus the bid style and each line's description, SKU and rate.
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
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'note', o.note) order by o.sort) from public.ops_quote_options o where o.quote_id = q.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'option_id', l.option_id, 'area_code', l.area_code, 'kind', l.kind, 'name', l.name,
               'detail', l.detail, 'measure', l.measure, 'sqft', l.sqft, 'lf', l.lf, 'qty', l.qty, 'bf', l.bf, 'depth_in', l.depth_in,
               'r_value', l.r_value, 'price', l.price, 'product_id', l.product_id, 'description', l.description, 'sku', l.sku,
               'rate', l.rate, 'unit', l.unit) order by l.sort) from public.ops_quote_lines l where l.quote_id = q.id), '[]'::jsonb)
  ) into out;
  return out;
end $fn$;
revoke all on function public.ops_proposal(text, boolean) from public;
grant execute on function public.ops_proposal(text, boolean) to anon, authenticated;

-- A contractor's own AMBIT prices for these catalog items: their price list, else AMBIT's base price (0106).
create or replace function public.ops_ambit_prices(p_products uuid[]) returns table (product_id uuid, price numeric, basis text, source text)
language sql stable security definer set search_path = public as $fn$
  select x.pid, pf.price, pf.basis, pf.source
    from unnest(coalesce(p_products, '{}'::uuid[])) as x(pid)
    cross join lateral public.price_for(public.ops_company(), x.pid) pf
   where public.ops_company() is not null and public.ops_is('owner', 'office', 'accounting')
$fn$;
revoke all on function public.ops_ambit_prices(uuid[]) from public, anon;
grant execute on function public.ops_ambit_prices(uuid[]) to authenticated;

-- The product documents on a proposal: only for lines marked "attach product documents" (0137), and the ones kept
-- in the app too (storage_path: the proposal page makes a short-lived link).
drop function if exists public.ops_proposal_docs(text);
create function public.ops_proposal_docs(p_token text) returns table (title text, doc_type text, url text, storage_path text)
language sql stable security definer set search_path = public as $fn$
  select d.title, d.doc_type, d.url, d.storage_path
    from public.documents d
   where coalesce(length(p_token), 0) >= 32
     and d.active and d.audience = 'all' and (d.url is not null or d.storage_path is not null)
     and d.doc_type in ('TDS', 'ESR', 'CCRR', 'Warranty')
     and exists (
       select 1
         from public.ops_quotes q
         join public.ops_quote_lines l on l.quote_id = q.id
         join public.ops_products p on p.id = l.product_id
         cross join lateral unnest(coalesce(nullif(d.products, '{}'::text[]), array[d.product])) f
        where q.public_token = p_token and l.attach_docs and f is not null and length(f) > 2
          and upper(p.name) like '%' || upper(f) || '%')
   order by case d.doc_type when 'TDS' then 0 when 'ESR' then 1 when 'CCRR' then 1 when 'Warranty' then 2 else 3 end, d.title
   limit 12
$fn$;
revoke all on function public.ops_proposal_docs(text) from public;
grant execute on function public.ops_proposal_docs(text) to anon, authenticated;

select 'AMBIT-OPS quote services ready' as status;
