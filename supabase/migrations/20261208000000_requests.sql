-- Take Care: guest requests (water, towels, power problem…) and questions, as chats with the host.
-- Telegram notifications for hosts.
-- Run once: Supabase dashboard → SQL Editor → paste this file → Run.

create extension if not exists pg_net with schema extensions;

-- ---------- tables ----------
create table if not exists public.requests (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references public.properties (id) on delete cascade,
  owner        uuid not null references auth.users (id) on delete cascade,
  guest_token  uuid not null,                       -- secret id of the guest's phone (no login)
  kind         text not null check (char_length(kind) between 1 and 40),
  title        text not null check (char_length(title) between 1 and 80),
  icon         text not null default '' check (char_length(icon) <= 16),
  status       text not null default 'new' check (status in ('new', 'seen', 'in_progress', 'done', 'cancelled')),
  host_unread  int not null default 0,
  guest_unread int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists requests_owner_idx on public.requests (owner, updated_at desc);
create index if not exists requests_guest_idx on public.requests (guest_token, property_id);

create table if not exists public.request_messages (
  id          bigint generated always as identity primary key,
  request_id  uuid not null references public.requests (id) on delete cascade,
  owner       uuid not null,
  sender      text not null check (sender in ('guest', 'host')),
  body        text not null check (char_length(body) between 1 and 1000),
  via         text not null default 'web' check (via in ('web', 'telegram')),
  created_at  timestamptz not null default now()
);
create index if not exists request_messages_request_idx on public.request_messages (request_id, id);

-- ---------- triggers ----------
-- A new message: copy the owner from its request, bump unread counters.
create or replace function public.request_message_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select owner into new.owner from public.requests where id = new.request_id;
  return new;
end $$;

create or replace function public.request_message_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.sender = 'guest' then
    update public.requests set host_unread = host_unread + 1, updated_at = now() where id = new.request_id;
  else
    update public.requests
      set guest_unread = guest_unread + 1,
          updated_at = now(),
          status = case when status = 'new' then 'seen' else status end
      where id = new.request_id;
  end if;
  return new;
end $$;

drop trigger if exists request_messages_before on public.request_messages;
create trigger request_messages_before before insert on public.request_messages
for each row execute function public.request_message_before();
drop trigger if exists request_messages_after on public.request_messages;
create trigger request_messages_after after insert on public.request_messages
for each row execute function public.request_message_after();

-- Status changes: tell the other side (unread badge).
create or replace function public.request_status_change() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status then
    -- hosts (signed in) may only mark seen / in progress / done; guests cancel through guest_cancel_request
    if current_user = 'authenticated' and new.status not in ('seen', 'in_progress', 'done') then
      raise exception 'Invalid status.';
    end if;
    new.updated_at := now();
    if new.status in ('in_progress', 'done') then new.guest_unread := new.guest_unread + 1; end if;
    if new.status = 'cancelled' then new.host_unread := new.host_unread + 1; end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_status on public.requests;
create trigger requests_status before update on public.requests
for each row execute function public.request_status_change();

-- ---------- host access (signed in) ----------
alter table public.requests enable row level security;
alter table public.request_messages enable row level security;
revoke all on public.requests, public.request_messages from anon, authenticated;
grant select, delete on public.requests to authenticated;
grant update (status, host_unread) on public.requests to authenticated;
grant select on public.request_messages to authenticated;
grant insert (request_id, sender, body) on public.request_messages to authenticated;

drop policy if exists "hosts read own requests" on public.requests;
create policy "hosts read own requests" on public.requests
  for select to authenticated using (owner = auth.uid());
drop policy if exists "hosts update own requests" on public.requests;
create policy "hosts update own requests" on public.requests
  for update to authenticated using (owner = auth.uid())
  with check (owner = auth.uid());
drop policy if exists "hosts delete own requests" on public.requests;
create policy "hosts delete own requests" on public.requests
  for delete to authenticated using (owner = auth.uid());

drop policy if exists "hosts read own messages" on public.request_messages;
create policy "hosts read own messages" on public.request_messages
  for select to authenticated using (owner = auth.uid());
drop policy if exists "hosts reply" on public.request_messages;
create policy "hosts reply" on public.request_messages
  for insert to authenticated
  with check (sender = 'host' and exists (select 1 from public.requests r where r.id = request_id and r.owner = auth.uid()));

-- Live updates on the host page.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'requests') then
    alter publication supabase_realtime add table public.requests;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'request_messages') then
    alter publication supabase_realtime add table public.request_messages;
  end if;
end $$;

-- ---------- guest access (no login: stay code + the phone's secret token) ----------
create or replace function public.guest_limits(p_property uuid, p_token uuid, p_new boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_new and (select count(*) from public.requests
                where property_id = p_property and guest_token = p_token and status in ('new', 'seen', 'in_progress')) >= 5 then
    raise exception 'You already have 5 open requests. Please wait for the host to answer them.';
  end if;
  if (select count(*) from public.request_messages m join public.requests r on r.id = m.request_id
      where r.guest_token = p_token and m.sender = 'guest' and m.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Too many messages. Please try again later.';
  end if;
end $$;

-- All requests of this phone for this stay (open ones, and closed ones from the last 7 days).
create or replace function public.guest_requests(p_code text, p_token uuid, p_read uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
begin
  select id into pid from public.properties where code = upper(trim(p_code));
  if pid is null then return '[]'::jsonb; end if;
  if p_read is not null then
    update public.requests set guest_unread = 0
      where id = p_read and property_id = pid and guest_token = p_token and guest_unread > 0;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select r.id, r.kind, r.title, r.icon, r.status, r.guest_unread, r.created_at, r.updated_at,
        coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at) order by m.id)
                  from public.request_messages m where m.request_id = r.id), '[]'::jsonb) as messages
      from public.requests r
      where r.property_id = pid and r.guest_token = p_token
        and (r.status in ('new', 'seen', 'in_progress') or r.updated_at > now() - interval '7 days')
    ) x), '[]'::jsonb);
end $$;

create or replace function public.guest_create_request(
  p_code text, p_token uuid, p_kind text, p_title text, p_icon text, p_note text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  prop record;
  note text := left(trim(coalesce(p_note, '')), 1000);
  title text := left(trim(coalesce(p_title, '')), 80);
  rid uuid;
begin
  select id, owner, data into prop from public.properties where code = upper(trim(p_code));
  if prop.id is null then raise exception 'No stay found for this code.'; end if;
  if prop.data -> 'requests' ->> 'enabled' = 'false' then raise exception 'Requests are turned off for this stay.'; end if;
  if title = '' then raise exception 'Missing request type.'; end if;
  if p_kind = 'question' and note = '' then raise exception 'Please write your question.'; end if;
  perform public.guest_limits(prop.id, p_token, true);

  insert into public.requests (property_id, owner, guest_token, kind, title, icon)
    values (prop.id, prop.owner, p_token, left(p_kind, 40), title, left(coalesce(p_icon, ''), 16))
    returning id into rid;
  insert into public.request_messages (request_id, sender, body)
    values (rid, 'guest', case when note = '' then title else note end);

  -- housekeeping: forget finished requests after 90 days
  delete from public.requests where status in ('done', 'cancelled') and updated_at < now() - interval '90 days';
  return rid;
end $$;

create or replace function public.guest_send_message(p_code text, p_token uuid, p_request uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  req record;
  body text := left(trim(coalesce(p_body, '')), 1000);
begin
  select r.id, r.property_id into req from public.requests r join public.properties p on p.id = r.property_id
    where r.id = p_request and r.guest_token = p_token and p.code = upper(trim(p_code));
  if req.id is null then raise exception 'Request not found.'; end if;
  if body = '' then return; end if;
  perform public.guest_limits(req.property_id, p_token, false);
  insert into public.request_messages (request_id, sender, body) values (req.id, 'guest', body);
end $$;

create or replace function public.guest_cancel_request(p_code text, p_token uuid, p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.requests r set status = 'cancelled'
    from public.properties p
    where r.id = p_request and r.guest_token = p_token and p.id = r.property_id and p.code = upper(trim(p_code))
      and r.status in ('new', 'seen', 'in_progress');
end $$;

revoke all on function public.guest_limits(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.guest_requests(text, uuid, uuid) from public;
revoke all on function public.guest_create_request(text, uuid, text, text, text, text) from public;
revoke all on function public.guest_send_message(text, uuid, uuid, text) from public;
revoke all on function public.guest_cancel_request(text, uuid, uuid) from public;
grant execute on function public.guest_requests(text, uuid, uuid) to anon, authenticated;
grant execute on function public.guest_create_request(text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.guest_send_message(text, uuid, uuid, text) to anon, authenticated;
grant execute on function public.guest_cancel_request(text, uuid, uuid) to anon, authenticated;

-- ---------- Telegram ----------
-- One bot for the whole app. A host links a Telegram chat once (Connect Telegram → Start).
create table if not exists public.telegram_links (
  chat_id     bigint not null,
  owner       uuid not null references auth.users (id) on delete cascade,
  name        text not null default '',
  created_at  timestamptz not null default now(),
  primary key (chat_id, owner)
);
create table if not exists public.telegram_link_codes (
  code        text primary key,
  owner       uuid not null references auth.users (id) on delete cascade,
  expires_at  timestamptz not null
);
-- Which Telegram message belongs to which request (so a reply in Telegram goes to the right guest).
create table if not exists public.telegram_sent (
  chat_id     bigint not null,
  message_id  bigint not null,
  request_id  uuid not null references public.requests (id) on delete cascade,
  primary key (chat_id, message_id)
);

alter table public.telegram_links enable row level security;
alter table public.telegram_link_codes enable row level security;
alter table public.telegram_sent enable row level security;
revoke all on public.telegram_links, public.telegram_link_codes, public.telegram_sent from anon, authenticated;
grant select, delete on public.telegram_links to authenticated;
drop policy if exists "hosts see own telegram chats" on public.telegram_links;
create policy "hosts see own telegram chats" on public.telegram_links
  for select to authenticated using (owner = auth.uid());
drop policy if exists "hosts remove own telegram chats" on public.telegram_links;
create policy "hosts remove own telegram chats" on public.telegram_links
  for delete to authenticated using (owner = auth.uid());

-- One-time code for the t.me/<bot>?start=<code> link (valid 15 minutes).
create or replace function public.telegram_link_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  c text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Please sign in again.'; end if;
  delete from public.telegram_link_codes where expires_at < now() or owner = auth.uid();
  insert into public.telegram_link_codes (code, owner, expires_at) values (c, auth.uid(), now() + interval '15 minutes');
  return c;
end $$;
revoke all on function public.telegram_link_code() from public, anon;
grant execute on function public.telegram_link_code() to authenticated;

-- Where the database calls the Telegram function. Filled in once after deploying it (not in git):
--   insert into private.settings values ('telegram_function_url', 'https://<project>.supabase.co/functions/v1/telegram'),
--                                       ('internal_secret', '<same as the function secret INTERNAL_SECRET>');
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.settings (key text primary key, value text not null);

create or replace function public.notify_telegram() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  secret text;
begin
  if new.sender <> 'guest' then return new; end if;
  if not exists (select 1 from public.telegram_links where owner = new.owner) then return new; end if;
  select value into url from private.settings where key = 'telegram_function_url';
  select value into secret from private.settings where key = 'internal_secret';
  if url is null or secret is null then return new; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('type', 'notify', 'message_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
  );
  return new;
end $$;
drop trigger if exists request_messages_telegram on public.request_messages;
create trigger request_messages_telegram after insert on public.request_messages
for each row execute function public.notify_telegram();
