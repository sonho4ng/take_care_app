-- Guide book extras (plan §21):
--   - review after the stay: the guest gives 1–5 stars after check-out; 5 stars → links to Airbnb / Google / Booking,
--     fewer stars (or a note) → private feedback for the host only (a 'feedback' request, the host can answer);
--   - passport / ID photos for the residence registration: a private bucket, only the host can open them
--     (signed links), the host app deletes them 7 days after check-out;
--   - statistics: website clicks, "Ask host to book", the house map, the host's e-mail / social links.
-- Run once after 20261215000000_checkout.sql: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.
-- Then deploy the `telegram` function again (header for guest feedback) and the `translate` function (new texts).

-- ---------- review ----------
alter table public.bookings add column if not exists review_rating int;
alter table public.bookings add column if not exists review_note text not null default '';
alter table public.bookings add column if not exists reviewed_at timestamptz;
do $$ begin
  alter table public.bookings add constraint bookings_review_rating check (review_rating is null or review_rating between 1 and 5);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.bookings add constraint bookings_review_note_len check (length(review_note) <= 1000);
exception when duplicate_object then null; end $$;

-- After check-out (or after "I have checked out"), for 7 days, once.
create or replace function public.guest_review(p_code text, p_token uuid, p_rating int, p_note text default '', p_lang text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  prop record;
  note text := left(trim(coalesce(p_note, '')), 1000);
  lang text := case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end;
  rid uuid;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Please choose 1 to 5 stars.'; end if;
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null then raise exception 'No stay found for this code.'; end if;
  select * into b from public.bookings where id = r.booking_id;
  if b.checked_out_at is null and now() < b.check_out_at then raise exception 'This is not possible yet.'; end if;
  if not public.after_stay_open(b.id) then raise exception 'This stay code is not active now.'; end if;
  if b.reviewed_at is not null then return; end if;
  update public.bookings set review_rating = p_rating, review_note = note, reviewed_at = now() where id = b.id;
  -- not 5 stars, or a note: private feedback for the host (inbox + Telegram), the host can answer
  if p_rating < 5 or note <> '' then
    select id, owner, data into prop from public.properties where id = r.property_id;
    perform public.guest_limits(prop.id, p_token, false);
    insert into public.requests (property_id, booking_id, owner, guest_token, kind, title, icon, guest_lang)
      values (prop.id, b.id, prop.owner, p_token, 'feedback',
              case when coalesce(prop.data ->> 'lang', 'en') = 'vi' then 'Góp ý ' else 'Feedback ' end || p_rating || '/5 ⭐', '⭐', lang)
      returning id into rid;
    insert into public.request_messages (request_id, sender, body, lang)
      values (rid, 'guest', case when note = '' then repeat('⭐', p_rating) else note end, lang);
  end if;
end $$;
revoke all on function public.guest_review(text, uuid, int, text, text) from public;
grant execute on function public.guest_review(text, uuid, int, text, text) to anon, authenticated;

-- ---------- passport / ID photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('guest-docs', 'guest-docs', false, 5242880, array['image/jpeg', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.guest_documents (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references public.bookings (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  owner       uuid not null references auth.users (id) on delete cascade,
  guest_token uuid not null,
  path        text not null unique, -- <owner>/<booking>/<id>.jpg in the guest-docs bucket
  created_at  timestamptz not null default now()
);
create index if not exists guest_documents_booking_idx on public.guest_documents (booking_id);
alter table public.guest_documents enable row level security;
revoke all on public.guest_documents from anon, authenticated;
grant select, delete on public.guest_documents to authenticated;
drop policy if exists "hosts see own guest documents" on public.guest_documents;
create policy "hosts see own guest documents" on public.guest_documents
  for select to authenticated using (owner = auth.uid());
drop policy if exists "hosts delete own guest documents" on public.guest_documents;
create policy "hosts delete own guest documents" on public.guest_documents
  for delete to authenticated using (owner = auth.uid());

-- Guests: a place to upload one photo (while the stay code is active, at most 10 per booking).
create or replace function public.guest_doc_slot(p_code text, p_token uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  prop record;
  did uuid := gen_random_uuid();
  p text;
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or r.access not in ('open', 'early') then raise exception 'This stay code is not active now.'; end if;
  select id, owner, data into prop from public.properties where id = r.property_id;
  if coalesce(prop.data -> 'idDocs' ->> 'enabled', 'false') <> 'true' then raise exception 'The host does not ask for ID photos.'; end if;
  select * into b from public.bookings where id = r.booking_id;
  if (select count(*) from public.guest_documents where booking_id = b.id) >= 10 then
    raise exception 'Too many photos. Please ask your host.';
  end if;
  p := prop.owner::text || '/' || b.id::text || '/' || did::text || '.jpg';
  insert into public.guest_documents (id, booking_id, property_id, owner, guest_token, path)
    values (did, b.id, prop.id, prop.owner, p_token, p);
  return p;
end $$;
revoke all on function public.guest_doc_slot(text, uuid) from public;
grant execute on function public.guest_doc_slot(text, uuid) to anon, authenticated;

-- Used by the storage policy: the path was handed out in the last 15 minutes.
create or replace function public.guest_doc_slot_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.guest_documents d where d.path = p_name and d.created_at > now() - interval '15 minutes')
$$;
revoke all on function public.guest_doc_slot_ok(text) from public;
grant execute on function public.guest_doc_slot_ok(text) to anon, authenticated;

drop policy if exists "guests upload id photos" on storage.objects;
create policy "guests upload id photos" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'guest-docs' and public.guest_doc_slot_ok(name));
drop policy if exists "hosts read own guest docs" on storage.objects;
create policy "hosts read own guest docs" on storage.objects
  for select to authenticated
  using (bucket_id = 'guest-docs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "hosts delete own guest docs" on storage.objects;
create policy "hosts delete own guest docs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'guest-docs' and (storage.foldername(name))[1] = auth.uid()::text);

-- Uploaded photos of a booking (a handed-out path without a file does not count).
create or replace function public.booking_doc_count(p_booking uuid) returns int
language sql stable security definer set search_path = public, storage as $$
  select count(*)::int from public.guest_documents d
    where d.booking_id = p_booking
      and exists (select 1 from storage.objects o where o.bucket_id = 'guest-docs' and o.name = d.path)
$$;
revoke all on function public.booking_doc_count(uuid) from public, anon, authenticated;

-- Hosts: ID photos per booking (the bookings list shows "🪪 2").
create or replace function public.host_doc_counts(p_property uuid) returns jsonb
language sql stable security definer set search_path = public, storage as $$
  select coalesce(jsonb_object_agg(booking_id, n), '{}'::jsonb) from (
    select d.booking_id, count(*)::int as n from public.guest_documents d
      where d.property_id = p_property and d.owner = auth.uid()
        and exists (select 1 from storage.objects o where o.bucket_id = 'guest-docs' and o.name = d.path)
      group by d.booking_id) t
$$;
revoke all on function public.host_doc_counts(uuid) from public, anon;
grant execute on function public.host_doc_counts(uuid) to authenticated;

-- ---------- the guest's Home: + review and ID photos ----------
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
    'roomCheckedAt', case when b.room_checked_at is null then null else to_char(b.room_checked_at at time zone 'UTC', iso) end,
    'roomCheckOk', b.room_check_ok,
    'reviewRating', b.review_rating,
    'idDocs', public.booking_doc_count(b.id),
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

-- ---------- statistics: new events ----------
create or replace function public.guest_track(p_code text, p_token uuid, p_events jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  tz text;
  d date;
  h text := md5(coalesce(p_token::text, ''));
  hr timestamptz := date_trunc('hour', now());
  n int;
  ev jsonb;
  k text;
  i text;
  e text;
begin
  if p_token is null or jsonb_typeof(p_events) <> 'array' then return; end if;
  select * into r from public.resolve_code(p_code);
  if r.property_id is null then return; end if;

  insert into public.stat_limits (token_hash, hour, n) values (h, hr, 1)
    on conflict (token_hash, hour) do update set n = stat_limits.n + 1
    returning stat_limits.n into n;
  if n > 120 then return; end if;

  select coalesce(nullif(p.data ->> 'timeZone', ''), 'Asia/Ho_Chi_Minh') into tz from public.properties p where p.id = r.property_id;
  d := (now() at time zone tz)::date;

  for ev in select x from jsonb_array_elements(p_events) x limit 50 loop
    k := ev ->> 'k';
    i := left(coalesce(ev ->> 'i', ''), 40);
    e := ev ->> 'e';
    if not (
         (k = 'open'   and e in ('house', 'booking'))
      or (k = 'nearby' and e in ('view', 'directions', 'call', 'website', 'book'))
      or (k = 'entity' and e in ('view', 'open'))
      or (k = 'faq'    and e in ('view', 'open', 'show'))
      or (k = 'info'   and e in ('copy_wifi', 'copy_door', 'call_host', 'zalo_host', 'email_host', 'social_host', 'map_house', 'review_link'))
      or (k = 'video'  and e = 'open')
      or (k = 'search' and e = 'miss' and length(trim(i)) >= 2)
    ) then continue; end if;
    insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
      values (r.property_id, d, k, i, e, 1)
      on conflict (property_id, day, item_kind, item_id, event) do update set count = stat_daily.count + 1;
  end loop;

  if random() < 0.02 then
    delete from public.stat_limits where hour < now() - interval '2 hours';
    delete from public.stat_daily where day < (now() - interval '13 months')::date;
  end if;
end $$;
revoke all on function public.guest_track(text, uuid, jsonb) from public;
grant execute on function public.guest_track(text, uuid, jsonb) to anon, authenticated;
