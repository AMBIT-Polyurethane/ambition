-- 0145: A coverage chart on any product (loose fill, spray foam, anything whose coverage and labor change with the
-- depth or R-value). Each row of a product's chart is a row in ops_cost_depths (spray foam already keeps its depths
-- there): the depth, the R-value, the labor per sq ft at that depth, and now the coverage per stocked unit at that
-- depth (sq ft per bag, per set...). Quotes price a line from the row it picks.
-- Run once in the Supabase SQL editor (new tab, paste, Run).

alter table public.ops_cost_depths add column if not exists coverage_sqft numeric(12,2);

notify pgrst, 'reload schema';

select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_cost_depths' and column_name = 'coverage_sqft')
            then 'coverage charts ready' else 'NOT added' end as status;
