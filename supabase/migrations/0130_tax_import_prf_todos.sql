-- 0130: (1) load a state's sales tax rates by ZIP from Avalara's free monthly rate table (CSV), on Estimates > Sales
-- tax rates. Each ZIP's combined rate (state + county + city + special) replaces what was there; other ZIPs stay.
-- (2) Every price request that comes in puts a to-do on the PRF owner's list (Jeremiah); it checks itself off when
-- the request is answered or withdrawn.

create or replace function public.tax_rates_import(p_rows jsonb, p_state text, p_file text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  n   int := 0;
  st  text := upper(left(trim(coalesce(p_state, '')), 2));
  fr  boolean;
  log jsonb;
begin
  if not (public.is_admin() or public.has_perm('credit_check')) then raise exception 'Only Accounting and admins change tax rates.'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Nothing to import.'; end if;
  -- New ZIPs tax freight the way the state's own rate says (taxed if the state has no rate yet).
  select t.tax_freight into fr from public.tax_rates t where t.kind = 'state' and t.key = st;
  with src as (
    select distinct on (s.z) s.z, s.r, s.l
      from (select left(regexp_replace(coalesce(x->>'zip', ''), '\D', '', 'g'), 5) as z,
                   round(nullif(x->>'rate', '')::numeric, 4) as r,
                   nullif(left(trim(coalesce(x->>'label', '')), 80), '') as l
              from jsonb_array_elements(p_rows) x) s
     where s.z ~ '^\d{5}$' and s.r is not null and s.r >= 0 and s.r < 30
     order by s.z, s.r desc
  ), up as (
    insert into public.tax_rates (kind, key, rate, tax_freight, label, updated_by_name, updated_at)
    select 'zip', src.z, src.r, coalesce(fr, true), src.l, coalesce(public.my_name(), 'Import'), now() from src
    on conflict (kind, key) do update
      set rate = excluded.rate, label = excluded.label, updated_by_name = excluded.updated_by_name, updated_at = now()
    returning 1
  )
  select count(*) into n from up;
  -- Keep the last 24 imports (shown on the page).
  select value into log from public.app_settings where key = 'tax_import_log';
  log := jsonb_build_array(jsonb_build_object('state', st, 'file', left(coalesce(p_file, ''), 120), 'rows', n, 'at', now(), 'by', coalesce(public.my_name(), '')))
         || coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(coalesce(log, '[]'::jsonb)) e limit 23) x), '[]'::jsonb);
  insert into public.app_settings (key, value, updated_at, updated_by_name) values ('tax_import_log', log, now(), coalesce(public.my_name(), 'Import'))
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by_name = excluded.updated_by_name;
  return jsonb_build_object('rows', n, 'state', st);
end $fn$;
revoke all on function public.tax_rates_import(jsonb, text, text) from public, anon;
grant execute on function public.tax_rates_import(jsonb, text, text) to authenticated;

-- ================================================================ 2. a to-do for every price request
alter table public.chat_todos add column if not exists link text;
alter table public.chat_todos drop constraint if exists chat_todos_source_check;
alter table public.chat_todos add constraint chat_todos_source_check check (source in ('mention', 'manual', 'ai', 'handoff', 'prf'));

-- Who gets them (admins can change the list later): Jeremiah.
insert into public.app_settings (key, value)
select 'prf_todo_owners', coalesce(jsonb_agg(p.id), '[]'::jsonb)
  from public.profiles p
 where p.status = 'active' and (lower(p.email) like 'jbryant@%' or p.full_name ilike 'jeremiah bryant')
on conflict (key) do nothing;

create or replace function public.price_requests_todo() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare v_link text := '/price-requests/n/' || new.id;
begin
  if tg_op = 'INSERT' then
    insert into public.chat_todos (user_id, text, from_name, created_by, source, link)
    select (o #>> '{}')::uuid,
           left('Price request PR-' || (1000 + new.id) || ': ' || coalesce(new.company_name, 'a customer') ||
                case when new.customer_kind = 'existing' then '' else ' (new customer)' end ||
                ' from ' || coalesce(new.rep_name, 'a rep'), 300),
           new.rep_name, new.created_by, 'prf', v_link
      from jsonb_array_elements(coalesce((select value from public.app_settings where key = 'prf_todo_owners'), '[]'::jsonb)) o
     where (o #>> '{}') ~* '^[0-9a-f-]{36}$'
       and exists (select 1 from public.profiles p where p.id = (o #>> '{}')::uuid and p.status = 'active');
  elsif new.status is distinct from old.status and new.status <> 'pending'
        and coalesce(new.decided_by_name, '') not ilike 'auto-approved%' then
    -- Answered (or withdrawn): checked off. Ones the rules approved on their own stay for a look.
    update public.chat_todos set done_at = now() where source = 'prf' and chat_todos.link = v_link and done_at is null;
  end if;
  return null;
end $fn$;
revoke all on function public.price_requests_todo() from public, anon, authenticated;
drop trigger if exists price_requests_todo on public.price_requests;
create trigger price_requests_todo after insert or update of status on public.price_requests
  for each row execute function public.price_requests_todo();

notify pgrst, 'reload schema';

-- Check: should say 1
select count(*) as "Ready (should be 2)" from pg_proc where proname in ('tax_rates_import', 'price_requests_todo');
select value as "PRF to-dos go to" from public.app_settings where key = 'prf_todo_owners';
