-- 0142: Inviting someone who already has a login here never changes their role.
-- What happened (Dec 5): an owner added himself as an installer in first-time setup with his own email, the
-- "send them their own login" box was ticked, and ops_invite switched his own login from Owner to Crew member.
-- Now:
--   * your own email: refused (your login stays as it is)
--   * someone already on the team: if the role matches, nothing changes; if not, refused with a pointer to
--     Settings > Team, where role changes keep the "at least one owner" rule
--   * a company login with no role yet, or a new email: same as before
-- Run once in the Supabase SQL editor (new tab, paste, Run).

create or replace function public.ops_invite(p_email text, p_name text, p_phone text, p_role text, p_location uuid, p_hash text)
returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  v_co uuid := public.ops_company();
  v_em text := lower(trim(coalesce(p_email, '')));
  v_p public.profiles;
  v_inv uuid;
  v_label text;
begin
  if not public.ops_is('owner', 'office') then raise exception 'Only the owner or the office can invite people.'; end if;
  if v_em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Type their email address.'; end if;
  if p_role not in ('owner', 'office', 'dispatcher', 'sales', 'crew_lead', 'crew', 'accounting', 'sub') then raise exception 'Pick their role.'; end if;
  if p_role = 'owner' and not public.ops_is('owner') then raise exception 'Only an owner can add another owner.'; end if;
  select * into v_p from public.profiles where lower(email) = v_em;
  if v_p.id is not null then
    if v_p.id = auth.uid() then
      raise exception 'That is your own email, so no invite went out. Your login stays as it is.';
    end if;
    if v_p.role <> 'customer' then raise exception 'That email belongs to an AMBIT employee account.'; end if;
    if v_p.company_id is not null and v_p.company_id <> v_co then raise exception 'That email already belongs to another company''s account.'; end if;
    if v_p.company_id = v_co then
      if v_p.ops_role is not null then
        if v_p.ops_role = p_role then
          return null;
        end if;
        v_label := case v_p.ops_role
          when 'owner' then 'Owner' when 'office' then 'Office manager' when 'dispatcher' then 'Scheduler'
          when 'sales' then 'Sales' when 'crew_lead' then 'Crew lead' when 'crew' then 'Crew member'
          when 'accounting' then 'Accounting' when 'sub' then 'Subcontractor' else v_p.ops_role end;
        raise exception '% already has a login here as %. To change that, use Settings > Team.', coalesce(nullif(trim(v_p.full_name), ''), v_em), v_label;
      end if;
      -- One of this company's logins with no role yet: put them on the team now.
      update public.profiles
         set ops_role = p_role, status = 'active',
             ops_location_id = (select id from public.ops_locations where id = p_location and company_id = v_co),
             approved_at = coalesce(approved_at, now())
       where id = v_p.id;
      return null;
    end if;
    -- A login with no company yet: they join by signing in from the invite link (proves it's them).
  end if;
  update public.invites set cancelled_at = now()
   where lower(email) = v_em and accepted_at is null and cancelled_at is null;
  insert into public.invites (email, full_name, phone, role, company_id, ops_role, ops_location_id, token_hash, invited_by, invited_by_name)
  values (v_em, nullif(trim(p_name), ''), nullif(trim(p_phone), ''), 'customer', v_co, p_role,
          (select id from public.ops_locations where id = p_location and company_id = v_co),
          p_hash, auth.uid(), public.my_name())
  returning id into v_inv;
  return v_inv;
end $fn$;

revoke all on function public.ops_invite(text, text, text, text, uuid, text) from public, anon;
grant execute on function public.ops_invite(text, text, text, text, uuid, text) to authenticated;

notify pgrst, 'reload schema';

select case when position('your own email' in pg_get_functiondef('public.ops_invite(text, text, text, text, uuid, text)'::regprocedure)) > 0
            then 'invite guard ready' else 'NOT updated' end as status;
