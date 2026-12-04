-- 0136  AMBIT-OPS Cost HUB: each contractor's labor and material price book.
--   * ops_products gains what the Cost HUB keeps for each item: product or service, the unit it's bought in
--     and how many of those make the unit it's stocked in, the cost per bought unit, labor (rate and unit),
--     overhead (services), waste and a default margin, batt facing, and which labor-by-R-value family it
--     takes its labor from.
--   * ops_cost_depths: spray foam depths (every 1/4"), each with its R-value and, when the contractor typed
--     one, their own labor per sq ft (else it comes from the product's labor per set).
--   * ops_cost_rates: labor by R-value (batts: friction fit and face staple; blown-in attic; dense pack and
--     wet spray by framing), with the maker's coverage per bag.
--   * ops_cost_packages / ops_cost_package_items: item packages (8' Net & Blow FG + Air Seal...) that put
--     every material and its labor on a takeoff or a quote in one pick.
--   * ops_quote_lines.package_id and margin_pct (each line starts at its item's margin), takeoff_items.cost_ref.
-- Safe to run more than once. ASCII only.

alter table public.ops_products add column if not exists item_type text not null default 'product';
alter table public.ops_products add column if not exists category text;
alter table public.ops_products add column if not exists buy_unit text;
alter table public.ops_products add column if not exists buy_cost numeric(12,4);
alter table public.ops_products add column if not exists buy_per_stock numeric(14,6);
alter table public.ops_products add column if not exists labor_rate numeric(12,4);
alter table public.ops_products add column if not exists labor_unit text;
alter table public.ops_products add column if not exists overhead numeric(12,4);
alter table public.ops_products add column if not exists margin_pct numeric(5,2);
alter table public.ops_products add column if not exists facing text;
alter table public.ops_products add column if not exists family text;
alter table public.ops_products add column if not exists preset text;
do $fn$ begin
  alter table public.ops_products add constraint ops_products_item_type_check check (item_type in ('product', 'service'));
exception when duplicate_object then null; end $fn$;
create unique index if not exists ops_products_preset_idx on public.ops_products(company_id, preset) where preset is not null;

create table if not exists public.ops_cost_depths (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  product_id  uuid not null references public.ops_products(id) on delete cascade,
  depth_in    numeric(5,2) not null,
  r_value     numeric(5,1),
  labor_sqft  numeric(10,4),
  unique (product_id, depth_in)
);
create index if not exists ops_cost_depths_company_idx on public.ops_cost_depths(company_id);

create table if not exists public.ops_cost_rates (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  family         text not null,
  r_value        int not null,
  framing        text not null default '',
  depth_in       numeric(5,2),
  coverage_sqft  numeric(10,2),
  labor_sqft     numeric(10,4),
  staple_sqft    numeric(10,4),
  sort           int not null default 0,
  unique (company_id, family, r_value, framing)
);
do $fn$ begin
  alter table public.ops_cost_rates add constraint ops_cost_rates_family_check
    check (family in ('batt', 'loose_fg', 'loose_cell', 'dense_fg', 'dense_cell', 'wet_cell'));
exception when duplicate_object then null; end $fn$;

create table if not exists public.ops_cost_packages (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null,
  preset      text,
  measure     text not null default 'sqft',
  margin_pct  numeric(5,2),
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists ops_cost_packages_preset_idx on public.ops_cost_packages(company_id, preset) where preset is not null;

create table if not exists public.ops_cost_package_items (
  id             uuid primary key default gen_random_uuid(),
  package_id     uuid not null references public.ops_cost_packages(id) on delete cascade,
  company_id     uuid not null references public.companies(id) on delete cascade,
  product_id     uuid not null references public.ops_products(id) on delete cascade,
  rate_id        uuid references public.ops_cost_rates(id) on delete set null,
  coverage_sqft  numeric(12,2),
  labor_sqft     numeric(10,4),
  labor_label    text,
  sort           int not null default 0
);
create index if not exists ops_cost_package_items_pkg_idx on public.ops_cost_package_items(package_id);

-- Costs: the same people who see product costs (never crews or subs); the owner and office change them.
do $fn$
declare t text;
begin
  foreach t in array array['ops_cost_depths', 'ops_cost_rates', 'ops_cost_packages', 'ops_cost_package_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.ops_company() and public.ops_is(''owner'', ''office'', ''dispatcher'', ''sales'', ''accounting''))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (company_id = public.ops_company() and public.ops_is(''owner'', ''office'')) with check (company_id = public.ops_company() and public.ops_is(''owner'', ''office''))', t || '_write', t);
  end loop;
end $fn$;

-- Quote lines: a package, and the line's own margin (it starts at the item's default margin).
alter table public.ops_quote_lines add column if not exists package_id uuid references public.ops_cost_packages(id) on delete set null;
alter table public.ops_quote_lines add column if not exists margin_pct numeric(5,2);

create or replace function public.ops_quote_lines_extra(p_quote uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); l jsonb;
begin
  if not public.ops_is('owner', 'office', 'dispatcher', 'sales') then raise exception 'Not allowed.'; end if;
  if not exists (select 1 from public.ops_quotes where id = p_quote and company_id = co) then raise exception 'Quote not found.'; end if;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    update public.ops_quote_lines
       set package_id = (select p.id from public.ops_cost_packages p where p.id = nullif(l->>'package_id', '')::uuid and p.company_id = co),
           margin_pct = case when nullif(l->>'margin_pct', '') is null then null else greatest(0, least(99, (l->>'margin_pct')::numeric)) end
     where id = (l->>'id')::uuid and quote_id = p_quote;
  end loop;
end $fn$;
revoke all on function public.ops_quote_lines_extra(uuid, jsonb) from public, anon;
grant execute on function public.ops_quote_lines_extra(uuid, jsonb) to authenticated;

-- A takeoff item priced from the Cost HUB: {kind: product|package|service, id, depth?, r?}.
alter table public.takeoff_items add column if not exists cost_ref jsonb;

select 'AMBIT-OPS Cost HUB ready' as status;
