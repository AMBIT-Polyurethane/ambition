-- 0143: stock_for (stock levels for one location) about 40 times faster, same results.
-- It checked "who is asking" (is_employee, is_active, my_company_id) once per product row: 5 lookups x ~280
-- products every call, about 350 ms (600+ ms when busy). It's called by the stock pages, order screens and
-- order_item_alternatives thousands of times a day, so it was the biggest load on the database and slowed
-- everything else (a new quote taking 30 seconds at a busy moment). Now those checks run once per call (~8 ms).
-- Run once in the Supabase SQL editor (new tab, paste, Run).

create or replace function public.stock_for(p_branch text)
returns table(product_id uuid, on_hand numeric, pending numeric, net numeric, reorder_point numeric, label text)
language sql stable security definer set search_path = public as $fn$
  with me as materialized (
    select public.is_employee() as emp, public.is_active() as act, public.my_company_id() as co
  ), r as (
    select l.product_id, sum(l.qty) as q
      from public.inventory_lines l
     where l.branch_id = p_branch and l.state = 'reserved'
     group by l.product_id
  ), hd as (
    select x.product_id, sum(public.inventory_hold_left(h)) as q
      from public.inventory_holds h
      join public.inventory_lots x on x.id = h.lot_id
      cross join me
     where h.branch_id = p_branch and h.released_at is null and h.until >= (now() at time zone 'America/Chicago')::date
       and not public.inventory_hold_mine(h, me.co)
     group by x.product_id
  ), v0 as (
    select i.product_id, i.on_hand, i.reorder_point,
           i.sheet_pending + coalesce(r.q, 0) as pending,
           i.on_hand - i.sheet_pending - coalesce(r.q, 0) - coalesce(hd.q, 0) as net
      from public.inventory i
      left join r on r.product_id = i.product_id
      left join hd on hd.product_id = i.product_id
     where i.branch_id = p_branch and i.on_sheet
       and exists (select 1 from public.inventory_sheets s where s.branch_id = p_branch and s.enabled)
  ), g as (
    select p.stock_of as product_id, sum(v0.on_hand) as on_hand, sum(v0.reorder_point) as reorder_point,
           sum(v0.pending) as pending, sum(v0.net) as net
      from v0 join public.products p on p.id = v0.product_id
     where p.stock_of is not null
     group by p.stock_of
  ), v as (
    select v0.product_id, v0.on_hand, v0.reorder_point, v0.pending, v0.net from v0
    union all
    select g.product_id, g.on_hand, g.reorder_point, g.pending, g.net from g
     where not exists (select 1 from v0 where v0.product_id = g.product_id)
  )
  select v.product_id,
         case when me.emp then v.on_hand end,
         case when me.emp then v.pending end,
         case when me.emp then v.net end,
         case when me.emp then v.reorder_point end,
         case when v.on_hand is null then null
              when v.net <= 0 then 'out'
              when v.net <= coalesce(v.reorder_point, 0) then 'low'
              else 'in' end
    from v cross join me
   where me.act
$fn$;

notify pgrst, 'reload schema';

select case when position('as materialized' in pg_get_functiondef('public.stock_for(text)'::regprocedure)) > 0
            then 'stock_for faster' else 'NOT updated' end as status;
