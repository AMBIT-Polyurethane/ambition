-- 0128: (1) a sales rep sees and works only their own estimates, (2) a new customer's price request makes a sample
-- ("dummy") estimate with one of each item at the proposed prices, (3) sales commissions: each rep sees only their
-- own, live; admins see everyone's and print the monthly statements.

-- ================================================================ 1. estimates: reps see only their own
-- Who sees every estimate: admins, the order desk, CRMs (they add freight) and sales managers (Sales dashboard).
create or replace function public.estimates_see_all() returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin() or public.has_perm('order_desk') or public.has_perm('estimate_freight') or public.has_perm('sales_dashboard')
$fn$;
revoke all on function public.estimates_see_all() from public, anon;
grant execute on function public.estimates_see_all() to authenticated;

drop policy if exists estimates_read on public.estimates;
create policy estimates_read on public.estimates for select to authenticated
  using (public.estimates_see_all() or created_by = auth.uid());
-- (estimate_items_read already follows the estimate it belongs to.)

-- Changing someone else's estimate (send, reprice, cancel, edit): only the people who see them all.
-- Placing the order (it turns 'converted') is fine for whoever places it.
create or replace function public.estimates_owner_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.status = 'converted' and old.status is distinct from 'converted' then return new; end if;
  if auth.uid() is not null and old.created_by is distinct from auth.uid() and not public.estimates_see_all() then
    raise exception 'That estimate belongs to another rep.';
  end if;
  return new;
end $fn$;
revoke all on function public.estimates_owner_guard() from public, anon, authenticated;
drop trigger if exists estimates_owner_guard on public.estimates;
create trigger estimates_owner_guard before update on public.estimates for each row execute function public.estimates_owner_guard();

-- Turning an estimate into an order: same rule.
create or replace function public.estimate_to_draft(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare e public.estimates; d uuid; who text := coalesce(public.my_name(), 'AMBIT');
begin
  if not (public.is_admin() or public.has_perm('ordering')) then raise exception 'Placing orders takes the Ordering permission.'; end if;
  select * into e from public.estimates where id = p_id;
  if e.id is null or (e.created_by is distinct from auth.uid() and not public.estimates_see_all()) then raise exception 'Estimate not found.'; end if;
  if e.status = 'converted' then raise exception 'This estimate is already an order.'; end if;
  if e.status = 'cancelled' then raise exception 'This estimate was cancelled.'; end if;
  insert into public.order_drafts (created_by, created_by_name, source_text, customer_text, company_id, branch_id, delivery_method,
                                   ship_address, notes, items, status, estimate_id)
  values (auth.uid(), who, 'Estimate EST-' || e.est_no, e.company_name, e.company_id, e.branch_id, e.delivery_method, e.ship_address,
          left(concat_ws(' ', 'From estimate EST-' || e.est_no || '.',
                         case when coalesce(e.freight, 0) > 0 then 'Quoted freight $' || to_char(e.freight, 'FM999,999,990.00') || coalesce(' (' || e.freight_note || ')', '') || '.' end,
                         e.customer_note), 2000),
          (select coalesce(jsonb_agg(jsonb_build_object('raw', i.sku || ' ' || i.name, 'product_id', i.product_id, 'qty', i.qty, 'confidence', 1, 'note', null) order by i.sort), '[]'::jsonb)
             from public.estimate_items i where i.estimate_id = p_id and i.product_id is not null),
          'draft', p_id)
  returning id into d;
  return d;
end $fn$;
revoke all on function public.estimate_to_draft(uuid) from public, anon;
grant execute on function public.estimate_to_draft(uuid) to authenticated;

-- ================================================================ 2. sample estimate from a new customer's price request
-- A new customer isn't in the app yet, so the estimate has their name but no customer record, and keeps the prices
-- from the price request (they're not on any price list yet).
alter table public.estimates alter column company_id drop not null;
alter table public.estimates add column if not exists prf_id bigint references public.price_requests(id) on delete set null;
create index if not exists estimates_prf on public.estimates(prf_id) where prf_id is not null;

create or replace function public.estimate_recalc(p_id uuid) returns void
language plpgsql security definer set search_path = public as $fn$
declare
  e   public.estimates;
  lines jsonb;
  ln  jsonb;
  k   int := 0;
  t   record;
  ex  text;
  sub numeric;
  base numeric;
  ids bigint[];
begin
  select * into e from public.estimates where id = p_id;
  if e.id is null then return; end if;
  -- A price request's sample estimate (no customer record yet) keeps the proposed prices.
  if e.company_id is not null or e.prf_id is null then
    select coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'qty', qty) order by sort, id), '[]'::jsonb), array_agg(id order by sort, id)
      into lines, ids from public.estimate_items where estimate_id = p_id and product_id is not null;
    lines := public.price_lines(e.company_id, lines);
    for ln in select * from jsonb_array_elements(lines) loop
      k := k + 1;
      update public.estimate_items
         set unit_price = (ln->>'unit_price')::numeric, line_total = (ln->>'line_total')::numeric,
             price_parts = case when jsonb_typeof(ln->'price_parts') = 'array' then ln->'price_parts' end,
             basis = ln->>'basis', per_price = (ln->>'per')::numeric, price_source = ln->>'source'
       where id = ids[k];
    end loop;
  else
    update public.estimate_items set line_total = case when unit_price is not null then round(unit_price * qty, 2) end where estimate_id = p_id;
  end if;
  select coalesce(sum(line_total), 0), bool_or(unit_price is null) into sub, e.has_unpriced from public.estimate_items where estimate_id = p_id;
  if e.company_id is not null then
    select x.state into ex from public.company_tax_state(e.company_id) x;
  end if;
  e.tax_exempt := coalesce(ex in ('ok', 'expiring'), false);
  if not e.tax_rate_manual then
    select * into t from public.tax_rate_for(e.delivery_method, e.branch_id, e.ship_state, e.ship_zip);
    e.tax_rate := t.rate;
    e.tax_freight := coalesce(t.tax_freight, true);
    e.tax_source := t.source;
  end if;
  base := sub + case when e.tax_freight then coalesce(e.freight, 0) else 0 end;
  e.tax := case when e.tax_exempt then 0 when e.tax_rate is null then null else round(base * e.tax_rate / 100, 2) end;
  update public.estimates
     set subtotal = round(sub, 2), has_unpriced = coalesce(e.has_unpriced, false), tax_exempt = e.tax_exempt, tax_rate = e.tax_rate,
         tax_freight = e.tax_freight, tax_source = case when e.tax_rate_manual then coalesce(e.tax_source, 'Typed in') else e.tax_source end,
         tax = e.tax,
         total = round(sub + coalesce(e.freight, 0) + coalesce(e.tax, 0), 2),
         priced_on = (now() at time zone 'America/Chicago')::date, updated_at = now()
   where id = p_id;
end $fn$;
revoke all on function public.estimate_recalc(uuid) from public, anon, authenticated;

-- One of each item on the request, at the price the rep asked for. Foam and fiberglass are quoted by type, so the
-- estimate shows one product of each type (per lb x the drum's pounds; per sq ft x the bag's square feet).
create or replace function public.estimate_from_prf(p_request bigint) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  r    public.price_requests;
  me   public.profiles;
  e_id uuid;
  l    record;
  pid  uuid;
  pr   public.products;
  n    int := 0;
  up   numeric;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into r from public.price_requests where id = p_request;
  if r.id is null then raise exception 'Price request not found.'; end if;
  if r.created_by is distinct from auth.uid() and not public.is_admin() then raise exception 'Only the rep who sent it can do that.'; end if;
  if r.company_id is not null then raise exception 'Sample estimates are for new customers (existing ones get a normal estimate).'; end if;
  select id into e_id from public.estimates where prf_id = r.id and status <> 'cancelled' order by created_at limit 1;
  if e_id is not null then return e_id; end if;
  insert into public.estimates (company_id, company_name, status, created_by, created_by_name, created_by_email, delivery_method, branch_id,
                                customer_note, staff_note, valid_until, prf_id)
  values (null, r.company_name, 'ready', auth.uid(), coalesce(public.my_name(), me.email), me.email, 'pickup',
          coalesce(r.branch_id, me.branch_id),
          'Sample estimate: one of each item on your price request, at the prices proposed for you. Prices are pending approval.',
          'Made automatically from price request PR-' || (1000 + r.id) || '.',
          coalesce(r.valid_until, (now() at time zone 'America/Chicago')::date + 30), r.id)
  returning id into e_id;
  for l in select * from public.price_request_lines where request_id = r.id and requested_price > 0 order by id loop
    pid := l.product_id;
    if coalesce(cardinality(l.applies_to), 0) > 0 then
      select x.id into pid from public.products x
       where x.id = any(l.applies_to) and x.active
       order by case when l.basis = 'sqft' and x.sqft_per_unit is null then 1 when l.basis = 'lb' and public.price_lbs(x.id) is null then 1 else 0 end,
                x.name ~* 'winter|arctic', coalesce(x.sort, 0), x.name
       limit 1;
    end if;
    select * into pr from public.products where id = pid;
    if pr.id is null then continue; end if;
    up := case coalesce(l.basis, 'unit')
            when 'lb' then round(l.requested_price * public.price_lbs(pr.id), 2)
            when 'sqft' then round(l.requested_price * pr.sqft_per_unit, 2)
            else round(l.requested_price, 2) end;
    n := n + 1;
    insert into public.estimate_items (estimate_id, sort, product_id, sku, name, unit, qty, unit_price, line_total, basis, per_price, price_source)
    values (e_id, n, pr.id, pr.sku, pr.name, pr.unit, 1, up, up, coalesce(l.basis, 'unit'),
            case when l.basis in ('lb', 'sqft') then l.requested_price end, 'price_request');
  end loop;
  if n = 0 then
    delete from public.estimates where id = e_id;
    return null;
  end if;
  perform public.estimate_recalc(e_id);
  return e_id;
end $fn$;
revoke all on function public.estimate_from_prf(bigint) from public, anon;
grant execute on function public.estimate_from_prf(bigint) to authenticated;

-- ================================================================ 3. sales commissions
-- Who is paid commission, and their foam rate per set (a set is 2 drums; a tote counts as 5 drums).
create table if not exists public.commission_reps (
  user_id         uuid primary key references public.profiles(id) on delete cascade,
  foam_per_set    numeric(10,2) not null default 10,
  active          boolean not null default true,
  updated_by_name text,
  updated_at      timestamptz not null default now()
);
alter table public.commission_reps enable row level security;
drop policy if exists commission_reps_read on public.commission_reps;
create policy commission_reps_read on public.commission_reps for select to authenticated using (public.is_admin() or user_id = auth.uid());

-- Admin fixes for one order: the date the customer really paid, or pay / don't pay the commission no matter what.
create table if not exists public.commission_overrides (
  order_id uuid primary key references public.orders(id) on delete cascade,
  paid_on  date,
  force    text check (force in ('earned', 'forfeited')),
  note     text,
  by_name  text,
  at       timestamptz not null default now()
);
alter table public.commission_overrides enable row level security;
drop policy if exists commission_overrides_read on public.commission_overrides;
create policy commission_overrides_read on public.commission_overrides for select to authenticated using (public.is_admin());

-- The rates (admins change them on the Commissions page).
insert into public.app_settings (key, value) values ('commission_rates', jsonb_build_object(
  'start', '2026-12-01',
  'blowin_start', '2027-01-01',
  'blowin_per_bag', 0.45,
  'other_pct', 1.5,
  'late_days', 90,
  'warn_days', 60,
  'batt_psf', jsonb_build_object('11', 0.005, '13', 0.0075, '15', 0.0075, '19', 0.01, '30', 0.015, '38', 0.02)
)) on conflict (key) do nothing;

-- Manny $20 a set; Madison and Carl $10 a set.
insert into public.commission_reps (user_id, foam_per_set, updated_by_name)
select p.id, case when p.full_name ilike 'manuel saucedo%' or p.full_name ilike 'manny %' then 20 else 10 end, 'Setup (0128)'
  from public.profiles p
 where p.role = 'employee' and p.status = 'active'
   and (p.full_name ilike 'manuel saucedo%' or p.full_name ilike 'manny %' or p.full_name ilike 'madison stewart%' or p.full_name ilike 'carl allen%')
on conflict (user_id) do nothing;

-- Every completed order since the start date, with its commission and where it stands:
--   pending   = order complete, the customer hasn't paid yet
--   earned    = the customer paid (no more than 90 days past the due date)
--   forfeited = paid more than 90 days past due, or still unpaid 90 days past due: no commission
-- (Over 60 days past due, the reports show it in red: the commission is lost at 90.)
-- Paid date: an admin's date, else prepaid / COD (paid at the order), else the QuickBooks invoice closing in an A/R
-- import, else the invoice was entered before the last A/R import but wasn't open in it (paid by then).
-- A rep gets only their own (p_rep is ignored); admins get one rep or everyone (p_rep null).
create or replace function public.commission_orders(p_rep uuid default null)
returns table (
  order_id uuid, order_no bigint, rep_id uuid, rep_name text, company_name text, completed_on date, invoice_no text,
  sales numeric, foam_sets numeric, foam_comm numeric, batt_sqft numeric, batt_comm numeric, blowin_bags numeric, blowin_comm numeric,
  other_sales numeric, other_comm numeric, commission numeric, due_on date, paid_on date, status text, reason text, month date,
  manual boolean, note text
)
language plpgsql stable security definer set search_path = public as $fn$
declare
  cfg   jsonb := coalesce((select value from public.app_settings where key = 'commission_rates'), '{}'::jsonb);
  v_all boolean := public.is_admin();
  v_rep uuid;
  v_start date;
  v_blow date;
  v_bag numeric;
  v_pct numeric;
  v_late int;
  v_ar date := (select max(as_of) from public.customer_invoices);
  v_today date := (now() at time zone 'America/Chicago')::date;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not v_all and p_rep is not null and p_rep <> auth.uid() then raise exception 'You can only see your own commissions.'; end if;
  v_rep := case when v_all then p_rep else auth.uid() end;
  v_start := coalesce(nullif(cfg->>'start', '')::date, date '2026-12-01');
  v_blow := coalesce(nullif(cfg->>'blowin_start', '')::date, date '2027-01-01');
  v_bag := coalesce((cfg->>'blowin_per_bag')::numeric, 0.45);
  v_pct := coalesce((cfg->>'other_pct')::numeric, 1.5);
  v_late := coalesce((cfg->>'late_days')::int, 90);
  return query
  with o as (
    select o.id, o.order_no, o.sales_rep_id, coalesce(pf.full_name, pf.email) as rname, o.company_name as cname,
           (o.completed_at at time zone 'America/Chicago')::date as done_on, o.invoice_no as inv_no,
           (o.invoice_update_at at time zone 'America/Chicago')::date as invoiced_on,
           coalesce(o.pay_prepaid, false) or coalesce(o.pay_cod, false) as paid_up_front, cr.foam_per_set,
           coalesce(nullif(substring(c.terms from '(\d{1,3})'), '')::int, case when c.terms ~* 'cod|prepa|cash|card|due on' then 0 else 30 end) as terms_days,
           greatest(c.ar_as_of, v_ar) as ar_on
      from public.orders o
      join public.commission_reps cr on cr.user_id = o.sales_rep_id and cr.active
      left join public.profiles pf on pf.id = o.sales_rep_id
      left join public.companies c on c.id = o.company_id
     where o.status = 'completed' and coalesce(o.kind, 'sale') = 'sale' and o.completed_at is not null
       and (o.completed_at at time zone 'America/Chicago')::date >= v_start
       and (v_rep is null or o.sales_rep_id = v_rep)
  ), cl as (
    select i.order_id as oid, i.qty, coalesce(i.line_total, round(i.qty * i.unit_price, 2), 0) as amt, p.unit as punit, p.sqft_per_unit as sq,
           (regexp_match(p.name, '^R-?\s*(\d{2})\s*[KU]', 'i'))[1] as r,
           case
             when p.category_id in ('ambit-foam', 'alpha-chemicals') and p.unit in ('drum', 'tote') then 'foam'
             when p.category_id in ('fiberglass', 'batts') and p.name ~* 'jet ?stream|climate ?pro|blow|loose ?fill|\ml77\M|propink|insul ?safe' then 'blowin'
             when p.category_id in ('fiberglass', 'batts') and p.name ~* '^R-?\s*\d{2}\s*[KU]' then 'batt'
             else 'other'
           end as k
      from public.order_items i join o on o.id = i.order_id left join public.products p on p.id = i.product_id
  ), s as (
    select cl.oid,
           sum(cl.amt) as sales,
           sum(case when cl.k = 'foam' then cl.qty * case when cl.punit = 'tote' then 5 else 1 end else 0 end) / 2.0 as sets,
           sum(case when cl.k = 'batt' then cl.qty * coalesce(cl.sq, 0) else 0 end) as sqft,
           sum(case when cl.k = 'batt' then cl.qty * coalesce(cl.sq, 0) * coalesce((cfg->'batt_psf'->>cl.r)::numeric, 0) else 0 end) as batt_c,
           sum(case when cl.k = 'blowin' then cl.qty else 0 end) as bags,
           sum(case when cl.k = 'other' then cl.amt else 0 end) as other
      from cl group by cl.oid
  ), inv as (
    select distinct on (ci.doc_no) ci.doc_no, ci.due_date, ci.status as istatus, (ci.closed_at at time zone 'America/Chicago')::date as closed_on
      from public.customer_invoices ci
     where ci.kind = 'invoice' and ci.doc_no in (select o.inv_no from o where o.inv_no is not null)
     order by ci.doc_no, ci.as_of desc nulls last, ci.id desc
  ), b as (
    select o.*, coalesce(s.sales, 0) as sales, coalesce(s.sets, 0) as sets, coalesce(s.sqft, 0) as sqft, round(coalesce(s.batt_c, 0), 2) as batt_c,
           coalesce(s.bags, 0) as bags, coalesce(s.other, 0) as other,
           round(coalesce(s.sets, 0) * o.foam_per_set, 2) as foam_c,
           round(case when o.done_on >= v_blow then coalesce(s.bags, 0) * v_bag else 0 end, 2) as blow_c,
           round(coalesce(s.other, 0) * v_pct / 100, 2) as other_c,
           coalesce(inv.due_date, o.done_on + o.terms_days) as due,
           coalesce(ov.paid_on,
                    case when o.paid_up_front then o.done_on end,
                    case when inv.istatus = 'closed' then inv.closed_on end,
                    case when inv.doc_no is null and o.inv_no is not null and o.invoiced_on is not null and o.ar_on > o.invoiced_on then o.ar_on end) as paid,
           case when ov.paid_on is not null then 'admin'
                when o.paid_up_front then 'up_front'
                when inv.istatus = 'closed' then 'qb'
                when inv.doc_no is null and o.inv_no is not null and o.invoiced_on is not null and o.ar_on > o.invoiced_on then 'qb_gone' end as paid_how,
           ov.force, (ov.order_id is not null) as manual, ov.note as onote
      from o left join s on s.oid = o.id left join inv on inv.doc_no = o.inv_no left join public.commission_overrides ov on ov.order_id = o.id
  ), f as (
    select b.*,
           case when b.force is not null then b.force
                when b.paid is not null then case when b.paid > b.due + v_late then 'forfeited' else 'earned' end
                when v_today > b.due + v_late then 'forfeited'
                else 'pending' end as st
      from b
  )
  select f.id, f.order_no, f.sales_rep_id, f.rname, f.cname, f.done_on, f.inv_no,
         round(f.sales, 2), round(f.sets, 2), f.foam_c, round(f.sqft, 0), f.batt_c, f.bags, f.blow_c, round(f.other, 2), f.other_c,
         f.foam_c + f.batt_c + f.blow_c + f.other_c,
         f.due, f.paid, f.st,
         case
           when f.force = 'earned' then 'An admin approved this commission'
           when f.force = 'forfeited' then 'An admin marked this: no commission'
           when f.st = 'earned' then case f.paid_how when 'up_front' then 'Paid up front' when 'admin' then 'Paid (date from an admin)' else 'Paid in QuickBooks' end
           when f.st = 'forfeited' and f.paid is not null then 'Paid ' || (f.paid - f.due) || ' days past due'
           when f.st = 'forfeited' then 'Not paid, more than ' || v_late || ' days past due'
           when f.inv_no is null then 'Waiting on the invoice'
           when v_today > f.due then 'Past due ' || (v_today - f.due) || ' days'
           else 'Due ' || to_char(f.due, 'Mon DD')
         end,
         case when f.st = 'earned' then date_trunc('month', coalesce(f.paid, f.done_on))::date
              when f.st = 'forfeited' then date_trunc('month', coalesce(f.paid, f.due + v_late + 1, f.done_on))::date end,
         f.manual, f.onote
    from f
   order by f.done_on desc, f.order_no desc;
end $fn$;
revoke all on function public.commission_orders(uuid) from public, anon;
grant execute on function public.commission_orders(uuid) to authenticated;

-- Admins: one order's paid date, or pay / don't pay no matter what. Both empty = back to automatic.
create or replace function public.commission_set(p_order uuid, p_paid_on date, p_force text, p_note text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Only admins change commissions.'; end if;
  if p_force is not null and p_force not in ('earned', 'forfeited') then raise exception 'Unknown choice.'; end if;
  if p_paid_on is null and p_force is null then
    delete from public.commission_overrides where order_id = p_order;
    return;
  end if;
  insert into public.commission_overrides (order_id, paid_on, force, note, by_name, at)
  values (p_order, p_paid_on, p_force, nullif(left(trim(coalesce(p_note, '')), 500), ''), coalesce(public.my_name(), 'Admin'), now())
  on conflict (order_id) do update
    set paid_on = excluded.paid_on, force = excluded.force, note = excluded.note, by_name = excluded.by_name, at = now();
end $fn$;
revoke all on function public.commission_set(uuid, date, text, text) from public, anon;
grant execute on function public.commission_set(uuid, date, text, text) to authenticated;

-- Admins: add a rep to commissions (or change their foam rate, or take them off).
create or replace function public.commission_rep_set(p_user uuid, p_foam numeric, p_active boolean) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Only admins change commissions.'; end if;
  if not exists (select 1 from public.profiles where id = p_user and role in ('employee', 'admin')) then raise exception 'Pick an AMBIT employee.'; end if;
  if coalesce(p_foam, -1) < 0 or p_foam > 1000 then raise exception 'Type the foam rate per set (like 10).'; end if;
  insert into public.commission_reps (user_id, foam_per_set, active, updated_by_name, updated_at)
  values (p_user, round(p_foam, 2), coalesce(p_active, true), coalesce(public.my_name(), 'Admin'), now())
  on conflict (user_id) do update
    set foam_per_set = excluded.foam_per_set, active = excluded.active, updated_by_name = excluded.updated_by_name, updated_at = now();
end $fn$;
revoke all on function public.commission_rep_set(uuid, numeric, boolean) from public, anon;
grant execute on function public.commission_rep_set(uuid, numeric, boolean) to authenticated;

-- Al's rule: lost at 90 days past due (red warning from 60). Fixes the setting if an earlier copy of this file said 30.
update public.app_settings set value = value || '{"late_days": 90, "warn_days": 60}'::jsonb
 where key = 'commission_rates' and coalesce((value->>'late_days')::int, 30) = 30;

notify pgrst, 'reload schema';

-- Check: reps on commissions (should list Manuel Saucedo $20, Madison Stewart $10, Carl Allen $10)
select p.full_name as "Rep", r.foam_per_set as "Foam per set", r.active as "On"
  from public.commission_reps r join public.profiles p on p.id = r.user_id order by p.full_name;
