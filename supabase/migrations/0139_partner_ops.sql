-- 0139  Distributors and AMBIT-OPS, plus Outlaw Polymer Supply's store.
--   * Outlaw Polymer Supply (Lowell, MI) gets its own store, like Contractors Foam Supply: AMBIT spray foam, priced
--     per customer per lb. Its purchase prices fill from what AMBIT charges Outlaw Polymers Inc.
--   * A distributor's desk gets an AMBIT-OPS tab: they enter a contractor and the prices THEY charge that contractor,
--     and ask AMBIT to turn AMBIT-OPS on for them. Only AMBIT's partner viewer (Jeremiah) sees the request and
--     approves or declines it.
--   * Approving makes an AMBIT-OPS workspace for the contractor (companies.partner_id = the distributor). It stays
--     out of AMBIT's own customer lists (active = false). Their Cost HUB fills material costs from the
--     distributor's prices, and the same login can order from the distributor's store.
-- Run in Supabase > SQL Editor. Safe to run more than once. ASCII only.

-- ---------------------------------------------------------------- a contractor who buys through a distributor
alter table public.companies add column if not exists partner_id text references public.partners(id) on delete set null;
create index if not exists companies_partner_idx on public.companies(partner_id) where partner_id is not null;
-- 'partner': a workspace AMBIT made for a distributor's contractor (not an AMBIT customer account).
alter table public.companies drop constraint if exists companies_source_check;
alter table public.companies add constraint companies_source_check check (source = any (array['admin', 'quickbooks', 'app', 'adc', 'partner']));

-- ---------------------------------------------------------------- the request on the distributor's customer
alter table public.partner_customers add column if not exists ops_status text;
alter table public.partner_customers add column if not exists ops_requested_at timestamptz;
alter table public.partner_customers add column if not exists ops_note text;
alter table public.partner_customers add column if not exists ops_decided_at timestamptz;
alter table public.partner_customers add column if not exists ops_reason text;
alter table public.partner_customers add column if not exists ops_company_id uuid references public.companies(id) on delete set null;
do $fn$ begin
  alter table public.partner_customers add constraint partner_customers_ops_status_check check (ops_status is null or ops_status in ('requested', 'approved', 'declined'));
exception when duplicate_object then null; end $fn$;
create index if not exists partner_customers_ops_idx on public.partner_customers(ops_company_id) where ops_company_id is not null;

-- The store owner can ask, but only AMBIT decides (and links the workspace).
create or replace function public.partner_customers_ops_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if current_setting('ambit.ops_decide', true) = 'on' then return new; end if;
  if new.ops_company_id is distinct from old.ops_company_id
     or new.ops_decided_at is distinct from old.ops_decided_at
     or new.ops_reason is distinct from old.ops_reason
     or (new.ops_status is distinct from old.ops_status and new.ops_status in ('approved', 'declined')) then
    raise exception 'Only AMBIT can approve AMBIT-OPS.';
  end if;
  return new;
end $fn$;
drop trigger if exists partner_customers_ops_guard on public.partner_customers;
create trigger partner_customers_ops_guard before update on public.partner_customers
  for each row execute function public.partner_customers_ops_guard();

-- A contractor on AMBIT-OPS through a distributor is that distributor's store customer too (same login).
create or replace function public.my_partner_customer() returns uuid
language sql stable security definer set search_path = public as $fn$
  select coalesce(
    (select partner_customer_id from public.profiles where id = auth.uid() and partner_role = 'customer' and status = 'active'),
    (select pc.id
       from public.profiles p
       join public.companies c on c.id = p.company_id and c.partner_id is not null
       join public.partner_customers pc on pc.ops_company_id = c.id and pc.partner_id = c.partner_id and pc.active
      where p.id = auth.uid() and p.status = 'active' and p.role = 'customer' and p.partner_id is null
      limit 1))
$fn$;
revoke all on function public.my_partner_customer() from public;
grant execute on function public.my_partner_customer() to anon, authenticated;

-- Store owner: ask AMBIT to turn AMBIT-OPS on for one customer (or take the request back).
create or replace function public.partner_ops_request(p_customer uuid, p_contact text, p_email text, p_phone text, p_note text, p_cancel boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare c public.partner_customers; em text := lower(trim(coalesce(p_email, ''))); viewers jsonb; pname text;
begin
  select * into c from public.partner_customers where id = p_customer;
  if c.id is null or public.my_partner() is distinct from c.partner_id then raise exception 'Only the store owner can ask for AMBIT-OPS.'; end if;
  if c.ops_status = 'approved' then raise exception 'They already have AMBIT-OPS.'; end if;
  if coalesce(p_cancel, false) then
    if c.ops_status = 'requested' then
      update public.partner_customers set ops_status = null, ops_requested_at = null, updated_at = now() where id = c.id;
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Type the email their AMBIT-OPS login goes to.'; end if;
  update public.partner_customers
     set contact = coalesce(nullif(left(trim(coalesce(p_contact, '')), 120), ''), contact),
         email = em,
         phone = coalesce(nullif(left(trim(coalesce(p_phone, '')), 40), ''), phone),
         ops_note = nullif(left(trim(coalesce(p_note, '')), 1000), ''),
         ops_status = 'requested', ops_requested_at = now(), updated_at = now()
   where id = c.id;
  select name into pname from public.partners where id = c.partner_id;
  select coalesce(jsonb_agg(v.email), '[]'::jsonb) into viewers from public.partner_viewers v where v.partner_id = c.partner_id;
  return jsonb_build_object('ok', true, 'partner', pname, 'company', c.company, 'viewers', viewers);
end $fn$;
revoke all on function public.partner_ops_request(uuid, text, text, text, text, boolean) from public, anon;
grant execute on function public.partner_ops_request(uuid, text, text, text, text, boolean) to authenticated;

-- AMBIT (the partner viewer): every request, with the distributor's prices to that contractor.
create or replace function public.partner_ops_queue() returns jsonb
language sql stable security definer set search_path = public as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'partner_id', c.partner_id, 'partner', p.name, 'partner_logo', p.logo_url, 'partner_color', p.color,
           'company', c.company, 'contact', c.contact, 'email', c.email, 'phone', c.phone, 'city', c.city, 'state', c.state,
           'note', c.ops_note, 'status', c.ops_status, 'requested_at', c.ops_requested_at, 'decided_at', c.ops_decided_at,
           'reason', c.ops_reason, 'company_id', c.ops_company_id,
           'prices', coalesce((select jsonb_agg(jsonb_build_object('sku', i.sku, 'name', i.name, 'basis', i.basis,
                                                                   'price', coalesce(cp.price, round(i.price * (1 - c.off_pct / 100), 4)),
                                                                   'special', cp.price is not null) order by i.sort, i.name)
                                 from public.partner_items i
                                 left join public.partner_customer_prices cp on cp.customer_id = c.id and cp.item_id = i.id
                                where i.partner_id = c.partner_id and i.active and i.per_customer
                                  and coalesce(cp.price, i.price) is not null), '[]'::jsonb))
         order by (c.ops_status = 'requested') desc, coalesce(c.ops_decided_at, c.ops_requested_at) desc), '[]'::jsonb)
    from public.partner_customers c
    join public.partners p on p.id = c.partner_id
   where c.ops_status is not null and public.is_admin() and public.can_view_partner(c.partner_id)
$fn$;
revoke all on function public.partner_ops_queue() from public, anon;
grant execute on function public.partner_ops_queue() to authenticated;

-- AMBIT approves: a workspace company for the contractor (kept out of AMBIT's customer lists), linked to the
-- distributor. The app then turns AMBIT-OPS on and sends the beta invite. Declining just records why.
create or replace function public.partner_ops_decide(p_customer uuid, p_approve boolean, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare c public.partner_customers; co uuid; me uuid := auth.uid(); store_login uuid;
begin
  select * into c from public.partner_customers where id = p_customer for update;
  if c.id is null then raise exception 'That request is gone.'; end if;
  if not (public.is_admin() and public.can_view_partner(c.partner_id)) then raise exception 'Only AMBIT can approve AMBIT-OPS.'; end if;
  perform set_config('ambit.ops_decide', 'on', true);
  if not coalesce(p_approve, false) then
    update public.partner_customers set ops_status = 'declined', ops_decided_at = now(), ops_reason = nullif(left(trim(coalesce(p_reason, '')), 500), ''), updated_at = now() where id = c.id;
    return null;
  end if;
  if coalesce(trim(c.email), '') = '' then raise exception 'They need an email for their login.'; end if;
  co := c.ops_company_id;
  if co is null then
    insert into public.companies (name, email, phone, city, state, source, active, partner_id, needs_qb_setup, created_by, notes)
    values (c.company, lower(c.email), c.phone, c.city, c.state, 'partner', false, c.partner_id, false, me,
            'AMBIT-OPS through ' || coalesce((select name from public.partners where id = c.partner_id), c.partner_id) || '. Not an AMBIT customer account.')
    returning id into co;
  end if;
  update public.partner_customers set ops_status = 'approved', ops_decided_at = now(), ops_reason = null, ops_company_id = co, updated_at = now() where id = c.id;
  -- If they already made a store login with this email, it becomes their AMBIT-OPS login too (still this store's customer).
  select id into store_login from public.profiles where lower(email) = lower(c.email) and partner_id = c.partner_id and partner_role = 'customer';
  if store_login is not null then
    update public.profiles set partner_id = null, partner_customer_id = c.id where id = store_login;
  end if;
  return co;
end $fn$;
revoke all on function public.partner_ops_decide(uuid, boolean, text) from public, anon;
grant execute on function public.partner_ops_decide(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------- Cost HUB prices for a distributor's contractor
-- AMBIT's own customers: their AMBIT price list (as in 0137). A distributor's contractor: the price the distributor
-- set for them (their special price, else the store price less their % off).
create or replace function public.ops_ambit_prices(p_products uuid[]) returns table (product_id uuid, price numeric, basis text, source text)
language plpgsql stable security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); pt text;
begin
  if co is null or not public.ops_is('owner', 'office', 'accounting') then return; end if;
  select c.partner_id into pt from public.companies c where c.id = co;
  if pt is null then
    return query
      select x.pid, pf.price, pf.basis, pf.source
        from unnest(coalesce(p_products, '{}'::uuid[])) as x(pid)
        cross join lateral public.price_for(co, x.pid) pf;
  else
    return query
      select i.product_id, coalesce(cp.price, round(i.price * (1 - pc.off_pct / 100), 4)), i.basis, 'distributor'::text
        from public.partner_items i
        join public.partner_customers pc on pc.partner_id = pt and pc.ops_company_id = co
        left join public.partner_customer_prices cp on cp.customer_id = pc.id and cp.item_id = i.id
       where i.partner_id = pt and i.active and i.product_id = any(coalesce(p_products, '{}'::uuid[]))
         and coalesce(cp.price, i.price) is not null;
  end if;
end $fn$;
revoke all on function public.ops_ambit_prices(uuid[]) from public, anon;
grant execute on function public.ops_ambit_prices(uuid[]) to authenticated;

-- ---------------------------------------------------------------- Outlaw Polymer Supply
insert into public.partners (id, name, short, owner_name, email, phone, logo_url, color, color2, tagline, hero_title, hero_text, tagline_es, hero_title_es, hero_text_es)
values ('outlaw', 'Outlaw Polymer Supply', 'Outlaw', 'Brian Vanderbaun', 'info@outlawpolymers.com', '616-308-4955', '/partners/outlaw/logo.png', '#1c1c1c', '#3a3a3a',
        'West Michigan''s AMBIT spray foam distributor',
        'AMBIT spray foam, in stock in West Michigan.',
        'Open cell, closed cell and the supplies that go with them. Sign in for your account pricing and your order history.',
        E'Distribuidor de espuma en spray AMBIT en el oeste de Michigan',
        E'Espuma en spray AMBIT, en existencia en el oeste de Michigan.',
        E'Celda abierta, celda cerrada y los suministros que las acompa\u00f1an. Inicie sesi\u00f3n para ver sus precios y su historial de pedidos.')
on conflict (id) do nothing;

-- Linked to Outlaw's AMBIT customer account (for its purchase prices).
update public.partners p
   set company_id = (select c.id from public.companies c where lower(trim(c.name)) in ('outlaw polymers inc', 'outlaw polymers', 'outlaw polymer supply') order by c.active desc limit 1)
 where p.id = 'outlaw' and p.company_id is null;

-- Only Jeremiah at AMBIT can look at Outlaw's side (read only), and he approves its AMBIT-OPS requests.
insert into public.partner_viewers (partner_id, email) values ('outlaw', 'jeremiah.bryant@ambitpu.com') on conflict do nothing;

-- Its items: AMBIT spray foam sets in drums (summer and winter), priced per customer per lb. 0140 adds the gun
-- parts and batts; Brian adds anything else he sells on his price sheet.
insert into public.partner_items (partner_id, product_id, sku, name, description, category, unit, per_customer, basis, sort)
select 'outlaw', pr.id, pr.sku, pr.name, pr.description, c.name, pr.unit,
       pr.unit in ('drum', 'tote'), case when pr.unit in ('drum', 'tote') then 'lb' else 'unit' end,
       coalesce(c.sort, 999) * 1000 + coalesce(pr.sort, 0)
  from public.products pr
  left join public.categories c on c.id = pr.category_id
 where pr.active and pr.category_id = 'ambit-foam'
   and upper(pr.sku) in ('AMB-SEAL-50', 'AMB-SEAL-50-W', 'AMB-TITE-20', 'AMB-TITE-20-W', 'AMB-ROOF-28', 'AMB-JACK')
on conflict (partner_id, sku) do nothing;

-- Purchase prices from what AMBIT charges Outlaw, where none is typed yet.
update public.partner_items i
   set cost = a.ambit_price, updated_at = now()
  from (select x.item_id, x.ambit_price from public.partners p
          cross join lateral (
            select i2.id as item_id,
                   case when i2.basis = 'lb' then case when pf.basis = 'lb' then round(pf.price, 4) end
                        else public.price_per_unit(pf.price, pf.basis, i2.product_id) end as ambit_price
              from public.partner_items i2
              join public.products pr on pr.id = i2.product_id
              cross join lateral public.price_for(p.company_id, i2.product_id) pf
             where i2.partner_id = p.id and pf.source = 'customer' and pr.drop_ship_partner is distinct from p.id) x
         where p.id = 'outlaw' and p.company_id is not null) a
 where i.id = a.item_id and a.ambit_price is not null and i.cost is null;

notify pgrst, 'reload schema';

select (select count(*) from public.partners where id = 'outlaw') as "Outlaw store (1)",
       (select count(*) from public.partners where id = 'outlaw' and company_id is not null) as "linked to its AMBIT account (1)",
       (select count(*) from public.partner_items where partner_id = 'outlaw') as "Outlaw items",
       (select count(*) from public.partner_items where partner_id = 'outlaw' and cost is not null) as "with a purchase price";
