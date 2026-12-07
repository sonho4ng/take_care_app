-- Arrival (plan §20, part B):
--   - room status per booking: "being cleaned" → "room ready" (only the host marks it: web, or Telegram,
--     which reminds the host on the morning of the arrival day); the guest gets a push when it is ready;
--   - stay changes: early check-in / late check-out / extra night / luggage. The guest asks, the host says
--     yes (new time, fee if any) or no (reason). A yes moves the booking's times, so the door code window moves too.
-- Run once after the earlier files: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.

-- ---------- new columns ----------
alter table public.bookings add column if not exists room_ready_at timestamptz;
alter table public.bookings add column if not exists ready_reminded_at timestamptz;
-- stay change requests (kind = 'stay_change'):
--   change   = { type: early_checkin | late_checkout | extra_night | luggage, time?: 'HH:MM', nights?: n,
--                when?: before | after (luggage), was: { checkIn, checkOut, checkOutDate } }
--   decision = { ok: true, time?, nights?, fee? } | { ok: false }
alter table public.requests add column if not exists change jsonb;
alter table public.requests add column if not exists decision jsonb;

-- Bookings: as before, and a new check-in day means the room has to be made ready again.
create or replace function public.booking_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.code := upper(trim(new.code));
  if exists (select 1 from public.properties where code = new.code) then
    raise exception 'This code is already used. Choose another one.' using errcode = '23505';
  end if;
  select coalesce(nullif(p.data ->> 'timeZone', ''), 'Asia/Ho_Chi_Minh') into new.tz from public.properties p where p.id = new.property_id;
  new.tz := coalesce(new.tz, 'Asia/Ho_Chi_Minh');
  new.check_in_at := (new.check_in_date + new.check_in_time) at time zone new.tz;
  new.check_out_at := (new.check_out_date + new.check_out_time) at time zone new.tz;
  if new.check_out_at <= new.check_in_at then
    raise exception 'Check-out must be after check-in.' using errcode = '23514';
  end if;
  new.active_from := new.check_in_at - interval '24 hours';
  new.active_until := new.check_out_at + interval '4 hours';
  if tg_op = 'UPDATE' and new.check_in_date is distinct from old.check_in_date then
    new.room_ready_at := null;
    new.ready_reminded_at := null;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------- push for a booking (room ready) ----------
create or replace function public.push_booking(p_booking uuid, p_event text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  secret text;
begin
  select value into url from private.settings where key = 'push_function_url';
  select value into secret from private.settings where key = 'internal_secret';
  if url is null or secret is null then return; end if;
  if not exists (select 1 from public.push_subs where booking_id = p_booking) then return; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('booking_id', p_booking, 'event', p_event),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
  );
end $$;
revoke all on function public.push_booking(uuid, text) from public, anon, authenticated;

create or replace function public.bookings_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.room_ready_at is not null and old.room_ready_at is null then
    perform public.push_booking(new.id, 'ready');
  end if;
  return new;
end $$;
drop trigger if exists bookings_push on public.bookings;
create trigger bookings_push after update on public.bookings
for each row execute function public.bookings_push();

-- Requests: a stay change answered → "yes" / "no" (instead of "Done. Is everything OK now?").
create or replace function public.requests_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tc.actor', true), '') = 'guest' then return new; end if;
  if new.kind = 'stay_change' and new.status is distinct from old.status and new.status = 'done' then
    perform public.push_guest(new.id, case when (new.decision ->> 'ok')::boolean then 'change_ok' else 'change_no' end);
  elsif new.status is distinct from old.status and new.status in ('seen', 'in_progress', 'done') then
    perform public.push_guest(new.id, new.status);
  elsif new.eta_at is distinct from old.eta_at and new.eta_at is not null then
    perform public.push_guest(new.id, 'eta');
  end if;
  return new;
end $$;

-- The host's reason for a "no" is a normal message (translated for the guest), but the "no" itself is the notification.
create or replace function public.request_messages_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender = 'host' and coalesce(current_setting('tc.silent', true), '') <> '1' then
    perform public.push_guest(new.request_id, 'message');
  end if;
  return new;
end $$;

-- ---------- guests ----------
-- Before the stay's window ('early') a guest can already ask for a stay change and follow it.
create or replace function public.guest_requests(p_code text, p_token uuid, p_read uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or r.access not in ('open', 'early') then return '[]'::jsonb; end if;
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

create or replace function public.guest_send_message(p_code text, p_token uuid, p_request uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  req record;
  body text := left(trim(coalesce(p_body, '')), 1000);
begin
  select * into r from public.resolve_code(p_code);
  select q.id, q.property_id, q.guest_lang into req from public.requests q
    where q.id = p_request and q.guest_token = p_token and r.booking_id is not null and q.booking_id = r.booking_id;
  if req.id is null then raise exception 'Request not found.'; end if;
  if r.access not in ('open', 'early') then raise exception 'This stay code is not active now.'; end if;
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
  if r.booking_id is null or r.access not in ('open', 'early') then raise exception 'This stay code is not active now.'; end if;
  if ep is null or ep !~ '^https://' or length(ep) > 1000 then raise exception 'Invalid subscription.'; end if;
  insert into public.push_subs (endpoint, property_id, booking_id, guest_token, p256dh, auth, lang)
    values (ep, r.property_id, r.booking_id, p_token, left(p_sub -> 'keys' ->> 'p256dh', 200), left(p_sub -> 'keys' ->> 'auth', 100),
            case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end)
    on conflict (endpoint) do update set property_id = excluded.property_id, booking_id = excluded.booking_id,
      guest_token = excluded.guest_token, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;

-- The booking as the guest's Home shows it: times, room status, and this phone's stay changes.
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
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'status', q.status, 'change', q.change, 'decision', q.decision, 'updated_at', q.updated_at,
        'reply', (select jsonb_build_object('body', m.body, 'translated', m.translated, 'tr_lang', m.tr_lang)
                  from public.request_messages m where m.request_id = q.id and m.sender = 'host' order by m.id desc limit 1)
      ) order by q.created_at desc)
      from public.requests q
      where q.booking_id = b.id and q.guest_token = p_token and q.kind = 'stay_change'
        and q.status <> 'cancelled' and q.updated_at > now() - interval '14 days'), '[]'::jsonb));
end $$;
revoke all on function public.guest_stay_status(text, uuid) from public;
grant execute on function public.guest_stay_status(text, uuid) to anon, authenticated;

-- A stay change. p_change = { type, time?, nights?, when? } (see the columns above).
create or replace function public.guest_create_change(
  p_code text, p_token uuid, p_change jsonb, p_note text default '', p_lang text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  prop record;
  typ text := p_change ->> 'type';
  tm text := p_change ->> 'time';
  nights int;
  wh text := p_change ->> 'when';
  note text := left(trim(coalesce(p_note, '')), 1000);
  lang text := case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end;
  vi boolean;
  ci text;
  co text;
  title text;
  icon text;
  rid uuid;
begin
  select * into r from public.resolve_code(p_code);
  if r.property_id is null then raise exception 'No stay found for this code.'; end if;
  if r.booking_id is null or r.access not in ('open', 'early') then raise exception 'This stay code is not active now.'; end if;
  select * into b from public.bookings where id = r.booking_id;
  select id, owner, data into prop from public.properties where id = r.property_id;
  if prop.data -> 'requests' ->> 'enabled' = 'false' then raise exception 'Requests are turned off for this stay.'; end if;
  vi := coalesce(prop.data ->> 'lang', 'en') = 'vi';
  ci := to_char(b.check_in_time, 'HH24:MI');
  co := to_char(b.check_out_time, 'HH24:MI');

  if typ not in ('early_checkin', 'late_checkout', 'extra_night', 'luggage') then raise exception 'Invalid request.'; end if;
  if typ <> 'extra_night' and (tm is null or tm !~ '^([01]\d|2[0-3]):[0-5]\d$') then raise exception 'Please choose a time.'; end if;
  if typ = 'extra_night' then
    nights := (p_change ->> 'nights')::int;
    if nights is null or nights < 1 or nights > 14 then raise exception 'Please choose how many nights.'; end if;
  end if;
  if typ = 'early_checkin' and (now() >= b.check_in_at or tm::time >= b.check_in_time) then raise exception 'This is not possible any more.'; end if;
  if typ = 'late_checkout' and (now() >= b.check_out_at or tm::time <= b.check_out_time) then raise exception 'This is not possible any more.'; end if;
  if typ = 'extra_night' and now() >= b.check_out_at then raise exception 'This is not possible any more.'; end if;
  if typ = 'luggage' then
    if wh = 'before' and (now() >= b.check_in_at or tm::time >= b.check_in_time) then raise exception 'This is not possible any more.'; end if;
    if wh = 'after' and (now() >= b.check_out_at or tm::time <= b.check_out_time) then raise exception 'This is not possible any more.'; end if;
    if wh is null or wh not in ('before', 'after') then raise exception 'Invalid request.'; end if;
  end if;
  if exists (select 1 from public.requests q where q.booking_id = b.id and q.kind = 'stay_change'
               and q.status in ('new', 'seen', 'in_progress') and q.change ->> 'type' = typ) then
    raise exception 'You already asked for this. Your host will answer soon.';
  end if;
  perform public.guest_limits(prop.id, p_token, true);

  -- the title is for the host, in the host's language
  title := case typ
    when 'early_checkin' then format(case when vi then 'Nhận phòng sớm lúc %s (thường %s)' else 'Early check-in at %s (usually %s)' end, tm, ci)
    when 'late_checkout' then format(case when vi then 'Trả phòng muộn lúc %s (thường %s)' else 'Late check-out at %s (usually %s)' end, tm, co)
    when 'extra_night' then format(case when vi then 'Ở thêm %s đêm (trả phòng %s)' else '%s more night(s) (check-out %s)' end,
                                   nights, to_char(b.check_out_date + nights, 'DD/MM'))
    else case when wh = 'before'
      then format(case when vi then 'Gửi hành lý trước khi nhận phòng, lúc %s' else 'Luggage drop before check-in, at %s' end, tm)
      else format(case when vi then 'Giữ hành lý sau khi trả phòng, đến %s' else 'Keep luggage after check-out, until %s' end, tm) end
  end;
  icon := case typ when 'early_checkin' then '🕘' when 'late_checkout' then '🕐' when 'extra_night' then '🌙' else '🧳' end;

  insert into public.requests (property_id, booking_id, owner, guest_token, kind, title, icon, guest_lang, change)
    values (prop.id, b.id, prop.owner, p_token, 'stay_change', left(title, 80), icon, lang,
            jsonb_strip_nulls(jsonb_build_object('type', typ, 'time', case when typ = 'extra_night' then null else tm end,
              'nights', nights, 'when', case when typ = 'luggage' then wh end,
              'was', jsonb_build_object('checkIn', ci, 'checkOut', co, 'checkOutDate', b.check_out_date::text))))
    returning id into rid;
  insert into public.request_messages (request_id, sender, body, lang)
    values (rid, 'guest', case when note = '' then left(title, 80) else note end,
            case when note = '' then coalesce(prop.data ->> 'lang', 'en') else lang end);
  return rid;
end $$;
revoke all on function public.guest_create_change(text, uuid, jsonb, text, text) from public;
grant execute on function public.guest_create_change(text, uuid, jsonb, text, text) to anon, authenticated;

-- ---------- hosts ----------
-- Yes / no to a stay change. Yes moves the booking's times (and so the door code window).
-- Returns { ok: true }, or { clash: {...} } without changing anything when the new times overlap another
-- booking of the house (call again with p_force = true to save anyway).
-- Not callable by guests or hosts directly: hosts use host_decide_change, the Telegram bot calls it as the service.
create or replace function public.decide_change(
  p_request uuid, p_ok boolean, p_time text default null, p_nights int default null,
  p_fee text default '', p_reason text default '', p_force boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  req public.requests;
  b public.bookings;
  x public.bookings;
  typ text;
  tm text;
  nights int;
  fee text := left(trim(coalesce(p_fee, '')), 60);
  reason text := left(trim(coalesce(p_reason, '')), 1000);
  new_in timestamptz;
  new_out timestamptz;
  iso text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  select * into req from public.requests where id = p_request;
  if req.id is null or req.kind <> 'stay_change' then raise exception 'Request not found.'; end if;
  if req.status = 'cancelled' then raise exception 'The guest cancelled this request.'; end if;
  if req.status = 'done' then raise exception 'This request has already been answered.'; end if;
  select * into b from public.bookings where id = req.booking_id;
  if b.id is null then raise exception 'This booking no longer exists.'; end if;
  typ := req.change ->> 'type';

  if p_ok then
    tm := coalesce(nullif(trim(p_time), ''), req.change ->> 'time');
    nights := coalesce(p_nights, (req.change ->> 'nights')::int);
    if typ <> 'extra_night' and (tm is null or tm !~ '^([01]\d|2[0-3]):[0-5]\d$') then raise exception 'Please choose a time.'; end if;
    if typ = 'extra_night' and (nights is null or nights < 1 or nights > 14) then raise exception 'Please choose how many nights.'; end if;
    new_in := b.check_in_at;
    new_out := b.check_out_at;
    if typ = 'early_checkin' then new_in := (b.check_in_date + tm::time) at time zone b.tz; end if;
    if typ = 'late_checkout' then new_out := (b.check_out_date + tm::time) at time zone b.tz; end if;
    if typ = 'extra_night' then new_out := ((b.check_out_date + nights) + b.check_out_time) at time zone b.tz; end if;
    if new_out <= new_in then raise exception 'Check-out must be after check-in.'; end if;
    if not p_force and typ <> 'luggage' then
      select * into x from public.bookings o
        where o.property_id = b.property_id and o.id <> b.id and o.check_in_at < new_out and new_in < o.check_out_at
        order by o.check_in_at limit 1;
      if x.id is not null then
        return jsonb_build_object('clash', jsonb_build_object('name', x.guest_name, 'code', x.code,
          'check_in_at', to_char(x.check_in_at at time zone 'UTC', iso), 'check_out_at', to_char(x.check_out_at at time zone 'UTC', iso)));
      end if;
    end if;
    if typ = 'early_checkin' then update public.bookings set check_in_time = tm::time where id = b.id; end if;
    if typ = 'late_checkout' then update public.bookings set check_out_time = tm::time where id = b.id; end if;
    if typ = 'extra_night' then update public.bookings set check_out_date = check_out_date + nights where id = b.id; end if;
    update public.requests set status = 'done', host_unread = 0,
      decision = jsonb_strip_nulls(jsonb_build_object('ok', true, 'time', case when typ = 'extra_night' then null else tm end,
        'nights', case when typ = 'extra_night' then nights end, 'fee', nullif(fee, '')))
      where id = req.id;
  else
    -- the reason first, without its own notification: the "no" notification follows
    if reason <> '' then
      perform set_config('tc.silent', '1', true);
      insert into public.request_messages (request_id, sender, body) values (req.id, 'host', reason);
      perform set_config('tc.silent', '', true);
    end if;
    update public.requests set status = 'done', host_unread = 0, decision = '{"ok": false}'::jsonb where id = req.id;
  end if;
  return '{"ok": true}'::jsonb;
end $$;
revoke all on function public.decide_change(uuid, boolean, text, int, text, text, boolean) from public, anon, authenticated;
grant execute on function public.decide_change(uuid, boolean, text, int, text, text, boolean) to service_role;

create or replace function public.host_decide_change(
  p_request uuid, p_ok boolean, p_time text default null, p_nights int default null,
  p_fee text default '', p_reason text default '', p_force boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.requests where id = p_request and owner = auth.uid()) then
    raise exception 'Request not found.';
  end if;
  return public.decide_change(p_request, p_ok, p_time, p_nights, p_fee, p_reason, p_force);
end $$;
revoke all on function public.host_decide_change(uuid, boolean, text, int, text, text, boolean) from public, anon;
grant execute on function public.host_decide_change(uuid, boolean, text, int, text, text, boolean) to authenticated;

-- ---------- reminders for the host (Telegram) ----------
-- As before, plus: arrival day, from 08:00 (or 3 h before an early check-in), the room is not marked ready yet.
create or replace function public.remind_hosts() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  x record;
  url text;
  secret text;
begin
  select value into url from private.settings where key = 'telegram_function_url';
  select value into secret from private.settings where key = 'internal_secret';
  for x in
    select id, 'unseen' as reason from public.requests
      where status = 'new' and reminded_at is null
        and created_at < now() - case when urgent then interval '10 minutes' else interval '30 minutes' end
    union all
    select id, 'eta' from public.requests
      where status = 'in_progress' and eta_at is not null and eta_reminded_at is null and eta_at < now()
    union all
    select id, 'ready' from public.bookings
      where room_ready_at is null and ready_reminded_at is null
        and check_in_date = (now() at time zone tz)::date
        and ((now() at time zone tz)::time >= time '08:00' or now() >= check_in_at - interval '3 hours')
        and now() < check_in_at + interval '6 hours'
  loop
    if x.reason = 'unseen' then
      update public.requests set reminded_at = now() where id = x.id;
    elsif x.reason = 'eta' then
      update public.requests set eta_reminded_at = now() where id = x.id;
    else
      update public.bookings set ready_reminded_at = now() where id = x.id;
    end if;
    if url is not null and secret is not null then
      perform net.http_post(
        url := url,
        body := case when x.reason = 'ready'
          then jsonb_build_object('type', 'ready', 'booking_id', x.id)
          else jsonb_build_object('type', 'remind', 'request_id', x.id, 'reason', x.reason) end,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
      );
    end if;
  end loop;
end $$;
revoke all on function public.remind_hosts() from public, anon, authenticated;
