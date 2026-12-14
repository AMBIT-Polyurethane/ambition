-- =====================================================================
-- AMBIT Intelligence update 0166 - Pro Serv in AMBIT-OPS
-- Contractors order energy and HVAC design services (REScheck, IECC Energy Performance, Manual J,
-- Manual J, S & D) from the Pro Serv tab. The design work is done by AMBIT's design partner through its
-- partner API; the contractor only ever sees AMBIT.
-- * proserv_projects: one row per project a contractor sent (AMBIT's side: who, which services, its
--   status, and what AMBIT bills them). The plans, form, questions and reports live with the partner
--   and are read from its API when a project is opened.
-- * proserv_prices: what AMBIT charges for each service (Admin > Pro Serv). Shown to the contractor
--   when they pick services; each project keeps the price it was ordered at, for billing.
-- The app's server writes the projects (with its service key); contractors read their own company's.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.proserv_projects (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  reference        text not null unique,               -- sent to the partner: re-sending never makes a second order
  order_id         text unique,                        -- the partner's order id, once it's created
  offers           text[] not null default '{}',
  plan_name        text,
  address          text,
  city             text,
  needed_by        date,
  status           text not null default 'draft',      -- draft | submitted | needs_info | in_design | review | delivered | cancelled
  status_step      int not null default 0,
  open_questions   int not null default 0,
  price            numeric(12,2),                      -- AMBIT's price when it was ordered (null = not priced yet)
  price_detail     jsonb not null default '[]'::jsonb, -- [{offer, name, price}]
  billed_at        timestamptz,
  billed_by_name   text,
  bill_note        text,
  created_by       uuid references public.profiles(id) on delete set null,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  partner_updated  timestamptz,                        -- the partner's updatedAt, for catching up
  delivered_at     timestamptz,
  synced_at        timestamptz
);
do $$ begin
  alter table public.proserv_projects add constraint proserv_projects_status_check
    check (status in ('draft', 'submitted', 'needs_info', 'in_design', 'review', 'delivered', 'cancelled'));
exception when duplicate_object then null; end $$;
create index if not exists proserv_projects_company_idx on public.proserv_projects(company_id, updated_at desc);
create index if not exists proserv_projects_bill_idx on public.proserv_projects(status, billed_at);

alter table public.proserv_projects enable row level security;
drop policy if exists proserv_projects_read on public.proserv_projects;
create policy proserv_projects_read on public.proserv_projects for select to authenticated
  using (public.is_admin()
         or (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher', 'sales', 'accounting')));
grant select on public.proserv_projects to authenticated;

create table if not exists public.proserv_prices (
  offer       text primary key,
  name        text,
  price       numeric(12,2),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.proserv_prices enable row level security;
drop policy if exists proserv_prices_read on public.proserv_prices;
create policy proserv_prices_read on public.proserv_prices for select to authenticated using (true);
drop policy if exists proserv_prices_admin on public.proserv_prices;
create policy proserv_prices_admin on public.proserv_prices for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.proserv_prices to authenticated;

insert into public.proserv_prices (offer, name) values
  ('rescheck', 'REScheck'), ('iecc', 'IECC Energy Performance'), ('manual_j', 'Manual J'), ('manual_jsd', 'Manual J, S & D')
on conflict (offer) do nothing;

-- Check: should say 2 tables and 4 services.
select (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('proserv_projects', 'proserv_prices')) as "tables (should be 2)",
       (select count(*) from public.proserv_prices) as "services (should be 4)";
