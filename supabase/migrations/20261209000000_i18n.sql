-- Take Care: many languages.
--  - Each text is machine-translated ONCE and kept for good (translation_cache, shared by all stays and hosts).
--  - Each stay keeps its translations per language (property_translations); guests only read them.
--  - Chat messages are translated once, into the reader's language, and kept with the message.
-- Run once: Supabase dashboard → SQL Editor → paste this file → Run.

-- ---------- translation memory (only the translate function uses it) ----------
create table if not exists public.translation_cache (
  src         text not null,              -- language of the source text
  tgt         text not null,              -- language of the translation
  hash        text not null,              -- sha-256 of the source text
  translated  text not null,
  created_at  timestamptz not null default now(),
  primary key (src, tgt, hash)
);
alter table public.translation_cache enable row level security;
revoke all on public.translation_cache from anon, authenticated;

-- Characters sent to the translation service each month (to stay inside the free quota).
create table if not exists public.translation_usage (
  month  text primary key,                -- 'YYYY-MM'
  chars  bigint not null default 0
);
alter table public.translation_usage enable row level security;
revoke all on public.translation_usage from anon, authenticated;

-- Adds p_chars to this month if it stays within p_limit. Returns false (and adds nothing) otherwise.
create or replace function public.translation_reserve(p_chars bigint, p_limit bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  m text := to_char(now() at time zone 'utc', 'YYYY-MM');
  ok boolean;
begin
  insert into public.translation_usage (month, chars) values (m, 0) on conflict (month) do nothing;
  update public.translation_usage set chars = chars + p_chars
    where month = m and chars + p_chars <= p_limit
    returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.translation_reserve(bigint, bigint) from public, anon, authenticated;
grant execute on function public.translation_reserve(bigint, bigint) to service_role;

-- ---------- translations of each stay ----------
create table if not exists public.property_translations (
  property_id  uuid not null references public.properties (id) on delete cascade,
  lang         text not null check (lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr')),
  strings      jsonb not null default '{}'::jsonb,   -- { source text: machine translation }
  overrides    jsonb not null default '{}'::jsonb,   -- { source text: the host's own translation }
  missing      int not null default 0,               -- texts not translated yet (e.g. monthly quota reached)
  updated_at   timestamptz not null default now(),
  primary key (property_id, lang)
);
alter table public.property_translations enable row level security;
revoke all on public.property_translations from anon, authenticated;
grant select on public.property_translations to authenticated;
grant insert (property_id, lang, overrides), update (overrides) on public.property_translations to authenticated;

drop policy if exists "hosts read own translations" on public.property_translations;
create policy "hosts read own translations" on public.property_translations
  for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));
drop policy if exists "hosts add own translations" on public.property_translations;
create policy "hosts add own translations" on public.property_translations
  for insert to authenticated
  with check (exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));
drop policy if exists "hosts edit own translations" on public.property_translations;
create policy "hosts edit own translations" on public.property_translations
  for update to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));

-- Guests: the stay plus its translations in one language. { data, tr } or null.
create or replace function public.get_stay_lang(p_code text, p_lang text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'data', p.data,
    'tr', coalesce((select t.strings || t.overrides from public.property_translations t
                    where t.property_id = p.id and t.lang = p_lang), '{}'::jsonb)
  )
  from public.properties p where p.code = upper(trim(p_code)) limit 1
$$;
revoke all on function public.get_stay_lang(text, text) from public;
grant execute on function public.get_stay_lang(text, text) to anon, authenticated;

-- ---------- chat ----------
alter table public.requests add column if not exists guest_lang text not null default 'en';
alter table public.request_messages add column if not exists lang text;          -- language it was written in
alter table public.request_messages add column if not exists translated text;    -- in the reader's language
alter table public.request_messages add column if not exists tr_lang text;       -- language of `translated`

-- Guests' list now carries the translations.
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
        coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'created_at', m.created_at,
                                                      'lang', m.lang, 'translated', m.translated, 'tr_lang', m.tr_lang) order by m.id)
                  from public.request_messages m where m.request_id = r.id), '[]'::jsonb) as messages
      from public.requests r
      where r.property_id = pid and r.guest_token = p_token
        and (r.status in ('new', 'seen', 'in_progress') or r.updated_at > now() - interval '7 days')
    ) x), '[]'::jsonb);
end $$;

-- New: the guest's language (older pages leave it out → English).
drop function if exists public.guest_create_request(text, uuid, text, text, text, text);
create or replace function public.guest_create_request(
  p_code text, p_token uuid, p_kind text, p_title text, p_icon text, p_note text default '', p_lang text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  prop record;
  note text := left(trim(coalesce(p_note, '')), 1000);
  title text := left(trim(coalesce(p_title, '')), 80);
  lang text := case when p_lang in ('vi', 'en', 'zh', 'ko', 'ja', 'fr') then p_lang else 'en' end;
  rid uuid;
begin
  select id, owner, data into prop from public.properties where code = upper(trim(p_code));
  if prop.id is null then raise exception 'No stay found for this code.'; end if;
  if prop.data -> 'requests' ->> 'enabled' = 'false' then raise exception 'Requests are turned off for this stay.'; end if;
  if title = '' then raise exception 'Missing request type.'; end if;
  if p_kind = 'question' and note = '' then raise exception 'Please write your question.'; end if;
  perform public.guest_limits(prop.id, p_token, true);

  insert into public.requests (property_id, owner, guest_token, kind, title, icon, guest_lang)
    values (prop.id, prop.owner, p_token, left(p_kind, 40), title, left(coalesce(p_icon, ''), 16), lang)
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

-- Guest messages are in the language the guest chose for this request.
create or replace function public.guest_send_message(p_code text, p_token uuid, p_request uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  req record;
  body text := left(trim(coalesce(p_body, '')), 1000);
begin
  select r.id, r.property_id, r.guest_lang into req from public.requests r join public.properties p on p.id = r.property_id
    where r.id = p_request and r.guest_token = p_token and p.code = upper(trim(p_code));
  if req.id is null then raise exception 'Request not found.'; end if;
  if body = '' then return; end if;
  perform public.guest_limits(req.property_id, p_token, false);
  insert into public.request_messages (request_id, sender, body, lang) values (req.id, 'guest', body, req.guest_lang);
end $$;

-- Host messages: written in the stay's language. Fill in lang when missing.
create or replace function public.request_message_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select owner into new.owner from public.requests where id = new.request_id;
  if new.lang is null then
    select case when new.sender = 'guest' then r.guest_lang else coalesce(p.data ->> 'lang', 'en') end
      into new.lang
      from public.requests r join public.properties p on p.id = r.property_id
      where r.id = new.request_id;
  end if;
  new.translated := null;
  new.tr_lang := null;
  return new;
end $$;

-- After a new message: translate it (when needed), then tell Telegram.
-- With translation set up, the translate function tells Telegram itself, after translating,
-- so the host gets the translated text right away.
create or replace function public.notify_telegram() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  url text;
  tr_url text;
  secret text;
  reader text;
begin
  select value into secret from private.settings where key = 'internal_secret';
  select value into tr_url from private.settings where key = 'translate_function_url';
  if secret is null then return new; end if;

  select case when new.sender = 'guest' then coalesce(p.data ->> 'lang', 'en') else r.guest_lang end
    into reader
    from public.requests r join public.properties p on p.id = r.property_id
    where r.id = new.request_id;

  if tr_url is not null and reader is not null and reader <> coalesce(new.lang, reader) then
    perform net.http_post(
      url := tr_url,
      body := jsonb_build_object('type', 'message', 'message_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
    );
    return new;
  end if;

  if new.sender <> 'guest' then return new; end if;
  if not exists (select 1 from public.telegram_links where owner = new.owner) then return new; end if;
  select value into url from private.settings where key = 'telegram_function_url';
  if url is null then return new; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('type', 'notify', 'message_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret)
  );
  return new;
end $$;

-- Hosts get live updates when a translation arrives (UPDATE on request_messages): already in the publication.
-- After deploying the translate function, tell the database where it is (not in git):
--   insert into private.settings values ('translate_function_url', 'https://<project>.supabase.co/functions/v1/translate');
