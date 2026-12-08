-- 0147: QuickBooks both ways, each item on its own switch (Settings > Invoices & QuickBooks).
-- Invoices can now come from QuickBooks too: ops_invoices.source says where each one was made ("ops" here,
-- "quickbooks" there). An invoice made in QuickBooks follows QuickBooks; one made here stays ours.
-- (Customers and Cost HUB items brought in from QuickBooks are marked with their existing source / cost_source.)
-- Run once in the Supabase SQL editor (new tab, paste, Run).

alter table public.ops_invoices add column if not exists source text not null default 'ops';

do $fn$ begin
  alter table public.ops_invoices add constraint ops_invoices_source_check check (source in ('ops', 'quickbooks'));
exception when duplicate_object then null; end $fn$;

notify pgrst, 'reload schema';

select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_invoices' and column_name = 'source')
            then 'quickbooks two-way ready' else 'NOT added' end as status;
