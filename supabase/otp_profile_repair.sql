begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles must exist before applying otp_profile_repair.sql';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'id'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'kyu_email'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'full_name'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'date_of_birth'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'is_kyu_verified'
  ) then
    raise exception 'public.profiles is missing a required KYU CONNECT profile column';
  end if;
end;
$$;

alter table public.profiles
  add column if not exists username text,
  add column if not exists user_code text;

alter table public.profiles
  alter column username drop not null,
  alter column user_code drop not null;

do $$
declare
  profile_check record;
begin
  for profile_check in
    select conname
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%date_of_birth%'
  loop
    execute format('alter table public.profiles drop constraint %I', profile_check.conname);
  end loop;
end;
$$;

alter table public.profiles
  alter column date_of_birth drop not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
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
  v_is_kyu := (
    v_email like '%@kyu.ac.ke'
    or v_email like '%@students.kyu.ac.ke'
  );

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

commit;
