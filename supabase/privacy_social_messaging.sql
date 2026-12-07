begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles must exist before applying privacy_social_messaging.sql';
  end if;
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'public.is_admin() must exist before applying privacy_social_messaging.sql';
  end if;
end;
$$;

create or replace function public.contact_sharing_reason(p_text text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_text text;
  v_compact text;
  v_leet text;
  v_digits text;
begin
  v_text := lower(translate(
    coalesce(p_text, ''),
    chr(173) || chr(8203) || chr(8204) || chr(8205) || chr(65279),
    ''
  ));
  v_text := regexp_replace(v_text, '\m(at|arroba)\M', '@', 'gi');
  v_text := regexp_replace(v_text, '\m(dot|period)\M', '.', 'gi');
  v_compact := regexp_replace(v_text, '[^a-z0-9@+./]', '', 'g');
  v_leet := translate(v_compact, '013457', 'oieast');
  v_digits := regexp_replace(v_text, '[^0-9]', '', 'g');

  if v_text ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
    return 'email';
  end if;
  if v_text ~ '(https?://|www\.)'
     or v_text ~ '([a-z0-9-]+\.)+(com|org|net|ke|co\.ke|me|io|app|dev)(/|[^a-z]|$)'
     or v_compact ~ '(gmail|yahoo|outlook|hotmail|icloud|protonmail)dot(com|net|org|ke|co\.ke)' then
    return 'link_or_domain';
  end if;
  if length(v_digits) >= 7 then
    return 'phone_number';
  end if;
  if v_text ~ '@[a-z0-9_.-]{2,}'
     or v_compact ~ '(whatsapp|telegram|instagram|insta|snapchat|tiktok|twitter|discord|facebook|signal|wechat|wa\.me|t\.me)'
     or v_leet ~ '(whatsapp|telegram|instagram|insta|snapchat|tiktok|twitter|discord|facebook|signal|wechat)' then
    return 'social_handle';
  end if;
  if (
       v_text ~ '(^|[^a-z0-9])[a-z0-9+/]{20,}={0,2}([^a-z0-9]|$)'
       and v_text ~ '[0-9+/=]'
     )
     or v_text ~ '(^|[^a-f0-9])[a-f0-9]{16,}([^a-f0-9]|$)' then
    return 'coded_text';
  end if;
  return null;
end;
$$;

create table if not exists public.contact_moderation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  surface text not null,
  reason_code text not null,
  created_at timestamptz not null default now()
);

alter table public.contact_moderation_events enable row level security;
revoke all on public.contact_moderation_events from public, anon, authenticated;
grant select on public.contact_moderation_events to authenticated;
drop policy if exists "Admins can view contact moderation metadata"
  on public.contact_moderation_events;
create policy "Admins can view contact moderation metadata"
  on public.contact_moderation_events for select
  to authenticated
  using (public.is_admin());

create or replace function public.validate_user_text(p_surface text, p_text text)
returns table (allowed boolean, reason_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to submit content.';
  end if;
  if p_surface is null or p_surface not in (
    'profile', 'post', 'comment', 'umalaya_listing', 'umalaya_message',
    'event', 'marketplace', 'introduction', 'safety_report'
  ) then
    raise exception using errcode = '22023', message = 'Unknown content surface.';
  end if;

  v_reason := public.contact_sharing_reason(p_text);
  if v_reason is not null then
    insert into public.contact_moderation_events (user_id, surface, reason_code)
    values (v_user_id, p_surface, v_reason);
    return query select false, v_reason;
    return;
  end if;

  return query select true, null::text;
end;
$$;

create or replace function public.record_umalaya_image_moderation_event(
  p_user_id uuid,
  p_reason_code text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Only the trusted image moderation service may record this event.';
  end if;
  if p_user_id is null or p_reason_code is null or p_reason_code not in (
    'email', 'link_or_domain', 'phone_number', 'social_handle', 'coded_text'
  ) then
    raise exception using errcode = '22023', message = 'Invalid image moderation event.';
  end if;

  insert into public.contact_moderation_events (user_id, surface, reason_code)
  values (p_user_id, 'umalaya_image_ocr', p_reason_code);
end;
$$;

revoke all on function public.record_umalaya_image_moderation_event(uuid, text) from public, anon, authenticated;
grant execute on function public.record_umalaya_image_moderation_event(uuid, text) to service_role;

create or replace function public.reject_contact_sharing()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  i integer;
  v_text text;
  v_reason text;
begin
  if tg_nargs = 0 then
    return new;
  end if;
  for i in 0..tg_nargs - 1 loop
    v_text := to_jsonb(new) ->> tg_argv[i];
    v_reason := public.contact_sharing_reason(v_text);
    if v_reason is not null then
      raise exception using
        errcode = '22023',
        message = 'Sharing contact information or social handles is prohibited.',
        detail = v_reason;
    end if;
  end loop;
  return new;
end;
$$;

create or replace function public.reject_user_media()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_new_url text;
  v_old_url text;
begin
  v_new_url := to_jsonb(new) ->> tg_argv[0];
  if tg_op = 'UPDATE' then
    v_old_url := to_jsonb(old) ->> tg_argv[0];
  end if;
  if nullif(trim(v_new_url), '') is not null
     and (tg_op = 'INSERT' or v_old_url is distinct from v_new_url) then
    raise exception using
      errcode = '22023',
      message = 'User-uploaded images and attachments are disabled.';
  end if;
  return new;
end;
$$;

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

alter table public.profiles
  add column if not exists user_code text;

-- Temporarily bypass only the protected-field guard for the generated-ID backfill.
do $$
declare
  v_trigger record;
  v_trigger_names text[] := array[]::text[];
  v_trigger_modes text[] := array[]::text[];
  v_index integer;
begin
  for v_trigger in
    select tgname::text as trigger_name, tgenabled::text as trigger_mode
    from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgfoid = to_regprocedure('public.guard_profile_update()')
      and not tgisinternal
  loop
    if v_trigger.trigger_mode <> 'D' then
      v_trigger_names := array_append(v_trigger_names, v_trigger.trigger_name);
      v_trigger_modes := array_append(v_trigger_modes, v_trigger.trigger_mode);
      execute format(
        'alter table public.profiles disable trigger %I',
        v_trigger.trigger_name
      );
    end if;
  end loop;

  update public.profiles
  set user_code = 'KYU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  where user_code is null or btrim(user_code) = '';

  update public.profiles
  set user_code = upper(btrim(user_code))
  where user_code ~* '^KYU-[A-F0-9]{12}$'
    and user_code is distinct from upper(btrim(user_code));

  update public.profiles
  set user_code = 'KYU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  where user_code !~* '^KYU-[A-F0-9]{12}$';

  with ranked_codes as (
    select id, user_code,
           row_number() over (partition by user_code order by id) as duplicate_number
    from public.profiles
    where user_code is not null
  )
  update public.profiles p
  set user_code = 'KYU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  from ranked_codes r
  where p.id = r.id and r.duplicate_number > 1;

  if cardinality(v_trigger_names) > 0 then
    for v_index in 1..cardinality(v_trigger_names) loop
      if v_trigger_modes[v_index] = 'A' then
        execute format(
          'alter table public.profiles enable always trigger %I',
          v_trigger_names[v_index]
        );
      elsif v_trigger_modes[v_index] = 'R' then
        execute format(
          'alter table public.profiles enable replica trigger %I',
          v_trigger_names[v_index]
        );
      else
        execute format(
          'alter table public.profiles enable trigger %I',
          v_trigger_names[v_index]
        );
      end if;
    end loop;
  end if;
end;
$$;

alter table public.profiles
  alter column user_code set not null;

create unique index if not exists profiles_user_code_privacy_unique
  on public.profiles (user_code);

create or replace function public.assign_profile_user_code()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.user_code is null or btrim(new.user_code) = '' then
    new.user_code := 'KYU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  end if;
  return new;
end;
$$;

drop trigger if exists assign_profile_user_code on public.profiles;
create trigger assign_profile_user_code
  before insert on public.profiles
  for each row execute function public.assign_profile_user_code();

drop trigger if exists profiles_reject_contact_sharing on public.profiles;
create trigger profiles_reject_contact_sharing
  before insert or update on public.profiles
  for each row execute function public.reject_contact_sharing('bio', 'full_name', 'interests');
drop trigger if exists profiles_reject_user_media on public.profiles;
drop trigger if exists profiles_validate_avatar_path on public.profiles;
create trigger profiles_validate_avatar_path
  before insert or update on public.profiles
  for each row execute function public.validate_profile_avatar_path();

do $$
begin
  if to_regclass('public.posts') is not null then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'posts' and column_name = 'content'
    ) then
      execute 'drop trigger if exists posts_reject_contact_sharing on public.posts';
      execute 'create trigger posts_reject_contact_sharing before insert or update on public.posts for each row execute function public.reject_contact_sharing(''content'')';
    end if;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'posts' and column_name = 'image_url'
    ) then
      execute 'drop trigger if exists posts_reject_user_media on public.posts';
      execute 'create trigger posts_reject_user_media before insert or update on public.posts for each row execute function public.reject_user_media(''image_url'')';
    end if;
  end if;

  if to_regclass('public.post_comments') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'post_comments' and column_name = 'body'
     ) then
    execute 'drop trigger if exists comments_reject_contact_sharing on public.post_comments';
    execute 'create trigger comments_reject_contact_sharing before insert or update on public.post_comments for each row execute function public.reject_contact_sharing(''body'')';
  end if;

  if to_regclass('public.umalaya_listings') is not null then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'umalaya_listings' and column_name = 'bio'
    ) then
      execute 'drop trigger if exists umalaya_listings_reject_contact_sharing on public.umalaya_listings';
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'umalaya_listings' and column_name = 'location'
      ) then
        execute 'create trigger umalaya_listings_reject_contact_sharing before insert or update on public.umalaya_listings for each row execute function public.reject_contact_sharing(''bio'', ''location'')';
      else
        execute 'create trigger umalaya_listings_reject_contact_sharing before insert or update on public.umalaya_listings for each row execute function public.reject_contact_sharing(''bio'')';
      end if;
    end if;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'umalaya_listings' and column_name = 'photo_url'
    ) then
      execute 'drop trigger if exists umalaya_listings_reject_user_media on public.umalaya_listings';
      execute 'create trigger umalaya_listings_reject_user_media before insert or update on public.umalaya_listings for each row execute function public.reject_user_media(''photo_url'')';
    end if;
  end if;

  if to_regclass('public.campus_events') is not null then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'campus_events' and column_name = 'title'
    ) then
      execute 'drop trigger if exists campus_events_reject_contact_sharing on public.campus_events';
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'campus_events' and column_name = 'description'
      ) and exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'campus_events' and column_name = 'venue'
      ) then
        execute 'create trigger campus_events_reject_contact_sharing before insert or update on public.campus_events for each row execute function public.reject_contact_sharing(''title'', ''description'', ''venue'')';
      else
        execute 'create trigger campus_events_reject_contact_sharing before insert or update on public.campus_events for each row execute function public.reject_contact_sharing(''title'')';
      end if;
    end if;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'campus_events' and column_name = 'poster_url'
    ) then
      execute 'drop trigger if exists campus_events_reject_user_media on public.campus_events';
      execute 'create trigger campus_events_reject_user_media before insert or update on public.campus_events for each row execute function public.reject_user_media(''poster_url'')';
    end if;
  end if;

  if to_regclass('public.marketplace_items') is not null then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'marketplace_items' and column_name = 'item_name'
    ) then
      execute 'drop trigger if exists marketplace_items_reject_contact_sharing on public.marketplace_items';
      if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'marketplace_items' and column_name = 'caption'
      ) then
        execute 'create trigger marketplace_items_reject_contact_sharing before insert or update on public.marketplace_items for each row execute function public.reject_contact_sharing(''item_name'', ''caption'')';
      else
        execute 'create trigger marketplace_items_reject_contact_sharing before insert or update on public.marketplace_items for each row execute function public.reject_contact_sharing(''item_name'')';
      end if;
    end if;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'marketplace_items' and column_name = 'image_url'
    ) then
      execute 'drop trigger if exists marketplace_items_reject_user_media on public.marketplace_items';
      execute 'create trigger marketplace_items_reject_user_media before insert or update on public.marketplace_items for each row execute function public.reject_user_media(''image_url'')';
    end if;
  end if;

  if to_regclass('public.umalaya_messages') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'umalaya_messages' and column_name = 'body'
     ) then
    execute 'drop trigger if exists umalaya_messages_reject_contact_sharing on public.umalaya_messages';
    execute 'create trigger umalaya_messages_reject_contact_sharing before insert or update on public.umalaya_messages for each row execute function public.reject_contact_sharing(''body'')';
    execute 'revoke all on public.umalaya_messages from public, anon, authenticated';
  end if;

  if to_regclass('public.introduction_requests') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'introduction_requests' and column_name = 'intro_message'
     ) then
    execute 'drop trigger if exists introduction_requests_reject_contact_sharing on public.introduction_requests';
    execute 'create trigger introduction_requests_reject_contact_sharing before insert or update on public.introduction_requests for each row execute function public.reject_contact_sharing(''intro_message'')';
  end if;

  if to_regclass('public.safety_reports') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'safety_reports' and column_name = 'details'
     ) then
    execute 'drop trigger if exists safety_reports_reject_contact_sharing on public.safety_reports';
    execute 'create trigger safety_reports_reject_contact_sharing before insert or update on public.safety_reports for each row execute function public.reject_contact_sharing(''details'')';
  end if;

  if to_regclass('public.introduction_requests') is not null then
    execute 'revoke all on public.introduction_requests from public, anon, authenticated';
    execute 'grant select (id, requester_id, target_id, intro_message, amount_kes, status, created_at, updated_at) on public.introduction_requests to authenticated';
  end if;
end;
$$;

create or replace function public.get_my_profile()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select to_jsonb(p)
  from public.profiles p
  where p.id = auth.uid();
$$;

create or replace function public.update_my_profile(
  p_full_name text,
  p_registration_number text,
  p_whatsapp_phone text,
  p_school_faculty text,
  p_course text,
  p_year_of_study integer,
  p_gender text,
  p_looking_for text,
  p_interests text[],
  p_bio text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text;
  v_profile jsonb;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to update your profile.';
  end if;

  v_reason := public.contact_sharing_reason(
    coalesce(p_full_name, '') || ' ' || coalesce(p_bio, '') || ' ' ||
    coalesce(array_to_string(p_interests, ' '), '')
  );
  if v_reason is not null then
    insert into public.contact_moderation_events (user_id, surface, reason_code)
    values (v_user_id, 'profile', v_reason);
    raise exception using
      errcode = '22023',
      message = 'Contact information and social handles are not allowed in profiles.',
      detail = v_reason;
  end if;

  update public.profiles p
  set full_name = nullif(btrim(p_full_name), ''),
      registration_number = nullif(btrim(p_registration_number), ''),
      whatsapp_phone = nullif(btrim(p_whatsapp_phone), ''),
      school_faculty = nullif(btrim(p_school_faculty), ''),
      course = nullif(btrim(p_course), ''),
      year_of_study = p_year_of_study,
      gender = p_gender,
      looking_for = p_looking_for,
      interests = coalesce(p_interests, array[]::text[]),
      bio = coalesce(p_bio, ''),
      is_profile_complete = (
        nullif(btrim(p_full_name), '') is not null
        and nullif(btrim(p_course), '') is not null
      )
  where p.id = v_user_id
  returning to_jsonb(p) into v_profile;

  if v_profile is null then
    raise exception using errcode = 'P0002', message = 'Your profile could not be found.';
  end if;
  return v_profile;
end;
$$;

create or replace function public.admin_list_private_profiles()
returns table (
  user_code text,
  full_name text,
  kyu_email text,
  registration_number text,
  whatsapp_phone text,
  school_faculty text,
  course text,
  year_of_study integer,
  gender text,
  role text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;
  return query
  select p.user_code, p.full_name, p.kyu_email, p.registration_number,
         p.whatsapp_phone, p.school_faculty, p.course, p.year_of_study,
         p.gender, p.role, p.created_at
  from public.profiles p
  order by p.created_at desc;
end;
$$;

create or replace function public.admin_update_intro_request(
  p_request_id uuid,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;
  if p_status not in ('approved', 'declined') then
    raise exception using errcode = '22023', message = 'Invalid introduction request status.';
  end if;

  update public.introduction_requests
  set status = p_status,
      admin_notes = case
        when p_status = 'approved'
          then 'In-app introduction request approved. No contact information is exchanged.'
        else 'In-app introduction request declined.'
      end
  where id = p_request_id;

  if not found then
    raise exception using errcode = 'P0002', message = 'Introduction request not found.';
  end if;
  return true;
end;
$$;

create or replace function public.request_member_introduction(
  p_target_id uuid,
  p_intro_message text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_reason text;
  v_request_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to request an introduction.';
  end if;
  if p_target_id is null or p_target_id = v_user_id then
    raise exception using errcode = '22023', message = 'Choose another active member.';
  end if;
  if length(btrim(coalesce(p_intro_message, ''))) not between 1 and 280 then
    raise exception using errcode = '22023', message = 'Introduction notes must be 1 to 280 characters.';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = p_target_id and p.is_suspended = false
  ) then
    raise exception using errcode = 'P0002', message = 'That member could not be found.';
  end if;

  v_reason := public.contact_sharing_reason(p_intro_message);
  if v_reason is not null then
    insert into public.contact_moderation_events (user_id, surface, reason_code)
    values (v_user_id, 'introduction', v_reason);
    raise exception using
      errcode = '22023',
      message = 'Contact information and social handles are prohibited.',
      detail = v_reason;
  end if;

  insert into public.introduction_requests (
    requester_id, target_id, intro_message, status, amount_kes
  )
  values (v_user_id, p_target_id, btrim(p_intro_message), 'under_review', 0)
  returning id into v_request_id;
  return v_request_id;
end;
$$;

revoke all on public.profiles from public, anon, authenticated;
grant select (
  id, user_code, course, school_faculty, year_of_study, interests, bio,
  is_kyu_verified, is_profile_complete
) on public.profiles to authenticated;

revoke all on function public.get_my_profile() from public, anon;
revoke all on function public.validate_user_text(text, text) from public, anon;
revoke all on function public.update_my_profile(
  text, text, text, text, text, integer, text, text, text[], text
) from public, anon;
revoke all on function public.admin_list_private_profiles() from public, anon;
revoke all on function public.admin_update_intro_request(uuid, text) from public, anon;
revoke all on function public.request_member_introduction(uuid, text) from public, anon;
grant execute on function public.get_my_profile() to authenticated;
grant execute on function public.validate_user_text(text, text) to authenticated;
grant execute on function public.update_my_profile(
  text, text, text, text, text, integer, text, text, text[], text
) to authenticated;
grant execute on function public.admin_list_private_profiles() to authenticated;
grant execute on function public.admin_update_intro_request(uuid, text) to authenticated;
grant execute on function public.request_member_introduction(uuid, text) to authenticated;

create table if not exists public.profile_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  following_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

alter table public.profile_follows enable row level security;
revoke all on public.profile_follows from public, anon, authenticated;

create or replace function public.get_public_profile(p_user_code text)
returns table (
  user_code text,
  course text,
  school_faculty text,
  year_of_study integer,
  interests text[],
  bio text,
  is_kyu_verified boolean,
  is_following boolean,
  follower_count bigint,
  following_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.user_code, p.course, p.school_faculty, p.year_of_study,
         p.interests, p.bio, p.is_kyu_verified,
         exists (
           select 1 from public.profile_follows f
           where f.follower_id = auth.uid() and f.following_id = p.id
         ),
         (select count(*) from public.profile_follows f where f.following_id = p.id),
         (select count(*) from public.profile_follows f where f.follower_id = p.id)
  from public.profiles p
  where p.user_code = p_user_code
    and p.is_suspended = false;
$$;

create or replace function public.toggle_profile_follow(p_user_code text)
returns table (is_following boolean, follower_count bigint)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_target_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to follow members.';
  end if;

  select p.id into v_target_id
  from public.profiles p
  where p.user_code = p_user_code and p.is_suspended = false;

  if v_target_id is null then
    raise exception using errcode = 'P0002', message = 'That member could not be found.';
  end if;
  if v_target_id = v_user_id then
    raise exception using errcode = '22023', message = 'You cannot follow your own profile.';
  end if;

  if exists (
    select 1 from public.profile_follows f
    where f.follower_id = v_user_id and f.following_id = v_target_id
  ) then
    delete from public.profile_follows f
    where f.follower_id = v_user_id and f.following_id = v_target_id;
  else
    insert into public.profile_follows (follower_id, following_id)
    values (v_user_id, v_target_id)
    on conflict do nothing;
  end if;

  return query
  select exists (
    select 1 from public.profile_follows f
    where f.follower_id = v_user_id and f.following_id = v_target_id
  ), count(*)
  from public.profile_follows f
  where f.following_id = v_target_id;
end;
$$;

revoke all on function public.get_public_profile(text) from public, anon;
revoke all on function public.toggle_profile_follow(text) from public, anon;
grant execute on function public.get_public_profile(text) to authenticated;
grant execute on function public.toggle_profile_follow(text) to authenticated;

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  context text not null default 'direct' check (context in ('direct', 'umalaya')),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

alter table public.direct_messages
  add column if not exists image_path text;

alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from public, anon, authenticated;
drop policy if exists "Participants can read their direct messages" on public.direct_messages;
create policy "Participants can read their direct messages"
  on public.direct_messages for select
  to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop function if exists public.get_my_direct_messages(text);
create function public.get_my_direct_messages(p_context text default 'direct')
returns table (
  message_id uuid,
  partner_user_code text,
  sender_user_code text,
  body text,
  is_mine boolean,
  created_at timestamptz,
  context text,
  has_image boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to view messages.';
  end if;
  if p_context not in ('direct', 'umalaya') then
    raise exception using errcode = '22023', message = 'Invalid message context.';
  end if;

  return query
  select m.id,
         partner.user_code,
         sender.user_code,
         m.body,
         m.sender_id = v_user_id,
         m.created_at,
         m.context,
         m.image_path is not null
  from public.direct_messages m
  join public.profiles partner
    on partner.id = case when m.sender_id = v_user_id then m.recipient_id else m.sender_id end
  join public.profiles sender on sender.id = m.sender_id
  where (m.sender_id = v_user_id or m.recipient_id = v_user_id)
    and m.context = p_context
  order by m.created_at desc
  limit 300;
end;
$$;

create or replace function public.send_direct_message(
  p_recipient_user_code text,
  p_body text,
  p_context text default 'direct'
)
returns table (sent boolean, blocked_reason text, message_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_recipient_id uuid;
  v_reason text;
  v_message_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to send messages.';
  end if;
  if p_context not in ('direct', 'umalaya') then
    raise exception using errcode = '22023', message = 'Invalid message context.';
  end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception using errcode = '22023', message = 'Messages must be 1 to 2000 characters.';
  end if;

  select p.id into v_recipient_id
  from public.profiles p
  where p.user_code = p_recipient_user_code and p.is_suspended = false;
  if v_recipient_id is null then
    raise exception using errcode = 'P0002', message = 'That member could not be found.';
  end if;
  if v_recipient_id = v_user_id then
    raise exception using errcode = '22023', message = 'You cannot message yourself.';
  end if;

  v_reason := public.contact_sharing_reason(p_body);
  if v_reason is not null then
    insert into public.contact_moderation_events (user_id, surface, reason_code)
    values (v_user_id, p_context || '_message', v_reason);
    return query select false, v_reason, null::uuid;
    return;
  end if;

  insert into public.direct_messages (sender_id, recipient_id, context, body)
  values (v_user_id, v_recipient_id, p_context, btrim(p_body))
  returning id into v_message_id;

  return query select true, null::text, v_message_id;
end;
$$;

create or replace function public.send_umalaya_image_message_from_server(
  p_sender_id uuid,
  p_recipient_user_code text,
  p_image_path text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_recipient_id uuid;
  v_message_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Image messages must be sent through the trusted moderation service.';
  end if;
  if p_sender_id is null
     or p_image_path is null
     or p_image_path !~ (
       '^' || p_sender_id::text || '/[0-9a-f-]{36}/[0-9a-f-]{8}-[0-9a-f-]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png)$'
     ) then
    raise exception using errcode = '22023', message = 'Invalid moderated image path.';
  end if;

  select p.id into v_recipient_id
  from public.profiles p
  where p.user_code = p_recipient_user_code
    and p.is_suspended = false;
  if v_recipient_id is null then
    raise exception using errcode = 'P0002', message = 'That member could not be found.';
  end if;
  if v_recipient_id = p_sender_id then
    raise exception using errcode = '22023', message = 'You cannot message yourself.';
  end if;
  if not exists (
    select 1
    from public.profiles p
    where p.id = p_sender_id and p.is_suspended = false
  ) then
    raise exception using errcode = '42501', message = 'This account cannot send Umalaya photos.';
  end if;
  if split_part(p_image_path, '/', 2) <> v_recipient_id::text then
    raise exception using errcode = '22023', message = 'The image path does not match the recipient.';
  end if;

  insert into public.direct_messages (
    sender_id, recipient_id, context, body, image_path
  )
  values (
    p_sender_id, v_recipient_id, 'umalaya', '[Photo]', p_image_path
  )
  returning id into v_message_id;

  return v_message_id;
end;
$$;

revoke all on function public.get_my_direct_messages(text) from public, anon;
revoke all on function public.send_direct_message(text, text, text) from public, anon;
revoke all on function public.send_umalaya_image_message_from_server(uuid, text, text) from public, anon, authenticated;
grant execute on function public.get_my_direct_messages(text) to authenticated;
grant execute on function public.send_direct_message(text, text, text) to authenticated;
grant execute on function public.send_umalaya_image_message_from_server(uuid, text, text) to service_role;

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "Deny user media bucket access" on storage.objects';
    execute 'create policy "Deny user media bucket access" on storage.objects as restrictive for all to public using (bucket_id not in (''campus-media'', ''marketplace-images'') or (bucket_id = ''profile-photos'' and (storage.foldername(name))[1] = auth.uid()::text)) with check (bucket_id not in (''campus-media'', ''marketplace-images'') or (bucket_id = ''profile-photos'' and (storage.foldername(name))[1] = auth.uid()::text))';
  end if;
  if to_regclass('storage.buckets') is not null then
    update storage.buckets
    set public = false
    where id in ('campus-media', 'marketplace-images', 'profile-photos');
  end if;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'umalaya-chat-media',
  'umalaya-chat-media',
  false,
  5242880,
  array['image/jpeg', 'image/png']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png'];

drop policy if exists "Deny direct Umalaya chat media access" on storage.objects;
create policy "Deny direct Umalaya chat media access"
  on storage.objects as restrictive
  for all to public
  using (bucket_id <> 'umalaya-chat-media')
  with check (bucket_id <> 'umalaya-chat-media');

do $$
begin
  if to_regclass('public.marketplace_items') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public'
         and table_name = 'marketplace_items'
         and column_name = 'image_url'
     ) then
    alter table public.marketplace_items alter column image_url drop not null;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
