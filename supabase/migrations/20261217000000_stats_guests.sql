-- Statistics counted per guest, not per guest per day:
--   - the guest page now counts each item once per phone per code (a 5-night guest is 1, not 5);
--     'open' stays once per phone per day (the "guests per day" chart);
--   - new event guest|<lang>|house/booking: once per phone per code = how many guests opened the guide;
--   - bookings.opened_at: when the guest first opened their personal link (host's own visits are not sent),
--     so the host sees "7 of 9 guests opened their link, 5 before arriving".
-- Run once after 20261216000000_guide_extras.sql: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.

alter table public.bookings add column if not exists opened_at timestamptz;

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
      or (k = 'guest'  and e in ('house', 'booking'))
      or (k = 'nearby' and e in ('view', 'directions', 'call', 'website', 'book'))
      or (k = 'entity' and e in ('view', 'open'))
      or (k = 'faq'    and e in ('view', 'open', 'show'))
      or (k = 'info'   and e in ('copy_wifi', 'copy_door', 'call_host', 'zalo_host', 'email_host', 'social_host', 'map_house', 'review_link'))
      or (k = 'video'  and e = 'open')
      or (k = 'search' and e = 'miss' and length(trim(i)) >= 2)
    ) then continue; end if;
    if k in ('open', 'guest') and e = 'booking' and r.booking_id is not null then
      update public.bookings set opened_at = now() where id = r.booking_id and opened_at is null;
    end if;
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
