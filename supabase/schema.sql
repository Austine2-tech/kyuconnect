-- ============================================================================
-- KYU CONNECT — Phase 1 Core Schema & Row-Level Security
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  kyu_email text unique not null,
  full_name text not null,
  username text,
  user_code text,
  date_of_birth date,
  registration_number text,
  school_faculty text,
  course text,
  year_of_study int check (year_of_study between 1 and 6),
  gender text check (gender in ('Male', 'Female', 'Non-binary', 'Prefer not to say')),
  looking_for text default 'Study & Campus Friends',
  bio text default '',
  interests text[] default '{}',
  avatar_url text,
  whatsapp_phone text,
  role text not null default 'student' check (role in ('student', 'admin')),
  is_kyu_verified boolean not null default false,
  is_profile_complete boolean not null default false,
  is_suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create table if not exists public.introduction_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  intro_message text not null,
  mpesa_code text,
  mpesa_phone text,
  amount_kes int not null default 50,
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'under_review', 'approved', 'declined')),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint no_self_intro check (requester_id <> target_id)
);

drop trigger if exists trg_intro_requests_updated_at on public.introduction_requests;
create trigger trg_intro_requests_updated_at
  before update on public.introduction_requests
  for each row execute function public.set_updated_at();

create table if not exists public.safety_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_full_name text;
  v_is_kyu boolean;
begin
  v_email := lower(coalesce(new.email, ''));
  if v_email = '' then
    raise exception using errcode = '23502', message = 'Email is required to create a profile.';
  end if;

  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'KyU Student'
  );
  v_is_kyu := (v_email like '%@kyu.ac.ke' or v_email like '%@students.kyu.ac.ke');

  insert into public.profiles (
    id,
    kyu_email,
    full_name,
    is_kyu_verified
  )
  values (
    new.id,
    v_email,
    v_full_name,
    v_is_kyu
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.introduction_requests enable row level security;
alter table public.safety_reports enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create policy "Authenticated active students can view non-suspended profiles"
  on public.profiles for select
  to authenticated
  using (is_suspended = false or id = auth.uid() or public.is_admin());

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy "Users can view their own sent or received intro requests"
  on public.introduction_requests for select
  to authenticated
  using (requester_id = auth.uid() or target_id = auth.uid() or public.is_admin());

create policy "Authenticated users can create intro requests"
  on public.introduction_requests for insert
  to authenticated
  with check (requester_id = auth.uid());

create policy "Requester or admin can update intro requests"
  on public.introduction_requests for update
  to authenticated
  using (requester_id = auth.uid() or public.is_admin())
  with check (requester_id = auth.uid() or public.is_admin());

create policy "Users can submit safety reports"
  on public.safety_reports for insert
  to authenticated
  with check (reporter_id = auth.uid());

create policy "Admins and reporters can view safety reports"
  on public.safety_reports for select
  to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

create policy "Admins can update safety reports"
  on public.safety_reports for update
  to authenticated
  using (public.is_admin());