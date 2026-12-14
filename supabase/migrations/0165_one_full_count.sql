-- =====================================================================
-- AMBIT Intelligence update 0165 - One full inventory count at a time, and "Take it back"
-- * A location's full count is waiting for approval: nobody can start another one there. (Starting
--   over after sending it in made duplicates: San Marcos had three on Dec 10, 2026.)
-- * "Take it back": the person counting (or an admin) brings a full count that's waiting for approval
--   back to counting, every number kept, fixes what's wrong and sends it in again.
-- * When a full count is approved, any other full count still waiting at that location is archived:
--   approving an older one later would put the same differences into stock twice.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

-- 1. Start (or carry on with) the full count, unless one is waiting for approval there.
create or replace function public.count_start_reconcile(p_branch text)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  c bigint;
  w public.inventory_counts;
begin
  if not (public.is_admin() or public.has_perm('inventory')) then raise exception 'You don''t have access to inventory.'; end if;
  if not exists (select 1 from public.inventory_sheets s where s.branch_id = p_branch and s.enabled) then
    raise exception 'This location''s inventory isn''t in the app yet.';
  end if;
  perform pg_advisory_xact_lock(hashtext('reconcile:' || p_branch));
  select id into c from public.inventory_counts where branch_id = p_branch and kind = 'reconcile' and status = 'open' order by id desc limit 1;
  if c is not null then return c; end if;
  select * into w from public.inventory_counts where branch_id = p_branch and kind = 'reconcile' and status = 'submitted' order by id desc limit 1;
  if w.id is not null then
    raise exception 'A full count here was sent in % by % and is waiting for approval. Open it and tap "Take it back" to fix a number instead of starting over.',
      to_char(w.submitted_at at time zone 'America/Chicago', 'Mon FMDD'), coalesce(w.submitted_by_name, 'someone');
  end if;
  insert into public.inventory_counts (branch_id, kind, status, started_by_name) values (p_branch, 'reconcile', 'open', public.my_name()) returning id into c;
  -- Every item on the COUNT SHEET (spray foam lot by lot), in sheet order.
  insert into public.inventory_count_lines (count_id, product_id, sku, name, unit, lot_id, lot_no)
  select c, i.product_id, coalesce(x.sku, i.sku), p.name, p.unit, x.id, nullif(x.lot_no, '')
    from public.inventory i
    join public.products p on p.id = i.product_id
    left join public.inventory_lots x on x.branch_id = i.branch_id and x.product_id = i.product_id and x.on_sheet
   where i.branch_id = p_branch and i.on_sheet
   order by i.sheet_row nulls last, x.use_by nulls last, x.id;
  return c;
end $fn$;

-- 2. Take a full count that's waiting for approval back to counting (every number kept).
create or replace function public.count_reopen(p_count bigint)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  k   public.inventory_counts;
  who text := coalesce(public.my_name(), 'AMBIT A.I.');
begin
  if not (public.is_admin() or public.has_perm('inventory')) then raise exception 'You don''t have access to inventory.'; end if;
  select * into k from public.inventory_counts where id = p_count for update;
  if k.id is null then raise exception 'Count not found.'; end if;
  if k.kind <> 'reconcile' then raise exception 'Only a full inventory count can be taken back.'; end if;
  if k.status <> 'submitted' then raise exception 'This count isn''t waiting for approval, so there''s nothing to take back.'; end if;
  perform pg_advisory_xact_lock(hashtext('reconcile:' || k.branch_id));
  if exists (select 1 from public.inventory_counts where branch_id = k.branch_id and kind = 'reconcile' and status = 'open' and id <> k.id) then
    raise exception 'Another full count is being counted at this location. Finish or send in that one first.';
  end if;
  update public.inventory_counts set status = 'open', submitted_at = null, submitted_by_name = null where id = k.id;
  insert into public.inventory_log (branch_id, kind, message, by_name)
  values (k.branch_id, 'count', 'Full inventory count #' || k.id || ' taken back to fix before approval. Every number was kept.', who);
  return k.id;
end $fn$;

revoke all on function public.count_reopen(bigint) from public, anon;
grant execute on function public.count_reopen(bigint) to authenticated;

-- 3. A full count approved: any other full count still waiting at that location is archived.
create or replace function public.count_full_replaces()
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
  update public.inventory_counts r
     set status = 'archived', reviewed_at = now(), reviewed_by_name = v_who, archived_by_count = new.id,
         review_note = 'Archived: full count #' || new.id || ', approved ' || v_day
                       || ', replaced this one, so its differences were not added to stock.'
   where r.branch_id = new.branch_id and r.kind = 'reconcile' and r.status = 'submitted' and r.id <> new.id;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into public.inventory_log (branch_id, kind, message, by_name)
    values (new.branch_id, 'count',
            'Full count #' || new.id || ' approved: ' || v_n || ' other full ' || case when v_n = 1 then 'count' else 'counts' end
              || ' still waiting here ' || case when v_n = 1 then 'was' else 'were' end || ' archived (replaced).',
            v_who);
  end if;
  return new;
end $fn$;

drop trigger if exists inventory_counts_full_replaces on public.inventory_counts;
create trigger inventory_counts_full_replaces
  after update of status on public.inventory_counts
  for each row
  when (new.kind = 'reconcile' and new.status = 'approved' and old.status is distinct from 'approved')
  execute function public.count_full_replaces();

revoke all on function public.count_full_replaces() from public, anon, authenticated;

-- Check: should say 3 (start, take back, replace).
select count(*) as "0165 functions (should be 3)" from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('count_start_reconcile', 'count_reopen', 'count_full_replaces');
