-- 0170  Turn a plan page on the takeoff screen.
--   * takeoff_sheets.rotation: 0, 90, 180 or 270 (degrees clockwise). Only the picture turns; every shape stays
--     in the page's own points, so nothing that was measured moves or changes size.
--   * The floor overlay's own turn is saved inside takeoffs.overlay (rot), so it needs no change here.
-- Safe to run more than once. ASCII only.

alter table public.takeoff_sheets add column if not exists rotation smallint not null default 0;
do $$ begin
  alter table public.takeoff_sheets add constraint takeoff_sheets_rotation_check check (rotation in (0, 90, 180, 270));
exception when duplicate_object then null; end $$;

select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'takeoff_sheets' and column_name = 'rotation') as "rotation column (should be 1)";
