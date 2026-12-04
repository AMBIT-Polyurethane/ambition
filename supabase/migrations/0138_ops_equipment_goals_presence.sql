-- 0138  AMBIT-OPS: equipment and maintenance, goals, and who's online in the beta community.
--   * ops_equipment: every piece of equipment (each rig shows up by itself; plus removal vacs, generators, air
--     compressors, forklifts, trailers...), with its hours and miles.
--   * ops_equipment_catalog: makes and models added to the built-in equipment library (a contractor's own, or
--     AMBIT's for everyone).
--   * ops_maint_tasks: what each one needs and how often (every so many days, hours or miles), and when it was
--     last done. ops_maint_log: every time it was done (who, hours, miles, cost, notes).
--   * ops_goals: sales and production goals by month or year.
--   * ops_goal_actuals(from, to): what was really done in a period (sales, jobs, sets, bags, leads, quotes).
--   * ops_presence + ops_ping: who's in AMBIT-OPS right now; ops_beta_people: the beta contractors (logos)
--     and who's online, for the beta community board.
-- Safe to run more than once. ASCII only.

-- ---------------------------------------------------------------- equipment
create table if not exists public.ops_equipment (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  kind          text not null default 'other',
  name          text not null,
  rig_id        uuid references public.ops_rigs(id) on delete cascade,
  on_rig_id     uuid references public.ops_rigs(id) on delete set null,
  make          text,
  model         text,
  serial        text,
  year          int,
  hours         numeric(10,1),
  miles         numeric(10,0),
  status        text not null default 'active',
  notes         text,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
do $fn$ begin
  alter table public.ops_equipment add constraint ops_equipment_status_check check (status in ('active', 'down', 'retired'));
exception when duplicate_object then null; end $fn$;
create unique index if not exists ops_equipment_rig_idx on public.ops_equipment(rig_id) where rig_id is not null;
create index if not exists ops_equipment_company_idx on public.ops_equipment(company_id, sort);

create table if not exists public.ops_maint_tasks (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  equipment_id   uuid not null references public.ops_equipment(id) on delete cascade,
  name           text not null,
  every_days     int,
  every_hours    numeric(10,1),
  every_miles    numeric(10,0),
  last_on        date,
  last_hours     numeric(10,1),
  last_miles     numeric(10,0),
  notes          text,
  active         boolean not null default true,
  sort           int not null default 0
);
create index if not exists ops_maint_tasks_eq_idx on public.ops_maint_tasks(equipment_id);

create table if not exists public.ops_maint_log (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  equipment_id   uuid not null references public.ops_equipment(id) on delete cascade,
  task_id        uuid references public.ops_maint_tasks(id) on delete set null,
  what           text not null,
  done_on        date not null default ((now() at time zone 'America/Chicago')::date),
  hours          numeric(10,1),
  miles          numeric(10,0),
  cost           numeric(12,2),
  notes          text,
  by_name        text,
  created_at     timestamptz not null default now()
);
create index if not exists ops_maint_log_eq_idx on public.ops_maint_log(equipment_id, done_on desc);

-- Everyone in the office and the crews can see equipment and log maintenance; the owner and office change the list.
do $fn$
declare t text;
begin
  foreach t in array array['ops_equipment', 'ops_maint_tasks', 'ops_maint_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.ops_company())', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (company_id = public.ops_company() and public.ops_is(''owner'', ''office'', ''dispatcher'')) with check (company_id = public.ops_company() and public.ops_is(''owner'', ''office'', ''dispatcher''))', t || '_write', t);
  end loop;
end $fn$;
-- A crew lead can log what was done.
drop policy if exists ops_maint_log_crew on public.ops_maint_log;
create policy ops_maint_log_crew on public.ops_maint_log for insert to authenticated
  with check (company_id = public.ops_company() and public.ops_is('crew_lead', 'crew'));

-- Each rig is a piece of equipment too (added and renamed with it).
create or replace function public.ops_rig_equipment() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  insert into public.ops_equipment (company_id, kind, name, rig_id, sort)
  values (new.company_id, 'rig', new.name, new.id, coalesce(new.sort, 0))
  on conflict (rig_id) where rig_id is not null do update set name = excluded.name, status = case when new.active then 'active' else 'retired' end, updated_at = now();
  return new;
end $fn$;
drop trigger if exists ops_rig_equipment on public.ops_rigs;
create trigger ops_rig_equipment after insert or update of name, active on public.ops_rigs
  for each row execute function public.ops_rig_equipment();
insert into public.ops_equipment (company_id, kind, name, rig_id, sort, status)
select r.company_id, 'rig', r.name, r.id, coalesce(r.sort, 0), case when r.active then 'active' else 'retired' end
  from public.ops_rigs r
 where not exists (select 1 from public.ops_equipment e where e.rig_id = r.id);

-- Logging maintenance moves the task's "last done" and the machine's hours and miles forward.
create or replace function public.ops_maint_logged() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.task_id is not null then
    update public.ops_maint_tasks
       set last_on = greatest(coalesce(last_on, new.done_on), new.done_on),
           last_hours = coalesce(new.hours, last_hours), last_miles = coalesce(new.miles, last_miles)
     where id = new.task_id and company_id = new.company_id;
  end if;
  update public.ops_equipment
     set hours = greatest(coalesce(hours, 0), coalesce(new.hours, 0)),
         miles = case when new.miles is null then miles else greatest(coalesce(miles, 0), new.miles) end,
         updated_at = now()
   where id = new.equipment_id and company_id = new.company_id;
  return new;
end $fn$;
drop trigger if exists ops_maint_logged on public.ops_maint_log;
create trigger ops_maint_logged after insert on public.ops_maint_log for each row execute function public.ops_maint_logged();

-- The equipment library: AMBIT's built-in list ships with the app; these are the additions (a contractor's own
-- makes and models, or AMBIT's own additions for everyone when company_id is null).
create table if not exists public.ops_equipment_catalog (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid references public.companies(id) on delete cascade,
  kind        text not null,
  make        text not null,
  series      text,
  model       text,
  spec        text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists ops_equipment_catalog_uniq on public.ops_equipment_catalog
  (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, lower(make), lower(coalesce(series, '')), lower(coalesce(model, '')));
alter table public.ops_equipment_catalog enable row level security;
drop policy if exists ops_equipment_catalog_read on public.ops_equipment_catalog;
create policy ops_equipment_catalog_read on public.ops_equipment_catalog for select to authenticated
  using (company_id is null or company_id = public.ops_company());
drop policy if exists ops_equipment_catalog_write on public.ops_equipment_catalog;
create policy ops_equipment_catalog_write on public.ops_equipment_catalog for all to authenticated
  using ((company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher')) or (company_id is null and public.is_admin()))
  with check ((company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher')) or (company_id is null and public.is_admin()));

-- ---------------------------------------------------------------- goals
create table if not exists public.ops_goals (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  metric      text not null,
  period      text not null default 'month',
  starts_on   date not null,
  target      numeric(14,2) not null,
  updated_at  timestamptz not null default now(),
  unique (company_id, metric, period, starts_on)
);
do $fn$ begin
  alter table public.ops_goals add constraint ops_goals_period_check check (period in ('month', 'year'));
exception when duplicate_object then null; end $fn$;
alter table public.ops_goals enable row level security;
drop policy if exists ops_goals_read on public.ops_goals;
create policy ops_goals_read on public.ops_goals for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher', 'sales', 'accounting'));
drop policy if exists ops_goals_write on public.ops_goals;
create policy ops_goals_write on public.ops_goals for all to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office'))
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office'));

-- What was really done between two dates (Central time).
create or replace function public.ops_goal_actuals(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); out jsonb;
begin
  if co is null or not public.ops_is('owner', 'office', 'dispatcher', 'sales', 'accounting') then return null; end if;
  with wo as (
    select w.id, w.job_id, coalesce((w.finished_at at time zone 'America/Chicago')::date, t.end_date) as done_on
      from public.ops_work_orders w join public.ops_trips t on t.id = w.trip_id
     where w.company_id = co and w.status in ('done', 'reviewed')
  ), done as (select * from wo where done_on between p_from and p_to)
  select jsonb_build_object(
    'sales', coalesce((select sum(q.signed_total) from public.ops_quotes q where q.company_id = co and q.status = 'signed'
                        and (q.signed_at at time zone 'America/Chicago')::date between p_from and p_to), 0),
    'revenue', coalesce((select sum(j.sold_total) from public.ops_jobs j where j.company_id = co and j.id in (select job_id from done)), 0),
    'jobs', (select count(distinct job_id) from done),
    'oc_sets', coalesce((select sum(m.qty) from public.ops_wo_materials m where m.company_id = co and not m.deleted and m.kind = 'foam_oc' and m.wo_id in (select id from done)), 0),
    'cc_sets', coalesce((select sum(m.qty) from public.ops_wo_materials m where m.company_id = co and not m.deleted and m.kind in ('foam_cc', 'foam_roof') and m.wo_id in (select id from done)), 0),
    'bags', coalesce((select sum(m.qty) from public.ops_wo_materials m where m.company_id = co and not m.deleted and m.kind = 'blown' and m.wo_id in (select id from done)), 0),
    'leads', (select count(*) from public.ops_leads l where l.company_id = co and (l.created_at at time zone 'America/Chicago')::date between p_from and p_to),
    'quotes', (select count(*) from public.ops_quotes q where q.company_id = co and q.sent_at is not null and (q.sent_at at time zone 'America/Chicago')::date between p_from and p_to)
  ) into out;
  return out;
end $fn$;
revoke all on function public.ops_goal_actuals(date, date) from public, anon;
grant execute on function public.ops_goal_actuals(date, date) to authenticated;

-- ---------------------------------------------------------------- who's online (beta community)
create table if not exists public.ops_presence (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  company_id  uuid references public.companies(id) on delete cascade,
  name        text,
  last_seen   timestamptz not null default now(),
  page        text
);
alter table public.ops_presence enable row level security;
-- Nobody reads it directly: ops_beta_people does (only for people on the beta board).

create or replace function public.ops_ping(p_page text) returns void
language plpgsql security definer set search_path = public as $fn$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then return; end if;
  insert into public.ops_presence (profile_id, company_id, name, last_seen, page)
  values (me.id, case when me.role in ('employee', 'admin') then null else public.ops_company() end,
          coalesce(nullif(me.full_name, ''), split_part(me.email, '@', 1)), now(), left(p_page, 60))
  on conflict (profile_id) do update set company_id = excluded.company_id, name = excluded.name, last_seen = now(), page = excluded.page;
end $fn$;
revoke all on function public.ops_ping(text) from public, anon;
grant execute on function public.ops_ping(text) to authenticated;

-- The beta contractors (name, logo, where) and who's online now (seen in the last 3 minutes).
create or replace function public.ops_beta_people() returns jsonb
language sql stable security definer set search_path = public as $fn$
  select case when not public.ops_board_ok() then null else jsonb_build_object(
    'companies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(nullif(c.ops_settings->>'display_name', ''), c.name),
                                                               'logo_path', c.ops_logo_path, 'city', c.city, 'state', c.state,
                                                               'color', c.ops_settings->'theme'->>'primary', 'joined', c.ops_enabled_at) order by c.ops_enabled_at nulls last, c.name)
                             from public.companies c where c.ops_beta and c.ops_enabled), '[]'::jsonb),
    'online', coalesce((select jsonb_agg(jsonb_build_object('id', p.profile_id, 'name', p.name, 'company_id', p.company_id,
                                                            'org', coalesce(nullif(c.ops_settings->>'display_name', ''), c.name, 'AMBIT'),
                                                            'logo_path', c.ops_logo_path, 'seen', p.last_seen) order by p.last_seen desc)
                          from public.ops_presence p left join public.companies c on c.id = p.company_id
                         where p.last_seen > now() - interval '3 minutes'
                           and (p.company_id is null or (c.ops_beta and c.ops_enabled))), '[]'::jsonb)
  ) end
$fn$;
revoke all on function public.ops_beta_people() from public, anon;
grant execute on function public.ops_beta_people() to authenticated;

select 'AMBIT-OPS equipment, goals and community ready' as status;
