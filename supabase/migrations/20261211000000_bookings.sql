-- Bookings (guest stays): each booking has its own code and dates.
--   Booking code: the whole guide; the door code and Wi-Fi password only from 24 h before check-in
--   to 4 h after check-out; guest requests only in that window (and tied to the booking).
--   House code (properties.code, the QR at the door): the guide only, never the secrets, no requests.
-- Dates are the property's local dates and times (time zone: data.timeZone, default Asia/Ho_Chi_Minh).
-- Run once after the earlier files: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.

-- ---------- bookings ----------
create table if not exists public.bookings (
  id              uuid primary key default gen_random_uuid(),
  property_id     uuid not null references public.properties (id) on delete cascade,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code            text not null unique check (code ~ '^[A-Z0-9]{3,20}$'),
  guest_name      text not null default '' check (length(guest_name) <= 80),
  guest_phone     text not null default '' check (length(guest_phone) <= 30),
  check_in_date   date not null,
  check_in_time   time not null default '14:00',
  check_out_date  date not null,
  check_out_time  time not null default '12:00',
  tz              text not null default 'Asia/Ho_Chi_Minh',
  -- worked out by the trigger below
  check_in_at     timestamptz,
  check_out_at    timestamptz,
  active_from     timestamptz,
  active_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists bookings_property_idx on public.bookings (property_id, check_in_date);
create index if not exists bookings_owner_idx on public.bookings (owner);

-- security definer: the house codes of other hosts are not visible to this host.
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
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists bookings_before on public.bookings;
create trigger bookings_before before insert or update on public.bookings
for each row execute function public.booking_before();

-- A house code may not be a booking code either.
create or replace function public.property_code_free() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.bookings where code = new.code) then
    raise exception 'This guest code is already used. Choose another one.' using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists properties_code_free on public.properties;
create trigger properties_code_free before insert or update of code on public.properties
for each row execute function public.property_code_free();

create or replace function public.code_available(p_code text, p_except uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.properties where code = upper(trim(p_code)) and (p_except is null or id <> p_except)
  ) and not exists (
    select 1 from public.bookings where code = upper(trim(p_code)) and (p_except is null or id <> p_except)
  )
$$;

-- Hosts manage the bookings of their own properties.
alter table public.bookings enable row level security;
drop policy if exists "hosts manage own bookings" on public.bookings;
create policy "hosts manage own bookings" on public.bookings
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));

-- Requests belong to a booking (so the host sees which guest asked).
alter table public.requests add column if not exists booking_id uuid references public.bookings (id) on delete set null;
create index if not exists requests_booking_idx on public.requests (booking_id);

-- ---------- what a code opens ----------
-- access: 'open' | 'early' | 'expired' (booking code) | 'house' (house code). data: the stay as this guest may see it:
--   data.code = the code that was typed; data.info carries the booking's dates and its window (activeFrom/activeUntil);
--   outside the window, and always with the house code, no door code / Wi-Fi password (data.secretsHidden = true
--   when the host had some); data.codeKind = 'house' for the house code.
drop function if exists public.resolve_code(text);
create or replace function public.resolve_code(p_code text,
  out property_id uuid, out booking_id uuid, out access text, out data jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  b public.bookings;
  iso text := 'YYYY-MM-DD"T"HH24:MI:SS"Z"';
begin
  select * into b from public.bookings where code = c;
  if b.id is not null then
    select p.data into data from public.properties p where p.id = b.property_id;
    property_id := b.property_id;
    booking_id := b.id;
    access := case when now() < b.active_from then 'early' when now() > b.active_until then 'expired' else 'open' end;
    data := jsonb_set(data, '{info}', coalesce(data -> 'info', '{}'::jsonb) || jsonb_build_object(
      'checkInDate', b.check_in_date::text, 'checkIn', to_char(b.check_in_time, 'HH24:MI'),
      'checkOutDate', b.check_out_date::text, 'checkOut', to_char(b.check_out_time, 'HH24:MI'),
      'activeFrom', to_char(b.active_from at time zone 'UTC', iso),
      'activeUntil', to_char(b.active_until at time zone 'UTC', iso)));
    data := data || jsonb_build_object('codeKind', 'booking');
  else
    select p.id, p.data into property_id, data from public.properties p where p.code = c;
    if property_id is null then return; end if;
    access := 'house';
    data := jsonb_set(data, '{info}', coalesce(data -> 'info', '{}'::jsonb)
      || '{"checkInDate": "", "checkOutDate": "", "activeFrom": "", "activeUntil": ""}'::jsonb);
    data := data || jsonb_build_object('codeKind', 'house');
  end if;
  data := data || jsonb_build_object('code', c);
  if access <> 'open' then
    if coalesce(data -> 'info' ->> 'doorCode', '') <> '' or coalesce(data -> 'info' ->> 'wifiPassword', '') <> '' then
      data := data || '{"secretsHidden": true}'::jsonb;
    end if;
    data := jsonb_set(data, '{info}', (data -> 'info') || '{"doorCode": "", "wifiPassword": ""}'::jsonb);
  end if;
end $$;
revoke all on function public.resolve_code(text) from public, anon, authenticated;

-- Guests: the stay as they may see it, or null.
create or replace function public.get_stay(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select r.data from public.resolve_code(p_code) r
$$;
revoke all on function public.get_stay(text) from public;
grant execute on function public.get_stay(text) to anon, authenticated;

-- Guests: { data, tr, access }, or null.
create or replace function public.get_stay_lang(p_code text, p_lang text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when r.property_id is null then null else jsonb_build_object(
    'data', r.data,
    'tr', coalesce((select t.strings || t.overrides from public.property_translations t
                    where t.property_id = r.property_id and t.lang = p_lang), '{}'::jsonb),
    'access', r.access
  ) end
  from public.resolve_code(p_code) r
$$;
revoke all on function public.get_stay_lang(text, text) from public;
grant execute on function public.get_stay_lang(text, text) to anon, authenticated;

-- ---------- guest requests: booking code, inside its window ----------
create or replace function public.guest_requests(p_code text, p_token uuid, p_read uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or r.access <> 'open' then return '[]'::jsonb; end if;
  if p_read is not null then
    update public.requests set guest_unread = 0
      where id = p_read and booking_id = r.booking_id and guest_token = p_token and guest_unread > 0;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select q.id, q.kind, q.title, q.icon, q.status, q.guest_unread, q.created_at, q.updated_at,
        coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at,
                                                      'lang', m.lang, 'translated', m.translated, 'tr_lang', m.tr_lang) order by m.id)
                  from public.request_messages m where m.request_id = q.id), '[]'::jsonb) as messages
      from public.requests q
      where q.booking_id = r.booking_id and q.guest_token = p_token
        and (q.status in ('new', 'seen', 'in_progress') or q.updated_at > now() - interval '7 days')
    ) x), '[]'::jsonb);
end $$;

create or replace function public.guest_create_request(
  p_code text, p_token uuid, p_kind text, p_title text, p_icon text, p_note text default '', p_lang text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r record;
  prop record;
  note text := left(trim(coalesce(p_note, '')), 1000);
  title text := left(trim(coalesce(p_title, '')), 80);
  lang text := case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end;
  rid uuid;
begin
  select * into r from public.resolve_code(p_code);
  if r.property_id is null then raise exception 'No stay found for this code.'; end if;
  if r.booking_id is null or r.access <> 'open' then raise exception 'This stay code is not active now.'; end if;
  select id, owner, data into prop from public.properties where id = r.property_id;
  if prop.data -> 'requests' ->> 'enabled' = 'false' then raise exception 'Requests are turned off for this stay.'; end if;
  if title = '' then raise exception 'Missing request type.'; end if;
  if p_kind = 'question' and note = '' then raise exception 'Please write your question.'; end if;
  perform public.guest_limits(prop.id, p_token, true);

  insert into public.requests (property_id, booking_id, owner, guest_token, kind, title, icon, guest_lang)
    values (prop.id, r.booking_id, prop.owner, p_token, left(p_kind, 40), title, left(coalesce(p_icon, ''), 16), lang)
    returning id into rid;
  -- a one-tap request without a note: the title is already in the host's language
  insert into public.request_messages (request_id, sender, body, lang)
    values (rid, 'guest', case when note = '' then title else note end,
            case when note = '' then coalesce(prop.data ->> 'lang', 'en') else lang end);

  delete from public.requests where status in ('done', 'cancelled') and updated_at < now() - interval '90 days';
  return rid;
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
  if r.access <> 'open' then raise exception 'This stay code is not active now.'; end if;
  if body = '' then return; end if;
  perform public.guest_limits(req.property_id, p_token, false);
  insert into public.request_messages (request_id, sender, body, lang) values (req.id, 'guest', body, req.guest_lang);
end $$;

create or replace function public.guest_cancel_request(p_code text, p_token uuid, p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null then return; end if;
  update public.requests set status = 'cancelled'
    where id = p_request and guest_token = p_token and booking_id = r.booking_id
      and status in ('new', 'seen', 'in_progress');
end $$;

-- The first version of stay dates (dates inside the house's quick info) is replaced by bookings.
drop function if exists public.stay_guest_data(jsonb);
drop function if exists public.stay_access(jsonb);
