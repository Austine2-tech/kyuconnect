-- Run after updates_2026_12_23_orders_and_payments.sql, before releasing the matching app update.
begin;

-- 1. Tickets: remember how many were listed, and let the seller count sales made outside escrow.
alter table public.campus_events add column if not exists tickets_listed integer;
update public.campus_events set tickets_listed = tickets_total where tickets_listed is null;
alter table public.campus_events drop constraint if exists campus_events_tickets_total_check;
alter table public.campus_events add constraint campus_events_tickets_total_check
  check (tickets_total between 0 and 10000);

create or replace function public.guard_new_event()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  new.listing_fee_paid := false;
  if new.category = 'Ticket Sale' and new.entry_fee_kes <= 0 then
    raise exception using errcode = '22023', message = 'Enter the ticket price.';
  end if;
  if new.tickets_total < 1 then
    raise exception using errcode = '22023', message = 'Enter the number of tickets.';
  end if;
  new.tickets_listed := new.tickets_total;
  return new;
end $$;

create or replace function public.mark_ticket_sold(p_event_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.campus_events%rowtype; v_taken integer;
begin
  select * into v from public.campus_events where id = p_event_id for update;
  if not found or auth.uid() is null or (v.creator_id <> auth.uid() and not public.is_admin()) then
    raise exception using errcode = '42501', message = 'Only the seller can do this.';
  end if;
  if v.category <> 'Ticket Sale' or not v.listing_fee_paid then
    raise exception using errcode = '22023', message = 'These tickets are not on sale.';
  end if;
  select count(*) into v_taken from public.orders
  where event_id = v.id and status in ('awaiting_payment', 'paid', 'completed');
  if v.tickets_total - v_taken < 1 then
    raise exception using errcode = '55000', message = 'No unreserved tickets are left.';
  end if;
  update public.campus_events set tickets_total = tickets_total - 1 where id = v.id;
end $$;

-- 2. One open contact exchange per pair of members.
create or replace function public.request_member_introduction(p_target_id uuid, p_intro_message text)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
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
  if not exists (select 1 from public.profiles p where p.id = p_target_id and p.is_suspended = false) then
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

  -- A second tap, or a second request for the same partner, returns the one already open.
  perform pg_advisory_xact_lock(hashtext(v_user_id::text || p_target_id::text));
  select id into v_request_id from public.introduction_requests
  where requester_id = v_user_id and target_id = p_target_id and status in ('pending_payment', 'under_review')
  order by (status = 'under_review') desc, created_at desc limit 1;
  if v_request_id is not null then return v_request_id; end if;

  insert into public.introduction_requests (requester_id, target_id, intro_message, status, amount_kes)
  values (v_user_id, p_target_id, btrim(p_intro_message), 'pending_payment', 100)
  returning id into v_request_id;
  return v_request_id;
end $$;

-- Remove the unpaid copies already stored. A row with money or a claim against it is kept.
delete from public.introduction_requests r
where r.status = 'pending_payment'
  and exists (
    select 1 from public.introduction_requests k
    where k.requester_id = r.requester_id and k.target_id = r.target_id and k.id <> r.id
      and (k.status = 'under_review'
           or (k.status = 'pending_payment' and (k.created_at, k.id) > (r.created_at, r.id))))
  and not exists (
    select 1 from public.payment_transactions t
    where t.purpose = 'contact_exchange' and t.entity_id = r.id
      and (t.status = 'completed' or (t.status in ('initiating', 'pending') and t.created_at > now() - interval '1 day')))
  and not exists (
    select 1 from public.payment_proofs p
    where p.purpose = 'contact_exchange' and p.entity_id = r.id and p.status = 'pending');

-- 3. A member on the waiting list can nudge the admin, at most once every six hours.
create or replace function public.remind_admin(p_request_id uuid)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_ref text := 'Request ' || left(p_request_id::text, 8);
begin
  perform 1 from public.introduction_requests
  where id = p_request_id and requester_id = auth.uid() and status = 'under_review' for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'This request is not on the waiting list.';
  end if;
  if exists (select 1 from public.email_outbox
             where subject = 'KYU CONNECT: reminder, contact exchange waiting'
               and body like v_ref || '%' and created_at > now() - interval '6 hours') then
    return false;
  end if;
  perform public.queue_admin_email('KYU CONNECT: reminder, contact exchange waiting',
    v_ref || ' is paid and still waiting. Open the admin dashboard to complete it.');
  return true;
end $$;

-- 4. "I have paid". Returns approved, pending (saved for the admin, no matching money yet)
--    or invalid (no M-Pesa code in the text).
create or replace function public.submit_payment_proof(p_purpose text, p_entity_id uuid, p_proof text)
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
  v_code := public.mpesa_code_from(v_text);
  if v_code is null then return 'invalid'; end if;

  -- The M-Pesa prompt may already have approved this very payment.
  if exists (select 1 from public.payment_transactions
             where mpesa_receipt = v_code and status = 'completed' and user_id = v_user
               and purpose = p_purpose and entity_id = p_entity_id) then
    return 'approved';
  end if;
  if exists (select 1 from public.mpesa_receipts where code = v_code and used_by is not null)
     or exists (select 1 from public.payment_transactions where mpesa_receipt = v_code and status = 'completed') then
    raise exception using errcode = '23505',
      message = 'That transaction code already paid for something else. Consult the admin.';
  end if;
  v_due := public.proof_due(v_user, p_purpose, p_entity_id);

  v_repeat := exists (select 1 from public.payment_proofs where user_id = v_user and purpose = p_purpose
                      and entity_id = p_entity_id and status = 'pending' and receipt_code = v_code);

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
    format('We received your code %s for KES %s but it does not match a payment yet. The admin has been notified.', v_code, v_due));
  perform public.queue_admin_email('KYU CONNECT: payment to verify',
    format('A member says they paid KES %s (code %s). Check M-Pesa, then record the message or review it in the dashboard.', v_due, v_code));
  return 'pending';
end $$;

revoke all on function public.mark_ticket_sold(uuid), public.remind_admin(uuid),
  public.submit_payment_proof(text, uuid, text) from public, anon;
grant execute on function public.mark_ticket_sold(uuid), public.remind_admin(uuid),
  public.submit_payment_proof(text, uuid, text) to authenticated;

commit;
