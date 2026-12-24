-- Contact exchange delivery, Umalaya phone requirement, a cleaner payment queue and no ticket selling. Safe to run again.
begin;

alter table public.introduction_requests add column if not exists contacts_sent_at timestamptz;

-- ---------------------------------------------------------------------------
-- 1. "Mark exchanged" sends each member the other's number in Messages
-- ---------------------------------------------------------------------------
create or replace function public.admin_send_exchange_contacts(p_request_id uuid)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v public.introduction_requests%rowtype;
  a public.profiles%rowtype;
  b public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  select * into v from public.introduction_requests where id = p_request_id for update;
  if not found or v.status not in ('under_review', 'approved') or not exists (
       select 1 from public.payment_transactions t
       where t.purpose = 'contact_exchange' and t.entity_id = p_request_id and t.status = 'completed') then
    raise exception using errcode = 'P0002', message = 'Only a paid request can be exchanged.';
  end if;
  if v.contacts_sent_at is not null then
    raise exception using errcode = '55000', message = 'These contacts were already sent.';
  end if;
  select * into a from public.profiles where id = v.requester_id;
  select * into b from public.profiles where id = v.target_id;
  if nullif(btrim(a.whatsapp_phone), '') is null or nullif(btrim(b.whatsapp_phone), '') is null then
    raise exception using errcode = '22023', message = format('%s has no phone number saved. Ask them to add it in Profile first.',
      case when nullif(btrim(a.whatsapp_phone), '') is null then a.full_name else b.full_name end);
  end if;

  insert into public.direct_messages (sender_id, recipient_id, context, body) values
    (auth.uid(), a.id, 'direct', format('Your Umalaya contact exchange is complete. Your partner%s agreed to share: %s',
       coalesce(' (' || b.umalaya_id || ')', ''), btrim(b.whatsapp_phone))),
    (auth.uid(), b.id, 'direct', format('Your Umalaya contact exchange is complete. Your partner%s agreed to share: %s',
       coalesce(' (' || a.umalaya_id || ')', ''), btrim(a.whatsapp_phone)));

  update public.introduction_requests
  set contacts_sent_at = now(), status = 'approved', admin_notes = 'Admin confirmed both members agreed to exchange contacts.'
  where id = v.id;
  perform public.queue_email(v.target_id, 'KYU CONNECT: contact exchange update',
    'Your contact exchange is complete. Open Messages in KYU CONNECT to see the number.');
  return true;
end $$;

create or replace function public.admin_update_intro_request(p_request_id uuid, p_status text)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  if p_status = 'approved' then
    if not exists (select 1 from public.introduction_requests where id = p_request_id and status = 'under_review') then
      raise exception using errcode = 'P0002', message = 'Only a paid request awaiting review can be approved or declined.';
    end if;
    return public.admin_send_exchange_contacts(p_request_id);
  end if;
  if p_status <> 'declined' then raise exception using errcode = '22023', message = 'Invalid introduction request status.'; end if;
  update public.introduction_requests
  set status = 'declined', admin_notes = 'Contact exchange request declined by Admin.'
  where id = p_request_id and status = 'under_review';
  if not found then
    raise exception using errcode = 'P0002', message = 'Only a paid request awaiting review can be approved or declined.';
  end if;
  return true;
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
      case when new.status = 'approved' then 'Your contact exchange is complete. Open Messages in KYU CONNECT to see the number.'
           else 'Your contact exchange was declined. Contact Support about your payment.' end);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. A phone number is required to list in Umalaya or ask for an exchange
-- ---------------------------------------------------------------------------
create or replace function public.require_contact_profile()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_member uuid;
begin
  if tg_table_name = 'umalaya_listings' then
    if not new.is_active or new.user_id is distinct from auth.uid() then return new; end if;
    v_member := new.user_id;
  else
    v_member := new.requester_id;
    if exists (select 1 from public.profiles where id = new.target_id and nullif(btrim(whatsapp_phone), '') is null) then
      raise exception using errcode = '22023', message = 'That member cannot exchange contacts yet.';
    end if;
  end if;
  if not exists (select 1 from public.profiles where id = v_member and is_profile_complete
                 and nullif(btrim(whatsapp_phone), '') is not null) then
    raise exception using errcode = '22023', message = 'Complete your profile, including your phone number, first.';
  end if;
  return new;
end $$;
drop trigger if exists require_contact_profile on public.umalaya_listings;
create trigger require_contact_profile before insert or update on public.umalaya_listings
  for each row execute function public.require_contact_profile();
drop trigger if exists require_contact_profile on public.introduction_requests;
create trigger require_contact_profile before insert on public.introduction_requests
  for each row execute function public.require_contact_profile();

-- Listings whose owner has no number are hidden from everyone else.
do $do$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.get_umalaya_listings()'::regprocedure);
  if v_def not like '%p.whatsapp_phone%' then
    v_new := replace(v_def, 'l.is_active = true', 'l.is_active = true and (l.user_id = auth.uid() or nullif(btrim(p.whatsapp_phone), '''') is not null)');
    if v_new = v_def then raise exception 'get_umalaya_listings is not the expected version'; end if;
    execute v_new;
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- 3. Admin queue: no Approve/Reject for things already paid, and a history of exchanges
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
        from public.payment_proofs p join public.profiles m on m.id = p.user_id
        -- Only claims for something still unpaid; anything already approved drops off.
        where p.status = 'pending' and case p.purpose
          when 'marketplace_escrow' then exists (select 1 from public.marketplace_items i
            where i.id = p.entity_id and not i.seller_escrow_fee_paid and i.status = 'available')
          when 'ticket_listing' then exists (select 1 from public.campus_events e
            where e.id = p.entity_id and not e.listing_fee_paid)
          when 'job_posting' then exists (select 1 from public.hiring_jobs j where j.id = p.entity_id and not j.is_approved)
          when 'contact_exchange' then exists (select 1 from public.introduction_requests r
            where r.id = p.entity_id and r.status = 'pending_payment')
          when 'order' then exists (select 1 from public.orders o where o.id = p.entity_id
            and (o.status = 'awaiting_payment' or (o.status = 'cancelled' and o.closed_by is null)))
          else true end) x),
    'exchanged', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select r.id, r.created_at, r.contacts_sent_at, a.full_name as requester, b.full_name as target
        from public.introduction_requests r
        join public.profiles a on a.id = r.requester_id join public.profiles b on b.id = r.target_id
        where r.status = 'approved' order by r.created_at desc limit 50) x),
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

-- ---------------------------------------------------------------------------
-- 4. Ticket selling is removed from Events
-- ---------------------------------------------------------------------------
create or replace function public.block_ticket_sales()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if new.category = 'Ticket Sale' and (tg_op = 'INSERT' or old.category is distinct from new.category) then
    raise exception using errcode = '22023', message = 'Ticket selling is not available.';
  end if;
  return new;
end $$;
drop trigger if exists ticket_sales_removed on public.campus_events;
create trigger ticket_sales_removed before insert or update on public.campus_events
  for each row execute function public.block_ticket_sales();

-- Removes ticket posts nobody paid for. Anything with money against it is left alone.
delete from public.campus_events e
where e.category = 'Ticket Sale' and not e.listing_fee_paid
  and not exists (select 1 from public.orders o where o.event_id = e.id);

revoke all on function public.require_contact_profile() from public, anon, authenticated;
revoke all on function public.admin_send_exchange_contacts(uuid), public.admin_update_intro_request(uuid, text), public.admin_pending_work() from public, anon;
grant execute on function public.admin_send_exchange_contacts(uuid), public.admin_update_intro_request(uuid, text), public.admin_pending_work() to authenticated;

commit;
