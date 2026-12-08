-- =====================================================================
-- AMBIT Intelligence update 0152 - Tasks admins assign to staff
-- * staff_tasks: what to do, the details, when it's due, and any files (Home > Assign a task).
-- * Each person it's assigned to gets it on their to-do list (chat_todos, source 'task', opening the task), on
--   their Home screen, with a phone notification and an email. Each person checks off their own.
-- * Assign to one person, several people, or a whole team (every warehouse manager, a location, everyone).
--   Reassign anyone's part to someone else, add people later, or cancel the task.
-- * Files go in the private task-files storage (any AMBIT staff member on the task can open them).
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================

create table if not exists public.staff_tasks (
  id               bigint generated always as identity primary key,
  title            text not null,
  details          text,
  due_on           date,
  files            jsonb not null default '[]'::jsonb,
  team             text,
  created_by       uuid references public.profiles(id) on delete set null,
  created_by_name  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  cancelled_at     timestamptz,
  cancelled_by_name text,
  log              jsonb not null default '[]'::jsonb
);
create index if not exists staff_tasks_created_idx on public.staff_tasks (created_at desc);

alter table public.chat_todos add column if not exists task_id bigint references public.staff_tasks(id) on delete cascade;
create index if not exists chat_todos_task_idx on public.chat_todos (task_id) where task_id is not null;
alter table public.chat_todos drop constraint if exists chat_todos_source_check;
alter table public.chat_todos add constraint chat_todos_source_check check (source in ('mention', 'manual', 'ai', 'handoff', 'prf', 'ops_beta', 'task'));

-- Who sees a task: admins, whoever made it, and everyone it's assigned to. (The two helpers read past row-level
-- security so the tasks and to-dos rules don't loop into each other.)
create or replace function public.staff_task_mine(p_task bigint) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.chat_todos t where t.task_id = p_task and t.user_id = auth.uid())
$fn$;
create or replace function public.staff_task_owner(p_task bigint) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.staff_tasks s where s.id = p_task and s.created_by = auth.uid())
$fn$;
alter table public.staff_tasks enable row level security;
drop policy if exists staff_tasks_read on public.staff_tasks;
create policy staff_tasks_read on public.staff_tasks for select to authenticated using (
  public.is_admin() or created_by = auth.uid() or public.staff_task_mine(id)
);
revoke insert, update, delete on public.staff_tasks from anon, authenticated;

-- Everyone's part of a task, for admins and the person who made it (their own to-dos stay theirs otherwise).
drop policy if exists chat_todos_task_read on public.chat_todos;
create policy chat_todos_task_read on public.chat_todos for select to authenticated using (
  task_id is not null and (public.is_admin() or public.staff_task_owner(task_id))
);

-- ---------- Files ------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-files', 'task-files', false, 52428800)
on conflict (id) do nothing;
drop policy if exists task_files_insert on storage.objects;
create policy task_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'task-files' and public.is_admin());
drop policy if exists task_files_read on storage.objects;
create policy task_files_read on storage.objects for select to authenticated using (bucket_id = 'task-files' and public.is_employee());
drop policy if exists task_files_delete on storage.objects;
create policy task_files_delete on storage.objects for delete to authenticated using (bucket_id = 'task-files' and public.is_admin());

-- ---------- Making and changing tasks (admins) ------------------------------------------------------------
-- The to-do each person gets.
create or replace function public.staff_task_todo(p_task public.staff_tasks, p_user uuid) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if exists (select 1 from public.chat_todos where task_id = p_task.id and user_id = p_user) then return; end if;
  insert into public.chat_todos (user_id, text, due_on, from_name, created_by, source, task_id, link)
  values (p_user, left(p_task.title, 300), p_task.due_on, p_task.created_by_name, p_task.created_by, 'task', p_task.id, '/tasks/' || p_task.id);
end $fn$;

create or replace function public.staff_task_create(p_title text, p_details text, p_due date, p_files jsonb, p_team text, p_people uuid[]) returns bigint
language plpgsql security definer set search_path = public as $fn$
declare
  v_t   public.staff_tasks;
  v_u   uuid;
  v_n   int := 0;
begin
  if not public.is_admin() then raise exception 'Only admins can assign tasks.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Say what the task is.'; end if;
  if coalesce(array_length(p_people, 1), 0) = 0 then raise exception 'Pick who it''s for.'; end if;
  if jsonb_typeof(coalesce(p_files, '[]'::jsonb)) <> 'array' then raise exception 'Something was sent wrong. Reload the page.'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) f where coalesce(f ->> 'path', '') !~ '^tasks/[A-Za-z0-9._-]+$') then
    raise exception 'One of the files isn''t from this app.';
  end if;
  insert into public.staff_tasks (title, details, due_on, files, team, created_by, created_by_name, log)
  values (left(trim(p_title), 300), nullif(left(trim(coalesce(p_details, '')), 4000), ''), p_due, coalesce(p_files, '[]'::jsonb),
          nullif(left(trim(coalesce(p_team, '')), 120), ''), auth.uid(), public.my_name(),
          jsonb_build_array(jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Assigned')))
  returning * into v_t;
  foreach v_u in array p_people loop
    if exists (select 1 from public.profiles p where p.id = v_u and p.status = 'active' and p.role in ('admin', 'employee')) then
      perform public.staff_task_todo(v_t, v_u);
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then raise exception 'Nobody picked is on staff.'; end if;
  return v_t.id;
end $fn$;

-- Change what it says, when it's due, or its files (everyone's to-do follows).
create or replace function public.staff_task_update(p_task bigint, p_title text, p_details text, p_due date, p_files jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_t public.staff_tasks;
begin
  if not public.is_admin() then raise exception 'Only admins can change tasks.'; end if;
  select * into v_t from public.staff_tasks where id = p_task for update;
  if v_t.id is null then raise exception 'Task not found.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Say what the task is.'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) f where coalesce(f ->> 'path', '') !~ '^tasks/[A-Za-z0-9._-]+$') then
    raise exception 'One of the files isn''t from this app.';
  end if;
  update public.staff_tasks
     set title = left(trim(p_title), 300), details = nullif(left(trim(coalesce(p_details, '')), 4000), ''), due_on = p_due,
         files = coalesce(p_files, '[]'::jsonb), updated_at = now(),
         log = log || jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Changed the task')
   where id = p_task;
  update public.chat_todos set text = left(trim(p_title), 300), due_on = p_due where task_id = p_task;
end $fn$;

-- Add more people.
create or replace function public.staff_task_add(p_task bigint, p_people uuid[]) returns int
language plpgsql security definer set search_path = public as $fn$
declare v_t public.staff_tasks; v_u uuid; v_n int := 0; v_names text;
begin
  if not public.is_admin() then raise exception 'Only admins can change tasks.'; end if;
  select * into v_t from public.staff_tasks where id = p_task for update;
  if v_t.id is null or v_t.cancelled_at is not null then raise exception 'Task not found.'; end if;
  foreach v_u in array coalesce(p_people, '{}') loop
    if exists (select 1 from public.profiles p where p.id = v_u and p.status = 'active' and p.role in ('admin', 'employee'))
       and not exists (select 1 from public.chat_todos where task_id = p_task and user_id = v_u) then
      perform public.staff_task_todo(v_t, v_u);
      v_n := v_n + 1;
    end if;
  end loop;
  select string_agg(coalesce(full_name, email), ', ') into v_names from public.profiles where id = any(p_people);
  if v_n > 0 then
    update public.staff_tasks set log = log || jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Added ' || coalesce(v_names, 'people')), updated_at = now() where id = p_task;
  end if;
  return v_n;
end $fn$;

-- Reassign one person's part to someone else (it's open again for them).
create or replace function public.staff_task_reassign(p_todo bigint, p_to uuid) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_d public.chat_todos; v_from text; v_to text;
begin
  if not public.is_admin() then raise exception 'Only admins can reassign tasks.'; end if;
  select * into v_d from public.chat_todos where id = p_todo and task_id is not null for update;
  if v_d.id is null then raise exception 'That part of the task isn''t there any more.'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_to and p.status = 'active' and p.role in ('admin', 'employee')) then raise exception 'Pick someone on staff.'; end if;
  if exists (select 1 from public.chat_todos where task_id = v_d.task_id and user_id = p_to) then raise exception 'They already have this task.'; end if;
  select coalesce(full_name, email) into v_from from public.profiles where id = v_d.user_id;
  select coalesce(full_name, email) into v_to from public.profiles where id = p_to;
  update public.chat_todos set user_id = p_to, done_at = null where id = p_todo;
  update public.staff_tasks set log = log || jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Reassigned from ' || coalesce(v_from, '?') || ' to ' || coalesce(v_to, '?')), updated_at = now()
   where id = v_d.task_id;
end $fn$;

-- Take one person off the task.
create or replace function public.staff_task_remove(p_todo bigint) returns void
language plpgsql security definer set search_path = public as $fn$
declare v_d public.chat_todos; v_who text;
begin
  if not public.is_admin() then raise exception 'Only admins can change tasks.'; end if;
  select * into v_d from public.chat_todos where id = p_todo and task_id is not null;
  if v_d.id is null then return; end if;
  select coalesce(full_name, email) into v_who from public.profiles where id = v_d.user_id;
  delete from public.chat_todos where id = p_todo;
  update public.staff_tasks set log = log || jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Took ' || coalesce(v_who, '?') || ' off the task'), updated_at = now()
   where id = v_d.task_id;
end $fn$;

-- Cancel it: it comes off everyone's list.
create or replace function public.staff_task_cancel(p_task bigint) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Only admins can cancel tasks.'; end if;
  delete from public.chat_todos where task_id = p_task and done_at is null;
  update public.staff_tasks set cancelled_at = now(), cancelled_by_name = public.my_name(), updated_at = now(),
         log = log || jsonb_build_object('at', now(), 'by', public.my_name(), 'text', 'Cancelled')
   where id = p_task and cancelled_at is null;
end $fn$;

do $fn$
declare f text;
begin
  foreach f in array array['staff_task_mine(bigint)', 'staff_task_owner(bigint)', 'staff_task_todo(public.staff_tasks, uuid)', 'staff_task_create(text, text, date, jsonb, text, uuid[])', 'staff_task_update(bigint, text, text, date, jsonb)',
                           'staff_task_add(bigint, uuid[])', 'staff_task_reassign(bigint, uuid)', 'staff_task_remove(bigint)', 'staff_task_cancel(bigint)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public.staff_task_todo(public.staff_tasks, uuid) from authenticated;
end $fn$;

-- Check: should say 3 (the tasks table, the to-do link, and the files bucket).
select (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'staff_tasks')
     + (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'chat_todos' and column_name = 'task_id')
     + (select count(*) from storage.buckets where id = 'task-files') as tasks_ready;
