-- Stricter contact-sharing detection (digits in any script, number words in English/Swahili,
-- short social media names, cue phrases) and a rolling window across the last messages.
create or replace function public.contact_digit_count(p_text text)
returns integer language plpgsql immutable set search_path to 'public','pg_temp' as $$
declare t text;
begin
  t := lower(coalesce(p_text,''));
  -- fullwidth / arabic-indic / extended arabic-indic digits to ascii
  t := translate(t, '０１２３４５６７８９٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '012345678901234567890123456789');
  t := regexp_replace(t, '\m(zero|nought|sifuri)\M', '0', 'g');
  t := regexp_replace(t, '\m(one|moja)\M', '1', 'g');
  t := regexp_replace(t, '\m(two|mbili)\M', '2', 'g');
  t := regexp_replace(t, '\m(three|tatu)\M', '3', 'g');
  t := regexp_replace(t, '\m(four|nne)\M', '4', 'g');
  t := regexp_replace(t, '\m(five|tano)\M', '5', 'g');
  t := regexp_replace(t, '\m(six|sita)\M', '6', 'g');
  t := regexp_replace(t, '\m(seven|saba)\M', '7', 'g');
  t := regexp_replace(t, '\m(eight|nane)\M', '8', 'g');
  t := regexp_replace(t, '\m(nine|tisa)\M', '9', 'g');
  return length(regexp_replace(t, '[^0-9]', '', 'g'));
end $$;

create or replace function public.contact_sharing_reason(p_text text)
returns text language plpgsql immutable set search_path to 'public','pg_temp' as $$
declare
  v_text text; v_compact text; v_leet text; v_words text; v_lookalike text;
begin
  v_text := lower(translate(coalesce(p_text,''),
    chr(173)||chr(8203)||chr(8204)||chr(8205)||chr(65279), ''));
  v_text := regexp_replace(v_text, '\m(at|arroba)\M', '@', 'gi');
  v_text := regexp_replace(v_text, '\m(dot|period)\M', '.', 'gi');
  v_compact := regexp_replace(v_text, '[^a-z0-9@+./]', '', 'g');
  v_leet := translate(v_compact, '013457', 'oieast');
  v_words := ' ' || regexp_replace(v_text, '[^a-z0-9]+', ' ', 'g') || ' ';
  v_lookalike := regexp_replace(translate(v_text, 'oilOIL', '011011'), '[^0-9]', '', 'g');

  if v_text ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return 'email'; end if;
  if v_text ~ '(https?://|www\.)'
     or v_text ~ '([a-z0-9-]+\.)+(com|org|net|ke|co\.ke|me|io|app|dev)(/|[^a-z]|$)'
     or v_compact ~ '(gmail|yahoo|outlook|hotmail|icloud|protonmail)dot(com|net|org|ke|co\.ke)' then
    return 'link_or_domain'; end if;
  -- digits (any script) and number words, anywhere in the message
  if public.contact_digit_count(v_text) >= 6 then return 'phone_number'; end if;
  -- digits disguised with look-alike letters, e.g. o7l2 345 6o8
  if v_text ~ '[0-9]' and length(v_lookalike) >= 8 and v_text ~ '([0-9oil][^a-z0-9]{0,2}){8,}' then
    return 'phone_number'; end if;
  if v_text ~ '@[a-z0-9_.-]{2,}'
     or v_compact ~ '(whatsapp|whatsap|watsapp|wattsapp|wapp|telegram|instagram|insta|snapchat|tiktok|twitter|discord|facebook|signal|wechat|gmail|googlemail|yahoomail|wa\.me|t\.me)'
     or v_leet ~ '(whatsapp|telegram|instagram|insta|snapchat|tiktok|twitter|discord|facebook|signal|wechat|gmail)' then
    return 'social_handle'; end if;
  -- short forms and cue phrases (whole words)
  if v_words ~ ' (ig|fb|tg|tt|wapp|wtsp|wtsap|wsp|snap|gram|insta|tele|twt|gmail|email|e mail|mail|ymail|handle|username|namba|nambari|simu|phone|mobile|cell|digits|contacts?) '
     or v_words ~ ' (my|your|ur|yako|yangu|give me|send|share|drop|tuma|nipe) (number|no|num|nbr|digits|line|namba|nambari|contact|contacts|simu|phone|wa|ig|fb|tt|tg|snap|insta|gram|tiktok|whatsapp) '
     or v_words ~ ' (call|text|sms|dm|pm|inbox|ping|reach|find|add|follow|message|msg) (me|us|you|mimi) '
     or v_words ~ ' (on|in|via|through|kwa) (ig|fb|tt|tg|snap|wa|insta|gram|tiktok|whatsapp) ' then
    return 'social_handle'; end if;
  if (v_text ~ '(^|[^a-z0-9])[a-z0-9+/]{20,}={0,2}([^a-z0-9]|$)' and v_text ~ '[0-9+/=]')
     or v_text ~ '(^|[^a-f0-9])[a-f0-9]{16,}([^a-f0-9]|$)' then
    return 'coded_text'; end if;
  return null;
end $$;

-- Umalaya messages also check a rolling window so a number split over several messages is caught.
create or replace function public.send_direct_message(p_recipient_user_code text, p_body text, p_context text default 'direct')
returns table(sent boolean, blocked_reason text, message_id uuid)
language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_user_id uuid := auth.uid(); v_recipient_id uuid; v_reason text; v_message_id uuid; v_recent text;
begin
  if v_user_id is null then raise exception using errcode='42501', message='Sign in to send messages.'; end if;
  if p_context not in ('direct','umalaya') then raise exception using errcode='22023', message='Invalid message context.'; end if;
  if length(btrim(coalesce(p_body,''))) not between 1 and 2000 then
    raise exception using errcode='22023', message='Messages must be 1 to 2000 characters.'; end if;
  v_recipient_id := public._resolve_chat_partner(p_recipient_user_code, p_context);
  if v_recipient_id is not null and exists (select 1 from public.profiles p where p.id = v_recipient_id and p.is_suspended) then
    v_recipient_id := null; end if;
  if v_recipient_id is null then raise exception using errcode='P0002', message='That member could not be found.'; end if;
  if v_recipient_id = v_user_id then raise exception using errcode='22023', message='You cannot message yourself.'; end if;
  if exists (select 1 from public.user_blocks b
             where (b.blocker_id = v_user_id and b.blocked_id = v_recipient_id)
                or (b.blocker_id = v_recipient_id and b.blocked_id = v_user_id)) then
    raise exception using errcode='42501', message='You cannot message this member.'; end if;
  if p_context = 'umalaya' then
    v_reason := public.contact_sharing_reason(p_body);
    if v_reason is null and public.contact_digit_count(p_body) >= 2 then
      select string_agg(m.body, ' ') into v_recent from (
        select body from public.direct_messages
        where sender_id = v_user_id and recipient_id = v_recipient_id and context = 'umalaya'
          and created_at > now() - interval '15 minutes' and body is not null
        order by created_at desc limit 6) m;
      if public.contact_digit_count(coalesce(v_recent,'') || ' ' || p_body) >= 8 then
        v_reason := 'phone_number'; end if;
    end if;
    if v_reason is not null then
      insert into public.contact_moderation_events (user_id, surface, reason_code) values (v_user_id, 'umalaya_message', v_reason);
      return query select false, v_reason, null::uuid; return;
    end if;
  end if;
  insert into public.direct_messages (sender_id, recipient_id, context, body)
  values (v_user_id, v_recipient_id, p_context, btrim(p_body)) returning id into v_message_id;
  return query select true, null::text, v_message_id;
end $$;

revoke all on function public.contact_digit_count(text) from public, anon;
revoke all on function public.send_direct_message(text,text,text) from public, anon;
grant execute on function public.send_direct_message(text,text,text) to authenticated;
