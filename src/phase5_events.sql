-- ============================================================================
-- KYU CONNECT — Phase 5: Campus Events, Birthdays, Hikes, Pool Parties & Football
-- ============================================================================

create table if not exists public.campus_events (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (
    category in ('Event', 'Birthday', 'Hike', 'Pool Party', 'Football Match')
  ),
  title text not null check (char_length(trim(title)) between 3 and 120),
  description text not null check (char_length(trim(description)) between 5 and 600),
  venue text not null check (char_length(trim(venue)) between 2 and 120),
  event_date timestamptz not null,
  entry_fee_kes integer not null default 0 check (entry_fee_kes >= 0),
  poster_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_campus_events_date
  on public.campus_events (event_date asc);

alter table public.campus_events enable row level security;

drop policy if exists "Authenticated users can view campus events" on public.campus_events;
create policy "Authenticated users can view campus events"
  on public.campus_events for select
  to authenticated
  using (true);

drop policy if exists "Authenticated users can create campus events" on public.campus_events;
create policy "Authenticated users can create campus events"
  on public.campus_events for insert
  to authenticated
  with check (creator_id = auth.uid());

drop policy if exists "Creator or admin can delete campus event" on public.campus_events;
create policy "Creator or admin can delete campus event"
  on public.campus_events for delete
  to authenticated
  using (creator_id = auth.uid() or public.is_admin());

-- RSVPs ("I'm Going")
create table if not exists public.campus_event_rsvps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.campus_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (event_id, user_id)
);

alter table public.campus_event_rsvps enable row level security;

drop policy if exists "Authenticated users can view rsvps" on public.campus_event_rsvps;
create policy "Authenticated users can view rsvps"
  on public.campus_event_rsvps for select
  to authenticated
  using (true);

drop policy if exists "Users can toggle own rsvp" on public.campus_event_rsvps;
create policy "Users can toggle own rsvp"
  on public.campus_event_rsvps for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can remove own rsvp" on public.campus_event_rsvps;
create policy "Users can remove own rsvp"
  on public.campus_event_rsvps for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());