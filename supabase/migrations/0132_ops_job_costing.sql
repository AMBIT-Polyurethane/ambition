-- 0132  AMBIT-OPS job costing: what each job really cost against what it sold for and what was bid.
--   * Other costs the office adds to a job (equipment rental, disposal, permits, fuel, subs, anything).
--   * A job is "costed" when the office has checked its numbers (it can be reopened).
--   * Material used on a work order keeps the product's cost on the day it was logged, so later price
--     changes don't rewrite old jobs.
-- Safe to run more than once.

-- ---------------------------------------------------------------- other costs on a job
create table if not exists public.ops_job_costs (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  job_id           uuid not null references public.ops_jobs(id) on delete cascade,
  kind             text not null default 'other',
  description      text not null,
  amount           numeric(12,2) not null,
  spent_on         date,
  created_by       uuid references public.profiles(id) on delete set null,
  created_by_name  text,
  created_at       timestamptz not null default now()
);
do $fn$ begin
  alter table public.ops_job_costs add constraint ops_job_costs_kind_check
    check (kind in ('material', 'labor', 'equipment', 'subcontractor', 'fuel', 'disposal', 'permit', 'other'));
exception when duplicate_object then null; end $fn$;
create index if not exists ops_job_costs_job_idx on public.ops_job_costs (job_id, created_at);
create index if not exists ops_job_costs_company_idx on public.ops_job_costs (company_id);
alter table public.ops_job_costs enable row level security;

-- Money: the owner, the office and accounting (and AMBIT support, who act as the owner).
drop policy if exists ops_job_costs_read on public.ops_job_costs;
create policy ops_job_costs_read on public.ops_job_costs for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));
drop policy if exists ops_job_costs_add on public.ops_job_costs;
create policy ops_job_costs_add on public.ops_job_costs for insert to authenticated
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and job_id in (select j.id from public.ops_jobs j where j.company_id = public.ops_company()));
drop policy if exists ops_job_costs_change on public.ops_job_costs;
create policy ops_job_costs_change on public.ops_job_costs for update to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'))
  with check (company_id = public.ops_company());
drop policy if exists ops_job_costs_remove on public.ops_job_costs;
create policy ops_job_costs_remove on public.ops_job_costs for delete to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));

-- ---------------------------------------------------------------- "costed"
alter table public.ops_jobs add column if not exists costed_at timestamptz;
alter table public.ops_jobs add column if not exists costed_by_name text;
alter table public.ops_jobs add column if not exists cost_note text;

create or replace function public.ops_job_costed(p_job uuid, p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.ops_is('owner', 'office', 'accounting') then raise exception 'Only the owner, the office or accounting can do that.'; end if;
  update public.ops_jobs
     set costed_at = case when p_on then now() end,
         costed_by_name = case when p_on then public.my_name() end,
         cost_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), cost_note),
         updated_at = now()
   where id = p_job and company_id = public.ops_company();
  if not found then raise exception 'That job isn''t in your workspace.'; end if;
end $fn$;
revoke all on function public.ops_job_costed(uuid, boolean, text) from public, anon;
grant execute on function public.ops_job_costed(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------- material cost on the day it was used
alter table public.ops_wo_materials add column if not exists unit_cost numeric(12,4);

create or replace function public.ops_wo_materials_cost() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.unit_cost is null and new.ops_product_id is not null then
    select p.cost into new.unit_cost from public.ops_products p where p.id = new.ops_product_id;
  end if;
  return new;
end $fn$;
drop trigger if exists ops_wo_materials_cost on public.ops_wo_materials;
create trigger ops_wo_materials_cost before insert or update of ops_product_id on public.ops_wo_materials
  for each row execute function public.ops_wo_materials_cost();

-- Material logged before today: today's product cost is the best record there is.
update public.ops_wo_materials m set unit_cost = p.cost
  from public.ops_products p
 where p.id = m.ops_product_id and m.unit_cost is null and p.cost is not null;

select 'AMBIT-OPS job costing ready' as status;
