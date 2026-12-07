begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles must exist before applying campus_modules.sql';
  end if;
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'public.is_admin() must exist before applying campus_modules.sql';
  end if;
  if to_regprocedure('public.contact_sharing_reason(text)') is null
     or to_regprocedure('public.reject_contact_sharing()') is null then
    raise exception 'Apply privacy_social_messaging.sql before campus_modules.sql';
  end if;
end;
$$;

create table if not exists public.lost_found_items (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  sector text not null check (sector in ('lost', 'found')),
  title text not null check (length(btrim(title)) between 2 and 120),
  location text not null check (length(btrim(location)) between 2 and 160),
  details text not null default '' check (length(details) <= 1200),
  collection_status text not null default 'not_requested'
    check (collection_status in ('not_requested', 'requested', 'admin_confirmed', 'collected')),
  collection_requested_by uuid references auth.users(id) on delete set null,
  collection_requested_at timestamptz,
  admin_confirmed_by uuid references auth.users(id) on delete set null,
  admin_confirmed_at timestamptz,
  collected_by uuid references auth.users(id) on delete set null,
  collected_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists lost_found_items_sector_created_idx
  on public.lost_found_items (sector, created_at desc);
create index if not exists lost_found_items_collection_status_idx
  on public.lost_found_items (collection_status, created_at);

alter table public.lost_found_items enable row level security;
revoke all on public.lost_found_items from public, anon, authenticated;
grant select (id, sector, title, location, details, collection_status, created_at)
  on public.lost_found_items to authenticated;
grant insert (created_by, sector, title, location, details)
  on public.lost_found_items to authenticated;
grant delete on public.lost_found_items to authenticated;
drop policy if exists "Members can view lost and found items" on public.lost_found_items;
create policy "Members can view lost and found items"
  on public.lost_found_items for select to authenticated using (true);
drop policy if exists "Members can post lost and found items" on public.lost_found_items;
create policy "Members can post lost and found items"
  on public.lost_found_items for insert to authenticated
  with check (created_by = auth.uid());
drop policy if exists "Authors can remove unrequested items" on public.lost_found_items;
create policy "Authors can remove unrequested items"
  on public.lost_found_items for delete to authenticated
  using (created_by = auth.uid() and collection_status = 'not_requested');

drop trigger if exists lost_found_items_reject_contact_sharing on public.lost_found_items;
create trigger lost_found_items_reject_contact_sharing
  before insert or update on public.lost_found_items
  for each row execute function public.reject_contact_sharing('title', 'location', 'details');

create or replace function public.request_lost_found_collection(p_item_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to request Admin collection.';
  end if;

  select item.collection_status into v_status
  from public.lost_found_items item
  where item.id = p_item_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This Lost & Found post could not be found.';
  end if;
  if v_status = 'not_requested' then
    update public.lost_found_items
    set collection_status = 'requested',
        collection_requested_by = v_user_id,
        collection_requested_at = now()
    where id = p_item_id;
    return 'requested';
  end if;
  return v_status;
end;
$$;

create or replace function public.admin_update_lost_found_collection(
  p_item_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current_status text;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Only Admin can update collection status.';
  end if;
  if p_status is null or p_status not in ('admin_confirmed', 'collected') then
    raise exception using errcode = '22023', message = 'Invalid collection status.';
  end if;

  select item.collection_status into v_current_status
  from public.lost_found_items item
  where item.id = p_item_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This Lost & Found post could not be found.';
  end if;
  if not (
    (v_current_status = 'requested' and p_status = 'admin_confirmed')
    or (v_current_status = 'admin_confirmed' and p_status = 'collected')
  ) then
    raise exception using errcode = '22023', message = 'Collection status can only move through the Admin workflow.';
  end if;

  update public.lost_found_items
  set collection_status = p_status,
      admin_confirmed_by = case when p_status = 'admin_confirmed' then auth.uid() else admin_confirmed_by end,
      admin_confirmed_at = case when p_status = 'admin_confirmed' then now() else admin_confirmed_at end,
      collected_by = case when p_status = 'collected' then auth.uid() else collected_by end,
      collected_at = case when p_status = 'collected' then now() else collected_at end
  where id = p_item_id;
end;
$$;

revoke all on function public.request_lost_found_collection(uuid) from public, anon;
revoke all on function public.admin_update_lost_found_collection(uuid, text) from public, anon;
grant execute on function public.request_lost_found_collection(uuid) to authenticated;
grant execute on function public.admin_update_lost_found_collection(uuid, text) to authenticated;

create or replace function public.admin_list_lost_found_collection_requests()
returns table (
  item_id uuid,
  sector text,
  title text,
  location text,
  details text,
  collection_status text,
  requested_at timestamptz,
  requester_user_code text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Only Admin can view collection requests.';
  end if;

  return query
  select item.id,
         item.sector,
         item.title,
         item.location,
         item.details,
         item.collection_status,
         item.collection_requested_at,
         profile.user_code
  from public.lost_found_items item
  left join public.profiles profile on profile.id = item.collection_requested_by
  where item.collection_status in ('requested', 'admin_confirmed')
  order by item.collection_requested_at asc;
end;
$$;

revoke all on function public.admin_list_lost_found_collection_requests() from public, anon;
grant execute on function public.admin_list_lost_found_collection_requests() to authenticated;

create table if not exists public.confessions (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default now()
);

do $$
declare
  v_has_message boolean;
  v_legacy_column text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'confessions'
      and column_name = 'message'
  ) into v_has_message;

  select column_name into v_legacy_column
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'confessions'
    and column_name in ('confession', 'confession_text', 'content', 'body')
  order by case column_name
    when 'confession' then 1
    when 'confession_text' then 2
    when 'content' then 3
    else 4
  end
  limit 1;

  if not v_has_message and v_legacy_column is not null then
    execute format(
      'alter table public.confessions rename column %I to message',
      v_legacy_column
    );
    v_has_message := true;
  elsif not v_has_message then
    alter table public.confessions add column message text;
  elsif v_legacy_column is not null then
    execute format(
      'update public.confessions c
       set message = coalesce(nullif(btrim(c.message), ''''),
                              nullif(btrim(to_jsonb(c)->>%L), ''''))
       where c.message is null or btrim(c.message) = ''''',
      v_legacy_column
    );
  end if;

  if exists (select 1 from public.confessions where message is null) then
    raise exception 'Confessions contain rows without message text; review the legacy text column before continuing.';
  end if;

  alter table public.confessions alter column message set not null;
end;
$$;

alter table public.confessions enable row level security;
revoke all on public.confessions from public, anon, authenticated;
grant select (id, message, created_at) on public.confessions to authenticated;
grant insert (message) on public.confessions to authenticated;
drop policy if exists "Members can read anonymous confessions" on public.confessions;
create policy "Members can read anonymous confessions"
  on public.confessions for select to authenticated using (true);
drop policy if exists "Members can submit anonymous confessions" on public.confessions;
create policy "Members can submit anonymous confessions"
  on public.confessions for insert to authenticated
  with check (auth.uid() is not null);
drop trigger if exists confessions_reject_contact_sharing on public.confessions;
create trigger confessions_reject_contact_sharing
  before insert or update on public.confessions
  for each row execute function public.reject_contact_sharing('message');

create table if not exists public.hiring_jobs (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  role_title text not null check (length(btrim(role_title)) between 2 and 120),
  organization text not null check (length(btrim(organization)) between 2 and 120),
  pay_rate text not null check (length(btrim(pay_rate)) between 1 and 80),
  description text not null check (length(btrim(description)) between 10 and 3000),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists hiring_jobs_status_created_idx
  on public.hiring_jobs (status, created_at desc);

alter table public.hiring_jobs enable row level security;
revoke all on public.hiring_jobs from public, anon, authenticated;
grant select (id, role_title, organization, pay_rate, description, status, created_at)
  on public.hiring_jobs to authenticated;
grant insert (created_by, role_title, organization, pay_rate, description)
  on public.hiring_jobs to authenticated;
drop policy if exists "Members can view open hiring jobs" on public.hiring_jobs;
create policy "Members can view open hiring jobs"
  on public.hiring_jobs for select to authenticated
  using (status = 'open' or created_by = auth.uid() or public.is_admin());
drop policy if exists "Members can post their own hiring jobs" on public.hiring_jobs;
create policy "Members can post their own hiring jobs"
  on public.hiring_jobs for insert to authenticated
  with check (created_by = auth.uid());
drop policy if exists "Owners and Admin can update hiring jobs" on public.hiring_jobs;
create policy "Owners and Admin can update hiring jobs"
  on public.hiring_jobs for update to authenticated
  using (created_by = auth.uid() or public.is_admin())
  with check (created_by = auth.uid() or public.is_admin());
drop policy if exists "Owners and Admin can delete hiring jobs" on public.hiring_jobs;
create policy "Owners and Admin can delete hiring jobs"
  on public.hiring_jobs for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());
drop trigger if exists hiring_jobs_reject_contact_sharing on public.hiring_jobs;
create trigger hiring_jobs_reject_contact_sharing
  before insert or update on public.hiring_jobs
  for each row execute function public.reject_contact_sharing(
    'role_title', 'organization', 'pay_rate', 'description'
  );

create table if not exists public.hiring_clearance_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hiring_jobs(id) on delete cascade,
  applicant_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  unique (job_id, applicant_id)
);

create index if not exists hiring_clearance_requests_status_idx
  on public.hiring_clearance_requests (status, requested_at);

alter table public.hiring_clearance_requests enable row level security;
revoke all on public.hiring_clearance_requests from public, anon, authenticated;
grant select (id, job_id, applicant_id, status, requested_at)
  on public.hiring_clearance_requests to authenticated;
drop policy if exists "Applicants and Admin can view clearance requests"
  on public.hiring_clearance_requests;
create policy "Applicants and Admin can view clearance requests"
  on public.hiring_clearance_requests for select to authenticated
  using (applicant_id = auth.uid() or public.is_admin());

create table if not exists public.hiring_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.hiring_jobs(id) on delete cascade,
  applicant_id uuid not null references auth.users(id) on delete cascade,
  application_text text not null check (length(btrim(application_text)) between 1 and 2000),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (job_id, applicant_id)
);

alter table public.hiring_applications enable row level security;
revoke all on public.hiring_applications from public, anon, authenticated;
grant select (id, job_id, applicant_id, application_text, status, created_at)
  on public.hiring_applications to authenticated;
drop policy if exists "Applicants, hiring owners, and Admin can view applications"
  on public.hiring_applications;
create policy "Applicants, hiring owners, and Admin can view applications"
  on public.hiring_applications for select to authenticated
  using (
    applicant_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.hiring_jobs job
      where job.id = hiring_applications.job_id and job.created_by = auth.uid()
    )
  );
drop trigger if exists hiring_applications_reject_contact_sharing on public.hiring_applications;
create trigger hiring_applications_reject_contact_sharing
  before insert or update on public.hiring_applications
  for each row execute function public.reject_contact_sharing('application_text');

create or replace function public.request_hiring_clearance(p_job_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_job public.hiring_jobs%rowtype;
  v_status text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to request Admin clearance.';
  end if;

  select * into v_job
  from public.hiring_jobs
  where id = p_job_id and status = 'open';
  if not found then
    raise exception using errcode = 'P0002', message = 'This job opening is not available.';
  end if;
  if v_job.created_by = v_user_id then
    raise exception using errcode = '22023', message = 'You cannot apply to your own job opening.';
  end if;

  insert into public.hiring_clearance_requests (job_id, applicant_id)
  values (p_job_id, v_user_id)
  on conflict (job_id, applicant_id) do nothing;

  select request.status into v_status
  from public.hiring_clearance_requests request
  where request.job_id = p_job_id and request.applicant_id = v_user_id;
  return v_status;
end;
$$;

create or replace function public.admin_review_hiring_clearance(
  p_request_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Only Admin can review clearance requests.';
  end if;
  if p_decision is null or p_decision not in ('approved', 'denied') then
    raise exception using errcode = '22023', message = 'Choose an approved or denied decision.';
  end if;

  update public.hiring_clearance_requests
  set status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now()
  where id = p_request_id and status = 'pending';
  if not found then
    raise exception using errcode = 'P0002', message = 'This pending clearance request could not be found.';
  end if;
end;
$$;

create or replace function public.submit_hiring_application(
  p_job_id uuid,
  p_application_text text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_job public.hiring_jobs%rowtype;
  v_application_id uuid;
  v_reason text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to apply for this job.';
  end if;
  if length(btrim(coalesce(p_application_text, ''))) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'Application notes must be 1 to 2000 characters.';
  end if;

  select * into v_job
  from public.hiring_jobs
  where id = p_job_id and status = 'open';
  if not found then
    raise exception using errcode = 'P0002', message = 'This job opening is not available.';
  end if;
  if v_job.created_by = v_user_id then
    raise exception using errcode = '22023', message = 'You cannot apply to your own job opening.';
  end if;
  if not exists (
    select 1 from public.hiring_clearance_requests request
    where request.job_id = p_job_id
      and request.applicant_id = v_user_id
      and request.status = 'approved'
  ) then
    raise exception using errcode = '42501', message = 'Request and receive Admin clearance before applying.';
  end if;

  v_reason := public.contact_sharing_reason(p_application_text);
  if v_reason is not null then
    insert into public.contact_moderation_events (user_id, surface, reason_code)
    values (v_user_id, 'hiring_application', v_reason);
    raise exception using errcode = '22023', message = 'Contact details, links, and social handles are prohibited.';
  end if;

  insert into public.hiring_applications (job_id, applicant_id, application_text)
  values (p_job_id, v_user_id, btrim(p_application_text))
  returning id into v_application_id;
  return v_application_id;
exception
  when unique_violation then
    raise exception using errcode = '23505', message = 'You have already applied to this job opening.';
end;
$$;

revoke all on function public.request_hiring_clearance(uuid) from public, anon;
revoke all on function public.admin_review_hiring_clearance(uuid, text) from public, anon;
revoke all on function public.submit_hiring_application(uuid, text) from public, anon;

create or replace function public.get_my_hiring_job_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select job.id
  from public.hiring_jobs job
  where job.created_by = auth.uid();
$$;

revoke all on function public.get_my_hiring_job_ids() from public, anon;
grant execute on function public.request_hiring_clearance(uuid) to authenticated;
grant execute on function public.admin_review_hiring_clearance(uuid, text) to authenticated;
grant execute on function public.submit_hiring_application(uuid, text) to authenticated;
grant execute on function public.get_my_hiring_job_ids() to authenticated;

create table if not exists public.trending_movies (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  image_path text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists trending_movies_created_idx
  on public.trending_movies (created_at desc);

alter table public.trending_movies enable row level security;
revoke all on public.trending_movies from public, anon, authenticated;
grant select (id, title, created_at) on public.trending_movies to authenticated;
drop policy if exists "Members can view trending movies" on public.trending_movies;
create policy "Members can view trending movies"
  on public.trending_movies for select to authenticated using (true);

create or replace function public.record_campus_module_moderation_event(
  p_user_id uuid,
  p_surface text,
  p_reason_code text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Only the trusted moderation service may record this event.';
  end if;
  if p_user_id is null
     or p_surface is null
     or p_surface not in ('trending_movie_title', 'trending_movie_image')
     or p_reason_code is null
     or p_reason_code not in ('email', 'link_or_domain', 'phone_number', 'social_handle', 'coded_text') then
    raise exception using errcode = '22023', message = 'Invalid moderation event.';
  end if;

  insert into public.contact_moderation_events (user_id, surface, reason_code)
  values (p_user_id, p_surface, p_reason_code);
end;
$$;

create or replace function public.create_trending_movie_from_server(
  p_creator_id uuid,
  p_title text,
  p_image_path text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_movie_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Movie images must be submitted through the trusted moderation service.';
  end if;
  if p_creator_id is null
     or length(btrim(coalesce(p_title, ''))) not between 1 and 120
     or p_image_path is null
     or p_image_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$' then
    raise exception using errcode = '22023', message = 'Invalid trending movie submission.';
  end if;
  if public.contact_sharing_reason(p_title) is not null then
    raise exception using errcode = '22023', message = 'Contact details, links, and social handles are prohibited.';
  end if;

  insert into public.trending_movies (created_by, title, image_path)
  values (p_creator_id, btrim(p_title), p_image_path)
  returning id into v_movie_id;
  return v_movie_id;
end;
$$;

revoke all on function public.record_campus_module_moderation_event(uuid, text, text) from public, anon, authenticated;
revoke all on function public.create_trending_movie_from_server(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_campus_module_moderation_event(uuid, text, text) to service_role;
grant execute on function public.create_trending_movie_from_server(uuid, text, text) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trending-movies',
  'trending-movies',
  false,
  5242880,
  array['image/jpeg']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg'];

drop policy if exists "Deny direct trending movie media access" on storage.objects;
create policy "Deny direct trending movie media access"
  on storage.objects as restrictive
  for all to public
  using (bucket_id <> 'trending-movies')
  with check (bucket_id <> 'trending-movies');

notify pgrst, 'reload schema';
commit;
