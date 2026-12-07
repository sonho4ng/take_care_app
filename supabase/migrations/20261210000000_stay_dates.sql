-- Stay dates: the secrets (door code, Wi-Fi password) are shown only from 24 h before check-in
-- until 4 h after check-out. The rest of the guide stays readable (guests read the way in before
-- they arrive and save it for offline use), and guests can always call their host.
-- Guest requests work only inside that window.
-- The host editor works the window out (in the host's time zone) and saves it in
-- data.info.activeFrom / activeUntil (ISO). Empty = no limit (stays without dates keep working).
-- Run once: Supabase dashboard → SQL Editor → paste this file → Run (after the earlier files).
-- Safe to run again.

-- 'open', 'early' or 'expired'. A value that is not a valid time counts as closed.
create or replace function public.stay_access(d jsonb) returns text
language plpgsql stable set search_path = public as $$
declare
  f text := coalesce(d -> 'info' ->> 'activeFrom', '');
  u text := coalesce(d -> 'info' ->> 'activeUntil', '');
begin
  if f <> '' and now() < f::timestamptz then return 'early'; end if;
  if u <> '' and now() > u::timestamptz then return 'expired'; end if;
  return 'open';
exception when others then
  return 'expired';
end $$;
revoke all on function public.stay_access(jsonb) from public;

-- The stay as guests may see it now: outside its dates, without the door code and Wi-Fi password.
drop function if exists public.stay_closed(jsonb); -- first version of this file
create or replace function public.stay_guest_data(d jsonb) returns jsonb
language sql stable set search_path = public as $$
  select case when public.stay_access(d) = 'open' or d -> 'info' is null then d
    else jsonb_set(jsonb_set(d, '{info,doorCode}', '""'), '{info,wifiPassword}', '""') end
$$;
revoke all on function public.stay_guest_data(jsonb) from public;

-- Guests: the stay (secrets removed outside its dates), or null.
create or replace function public.get_stay(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select public.stay_guest_data(data)
  from public.properties where code = upper(trim(p_code)) limit 1
$$;
revoke all on function public.get_stay(text) from public;
grant execute on function public.get_stay(text) to anon, authenticated;

-- Guests: { data, tr, access } (secrets removed outside its dates), or null.
create or replace function public.get_stay_lang(p_code text, p_lang text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'data', public.stay_guest_data(p.data),
    'tr', coalesce((select t.strings || t.overrides from public.property_translations t
                    where t.property_id = p.id and t.lang = p_lang), '{}'::jsonb),
    'access', public.stay_access(p.data)
  )
  from public.properties p where p.code = upper(trim(p_code)) limit 1
$$;
revoke all on function public.get_stay_lang(text, text) from public;
grant execute on function public.get_stay_lang(text, text) to anon, authenticated;

-- ---------- requests: only while the code is active ----------
create or replace function public.guest_requests(p_code text, p_token uuid, p_read uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
begin
  select id into pid from public.properties where code = upper(trim(p_code)) and public.stay_access(data) = 'open';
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
  if public.stay_access(prop.data) <> 'open' then raise exception 'This stay code is not active now.'; end if;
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

create or replace function public.guest_send_message(p_code text, p_token uuid, p_request uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  req record;
  body text := left(trim(coalesce(p_body, '')), 1000);
begin
  select r.id, r.property_id, r.guest_lang, p.data into req from public.requests r join public.properties p on p.id = r.property_id
    where r.id = p_request and r.guest_token = p_token and p.code = upper(trim(p_code));
  if req.id is null then raise exception 'Request not found.'; end if;
  if public.stay_access(req.data) <> 'open' then raise exception 'This stay code is not active now.'; end if;
  if body = '' then return; end if;
  perform public.guest_limits(req.property_id, p_token, false);
  insert into public.request_messages (request_id, sender, body, lang) values (req.id, 'guest', body, req.guest_lang);
end $$;
