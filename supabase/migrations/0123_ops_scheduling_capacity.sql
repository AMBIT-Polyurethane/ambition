-- =====================================================================
-- AMBIT Intelligence update 0123 - AMBIT-OPS scheduling: rig machines, crew rates, time off, customer confirmations
-- * Rigs: how many proportioners. With 2, two sprayers work at once, so their rates add. With 1, only one gun
--   sprays no matter how many people ride.
-- * Crew: who sprays, and each sprayer's starting rate (open and closed cell sets a day). The schedule also works
--   out each sprayer's and each rig's real rate from the last 8 weeks of work orders and uses that once there's
--   enough of it.
-- * Time off: who's off which days. The board flags any trip they're on.
-- * Trips: "not before" (the customer asked for a later week), the arrival window, and the customer's
--   confirmation by text (asked, they replied YES, reminder sent the day before). Moving a trip's dates
--   clears its confirmation, since the customer agreed to the old dates.
-- Run once in Supabase > SQL Editor BEFORE pushing the update (it only adds things, so today's app keeps working).
-- Safe to run again.
-- =====================================================================

-- ---------- Rigs: proportioners ------------------------------------------------------------------
alter table public.ops_rigs add column if not exists proportioners int not null default 1;
do $$ begin
  alter table public.ops_rigs add constraint ops_rigs_proportioners_check check (proportioners between 0 and 4);
exception when duplicate_object then null; end $$;

-- ---------- Crew: who sprays and how much -------------------------------------------------------
alter table public.ops_crew add column if not exists sprays boolean not null default false;
alter table public.ops_crew add column if not exists oc_sets_day numeric(6,2);
alter table public.ops_crew add column if not exists cc_sets_day numeric(6,2);
do $$ begin
  alter table public.ops_crew add constraint ops_crew_rates_check
    check ((oc_sets_day is null or oc_sets_day between 0 and 50) and (cc_sets_day is null or cc_sets_day between 0 and 50));
exception when duplicate_object then null; end $$;

-- ---------- Time off ----------------------------------------------------------------------------
create table if not exists public.ops_crew_off (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  crew_id     uuid not null references public.ops_crew(id) on delete cascade,
  from_date   date not null,
  to_date     date not null,
  note        text,
  by_name     text,
  created_at  timestamptz not null default now()
);
do $$ begin
  alter table public.ops_crew_off add constraint ops_crew_off_dates_check check (to_date >= from_date and to_date - from_date <= 366);
exception when duplicate_object then null; end $$;
create index if not exists ops_crew_off_company_idx on public.ops_crew_off(company_id, to_date);
alter table public.ops_crew_off enable row level security;
drop policy if exists ops_crew_off_read  on public.ops_crew_off;
drop policy if exists ops_crew_off_write on public.ops_crew_off;
create policy ops_crew_off_read on public.ops_crew_off for select to authenticated using (company_id = public.ops_company());
create policy ops_crew_off_write on public.ops_crew_off for all to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher'))
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher')
              and crew_id in (select c.id from public.ops_crew c));

-- ---------- Trips: not before, arrival window, customer confirmation ----------------------------
alter table public.ops_trips add column if not exists not_before date;
alter table public.ops_trips add column if not exists arrive_minutes int not null default 30;
alter table public.ops_trips add column if not exists confirm_state text not null default 'none';
alter table public.ops_trips add column if not exists confirm_phone text;
alter table public.ops_trips add column if not exists confirm_asked_at timestamptz;
alter table public.ops_trips add column if not exists confirm_at timestamptz;
alter table public.ops_trips add column if not exists remind_sent_at timestamptz;
do $$ begin
  alter table public.ops_trips add constraint ops_trips_confirm_check check (confirm_state in ('none', 'asked', 'yes', 'no'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ops_trips add constraint ops_trips_arrive_check check (arrive_minutes between 0 and 480);
exception when duplicate_object then null; end $$;
create index if not exists ops_trips_confirm_idx on public.ops_trips(confirm_phone, confirm_asked_at desc) where confirm_state = 'asked';

-- New dates (or taken off the board) = the customer hasn't agreed to them yet.
create or replace function public.ops_trips_dates_changed() returns trigger
language plpgsql as $fn$
begin
  if (new.start_date is distinct from old.start_date or new.days is distinct from old.days or new.start_time is distinct from old.start_time)
     and new.confirm_state is not distinct from old.confirm_state and old.confirm_state <> 'none' then
    new.confirm_state := 'none';
    new.confirm_at := null;
    new.remind_sent_at := null;
  end if;
  return new;
end $fn$;
drop trigger if exists ops_trips_dates_changed on public.ops_trips;
create trigger ops_trips_dates_changed before update on public.ops_trips
  for each row execute function public.ops_trips_dates_changed();

-- The office marks what happened with the customer: asked by text, or they said yes / no on the phone.
create or replace function public.ops_trip_confirm(p_trip uuid, p_state text, p_phone text default null) returns void
language plpgsql security definer set search_path = public as $fn$
declare co uuid := public.ops_company();
begin
  if not public.ops_is('owner', 'office', 'dispatcher') then raise exception 'Only the office or dispatch can do that.'; end if;
  if p_state not in ('none', 'asked', 'yes', 'no') then raise exception 'Unknown answer.'; end if;
  update public.ops_trips
     set confirm_state = p_state,
         confirm_phone = case when p_state = 'asked' then coalesce(public.sms_e164(p_phone), confirm_phone) else confirm_phone end,
         confirm_asked_at = case when p_state = 'asked' then now() else confirm_asked_at end,
         confirm_at = case when p_state in ('yes', 'no') then now() when p_state = 'none' then null else confirm_at end,
         remind_sent_at = case when p_state = 'asked' then null else remind_sent_at end
   where id = p_trip and company_id = co;
  if not found then raise exception 'Trip not found.'; end if;
end $fn$;
revoke all on function public.ops_trip_confirm(uuid, text, text) from public, anon;
grant execute on function public.ops_trip_confirm(uuid, text, text) to authenticated;

-- Not before: the customer asked for a later week. Kept with the trip so suggestions skip earlier days.
create or replace function public.ops_trip_not_before(p_trip uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.ops_is('owner', 'office', 'dispatcher') then raise exception 'Only the office or dispatch can do that.'; end if;
  update public.ops_trips set not_before = p_day where id = p_trip and company_id = public.ops_company();
  if not found then raise exception 'Trip not found.'; end if;
end $fn$;
revoke all on function public.ops_trip_not_before(uuid, date) from public, anon;
grant execute on function public.ops_trip_not_before(uuid, date) to authenticated;

notify pgrst, 'reload schema';

-- Check: should say 1 for each.
select 'Time off table' as "Check", count(*) as "Count" from information_schema.tables where table_schema = 'public' and table_name = 'ops_crew_off'
union all
select 'Trip confirmations', count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_trips' and column_name = 'confirm_state'
union all
select 'Rig proportioners', count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ops_rigs' and column_name = 'proportioners';
