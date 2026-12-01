-- =====================================================================
-- AMBIT Intelligence update 0126 - Gun parts link for customers
-- * A sales rep saves an order (blank or with items) and sends the customer a link (text, email or copy).
-- * The customer opens it (English or Spanish, no account needed), picks their gun (Carlisle ST1, Graco Fusion FX
--   or Fusion PC), taps the parts they need on the diagram and adds them. No prices are shown.
-- * The parts land on the rep's saved order (Order > Saved orders and AI drafts) and the rep is emailed to finish it.
-- Run once in Supabase > SQL Editor, BEFORE pushing the code. Safe to run again.
-- =====================================================================

alter table public.order_drafts add column if not exists parts_token text;
create unique index if not exists order_drafts_parts_token on public.order_drafts (parts_token) where parts_token is not null;
alter table public.order_drafts add column if not exists parts_lang text not null default 'en';
alter table public.order_drafts drop constraint if exists order_drafts_parts_lang_check;
alter table public.order_drafts add constraint order_drafts_parts_lang_check check (parts_lang in ('en', 'es'));
alter table public.order_drafts add column if not exists parts_sent_at timestamptz;
alter table public.order_drafts add column if not exists parts_sent_to text;
alter table public.order_drafts add column if not exists parts_picked_at timestamptz;
alter table public.order_drafts add column if not exists parts_picked_n int not null default 0;

-- What the customer's page shows: who it's for, their rep, and whether the link still takes parts.
-- The link is the key (60 days, until the rep places the order). Nothing about prices or other customers.
create or replace function public.parts_link_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare
  d   record;
  rep record;
begin
  if p_token is null or length(p_token) < 20 then return null; end if;
  select x.id, x.status, x.parts_lang, x.parts_picked_at, x.parts_picked_n, x.created_by, x.created_by_name, x.created_at, c.name as company
    into d
    from public.order_drafts x
    left join public.companies c on c.id = x.company_id
   where x.parts_token = p_token;
  if d.id is null then return null; end if;
  select full_name, email, phone into rep from public.profiles where id = d.created_by;
  return jsonb_build_object(
    'state', case when d.status in ('draft', 'opened') and d.created_at > now() - interval '60 days' then 'open' else 'closed' end,
    'lang', d.parts_lang,
    'company', d.company,
    'rep', coalesce(nullif(trim(rep.full_name), ''), d.created_by_name, 'your AMBIT rep'),
    'rep_phone', rep.phone,
    'rep_email', rep.email,
    'picked_at', d.parts_picked_at,
    'picked_n', d.parts_picked_n);
end $fn$;

-- The customer adds the parts they picked: each goes onto the saved order (more of a part already on it adds to
-- that line). A part that isn't in the catalog yet comes in by its part number for the rep to sort out.
create or replace function public.parts_link_add(p_token text, p_items jsonb, p_note text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $fn$
declare
  d      public.order_drafts;
  it     jsonb;
  q      numeric;
  pid    uuid;
  pr     record;
  lines  jsonb;
  n      int := 0;
  at_i   int;
  v_sku  text;
  v_name text;
begin
  if p_token is null or length(p_token) < 20 then raise exception 'This link isn''t valid. Ask your AMBIT rep for a new one.'; end if;
  select * into d from public.order_drafts where parts_token = p_token for update;
  if d.id is null then raise exception 'This link isn''t valid. Ask your AMBIT rep for a new one.'; end if;
  if d.status not in ('draft', 'opened') or d.created_at < now() - interval '60 days' then
    raise exception 'This order is already closed. Ask your AMBIT rep for a new link.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Pick at least one part.'; end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'That is too many lines for one list.'; end if;

  lines := coalesce(d.items, '[]'::jsonb);
  for it in select * from jsonb_array_elements(p_items) loop
    q := floor(coalesce(nullif(it ->> 'qty', '')::numeric, 0));
    if q < 1 then continue; end if;
    q := least(q, 999);
    v_sku := left(trim(coalesce(it ->> 'sku', '')), 40);
    v_name := left(trim(coalesce(it ->> 'name', '')), 160);
    pid := null;
    if coalesce(it ->> 'product_id', '') ~ '^[0-9a-fA-F-]{36}$' then
      select id, sku, name into pr from public.products where id = (it ->> 'product_id')::uuid and active;
      if pr.id is not null then pid := pr.id; v_sku := pr.sku; v_name := pr.name; end if;
    end if;
    if v_sku = '' then continue; end if;
    at_i := null;
    if pid is not null then
      select (e.ord - 1)::int into at_i from jsonb_array_elements(lines) with ordinality e(v, ord) where e.v ->> 'product_id' = pid::text limit 1;
    end if;
    if at_i is not null then
      lines := jsonb_set(lines, array[at_i::text, 'qty'], to_jsonb(coalesce(nullif(lines -> at_i ->> 'qty', '')::numeric, 0) + q));
    else
      lines := lines || jsonb_build_array(jsonb_build_object(
        'raw', v_sku || ' ' || v_name, 'product_id', pid, 'qty', q, 'confidence', 'high',
        'note', case when pid is null then 'Picked by the customer (not in the catalog yet)' else 'Picked by the customer' end));
    end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Pick at least one part.'; end if;
  if jsonb_array_length(lines) > 150 then raise exception 'That is too many lines for one order.'; end if;

  update public.order_drafts
     set items = lines,
         parts_picked_at = now(),
         parts_picked_n = parts_picked_n + n,
         status = 'draft',
         notes = case when nullif(trim(coalesce(p_note, '')), '') is null then notes
                      else left(concat_ws(chr(10), notes, 'Customer note: ' || left(trim(p_note), 500)), 2000) end,
         updated_at = now()
   where id = d.id;
  return jsonb_build_object('draft', d.id, 'lines', n, 'rep_id', d.created_by,
                            'company', (select name from public.companies where id = d.company_id));
end $fn$;

revoke all on function public.parts_link_view(text) from public;
grant execute on function public.parts_link_view(text) to anon, authenticated;
revoke all on function public.parts_link_add(text, jsonb, text) from public;
grant execute on function public.parts_link_add(text, jsonb, text) to anon, authenticated;

select 'Gun parts link ready' as "Check",
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'order_drafts' and column_name like 'parts_%') as "Columns (6)";
