begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles must exist before applying this migration';
  end if;
  if to_regclass('public.hiring_jobs') is null then
    raise exception 'Apply campus_modules.sql before repairing hiring permissions';
  end if;
  if to_regclass('public.confessions') is null then
    raise exception 'Apply campus_modules.sql before repairing confession schema';
  end if;
  if to_regprocedure('public.contact_sharing_reason(text)') is null
     or to_regprocedure('public.reject_contact_sharing()') is null then
    raise exception 'Apply privacy_social_messaging.sql before repairing campus modules';
  end if;
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage must be enabled before applying this migration';
  end if;
end;
$$;

alter table public.profiles
  add column if not exists avatar_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-photos',
  'profile-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "Deny user media bucket access" on storage.objects;
create policy "Deny user media bucket access"
  on storage.objects as restrictive
  for all to public
  using (
    bucket_id not in ('campus-media', 'marketplace-images')
    or (
      bucket_id = 'profile-photos'
      and (storage.foldername(name))[1] = auth.uid()::text
    )
  )
  with check (
    bucket_id not in ('campus-media', 'marketplace-images')
    or (
      bucket_id = 'profile-photos'
      and (storage.foldername(name))[1] = auth.uid()::text
    )
  );

drop policy if exists "Members can upload own profile photos" on storage.objects;
create policy "Members can upload own profile photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Members can read own profile photos" on storage.objects;
create policy "Members can read own profile photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Members can update own profile photos" on storage.objects;
create policy "Members can update own profile photos"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Members can delete own profile photos" on storage.objects;
create policy "Members can delete own profile photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.validate_profile_avatar_path()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_old_url text;
  v_user_id uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    v_old_url := old.avatar_url;
  end if;
  if new.avatar_url is distinct from v_old_url
     and new.avatar_url is not null
     and (
       v_user_id is null
       or new.id <> v_user_id
       or new.avatar_url !~ (
         '^' || v_user_id::text ||
         '/avatars/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|gif)$'
       )
     ) then
    raise exception using
      errcode = '22023',
      message = 'Profile pictures must use your private profile photo storage path.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_reject_user_media on public.profiles;
drop trigger if exists profiles_validate_avatar_path on public.profiles;
create trigger profiles_validate_avatar_path
  before insert or update on public.profiles
  for each row execute function public.validate_profile_avatar_path();

create or replace function public.update_my_profile_avatar(p_avatar_path text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to update your profile picture.';
  end if;
  if p_avatar_path is not null
     and (
       split_part(p_avatar_path, '/', 1) <> v_user_id::text
       or split_part(p_avatar_path, '/', 2) <> 'avatars'
       or split_part(p_avatar_path, '/', 3) !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp|gif)$'
       or array_length(string_to_array(p_avatar_path, '/'), 1) <> 3
     ) then
    raise exception using errcode = '22023', message = 'Invalid private profile photo path.';
  end if;

  update public.profiles
  set avatar_url = p_avatar_path
  where id = v_user_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Your profile could not be found.';
  end if;
end;
$$;

revoke all on function public.update_my_profile_avatar(text) from public, anon;
grant execute on function public.update_my_profile_avatar(text) to authenticated;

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

grant usage on schema public to authenticated;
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

notify pgrst, 'reload schema';
commit;
