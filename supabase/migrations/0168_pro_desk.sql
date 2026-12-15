-- 0168  Pro Services desk: Jeremiah's own dashboard in AMBIT-OPS.
--   * proserv_desk_users: who sees the desk (Jeremiah only to start). proserv_desk() says whether you do.
--   * proserv_costs: what the design partner charges AMBIT for each service (Admin > Pro Serv). Admins only,
--     never contractors.
--   * proserv_project_costs: each project's cost when it was ordered, and when AMBIT paid the partner for it.
--     Kept apart from proserv_projects so contractors (who can read their own projects) never see it.
--   * proserv_jobs: work AMBIT does itself for a contractor. To start: takeoffs. AMBIT's working takeoff is
--     linked; "Send" puts a copy in the contractor's AMBIT-OPS Takeoffs list.
-- Run AFTER 0166 (Pro Serv). Safe to run more than once. ASCII only.

-- ---------------------------------------------------------------- who sees the desk
create table if not exists public.proserv_desk_users (
  user_id  uuid primary key references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.proserv_desk_users enable row level security;
revoke all on public.proserv_desk_users from anon, authenticated;

insert into public.proserv_desk_users (user_id)
select id from public.profiles where lower(email) = 'jeremiah.bryant@ambitpu.com'
on conflict (user_id) do nothing;

create or replace function public.proserv_desk() returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (
    select 1 from public.proserv_desk_users d
      join public.profiles p on p.id = d.user_id
     where d.user_id = auth.uid() and p.status = 'active' and p.role = 'admin')
$fn$;
revoke all on function public.proserv_desk() from public, anon;
grant execute on function public.proserv_desk() to authenticated;

-- ---------------------------------------------------------------- the partner's price to AMBIT
create table if not exists public.proserv_costs (
  offer      text primary key,
  cost       numeric(12,2),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.proserv_costs enable row level security;
drop policy if exists proserv_costs_admin on public.proserv_costs;
create policy proserv_costs_admin on public.proserv_costs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.proserv_costs to authenticated;

create table if not exists public.proserv_project_costs (
  project_id   uuid primary key references public.proserv_projects(id) on delete cascade,
  cost         numeric(12,2),
  cost_detail  jsonb not null default '[]'::jsonb,   -- [{offer, cost}]
  paid_at      timestamptz,
  paid_by_name text,
  paid_note    text,
  updated_at   timestamptz not null default now()
);
alter table public.proserv_project_costs enable row level security;
drop policy if exists proserv_project_costs_admin on public.proserv_project_costs;
create policy proserv_project_costs_admin on public.proserv_project_costs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.proserv_project_costs to authenticated;

-- ---------------------------------------------------------------- AMBIT's own work for a contractor
create table if not exists public.proserv_jobs (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null default 'takeoff',
  company_id      uuid not null references public.companies(id) on delete cascade,
  name            text not null,
  end_customer    text,
  address         text,
  due_date        date,
  notes           text,
  status          text not null default 'open',
  takeoff_id      uuid references public.takeoffs(id) on delete set null,
  sent_takeoff_id uuid references public.takeoffs(id) on delete set null,
  sent_at         timestamptz,
  sent_by_name    text,
  sends           integer not null default 0,
  price           numeric(12,2),
  billed_at       timestamptz,
  billed_by_name  text,
  bill_note       text,
  created_by      uuid references public.profiles(id) on delete set null,
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.proserv_jobs drop constraint if exists proserv_jobs_kind_check;
alter table public.proserv_jobs add constraint proserv_jobs_kind_check check (kind in ('takeoff'));
alter table public.proserv_jobs drop constraint if exists proserv_jobs_status_check;
alter table public.proserv_jobs add constraint proserv_jobs_status_check check (status in ('open', 'sent', 'cancelled'));
create index if not exists proserv_jobs_status_idx on public.proserv_jobs(status, updated_at desc);
create index if not exists proserv_jobs_takeoff_idx on public.proserv_jobs(takeoff_id) where takeoff_id is not null;

alter table public.proserv_jobs enable row level security;
drop policy if exists proserv_jobs_desk on public.proserv_jobs;
create policy proserv_jobs_desk on public.proserv_jobs for all to authenticated
  using (public.proserv_desk()) with check (public.proserv_desk());
grant select, insert, update, delete on public.proserv_jobs to authenticated;

select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('proserv_desk_users', 'proserv_costs', 'proserv_project_costs', 'proserv_jobs')) as "tables (should be 4)",
       (select count(*) from public.proserv_desk_users) as "people on the desk (should be 1)";
