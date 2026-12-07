-- Requests, full circle (plan §20, part A):
--   - problems (power, water, Wi-Fi, AC…) are marked urgent;
--   - the host gives an expected time ("within 15 min" / "at 15:30");
--   - after Done the guest answers "all good" or "still not working" (which reopens the request);
--   - the host is reminded on Telegram when a request is not seen in time, or the expected time has passed;
--   - guests can get a push notification when the status changes or the host answers (web push).
-- Run once after the earlier files: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.
-- Reminders need pg_cron (Database → Extensions → pg_cron), push needs the `push` function (see README).

create extension if not exists pg_net with schema extensions;

-- ---------- new columns ----------
alter table public.requests add column if not exists urgent boolean not null default false;
alter table public.requests add column if not exists eta_at timestamptz;
alter table public.requests add column if not exists eta_kind text;
alter table public.requests add column if not exists guest_ok boolean;
alter table public.requests add column if not exists seen_at timestamptz;
alter table public.requests add column if not exists done_at timestamptz;
alter table public.requests add column if not exists reminded_at timestamptz;
alter table public.requests add column if not exists eta_reminded_at timestamptz;
do $$ begin
  alter table public.requests add constraint requests_eta_kind check (eta_kind in ('within', 'at'));
exception when duplicate_object then null; end $$;
grant update (status, host_unread, eta_at, eta_kind) on public.requests to authenticated;

-- ---------- status changes ----------
-- Who changed it: guests act through security-definer functions that set tc.actor = 'guest'.
create or replace function public.request_status_change() returns trigger
language plpgsql as $$
declare
  by_guest boolean := coalesce(current_setting('tc.actor', true), '') = 'guest';
  bump boolean := false;
begin
  if new.status is distinct from old.status then
    -- hosts (signed in) may only mark seen / in progress / done; guests cancel and reopen through their functions
    if current_user = 'authenticated' and new.status not in ('seen', 'in_progress', 'done') then
      raise exception 'Invalid status.';
    end if;
    new.updated_at := now();
    if new.status in ('seen', 'in_progress', 'done') and new.seen_at is null then new.seen_at := now(); end if;
    if new.status = 'done' then
      new.done_at := now();
      new.guest_ok := null;
    end if;
    if new.status in ('done', 'cancelled') then
      new.eta_reminded_at := null;
    end if;
    if by_guest and new.status = 'in_progress' then
      -- reopened by the guest ("still not working"): the old expected time no longer holds
      new.eta_at := null;
      new.eta_kind := null;
      new.eta_reminded_at := null;
      new.host_unread := new.host_unread + 1;
    elsif new.status in ('in_progress', 'done') then
      bump := true;
    end if;
    if new.status = 'cancelled' then new.host_unread := new.host_unread + 1; end if;
  end if;
  if new.eta_at is distinct from old.eta_at and not by_guest then
    new.eta_reminded_at := null;
    new.updated_at := now();
    if new.eta_at is not null then bump := true; end if;
  end if;
  if bump and not by_guest then new.guest_unread := new.guest_unread + 1; end if;
  return new;
end $$;
drop trigger if exists requests_status on public.requests;
create trigger requests_status before update on public.requests
for each row execute function public.request_status_change();

-- ---------- guests ----------
-- The list carries the new fields.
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
        q.urgent, q.eta_at, q.eta_kind, q.guest_ok, q.done_at,
        coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at,
                                                      'lang', m.lang, 'translated', m.translated, 'tr_lang', m.tr_lang) order by m.id)
                  from public.request_messages m where m.request_id = q.id), '[]'::jsonb) as messages
      from public.requests q
      where q.booking_id = r.booking_id and q.guest_token = p_token
        and (q.status in ('new', 'seen', 'in_progress') or q.updated_at > now() - interval '7 days')
    ) x), '[]'::jsonb);
end $$;

-- New requests: urgent when the host's button says so (older stays: by the button's id).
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
  is_urgent boolean;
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

  select coalesce((x ->> 'urgent')::boolean, p_kind in ('power', 'water_problem', 'wifi', 'ac')) into is_urgent
    from jsonb_array_elements(coalesce(prop.data -> 'requests' -> 'presets', '[]'::jsonb)) x
    where x ->> 'id' = p_kind limit 1;

  insert into public.requests (property_id, booking_id, owner, guest_token, kind, title, icon, guest_lang, urgent)
    values (prop.id, r.booking_id, prop.owner, p_token, left(p_kind, 40), title, left(coalesce(p_icon, ''), 16), lang, coalesce(is_urgent, false))
    returning id into rid;
  -- a one-tap request without a note: the title is already in the host's language
  insert into public.request_messages (request_id, sender, body, lang)
    values (rid, 'guest', case when note = '' then title else note end,
            case when note = '' then coalesce(prop.data ->> 'lang', 'en') else lang end);

  delete from public.requests where status in ('done', 'cancelled') and updated_at < now() - interval '90 days';
  return rid;
end $$;
revoke all on function public.guest_create_request(text, uuid, text, text, text, text, text) from public;
grant execute on function public.guest_create_request(text, uuid, text, text, text, text, text) to anon, authenticated;

-- After Done: "all good" (true) or "still not working" (false: back to In progress, the host is told).
create or replace function public.guest_confirm(p_code text, p_token uuid, p_request uuid, p_ok boolean, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  req record;
  note text := left(trim(coalesce(p_note, '')), 1000);
begin
  select * into r from public.resolve_code(p_code);
  select q.id, q.status, q.guest_lang, coalesce(p.data ->> 'lang', 'en') as host_lang into req
    from public.requests q join public.properties p on p.id = q.property_id
    where q.id = p_request and q.guest_token = p_token and r.booking_id is not null and q.booking_id = r.booking_id;
  if req.id is null then raise exception 'Request not found.'; end if;
  if req.status <> 'done' then return; end if;
  perform set_config('tc.actor', 'guest', true);
  if p_ok then
    update public.requests set guest_ok = true where id = req.id;
    return;
  end if;
  if r.access <> 'open' then raise exception 'This stay code is not active now.'; end if;
  update public.requests set guest_ok = false, status = 'in_progress' where id = req.id;
  -- tells the host (inbox, Telegram) like any guest message
  insert into public.request_messages (request_id, sender, body, lang)
    values (req.id, 'guest',
            case when note <> '' then note when req.host_lang = 'vi' then '↩️ Vẫn chưa được' else '↩️ Still not working' end,
            case when note <> '' then req.guest_lang else req.host_lang end);
end $$;
revoke all on function public.guest_confirm(text, uuid, uuid, boolean, text) from public;
grant execute on function public.guest_confirm(text, uuid, uuid, boolean, text) to anon, authenticated;

-- ---------- reminders for the host (Telegram) ----------
-- Not seen: problems after 10 minutes, other requests after 30 minutes. In progress past the expected time.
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
  loop
    if x.reason = 'unseen' then
      update public.requests set reminded_at = now() where id = x.id;
    else
      update public.requests set eta_reminded_at = now() where id = x.id;
    end if;
    if url is not null and secret is not null then
      perform net.http_post(
        url := url,
        body := jsonb_build_object('type', 'remind', 'request_id', x.id, 'reason', x.reason),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
      );
    end if;
  end loop;
end $$;
revoke all on function public.remind_hosts() from public, anon, authenticated;

-- every 2 minutes (needs the pg_cron extension; skipped with a notice when it is not turned on)
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'take-care-remind';
  perform cron.schedule('take-care-remind', '*/2 * * * *', 'select public.remind_hosts()');
exception when others then
  raise notice 'Reminders not scheduled (turn on pg_cron in Database → Extensions, then run this file again): %', sqlerrm;
end $$;

-- ---------- push notifications for guests (web push) ----------
create table if not exists public.push_subs (
  endpoint     text primary key,
  property_id  uuid not null references public.properties (id) on delete cascade,
  booking_id   uuid not null references public.bookings (id) on delete cascade,
  guest_token  uuid not null,
  p256dh       text not null,
  auth         text not null,
  lang         text not null default 'en',
  created_at   timestamptz not null default now()
);
create index if not exists push_subs_guest_idx on public.push_subs (booking_id, guest_token);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

-- Guests: this phone wants notifications about its requests for this booking.
create or replace function public.guest_push_subscribe(p_code text, p_token uuid, p_sub jsonb, p_lang text default 'en') returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  ep text := p_sub ->> 'endpoint';
begin
  select * into r from public.resolve_code(p_code);
  if r.booking_id is null or r.access <> 'open' then raise exception 'This stay code is not active now.'; end if;
  if ep is null or ep !~ '^https://' or length(ep) > 1000 then raise exception 'Invalid subscription.'; end if;
  insert into public.push_subs (endpoint, property_id, booking_id, guest_token, p256dh, auth, lang)
    values (ep, r.property_id, r.booking_id, p_token, left(p_sub -> 'keys' ->> 'p256dh', 200), left(p_sub -> 'keys' ->> 'auth', 100),
            case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end)
    on conflict (endpoint) do update set property_id = excluded.property_id, booking_id = excluded.booking_id,
      guest_token = excluded.guest_token, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end $$;
revoke all on function public.guest_push_subscribe(text, uuid, jsonb, text) from public;
grant execute on function public.guest_push_subscribe(text, uuid, jsonb, text) to anon, authenticated;

-- Calls the push function: { request_id, event: seen | in_progress | eta | done | message }.
create or replace function public.push_guest(p_request uuid, p_event text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  secret text;
begin
  select value into url from private.settings where key = 'push_function_url';
  select value into secret from private.settings where key = 'internal_secret';
  if url is null or secret is null then return; end if;
  if not exists (select 1 from public.push_subs s join public.requests q on q.booking_id = s.booking_id and q.guest_token = s.guest_token
                 where q.id = p_request) then return; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('request_id', p_request, 'event', p_event),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
  );
end $$;
revoke all on function public.push_guest(uuid, text) from public, anon, authenticated;

create or replace function public.requests_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tc.actor', true), '') = 'guest' then return new; end if;
  if new.status is distinct from old.status and new.status in ('seen', 'in_progress', 'done') then
    perform public.push_guest(new.id, new.status);
  elsif new.eta_at is distinct from old.eta_at and new.eta_at is not null then
    perform public.push_guest(new.id, 'eta');
  end if;
  return new;
end $$;
drop trigger if exists requests_push on public.requests;
create trigger requests_push after update on public.requests
for each row execute function public.requests_push();

create or replace function public.request_messages_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender = 'host' then perform public.push_guest(new.request_id, 'message'); end if;
  return new;
end $$;
drop trigger if exists request_messages_push on public.request_messages;
create trigger request_messages_push after insert on public.request_messages
for each row execute function public.request_messages_push();
