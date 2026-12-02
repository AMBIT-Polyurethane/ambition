-- 0129: admins can see commissions for a month before the plan started (a sample: November, to show Al a full
-- month). Reps still only ever see their own, from the real start date (Dec 1, 2026). Nothing before the start is owed.

drop function if exists public.commission_orders(uuid);

create or replace function public.commission_orders(p_rep uuid default null, p_from date default null)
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
  -- Admins can look back before the start date (a sample of what an earlier month would have paid). Reps can't.
  v_start := case when v_all and p_from is not null then p_from else coalesce(nullif(cfg->>'start', '')::date, date '2026-12-01') end;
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
revoke all on function public.commission_orders(uuid, date) from public, anon;
grant execute on function public.commission_orders(uuid, date) to authenticated;

notify pgrst, 'reload schema';

-- Check: should say 1
select count(*) as "Ready (should be 1)" from pg_proc where proname = 'commission_orders' and pronargs = 2;
