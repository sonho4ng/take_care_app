-- Statistics: totals only, nothing about one guest.
--   - bookings.opened_at is removed: the host no longer sees WHICH guest opened their link. The server remembers
--     "this booking was opened" in private.booking_opened (hosts cannot read it, deleted with the booking) only to
--     count each booking once; hosts get totals per check-in day ("7 of 9 guests opened their link, 5 before arriving").
--   - search words that look like a phone number or an e-mail are not stored (and are deleted now);
--     hosts only see words searched by at least 2 guests.
--   - hosts read the numbers only through host_stats (no direct read of stat_daily).
--   - numbers are kept 6 months instead of 13.
-- The data is used only to improve the guide for guests. It is never sold or shared with anyone else.
-- Run once after 20261217000000_stats_guests.sql: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.booking_opened (
  booking_id uuid primary key references public.bookings (id) on delete cascade
);

-- Does a search word look like personal data (a phone number, an e-mail)?
create or replace function private.personal_term(t text) returns boolean
language sql immutable as $$
  select t like '%@%' or length(regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g')) >= 6
$$;

-- Move the old per-booking dates to totals, then drop the column.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'bookings' and column_name = 'opened_at') then
    insert into private.booking_opened (booking_id)
      select id from public.bookings where opened_at is not null
      on conflict do nothing;
    insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
      select property_id, check_in_date, 'link', '', 'opened', count(*)::int
      from public.bookings where opened_at is not null group by property_id, check_in_date
      on conflict (property_id, day, item_kind, item_id, event) do update set count = excluded.count;
    insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
      select property_id, check_in_date, 'link', '', 'opened_before', count(*)::int
      from public.bookings where opened_at is not null and opened_at < check_in_at group by property_id, check_in_date
      on conflict (property_id, day, item_kind, item_id, event) do update set count = excluded.count;
    alter table public.bookings drop column opened_at;
  end if;
end $$;

delete from public.stat_daily where item_kind = 'search' and private.personal_term(item_id);
delete from public.stat_daily where day < (now() - interval '6 months')::date;

-- Hosts no longer read the table directly (host_stats below applies the rules).
drop policy if exists "hosts read own stats" on public.stat_daily;
revoke all on public.stat_daily from anon, authenticated;

create or replace function public.guest_track(p_code text, p_token uuid, p_events jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  b public.bookings;
  tz text;
  d date;
  h text := md5(coalesce(p_token::text, ''));
  hr timestamptz := date_trunc('hour', now());
  n int;
  ev jsonb;
  k text;
  i text;
  e text;
  first_open boolean;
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
      or (k = 'guest'  and e in ('house', 'booking'))
      or (k = 'nearby' and e in ('view', 'directions', 'call', 'website', 'book'))
      or (k = 'entity' and e in ('view', 'open'))
      or (k = 'faq'    and e in ('view', 'open', 'show'))
      or (k = 'info'   and e in ('copy_wifi', 'copy_door', 'call_host', 'zalo_host', 'email_host', 'social_host', 'map_house', 'review_link'))
      or (k = 'video'  and e = 'open')
      or (k = 'search' and e = 'miss' and length(trim(i)) >= 2 and not private.personal_term(i))
    ) then continue; end if;

    -- a personal link opened for the first time: counted on the booking's check-in day, nothing kept on the booking
    if k in ('open', 'guest') and e = 'booking' and r.booking_id is not null then
      insert into private.booking_opened (booking_id) values (r.booking_id) on conflict do nothing;
      get diagnostics n = row_count;
      first_open := n > 0;
      if first_open then
        select * into b from public.bookings where id = r.booking_id;
        insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
          values (r.property_id, b.check_in_date, 'link', '', 'opened', 1)
          on conflict (property_id, day, item_kind, item_id, event) do update set count = stat_daily.count + 1;
        if now() < b.check_in_at then
          insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
            values (r.property_id, b.check_in_date, 'link', '', 'opened_before', 1)
            on conflict (property_id, day, item_kind, item_id, event) do update set count = stat_daily.count + 1;
        end if;
      end if;
    end if;

    insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
      values (r.property_id, d, k, i, e, 1)
      on conflict (property_id, day, item_kind, item_id, event) do update set count = stat_daily.count + 1;
  end loop;

  if random() < 0.02 then
    delete from public.stat_limits where hour < now() - interval '2 hours';
    delete from public.stat_daily where day < (now() - interval '6 months')::date;
  end if;
end $$;
revoke all on function public.guest_track(text, uuid, jsonb) from public;
grant execute on function public.guest_track(text, uuid, jsonb) to anon, authenticated;

-- Hosts: totals of their own stays since a day.
--   totals: per item (search words only when at least 2 guests searched them)
--   daily:  guests per day (chart)
--   links:  personal links opened, per check-in day (opened / opened_before)
create or replace function public.host_stats(p_property uuid, p_since date) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select * from public.stat_daily
    where day >= p_since
      and property_id in (select id from public.properties where owner = auth.uid())
      and (p_property is null or property_id = p_property)
  ), t as (
    select property_id, item_kind, item_id, event, sum(count)::int as n from s
    where item_kind <> 'link'
    group by property_id, item_kind, item_id, event
  )
  select jsonb_build_object(
    'totals', coalesce((
      select jsonb_agg(jsonb_build_object('p', property_id, 'k', item_kind, 'i', item_id, 'e', event, 'n', n))
      from t where item_kind <> 'search' or n >= 2), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('d', day, 'n', n) order by day)
      from (select day, sum(count)::int as n from s where item_kind = 'open' group by day) x), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('p', property_id, 'd', day, 'e', event, 'n', n))
      from (select property_id, day, event, sum(count)::int as n from s where item_kind = 'link'
            group by property_id, day, event) x), '[]'::jsonb)
  )
$$;
revoke all on function public.host_stats(uuid, date) from public, anon;
grant execute on function public.host_stats(uuid, date) to authenticated;
