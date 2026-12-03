-- 0133  Takeoffs: the job setup questionnaire and sheet sorting.
--   * takeoffs.setup: the estimator's answers before the takeoff starts (foundation type, ceiling or roof
--     deck, insulation types, garage and porch attics, garage walls, sound insulation). The AI reads it.
--   * takeoff_sheets.skip: why a sheet is left out: 'cover' and 'site' stay in the list but aren't read;
--     'electrical', 'mechanical', 'plumbing', 'fire', 'landscape' and 'hidden' are tucked away and not read.
--   * takeoffs.sheets_sorted_at: when the sheets were sorted (so it happens once per takeoff).
-- Safe to run more than once. ASCII only.

alter table public.takeoffs add column if not exists setup jsonb;
alter table public.takeoffs add column if not exists sheets_sorted_at timestamptz;
alter table public.takeoff_sheets add column if not exists skip text;

do $fn$ begin
  alter table public.takeoff_sheets add constraint takeoff_sheets_skip_check
    check (skip is null or skip in ('cover', 'site', 'electrical', 'mechanical', 'plumbing', 'fire', 'landscape', 'hidden'));
exception when duplicate_object then null; end $fn$;

select 'Takeoff setup ready' as status;
