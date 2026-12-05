create table if not exists public.marketplace_items (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  item_name text not null,
  caption text not null default '',
  image_url text not null,
  selling_price numeric(12, 2) not null check (selling_price > 0),
  escrow_fee numeric(12, 2) generated always as (round(selling_price * 0.20, 2)) stored,
  seller_escrow_fee_paid boolean not null default false,
  seller_payment_received boolean not null default false,
  status text not null default 'available' check (status in ('available', 'in_escrow', 'sold', 'cancelled')),
  admin_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.marketplace_interests (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.marketplace_items(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  buyer_note text not null default '',
  created_at timestamptz not null default now(),
  unique (item_id, buyer_id)
);

alter table public.marketplace_items enable row level security;
alter table public.marketplace_interests enable row level security;

drop policy if exists "Authenticated users can view marketplace items" on public.marketplace_items;
create policy "Authenticated users can view marketplace items"
  on public.marketplace_items for select
  to authenticated
  using (true);

drop policy if exists "Sellers can insert their own marketplace items" on public.marketplace_items;
create policy "Sellers can insert their own marketplace items"
  on public.marketplace_items for insert
  to authenticated
  with check (auth.uid() = seller_id);

drop policy if exists "Sellers or admins can update marketplace items" on public.marketplace_items;
create policy "Sellers or admins can update marketplace items"
  on public.marketplace_items for update
  to authenticated
  using (auth.uid() = seller_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false))
  with check (auth.uid() = seller_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Sellers or admins can delete marketplace items" on public.marketplace_items;
create policy "Sellers or admins can delete marketplace items"
  on public.marketplace_items for delete
  to authenticated
  using (auth.uid() = seller_id or coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false));

drop policy if exists "Users can view interests on items" on public.marketplace_interests;
create policy "Users can view interests on items"
  on public.marketplace_interests for select
  to authenticated
  using (true);

drop policy if exists "Buyers can mark interest on items" on public.marketplace_interests;
create policy "Buyers can mark interest on items"
  on public.marketplace_interests for insert
  to authenticated
  with check (auth.uid() = buyer_id);

drop policy if exists "Buyers can remove their own interest" on public.marketplace_interests;
create policy "Buyers can remove their own interest"
  on public.marketplace_interests for delete
  to authenticated
  using (auth.uid() = buyer_id);
