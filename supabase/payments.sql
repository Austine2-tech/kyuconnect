-- Apply after schema.sql, privacy_social_messaging.sql, src/phase5_events.sql,
-- and phase6_marketplace.sql.

alter table public.introduction_requests
  alter column amount_kes set default 300;

alter table public.introduction_requests
  drop constraint if exists introduction_requests_status_check;
alter table public.introduction_requests
  add constraint introduction_requests_status_check
  check (status in ('pending_payment', 'under_review', 'approved', 'declined'));

alter table public.marketplace_items
  drop column if exists escrow_fee;
alter table public.marketplace_items
  add column escrow_fee numeric(12, 2)
  generated always as (greatest(1, round(selling_price * 0.10, 0))) stored;

alter table public.marketplace_items
  add column if not exists seller_escrow_paid_at timestamptz;
alter table public.marketplace_items
  add column if not exists seller_payment_received_at timestamptz;

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in (
    'contact_exchange', 'marketplace_escrow', 'marketplace_sale', 'event_entry'
  )),
  entity_id uuid not null,
  amount_kes integer not null check (amount_kes > 0),
  payer_phone text not null,
  gateway_transaction_id text,
  mpesa_receipt text,
  status text not null default 'initiating'
    check (status in ('initiating', 'pending', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payment_transactions
  drop constraint if exists payment_transactions_purpose_check;
alter table public.payment_transactions
  add constraint payment_transactions_purpose_check
  check (purpose in (
    'contact_exchange', 'marketplace_escrow', 'marketplace_sale', 'event_entry'
  ));

drop index if exists public.payment_transactions_one_active_per_entity;
create unique index payment_transactions_one_active_per_entity
  on public.payment_transactions (purpose, entity_id, user_id)
  where status in ('initiating', 'pending', 'completed');
create index if not exists payment_transactions_user_created_idx
  on public.payment_transactions (user_id, created_at desc);
alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from public, anon, authenticated;
grant all on public.payment_transactions to service_role;

create or replace function public.prevent_marketplace_changes_during_payment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_has_pending_payment boolean;
begin
  select exists (
    select 1 from public.payment_transactions payment
    where payment.purpose = 'marketplace_escrow'
      and payment.entity_id = old.id
      and payment.status in ('initiating', 'pending')
  ) into v_has_pending_payment;

  if v_has_pending_payment then
    if tg_op = 'DELETE' then
      raise exception using
        errcode = '55000',
        message = 'This listing has a pending M-Pesa payment and cannot be deleted yet.';
    end if;
    if new.status in ('sold', 'cancelled')
       or new.selling_price is distinct from old.selling_price then
      raise exception using
        errcode = '55000',
        message = 'This listing has a pending M-Pesa payment and cannot be changed yet.';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status = 'sold'
     and (old.seller_escrow_fee_paid = false or old.seller_payment_received = false) then
    raise exception using
      errcode = '55000',
      message = 'The seller must pay the item price and 10% escrow fee before the exchange can be completed.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists marketplace_items_payment_guard on public.marketplace_items;
create trigger marketplace_items_payment_guard
  before update or delete on public.marketplace_items
  for each row execute function public.prevent_marketplace_changes_during_payment();

create or replace function public.prevent_paid_event_deletion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1 from public.payment_transactions payment
    where payment.purpose = 'event_entry'
      and payment.entity_id = old.id
      and payment.status in ('initiating', 'pending', 'completed')
  ) then
    raise exception using
      errcode = '55000',
      message = 'This event cannot be deleted while an attendee payment is pending or completed.';
  end if;
  return old;
end;
$$;

drop trigger if exists campus_events_payment_guard on public.campus_events;
create trigger campus_events_payment_guard
  before delete on public.campus_events
  for each row execute function public.prevent_paid_event_deletion();

drop policy if exists "Users can toggle own rsvp" on public.campus_event_rsvps;
create policy "Users can RSVP to free events"
  on public.campus_event_rsvps for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.campus_events event
      where event.id = event_id and event.entry_fee_kes = 0
    )
  );

update public.introduction_requests
set amount_kes = 300,
    status = case when status = 'under_review' then 'pending_payment' else status end
where status in ('pending_payment', 'under_review')
  and mpesa_code is null
  and not exists (
    select 1 from public.payment_transactions payment
    where payment.purpose = 'contact_exchange'
      and payment.entity_id = public.introduction_requests.id
      and payment.status = 'completed'
  );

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
    raise exception using errcode = '42501', message = 'Sign in to request a contact exchange.';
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
      message = 'Contact information and social handles are prohibited in the request note.',
      detail = v_reason;
  end if;

  insert into public.introduction_requests (
    requester_id, target_id, intro_message, status, amount_kes
  )
  values (v_user_id, p_target_id, btrim(p_intro_message), 'pending_payment', 300)
  returning id into v_request_id;
  return v_request_id;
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
          then 'Admin confirmed both members agreed to exchange contacts.'
        else 'Contact exchange request declined by Admin.'
      end
  where id = p_request_id
    and status = 'under_review'
    and exists (
      select 1 from public.payment_transactions payment
      where payment.purpose = 'contact_exchange'
        and payment.entity_id = public.introduction_requests.id
        and payment.status = 'completed'
    );

  if not found then
    raise exception using errcode = 'P0002', message = 'Only a paid request awaiting review can be approved or declined.';
  end if;
  return true;
end;
$$;

create or replace function public.admin_get_contact_exchange_details(p_request_id uuid)
returns table (
  requester_name text,
  requester_phone text,
  target_name text,
  target_phone text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;

  return query
  select requester.full_name, requester.whatsapp_phone,
         target.full_name, target.whatsapp_phone
  from public.introduction_requests request
  join public.profiles requester on requester.id = request.requester_id
  join public.profiles target on target.id = request.target_id
  where request.id = p_request_id
    and request.status = 'approved'
    and exists (
      select 1 from public.payment_transactions payment
      where payment.purpose = 'contact_exchange'
        and payment.entity_id = request.id
        and payment.status = 'completed'
    );
end;
$$;

create or replace function public.confirm_paylor_payment(
  p_reference text,
  p_transaction_id text,
  p_amount_kes integer,
  p_mpesa_receipt text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.payment_transactions%rowtype;
  v_business_updated boolean;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'Service role access is required.';
  end if;

  select * into v_payment
  from public.payment_transactions
  where reference = p_reference
  for update;

  if not found or p_transaction_id is null or p_amount_kes is distinct from v_payment.amount_kes then
    return false;
  end if;
  if v_payment.status = 'completed' then
    return v_payment.gateway_transaction_id = p_transaction_id;
  end if;
  if v_payment.status not in ('initiating', 'pending') then
    return false;
  end if;

  if v_payment.purpose = 'contact_exchange' then
    update public.introduction_requests
    set status = 'under_review',
        mpesa_phone = v_payment.payer_phone,
        mpesa_code = p_mpesa_receipt
    where id = v_payment.entity_id
      and requester_id = v_payment.user_id
      and amount_kes = v_payment.amount_kes
      and status = 'pending_payment';
    v_business_updated := found;
  elsif v_payment.purpose = 'marketplace_escrow' then
    update public.marketplace_items
    set seller_escrow_fee_paid = true,
        seller_escrow_paid_at = now(),
        updated_at = now()
    where id = v_payment.entity_id
      and seller_id = v_payment.user_id
      and seller_escrow_fee_paid = false
      and escrow_fee = v_payment.amount_kes;
    v_business_updated := found;
  elsif v_payment.purpose = 'marketplace_sale' then
    update public.marketplace_items
    set seller_payment_received = true,
        seller_payment_received_at = now(),
        updated_at = now()
    where id = v_payment.entity_id
      and seller_id = v_payment.user_id
      and seller_payment_received = false
      and greatest(1, round(selling_price, 0)) = v_payment.amount_kes;
    v_business_updated := found;
  else
    if not exists (
      select 1 from public.campus_events event
      where event.id = v_payment.entity_id
        and event.entry_fee_kes = v_payment.amount_kes
    ) then
      return false;
    end if;
    insert into public.campus_event_rsvps (event_id, user_id)
    values (v_payment.entity_id, v_payment.user_id)
    on conflict (event_id, user_id) do nothing;
    v_business_updated := true;
  end if;

  if not v_business_updated then
    return false;
  end if;

  update public.payment_transactions
  set status = 'completed',
      gateway_transaction_id = p_transaction_id,
      mpesa_receipt = p_mpesa_receipt,
      updated_at = now()
  where id = v_payment.id;
  return true;
end;
$$;

revoke all on function public.confirm_paylor_payment(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.confirm_paylor_payment(text, text, integer, text) to service_role;
revoke all on function public.admin_get_contact_exchange_details(uuid) from public, anon;
grant execute on function public.admin_get_contact_exchange_details(uuid) to authenticated;

drop policy if exists "Sellers or admins can update marketplace items" on public.marketplace_items;
create policy "Sellers or admins can update marketplace items"
  on public.marketplace_items for update
  to authenticated
  using (auth.uid() = seller_id or public.is_admin())
  with check (auth.uid() = seller_id or public.is_admin());

revoke insert, update on public.marketplace_items from authenticated;
grant insert (seller_id, item_name, caption, image_url, selling_price, status)
  on public.marketplace_items to authenticated;
grant update (status, admin_notes, updated_at)
  on public.marketplace_items to authenticated;

revoke all on function public.admin_update_intro_request(uuid, text) from public, anon;
grant execute on function public.admin_update_intro_request(uuid, text) to authenticated;
revoke all on function public.request_member_introduction(uuid, text) from public, anon;
grant execute on function public.request_member_introduction(uuid, text) to authenticated;
drop policy if exists "Requester or admin can update intro requests" on public.introduction_requests;
create policy "Admins can update introduction requests"
  on public.introduction_requests for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
revoke insert, update on public.introduction_requests from authenticated;

notify pgrst, 'reload schema';
