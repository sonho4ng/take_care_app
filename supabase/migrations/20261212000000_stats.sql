-- Statistics for hosts: what guests look at and tap (nearby places, rooms / objects, questions, quick info),
-- and what they search for without finding it. Only totals per day: no names, phones or guest ids are kept.
-- The guest page counts each item at most once per phone per day, so the numbers are close to "how many guests".
-- Run once after the earlier files: Supabase dashboard → SQL Editor → paste this file → Run. Safe to run again.

create table if not exists public.stat_daily (
  property_id  uuid not null references public.properties (id) on delete cascade,
  day          date not null,              -- the house's local date
  item_kind    text not null,              -- open | nearby | entity | faq | info | video | search
  item_id      text not null default '',   -- place / entity / question id; language for 'open'; the words for 'search'
  event        text not null,              -- see guest_track below
  count        int  not null default 0,
  primary key (property_id, day, item_kind, item_id, event)
);
create index if not exists stat_daily_day_idx on public.stat_daily (property_id, day);

-- Hosts read the statistics of their own stays. Only guest_track writes.
alter table public.stat_daily enable row level security;
revoke all on public.stat_daily from anon, authenticated;
grant select on public.stat_daily to authenticated;
drop policy if exists "hosts read own stats" on public.stat_daily;
create policy "hosts read own stats" on public.stat_daily
  for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.owner = auth.uid()));

-- Anti-spam: how many batches each phone sent this hour (a hash of the phone's id, kept for 2 hours only).
create table if not exists public.stat_limits (
  token_hash  text not null,
  hour        timestamptz not null,
  n           int not null default 0,
  primary key (token_hash, hour)
);
alter table public.stat_limits enable row level security;
revoke all on public.stat_limits from anon, authenticated;

-- Guests: add a batch of events, e.g. [{"k":"nearby","i":"n123","e":"directions"}, {"k":"search","i":"may say","e":"miss"}].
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
      or (k = 'nearby' and e in ('view', 'directions', 'call'))
      or (k = 'entity' and e in ('view', 'open'))
      or (k = 'faq'    and e in ('view', 'open', 'show'))
      or (k = 'info'   and e in ('copy_wifi', 'copy_door', 'call_host', 'zalo_host'))
      or (k = 'video'  and e = 'open')
      or (k = 'search' and e = 'miss' and length(trim(i)) >= 2)
    ) then continue; end if;
    insert into public.stat_daily (property_id, day, item_kind, item_id, event, count)
      values (r.property_id, d, k, i, e, 1)
      on conflict (property_id, day, item_kind, item_id, event) do update set count = stat_daily.count + 1;
  end loop;

  -- housekeeping, now and then
  if random() < 0.02 then
    delete from public.stat_limits where hour < now() - interval '2 hours';
    delete from public.stat_daily where day < (now() - interval '13 months')::date;
  end if;
end $$;
revoke all on function public.guest_track(text, uuid, jsonb) from public;
grant execute on function public.guest_track(text, uuid, jsonb) to anon, authenticated;

-- Hosts: totals for one stay (or all their stays) since a day, plus opens per day. RLS limits it to their own stays.
create or replace function public.host_stats(p_property uuid, p_since date) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'totals', coalesce((
      select jsonb_agg(jsonb_build_object('p', property_id, 'k', item_kind, 'i', item_id, 'e', event, 'n', n))
      from (select property_id, item_kind, item_id, event, sum(count)::int as n from public.stat_daily
            where day >= p_since and (p_property is null or property_id = p_property)
            group by property_id, item_kind, item_id, event) t), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('d', day, 'n', n) order by day)
      from (select day, sum(count)::int as n from public.stat_daily
            where day >= p_since and item_kind = 'open' and (p_property is null or property_id = p_property)
            group by day) t), '[]'::jsonb)
  )
$$;
revoke all on function public.host_stats(uuid, date) from public, anon;
grant execute on function public.host_stats(uuid, date) to authenticated;
