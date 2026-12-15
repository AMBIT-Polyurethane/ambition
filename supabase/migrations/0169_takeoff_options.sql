-- 0169  Takeoff options: work that is not in the base bid.
--   * takeoff_items.option_no: empty = the base bid; 2, 3 ... = Option 2, Option 3 (not on the base bid).
--     On the takeoff, a shape can be moved to an option ("Add option"); the items list shows each option
--     under its own heading. "Quote it" makes the base bid Option 1 and each takeoff option its own quote
--     option (the base bid plus that option's work).
-- Safe to run more than once. ASCII only.

alter table public.takeoff_items add column if not exists option_no smallint;
do $$ begin
  alter table public.takeoff_items add constraint takeoff_items_option_no_check check (option_no is null or option_no between 2 and 20);
exception when duplicate_object then null; end $$;

select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'takeoff_items' and column_name = 'option_no') as "option column (should be 1)";
