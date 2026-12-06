-- Take Care: hosts, their properties (stays) and 360° photos.
-- Run once: Supabase dashboard → SQL Editor → paste this file → Run.

-- ---------- properties ----------
create table if not exists public.properties (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-Z0-9]{3,20}$'),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists properties_owner_idx on public.properties (owner);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists properties_touch on public.properties;
create trigger properties_touch before update on public.properties
for each row execute function public.touch_updated_at();

-- Hosts see and change only their own properties.
alter table public.properties enable row level security;

drop policy if exists "hosts manage own properties" on public.properties;
create policy "hosts manage own properties" on public.properties
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

-- Guests (not logged in) read one property by its code, never a list.
create or replace function public.get_stay(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select data from public.properties where code = upper(trim(p_code)) limit 1
$$;
revoke all on function public.get_stay(text) from public;
grant execute on function public.get_stay(text) to anon, authenticated;

-- Is a code free? (codes are unique across all hosts)
create or replace function public.code_available(p_code text, p_except uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.properties where code = upper(trim(p_code)) and (p_except is null or id <> p_except)
  )
$$;
revoke all on function public.code_available(text, uuid) from public;
grant execute on function public.code_available(text, uuid) to authenticated;

-- ---------- 360° photos ----------
-- Public bucket: guests load photos by URL. Hosts write only in their own folder: <user id>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('panoramas', 'panoramas', true, 52428800, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "hosts upload own panoramas" on storage.objects;
create policy "hosts upload own panoramas" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'panoramas' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "hosts update own panoramas" on storage.objects;
create policy "hosts update own panoramas" on storage.objects
  for update to authenticated
  using (bucket_id = 'panoramas' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "hosts delete own panoramas" on storage.objects;
create policy "hosts delete own panoramas" on storage.objects
  for delete to authenticated
  using (bucket_id = 'panoramas' and (storage.foldername(name))[1] = auth.uid()::text);
