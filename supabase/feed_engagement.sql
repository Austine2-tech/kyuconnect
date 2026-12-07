begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles must exist before applying feed_engagement.sql';
  end if;

  if to_regclass('public.posts') is null then
    raise exception 'public.posts must exist before applying feed_engagement.sql';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'posts'
      and column_name = 'id'
      and udt_name = 'uuid'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'posts'
      and column_name = 'author_id'
      and udt_name = 'uuid'
  ) then
    raise exception 'public.posts must have UUID id and author_id columns';
  end if;
end;
$$;

alter table public.profiles
  add column if not exists avatar_url text;

drop policy if exists "Authors can delete own posts" on public.posts;
create policy "Authors can delete own posts"
  on public.posts for delete
  to authenticated
  using (author_id = auth.uid() or public.is_admin());

create table if not exists public.post_reposts (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_views (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.post_reposts enable row level security;
alter table public.post_views enable row level security;

revoke all on table public.post_reposts, public.post_views from anon, authenticated;

create or replace function public.get_post_engagement_counts(p_post_ids uuid[])
returns table (
  post_id uuid,
  repost_count bigint,
  view_count bigint,
  is_reposted_by_me boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.id,
    (
      select count(*)::bigint
      from public.post_reposts r
      where r.post_id = p.id
    ),
    (
      select count(*)::bigint
      from public.post_views v
      where v.post_id = p.id
    ),
    exists (
      select 1
      from public.post_reposts r
      where r.post_id = p.id
        and r.user_id = auth.uid()
    )
  from public.posts p
  where p.id = any(coalesce(p_post_ids, array[]::uuid[]));
$$;

create or replace function public.toggle_post_repost(p_post_id uuid)
returns table (
  is_reposted boolean,
  repost_count bigint
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to repost.';
  end if;

  if not exists (
    select 1 from public.posts p where p.id = p_post_id
  ) then
    raise exception using errcode = 'P0002', message = 'The post does not exist.';
  end if;

  if exists (
    select 1
    from public.post_reposts r
    where r.post_id = p_post_id
      and r.user_id = v_user_id
  ) then
    delete from public.post_reposts r
    where r.post_id = p_post_id
      and r.user_id = v_user_id;
  else
    insert into public.post_reposts (post_id, user_id)
    values (p_post_id, v_user_id)
    on conflict (post_id, user_id) do nothing;
  end if;

  return query
  select
    exists (
      select 1
      from public.post_reposts r
      where r.post_id = p_post_id
        and r.user_id = v_user_id
    ),
    count(*)::bigint
  from public.post_reposts r
  where r.post_id = p_post_id;
end;
$$;

create or replace function public.record_post_views(p_post_ids uuid[])
returns table (
  post_id uuid,
  view_count bigint
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to record post views.';
  end if;

  insert into public.post_views (post_id, user_id)
  select distinct p.id, v_user_id
  from unnest(coalesce(p_post_ids, array[]::uuid[])) as requested(id)
  join public.posts p on p.id = requested.id
  where p.author_id <> v_user_id
  on conflict (post_id, user_id) do nothing;

  return query
  select p.id, count(v.user_id)::bigint
  from public.posts p
  join (
    select distinct unnest(coalesce(p_post_ids, array[]::uuid[])) as id
  ) requested on requested.id = p.id
  left join public.post_views v on v.post_id = p.id
  group by p.id;
end;
$$;

revoke all on function public.get_post_engagement_counts(uuid[]) from public, anon;
revoke all on function public.toggle_post_repost(uuid) from public, anon;
revoke all on function public.record_post_views(uuid[]) from public, anon;

grant execute on function public.get_post_engagement_counts(uuid[]) to authenticated;
grant execute on function public.toggle_post_repost(uuid) to authenticated;
grant execute on function public.record_post_views(uuid[]) to authenticated;

notify pgrst, 'reload schema';

commit;
