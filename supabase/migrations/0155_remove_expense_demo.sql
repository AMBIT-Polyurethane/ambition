-- 0155: The expense reports test data is removed for good.
--  * Deletes the 5 made-up employees (Tyler Brooks, Marcus Reed, Dana Whitfield, Luis Ortega, Brandon Cole, all with
--    @expense-demo.invalid addresses that could never sign in) and everything made for them: their receipts, monthly
--    reports, test card charges, test cards and the test statement upload.
--  * Real people's receipts and reports are not touched (on Dec 9: 16 receipts from 6 people and Chas Costa's
--    November report).
--  * The "Load demo data" tool is removed, so the test data can't come back (the 1205c update takes its button away).
-- This can't be undone. Run once in Supabase > SQL Editor. Safe to run again.

begin;

drop table if exists pg_temp.x_demo;
create temp table x_demo as
  select id from public.profiles where demo and email like '%@expense-demo.invalid';

-- Card charges first (they point at the receipts and the upload), then the rest.
delete from public.expense_charges where demo or user_id in (select id from x_demo);
delete from public.expense_cards   where demo or user_id in (select id from x_demo);
delete from public.expense_imports where demo;
delete from public.expense_reports  where user_id in (select id from x_demo);
delete from public.expense_receipts where user_id in (select id from x_demo);
delete from auth.users where id in (select id from x_demo);   -- their profiles go with them

-- The demo loader and its helpers (0051).
drop function if exists public.expense_demo_fill();
drop function if exists public.expense_demo_clear();
drop function if exists public.xd_buy(uuid, text, date, text, numeric, text, uuid, text, text, text, boolean, numeric, text, boolean, uuid);
drop function if exists public.xd_pick(text[]);
drop function if exists public.xd_rnd(numeric, numeric);

commit;

-- Check: nothing from the test left (0s), and the real receipts and reports still there.
select (select count(*) from public.profiles where demo) as "Test employees left (0)",
       (select count(*) from public.expense_charges where demo) as "Test charges left (0)",
       (select count(*) from public.expense_cards where demo) as "Test cards left (0)",
       (select count(*) from public.expense_receipts) as "Real receipts kept (16)",
       (select count(*) from public.expense_reports) as "Real reports kept (1)";
