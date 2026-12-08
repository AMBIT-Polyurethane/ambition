-- =====================================================================
-- AMBIT Intelligence update 0151 - A location's warehouse manager, whatever their role
-- * profiles.manages_branch: the location someone is warehouse manager of when they aren't on the Warehouse
--   role (an admin like Javier Rico at Arlington). Set in Admin > Branches > Warehouse manager.
--   They get that location's Daily spot check and Daily walk-through on Home, and its hard count requests.
-- * Javier Rico is Arlington's warehouse manager.
-- People can't change this on their own profile (only admins, through Admin > Branches).
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

alter table public.profiles add column if not exists manages_branch text references public.branches(id) on update cascade on delete set null;

update public.profiles set manages_branch = 'atx'
 where lower(email) = 'javier.rico@ambitpu.com' and manages_branch is distinct from 'atx';

-- Admins: name (or clear) a location's warehouse manager. One person per location; one location per person.
create or replace function public.branch_set_manager(p_branch text, p_profile uuid) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Only admins can change this.'; end if;
  if not exists (select 1 from public.branches b where b.id = p_branch) then raise exception 'Pick the location.'; end if;
  update public.profiles set manages_branch = null where manages_branch = p_branch and (p_profile is null or id <> p_profile);
  if p_profile is not null then
    if not exists (select 1 from public.profiles p where p.id = p_profile and p.status = 'active' and p.role in ('admin', 'employee')) then
      raise exception 'Pick someone on staff.';
    end if;
    update public.profiles set manages_branch = p_branch where id = p_profile;
  end if;
end $fn$;

-- Hard counts and the daily walk-through: the named warehouse manager counts too (0149 / 0150).
create or replace function public.can_verify(p_branch text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin() or exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.status = 'active'
       and (p.manages_branch = p_branch
            or (p.job_role = 'warehouse' and p.branch_id = p_branch)
            or (p.job_role is distinct from 'warehouse' and public.has_perm('inventory')))
  )
$fn$;

create or replace function public.can_site_check(p_branch text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_admin() or exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.status = 'active'
       and (p.manages_branch = p_branch
            or (p.job_role = 'warehouse' and p.branch_id = p_branch)
            or (p.job_role is distinct from 'warehouse' and public.has_perm('inventory')))
  )
$fn$;

revoke all on function public.branch_set_manager(text, uuid) from public, anon;
grant execute on function public.branch_set_manager(text, uuid) to authenticated;

-- Check: should list Javier Rico at atx.
select full_name, manages_branch from public.profiles where manages_branch is not null order by manages_branch;
