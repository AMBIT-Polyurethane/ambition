-- 0122: prices from the invoice can have up to 4 decimals ($34.0992 a bag). Line totals stay in cents.
-- Widens order_items.unit_price and keeps 4 decimals when the order desk saves invoice prices (order_set_numbers)
-- and when an admin corrects prices on a finished order (order_fix_prices). Safe to run again.

alter table public.order_items alter column unit_price type numeric(14,4);

CREATE OR REPLACE FUNCTION public.order_set_numbers(p_order uuid, p_po text, p_invoice text, p_prices jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o     public.orders;
  it    public.order_items;
  e     jsonb;
  pt    jsonb;
  pr    numeric;
  pq    numeric;
  tot   numeric;
  n     numeric;
  parts jsonb;
  miss  text;
begin
  if not public.has_perm('order_desk') then raise exception 'You don''t have access to the order desk.'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status = 'cancelled' or (o.status = 'completed' and o.invoice_update_at is null) then raise exception 'This order is %.', o.status; end if;
  if o.approval_status in ('pending', 'changes_requested') then raise exception 'The customer hasn''t approved this order yet.'; end if;
  if coalesce(trim(p_po), '') = '' then raise exception 'Enter the Sales Order #.'; end if;
  if coalesce(trim(p_invoice), '') = '' then raise exception 'Enter the Invoice # too.'; end if;
  if p_prices is not null then
    if jsonb_typeof(p_prices) <> 'array' then raise exception 'Prices are missing.'; end if;
    for e in select * from jsonb_array_elements(p_prices) loop
      -- An ISO line priced per foam set: {"id": 12, "parts": [{"with": 34, "qty": 12, "price": 1085}, ...]}
      if jsonb_typeof(e->'parts') = 'array' and jsonb_array_length(e->'parts') > 0 then
        select * into it from public.order_items where id = (e->>'id')::bigint and order_id = p_order;
        if it.id is null then continue; end if;
        tot := 0; n := 0; parts := '[]'::jsonb;
        for pt in select * from jsonb_array_elements(e->'parts') loop
          if coalesce(pt->>'price', '') = '' then raise exception 'Enter every ISO price for %.', it.sku; end if;
          begin
            pr := round((pt->>'price')::numeric, 4);
            pq := (pt->>'qty')::numeric;
          exception when others then
            raise exception 'A price isn''t a number: %', pt->>'price';
          end;
          if pr < 0 then raise exception 'A price can''t be below zero.'; end if;
          if pq is null or pq <= 0 then raise exception 'The % split isn''t right. Reload the page and try again.', it.sku; end if;
          tot := tot + round(pr * pq, 2);
          n := n + pq;
          parts := parts || jsonb_build_array(jsonb_build_object(
            'with', case when jsonb_typeof(pt->'with') = 'number' then (pt->>'with')::bigint end,
            'qty', pq,
            'price', pr));
        end loop;
        if n <> it.qty then
          raise exception 'The % prices cover % drums but the order has %. Reload the page and try again.', it.sku, trim_scale(n), trim_scale(it.qty);
        end if;
        update public.order_items
           set unit_price = round(tot / it.qty, 4), line_total = tot, price_parts = parts
         where id = it.id;
        continue;
      end if;
      if coalesce(e->>'price', '') = '' then continue; end if;
      begin
        pr := round((e->>'price')::numeric, 4);
      exception when others then
        raise exception 'A price isn''t a number: %', e->>'price';
      end;
      if pr < 0 then raise exception 'A price can''t be below zero.'; end if;
      update public.order_items
         set unit_price = pr, line_total = round(pr * qty, 2), price_parts = null
       where id = (e->>'id')::bigint and order_id = p_order;
    end loop;
    select string_agg(i.sku, ', ' order by i.id) into miss
      from public.order_items i where i.order_id = p_order and i.unit_price is null;
    if miss is not null then raise exception 'Enter the price for %.', miss; end if;
    update public.orders
       set est_subtotal = coalesce((select sum(coalesce(i.line_total, 0)) from public.order_items i where i.order_id = p_order), 0),
           priced_at = now(), priced_by_name = public.my_name()
     where id = p_order;
  end if;
  update public.orders
     set ambit_po = left(trim(p_po), 60), invoice_no = left(trim(p_invoice), 60),
         po_by_name = public.my_name(), po_at = now(),
         credit_status = coalesce(credit_status, 'pending'),
         status = case when status = 'new' then 'processing'::public.order_status else status end
   where id = p_order;
end $function$;

CREATE OR REPLACE FUNCTION public.order_fix_prices(p_order uuid, p_prices jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o       public.orders;
  it      public.order_items;
  e       jsonb;
  pt      jsonb;
  pr      numeric;
  pq      numeric;
  tot     numeric;
  n       numeric;
  parts   jsonb;
  oldp    numeric;
  newp    numeric;
  before  numeric;
  after   numeric;
  changes jsonb := '[]'::jsonb;
  rev     int;
  who     text := coalesce(public.my_name(), 'Admin');
begin
  if not public.is_admin() then raise exception 'Only an admin can change prices on a finished order.'; end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.status <> 'completed' then raise exception 'This order isn''t finished. Use Sales Order # & prices on the order instead.'; end if;
  if jsonb_typeof(p_prices) is distinct from 'array' or jsonb_array_length(p_prices) = 0 then raise exception 'Prices are missing.'; end if;
  before := coalesce(o.est_subtotal, 0);
  for e in select * from jsonb_array_elements(p_prices) loop
    select * into it from public.order_items where id = (e->>'id')::bigint and order_id = p_order;
    if it.id is null then continue; end if;
    oldp := it.unit_price;
    if jsonb_typeof(e->'parts') = 'array' and jsonb_array_length(e->'parts') > 0 then
      tot := 0; n := 0; parts := '[]'::jsonb;
      for pt in select * from jsonb_array_elements(e->'parts') loop
        begin
          pr := round((pt->>'price')::numeric, 4);
          pq := (pt->>'qty')::numeric;
        exception when others then
          raise exception 'A price isn''t a number: %', pt->>'price';
        end;
        if pr is null or pr < 0 then raise exception 'Enter every ISO price for % (zero or more).', it.sku; end if;
        if pq is null or pq <= 0 then raise exception 'The % split isn''t right. Reload the page and try again.', it.sku; end if;
        tot := tot + round(pr * pq, 2);
        n := n + pq;
        parts := parts || jsonb_build_array(jsonb_build_object('with', case when jsonb_typeof(pt->'with') = 'number' then (pt->>'with')::bigint end, 'qty', pq, 'price', pr));
      end loop;
      if n <> it.qty then raise exception 'The % prices cover % drums but the order has %. Reload the page and try again.', it.sku, trim_scale(n), trim_scale(it.qty); end if;
      newp := round(tot / it.qty, 4);
      if it.line_total is distinct from tot or it.price_parts is distinct from parts then
        update public.order_items set unit_price = newp, line_total = tot, price_parts = parts where id = it.id;
        changes := changes || jsonb_build_object('kind', 'price', 'sku', it.sku, 'name', it.name, 'unit', it.unit, 'from', oldp, 'to', newp);
      end if;
      continue;
    end if;
    if coalesce(e->>'price', '') = '' then raise exception 'Enter the price for %.', it.sku; end if;
    begin
      pr := round((e->>'price')::numeric, 4);
    exception when others then
      raise exception 'A price isn''t a number: %', e->>'price';
    end;
    if pr < 0 then raise exception 'A price can''t be below zero.'; end if;
    if oldp is distinct from pr then
      update public.order_items set unit_price = pr, line_total = round(pr * qty, 2), price_parts = null where id = it.id;
      changes := changes || jsonb_build_object('kind', 'price', 'sku', it.sku, 'name', it.name, 'unit', it.unit, 'from', oldp, 'to', pr);
    end if;
  end loop;
  if jsonb_array_length(changes) = 0 then raise exception 'Nothing changed: every price is the same as before.'; end if;
  after := coalesce((select sum(coalesce(i.line_total, 0)) from public.order_items i where i.order_id = p_order), 0);
  update public.orders
     set est_subtotal = after, priced_at = now(), priced_by_name = who,
         revision = coalesce(revision, 1) + 1,
         invoiced_total = coalesce(invoiced_total, before),
         invoice_update_at = coalesce(invoice_update_at, now()),
         invoice_update_by_name = who
   where id = p_order
  returning revision into rev;
  insert into public.order_edits (order_id, revision, edited_by, edited_by_name, stage_before, changes, total_before, note, admin_needed)
  values (p_order, rev, auth.uid(), who, o.stage, changes, before, nullif(left(trim(coalesce(p_note, '')), 500), ''), false);
  return jsonb_build_object('revision', rev, 'before', before, 'after', after, 'changes', changes);
end $function$;

select data_type || '(' || numeric_precision || ',' || numeric_scale || ')' as "Prices with 4 decimals ready (numeric(14,4))" from information_schema.columns where table_schema = 'public' and table_name = 'order_items' and column_name = 'unit_price';
