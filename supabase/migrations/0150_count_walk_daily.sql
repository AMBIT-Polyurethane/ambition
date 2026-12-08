-- =====================================================================
-- AMBIT Intelligence update 0150 - Guided inventory count (with recounts) and the daily walk-through
-- * Start Inventory Count: the app walks the counter item by item (spray foam lot by lot), in shelf order.
--   The counter never sees what A.I. has. A count that doesn't match A.I. asks for a recount right away:
--     recount matches A.I.          -> the first count was off ("corrected")
--     recount matches the first one -> the difference is real ("confirmed")
--     neither                       -> one last count; if that doesn't settle it, an admin sees "counts didn't agree"
--   Each line keeps every count (count1 / count2 / count3) for the admin who approves it.
-- * site_checks: every weekday, each location's warehouse manager takes 5 photos (front office, bathroom,
--   show room, warehouse x2) and ticks the daily housekeeping list, then sends it in. Photos are kept in
--   inventory-files under the location.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

-- ---------- Guided count: every count of a line ----------------------------------------------------
alter table public.inventory_count_lines add column if not exists count1_qty   numeric(12,2);
alter table public.inventory_count_lines add column if not exists count2_qty   numeric(12,2);
alter table public.inventory_count_lines add column if not exists count3_qty   numeric(12,2);
alter table public.inventory_count_lines add column if not exists verify_state text;
do $fn$ begin
  alter table public.inventory_count_lines add constraint inventory_count_lines_verify_state_check
    check (verify_state is null or verify_state in ('match', 'recount', 'third', 'corrected', 'confirmed', 'disagree'));
exception when duplicate_object then null; end $fn$;

-- p_round: 1 = the first count, 2 = the recount, 3 = the last count.
-- Returns { next: 'done' | 'recount' | 'third', state } (never A.I.'s number: the count stays blind).
create or replace function public.count_walk_save(p_line bigint, p_qty numeric, p_round int) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_l     public.inventory_count_lines;
  v_k     public.inventory_counts;
  v_sys   numeric;
  v_q     numeric;
  v_state text;
  v_next  text := 'done';
begin
  if not (public.is_admin() or public.has_perm('inventory')) then raise exception 'You don''t have access to inventory.'; end if;
  select * into v_l from public.inventory_count_lines where id = p_line;
  if v_l.id is null then raise exception 'That item isn''t on the count any more.'; end if;
  select * into v_k from public.inventory_counts where id = v_l.count_id for update;
  if v_k.status <> 'open' then raise exception 'This count was already sent in.'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Type how many are there (0 or more).'; end if;
  if p_round not in (1, 2, 3) then raise exception 'Count it again from the start.'; end if;
  if p_round = 2 and v_l.verify_state is distinct from 'recount' then raise exception 'Count it again from the start.'; end if;
  if p_round = 3 and v_l.verify_state is distinct from 'third' then raise exception 'Count it again from the start.'; end if;
  v_q := round(p_qty, 2);
  v_sys := round(coalesce(public.count_system_qty(v_k.branch_id, v_l.product_id, v_l.lot_id), 0), 2);

  if p_round = 1 then
    if v_q = v_sys then v_state := 'match'; else v_state := 'recount'; v_next := 'recount'; end if;
    update public.inventory_count_lines
       set count1_qty = v_q, count2_qty = null, count3_qty = null, verify_state = v_state
     where id = p_line;
  elsif p_round = 2 then
    if v_q = v_sys then v_state := 'corrected';
    elsif v_q = v_l.count1_qty then v_state := 'confirmed';
    else v_state := 'third'; v_next := 'third';
    end if;
    update public.inventory_count_lines set count2_qty = v_q, verify_state = v_state where id = p_line;
  else
    if v_q = v_sys then v_state := 'corrected';
    elsif v_q = v_l.count1_qty or v_q = v_l.count2_qty then v_state := 'confirmed';
    else v_state := 'disagree';
    end if;
    update public.inventory_count_lines set count3_qty = v_q, verify_state = v_state where id = p_line;
  end if;

  -- The latest count is the one that counts (an admin sees all of them before approving).
  update public.inventory_count_lines
     set counted_qty = v_q, system_qty = v_sys, counted_at = now(), counted_by_name = public.my_name()
   where id = p_line;
  return jsonb_build_object('next', v_next, 'state', v_state);
end $fn$;

-- Clear a line (counted by mistake): back to not counted.
create or replace function public.count_walk_clear(p_line bigint) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_l public.inventory_count_lines; v_k public.inventory_counts;
begin
  if not (public.is_admin() or public.has_perm('inventory')) then raise exception 'You don''t have access to inventory.'; end if;
  select * into v_l from public.inventory_count_lines where id = p_line;
  if v_l.id is null then return; end if;
  select * into v_k from public.inventory_counts where id = v_l.count_id;
  if v_k.status <> 'open' then raise exception 'This count was already sent in.'; end if;
  update public.inventory_count_lines
     set counted_qty = null, system_qty = null, counted_at = null, counted_by_name = null,
         count1_qty = null, count2_qty = null, count3_qty = null, verify_state = null
   where id = p_line;
end $fn$;

-- ---------- The daily walk-through (photos + housekeeping list) ----------------------------------------
create table if not exists public.site_checks (
  id                 bigint generated always as identity primary key,
  branch_id          text not null references public.branches(id) on update cascade,
  day                date not null,
  status             text not null default 'open' check (status in ('open', 'done')),
  photos             jsonb not null default '{}'::jsonb,
  tasks              jsonb not null default '{}'::jsonb,
  note               text,
  updated_at         timestamptz not null default now(),
  updated_by_name    text,
  submitted_at       timestamptz,
  submitted_by_name  text,
  unique (branch_id, day)
);
create index if not exists site_checks_day_idx on public.site_checks (day desc);
alter table public.site_checks enable row level security;
drop policy if exists site_checks_read on public.site_checks;
create policy site_checks_read on public.site_checks for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.site_checks from anon, authenticated;

-- Who does a location's walk-through: admins, that location's warehouse manager, and anyone with inventory
-- access who isn't tied to one location.
create or replace function public.can_site_check(p_branch text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin() or exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.status = 'active'
       and ((p.job_role = 'warehouse' and p.branch_id = p_branch) or (p.job_role is distinct from 'warehouse' and public.has_perm('inventory')))
  )
$fn$;

-- Save today's walk-through as it goes (photos and ticks), and send it in when p_submit.
-- p_photos: { "front_office": { "path": "...", "at": "..." }, ... }   p_tasks: { "<task key>": true, ... }
create or replace function public.site_check_save(p_branch text, p_day date, p_photos jsonb, p_tasks jsonb, p_note text, p_submit boolean) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare
  v_id  bigint;
  v_row public.site_checks;
  v_who text := public.my_name();
begin
  if not public.can_site_check(p_branch) then raise exception 'Only this location''s warehouse manager or an admin can do its walk-through.'; end if;
  if p_day is null or p_day > (now() at time zone 'America/Chicago')::date then raise exception 'Pick the day.'; end if;
  if p_day < (now() at time zone 'America/Chicago')::date - 14 then raise exception 'That day is too far back to fill in.'; end if;
  if jsonb_typeof(coalesce(p_photos, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_tasks, '{}'::jsonb)) <> 'object' then raise exception 'Something was sent wrong. Reload the page.'; end if;
  if exists (select 1 from jsonb_each(coalesce(p_photos, '{}'::jsonb)) e where coalesce(e.value ->> 'path', '') !~ ('^' || p_branch || '/site-[A-Za-z0-9._-]+$')) then
    raise exception 'One of the photos isn''t from this app.';
  end if;
  insert into public.site_checks (branch_id, day) values (p_branch, p_day) on conflict (branch_id, day) do nothing;
  select * into v_row from public.site_checks where branch_id = p_branch and day = p_day for update;
  update public.site_checks
     set photos = coalesce(p_photos, '{}'::jsonb), tasks = coalesce(p_tasks, '{}'::jsonb),
         note = nullif(left(trim(coalesce(p_note, '')), 1000), ''),
         updated_at = now(), updated_by_name = v_who,
         status = case when p_submit then 'done' else v_row.status end,
         submitted_at = case when p_submit then now() else v_row.submitted_at end,
         submitted_by_name = case when p_submit then v_who else v_row.submitted_by_name end
   where id = v_row.id
  returning id into v_id;
  return v_id;
end $fn$;

do $fn$
declare f text;
begin
  foreach f in array array['count_walk_save(bigint, numeric, int)', 'count_walk_clear(bigint)', 'can_site_check(text)',
                           'site_check_save(text, date, jsonb, jsonb, text, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $fn$;

-- Check: should say 5 (the 4 count columns and the walk-through table).
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'inventory_count_lines'
          and column_name in ('count1_qty', 'count2_qty', 'count3_qty', 'verify_state'))
     + (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'site_checks') as walk_ready;
