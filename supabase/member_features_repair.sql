begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'Apply supabase/schema.sql before member_features_repair.sql';
  end if;
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'Apply supabase/schema.sql before member_features_repair.sql';
  end if;
  if to_regclass('public.marketplace_items') is null
     or to_regclass('public.marketplace_interests') is null
     or to_regclass('public.lost_found_items') is null
     or to_regclass('public.confessions') is null
     or to_regclass('public.hiring_jobs') is null
     or to_regclass('public.profile_follows') is null then
    raise exception 'Apply phase6_marketplace.sql, privacy_social_messaging.sql, and campus_modules.sql before member_features_repair.sql';
  end if;
  if to_regclass('storage.objects') is null or to_regclass('storage.buckets') is null then
    raise exception 'Supabase Storage must be enabled before member_features_repair.sql';
  end if;
end;
$$;

grant select (avatar_url, role) on public.profiles to authenticated;

drop policy if exists "Deny user media bucket access" on storage.objects;
create policy "Deny user media bucket access"
  on storage.objects as restrictive
  for all to public
  using (bucket_id <> 'campus-media');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-photos', 'profile-photos', false, 5242880,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('marketplace-images', 'marketplace-images', true, 5242880,
    array['image/jpeg', 'image/png', 'image/webp']),
  ('lost-found-images', 'lost-found-images', true, 5242880,
    array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Members can view profile photos" on storage.objects;
create policy "Members can view profile photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos');

drop policy if exists "Members can upload own marketplace images" on storage.objects;
create policy "Members can upload own marketplace images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'marketplace-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "Members can view marketplace images" on storage.objects;
create policy "Members can view marketplace images"
  on storage.objects for select to authenticated
  using (bucket_id = 'marketplace-images');
drop policy if exists "Members can delete own marketplace images" on storage.objects;
create policy "Members can delete own marketplace images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'marketplace-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Members can upload own lost and found images" on storage.objects;
create policy "Members can upload own lost and found images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'lost-found-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "Members can view lost and found images" on storage.objects;
create policy "Members can view lost and found images"
  on storage.objects for select to authenticated
  using (bucket_id = 'lost-found-images');
drop policy if exists "Members can delete own lost and found images" on storage.objects;
create policy "Members can delete own lost and found images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'lost-found-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

alter table public.marketplace_items
  alter column image_url drop not null;
drop trigger if exists marketplace_items_reject_user_media on public.marketplace_items;
revoke select, insert, update, delete on public.marketplace_items from authenticated;
grant select (
  id, seller_id, item_name, caption, image_url, selling_price, escrow_fee,
  seller_escrow_fee_paid, seller_payment_received, status, created_at
) on public.marketplace_items to authenticated;
grant insert (seller_id, item_name, caption, image_url, selling_price, status)
  on public.marketplace_items to authenticated;
grant update (status, admin_notes, updated_at) on public.marketplace_items to authenticated;
grant delete on public.marketplace_items to authenticated;

revoke select, insert, update, delete on public.marketplace_interests from authenticated;
grant select (id, item_id, buyer_id, created_at)
  on public.marketplace_interests to authenticated;
grant insert (item_id, buyer_id) on public.marketplace_interests to authenticated;
grant delete on public.marketplace_interests to authenticated;

alter table public.lost_found_items
  add column if not exists image_url text;
grant select (id, sector, title, location, details, image_url, collection_status, created_at)
  on public.lost_found_items to authenticated;
grant insert (created_by, sector, title, location, details, image_url)
  on public.lost_found_items to authenticated;

alter table public.confessions
  add column if not exists author_id uuid references auth.users(id) on delete set null,
  add column if not exists anonymous_code text;
alter table public.confessions alter column author_id drop not null;

create table if not exists public.confession_aliases (
  author_id uuid primary key references auth.users(id) on delete cascade,
  anonymous_code text not null unique
    default ('ANON-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  created_at timestamptz not null default now()
);
alter table public.confession_aliases enable row level security;
revoke all on public.confession_aliases from public, anon, authenticated;

insert into public.confession_aliases (author_id)
select distinct author_id
from public.confessions
where author_id is not null
on conflict (author_id) do nothing;

update public.confessions confession
set anonymous_code = alias.anonymous_code
from public.confession_aliases alias
where confession.author_id = alias.author_id
  and confession.anonymous_code is null;

update public.confessions
set anonymous_code = 'ANON-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
where anonymous_code is null;

create or replace function public.set_confession_anonymous_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_author_id uuid := auth.uid();
begin
  if v_author_id is null then
    raise exception using errcode = '42501', message = 'Sign in to post a confession.';
  end if;
  if new.author_id is not null and new.author_id <> v_author_id then
    raise exception using errcode = '42501', message = 'You can only post confessions as yourself.';
  end if;

  new.author_id := v_author_id;
  insert into public.confession_aliases (author_id)
  values (v_author_id)
  on conflict (author_id) do update set author_id = excluded.author_id
  returning anonymous_code into new.anonymous_code;
  return new;
end;
$$;

drop trigger if exists confessions_set_anonymous_identity on public.confessions;
create trigger confessions_set_anonymous_identity
  before insert on public.confessions
  for each row execute function public.set_confession_anonymous_identity();
revoke all on function public.set_confession_anonymous_identity() from public, anon;
grant select (id, message, anonymous_code, created_at)
  on public.confessions to authenticated;
grant insert (author_id, message) on public.confessions to authenticated;
drop policy if exists "Members can submit anonymous confessions" on public.confessions;
create policy "Members can submit anonymous confessions"
  on public.confessions for insert to authenticated
  with check (author_id = auth.uid());

revoke all on public.hiring_jobs from authenticated;
grant select (id, role_title, organization, pay_rate, description, status, created_at)
  on public.hiring_jobs to authenticated;
grant insert (created_by, role_title, organization, pay_rate, description)
  on public.hiring_jobs to authenticated;

drop function if exists public.get_public_profile(text);
create function public.get_public_profile(p_user_code text)
returns table (
  user_code text,
  course text,
  school_faculty text,
  year_of_study integer,
  interests text[],
  bio text,
  is_kyu_verified boolean,
  is_admin boolean,
  avatar_url text,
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
         p.interests, p.bio, p.is_kyu_verified, p.role = 'admin', p.avatar_url,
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
grant execute on function public.get_public_profile(text) to authenticated;

create table if not exists public.campus_announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (length(btrim(title)) between 2 and 120),
  message text not null check (length(btrim(message)) between 2 and 3000),
  created_at timestamptz not null default now()
);
create index if not exists campus_announcements_created_idx
  on public.campus_announcements (created_at desc);
alter table public.campus_announcements enable row level security;
revoke all on public.campus_announcements from public, anon, authenticated;
grant select (id, title, message, created_at)
  on public.campus_announcements to authenticated;
grant insert (author_id, title, message)
  on public.campus_announcements to authenticated;
drop policy if exists "Members can read campus announcements" on public.campus_announcements;
create policy "Members can read campus announcements"
  on public.campus_announcements for select to authenticated using (true);
drop policy if exists "Admins can publish campus announcements" on public.campus_announcements;
create policy "Admins can publish campus announcements"
  on public.campus_announcements for insert to authenticated
  with check (author_id = auth.uid() and public.is_admin());

notify pgrst, 'reload schema';
commit;
