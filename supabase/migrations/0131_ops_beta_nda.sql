-- 0131  AMBIT-OPS private beta: invite links that open with the welcome video and an NDA every person signs
-- (with their finger) before they get a login. Workspaces in the beta are marked ops_beta; every invite into one
-- is a beta invite, and anyone already on the team signs the NDA in the app before they can use AMBIT-OPS.
-- Safe to run more than once.

alter table public.companies add column if not exists ops_beta boolean not null default false;
alter table public.invites add column if not exists ops_beta boolean not null default false;

-- Every invite into a beta workspace is a beta invite (admin invites and the owner's team invites alike).
create or replace function public.invites_beta_flag() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.company_id is not null and new.ops_role is not null
     and exists (select 1 from public.companies c where c.id = new.company_id and c.ops_beta) then
    new.ops_beta := true;
  end if;
  return new;
end $fn$;
drop trigger if exists invites_beta_flag on public.invites;
create trigger invites_beta_flag before insert on public.invites for each row execute function public.invites_beta_flag();

-- ---------------------------------------------------------------- signed NDAs (a permanent record)
create table if not exists public.ops_nda_signatures (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid references public.companies(id) on delete set null,
  invite_id     uuid references public.invites(id) on delete set null,
  user_id       uuid references public.profiles(id) on delete set null,
  email         text not null,
  full_name     text not null,
  title         text,
  company_name  text,
  nda_version   text not null,
  nda_sha256    text not null,           -- fingerprint of the exact agreement text they signed
  signature_png text not null,           -- data:image/png;base64,…
  signed_at     timestamptz not null default now(),
  ip            text,
  user_agent    text
);
create index if not exists ops_nda_company_idx on public.ops_nda_signatures (company_id);
create index if not exists ops_nda_email_idx on public.ops_nda_signatures (lower(email));
alter table public.ops_nda_signatures enable row level security;
drop policy if exists ops_nda_read on public.ops_nda_signatures;
create policy ops_nda_read on public.ops_nda_signatures for select to authenticated
  using (public.is_admin() or lower(email) = lower(coalesce((select p.email from public.profiles p where p.id = auth.uid()), '')));
-- No insert/update/delete policies: signatures are only written by the functions below, and never changed.

-- Who to tell (and who contractors contact to schedule onboarding): Jeremiah by default (the PRF to-do owner).
insert into public.app_settings (key, value)
select 'ops_beta', jsonb_build_object('contact_id', value -> 0)
  from public.app_settings where key = 'prf_todo_owners' and jsonb_typeof(value) = 'array' and jsonb_array_length(value) > 0
on conflict (key) do nothing;

alter table public.chat_todos drop constraint if exists chat_todos_source_check;
alter table public.chat_todos add constraint chat_todos_source_check check (source in ('mention', 'manual', 'ai', 'handoff', 'prf', 'ops_beta'));

create or replace function public.ops_beta_todo(p_text text, p_link text) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_to uuid;
begin
  select (value ->> 'contact_id')::uuid into v_to from public.app_settings where key = 'ops_beta' and (value ->> 'contact_id') ~* '^[0-9a-f-]{36}$';
  if v_to is null or not exists (select 1 from public.profiles where id = v_to and status = 'active') then return; end if;
  insert into public.chat_todos (user_id, text, from_name, created_by, source, link)
  values (v_to, left(p_text, 300), 'AMBIT-OPS beta', null, 'ops_beta', p_link);
end $fn$;
revoke all on function public.ops_beta_todo(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the invite page
create or replace function public.beta_invite_lookup(p_hash text)
returns table (invite_id uuid, email text, full_name text, phone text, company_id uuid, company_name text, ops_role text,
               invited_by_name text, state text, has_account boolean, beta boolean, nda_signed boolean)
language sql stable security definer set search_path = public as $fn$
  select i.id, i.email, i.full_name, i.phone, i.company_id,
         coalesce(nullif(c.ops_settings ->> 'display_name', ''), c.name), i.ops_role, i.invited_by_name,
         case when i.accepted_at is not null then 'used'
              when i.cancelled_at is not null then 'cancelled'
              when i.expires_at <= now() then 'expired'
              else 'open' end,
         exists (select 1 from public.profiles p where lower(p.email) = lower(i.email)),
         i.ops_beta,
         exists (select 1 from public.ops_nda_signatures s where s.invite_id = i.id)
    from public.invites i
    left join public.companies c on c.id = i.company_id
   where coalesce(p_hash, '') <> '' and i.token_hash = p_hash
   limit 1
$fn$;
revoke all on function public.beta_invite_lookup(text) from public;
grant execute on function public.beta_invite_lookup(text) to anon, authenticated;

create or replace function public.beta_nda_check(p_name text, p_png text, p_version text, p_sha text) returns void
language plpgsql immutable as $fn$
begin
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full name.'; end if;
  if coalesce(p_png, '') !~ '^data:image/png;base64,' or length(p_png) < 2000 then raise exception 'Sign in the box with your finger.'; end if;
  if length(p_png) > 400000 then raise exception 'That signature is too big. Clear it and sign again.'; end if;
  if coalesce(p_version, '') = '' or coalesce(p_sha, '') !~ '^[0-9a-f]{64}$' then raise exception 'The agreement didn''t load right. Reload the page.'; end if;
end $fn$;

-- Signed from the invite link (before they have a login).
create or replace function public.beta_nda_sign(p_hash text, p_name text, p_title text, p_png text, p_version text, p_sha text, p_ip text, p_ua text)
returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  inv public.invites;
  v_id uuid;
  v_co text;
begin
  perform public.beta_nda_check(p_name, p_png, p_version, p_sha);
  select * into inv from public.invites
   where coalesce(p_hash, '') <> '' and token_hash = p_hash and accepted_at is null and cancelled_at is null and expires_at > now();
  if inv.id is null then raise exception 'This invite link has expired or was already used. Ask AMBIT for a new one.'; end if;
  if not inv.ops_beta then raise exception 'This invite isn''t for the AMBIT-OPS beta.'; end if;
  select coalesce(nullif(ops_settings ->> 'display_name', ''), name) into v_co from public.companies where id = inv.company_id;
  insert into public.ops_nda_signatures (company_id, invite_id, email, full_name, title, company_name, nda_version, nda_sha256, signature_png, ip, user_agent)
  values (inv.company_id, inv.id, lower(inv.email), trim(p_name), nullif(trim(coalesce(p_title, '')), ''), v_co, p_version, p_sha, p_png, left(p_ip, 80), left(p_ua, 400))
  returning id into v_id;
  perform public.ops_beta_todo('AMBIT-OPS beta NDA signed: ' || trim(p_name) || coalesce(' (' || v_co || ')', ''), '/admin/ops/nda/' || v_id);
  return v_id;
end $fn$;
revoke all on function public.beta_nda_sign(text, text, text, text, text, text, text, text) from public;
grant execute on function public.beta_nda_sign(text, text, text, text, text, text, text, text) to anon, authenticated;

-- Signed in the app by someone already on a beta workspace's team.
create or replace function public.ops_nda_sign_me(p_name text, p_title text, p_png text, p_version text, p_sha text, p_ip text, p_ua text)
returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  me public.profiles;
  v_id uuid;
  v_co text;
begin
  perform public.beta_nda_check(p_name, p_png, p_version, p_sha);
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.company_id is null or me.ops_role is null then raise exception 'Only an AMBIT-OPS team member can sign this.'; end if;
  select coalesce(nullif(ops_settings ->> 'display_name', ''), name) into v_co from public.companies where id = me.company_id;
  insert into public.ops_nda_signatures (company_id, user_id, email, full_name, title, company_name, nda_version, nda_sha256, signature_png, ip, user_agent)
  values (me.company_id, me.id, lower(me.email), trim(p_name), nullif(trim(coalesce(p_title, '')), ''), v_co, p_version, p_sha, p_png, left(p_ip, 80), left(p_ua, 400))
  returning id into v_id;
  perform public.ops_beta_todo('AMBIT-OPS beta NDA signed: ' || trim(p_name) || coalesce(' (' || v_co || ')', ''), '/admin/ops/nda/' || v_id);
  return v_id;
end $fn$;
revoke all on function public.ops_nda_sign_me(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.ops_nda_sign_me(text, text, text, text, text, text, text) to authenticated;

-- Has this person signed for this workspace?
create or replace function public.ops_nda_signed(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (
    select 1 from public.ops_nda_signatures s, public.profiles p
     where p.id = auth.uid() and s.company_id = p_company
       and (s.user_id = p.id or lower(s.email) = lower(p.email)))
$fn$;
revoke all on function public.ops_nda_signed(uuid) from public, anon;
grant execute on function public.ops_nda_signed(uuid) to authenticated;

-- The contractor asked to schedule onboarding (from their AMBIT-OPS home).
create or replace function public.ops_beta_onboarding_request() returns void
language plpgsql security definer set search_path = public as $fn$
declare
  me public.profiles;
  co public.companies;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.company_id is null or me.ops_role is null then raise exception 'Only an AMBIT-OPS team member can do that.'; end if;
  select * into co from public.companies where id = me.company_id;
  update public.companies
     set ops_settings = coalesce(ops_settings, '{}'::jsonb) || jsonb_build_object('beta_onboarding_asked', now())
   where id = co.id;
  perform public.ops_beta_todo('Schedule AMBIT-OPS onboarding: ' || coalesce(nullif(co.ops_settings ->> 'display_name', ''), co.name)
                              || ' (' || coalesce(me.full_name, me.email) || coalesce(', ' || me.phone, '') || ')', '/admin/ops');
end $fn$;
revoke all on function public.ops_beta_onboarding_request() from public, anon;
grant execute on function public.ops_beta_onboarding_request() to authenticated;

select 'AMBIT-OPS beta invites and NDA ready' as status;
