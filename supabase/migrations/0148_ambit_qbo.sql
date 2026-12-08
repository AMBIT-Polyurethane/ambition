-- =====================================================================
-- AMBIT Intelligence update 0148 - AMBIT's own QuickBooks (read-only first)
-- * ambit_qbo_link: the one connection between A.I. and AMBIT's QuickBooks company (Admin > QuickBooks).
--   The keys are encrypted by the app. No login can read this table: only the server does, for admins.
--   start_at is the start date: only orders created after it can ever go to QuickBooks (nothing goes yet).
-- * ambit_qbo_checks: each "Run the check": where A.I. and QuickBooks disagree (stock, prices, customers,
--   invoices). Read-only: the check never changes anything in QuickBooks or in A.I.
-- * ambit_qbo_log: connect, disconnect and check history.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.ambit_qbo_link (
  company_id          text primary key default 'ambit' check (company_id = 'ambit'),
  realm_id            text not null,
  qbo_company         text,
  env                 text not null default 'production' check (env in ('production', 'sandbox')),
  access_enc          text,
  refresh_enc         text,
  access_expires_at   timestamptz,
  refresh_expires_at  timestamptz,
  settings            jsonb not null default '{}'::jsonb,
  income_account      text,
  income_account_name text,
  connected_by        uuid,
  connected_by_name   text,
  connected_at        timestamptz not null default now(),
  start_at            timestamptz,
  last_sync_at        timestamptz,
  cdc_since           timestamptz,
  last_error          text,
  last_error_at       timestamptz
);
alter table public.ambit_qbo_link enable row level security;
revoke all on public.ambit_qbo_link from anon, authenticated;

create table if not exists public.ambit_qbo_checks (
  id           bigint generated always as identity primary key,
  ran_at       timestamptz not null default now(),
  ran_by_name  text,
  realm_id     text,
  env          text,
  summary      jsonb not null default '{}'::jsonb,
  rows         jsonb not null default '[]'::jsonb,
  error        text
);
create index if not exists ambit_qbo_checks_ran_idx on public.ambit_qbo_checks(ran_at desc);
alter table public.ambit_qbo_checks enable row level security;
revoke all on public.ambit_qbo_checks from anon, authenticated;

create table if not exists public.ambit_qbo_log (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  kind     text not null,
  ok       boolean not null default true,
  message  text
);
create index if not exists ambit_qbo_log_at_idx on public.ambit_qbo_log(at desc);
alter table public.ambit_qbo_log enable row level security;
revoke all on public.ambit_qbo_log from anon, authenticated;

-- Check: should say 3 (the link, the checks and the log).
select count(*) as tables_ready
  from information_schema.tables
 where table_schema = 'public' and table_name in ('ambit_qbo_link', 'ambit_qbo_checks', 'ambit_qbo_log');
