-- Team, guests (CRM), calendar sync, automatic messages.
--   1. Team: a host invites staff by e-mail. Staff see the host's stays, guests and requests, mark rooms ready,
--      answer guests, get Telegram alerts; they do not edit the guide, see statistics, delete stays or manage the team.
--      One staff account belongs to one team (and has no stays of its own).
--   2. Guests: a private note per booking and per guest (guests are recognised by the last 9 digits of their phone),
--      (8 digits or more), "link sent" mark; bookings and guest notes are deleted 24 months after the last check-out.
--   3. Calendar sync (iCal from Airbnb, Booking.com…): feeds per stay, synced every 30 minutes by the `ical` function.
--   4. Automatic messages: web push to the guest's phone on arrival day, the evening before check-out and after check-out.
-- Run once after the earlier files: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.
-- Then deploy the `ical` function and redeploy `push` (see README).

-- ============ 1. team ============
-- Telegram: who linked a chat (a staff member's chat is linked to the host, so every alert reaches them too)
alter table public.telegram_links add column if not exists added_by uuid references auth.users (id) on delete cascade;
alter table public.telegram_link_codes add column if not exists added_by uuid;
create table if not exists public.team_members (
  member      uuid primary key references auth.users (id) on delete cascade,
  owner       uuid not null references auth.users (id) on delete cascade,
  email       text not null default '',
  created_at  timestamptz not null default now(),
  check (member <> owner)
);
create index if not exists team_members_owner_idx on public.team_members (owner);
create table if not exists public.team_invites (
  owner       uuid not null references auth.users (id) on delete cascade,
  email       text not null check (email = lower(email) and email ~ '^[^\s@]+@[^\s@]+$'),
  created_at  timestamptz not null default now(),
  primary key (owner, email)
);
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;
revoke all on public.team_members, public.team_invites from anon, authenticated;

-- Whose data this account works on: the host it works for (staff), else itself.
create or replace function public.team_owner() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select owner from public.team_members where member = auth.uid()), auth.uid())
$$;
revoke all on function public.team_owner() from public, anon;
grant execute on function public.team_owner() to authenticated;

-- The host page asks once after sign-in: role, and the team (for the host).
create or replace function public.team_info() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  boss uuid;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select owner into boss from public.team_members where member = me;
  if boss is not null then
    return jsonb_build_object('role', 'staff', 'owner_email', (select email from auth.users where id = boss));
  end if;
  return jsonb_build_object(
    'role', 'owner',
    'members', coalesce((select jsonb_agg(jsonb_build_object('email', m.email, 'since', m.created_at) order by m.created_at)
                         from public.team_members m where m.owner = me), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(i.email order by i.created_at) from public.team_invites i where i.owner = me), '[]'::jsonb));
end $$;
revoke all on function public.team_info() from public, anon;
grant execute on function public.team_info() to authenticated;

create or replace function public.team_invite(p_email text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  e text := lower(trim(coalesce(p_email, '')));
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  if exists (select 1 from public.team_members where member = me) then raise exception 'Only the host can invite.'; end if;
  if e !~ '^[^\s@]+@[^\s@]+$' then raise exception 'Please enter an e-mail address.'; end if;
  if e = (select lower(email) from auth.users where id = me) then raise exception 'This is your own e-mail.'; end if;
  if (select count(*) from public.team_invites where owner = me) + (select count(*) from public.team_members where owner = me) >= 20 then
    raise exception 'A team can have at most 20 people.';
  end if;
  insert into public.team_invites (owner, email) values (me, e) on conflict do nothing;
end $$;
revoke all on function public.team_invite(text) from public, anon;
grant execute on function public.team_invite(text) to authenticated;

-- The host removes a person (member or open invite) by e-mail.
create or replace function public.team_remove(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
begin
  delete from public.team_invites where owner = auth.uid() and email = e;
  delete from public.telegram_links l using public.team_members m
    where m.owner = auth.uid() and lower(m.email) = e and l.owner = auth.uid() and l.added_by = m.member;
  delete from public.team_members where owner = auth.uid() and lower(email) = e;
end $$;
revoke all on function public.team_remove(text) from public, anon;
grant execute on function public.team_remove(text) to authenticated;

-- Called after sign-in: an invite for this e-mail → join that team.
-- Returns 'joined', 'none', or 'has_stays' (an account with its own stays cannot become staff).
create or replace function public.team_accept() returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  me uuid := auth.uid();
  e text;
  inv record;
begin
  if me is null then return 'none'; end if;
  if exists (select 1 from public.team_members where member = me) then return 'none'; end if;
  select lower(email) into e from auth.users where id = me;
  select * into inv from public.team_invites where email = e order by created_at desc limit 1;
  if inv.owner is null then return 'none'; end if;
  if exists (select 1 from public.properties where owner = me) then return 'has_stays'; end if;
  insert into public.team_members (member, owner, email) values (me, inv.owner, e) on conflict do nothing;
  delete from public.team_invites where email = e;
  return 'joined';
end $$;
revoke all on function public.team_accept() from public, anon;
grant execute on function public.team_accept() to authenticated;

create or replace function public.team_leave() returns void
language sql security definer set search_path = public as $$
  delete from public.telegram_links where added_by = auth.uid();
  delete from public.team_members where member = auth.uid();
$$;
revoke all on function public.team_leave() from public, anon;
grant execute on function public.team_leave() to authenticated;

-- ---------- what staff may see and do ----------
-- stays: read (the host keeps the only right to change or delete them)
drop policy if exists "team reads properties" on public.properties;
create policy "team reads properties" on public.properties
  for select to authenticated using (owner = (select public.team_owner()));

-- bookings: everything; a booking always belongs to the stay's host
drop policy if exists "hosts manage own bookings" on public.bookings;
create policy "hosts manage own bookings" on public.bookings
  for all to authenticated
  using (owner = (select public.team_owner()))
  with check (owner = (select public.team_owner())
              and exists (select 1 from public.properties p where p.id = property_id and p.owner = (select public.team_owner())));
create or replace function public.booking_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select owner into new.owner from public.properties where id = new.property_id;
  return new;
end $$;
drop trigger if exists bookings_owner on public.bookings;
create trigger bookings_owner before insert or update of property_id on public.bookings
for each row execute function public.booking_owner();

-- requests and messages
drop policy if exists "hosts read own requests" on public.requests;
create policy "hosts read own requests" on public.requests
  for select to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts update own requests" on public.requests;
create policy "hosts update own requests" on public.requests
  for update to authenticated using (owner = (select public.team_owner()))
  with check (owner = (select public.team_owner()));
drop policy if exists "hosts delete own requests" on public.requests;
create policy "hosts delete own requests" on public.requests
  for delete to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts read own messages" on public.request_messages;
create policy "hosts read own messages" on public.request_messages
  for select to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts reply" on public.request_messages;
create policy "hosts reply" on public.request_messages
  for insert to authenticated
  with check (sender = 'host' and exists (select 1 from public.requests r where r.id = request_id and r.owner = (select public.team_owner())));

create or replace function public.host_decide_change(
  p_request uuid, p_ok boolean, p_time text default null, p_nights int default null,
  p_fee text default '', p_reason text default '', p_force boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.requests where id = p_request and owner = public.team_owner()) then
    raise exception 'Request not found.';
  end if;
  return public.decide_change(p_request, p_ok, p_time, p_nights, p_fee, p_reason, p_force);
end $$;
create or replace function public.host_lost_update(p_request uuid, p_result text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.requests where id = p_request and owner = public.team_owner()) then
    raise exception 'Request not found.';
  end if;
  perform public.lost_update(p_request, p_result, p_note);
end $$;

-- passport / ID photos (staff do the check-in registration too)
drop policy if exists "hosts see own guest documents" on public.guest_documents;
create policy "hosts see own guest documents" on public.guest_documents
  for select to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts delete own guest documents" on public.guest_documents;
create policy "hosts delete own guest documents" on public.guest_documents
  for delete to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts read own guest docs" on storage.objects;
create policy "hosts read own guest docs" on storage.objects
  for select to authenticated
  using (bucket_id = 'guest-docs' and (storage.foldername(name))[1] = (select public.team_owner())::text);
drop policy if exists "hosts delete own guest docs" on storage.objects;
create policy "hosts delete own guest docs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'guest-docs' and (storage.foldername(name))[1] = (select public.team_owner())::text);
create or replace function public.host_doc_counts(p_property uuid) returns jsonb
language sql stable security definer set search_path = public, storage as $$
  select coalesce(jsonb_object_agg(booking_id, n), '{}'::jsonb) from (
    select d.booking_id, count(*)::int as n from public.guest_documents d
      where d.property_id = p_property and d.owner = public.team_owner()
        and exists (select 1 from storage.objects o where o.bucket_id = 'guest-docs' and o.name = d.path)
      group by d.booking_id) t
$$;

-- Telegram: a staff member's chat is linked to the host (so every alert reaches them too); added_by = who linked it
drop policy if exists "hosts see own telegram chats" on public.telegram_links;
create policy "hosts see own telegram chats" on public.telegram_links
  for select to authenticated using (owner = (select public.team_owner()));
drop policy if exists "hosts remove own telegram chats" on public.telegram_links;
create policy "hosts remove own telegram chats" on public.telegram_links
  for delete to authenticated using (owner = auth.uid() or added_by = auth.uid());
create or replace function public.telegram_link_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  c text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  delete from public.telegram_link_codes where expires_at < now() or added_by = auth.uid() or (added_by is null and owner = auth.uid());
  insert into public.telegram_link_codes (code, owner, added_by, expires_at) values (c, public.team_owner(), auth.uid(), now() + interval '15 minutes');
  return c;
end $$;

-- ============ 2. guests (CRM) ============
alter table public.bookings add column if not exists host_note text not null default '';
alter table public.bookings add column if not exists link_sent_at timestamptz;
alter table public.bookings add column if not exists source text not null default 'manual';
alter table public.bookings add column if not exists external_uid text;
alter table public.bookings add column if not exists phone_key text
  generated always as (case when length(regexp_replace(guest_phone, '\D', '', 'g')) >= 8
                                then right(regexp_replace(guest_phone, '\D', '', 'g'), 9) end) stored;
do $$ begin
  alter table public.bookings add constraint bookings_host_note_len check (length(host_note) <= 2000);
exception when duplicate_object then null; end $$;
create unique index if not exists bookings_external_uid_idx on public.bookings (property_id, external_uid) where external_uid is not null;
create index if not exists bookings_phone_key_idx on public.bookings (owner, phone_key) where phone_key is not null;

create table if not exists public.guest_notes (
  owner       uuid not null default public.team_owner() references auth.users (id) on delete cascade,
  phone_key   text not null check (phone_key ~ '^\d{8,9}$'),
  note        text not null default '' check (length(note) <= 2000),
  updated_at  timestamptz not null default now(),
  primary key (owner, phone_key)
);
alter table public.guest_notes enable row level security;
drop policy if exists "team manages guest notes" on public.guest_notes;
create policy "team manages guest notes" on public.guest_notes
  for all to authenticated
  using (owner = (select public.team_owner()))
  with check (owner = (select public.team_owner()));
grant select, insert, update, delete on public.guest_notes to authenticated;

-- Kept 24 months after the last check-out, then deleted (see privacy.html).
create or replace function public.crm_retention() returns void
language sql security definer set search_path = public as $$
  delete from public.bookings where check_out_at < now() - interval '24 months';
  delete from public.guest_notes n
    where n.updated_at < now() - interval '24 months'
      and not exists (select 1 from public.bookings b where b.owner = n.owner and b.phone_key = n.phone_key);
$$;
revoke all on function public.crm_retention() from public, anon, authenticated;

-- ============ 3. calendar sync (iCal) ============
create table if not exists public.ical_feeds (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references public.properties (id) on delete cascade,
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url           text not null check (url ~ '^https://' and length(url) <= 1000),
  label         text not null default '' check (length(label) <= 40),
  last_sync_at  timestamptz,
  last_error    text not null default '',
  last_count    int,
  created_at    timestamptz not null default now(),
  unique (property_id, url)
);
alter table public.ical_feeds enable row level security;
drop policy if exists "hosts manage own feeds" on public.ical_feeds;
create policy "hosts manage own feeds" on public.ical_feeds
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));
grant select, insert, update, delete on public.ical_feeds to authenticated;

-- A synced booking the host deleted is not brought back by the next sync.
create table if not exists private.ical_ignored (
  property_id uuid not null,
  uid         text not null,
  primary key (property_id, uid)
);
create or replace function public.booking_deleted() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if old.external_uid is not null then
    insert into private.ical_ignored (property_id, uid) values (old.property_id, old.external_uid) on conflict do nothing;
  end if;
  return old;
end $$;
drop trigger if exists bookings_deleted on public.bookings;
create trigger bookings_deleted after delete on public.bookings
for each row execute function public.booking_deleted();

-- Used by the `ical` function (service role).
create or replace function public.ical_is_ignored(p_property uuid, p_uid text) returns boolean
language sql stable security definer set search_path = private as $$
  select exists (select 1 from private.ical_ignored where property_id = p_property and uid = p_uid)
$$;
revoke all on function public.ical_is_ignored(uuid, text) from public, anon, authenticated;
grant execute on function public.ical_is_ignored(uuid, text) to service_role;

create or replace function public.ical_sync_all() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  secret text;
begin
  select value into url from private.settings where key = 'ical_function_url';
  select value into secret from private.settings where key = 'internal_secret';
  if url is null or secret is null or not exists (select 1 from public.ical_feeds) then return; end if;
  perform net.http_post(url := url, body := '{"all":true}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret));
end $$;
revoke all on function public.ical_sync_all() from public, anon, authenticated;

-- ============ 4. automatic messages (web push at the stay's milestones) ============
create table if not exists private.milestone_sent (
  booking_id  uuid not null references public.bookings (id) on delete cascade,
  event       text not null,
  sent_at     timestamptz not null default now(),
  primary key (booking_id, event)
);
-- arrival: arrival day from 09:00 (house time) · checkout_eve: the day before check-out from 19:00 · thanks: 2 h after check-out
create or replace function public.push_milestones() returns void
language plpgsql security definer set search_path = public, private as $$
declare
  b record;
  ev text;
  local timestamp;
begin
  for b in
    select bk.* from public.bookings bk
      where bk.check_out_at > now() - interval '2 days' and bk.check_in_at < now() + interval '1 day'
        and exists (select 1 from public.push_subs s where s.booking_id = bk.id)
  loop
    local := now() at time zone b.tz;
    ev := case
      when now() >= b.check_out_at + interval '2 hours' then 'thanks'
      when local::date = b.check_out_date - 1 and local::time >= '19:00' then 'checkout_eve'
      when local::date = b.check_in_date and local::time >= '09:00' and now() < b.check_out_at then 'arrival'
    end;
    if ev is null then continue; end if;
    insert into private.milestone_sent (booking_id, event) values (b.id, ev) on conflict do nothing;
    if found then perform public.push_booking(b.id, ev); end if;
  end loop;
end $$;
revoke all on function public.push_milestones() from public, anon, authenticated;

-- ---------- schedules ----------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname in ('take-care-milestones', 'take-care-ical', 'take-care-crm-retention');
  perform cron.schedule('take-care-milestones', '*/15 * * * *', 'select public.push_milestones()');
  perform cron.schedule('take-care-ical', '*/30 * * * *', 'select public.ical_sync_all()');
  perform cron.schedule('take-care-crm-retention', '17 3 * * *', 'select public.crm_retention()');
exception when others then
  raise notice 'Not scheduled (turn on pg_cron in Database → Extensions, then run this file again): %', sqlerrm;
end $$;

-- After deploying the `ical` function, once (not in git):
--   insert into private.settings values ('ical_function_url', 'https://<project>.supabase.co/functions/v1/ical')
--   on conflict (key) do update set value = excluded.value;
