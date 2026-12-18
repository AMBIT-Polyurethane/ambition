-- 0172  A new customer's sample estimate goes out only after the price request is approved (Dec 18 2026).
--   * Before: the sample estimate (one of each item) was made and emailed to the customer the moment the rep sent the
--     price request, at the prices the rep ASKED for.
--   * Now: estimate_from_prf_approved() makes it once the request is approved (all of it, or part of it), with only
--     the approved lines, at the APPROVED prices. The app emails it to the customer right after the approval.
--   * It's in the rep's name (the estimate's owner), whoever approved it: the rep, an admin, a price approver, or the
--     app's own key (the score rule).
--   * A sample made the old way that was never emailed is cancelled and made again at the approved prices. One that
--     was already emailed is left as it is.
-- Safe to run more than once. ASCII only.

create or replace function public.estimate_from_prf_approved(p_request bigint)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r    public.price_requests;
  rep  public.profiles;
  e_id uuid;
  sent timestamptz;
  l    record;
  pid  uuid;
  pr   public.products;
  n    int := 0;
  up   numeric;
  iso  numeric := coalesce((select public.price_lbs(i.id) from public.products i where upper(i.sku) = 'ISO' and i.active limit 1), 500);
begin
  select * into r from public.price_requests where id = p_request;
  if r.id is null then raise exception 'Price request not found.'; end if;
  if coalesce(auth.role(), '') <> 'service_role'
     and r.created_by is distinct from auth.uid()
     and not public.is_admin()
     and not public.has_perm('prf_approve') then
    raise exception 'Only the rep who sent it or a price approver can do that.';
  end if;
  if r.company_id is not null then raise exception 'Sample estimates are for new customers (existing ones get a normal estimate).'; end if;
  if r.status not in ('approved', 'partly') then raise exception 'The sample estimate goes to the customer once the prices are approved.'; end if;

  select id, sent_at into e_id, sent from public.estimates where prf_id = r.id and status <> 'cancelled' order by created_at limit 1;
  if e_id is not null and sent is not null then return e_id; end if;
  if e_id is not null then
    -- Made before approval (the old way) and never emailed: start over at the approved prices.
    update public.estimates set status = 'cancelled', staff_note = coalesce(staff_note || ' ', '') || 'Replaced by the sample at the approved prices.', updated_at = now() where id = e_id;
    e_id := null;
  end if;

  select * into rep from public.profiles where id = r.created_by;
  insert into public.estimates (company_id, company_name, status, created_by, created_by_name, created_by_email, delivery_method, branch_id,
                                customer_note, staff_note, valid_until, prf_id)
  values (null, r.company_name, 'ready', r.created_by, coalesce(nullif(trim(rep.full_name), ''), rep.email, r.rep_name), rep.email, 'pickup',
          coalesce(r.branch_id, rep.branch_id),
          'Sample estimate: one of each item on your price request, at your approved prices.',
          'Made automatically from price request PR-' || (1000 + r.id) || ' once it was approved.',
          coalesce(r.valid_until, (now() at time zone 'America/Chicago')::date + 30), r.id)
  returning id into e_id;

  for l in select * from public.price_request_lines
            where request_id = r.id and status = 'approved' and coalesce(approved_price, 0) > 0
            order by id loop
    pid := l.product_id;
    if coalesce(cardinality(l.applies_to), 0) > 0 then
      select x.id into pid from public.products x
       where x.id = any(l.applies_to) and x.active
       order by case when l.basis = 'sqft' and x.sqft_per_unit is null then 1 when l.basis = 'lb' and public.price_lbs(x.id) is null then 1 else 0 end,
                x.name !~* 'knauf', x.name ~* 'winter|arctic', coalesce(x.sort, 0), x.name
       limit 1;
    end if;
    select * into pr from public.products where id = pid;
    if pr.id is null then continue; end if;
    n := n + 1;
    -- Foam: one set (the B resin drum + the A ISO drum, both at the per-lb price), named for the foam only.
    if coalesce(l.basis, 'unit') = 'lb' then
      up := round(l.approved_price * (coalesce(public.price_lbs(pr.id), 0) + iso), 2);
      insert into public.estimate_items (estimate_id, sort, product_id, sku, name, unit, qty, unit_price, line_total, basis, per_price, price_source)
      values (e_id, n, pr.id, coalesce(nullif(split_part(l.sku, ':', 2), ''), pr.sku),
              coalesce(nullif(trim(l.name), ''), trim(regexp_replace(pr.name, '\s*[(,]?\s*(summer|winter|arctic)( blend)?\)?', '', 'gi'))),
              'set', 1, up, up, 'lb', l.approved_price, 'price_request');
      continue;
    end if;
    up := case coalesce(l.basis, 'unit')
            when 'lb' then round(l.approved_price * public.price_lbs(pr.id), 2)
            when 'sqft' then round(l.approved_price * pr.sqft_per_unit, 2)
            else round(l.approved_price, 2) end;
    insert into public.estimate_items (estimate_id, sort, product_id, sku, name, unit, qty, unit_price, line_total, basis, per_price, price_source)
    values (e_id, n, pr.id, pr.sku, pr.name, pr.unit, 1, up, up, coalesce(l.basis, 'unit'),
            case when l.basis in ('lb', 'sqft') then l.approved_price end, 'price_request');
  end loop;
  if n = 0 then
    delete from public.estimates where id = e_id;
    return null;
  end if;
  perform public.estimate_recalc(e_id);
  return e_id;
end $$;

revoke all on function public.estimate_from_prf_approved(bigint) from public, anon;
grant execute on function public.estimate_from_prf_approved(bigint) to authenticated, service_role;

-- The old one made the sample before approval, at the asked-for prices. Nothing calls it now; this keeps it from
-- being used by mistake.
revoke execute on function public.estimate_from_prf(bigint) from public, anon, authenticated;
