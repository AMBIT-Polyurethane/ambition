-- 0159: ONE TIME per location, the FULL inventory count replaces the spot checks still waiting there.
--
-- When a location's full inventory count is approved, every spot check at that location that is
-- still "Waiting for approval" is ARCHIVED. Their differences are NOT added to stock, because the
-- full count already set stock to what is on the shelf. (A spot check for an item the full count
-- left blank stays waiting, so nothing is lost.)
--
-- While that location's full count is going on (counting, or waiting for approval), a waiting spot
-- check with a difference can't be approved: approving it then would count the same difference twice.
--
-- Each location gets this once. After its first full count is approved, everything works as before.
-- Safe to run again (it never re-arms a location that already used it).

-- 1. New status: archived.
alter table public.inventory_counts drop constraint if exists inventory_counts_status_check;
alter table public.inventory_counts add constraint inventory_counts_status_check
  check (status = any (array['open', 'matched', 'submitted', 'approved', 'rejected', 'archived']));
alter table public.inventory_counts add column if not exists archived_by_count bigint;

-- 2. The one-time switch, one row per location.
create table if not exists public.count_full_override (
  branch_id     text primary key,
  armed_at      timestamptz not null default now(),
  used_at       timestamptz,
  used_by_count bigint,
  archived      int
);
alter table public.count_full_override enable row level security;
drop policy if exists count_full_override_read on public.count_full_override;
create policy count_full_override_read on public.count_full_override for select to authenticated using (true);
grant select on public.count_full_override to authenticated;

insert into public.count_full_override (branch_id)
select s.branch_id from public.inventory_sheets s where s.enabled
on conflict (branch_id) do nothing;

-- 3. While the full count is going on, hold the waiting spot checks there.
create or replace function public.count_hold_spots()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  if new.kind = 'spot' and old.status = 'submitted' and new.status = 'approved'
     and exists (select 1 from public.count_full_override o where o.branch_id = new.branch_id and o.used_at is null)
     and exists (select 1 from public.inventory_counts r where r.branch_id = new.branch_id and r.kind = 'reconcile' and r.status in ('open', 'submitted'))
     and exists (select 1 from public.inventory_count_lines l
                  where l.count_id = new.id and l.counted_qty is not null and l.counted_qty is distinct from coalesce(l.system_qty, 0)) then
    raise exception 'A full inventory count is going on at this location. When it''s approved, this spot check is archived automatically, so it can''t be approved now.';
  end if;
  return new;
end $fn$;

drop trigger if exists inventory_counts_hold_spots on public.inventory_counts;
create trigger inventory_counts_hold_spots
  before update of status on public.inventory_counts
  for each row execute function public.count_hold_spots();

-- 4. When the full count is approved: archive the waiting spot checks there (once).
create or replace function public.count_full_archive()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  v_n   int := 0;
  v_who text := coalesce(new.reviewed_by_name, 'AMBIT A.I.');
  v_day text := to_char(now() at time zone 'America/Chicago', 'Mon FMDD, YYYY');
begin
  if not exists (select 1 from public.count_full_override o where o.branch_id = new.branch_id and o.used_at is null) then
    return new;
  end if;
  -- Every waiting spot check whose item(s) the full count counted.
  update public.inventory_counts s
     set status = 'archived', reviewed_at = now(), reviewed_by_name = v_who, archived_by_count = new.id,
         review_note = 'Archived: the full inventory count approved ' || v_day
                       || ' replaced this spot check, so its difference was not added to stock.'
   where s.branch_id = new.branch_id and s.kind = 'spot' and s.status = 'submitted'
     and not exists (select 1 from public.inventory_count_lines sl
                      where sl.count_id = s.id and sl.counted_qty is not null
                        and not exists (select 1 from public.inventory_count_lines rl
                                         where rl.count_id = new.id and rl.product_id = sl.product_id and rl.counted_qty is not null));
  get diagnostics v_n = row_count;
  update public.count_full_override set used_at = now(), used_by_count = new.id, archived = v_n
   where branch_id = new.branch_id and used_at is null;
  if v_n > 0 then
    insert into public.inventory_log (branch_id, kind, message, by_name)
    values (new.branch_id, 'count',
            'Full inventory count approved: ' || v_n || ' spot ' || case when v_n = 1 then 'check that was' else 'checks that were' end
              || ' still waiting ' || case when v_n = 1 then 'was' else 'were' end
              || ' archived. Their differences weren''t added, because the full count replaced them.',
            v_who);
  end if;
  return new;
end $fn$;

drop trigger if exists inventory_counts_full_archive on public.inventory_counts;
create trigger inventory_counts_full_archive
  after update of status on public.inventory_counts
  for each row
  when (new.kind = 'reconcile' and new.status = 'approved' and old.status is distinct from 'approved')
  execute function public.count_full_archive();

revoke all on function public.count_hold_spots() from public, anon, authenticated;
revoke all on function public.count_full_archive() from public, anon, authenticated;

-- Status: each location, whether it's armed, and how many spot checks are waiting there now.
select string_agg(o.branch_id || ': ' || case when o.used_at is null then 'armed' else 'used' end
                  || ', ' || (select count(*) from public.inventory_counts k
                               where k.branch_id = o.branch_id and k.kind = 'spot' and k.status = 'submitted') || ' waiting',
                  ' | ' order by o.branch_id) as status
  from public.count_full_override o;
