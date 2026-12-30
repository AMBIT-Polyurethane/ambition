-- 0176: every drop-ship order is emailed to payables, and Al has a Drop ships dashboard (Dec 30, 2026).
--
-- Al Rearick (CFO), Dec 30: "whenever a drop-ship order is placed thru the A.I. app, notify me immediately ... by
-- sending an email to payables@ambitpu.com", so he can set up a PO in NetSuite. He'd like that NetSuite PO # used
-- when the order is placed with the supplier; until then, our ORD number has to be on the supplier's invoice.
--
-- A drop ship is any order that ships straight from a supplier to the customer:
--   * delivery "Drop ship" on a regular order (the supplier is typed on the order screen: drop_ship_vendor),
--   * Submit Drop Ship Order (drop_ship_order, 0156: every line goes to CFS),
--   * gun parts that go to Contractors Foam Supply because the location doesn't have them on the shelf (0104).
--
-- New on orders (staff read them; only the server and the function below write them):
--   drop_ship_vendor        who ships it, typed by staff for a regular drop ship ("AFCAT")
--   netsuite_po (+ by/at)   the PO # Al sets up in NetSuite, saved on the Drop ships dashboard
--   payables_notified_at    when payables@ was emailed about it (once per order; the dashboard can resend)
--   payables_email_status   how that email went (sent / failed / not_configured)

alter table public.orders add column if not exists drop_ship_vendor text;
alter table public.orders add column if not exists netsuite_po text;
alter table public.orders add column if not exists netsuite_po_by_name text;
alter table public.orders add column if not exists netsuite_po_at timestamptz;
alter table public.orders add column if not exists payables_notified_at timestamptz;
alter table public.orders add column if not exists payables_email_status text;

comment on column public.orders.drop_ship_vendor is 'Drop ship (0176): the supplier that ships it straight to the customer, as typed on the order screen.';
comment on column public.orders.netsuite_po is 'Drop ship (0176): the NetSuite PO # accounting set up for the supplier''s bill.';
comment on column public.orders.payables_notified_at is 'Drop ship (0176): when payables@ambitpu.com was emailed about this order.';
comment on column public.orders.payables_email_status is 'Drop ship (0176): how the payables email went (sent, failed, not_configured).';

-- Accounting (credit check) or an admin saves the NetSuite PO # for a drop-ship order. Empty clears it.
create or replace function public.order_set_netsuite_po(p_order uuid, p_po text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v text := nullif(left(trim(coalesce(p_po, '')), 40), '');
begin
  if not (public.is_admin() or public.has_perm('credit_check')) then
    raise exception 'Only accounting or an admin can save the NetSuite PO #.';
  end if;
  update public.orders
     set netsuite_po = v,
         netsuite_po_by_name = case when v is null then null else public.my_name() end,
         netsuite_po_at = case when v is null then null else now() end
   where id = p_order;
  if not found then raise exception 'Order not found.'; end if;
end $function$;

revoke all on function public.order_set_netsuite_po(uuid, text) from public, anon;
grant execute on function public.order_set_netsuite_po(uuid, text) to authenticated;
