-- 0141: AMBIT-OPS invoices, payments and the QuickBooks Online link.
--  * ops_job_billing: how a job is billed: AIA pay applications (with retainage and the project's names) or not.
--  * ops_invoices + ops_invoice_lines: deposit, progress, final, standard and AIA invoices. A number each
--    (1001 and up, per company), a private link for the customer, and where it stands in QuickBooks.
--  * ops_payments: money received against an invoice (typed in AMBIT-OPS, or brought over from QuickBooks).
--    The invoice's paid amount and status (sent, partial, paid) follow its payments by themselves.
--  * ops_qbo_links / ops_qbo_map / ops_qbo_log: each contractor's own QuickBooks connection, which records match,
--    and what each sync did. The keys are encrypted by the app and no login can read these tables: only the
--    server does, after checking the person's role.
-- Money is the owner's, the office's and accounting's (and AMBIT support's, who act as the owner).
-- Safe to run again.

-- ---------------------------------------------------------------- how a job is billed
create table if not exists public.ops_job_billing (
  job_id         uuid primary key references public.ops_jobs(id) on delete cascade,
  company_id     uuid not null references public.companies(id) on delete cascade,
  aia            boolean not null default false,
  retainage_pct  numeric(5,2) not null default 0 check (retainage_pct >= 0 and retainage_pct <= 50),
  project_name   text,
  project_no     text,
  owner_name     text,
  owner_address  text,
  architect      text,
  contract_for   text,
  contract_date  date,
  po             text,
  updated_at     timestamptz not null default now()
);
create index if not exists ops_job_billing_company_idx on public.ops_job_billing(company_id);
alter table public.ops_job_billing enable row level security;
drop policy if exists ops_job_billing_all on public.ops_job_billing;
create policy ops_job_billing_all on public.ops_job_billing for all to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'))
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and job_id in (select j.id from public.ops_jobs j where j.company_id = public.ops_company()));
drop trigger if exists ops_job_billing_touch on public.ops_job_billing;
create trigger ops_job_billing_touch before update on public.ops_job_billing for each row execute function public.ops_touch();

-- ---------------------------------------------------------------- invoices
create table if not exists public.ops_invoices (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  number         int,
  job_id         uuid references public.ops_jobs(id) on delete set null,
  customer_id    uuid not null references public.ops_customers(id) on delete restrict,
  property_id    uuid references public.ops_properties(id) on delete set null,
  kind           text not null default 'standard' check (kind in ('standard', 'deposit', 'progress', 'final', 'aia')),
  status         text not null default 'draft' check (status in ('draft', 'sent', 'partial', 'paid', 'void')),
  title          text,
  issue_date     date not null default ((now() at time zone 'America/Chicago')::date),
  due_date       date,
  terms_days     int,
  po             text,
  memo           text,
  subtotal       numeric(12,2) not null default 0,
  tax_rate       numeric(6,3),
  tax            numeric(12,2) not null default 0,
  tax_note       text,
  total          numeric(12,2) not null default 0,
  paid           numeric(12,2) not null default 0,
  balance        numeric(12,2) generated always as (total - paid) stored,
  -- AIA pay applications: the application number, the period, retainage, and the summary page's numbers.
  app_no         int,
  period_to      date,
  retainage_pct  numeric(5,2),
  aia            jsonb,
  public_token   text unique,
  sent_at        timestamptz,
  sent_to        text,
  viewed_at      timestamptz,
  voided_at      timestamptz,
  void_reason    text,
  qbo_id         text,
  qbo_sync       text check (qbo_sync is null or qbo_sync in ('pending', 'synced', 'error', 'off')),
  qbo_error      text,
  qbo_synced_at  timestamptz,
  qbo_pay_link   text,
  created_by     uuid,
  created_by_name text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists ops_invoices_number_idx on public.ops_invoices(company_id, number);
create index if not exists ops_invoices_company_idx on public.ops_invoices(company_id, issue_date desc);
create index if not exists ops_invoices_job_idx on public.ops_invoices(job_id);
create index if not exists ops_invoices_customer_idx on public.ops_invoices(customer_id);

create table if not exists public.ops_invoice_lines (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  invoice_id   uuid not null references public.ops_invoices(id) on delete cascade,
  sort         int not null default 0,
  kind         text not null default 'item' check (kind in ('item', 'deposit', 'progress', 'less', 'adjust', 'sov')),
  job_line_id  uuid references public.ops_job_lines(id) on delete set null,
  sov_key      text,
  name         text not null,
  detail       text,
  qty          numeric(12,3),
  unit         text,
  rate         numeric(12,4),
  amount       numeric(12,2) not null default 0,
  -- AIA schedule of values (G703): the line's value, work done before this application, this period, stored
  scheduled    numeric(12,2),
  prev_done    numeric(12,2),
  this_period  numeric(12,2),
  stored       numeric(12,2),
  created_at   timestamptz not null default now()
);
alter table public.ops_invoice_lines add column if not exists sov_key text;
create index if not exists ops_invoice_lines_invoice_idx on public.ops_invoice_lines(invoice_id, sort);

create table if not exists public.ops_payments (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete cascade,
  invoice_id    uuid not null references public.ops_invoices(id) on delete cascade,
  customer_id   uuid references public.ops_customers(id) on delete set null,
  amount        numeric(12,2) not null check (amount > 0),
  method        text not null default 'check' check (method in ('check', 'card', 'ach', 'cash', 'financing', 'other')),
  reference     text,
  received_on   date not null default ((now() at time zone 'America/Chicago')::date),
  note          text,
  source        text not null default 'ops' check (source in ('ops', 'quickbooks')),
  qbo_id        text,
  qbo_sync      text check (qbo_sync is null or qbo_sync in ('pending', 'synced', 'error', 'off')),
  qbo_error     text,
  created_by    uuid,
  created_by_name text,
  created_at    timestamptz not null default now()
);
create index if not exists ops_payments_invoice_idx on public.ops_payments(invoice_id);
create index if not exists ops_payments_company_idx on public.ops_payments(company_id, received_on desc);
create unique index if not exists ops_payments_qbo_idx on public.ops_payments(invoice_id, qbo_id) where qbo_id is not null;

-- Numbers: invoice 1001 and up for each contractor.
create or replace function public.ops_invoices_stamp() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op = 'INSERT' then
    new.number := coalesce(new.number, public.ops_next(new.company_id, 'invoice'));
  end if;
  new.updated_at := now();
  return new;
end $fn$;
revoke all on function public.ops_invoices_stamp() from public, anon, authenticated;
drop trigger if exists ops_invoices_stamp on public.ops_invoices;
create trigger ops_invoices_stamp before insert or update on public.ops_invoices for each row execute function public.ops_invoices_stamp();

-- The invoice's paid amount and status follow its payments.
create or replace function public.ops_invoice_settle(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_paid numeric;
begin
  select coalesce(sum(amount), 0) into v_paid from public.ops_payments where invoice_id = p_invoice;
  update public.ops_invoices i
     set paid = v_paid,
         status = case when i.status in ('draft', 'void') then i.status
                       when v_paid >= i.total and i.total > 0 then 'paid'
                       when v_paid > 0 then 'partial'
                       else 'sent' end
   where i.id = p_invoice;
end $fn$;
revoke all on function public.ops_invoice_settle(uuid) from public, anon, authenticated;

create or replace function public.ops_payments_settle() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.ops_invoice_settle(old.invoice_id); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.ops_invoice_settle(new.invoice_id); end if;
  return null;
end $fn$;
revoke all on function public.ops_payments_settle() from public, anon, authenticated;
drop trigger if exists ops_payments_settle on public.ops_payments;
create trigger ops_payments_settle after insert or update or delete on public.ops_payments for each row execute function public.ops_payments_settle();

alter table public.ops_invoices enable row level security;
alter table public.ops_invoice_lines enable row level security;
alter table public.ops_payments enable row level security;

drop policy if exists ops_invoices_read on public.ops_invoices;
create policy ops_invoices_read on public.ops_invoices for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));
drop policy if exists ops_invoices_add on public.ops_invoices;
create policy ops_invoices_add on public.ops_invoices for insert to authenticated
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and customer_id in (select c.id from public.ops_customers c where c.company_id = public.ops_company())
              and (job_id is null or job_id in (select j.id from public.ops_jobs j where j.company_id = public.ops_company())));
drop policy if exists ops_invoices_change on public.ops_invoices;
create policy ops_invoices_change on public.ops_invoices for update to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'))
  with check (company_id = public.ops_company());
drop policy if exists ops_invoices_remove on public.ops_invoices;
create policy ops_invoices_remove on public.ops_invoices for delete to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting') and status = 'draft');

-- Lines can only change while the invoice is a draft (a sent invoice is voided and redone instead).
drop policy if exists ops_invoice_lines_all on public.ops_invoice_lines;
drop policy if exists ops_invoice_lines_read on public.ops_invoice_lines;
create policy ops_invoice_lines_read on public.ops_invoice_lines for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));
drop policy if exists ops_invoice_lines_add on public.ops_invoice_lines;
create policy ops_invoice_lines_add on public.ops_invoice_lines for insert to authenticated
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and invoice_id in (select i.id from public.ops_invoices i where i.company_id = public.ops_company() and i.status = 'draft'));
drop policy if exists ops_invoice_lines_change on public.ops_invoice_lines;
create policy ops_invoice_lines_change on public.ops_invoice_lines for update to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
         and invoice_id in (select i.id from public.ops_invoices i where i.company_id = public.ops_company() and i.status = 'draft'))
  with check (company_id = public.ops_company());
drop policy if exists ops_invoice_lines_remove on public.ops_invoice_lines;
create policy ops_invoice_lines_remove on public.ops_invoice_lines for delete to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
         and invoice_id in (select i.id from public.ops_invoices i where i.company_id = public.ops_company() and i.status = 'draft'));

drop policy if exists ops_payments_read on public.ops_payments;
create policy ops_payments_read on public.ops_payments for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));
drop policy if exists ops_payments_add on public.ops_payments;
create policy ops_payments_add on public.ops_payments for insert to authenticated
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and invoice_id in (select i.id from public.ops_invoices i where i.company_id = public.ops_company() and i.status in ('sent', 'partial', 'paid')));
drop policy if exists ops_payments_change on public.ops_payments;
create policy ops_payments_change on public.ops_payments for update to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'))
  with check (company_id = public.ops_company());
drop policy if exists ops_payments_remove on public.ops_payments;
create policy ops_payments_remove on public.ops_payments for delete to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'));

-- Invoice settings (terms and the note on every invoice): the owner, the office and accounting.
create or replace function public.ops_save_invoice_settings(p_terms int, p_note text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.ops_is('owner', 'office', 'accounting') then raise exception 'Only the owner, the office or accounting can change invoice settings.'; end if;
  if p_terms is not null and (p_terms < 0 or p_terms > 120) then raise exception 'Pick terms between 0 and 120 days.'; end if;
  update public.companies
     set ops_settings = ops_settings || jsonb_build_object('invoice_terms_days', coalesce(p_terms, 0), 'invoice_note', left(coalesce(p_note, ''), 600))
   where id = public.ops_company();
end $fn$;
revoke all on function public.ops_save_invoice_settings(int, text) from public, anon;
grant execute on function public.ops_save_invoice_settings(int, text) to authenticated;

-- ---------------------------------------------------------------- the customer's private link
-- What the customer sees from the link in their email: the invoice, its lines, what's paid, the contractor's
-- name and logo. The first open is noted on the invoice. Drafts never show.
create or replace function public.ops_invoice_view(p_token text, p_count boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  i public.ops_invoices;
  co public.companies;
begin
  if coalesce(length(p_token), 0) < 32 then return null; end if;
  select * into i from public.ops_invoices where public_token = p_token and status <> 'draft';
  if i.id is null then return null; end if;
  select * into co from public.companies where id = i.company_id and ops_enabled;
  if co.id is null then return null; end if;
  if p_count and i.viewed_at is null then
    update public.ops_invoices set viewed_at = now() where id = i.id;
  end if;
  return jsonb_build_object(
    'invoice', jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'status', i.status, 'title', i.title,
               'issue_date', i.issue_date, 'due_date', i.due_date, 'po', i.po, 'memo', i.memo, 'subtotal', i.subtotal,
               'tax_rate', i.tax_rate, 'tax', i.tax, 'tax_note', i.tax_note, 'total', i.total, 'paid', i.paid, 'balance', i.balance,
               'app_no', i.app_no, 'period_to', i.period_to, 'retainage_pct', i.retainage_pct, 'aia', i.aia,
               'voided_at', i.voided_at, 'pay_link', i.qbo_pay_link),
    'company', jsonb_build_object('name', coalesce(nullif(co.ops_settings->>'display_name', ''), co.name), 'logo_path', co.ops_logo_path,
               'phone', co.ops_settings->>'phone', 'email', co.ops_settings->>'email', 'website', co.ops_settings->>'website',
               'address', co.ops_settings->>'address', 'license_no', co.ops_settings->>'license_no', 'color', co.ops_settings->>'color',
               'pay_note', co.ops_settings->>'invoice_note'),
    'customer', (select jsonb_build_object('name', c.name, 'email', c.email, 'phone', c.phone) from public.ops_customers c where c.id = i.customer_id),
    'property', (select jsonb_build_object('street', p.street, 'city', p.city, 'state', p.state, 'zip', p.zip) from public.ops_properties p where p.id = i.property_id),
    'job', (select jsonb_build_object('number', j.number, 'title', j.title) from public.ops_jobs j where j.id = i.job_id),
    'billing', (select jsonb_build_object('project_name', b.project_name, 'project_no', b.project_no, 'owner_name', b.owner_name,
               'owner_address', b.owner_address, 'architect', b.architect, 'contract_for', b.contract_for, 'contract_date', b.contract_date)
                 from public.ops_job_billing b where b.job_id = i.job_id and i.kind = 'aia'),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'name', l.name, 'detail', l.detail, 'qty', l.qty, 'unit', l.unit,
               'rate', l.rate, 'amount', l.amount, 'scheduled', l.scheduled, 'prev_done', l.prev_done, 'this_period', l.this_period,
               'stored', l.stored) order by l.sort) from public.ops_invoice_lines l where l.invoice_id = i.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'received_on', p.received_on, 'method', p.method) order by p.received_on)
               from public.ops_payments p where p.invoice_id = i.id), '[]'::jsonb)
  );
end $fn$;
revoke all on function public.ops_invoice_view(text, boolean) from public;
grant execute on function public.ops_invoice_view(text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------- QuickBooks Online (server only)
create table if not exists public.ops_qbo_links (
  company_id          uuid primary key references public.companies(id) on delete cascade,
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
  last_sync_at        timestamptz,
  cdc_since           timestamptz,
  last_error          text,
  last_error_at       timestamptz
);
create unique index if not exists ops_qbo_links_realm_idx on public.ops_qbo_links(realm_id);
alter table public.ops_qbo_links enable row level security;
revoke all on public.ops_qbo_links from anon, authenticated;

create table if not exists public.ops_qbo_map (
  company_id  uuid not null references public.companies(id) on delete cascade,
  kind        text not null check (kind in ('customer', 'item', 'invoice', 'payment')),
  local_id    text not null,
  qbo_id      text not null,
  sync_token  text,
  name        text,
  updated_at  timestamptz not null default now(),
  primary key (company_id, kind, local_id)
);
create index if not exists ops_qbo_map_qbo_idx on public.ops_qbo_map(company_id, kind, qbo_id);
alter table public.ops_qbo_map enable row level security;
revoke all on public.ops_qbo_map from anon, authenticated;

create table if not exists public.ops_qbo_log (
  id          bigserial primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  at          timestamptz not null default now(),
  kind        text not null,
  ok          boolean not null default true,
  message     text
);
create index if not exists ops_qbo_log_company_idx on public.ops_qbo_log(company_id, at desc);
alter table public.ops_qbo_log enable row level security;
revoke all on public.ops_qbo_log from anon, authenticated;

notify pgrst, 'reload schema';

select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('ops_job_billing', 'ops_invoices', 'ops_invoice_lines', 'ops_payments', 'ops_qbo_links', 'ops_qbo_map', 'ops_qbo_log')) as "new tables (7)",
       (select count(*) from pg_proc where proname in ('ops_invoice_view', 'ops_invoice_settle', 'ops_payments_settle', 'ops_invoices_stamp', 'ops_save_invoice_settings')) as "new functions (5)";
