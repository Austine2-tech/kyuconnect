-- Run after updates_2026_12_24_events_exchange_admin.sql, before releasing the matching app update.
begin;

-- ---------------------------------------------------------------------------
-- 1. Fees the admin can change
-- ---------------------------------------------------------------------------
create or replace function public.get_fees()
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('contact_kes', 100, 'item_listing_pct', 10, 'item_buyer_pct', 10,
                            'ticket_listing_pct', 5, 'ticket_buyer_pct', 5, 'job_pct', 10)
         || coalesce((select value from public.admin_settings where key = 'fees'), '{}'::jsonb)
$$;

create or replace function public.fee_value(p_name text)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select (public.get_fees() ->> p_name)::integer
$$;

create or replace function public.admin_set_fees(p_fees jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_key text; v_value text; v_new jsonb := public.get_fees();
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  for v_key, v_value in select key, value from jsonb_each_text(p_fees) loop
    if not v_new ? v_key then raise exception using errcode = '22023', message = 'Unknown fee.'; end if;
    if v_value !~ '^[0-9]{1,5}$' or v_value::integer < 1
       or v_value::integer > (case when v_key = 'contact_kes' then 10000 else 50 end) then
      raise exception using errcode = '22023',
        message = 'Percentages must be 1 to 50, and the contact fee KES 1 to 10,000, in whole numbers.';
    end if;
    v_new := jsonb_set(v_new, array[v_key], to_jsonb(v_value::integer));
  end loop;
  insert into public.admin_settings (key, value, updated_at) values ('fees', v_new, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return v_new;
end $$;

-- A post keeps the listing rate that was showing when it was created.
alter table public.marketplace_items add column if not exists listing_fee_pct integer;
alter table public.campus_events add column if not exists listing_fee_pct integer;
alter table public.hiring_jobs add column if not exists listing_fee_pct integer;
grant select (listing_fee_pct) on public.marketplace_items, public.campus_events, public.hiring_jobs to authenticated;
select set_config('kyu.internal', 'on', true);
update public.marketplace_items set listing_fee_pct = 10 where listing_fee_pct is null;
update public.campus_events set listing_fee_pct = 5 where listing_fee_pct is null;
update public.hiring_jobs set listing_fee_pct = 10 where listing_fee_pct is null;

create or replace function public.stamp_listing_fee()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  new.listing_fee_pct := public.fee_value(tg_argv[0]);
  return new;
end $$;
drop trigger if exists stamp_listing_fee on public.marketplace_items;
create trigger stamp_listing_fee before insert on public.marketplace_items
  for each row execute function public.stamp_listing_fee('item_listing_pct');
drop trigger if exists stamp_listing_fee on public.campus_events;
create trigger stamp_listing_fee before insert on public.campus_events
  for each row execute function public.stamp_listing_fee('ticket_listing_pct');
drop trigger if exists stamp_listing_fee on public.hiring_jobs;
create trigger stamp_listing_fee before insert on public.hiring_jobs
  for each row execute function public.stamp_listing_fee('job_pct');

create or replace function public.payment_quote(p_user uuid, p_purpose text, p_entity uuid)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_amount integer;
begin
  if exists (select 1 from public.profiles where id = p_user and is_suspended) then
    raise exception using errcode = '22023', message = 'This account is suspended.';
  end if;
  if p_purpose = 'contact_exchange' then
    select amount_kes into v_amount from public.introduction_requests
    where id = p_entity and requester_id = p_user and status = 'pending_payment';
  elsif p_purpose = 'marketplace_escrow' then
    select greatest(1, round(selling_price * coalesce(listing_fee_pct, 10) / 100.0))::integer into v_amount
    from public.marketplace_items
    where id = p_entity and seller_id = p_user and not seller_escrow_fee_paid and status = 'available';
  elsif p_purpose = 'ticket_listing' then
    select greatest(1, round(entry_fee_kes * coalesce(listing_fee_pct, 5) / 100.0))::integer into v_amount
    from public.campus_events
    where id = p_entity and creator_id = p_user and category = 'Ticket Sale'
      and not listing_fee_paid and entry_fee_kes > 0 and event_date > now();
  elsif p_purpose = 'job_posting' then
    select greatest(1, round(pay_amount_kes * coalesce(listing_fee_pct, 10) / 100.0))::integer into v_amount
    from public.hiring_jobs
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

-- The buyer's fee and the contact fee are read when the order or request is created.
do $do$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.create_order(text,uuid)'::regprocedure);
  if v_def not like '%item_buyer_pct%' then  -- skip when this file has already run
  v_new := replace(v_def, 'round(v_price * 0.10)', 'round(v_price * public.fee_value(''item_buyer_pct'') / 100.0)');
  v_new := replace(v_new, 'round(v_price * 0.05)', 'round(v_price * public.fee_value(''ticket_buyer_pct'') / 100.0)');
  v_new := replace(v_new, 'if p_kind = ''item'' then', 'if exists (select 1 from public.profiles p where p.id in (
      select seller_id from public.marketplace_items where id = p_target
      union all select creator_id from public.campus_events where id = p_target) and p.is_suspended) then
    raise exception using errcode = ''P0002'', message = ''This is no longer on sale.'';
  end if;

  if p_kind = ''item'' then');
  if v_new not like '%item_buyer_pct%' or v_new not like '%ticket_buyer_pct%' or v_new not like '%no longer on sale%' then
    raise exception 'create_order is not the expected version';
  end if;
  execute v_new;
  end if;

  v_def := pg_get_functiondef('public.request_member_introduction(uuid,text)'::regprocedure);
  if v_def not like '%contact_kes%' then  -- skip when this file has already run
  v_new := replace(v_def, '''pending_payment'', 100)', '''pending_payment'', public.fee_value(''contact_kes''))');
  if v_new = v_def then raise exception 'request_member_introduction is not the expected version'; end if;
  execute v_new;
  end if;

  v_def := pg_get_functiondef('public.get_umalaya_listings()'::regprocedure);
  if v_def not like '%not p.is_suspended%' then  -- skip when this file has already run
  v_new := replace(v_def, 'l.is_active = true', 'l.is_active = true and not p.is_suspended');
  if v_new = v_def then raise exception 'get_umalaya_listings is not the expected version'; end if;
  execute v_new;
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- 2. Suspend and restore members
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_suspended(p_user_code text, p_suspended boolean)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception using errcode = '42501', message = 'Administrator access is required.'; end if;
  select * into v from public.profiles where user_code = p_user_code for update;
  if not found then raise exception using errcode = 'P0002', message = 'Member not found.'; end if;
  if v.role = 'admin' then raise exception using errcode = '22023', message = 'An administrator cannot be suspended.'; end if;
  update public.profiles set is_suspended = p_suspended where id = v.id;
  -- Also stop sign-in, and end the sessions already open.
  update auth.users set banned_until = case when p_suspended then now() + interval '100 years' end where id = v.id;
  if p_suspended then delete from auth.sessions where user_id = v.id; end if;
end $$;

-- A suspended member whose app is still open cannot change anything. Support stays open for appeals.
create or replace function public.block_suspended()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if exists (select 1 from public.profiles where id = auth.uid() and is_suspended) then
    raise exception using errcode = '42501', message = 'Your account is suspended. Contact Support.';
  end if;
  return null;
end $$;

do $do$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' and tablename <> 'support_tickets' loop
    execute format('drop trigger if exists block_suspended on public.%I', r.tablename);
    execute format('create trigger block_suspended before insert or update or delete on public.%I
                    for each statement execute function public.block_suspended()', r.tablename);
  end loop;
end $do$;

-- Supabase owns the storage table. If it refuses, the rest of this script still applies.
do $do$
begin
  drop policy if exists "Suspended members cannot upload" on storage.objects;
  create policy "Suspended members cannot upload" on storage.objects as restrictive for insert to authenticated
    with check (not exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_suspended));
exception when insufficient_privilege then
  raise warning 'Upload block for suspended members was not created.';
end $do$;

drop function if exists public.admin_list_private_profiles();
create function public.admin_list_private_profiles()
returns table(user_code text, full_name text, kyu_email text, registration_number text, whatsapp_phone text,
              school_faculty text, course text, year_of_study integer, gender text, role text,
              created_at timestamptz, is_suspended boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;
  return query
  select p.user_code, p.full_name, p.kyu_email, p.registration_number, p.whatsapp_phone, p.school_faculty,
         p.course, p.year_of_study, p.gender, p.role, p.created_at, p.is_suspended
  from public.profiles p order by p.created_at desc;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Permissions that were missing or looked for an admin flag no account has
-- ---------------------------------------------------------------------------
grant delete on public.confessions, public.hiring_jobs, public.campus_announcements to authenticated;

drop policy if exists "Admins can delete confessions" on public.confessions;
create policy "Admins can delete confessions" on public.confessions for delete to authenticated using (public.is_admin());
drop policy if exists "Admins can delete announcements" on public.campus_announcements;
create policy "Admins can delete announcements" on public.campus_announcements for delete to authenticated using (public.is_admin());
drop policy if exists "Admins can delete lost and found posts" on public.lost_found_items;
create policy "Admins can delete lost and found posts" on public.lost_found_items for delete to authenticated using (public.is_admin());

do $do$
declare r record;
begin
  for r in select tablename, policyname from pg_policies where schemaname = 'public'
    and tablename in ('marketplace_items', 'support_tickets', 'whatsapp_support_contacts')
    and coalesce(qual, '') || coalesce(with_check, '') like '%app_metadata%' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $do$;

drop policy if exists "Seller or admin can delete listing" on public.marketplace_items;
create policy "Seller or admin can delete listing" on public.marketplace_items for delete to authenticated
  using (seller_id = auth.uid() or public.is_admin());
drop policy if exists "Owner or admin can view tickets" on public.support_tickets;
create policy "Owner or admin can view tickets" on public.support_tickets for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "Owner or admin can update tickets" on public.support_tickets;
create policy "Owner or admin can update tickets" on public.support_tickets for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
drop policy if exists "Admins manage support contacts" on public.whatsapp_support_contacts;
create policy "Admins manage support contacts" on public.whatsapp_support_contacts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Only an admin can write a reply or change a ticket's status.
create or replace function public.guard_support_ticket()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'open'; new.admin_reply := null; new.replied_by := null;
  else
    new.status := old.status; new.admin_reply := old.admin_reply; new.replied_by := old.replied_by;
  end if;
  return new;
end $$;
drop trigger if exists guard_support_ticket on public.support_tickets;
create trigger guard_support_ticket before insert or update on public.support_tickets
  for each row execute function public.guard_support_ticket();

revoke all on function public.get_fees(), public.fee_value(text), public.admin_set_fees(jsonb),
  public.admin_set_suspended(text, boolean), public.admin_list_private_profiles(),
  public.stamp_listing_fee(), public.block_suspended() from public, anon;
grant execute on function public.get_fees(), public.admin_set_fees(jsonb),
  public.admin_set_suspended(text, boolean), public.admin_list_private_profiles() to authenticated;

commit;
