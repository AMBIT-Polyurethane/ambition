-- 0173: a distributor sees AMBIT's stock of the items it drop-ships (CFS: gun parts) at every AMBIT location, on
-- its own store desk, so it can keep each location stocked (Dec 21, 2026). Read only: on hand (the location's
-- count, kept by its inventory sheet) and what open orders are holding for pickup. Only that store's owner,
-- AMBIT's partner viewer, or an AMBIT admin. Never prices or costs.

create or replace function public.partner_ambit_stock(p_partner text)
returns table (branch_id text, branch text, product_id uuid, sku text, name text, unit text, on_hand numeric, reserved numeric, updated_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select i.branch_id, b.name, p.id, p.sku, p.name, p.unit,
         coalesce(i.on_hand, 0),
         coalesce((select sum(l.qty) from public.inventory_lines l
                    where l.branch_id = i.branch_id and l.product_id = i.product_id
                      and l.state = 'reserved' and not l.stock_taken), 0),
         i.updated_at
    from public.products p
    join public.inventory i on i.product_id = p.id
    join public.branches b on b.id = i.branch_id and b.active
   where p.drop_ship_partner = p_partner
     and p.active
     and (public.is_admin()
          or public.can_view_partner(p_partner)
          or exists (select 1 from public.profiles pr
                      where pr.id = auth.uid() and pr.status = 'active'
                        and pr.partner_id = p_partner and pr.partner_role = 'owner'))
$$;

revoke all on function public.partner_ambit_stock(text) from public, anon;
grant execute on function public.partner_ambit_stock(text) to authenticated;
