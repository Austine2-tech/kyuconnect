create table if not exists public.whatsapp_support_contacts (
  id uuid primary key default gen_random_uuid(),
  admin_name text not null,
  department text not null default 'General Support',
  phone_number text not null,
  default_message text not null default 'Hello KYU CONNECT Support, I need help with...',
  is_active boolean not null default true,
  sort_order int not null default 0,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'General',
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  admin_reply text not null default '',
  replied_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.whatsapp_support_contacts enable row level security;
alter table public.support_tickets enable row level security;

drop policy if exists "Authenticated users can view whatsapp support contacts" on public.whatsapp_support_contacts;
create policy "Authenticated users can view whatsapp support contacts"
  on public.whatsapp_support_contacts for select
  to authenticated
  using (true);

drop policy if exists "Admins can insert whatsapp support contacts" on public.whatsapp_support_contacts;
create policy "Admins can insert whatsapp support contacts"
  on public.whatsapp_support_contacts for insert
  to authenticated
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Admins can update whatsapp support contacts" on public.whatsapp_support_contacts;
create policy "Admins can update whatsapp support contacts"
  on public.whatsapp_support_contacts for update
  to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Admins can delete whatsapp support contacts" on public.whatsapp_support_contacts;
create policy "Admins can delete whatsapp support contacts"
  on public.whatsapp_support_contacts for delete
  to authenticated
  using (coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Users can view own tickets and admins view all" on public.support_tickets;
create policy "Users can view own tickets and admins view all"
  on public.support_tickets for select
  to authenticated
  using (auth.uid() = user_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Users can create their own support tickets" on public.support_tickets;
create policy "Users can create their own support tickets"
  on public.support_tickets for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users or admins can update support tickets" on public.support_tickets;
create policy "Users or admins can update support tickets"
  on public.support_tickets for update
  to authenticated
  using (auth.uid() = user_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (auth.uid() = user_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));
