-- Escrow orders, automatic payment matching, ticket sales, paid job posts,
-- sold items, email notifications and the admin work queue.
-- Run once in the Supabase SQL editor, after updates_2026_12_23_payment_confirmation_fix.sql,
-- and deploy the matching app code at the same time.
begin;

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.marketplace_items add column if not exists sold_at timestamptz;
grant select (sold_at) on public.marketplace_items to authenticated;
-- Status changes now go through mark_item_sold() and the order functions.
revoke update (status, updated_at) on public.marketplace_items from authenticated;

alter table public.campus_events
  add column if not exists tickets_total integer not null default 1 check (tickets_total between 1 and 10000),
  add column if not exists listing_fee_paid boolean not null default false;
alter table public.campus_events drop constraint if exists campus_events_category_check;
alter table public.campus_events add constraint campus_events_category_check
  check (category in ('Event', 'Birthday', 'Hike', 'Pool Party', 'Football Match', 'Ticket Sale'));
grant select (tickets_total, listing_fee_paid), insert (tickets_total) on public.campus_events to authenticated;

alter table public.hiring_jobs add column if not exists pay_amount_kes integer check (pay_amount_kes > 0);
grant insert (pay_amount_kes) on public.hiring_jobs to authenticated;
grant select (pay_amount_kes, created_by) on public.hiring_jobs to authenticated;

alter table public.payment_transactions add column if not exists needs_attention boolean not null default false;
alter table public.payment_transactions drop constraint if exists payment_transactions_purpose_check;
alter table public.payment_transactions add constraint payment_transactions_purpose_check
  check (purpose in ('contact_exchange', 'marketplace_escrow', 'marketplace_sale', 'event_entry',
                     'ticket_listing', 'job_posting', 'order'));
-- Only one prompt can be in flight per item; finished payments must not block a later one.
drop index if exists public.payment_transactions_one_active_per_entity;
create unique index payment_transactions_one_active_per_entity
  on public.payment_transactions (purpose, entity_id, user_id) where status in ('initiating', 'pending');

alter table public.payment_proofs
  add column if not exists receipt_code text,
  add column if not exists amount_kes integer;
alter table public.payment_proofs drop constraint if exists payment_proofs_purpose_check;
alter table public.payment_proofs add constraint payment_proofs_purpose_check
  check (purpose in ('contact_exchange', 'marketplace_escrow', 'marketplace_sale', 'event_entry',
                     'ticket_listing', 'job_posting', 'order'));

-- ---------------------------------------------------------------------------
-- New tables (written only through the functions below)
-- ---------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('item', 'ticket')),
  item_id uuid references public.marketplace_items(id) on delete set null,
  event_id uuid references public.campus_events(id) on delete set null,
  title text not null,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  price_kes integer not null check (price_kes > 0),
  fee_kes integer not null check (fee_kes > 0),
  total_kes integer not null check (total_kes > 0),
  status text not null default 'awaiting_payment'
    check (status in ('awaiting_payment', 'paid', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  delivered_at timestamptz,
  received_at timestamptz,
  closed_at timestamptz,
  closed_by uuid,
  admin_note text
);
create unique index if not exists orders_one_open_per_item
  on public.orders (item_id) where item_id is not null and status in ('awaiting_payment', 'paid');
create unique index if not exists orders_one_open_per_buyer_event
  on public.orders (event_id, buyer_id) where event_id is not null and status in ('awaiting_payment', 'paid');
alter table public.orders enable row level security;
revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;
drop policy if exists "Buyer, seller and admin can view orders" on public.orders;
create policy "Buyer, seller and admin can view orders" on public.orders for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid() or public.is_admin());

create table if not exists public.mpesa_receipts (
  code text primary key,
  amount_kes integer not null check (amount_kes > 0),
  recorded_by uuid, -- the admin, or null when the till reported it
  created_at timestamptz not null default now(),
  used_by uuid,
  used_at timestamptz
);
alter table public.mpesa_receipts enable row level security;
revoke all on public.mpesa_receipts from anon, authenticated;

create table if not exists public.email_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  attempts integer not null default 0
);
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Email queue
-- ---------------------------------------------------------------------------
create or replace function public.queue_email(p_user uuid, p_subject text, p_body text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  insert into public.email_outbox (user_id, subject, body)
  select p_user, p_subject, p_body where exists (select 1 from public.profiles where id = p_user)
$$;

create or replace function public.queue_admin_email(p_subject text, p_body text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  insert into public.email_outbox (user_id, subject, body)
  select id, p_subject, p_body from public.profiles where role = 'admin'
$$;

create or replace function public.take_pending_emails(p_limit integer default 10)
returns table (id bigint, email text, subject text, body text)
language sql security definer set search_path to 'public', 'pg_temp' as $$
  with picked as (
    select o.id from public.email_outbox o
    where o.sent_at is null and o.attempts < 5
      and (o.claimed_at is null or o.claimed_at < now() - interval '2 minutes')
    order by o.id limit least(greatest(p_limit, 1), 25)
    for update skip locked
  ), claimed as (
    update public.email_outbox o set claimed_at = now(), attempts = o.attempts + 1
    from picked where o.id = picked.id
    returning o.id, o.user_id, o.subject, o.body
  )
  select c.id, u.email::text, c.subject, c.body from claimed c join auth.users u on u.id = c.user_id
$$;

create or replace function public.finish_email(p_id bigint, p_ok boolean)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  update public.email_outbox
  set sent_at = case when p_ok then now() end, claimed_at = case when p_ok then claimed_at end
  where id = p_id
$$;

-- ---------------------------------------------------------------------------
-- What a member owes. The only place fees are calculated.
-- ---------------------------------------------------------------------------
create or replace function public.payment_quote(p_user uuid, p_purpose text, p_entity uuid)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_amount integer;
begin
  if p_purpose = 'contact_exchange' then
    select amount_kes into v_amount from public.introduction_requests
    where id = p_entity and requester_id = p_user and status = 'pending_payment';
  elsif p_purpose = 'marketplace_escrow' then
    select greatest(1, round(selling_price * 0.10))::integer into v_amount from public.marketplace_items
    where id = p_entity and seller_id = p_user and not seller_escrow_fee_paid and status = 'available';
  elsif p_purpose = 'ticket_listing' then
    select greatest(1, round(entry_fee_kes * 0.05))::integer into v_amount from public.campus_events
    where id = p_entity and creator_id = p_user and category = 'Ticket Sale'
      and not listing_fee_paid and entry_fee_kes > 0 and event_date > now();
  elsif p_purpose = 'job_posting' then
    select greatest(1, round(pay_amount_kes * 0.10))::integer into v_amount from public.hiring_jobs
    where id = p_entity and created_by = p_user and not is_approved and status = 'open'
      and pay_amount_kes is not null;
  elsif p_purpose = 'order' then
    select total_kes into v_amount from public.orders
    where id = p_entity and buyer_id = p_user and status = 'awaiting_payment';
  end if;
  if v_amount is null then
    raise exception using errcode = '22023', message = 'This payment is no longer due.';
  end if;
  return v_amount;
end $$;

-- Like payment_quote, but money already sent for a reservation that timed out can still be claimed.
create or replace function public.proof_due(p_user uuid, p_purpose text, p_entity uuid)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_amount integer;
begin
  if p_purpose = 'order' then
    select total_kes into v_amount from public.orders
    where id = p_entity and buyer_id = p_user and status = 'cancelled' and closed_by is null;
    if v_amount is not null then return v_amount; end if;
  end if;
  return public.payment_quote(p_user, p_purpose, p_entity);
end $$;

-- Applies a verified payment. Returns false when it can no longer be applied (for example
-- the item went to someone else), so an admin can refund it.
create or replace function public.apply_payment(
  p_purpose text, p_entity uuid, p_user uuid, p_amount integer, p_receipt text, p_phone text)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_due integer;
  v_order public.orders%rowtype;
  v_note text := '';
begin
  perform set_config('kyu.internal', 'on', true);

  if p_purpose = 'order' then
    select * into v_order from public.orders where id = p_entity and buyer_id = p_user for update;
    if not found or p_amount < v_order.total_kes then return false; end if;
    -- A reservation that timed out can still be honoured if nobody else took the item.
    if not (v_order.status = 'awaiting_payment'
            or (v_order.status = 'cancelled' and v_order.closed_by is null)) then
      return false;
    end if;
    if v_order.kind = 'item' then
      perform 1 from public.marketplace_items where id = v_order.item_id and status = 'available' for update;
      if not found or exists (select 1 from public.orders o where o.item_id = v_order.item_id
                              and o.id <> v_order.id and o.status in ('awaiting_payment', 'paid')) then
        return false;
      end if;
    else
      perform 1 from public.campus_events where id = v_order.event_id for update;
      if not found
         or exists (select 1 from public.orders o where o.event_id = v_order.event_id and o.buyer_id = p_user
                    and o.id <> v_order.id and o.status in ('awaiting_payment', 'paid'))
         or (select count(*) from public.orders o where o.event_id = v_order.event_id and o.id <> v_order.id
             and o.status in ('awaiting_payment', 'paid', 'completed'))
            >= (select tickets_total from public.campus_events where id = v_order.event_id) then
        return false;
      end if;
    end if;
    update public.orders set status = 'paid', paid_at = now(), closed_at = null where id = v_order.id;
    if v_order.kind = 'item' then
      update public.marketplace_items set status = 'in_escrow', updated_at = now() where id = v_order.item_id;
    end if;
    perform public.queue_email(v_order.seller_id, 'KYU CONNECT: buyer has paid the admin',
      format('The buyer of "%s" has paid KES %s to KYU CONNECT. Please deliver now. The admin pays you KES %s once delivery is confirmed.',
             v_order.title, v_order.total_kes, v_order.price_kes));
    perform public.queue_admin_email('KYU CONNECT: new escrow order',
      format('"%s" is paid (KES %s) and waiting for delivery.', v_order.title, v_order.total_kes));
    v_note := ' The admin is holding your money until you receive your purchase.';
  else
    begin
      v_due := public.payment_quote(p_user, p_purpose, p_entity);
    exception when others then
      return false;
    end;
    if p_amount < v_due then return false; end if;

    if p_purpose = 'contact_exchange' then
      update public.introduction_requests
      set status = 'under_review', mpesa_code = p_receipt, mpesa_phone = nullif(p_phone, '')
      where id = p_entity;
      perform public.queue_admin_email('KYU CONNECT: contact exchange waiting',
        'A member has paid for a contact exchange. Open the admin dashboard to complete it.');
      v_note := ' Please wait patiently for the admin to exchange your contacts.';
    elsif p_purpose = 'marketplace_escrow' then
      update public.marketplace_items
      set seller_escrow_fee_paid = true, seller_escrow_paid_at = now(), is_approved = true, updated_at = now()
      where id = p_entity;
      v_note := ' Your item is now listed in the Marketplace.';
    elsif p_purpose = 'ticket_listing' then
      update public.campus_events set listing_fee_paid = true where id = p_entity;
      v_note := ' Your tickets are now on sale.';
    elsif p_purpose = 'job_posting' then
      update public.hiring_jobs set is_approved = true where id = p_entity;
      v_note := ' Your job opening is now posted.';
    end if;
  end if;

  perform public.queue_email(p_user, 'KYU CONNECT: payment approved',
    format('Your payment of KES %s has been verified and approved.%s', p_amount, v_note));
  return true;
end $$;

create or replace function public.confirm_paylor_payment(
  p_reference text, p_transaction_id text, p_amount_kes integer, p_mpesa_receipt text)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_payment public.payment_transactions%rowtype;
  v_applied boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'Service role access is required.';
  end if;
  select * into v_payment from public.payment_transactions where reference = p_reference for update;
  if not found or p_transaction_id is null or p_amount_kes is distinct from v_payment.amount_kes then
    return false;
  end if;
  if v_payment.status = 'completed' then
    return v_payment.gateway_transaction_id = p_transaction_id;
  end if;
  -- The member may already have been approved for this same money by pasting its code.
  if nullif(p_mpesa_receipt, '') is not null and exists (
       select 1 from public.payment_transactions t where t.id <> v_payment.id and t.status = 'completed'
         and t.mpesa_receipt = p_mpesa_receipt and t.user_id = v_payment.user_id
         and t.purpose = v_payment.purpose and t.entity_id = v_payment.entity_id) then
    update public.payment_transactions
    set status = 'completed', gateway_transaction_id = p_transaction_id, updated_at = now()
    where id = v_payment.id;
    return true;
  end if;
  if nullif(p_mpesa_receipt, '') is not null and exists (
       select 1 from public.payment_transactions t where t.id <> v_payment.id and t.status = 'completed'
         and t.mpesa_receipt = p_mpesa_receipt and t.user_id = v_payment.user_id) then
    update public.payment_transactions
    set status = 'failed', gateway_transaction_id = p_transaction_id, updated_at = now()
    where id = v_payment.id;
    return true;
  end if;
  -- A code that already paid for something else cannot pay twice.
  if nullif(p_mpesa_receipt, '') is not null and exists (
       select 1 from public.payment_transactions t where t.id <> v_payment.id and t.status = 'completed'
         and t.mpesa_receipt = p_mpesa_receipt) then
    v_applied := false;
  else
    -- A success that arrives after a timeout is still money received.
    v_applied := public.apply_payment(v_payment.purpose, v_payment.entity_id, v_payment.user_id,
                                      v_payment.amount_kes, p_mpesa_receipt, v_payment.payer_phone);
  end if;
  update public.mpesa_receipts set used_by = v_payment.id, used_at = now()
  where code = p_mpesa_receipt and used_by is null;
  update public.payment_proofs set status = 'approved', reviewed_at = now()
  where v_applied and status = 'pending' and user_id = v_payment.user_id
    and purpose = v_payment.purpose and entity_id = v_payment.entity_id;
  update public.payment_transactions
  set status = 'completed', gateway_transaction_id = p_transaction_id, mpesa_receipt = p_mpesa_receipt,
      needs_attention = not v_applied, updated_at = now()
  where id = v_payment.id;
  if not v_applied then
    perform public.queue_admin_email('KYU CONNECT: payment needs a refund or review',
      format('Payment %s (KES %s) arrived but could not be applied.', v_payment.reference, v_payment.amount_kes));
  end if;
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- "I have paid": match the pasted code against money the admin has received.
-- ---------------------------------------------------------------------------
create or replace function public.mpesa_code_from(p_text text)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select m[1] from regexp_matches(upper(coalesce(p_text, '')), '\m([A-Z0-9]{10})\M', 'g') as m
  where m[1] ~ '[A-Z]' and m[1] ~ '[0-9]'
  limit 1
$$;

create or replace function public.record_manual_payment(p_proof public.payment_proofs, p_amount integer)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.apply_payment(p_proof.purpose, p_proof.entity_id, p_proof.user_id, p_amount,
                              p_proof.receipt_code, '') then
    return false;
  end if;
  insert into public.payment_transactions
    (reference, user_id, purpose, entity_id, amount_kes, payer_phone, gateway_transaction_id, mpesa_receipt, status)
  values
    ('MAN-' || upper(replace(gen_random_uuid()::text, '-', '')), p_proof.user_id, p_proof.purpose,
     p_proof.entity_id, p_amount, '', 'MANUAL-' || p_proof.id, p_proof.receipt_code, 'completed');
  return true;
end $$;

create or replace function public.match_payment_proof(p_proof_id uuid)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_proof public.payment_proofs%rowtype;
  v_receipt public.mpesa_receipts%rowtype;
begin
  select * into v_proof from public.payment_proofs where id = p_proof_id and status = 'pending' for update;
  if not found or v_proof.receipt_code is null then return false; end if;
  select * into v_receipt from public.mpesa_receipts
  where code = v_proof.receipt_code and used_by is null for update;
  if not found or v_receipt.amount_kes < coalesce(v_proof.amount_kes, 2147483647) then return false; end if;
  if not public.record_manual_payment(v_proof, v_receipt.amount_kes) then return false; end if;
  update public.mpesa_receipts set used_by = v_proof.id, used_at = now() where code = v_receipt.code;
  update public.payment_proofs set status = 'approved', reviewed_at = now() where id = v_proof.id;
  return true;
end $$;

drop function if exists public.submit_payment_proof(text, uuid, text);
create function public.submit_payment_proof(p_purpose text, p_entity_id uuid, p_proof text)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_user uuid := auth.uid();
  v_text text := btrim(coalesce(p_proof, ''));
  v_code text;
  v_due integer;
  v_id uuid;
  v_repeat boolean;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Sign in first.'; end if;
  if char_length(v_text) < 5 then
    raise exception using errcode = '22023', message = 'Paste the M-Pesa transaction code or the full confirmation message.';
  end if;
  v_due := public.proof_due(v_user, p_purpose, p_entity_id);
  v_code := public.mpesa_code_from(v_text);
  if v_code is not null and (
       exists (select 1 from public.mpesa_receipts where code = v_code and used_by is not null)
       or exists (select 1 from public.payment_transactions where mpesa_receipt = v_code and status = 'completed')) then
    raise exception using errcode = '23505', message = 'That transaction code has already been used.';
  end if;

  v_repeat := exists (select 1 from public.payment_proofs where user_id = v_user and purpose = p_purpose
                      and entity_id = p_entity_id and status = 'pending' and receipt_code is not distinct from v_code);

  insert into public.payment_proofs (user_id, purpose, entity_id, proof_text, receipt_code, amount_kes)
  values (v_user, p_purpose, p_entity_id, left(v_text, 1000), v_code, v_due)
  on conflict (user_id, purpose, entity_id) where status = 'pending'
    do update set proof_text = excluded.proof_text, receipt_code = excluded.receipt_code,
                  amount_kes = excluded.amount_kes, created_at = now()
  returning id into v_id;

  if public.match_payment_proof(v_id) then return 'approved'; end if;
  -- Repeating a claim, or many claims in an hour, must not flood inboxes.
  if v_repeat or (select count(*) from public.email_outbox
                  where user_id = v_user and created_at > now() - interval '1 hour') >= 6 then
    return 'pending';
  end if;

  perform public.queue_email(v_user, 'KYU CONNECT: we are checking your payment',
    format('We received your payment details for KES %s. The admin has been notified. You will get another email once it is approved.', v_due));
  perform public.queue_admin_email('KYU CONNECT: payment to verify',
    format('A member says they paid KES %s (code %s). Record the M-Pesa message you received, or review it in the dashboard.',
           v_due, coalesce(v_code, 'not found in the text')));
  return 'pending';
end $$;

-- Stores money received on the till and approves a member who is waiting with that code.
create or replace function public.record_receipt(p_code text, p_amount integer, p_by uuid)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_proof record;
begin
  insert into public.mpesa_receipts (code, amount_kes, recorded_by) values (p_code, p_amount, p_by)
  on conflict (code) do update set amount_kes = excluded.amount_kes where public.mpesa_receipts.used_by is null;
  for v_proof in select id from public.payment_proofs where status = 'pending' and receipt_code = p_code order by created_at loop
    if public.match_payment_proof(v_proof.id) then return 1; end if;
  end loop;
  return 0;
end $$;

create or replace function public.service_record_receipt(p_code text, p_amount_kes integer)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'Service role access is required.';
  end if;
  if p_code !~ '^[A-Z0-9]{10}$' or coalesce(p_amount_kes, 0) <= 0 then return 0; end if;
  -- Already counted, for example by an M-Pesa prompt that paid into the same till.
  if exists (select 1 from public.payment_transactions where mpesa_receipt = p_code and status = 'completed') then
    return 0;
  end if;
  return public.record_receipt(p_code, p_amount_kes, null);
end $$;

create or replace function public.admin_record_mpesa_receipt(p_message text, p_amount_kes integer default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_code text := public.mpesa_code_from(p_message);
  v_amount integer := p_amount_kes;
  v_matched integer;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  if v_code is null then
    raise exception using errcode = '22023', message = 'No 10-character M-Pesa code was found in that message.';
  end if;
  if v_amount is null then
    v_amount := floor(replace(substring(p_message from '(?i)ksh\.?\s*([0-9][0-9,]*(\.[0-9]+)?)'), ',', '')::numeric)::integer;
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception using errcode = '22023', message = 'Enter the amount received.';
  end if;
  if exists (select 1 from public.payment_transactions where mpesa_receipt = v_code and status = 'completed') then
    raise exception using errcode = '23505', message = 'That code already paid for something.';
  end if;
  v_matched := public.record_receipt(v_code, v_amount, auth.uid());
  return jsonb_build_object('code', v_code, 'amount_kes', v_amount, 'matched', v_matched);
end $$;

create or replace function public.admin_review_payment_proof(p_proof_id uuid, p_approve boolean, p_note text default null)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.payment_proofs%rowtype;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Only admins can review payments.'; end if;
  select * into v from public.payment_proofs where id = p_proof_id and status = 'pending' for update;
  if not found then return false; end if;
  if p_approve then
    if v.receipt_code is not null and exists (
         select 1 from public.payment_transactions where mpesa_receipt = v.receipt_code and status = 'completed') then
      raise exception using errcode = '23505', message = 'That code already paid for something.';
    end if;
    if not public.record_manual_payment(v, public.proof_due(v.user_id, v.purpose, v.entity_id)) then
      raise exception using errcode = '55000', message = 'This payment can no longer be applied. Reject it and refund the member.';
    end if;
    update public.mpesa_receipts set used_by = v.id, used_at = now() where code = v.receipt_code and used_by is null;
  else
    perform public.queue_email(v.user_id, 'KYU CONNECT: payment not verified',
      'We could not verify your payment details. Check the transaction code and try again, or contact Support.');
  end if;
  update public.payment_proofs
  set status = case when p_approve then 'approved' else 'rejected' end,
      admin_note = left(p_note, 300), reviewed_at = now(), reviewed_by = auth.uid()
  where id = v.id;
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- Orders (escrow)
-- ---------------------------------------------------------------------------
create or replace function public.release_stale_orders()
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  update public.orders o set status = 'cancelled', closed_at = now()
  where o.status = 'awaiting_payment' and o.created_at < now() - interval '15 minutes'
    and not exists (select 1 from public.payment_transactions t where t.purpose = 'order' and t.entity_id = o.id
                    and t.status in ('initiating', 'pending') and t.created_at > now() - interval '15 minutes')
    and not exists (select 1 from public.payment_proofs p where p.purpose = 'order' and p.entity_id = o.id and p.status = 'pending')
$$;

create or replace function public.create_order(p_kind text, p_target uuid)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_user uuid := auth.uid();
  v_item public.marketplace_items%rowtype;
  v_event public.campus_events%rowtype;
  v_price integer;
  v_fee integer;
  v_id uuid;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'Sign in first.'; end if;
  perform public.release_stale_orders();

  if p_kind = 'item' then
    select * into v_item from public.marketplace_items where id = p_target for update;
    if not found or not v_item.is_approved or not v_item.seller_escrow_fee_paid then
      raise exception using errcode = 'P0002', message = 'This item is not available.';
    end if;
    if v_item.seller_id = v_user then raise exception using errcode = '22023', message = 'You cannot buy your own item.'; end if;
    select id into v_id from public.orders where item_id = p_target and buyer_id = v_user and status = 'awaiting_payment';
    if v_id is not null then return v_id; end if;
    if v_item.status <> 'available' or exists (select 1 from public.orders where item_id = p_target and status in ('awaiting_payment', 'paid')) then
      raise exception using errcode = '55000', message = 'Someone else is already buying this item.';
    end if;
    v_price := greatest(1, round(v_item.selling_price))::integer;
    v_fee := greatest(1, round(v_price * 0.10))::integer;
    insert into public.orders (kind, item_id, title, buyer_id, seller_id, price_kes, fee_kes, total_kes)
    values ('item', v_item.id, v_item.item_name, v_user, v_item.seller_id, v_price, v_fee, v_price + v_fee)
    returning id into v_id;
  elsif p_kind = 'ticket' then
    select * into v_event from public.campus_events where id = p_target for update;
    if not found or v_event.category <> 'Ticket Sale' or not v_event.listing_fee_paid or v_event.event_date <= now() then
      raise exception using errcode = 'P0002', message = 'These tickets are not on sale.';
    end if;
    if v_event.creator_id = v_user then raise exception using errcode = '22023', message = 'You cannot buy your own ticket.'; end if;
    select id into v_id from public.orders where event_id = p_target and buyer_id = v_user and status = 'awaiting_payment';
    if v_id is not null then return v_id; end if;
    if exists (select 1 from public.orders where event_id = p_target and buyer_id = v_user and status = 'paid') then
      raise exception using errcode = '55000', message = 'You already have a ticket order in escrow.';
    end if;
    if (select count(*) from public.orders where event_id = p_target and status in ('awaiting_payment', 'paid', 'completed')) >= v_event.tickets_total then
      raise exception using errcode = '55000', message = 'These tickets are sold out.';
    end if;
    v_price := v_event.entry_fee_kes;
    v_fee := greatest(1, round(v_price * 0.05))::integer;
    insert into public.orders (kind, event_id, title, buyer_id, seller_id, price_kes, fee_kes, total_kes)
    values ('ticket', v_event.id, v_event.title, v_user, v_event.creator_id, v_price, v_fee, v_price + v_fee)
    returning id into v_id;
  else
    raise exception using errcode = '22023', message = 'Unknown order type.';
  end if;
  return v_id;
end $$;

create or replace function public.update_my_order(p_order_id uuid, p_action text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.orders%rowtype;
begin
  select * into v from public.orders where id = p_order_id for update;
  if not found or auth.uid() is null then raise exception using errcode = 'P0002', message = 'Order not found.'; end if;
  if p_action = 'delivered' and v.seller_id = auth.uid() and v.status = 'paid' then
    update public.orders set delivered_at = now() where id = v.id;
    perform public.queue_email(v.buyer_id, 'KYU CONNECT: seller marked your order delivered',
      format('The seller says "%s" was delivered. Confirm you received it in the app, or contact Support if you did not.', v.title));
  elsif p_action = 'received' and v.buyer_id = auth.uid() and v.status = 'paid' then
    update public.orders set received_at = now() where id = v.id;
    perform public.queue_admin_email('KYU CONNECT: buyer confirmed delivery',
      format('The buyer received "%s". Pay the seller KES %s and mark the order complete.', v.title, v.price_kes));
  elsif p_action = 'cancel' and v.buyer_id = auth.uid() and v.status = 'awaiting_payment' then
    if exists (select 1 from public.payment_transactions where purpose = 'order' and entity_id = v.id and status in ('initiating', 'pending'))
       or exists (select 1 from public.payment_proofs where purpose = 'order' and entity_id = v.id and status = 'pending') then
      raise exception using errcode = '55000', message = 'A payment for this order is being checked. Wait for the result.';
    end if;
    update public.orders set status = 'cancelled', closed_at = now(), closed_by = auth.uid() where id = v.id;
  else
    raise exception using errcode = '42501', message = 'That action is not available for this order.';
  end if;
end $$;

create or replace function public.admin_close_order(p_order_id uuid, p_outcome text, p_note text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.orders%rowtype;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  if p_outcome not in ('completed', 'cancelled') then raise exception using errcode = '22023', message = 'Invalid outcome.'; end if;
  select * into v from public.orders where id = p_order_id for update;
  if not found or v.status not in ('awaiting_payment', 'paid') or (p_outcome = 'completed' and v.status <> 'paid') then
    raise exception using errcode = 'P0002', message = 'This order cannot be closed that way.';
  end if;
  perform set_config('kyu.internal', 'on', true);
  update public.orders set status = p_outcome, closed_at = now(), closed_by = auth.uid(), admin_note = left(p_note, 300) where id = v.id;
  if v.item_id is not null and v.status = 'paid' then
    update public.marketplace_items
    set status = case when p_outcome = 'completed' then 'sold' else 'available' end,
        sold_at = case when p_outcome = 'completed' then now() end, updated_at = now()
    where id = v.item_id;
  end if;
  if p_outcome = 'completed' then
    perform public.queue_email(v.buyer_id, 'KYU CONNECT: order complete', format('Your order "%s" is complete.', v.title));
    perform public.queue_email(v.seller_id, 'KYU CONNECT: you have been paid',
      format('"%s" is complete. The admin has paid you KES %s.', v.title, v.price_kes));
  elsif v.status = 'paid' then
    perform public.queue_email(v.buyer_id, 'KYU CONNECT: order cancelled and refunded',
      format('"%s" was cancelled. The admin is returning your KES %s.', v.title, v.total_kes));
    perform public.queue_email(v.seller_id, 'KYU CONNECT: order cancelled', format('The order for "%s" was cancelled.', v.title));
  end if;
end $$;

-- Which items are being bought and how many tickets are taken (no buyer identities).
create or replace function public.get_reservations()
returns table (item_id uuid, event_id uuid, taken bigint)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null then return; end if;
  perform public.release_stale_orders();
  return query
    select o.item_id, o.event_id, count(*) from public.orders o
    where (o.event_id is not null and o.status in ('awaiting_payment', 'paid', 'completed'))
       or (o.item_id is not null and o.status in ('awaiting_payment', 'paid'))
    group by o.item_id, o.event_id;
end $$;

-- ---------------------------------------------------------------------------
-- Sold items
-- ---------------------------------------------------------------------------
create or replace function public.mark_item_sold(p_item_id uuid, p_remove boolean default false)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.marketplace_items%rowtype;
begin
  select * into v from public.marketplace_items where id = p_item_id for update;
  if not found or auth.uid() is null or (v.seller_id <> auth.uid() and not public.is_admin()) then
    raise exception using errcode = '42501', message = 'Only the seller can do this.';
  end if;
  perform public.release_stale_orders();
  if exists (select 1 from public.orders where item_id = v.id and status in ('awaiting_payment', 'paid')) then
    raise exception using errcode = '55000', message = 'A buyer is paying through the admin. It stays listed until that order is closed.';
  end if;
  if p_remove then
    delete from public.marketplace_items where id = v.id;
  else
    perform set_config('kyu.internal', 'on', true);
    update public.marketplace_items set status = 'sold', sold_at = now(), updated_at = now() where id = v.id;
  end if;
end $$;

create or replace function public.purge_sold_items()
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  delete from public.marketplace_items where status = 'sold' and sold_at < now() - interval '3 days'
$$;

create or replace function public.prevent_marketplace_changes_during_payment()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if coalesce(current_setting('kyu.internal', true), '') <> 'on' and (
       exists (select 1 from public.orders where item_id = old.id and status in ('awaiting_payment', 'paid'))
       or exists (select 1 from public.payment_transactions where purpose = 'marketplace_escrow'
                  and entity_id = old.id and status in ('initiating', 'pending')
                  and created_at > now() - interval '15 minutes')) then
    if tg_op = 'DELETE' then
      raise exception using errcode = '55000', message = 'This listing has a payment in progress and cannot be removed yet.';
    end if;
    if new.status is distinct from old.status or new.selling_price is distinct from old.selling_price then
      raise exception using errcode = '55000', message = 'This listing has a payment in progress and cannot be changed yet.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------------------------------------------------------------------------
-- Events: tickets need a paid listing; every other fee is paid at the venue.
-- ---------------------------------------------------------------------------
create or replace function public.guard_new_event()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  new.listing_fee_paid := false;
  if new.category = 'Ticket Sale' and new.entry_fee_kes <= 0 then
    raise exception using errcode = '22023', message = 'Enter the ticket price.';
  end if;
  return new;
end $$;
drop trigger if exists campus_events_guard_insert on public.campus_events;
create trigger campus_events_guard_insert before insert on public.campus_events
  for each row execute function public.guard_new_event();

create or replace function public.prevent_paid_event_deletion()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if exists (select 1 from public.orders where event_id = old.id and status in ('awaiting_payment', 'paid')) then
    raise exception using errcode = '55000', message = 'Ticket orders are still open for this post.';
  end if;
  return old;
end $$;

drop policy if exists "Authenticated users can view campus events" on public.campus_events;
create policy "Authenticated users can view campus events" on public.campus_events for select to authenticated
  using (category <> 'Ticket Sale' or listing_fee_paid or creator_id = auth.uid() or public.is_admin());

drop policy if exists "Users can RSVP to free events" on public.campus_event_rsvps;
drop policy if exists "Users can toggle own rsvp" on public.campus_event_rsvps;
drop policy if exists "Members can RSVP" on public.campus_event_rsvps;
create policy "Members can RSVP" on public.campus_event_rsvps for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.campus_events e where e.id = event_id and e.category <> 'Ticket Sale'));

-- ---------------------------------------------------------------------------
-- Hiring: a paid post goes live on its own.
-- ---------------------------------------------------------------------------
create or replace function public.guard_new_job()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if new.pay_amount_kes is null then
    raise exception using errcode = '22023', message = 'Enter the pay amount in KES.';
  end if;
  new.pay_rate := 'KES ' || to_char(new.pay_amount_kes, 'FM999,999,999') || ' '
    || coalesce(substring(new.pay_rate from '(per shift|per day|per week|per month|for the job)$'), 'for the job');
  new.is_approved := false;
  return new;
end $$;
drop trigger if exists hiring_jobs_guard_insert on public.hiring_jobs;
create trigger hiring_jobs_guard_insert before insert on public.hiring_jobs
  for each row execute function public.guard_new_job();

-- ---------------------------------------------------------------------------
-- Contact exchange
-- ---------------------------------------------------------------------------
-- The admin needs both numbers while the request is still pending, to complete the exchange.
create or replace function public.admin_get_contact_exchange_details(p_request_id uuid)
returns table (requester_name text, requester_phone text, target_name text, target_phone text)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  return query
  select a.full_name, a.whatsapp_phone, b.full_name, b.whatsapp_phone
  from public.introduction_requests r
  join public.profiles a on a.id = r.requester_id
  join public.profiles b on b.id = r.target_id
  where r.id = p_request_id and r.status in ('under_review', 'approved')
    and exists (select 1 from public.payment_transactions t
                where t.purpose = 'contact_exchange' and t.entity_id = r.id and t.status = 'completed');
end $$;

create or replace function public.notify_exchange_decision()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.status is distinct from old.status and new.status = 'declined' then
    update public.payment_transactions set needs_attention = true, updated_at = now()
    where purpose = 'contact_exchange' and entity_id = new.id and status = 'completed';
  end if;
  if new.status is distinct from old.status and new.status in ('approved', 'declined') then
    perform public.queue_email(new.requester_id, 'KYU CONNECT: contact exchange update',
      case when new.status = 'approved' then 'The admin has completed your contact exchange.'
           else 'Your contact exchange was declined. Contact Support about your payment.' end);
  end if;
  return new;
end $$;
drop trigger if exists introduction_requests_notify on public.introduction_requests;
create trigger introduction_requests_notify after update on public.introduction_requests
  for each row execute function public.notify_exchange_decision();

-- ---------------------------------------------------------------------------
-- Admin work queue
-- ---------------------------------------------------------------------------
create or replace function public.admin_pending_work()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  perform public.release_stale_orders();
  return jsonb_build_object(
    'escrow', (select coalesce(jsonb_agg(x order by x.paid_at), '[]') from (
        select o.id, o.kind, o.title, o.price_kes, o.total_kes, o.paid_at, o.delivered_at, o.received_at,
               b.full_name as buyer, b.whatsapp_phone as buyer_phone, s.full_name as seller, s.whatsapp_phone as seller_phone
        from public.orders o join public.profiles b on b.id = o.buyer_id join public.profiles s on s.id = o.seller_id
        where o.status = 'paid') x),
    'orders', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select o.id, o.kind, o.title, o.total_kes, o.created_at, b.full_name as buyer, s.full_name as seller
        from public.orders o join public.profiles b on b.id = o.buyer_id join public.profiles s on s.id = o.seller_id
        where o.status = 'awaiting_payment') x),
    'payments', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select p.id, p.purpose, p.proof_text, p.receipt_code, p.amount_kes, p.created_at, m.full_name as member, m.user_code
        from public.payment_proofs p join public.profiles m on m.id = p.user_id where p.status = 'pending') x),
    'refunds', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select t.id, t.reference, t.purpose, t.amount_kes, t.mpesa_receipt, t.payer_phone, t.created_at, m.full_name as member
        from public.payment_transactions t join public.profiles m on m.id = t.user_id where t.needs_attention) x),
    'exchanges', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select r.id, r.intro_message, r.created_at, a.full_name as requester, b.full_name as target
        from public.introduction_requests r
        join public.profiles a on a.id = r.requester_id join public.profiles b on b.id = r.target_id
        where r.status = 'under_review') x),
    'tickets', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select t.id, t.category, t.subject, t.message, t.created_at, m.full_name as member
        from public.support_tickets t left join public.profiles m on m.id = t.user_id
        where t.status <> 'resolved') x),
    'cases', (select coalesce(jsonb_agg(x order by x.created_at), '[]') from (
        select r.id, r.reason, r.details, r.created_at, a.full_name as reporter, b.full_name as reported
        from public.safety_reports r
        left join public.profiles a on a.id = r.reporter_id left join public.profiles b on b.id = r.reported_user_id
        where r.status = 'open') x),
    'collections', (select coalesce(jsonb_agg(x order by x.collection_requested_at), '[]') from (
        select i.id, i.sector, i.title, i.location, i.collection_status, i.collection_requested_at, m.full_name as member
        from public.lost_found_items i left join public.profiles m on m.id = i.collection_requested_by
        where i.collection_status in ('requested', 'admin_confirmed')) x)
  );
end $$;

create or replace function public.admin_resolve(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  if p_kind = 'tickets' then
    update public.support_tickets set status = 'resolved', replied_by = auth.uid(), updated_at = now() where id = p_id;
  elsif p_kind = 'cases' then
    update public.safety_reports set status = 'resolved' where id = p_id;
  elsif p_kind = 'refunds' then
    update public.payment_transactions set needs_attention = false, updated_at = now() where id = p_id;
  else
    raise exception using errcode = '22023', message = 'Unknown item.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Who may call what (Supabase grants new functions to everyone by default)
-- ---------------------------------------------------------------------------
revoke all on function
  public.queue_email(uuid, text, text), public.queue_admin_email(text, text),
  public.take_pending_emails(integer), public.finish_email(bigint, boolean),
  public.proof_due(uuid, text, uuid), public.payment_quote(uuid, text, uuid), public.apply_payment(text, uuid, uuid, integer, text, text),
  public.confirm_paylor_payment(text, text, integer, text), public.mpesa_code_from(text),
  public.record_manual_payment(public.payment_proofs, integer), public.match_payment_proof(uuid),
  public.record_receipt(text, integer, uuid), public.service_record_receipt(text, integer),
  public.release_stale_orders(), public.purge_sold_items(), public.notify_exchange_decision(),
  public.guard_new_event(), public.guard_new_job(),
  public.prevent_marketplace_changes_during_payment(), public.prevent_paid_event_deletion()
from public, anon, authenticated;
grant execute on function
  public.take_pending_emails(integer), public.finish_email(bigint, boolean),
  public.payment_quote(uuid, text, uuid), public.confirm_paylor_payment(text, text, integer, text),
  public.service_record_receipt(text, integer)
to service_role;

revoke all on function
  public.submit_payment_proof(text, uuid, text), public.admin_record_mpesa_receipt(text, integer),
  public.admin_review_payment_proof(uuid, boolean, text), public.create_order(text, uuid),
  public.update_my_order(uuid, text), public.admin_close_order(uuid, text, text),
  public.get_reservations(), public.mark_item_sold(uuid, boolean),
  public.admin_pending_work(), public.admin_resolve(text, uuid),
  public.admin_get_contact_exchange_details(uuid)
from public, anon;
grant execute on function
  public.submit_payment_proof(text, uuid, text), public.admin_record_mpesa_receipt(text, integer),
  public.admin_review_payment_proof(uuid, boolean, text), public.create_order(text, uuid),
  public.update_my_order(uuid, text), public.admin_close_order(uuid, text, text),
  public.get_reservations(), public.mark_item_sold(uuid, boolean),
  public.admin_pending_work(), public.admin_resolve(text, uuid),
  public.admin_get_contact_exchange_details(uuid)
to authenticated;
grant execute on function public.purge_sold_items() to authenticated;

-- Listings that already paid their fee go live.
select set_config('kyu.internal', 'on', true);
update public.marketplace_items set is_approved = true where seller_escrow_fee_paid and not is_approved;

commit;

-- Optional: delete sold items every hour even when nobody opens the Marketplace.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('purge-sold-items', '7 * * * *', 'select public.purge_sold_items()');
exception when others then
  raise notice 'pg_cron is not available; sold items are removed when the Marketplace is opened.';
end $$;
