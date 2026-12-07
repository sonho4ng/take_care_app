-- Check-out and after the stay (plan §20, part C; no deposit):
--   - check-out day: the host's checklist (turn off the AC, rubbish out, keys on the table…), the guest taps
--     "I have checked out"; the host is told (Telegram, house card);
--   - the host checks the room: "all good" (the guest is told) or "there is a problem" (a note for the host only);
--   - lost items: within 7 days after check-out the guest reports something left behind:
--     Looking for it → Found → Sent back / Not found;
--   - the guest's link keeps this part working for 7 days after check-out (door code / Wi-Fi stay hidden after 4 h).
-- Run once after 20261214000000_stay_care.sql: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.
-- Then deploy the `telegram` and `push` functions again.

-- ---------- new columns ----------
alter table public.bookings add column if not exists checked_out_at timestamptz;
alter table public.bookings add column if not exists room_checked_at timestamptz;
alter table public.bookings add column if not exists room_check_ok boolean;
alter table public.bookings add column if not exists room_check_note text not null default '';
do $$ begin
  alter table public.bookings add constraint bookings_check_note_len check (length(room_check_note) <= 500);
exception when duplicate_object then null; end $$;
-- lost items (kind = 'lost_item'): decision = { result: 'found' | 'sent' | 'not_found' }

-- After the stay: lost items and the check-out part work until 7 days after check-out.
create or replace function public.after_stay_open(p_booking uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bookings b where b.id = p_booking and now() < b.check_out_at + interval '7 days')
$$;
revoke all on function public.after_stay_open(uuid) from public, anon, authenticated;

-- ---------- notifications ----------
-- Host (Telegram): the guest checked out. Guest (push): the room was checked, all good.
create or replace function public.bookings_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  secret text;
begin
  if new.room_ready_at is not null and old.room_ready_at is null then
    perform public.push_booking(new.id, 'ready');
  end if;
  if new.room_checked_at is not null and old.room_checked_at is null and new.room_check_ok then
    perform public.push_booking(new.id, 'checked');
  end if;
  if new.checked_out_at is not null and old.checked_out_at is null then
    select value into url from private.settings where key = 'telegram_function_url';
    select value into secret from private.settings where key = 'internal_secret';
    if url is not null and secret is not null then
      perform net.http_post(
        url := url,
        body := jsonb_build_object('type', 'checkout', 'booking_id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
      );
    end if;
  end if;
  return new;
end $$;

-- Requests: lost items tell the guest what happened (looking / found / sent / not found).
create or replace function public.requests_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tc.actor', true), '') = 'guest' then return new; end if;
  if new.kind = 'lost_item' then
    if new.decision is distinct from old.decision and new.decision ->> 'result' in ('found', 'sent', 'not_found') then
      perform public.push_guest(new.id, 'lost_' || (new.decision ->> 'result'));
    elsif new.status is distinct from old.status and new.status = 'in_progress' then
      perform public.push_guest(new.id, 'lost_searching');
    end if;
    return new;
  end if;
  if new.kind = 'stay_change' and new.status is distinct from old.status and new.status = 'done' then
    perform public.push_guest(new.id, case when (new.decision ->> 'ok')::boolean then 'change_ok' else 'change_no' end);
  elsif new.status is distinct from old.status and new.status in ('seen', 'in_progress', 'done') then
    perform public.push_guest(new.id, new.status);
  elsif new.eta_at is distinct from old.eta_at and new.eta_at is not null then
    perform public.push_guest(new.id, 'eta');
  end if;
  return new;
end $$;

-- ---------- guests ----------
create or replace function public.guest_requests(p_code text, p_token uuid, p_read uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or (r.access not in ('open', 'early') and not public.after_stay_open(r.booking_id)) then
    return '[]'::jsonb;
  end if;
  if p_read is not null then
    update public.requests set guest_unread = 0
      where id = p_read and booking_id = r.booking_id and guest_token = p_token and guest_unread > 0;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select q.id, q.kind, q.title, q.icon, q.status, q.guest_unread, q.created_at, q.updated_at,
        q.urgent, q.eta_at, q.eta_kind, q.guest_ok, q.done_at, q.change, q.decision,
        coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at,
                                                      'lang', m.lang, 'translated', m.translated, 'tr_lang', m.tr_lang) order by m.id)
                  from public.request_messages m where m.request_id = q.id), '[]'::jsonb) as messages
      from public.requests q
      where q.booking_id = r.booking_id and q.guest_token = p_token
        and (q.status in ('new', 'seen', 'in_progress') or q.updated_at > now() - interval '7 days')
    ) x), '[]'::jsonb);
end $$;

-- Messages: in the stay's window, and for a lost item until 7 days after check-out.
create or replace function public.guest_send_message(p_code text, p_token uuid, p_request uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  req record;
  body text := left(trim(coalesce(p_body, '')), 1000);
begin
  select * into r from public.resolve_code(p_code);
  select q.id, q.kind, q.property_id, q.guest_lang into req from public.requests q
    where q.id = p_request and q.guest_token = p_token and r.booking_id is not null and q.booking_id = r.booking_id;
  if req.id is null then raise exception 'Request not found.'; end if;
  if r.access not in ('open', 'early') and not (req.kind = 'lost_item' and public.after_stay_open(r.booking_id)) then
    raise exception 'This stay code is not active now.';
  end if;
  if body = '' then return; end if;
  perform public.guest_limits(req.property_id, p_token, false);
  insert into public.request_messages (request_id, sender, body, lang) values (req.id, 'guest', body, req.guest_lang);
end $$;

create or replace function public.guest_push_subscribe(p_code text, p_token uuid, p_sub jsonb, p_lang text default 'en') returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  ep text := p_sub ->> 'endpoint';
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or (r.access not in ('open', 'early') and not public.after_stay_open(r.booking_id)) then
    raise exception 'This stay code is not active now.';
  end if;
  if ep is null or ep !~ '^https://' or length(ep) > 1000 then raise exception 'Invalid subscription.'; end if;
  insert into public.push_subs (endpoint, property_id, booking_id, guest_token, p256dh, auth, lang)
    values (ep, r.property_id, r.booking_id, p_token, left(p_sub -> 'keys' ->> 'p256dh', 200), left(p_sub -> 'keys' ->> 'auth', 100),
            case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end)
    on conflict (endpoint) do update set property_id = excluded.property_id, booking_id = excluded.booking_id,
      guest_token = excluded.guest_token, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;

-- The booking as the guest's Home shows it, now with check-out, the room check and lost items.
create or replace function public.guest_stay_status(p_code text, p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  iso text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null then return null; end if;
  select * into b from public.bookings where id = r.booking_id;
  return jsonb_build_object(
    'access', r.access,
    'checkInDate', b.check_in_date::text, 'checkIn', to_char(b.check_in_time, 'HH24:MI'),
    'checkOutDate', b.check_out_date::text, 'checkOut', to_char(b.check_out_time, 'HH24:MI'),
    'checkInAt', to_char(b.check_in_at at time zone 'UTC', iso),
    'checkOutAt', to_char(b.check_out_at at time zone 'UTC', iso),
    'activeFrom', to_char(b.active_from at time zone 'UTC', iso),
    'activeUntil', to_char(b.active_until at time zone 'UTC', iso),
    'tz', b.tz,
    'roomReadyAt', case when b.room_ready_at is null then null else to_char(b.room_ready_at at time zone 'UTC', iso) end,
    'checkedOutAt', case when b.checked_out_at is null then null else to_char(b.checked_out_at at time zone 'UTC', iso) end,
    -- the host's note stays with the host: the guest sees "checked" and whether all was good
    'roomCheckedAt', case when b.room_checked_at is null then null else to_char(b.room_checked_at at time zone 'UTC', iso) end,
    'roomCheckOk', b.room_check_ok,
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'kind', q.kind, 'status', q.status, 'change', q.change, 'decision', q.decision, 'updated_at', q.updated_at,
        'note', (select m.body from public.request_messages m where m.request_id = q.id and m.sender = 'guest' order by m.id limit 1),
        'reply', (select jsonb_build_object('body', m.body, 'translated', m.translated, 'tr_lang', m.tr_lang)
                  from public.request_messages m where m.request_id = q.id and m.sender = 'host' order by m.id desc limit 1)
      ) order by q.created_at desc)
      from public.requests q
      where q.booking_id = b.id and q.guest_token = p_token and q.kind in ('stay_change', 'lost_item')
        and q.status <> 'cancelled' and q.updated_at > now() - interval '14 days'), '[]'::jsonb));
end $$;

-- "I have checked out": from check-in until the link's 4 hours after check-out.
create or replace function public.guest_check_out(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null then raise exception 'No stay found for this code.'; end if;
  update public.bookings set checked_out_at = now()
    where id = r.booking_id and checked_out_at is null and now() >= check_in_at and now() <= active_until;
end $$;
revoke all on function public.guest_check_out(text, uuid) from public;
grant execute on function public.guest_check_out(text, uuid) to anon, authenticated;

-- A lost item: after check-out (or after tapping "I have checked out"), for 7 days.
create or replace function public.guest_report_lost(p_code text, p_token uuid, p_note text, p_lang text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  prop record;
  note text := left(trim(coalesce(p_note, '')), 1000);
  lang text := case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end;
  rid uuid;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null then raise exception 'No stay found for this code.'; end if;
  select * into b from public.bookings where id = r.booking_id;
  if b.checked_out_at is null and now() < b.check_out_at then raise exception 'This is not possible any more.'; end if;
  if not public.after_stay_open(b.id) then raise exception 'This stay code is not active now.'; end if;
  if note = '' then raise exception 'Please write what you left behind.'; end if;
  select id, owner, data into prop from public.properties where id = r.property_id;
  perform public.guest_limits(prop.id, p_token, true);
  insert into public.requests (property_id, booking_id, owner, guest_token, kind, title, icon, guest_lang)
    values (prop.id, b.id, prop.owner, p_token, 'lost_item',
            case when coalesce(prop.data ->> 'lang', 'en') = 'vi' then 'Đồ bỏ quên' else 'Lost item' end, '🔎', lang)
    returning id into rid;
  insert into public.request_messages (request_id, sender, body, lang) values (rid, 'guest', note, lang);
  return rid;
end $$;
revoke all on function public.guest_report_lost(text, uuid, text, text) from public;
grant execute on function public.guest_report_lost(text, uuid, text, text) to anon, authenticated;

-- ---------- hosts ----------
-- Lost item: searching → found → sent / not found. The note is a message to the guest (translated), without its own push.
create or replace function public.lost_update(p_request uuid, p_result text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  req public.requests;
  note text := left(trim(coalesce(p_note, '')), 1000);
begin
  select * into req from public.requests where id = p_request;
  if req.id is null or req.kind <> 'lost_item' then raise exception 'Request not found.'; end if;
  if req.status = 'cancelled' then raise exception 'The guest cancelled this request.'; end if;
  if p_result not in ('searching', 'found', 'sent', 'not_found') then raise exception 'Invalid status.'; end if;
  if note <> '' then
    perform set_config('tc.silent', '1', true);
    insert into public.request_messages (request_id, sender, body) values (req.id, 'host', note);
    perform set_config('tc.silent', '', true);
  end if;
  update public.requests set
    status = case p_result when 'searching' then 'in_progress' when 'found' then 'in_progress' else 'done' end,
    decision = case p_result when 'searching' then null else jsonb_build_object('result', p_result) end,
    host_unread = 0
    where id = req.id;
end $$;
revoke all on function public.lost_update(uuid, text, text) from public, anon, authenticated;
grant execute on function public.lost_update(uuid, text, text) to service_role;

create or replace function public.host_lost_update(p_request uuid, p_result text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.requests where id = p_request and owner = auth.uid()) then
    raise exception 'Request not found.';
  end if;
  perform public.lost_update(p_request, p_result, p_note);
end $$;
revoke all on function public.host_lost_update(uuid, text, text) from public, anon;
grant execute on function public.host_lost_update(uuid, text, text) to authenticated;
