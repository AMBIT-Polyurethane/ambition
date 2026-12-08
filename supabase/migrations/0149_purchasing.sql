-- =====================================================================
-- AMBIT Intelligence update 0149 - Purchasing: vendors, purchase orders, back orders and verify counts
-- * vendors: who AMBIT buys from, with their contact info. Started from the vendor already set on each item
--   at each location (Inventory > Stock > item settings). Renaming a vendor renames it on those items too.
-- * purchase_costs: what each vendor charges for each item (remembered from the last PO).
-- * purchase_orders / purchase_order_lines: pick the vendor, then the location; everything bought from that
--   vendor for that location is listed. Sending a PO makes the expected delivery on Receiving, so receiving
--   is already filled in when the truck shows up. The PO # is AMBIT's (QuickBooks numbers, typed or next up).
-- * inbound_deliveries.purchase_order_id: which PO a delivery (and its back order) belongs to.
-- * On back order: lines that didn't come stay open on the PO as "the rest of the order" (0065, now also
--   kept on the PO).
-- * inbound_verify: "Verify count" on a received line: that location's warehouse manager hard counts it and
--   saves what's really there; stock is corrected by the difference.
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

-- ---------- Vendors ------------------------------------------------------------------------------
create table if not exists public.vendors (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  contact_name  text,
  email         text,
  cc_emails     text,
  phone         text,
  address       text,
  terms         text,
  account_no    text,
  notes         text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by_name text
);
create unique index if not exists vendors_name_key on public.vendors (lower(trim(name)));
alter table public.vendors enable row level security;
drop policy if exists vendors_read on public.vendors;
create policy vendors_read on public.vendors for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.vendors from anon, authenticated;

-- The vendors already on items (not AMBIT's own stock).
insert into public.vendors (name)
select distinct on (lower(trim(i.vendor))) trim(i.vendor)
  from public.inventory i
 where coalesce(trim(i.vendor), '') <> '' and i.vendor !~* '^ambit'
on conflict do nothing;

-- ---------- What each vendor charges -------------------------------------------------------------
create table if not exists public.purchase_costs (
  vendor_id        uuid not null references public.vendors(id) on delete cascade,
  product_id       uuid not null references public.products(id) on delete cascade,
  cost             numeric(12,4) not null check (cost >= 0),
  updated_at       timestamptz not null default now(),
  updated_by_name  text,
  primary key (vendor_id, product_id)
);
alter table public.purchase_costs enable row level security;
drop policy if exists purchase_costs_read on public.purchase_costs;
create policy purchase_costs_read on public.purchase_costs for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.purchase_costs from anon, authenticated;

-- ---------- Purchase orders ----------------------------------------------------------------------
create table if not exists public.purchase_orders (
  id               bigint generated always as identity primary key,
  po_no            text,
  vendor_id        uuid references public.vendors(id) on delete set null,
  vendor_name      text not null,
  branch_id        text not null references public.branches(id) on update cascade,
  status           text not null default 'draft' check (status in ('draft', 'sent', 'cancelled')),
  expected_on      date,
  note             text,
  internal_note    text,
  created_by       uuid,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  sent_at          timestamptz,
  sent_by_name     text,
  sent_via         text check (sent_via is null or sent_via in ('email', 'manual')),
  email_to         text,
  email_status     text,
  email_error      text,
  delivery_id      bigint,
  reorder_request_id bigint,
  cancelled_at     timestamptz,
  cancelled_by_name text,
  qbo_id           text
);
create unique index if not exists purchase_orders_po_no_key on public.purchase_orders (lower(po_no)) where po_no is not null and status <> 'cancelled';
create index if not exists purchase_orders_branch_idx on public.purchase_orders (branch_id, created_at desc);
alter table public.purchase_orders enable row level security;
drop policy if exists purchase_orders_read on public.purchase_orders;
create policy purchase_orders_read on public.purchase_orders for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.purchase_orders from anon, authenticated;

create table if not exists public.purchase_order_lines (
  id          bigint generated always as identity primary key,
  po_id       bigint not null references public.purchase_orders(id) on delete cascade,
  product_id  uuid not null references public.products(id),
  sku         text not null,
  name        text,
  unit        text,
  qty         numeric(12,2) not null check (qty > 0),
  cost        numeric(12,4),
  sort        int not null default 0
);
create index if not exists purchase_order_lines_po_idx on public.purchase_order_lines (po_id);
alter table public.purchase_order_lines enable row level security;
drop policy if exists purchase_order_lines_read on public.purchase_order_lines;
create policy purchase_order_lines_read on public.purchase_order_lines for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.purchase_order_lines from anon, authenticated;

alter table public.inbound_deliveries add column if not exists purchase_order_id bigint references public.purchase_orders(id) on delete set null;
create index if not exists inbound_deliveries_po_idx on public.inbound_deliveries (purchase_order_id) where purchase_order_id is not null;

-- ---------- Who buys: admins ---------------------------------------------------------------------
create or replace function public.can_purchase() returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin()
$fn$;

-- ---------- Vendors: add / change (a rename follows onto the items) ------------------------------
create or replace function public.vendor_save(p_id uuid, p_v jsonb) returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  v_old   public.vendors;
  v_id    uuid := p_id;
  v_name  text := left(trim(coalesce(p_v ->> 'name', '')), 120);
begin
  if not public.can_purchase() then raise exception 'Only admins can change vendors.'; end if;
  if v_name = '' then raise exception 'Type the vendor''s name.'; end if;
  if exists (select 1 from public.vendors x where lower(trim(x.name)) = lower(v_name) and (v_id is null or x.id <> v_id)) then
    raise exception 'There''s already a vendor called %.', v_name;
  end if;
  if v_id is null then
    insert into public.vendors (name) values (v_name) returning id into v_id;
  else
    select * into v_old from public.vendors where id = v_id for update;
    if v_old.id is null then raise exception 'Vendor not found.'; end if;
  end if;
  update public.vendors
     set name = v_name,
         contact_name = nullif(left(trim(coalesce(p_v ->> 'contact_name', '')), 120), ''),
         email = nullif(lower(left(trim(coalesce(p_v ->> 'email', '')), 160)), ''),
         cc_emails = nullif(lower(left(trim(coalesce(p_v ->> 'cc_emails', '')), 400)), ''),
         phone = nullif(left(trim(coalesce(p_v ->> 'phone', '')), 40), ''),
         address = nullif(left(trim(coalesce(p_v ->> 'address', '')), 400), ''),
         terms = nullif(left(trim(coalesce(p_v ->> 'terms', '')), 80), ''),
         account_no = nullif(left(trim(coalesce(p_v ->> 'account_no', '')), 60), ''),
         notes = nullif(left(trim(coalesce(p_v ->> 'notes', '')), 1000), ''),
         active = coalesce((p_v ->> 'active')::boolean, true),
         updated_at = now(), updated_by_name = public.my_name()
   where id = v_id;
  if v_old.id is not null and v_old.name <> v_name then
    update public.inventory set vendor = v_name where lower(trim(vendor)) = lower(trim(v_old.name));
  end if;
  return v_id;
end $fn$;

-- ---------- Purchase orders: save a draft --------------------------------------------------------
-- p_head: { vendor_id, branch_id, po_no, expected_on, note, internal_note, reorder_request_id }
-- p_lines: [{ product_id, qty, cost }]
create or replace function public.po_save(p_id bigint, p_head jsonb, p_lines jsonb) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare
  v_po    public.purchase_orders;
  v_id    bigint := p_id;
  v_vend  public.vendors;
  v_br    text := trim(coalesce(p_head ->> 'branch_id', ''));
  v_no    text := nullif(left(trim(coalesce(p_head ->> 'po_no', '')), 40), '');
  v_ln    jsonb;
  v_p     public.products;
  v_q     numeric;
  v_c     numeric;
  v_n     int := 0;
begin
  if not public.can_purchase() then raise exception 'Only admins can make purchase orders.'; end if;
  select * into v_vend from public.vendors where id = nullif(p_head ->> 'vendor_id', '')::uuid;
  if v_vend.id is null then raise exception 'Pick the vendor.'; end if;
  if not exists (select 1 from public.branches b where b.id = v_br) then raise exception 'Pick the location it''s going to.'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one item.'; end if;
  if v_no is not null and exists (select 1 from public.purchase_orders x where lower(x.po_no) = lower(v_no) and x.status <> 'cancelled' and (v_id is null or x.id <> v_id)) then
    raise exception 'PO % is already used. Use the next number.', v_no;
  end if;
  if v_id is null then
    insert into public.purchase_orders (vendor_id, vendor_name, branch_id, created_by, created_by_name)
    values (v_vend.id, v_vend.name, v_br, auth.uid(), public.my_name())
    returning id into v_id;
  else
    select * into v_po from public.purchase_orders where id = v_id for update;
    if v_po.id is null then raise exception 'Purchase order not found.'; end if;
    if v_po.status <> 'draft' then raise exception 'This PO was already %. Make a new one for anything else.', v_po.status; end if;
  end if;
  update public.purchase_orders
     set vendor_id = v_vend.id, vendor_name = v_vend.name, branch_id = v_br, po_no = v_no,
         expected_on = nullif(p_head ->> 'expected_on', '')::date,
         note = nullif(left(trim(coalesce(p_head ->> 'note', '')), 1000), ''),
         internal_note = nullif(left(trim(coalesce(p_head ->> 'internal_note', '')), 1000), ''),
         reorder_request_id = coalesce(nullif(p_head ->> 'reorder_request_id', '')::bigint, reorder_request_id),
         updated_at = now()
   where id = v_id;
  delete from public.purchase_order_lines where po_id = v_id;
  for v_ln in select * from jsonb_array_elements(p_lines) loop
    v_q := round(coalesce(nullif(v_ln ->> 'qty', '')::numeric, 0), 2);
    if v_q <= 0 then continue; end if;
    select * into v_p from public.products where id = nullif(v_ln ->> 'product_id', '')::uuid;
    if v_p.id is null then raise exception 'One of the items isn''t a product any more.'; end if;
    v_c := nullif(v_ln ->> 'cost', '')::numeric;
    if v_c is not null and v_c < 0 then raise exception 'Cost for % can''t be below zero.', v_p.sku; end if;
    insert into public.purchase_order_lines (po_id, product_id, sku, name, unit, qty, cost, sort)
    values (v_id, v_p.id, v_p.sku, v_p.name, v_p.unit, v_q, round(v_c, 4), v_n);
    if v_c is not null then
      insert into public.purchase_costs (vendor_id, product_id, cost, updated_at, updated_by_name)
      values (v_vend.id, v_p.id, round(v_c, 4), now(), public.my_name())
      on conflict (vendor_id, product_id) do update set cost = excluded.cost, updated_at = now(), updated_by_name = excluded.updated_by_name;
    end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Enter how many of at least one item.'; end if;
  return v_id;
end $fn$;

-- ---------- Send: the PO is final, and it's expected on Receiving --------------------------------
create or replace function public.po_send(p_id bigint, p_via text, p_email text) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare
  v_po   public.purchase_orders;
  v_del  bigint;
begin
  if not public.can_purchase() then raise exception 'Only admins can send purchase orders.'; end if;
  select * into v_po from public.purchase_orders where id = p_id for update;
  if v_po.id is null then raise exception 'Purchase order not found.'; end if;
  if v_po.status <> 'draft' then raise exception 'This PO was already %.', v_po.status; end if;
  if v_po.po_no is null then raise exception 'Give it a PO number first.'; end if;
  if not exists (select 1 from public.purchase_order_lines where po_id = p_id) then raise exception 'Add at least one item.'; end if;
  insert into public.inbound_deliveries (branch_id, vendor, expected_on, ref, po_no, note, created_by_name, purchase_order_id)
  values (v_po.branch_id, v_po.vendor_name,
          coalesce(v_po.expected_on, (now() at time zone 'America/Chicago')::date + 7),
          'PO ' || v_po.po_no, v_po.po_no, v_po.note, public.my_name(), v_po.id)
  returning id into v_del;
  insert into public.inbound_lines (delivery_id, product_id, sku, name, unit, qty)
  select v_del, l.product_id, l.sku, l.name, l.unit, l.qty from public.purchase_order_lines l where l.po_id = p_id order by l.sort, l.id;
  update public.purchase_orders
     set status = 'sent', sent_at = now(), sent_by_name = public.my_name(),
         sent_via = case when p_via = 'email' then 'email' else 'manual' end,
         email_to = nullif(left(trim(coalesce(p_email, '')), 400), ''),
         delivery_id = v_del, updated_at = now()
   where id = p_id;
  if v_po.reorder_request_id is not null then
    update public.reorder_requests
       set status = 'ordered', handled_by_name = public.my_name(), handled_at = now(),
           handled_note = coalesce(handled_note, 'PO ' || v_po.po_no)
     where id = v_po.reorder_request_id and status = 'open';
  end if;
  return v_del;
end $fn$;

create or replace function public.po_email_result(p_id bigint, p_status text, p_error text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.can_purchase() then raise exception 'Only admins can send purchase orders.'; end if;
  update public.purchase_orders set email_status = left(p_status, 40), email_error = left(p_error, 500) where id = p_id;
end $fn$;

-- ---------- Cancel: a draft, or a sent PO nothing has come in on yet ---------------------------------
create or replace function public.po_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_po public.purchase_orders;
begin
  if not public.can_purchase() then raise exception 'Only admins can cancel purchase orders.'; end if;
  select * into v_po from public.purchase_orders where id = p_id for update;
  if v_po.id is null then raise exception 'Purchase order not found.'; end if;
  if v_po.status = 'cancelled' then return; end if;
  if exists (select 1 from public.inbound_deliveries d where d.purchase_order_id = p_id and d.status in ('submitted', 'received')) then
    raise exception 'Part of this PO was already received. Cancel what''s still coming on Receiving instead.';
  end if;
  update public.inbound_deliveries set status = 'cancelled', cancelled_at = now(), cancelled_by_name = public.my_name()
   where purchase_order_id = p_id and status = 'expected';
  update public.purchase_orders set status = 'cancelled', cancelled_at = now(), cancelled_by_name = public.my_name(), updated_at = now() where id = p_id;
end $fn$;

-- ---------- On back order: the rest of the order stays on the PO (0065 + the PO link) --------------
create or replace function public.inbound_mark_partial(p_id bigint, p_expected date, p_note text, p_lines jsonb) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare d public.inbound_deliveries; r public.inbound_deliveries; v_rest bigint; ln jsonb; p public.products; q numeric; n int := 0;
begin
  if not public.can_receive() then raise exception 'You don''t have access to receiving.'; end if;
  select * into d from public.inbound_deliveries where id = p_id for update;
  if d.id is null then raise exception 'Receiving Report not found.'; end if;
  if d.transfer_id is not null then raise exception 'Transfers can''t be marked partial. Anything missing stays on the transfer.'; end if;
  if d.status not in ('submitted', 'received') then raise exception 'Send the Receiving Report first, then mark it partial.'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add what''s still coming.'; end if;
  if d.rest_id is not null then
    select * into r from public.inbound_deliveries where id = d.rest_id;
    if r.id is not null and r.status <> 'expected' then raise exception 'The rest of this PO was already %.', r.status; end if;
  end if;
  if r.id is not null then
    v_rest := r.id;
    update public.inbound_deliveries
       set expected_on = coalesce(p_expected, r.expected_on), note = coalesce(nullif(left(trim(coalesce(p_note, '')), 500), ''), r.note),
           purchase_order_id = coalesce(r.purchase_order_id, d.purchase_order_id)
     where id = v_rest;
    delete from public.inbound_lines where delivery_id = v_rest;
  else
    insert into public.inbound_deliveries (branch_id, vendor, expected_on, ref, po_no, note, created_by_name, rest_of, purchase_order_id)
    values (d.branch_id, d.vendor, coalesce(p_expected, (now() at time zone 'America/Chicago')::date + 7),
            coalesce(d.po_no, d.ref), d.po_no,
            coalesce(nullif(left(trim(coalesce(p_note, '')), 500), ''), 'Rest of ' || coalesce('PO ' || d.po_no, 'Receiving Report #' || d.id)),
            public.my_name(), d.id, d.purchase_order_id)
    returning id into v_rest;
  end if;
  for ln in select * from jsonb_array_elements(p_lines) loop
    q := round(coalesce(nullif(ln ->> 'qty', '')::numeric, 0), 2);
    if q <= 0 then continue; end if;
    select * into p from public.products where id = nullif(ln ->> 'product_id', '')::uuid;
    if p.id is null then continue; end if;
    insert into public.inbound_lines (delivery_id, product_id, sku, name, unit, qty) values (v_rest, p.id, p.sku, p.name, p.unit, q);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Add what''s still coming (and how many).'; end if;
  update public.inbound_deliveries
     set partial = true, partial_note = nullif(left(trim(coalesce(p_note, '')), 500), ''), partial_by_name = public.my_name(), partial_at = now(), rest_id = v_rest
   where id = d.id;
  return v_rest;
end $fn$;

-- A Receiving Report started by hand with a PO # that A.I. sent: it belongs to that PO.
create or replace function public.inbound_link_po(p_id bigint) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare d public.inbound_deliveries; v_po bigint;
begin
  if not public.can_receive() then raise exception 'You don''t have access to receiving.'; end if;
  select * into d from public.inbound_deliveries where id = p_id;
  if d.id is null or d.purchase_order_id is not null or coalesce(trim(d.po_no), '') = '' then return d.purchase_order_id; end if;
  select id into v_po from public.purchase_orders
   where lower(po_no) = lower(trim(d.po_no)) and status = 'sent' and branch_id = d.branch_id
   order by id desc limit 1;
  if v_po is not null then update public.inbound_deliveries set purchase_order_id = v_po where id = p_id; end if;
  return v_po;
end $fn$;

-- ---------- Verify count -------------------------------------------------------------------------
create table if not exists public.inbound_verify (
  id                bigint generated always as identity primary key,
  delivery_id       bigint not null references public.inbound_deliveries(id) on delete cascade,
  line_id           bigint references public.inbound_lines(id) on delete set null,
  branch_id         text not null,
  product_id        uuid not null,
  sku               text not null,
  name              text,
  unit              text,
  lot_no            text,
  reported_qty      numeric(12,2) not null default 0,
  status            text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  requested_by_name text,
  requested_at      timestamptz not null default now(),
  counted_qty       numeric(12,2),
  counted_by_name   text,
  counted_at        timestamptz,
  adjusted          numeric(12,2),
  note              text
);
create index if not exists inbound_verify_open_idx on public.inbound_verify (branch_id) where status = 'open';
create index if not exists inbound_verify_delivery_idx on public.inbound_verify (delivery_id);
alter table public.inbound_verify enable row level security;
drop policy if exists inbound_verify_read on public.inbound_verify;
create policy inbound_verify_read on public.inbound_verify for select to authenticated using (public.is_employee());
revoke insert, update, delete on public.inbound_verify from anon, authenticated;

-- Can this person hard count at this location? Admins, that location's warehouse manager, and anyone with
-- inventory access who isn't tied to one location.
create or replace function public.can_verify(p_branch text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin() or exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.status = 'active'
       and ((p.job_role = 'warehouse' and p.branch_id = p_branch) or (p.job_role is distinct from 'warehouse' and public.has_perm('inventory')))
  )
$fn$;

-- Ask for a hard count of these items on a Receiving Report (one per line of each item).
create or replace function public.inbound_verify_request(p_delivery bigint, p_products uuid[]) returns int
language plpgsql security definer set search_path = public as $fn$
declare d public.inbound_deliveries; l public.inbound_lines; n int := 0;
begin
  if not public.can_receive() then raise exception 'You don''t have access to receiving.'; end if;
  select * into d from public.inbound_deliveries where id = p_delivery;
  if d.id is null then raise exception 'Receiving Report not found.'; end if;
  for l in select * from public.inbound_lines where delivery_id = p_delivery and product_id = any(coalesce(p_products, '{}')) order by id loop
    if exists (select 1 from public.inbound_verify v where v.line_id = l.id and v.status = 'open') then continue; end if;
    insert into public.inbound_verify (delivery_id, line_id, branch_id, product_id, sku, name, unit, lot_no, reported_qty, requested_by_name)
    values (d.id, l.id, d.branch_id, l.product_id, l.sku, l.name, l.unit, l.lot_no,
            greatest(coalesce(l.received_qty, l.qty, 0) - coalesce(l.damaged_qty, 0), 0), public.my_name());
    n := n + 1;
  end loop;
  return n;
end $fn$;

-- Save the hard count. Report still waiting for approval: the line is corrected (stock goes in right when it's
-- approved). Already in stock: stock is corrected by the difference, and the line shows what was counted.
create or replace function public.inbound_verify_save(p_id bigint, p_counted numeric, p_note text) returns numeric
language plpgsql security definer set search_path = public as $fn$
declare
  v_v    public.inbound_verify;
  d      public.inbound_deliveries;
  l      public.inbound_lines;
  v_good numeric;
  v_diff numeric;
  v_b    numeric;
  v_lot  public.inventory_lots;
  v_who  text := coalesce(public.my_name(), 'AMBITION');
begin
  select * into v_v from public.inbound_verify where id = p_id for update;
  if v_v.id is null then raise exception 'Count not found.'; end if;
  if not public.can_verify(v_v.branch_id) then raise exception 'Only this location''s warehouse manager or an admin can save this count.'; end if;
  if v_v.status <> 'open' then raise exception 'This count was already saved.'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Type how many are really there (0 or more).'; end if;
  select * into d from public.inbound_deliveries where id = v_v.delivery_id;
  select * into l from public.inbound_lines where id = v_v.line_id;
  v_good := case when l.id is null then v_v.reported_qty else greatest(coalesce(l.received_qty, l.qty, 0) - coalesce(l.damaged_qty, 0), 0) end;
  v_diff := round(p_counted - v_good, 2);
  if v_diff <> 0 and l.id is not null then
    if d.status = 'received' then
      if exists (select 1 from public.inventory_lots x where x.branch_id = d.branch_id and x.product_id = l.product_id) then
        select * into v_lot from public.inventory_lots where branch_id = d.branch_id and product_id = l.product_id and upper(lot_no) = upper(coalesce(l.lot_no, '')) limit 1;
        if v_lot.id is null then raise exception 'Lot % of % isn''t on FOAM LOTS. Fix it there.', coalesce(l.lot_no, '(none)'), l.sku; end if;
        update public.inventory_lots set in_unsynced = in_unsynced + v_diff, updated_at = now() where id = v_lot.id;
      else
        update public.inventory set on_hand = coalesce(on_hand, 0) + v_diff, updated_at = now(), updated_by_name = v_who
         where branch_id = d.branch_id and product_id = l.product_id
        returning on_hand - v_diff into v_b;
        if not found then raise exception '% isn''t on this location''s inventory sheet.', l.sku; end if;
      end if;
      update public.inventory_sheets set sync_wanted_at = now() where branch_id = d.branch_id;
    end if;
    update public.inbound_lines set received_qty = coalesce(received_qty, qty, 0) + v_diff,
           note = left(coalesce(note || ' - ', '') || 'Hard count ' || trim_scale(p_counted) || ' (was ' || trim_scale(v_good) || ') by ' || v_who, 300)
     where id = l.id;
  end if;
  insert into public.inventory_log (branch_id, kind, sku, message, qty_before, qty_after, by_name)
  values (v_v.branch_id, 'count', v_v.sku,
          'Hard count after receiving (Receiving Report #' || v_v.delivery_id || '): ' || trim_scale(p_counted) || ', report said ' || trim_scale(v_good)
            || case when v_diff = 0 then '. Matches.' when d.status = 'received' then '. Stock corrected by ' || trim_scale(v_diff) || '.' else '. Report corrected before approval.' end,
          v_b, case when v_b is null then null else v_b + v_diff end, v_who);
  update public.inbound_verify
     set status = 'done', counted_qty = round(p_counted, 2), counted_by_name = v_who, counted_at = now(), adjusted = v_diff,
         note = nullif(left(trim(coalesce(p_note, '')), 300), '')
   where id = p_id;
  return v_diff;
end $fn$;

-- ---------- Who can run these ---------------------------------------------------------------------
do $fn$
declare f text;
begin
  foreach f in array array['can_purchase()', 'vendor_save(uuid, jsonb)', 'po_save(bigint, jsonb, jsonb)', 'po_send(bigint, text, text)',
                           'po_email_result(bigint, text, text)', 'po_cancel(bigint)', 'inbound_mark_partial(bigint, date, text, jsonb)',
                           'inbound_link_po(bigint)', 'can_verify(text)', 'inbound_verify_request(bigint, uuid[])', 'inbound_verify_save(bigint, numeric, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $fn$;

-- Check: should say 6 (vendors, costs, POs, PO lines, hard counts, and the PO link on deliveries).
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('vendors', 'purchase_costs', 'purchase_orders', 'purchase_order_lines', 'inbound_verify'))
     + (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'inbound_deliveries' and column_name = 'purchase_order_id')
       as purchasing_ready,
       (select count(*) from public.vendors) as vendors;
