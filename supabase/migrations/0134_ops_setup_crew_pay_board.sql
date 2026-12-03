-- 0134  AMBIT-OPS: rig and installer setup, installer pay, piece-rate splits, completion photos,
--       material alerts, and the private beta community board.
--   * Rigs: truck number, rig type (foam / fiberglass-cellulose-batt / other), body (box truck, truck and
--     trailer, van, other), the machines on it (proportioners or blowing machines), and blow-in bags a day.
--   * Installers (ops_crew): email, title, blow-in bags and batt sq ft a day. Their pay lives in its own
--     table (ops_crew_pay) so crew members can only ever read their own.
--   * A trip's piece-rate pay is split between its piece-rate installers by percent (ops_trip_crew.pay_pct).
--   * A crew can't close a job until at least 5 completion ("after") photos are on the work order.
--   * Material used on a job vs. the job's estimate: alerts at 50, 75, 90, 95, 99 and 100 percent.
--   * The beta community board: posts, comments, likes and pictures, for beta owners/office and AMBIT.
-- Safe to run more than once. ASCII only.

-- ---------------------------------------------------------------- rigs
alter table public.ops_rigs add column if not exists truck_number text;
alter table public.ops_rigs add column if not exists rig_type text not null default 'foam';
alter table public.ops_rigs add column if not exists body text;
alter table public.ops_rigs add column if not exists body_note text;
alter table public.ops_rigs add column if not exists machines jsonb not null default '[]'::jsonb;
alter table public.ops_rigs add column if not exists bags_day numeric(8,2);
do $fn$ begin
  alter table public.ops_rigs add constraint ops_rigs_type_check check (rig_type in ('foam', 'fiber', 'other'));
exception when duplicate_object then null; end $fn$;
-- Rigs from before this update that only blow or batt are fiber rigs, not foam.
update public.ops_rigs set rig_type = 'fiber'
 where rig_type = 'foam' and truck_number is null
   and not (does && array['foam_oc', 'foam_cc', 'foam_roof']) and (does && array['blown', 'batt']);
do $fn$ begin
  alter table public.ops_rigs add constraint ops_rigs_body_check check (body is null or body in ('box_truck', 'truck_trailer', 'van', 'other'));
exception when duplicate_object then null; end $fn$;

-- ---------------------------------------------------------------- installers
alter table public.ops_crew add column if not exists email text;
alter table public.ops_crew add column if not exists title text;
alter table public.ops_crew add column if not exists bags_day numeric(8,2);
alter table public.ops_crew add column if not exists batt_sqft_day numeric(10,0);

create table if not exists public.ops_crew_pay (
  crew_id      uuid primary key references public.ops_crew(id) on delete cascade,
  company_id   uuid not null references public.companies(id) on delete cascade,
  pay_type     text not null default 'hourly',
  hourly_rate  numeric(8,2),
  pay_note     text,
  rates        jsonb not null default '[]'::jsonb,
  updated_at   timestamptz not null default now()
);
do $fn$ begin
  alter table public.ops_crew_pay add constraint ops_crew_pay_type_check check (pay_type in ('hourly', 'piece', 'psf', 'per_set', 'other'));
exception when duplicate_object then null; end $fn$;
create index if not exists ops_crew_pay_company_idx on public.ops_crew_pay(company_id);
alter table public.ops_crew_pay enable row level security;
-- The owner, office, accounting and the scheduler (who splits piece pay) see everyone's; a crew member only their own.
drop policy if exists ops_crew_pay_read on public.ops_crew_pay;
create policy ops_crew_pay_read on public.ops_crew_pay for select to authenticated
  using (company_id = public.ops_company() and (
    public.ops_is('owner', 'office', 'accounting', 'dispatcher')
    or exists (select 1 from public.ops_crew c where c.id = crew_id and c.profile_id = auth.uid())));
drop policy if exists ops_crew_pay_write on public.ops_crew_pay;
create policy ops_crew_pay_write on public.ops_crew_pay for all to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting'))
  with check (company_id = public.ops_company() and public.ops_is('owner', 'office', 'accounting')
              and crew_id in (select c.id from public.ops_crew c where c.company_id = public.ops_company()));

-- An installer added by email gets matched to their login when they sign up (no second crew row).
create or replace function public.ops_crew_sync() returns int
language plpgsql security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); n int;
begin
  if not public.ops_is('owner', 'office', 'dispatcher') then return 0; end if;
  update public.ops_crew c set profile_id = p.id
    from public.profiles p
   where c.company_id = co and c.profile_id is null and c.email is not null
     and p.company_id = co and p.role = 'customer' and p.status = 'active' and p.ops_role is not null
     and lower(p.email) = lower(c.email)
     and not exists (select 1 from public.ops_crew x where x.company_id = co and x.profile_id = p.id);
  insert into public.ops_crew (company_id, profile_id, name, phone, email)
  select co, p.id, coalesce(nullif(trim(p.full_name), ''), split_part(p.email, '@', 1)), p.phone, p.email
    from public.profiles p
   where p.company_id = co and p.role = 'customer' and p.status = 'active' and p.ops_role in ('crew_lead', 'crew', 'sub')
     and not exists (select 1 from public.ops_crew c where c.company_id = co and c.profile_id = p.id);
  get diagnostics n = row_count;
  return n;
end $fn$;
revoke all on function public.ops_crew_sync() from public, anon;
grant execute on function public.ops_crew_sync() to authenticated;

-- ---------------------------------------------------------------- piece-rate split on a trip
alter table public.ops_trip_crew add column if not exists pay_pct numeric(5,2);

create or replace function public.ops_trip_pay_split(p_trip uuid, p_split jsonb) returns void
language plpgsql security definer set search_path = public as $fn$
declare co uuid := public.ops_company(); k text; v numeric;
begin
  if not public.ops_is('owner', 'office', 'dispatcher') then raise exception 'Only the office or the scheduler can split pay.'; end if;
  if not exists (select 1 from public.ops_trips where id = p_trip and company_id = co) then raise exception 'That trip isn''t in your workspace.'; end if;
  update public.ops_trip_crew set pay_pct = null where trip_id = p_trip;
  for k, v in select key, nullif(value #>> '{}', '')::numeric from jsonb_each(coalesce(p_split, '{}'::jsonb)) loop
    if v is not null and (v < 0 or v > 100) then raise exception 'A split has to be between 0 and 100 percent.'; end if;
    update public.ops_trip_crew set pay_pct = v where trip_id = p_trip and crew_id = k::uuid;
  end loop;
end $fn$;
revoke all on function public.ops_trip_pay_split(uuid, jsonb) from public, anon;
grant execute on function public.ops_trip_pay_split(uuid, jsonb) to authenticated;

-- Who on a trip is paid by the piece (not their rates) and the split, so an installer's own share comes out
-- right even though they can't read anyone else's pay. The office and the trip's own crew only.
create or replace function public.ops_trip_piece_crew(p_trip uuid)
returns table (crew_id uuid, name text, piece boolean, pay_pct numeric)
language sql stable security definer set search_path = public as $fn$
  select tc.crew_id, c.name, coalesce(p.pay_type, 'hourly') <> 'hourly', tc.pay_pct
    from public.ops_trip_crew tc
    join public.ops_trips t on t.id = tc.trip_id
    join public.ops_crew c on c.id = tc.crew_id
    left join public.ops_crew_pay p on p.crew_id = tc.crew_id
   where tc.trip_id = p_trip
     and t.company_id = public.ops_company()
     and (public.ops_is('owner', 'office', 'dispatcher', 'accounting')
          or exists (select 1 from public.ops_trip_crew m join public.ops_crew mc on mc.id = m.crew_id
                      where m.trip_id = p_trip and mc.profile_id = auth.uid()))
   order by c.name;
$fn$;
revoke all on function public.ops_trip_piece_crew(uuid) from public, anon;
grant execute on function public.ops_trip_piece_crew(uuid) to authenticated;

-- The trip's work for piece pay (no prices): the installer's phone can't read the job's lines directly.
create or replace function public.ops_trip_work(p_trip uuid) returns jsonb
language sql stable security definer set search_path = public as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'kind', l.kind, 'name', l.name, 'sqft', l.sqft, 'measure', l.measure, 'lf', l.lf, 'height_ft', l.height_ft,
           'depth_in', l.depth_in, 'r_value', l.r_value, 'units', l.units, 'unit', l.unit, 'bf', l.bf, 'hours', l.hours, 'framing', l.framing)), '[]'::jsonb)
    from public.ops_job_lines l
    join public.ops_trips t on t.id = l.trip_id
   where l.trip_id = p_trip
     and t.company_id = public.ops_company()
     and (public.ops_is('owner', 'office', 'dispatcher', 'accounting')
          or exists (select 1 from public.ops_trip_crew m join public.ops_crew mc on mc.id = m.crew_id
                      where m.trip_id = p_trip and mc.profile_id = auth.uid()));
$fn$;
revoke all on function public.ops_trip_work(uuid) from public, anon;
grant execute on function public.ops_trip_work(uuid) to authenticated;

-- ---------------------------------------------------------------- 5 completion photos to close a job
create or replace function public.ops_wo_photo_rule() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare n int;
begin
  if new.status = 'done' and old.status = 'open' and not public.ops_is('owner', 'office', 'dispatcher') then
    select count(*) into n from public.ops_wo_photos where wo_id = new.id and kind = 'after' and not deleted;
    if n < 5 then
      raise exception 'Take at least 5 completion photos (the job cleaned up and finished) before you close it. % of 5 so far.', n;
    end if;
  end if;
  return new;
end $fn$;
drop trigger if exists ops_wo_photo_rule on public.ops_work_orders;
create trigger ops_wo_photo_rule before update of status on public.ops_work_orders
  for each row execute function public.ops_wo_photo_rule();

-- ---------------------------------------------------------------- material alerts
alter table public.ops_jobs add column if not exists material_alerted jsonb not null default '{}'::jsonb;

create table if not exists public.ops_alerts (
  id          bigserial primary key,
  company_id  uuid not null references public.companies(id) on delete cascade,
  job_id      uuid references public.ops_jobs(id) on delete cascade,
  kind        text not null default 'material',
  level       int,
  title       text not null,
  body        text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  seen_at     timestamptz
);
create index if not exists ops_alerts_company_idx on public.ops_alerts(company_id, created_at desc);
alter table public.ops_alerts enable row level security;
drop policy if exists ops_alerts_read on public.ops_alerts;
create policy ops_alerts_read on public.ops_alerts for select to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher', 'accounting'));
drop policy if exists ops_alerts_seen on public.ops_alerts;
create policy ops_alerts_seen on public.ops_alerts for update to authenticated
  using (company_id = public.ops_company() and public.ops_is('owner', 'office', 'dispatcher', 'accounting'))
  with check (company_id = public.ops_company());

-- After the crew logs material: how much of the job's estimate is used, by kind (sets of open cell, closed
-- cell, roofing foam; bags of blown-in). Each level alerts once per job and kind.
create or replace function public.ops_material_watch() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare
  jid     uuid;
  jb      public.ops_jobs;
  est     numeric;
  used    numeric;
  pct     numeric;
  lvl     int;
  last    int;
  label   text;
  unitw   text;
begin
  if new.kind not in ('foam_oc', 'foam_cc', 'foam_roof', 'blown') then return null; end if;
  select w.job_id into jid from public.ops_work_orders w where w.id = new.wo_id;
  if jid is null then return null; end if;
  select * into jb from public.ops_jobs where id = jid;
  select coalesce(sum(l.units), 0) into est from public.ops_job_lines l where l.job_id = jid and l.kind = new.kind;
  if est <= 0 then return null; end if;
  select coalesce(sum(m.qty), 0) into used
    from public.ops_wo_materials m join public.ops_work_orders w on w.id = m.wo_id
   where w.job_id = jid and m.kind = new.kind and not m.deleted;
  pct := used / est * 100;
  last := coalesce((jb.material_alerted ->> new.kind)::int, 0);
  select max(x) into lvl from unnest(array[50, 75, 90, 95, 99, 100]) x where x <= pct and x > last;
  if lvl is null then return null; end if;
  label := case new.kind when 'foam_oc' then 'open cell' when 'foam_cc' then 'closed cell' when 'foam_roof' then 'roofing foam' else 'blown-in' end;
  unitw := case when new.kind = 'blown' then 'bags' else 'sets' end;
  insert into public.ops_alerts (company_id, job_id, kind, level, title, body)
  values (jb.company_id, jid, 'material', lvl,
          format('Job #%s: %s%% of the %s used', jb.number, lvl, label),
          format('%s of %s %s estimated (%s%%). %s', round(used, 2), round(est, 2), unitw, round(pct), coalesce(jb.title, '')));
  update public.ops_jobs set material_alerted = material_alerted || jsonb_build_object(new.kind, lvl) where id = jid;
  return null;
end $fn$;
drop trigger if exists ops_material_watch on public.ops_wo_materials;
create trigger ops_material_watch after insert or update on public.ops_wo_materials
  for each row execute function public.ops_material_watch();

-- ---------------------------------------------------------------- beta community board
create table if not exists public.ops_board_posts (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid references public.companies(id) on delete cascade,  -- null: AMBIT
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null,
  author_org    text,
  kind          text not null default 'general',
  body          text not null,
  images        text[] not null default '{}',
  pinned        boolean not null default false,
  deleted       boolean not null default false,
  created_at    timestamptz not null default now(),
  edited_at     timestamptz
);
do $fn$ begin
  alter table public.ops_board_posts add constraint ops_board_posts_kind_check check (kind in ('idea', 'kpi', 'question', 'bug', 'win', 'general'));
exception when duplicate_object then null; end $fn$;
create index if not exists ops_board_posts_idx on public.ops_board_posts(created_at desc);
alter table public.ops_board_posts add column if not exists kpi jsonb;   -- a shared number: {label, value, note}

-- Only AMBIT pins posts; nobody moves a post to another company or author.
create or replace function public.ops_board_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  new.company_id := old.company_id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if not public.is_employee() then new.pinned := old.pinned; end if;
  return new;
end $fn$;
drop trigger if exists ops_board_guard on public.ops_board_posts;
create trigger ops_board_guard before update on public.ops_board_posts
  for each row execute function public.ops_board_guard();

create table if not exists public.ops_board_comments (
  id            uuid primary key default gen_random_uuid(),
  post_id       uuid not null references public.ops_board_posts(id) on delete cascade,
  company_id    uuid references public.companies(id) on delete cascade,
  author_id     uuid references public.profiles(id) on delete set null,
  author_name   text not null,
  author_org    text,
  body          text not null,
  deleted       boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists ops_board_comments_idx on public.ops_board_comments(post_id, created_at);

create table if not exists public.ops_board_likes (
  post_id     uuid not null references public.ops_board_posts(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Who's on the board: AMBIT staff, and the owner and office of a private beta workspace.
create or replace function public.ops_board_ok() returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_employee()
      or (public.ops_is('owner', 'office')
          and exists (select 1 from public.companies c where c.id = public.ops_company() and c.ops_beta))
$fn$;
revoke all on function public.ops_board_ok() from public, anon;
grant execute on function public.ops_board_ok() to authenticated;

alter table public.ops_board_posts enable row level security;
alter table public.ops_board_comments enable row level security;
alter table public.ops_board_likes enable row level security;
drop policy if exists ops_board_posts_read on public.ops_board_posts;
create policy ops_board_posts_read on public.ops_board_posts for select to authenticated using (public.ops_board_ok());
drop policy if exists ops_board_posts_add on public.ops_board_posts;
create policy ops_board_posts_add on public.ops_board_posts for insert to authenticated
  with check (public.ops_board_ok() and author_id = auth.uid()
              and (company_id is null and public.is_employee() or company_id = public.ops_company()));
drop policy if exists ops_board_posts_change on public.ops_board_posts;
create policy ops_board_posts_change on public.ops_board_posts for update to authenticated
  using (public.ops_board_ok() and (author_id = auth.uid() or public.is_employee()))
  with check (public.ops_board_ok());
drop policy if exists ops_board_comments_read on public.ops_board_comments;
create policy ops_board_comments_read on public.ops_board_comments for select to authenticated using (public.ops_board_ok());
drop policy if exists ops_board_comments_add on public.ops_board_comments;
create policy ops_board_comments_add on public.ops_board_comments for insert to authenticated
  with check (public.ops_board_ok() and author_id = auth.uid()
              and (company_id is null and public.is_employee() or company_id = public.ops_company()));
drop policy if exists ops_board_comments_change on public.ops_board_comments;
create policy ops_board_comments_change on public.ops_board_comments for update to authenticated
  using (public.ops_board_ok() and (author_id = auth.uid() or public.is_employee()))
  with check (public.ops_board_ok());
drop policy if exists ops_board_likes_read on public.ops_board_likes;
create policy ops_board_likes_read on public.ops_board_likes for select to authenticated using (public.ops_board_ok());
drop policy if exists ops_board_likes_mine on public.ops_board_likes;
create policy ops_board_likes_mine on public.ops_board_likes for all to authenticated
  using (public.ops_board_ok() and user_id = auth.uid()) with check (public.ops_board_ok() and user_id = auth.uid());

-- Pictures on the board: private, shown with short-lived links.
insert into storage.buckets (id, name, public) values ('ops-board', 'ops-board', false) on conflict (id) do nothing;
drop policy if exists ops_board_files_read on storage.objects;
create policy ops_board_files_read on storage.objects for select to authenticated
  using (bucket_id = 'ops-board' and public.ops_board_ok());
drop policy if exists ops_board_files_add on storage.objects;
create policy ops_board_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'ops-board' and public.ops_board_ok() and (storage.foldername(name))[1] = auth.uid()::text);

select 'AMBIT-OPS setup, crew pay and community board ready' as status;
