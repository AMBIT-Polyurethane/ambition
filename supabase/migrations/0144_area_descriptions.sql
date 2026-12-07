-- 0144: Each product's wording on proposals, by work area: {"EW": "{depth}\" Open Cell Spray Foam insulation at
-- all exterior walls.", "RL": "...", "*": "...any other work area"}. Quote lines fill it in from the work area and
-- depth; typing your own on a quote offers to save it here. Edited in the Cost HUB too.
-- Run once in the Supabase SQL editor (new tab, paste, Run).

alter table public.ops_products add column if not exists area_descriptions jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';

select case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ops_products' and column_name = 'area_descriptions')
            then 'area descriptions ready' else 'NOT added' end as status;
