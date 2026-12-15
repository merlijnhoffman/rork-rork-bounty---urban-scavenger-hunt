-- BOUNTY: usernames, profile photos and zone sync
-- Paste into Supabase Dashboard → SQL Editor → Run. Safe to run more than once.
-- Changes no existing rows except giving every zone version 0.

-- 0. Profiles table (created only if it does not exist yet) ---------------
-- One row per signed-in player, keyed on their Supabase Auth user id.
-- The app already writes id + email here on sign-up and sign-in.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  phone_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists phone_number text;
alter table public.profiles add column if not exists created_at timestamptz default now();

-- 1. Profile columns -------------------------------------------------------
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- 3–20 characters: letters, numbers, underscore or dot.
do $$ begin
  alter table public.profiles
    add constraint profiles_username_format
    check (username is null or username ~ '^[A-Za-z0-9_.]{3,20}$');
exception when duplicate_object then null; end $$;

-- Usernames are unique regardless of upper/lower case.
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

-- 2. Profiles row-level security: users read and edit only their own row ----
alter table public.profiles enable row level security;

do $$ begin
  create policy "profiles_select_own" on public.profiles
    for select to authenticated using (id = auth.uid());
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "profiles_insert_own" on public.profiles
    for insert to authenticated with check (id = auth.uid());
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "profiles_update_own" on public.profiles
    for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
exception when duplicate_object then null; end $$;

-- 3. Avatar storage bucket -------------------------------------------------
-- Public read (photos are shown by URL); max 2 MB; images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Users may only write inside their own folder: avatars/<their user id>/...
do $$ begin
  create policy "avatars_insert_own" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "avatars_update_own" on storage.objects
    for update to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "avatars_delete_own" on storage.objects
    for delete to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

-- Listing own folder (used to clean up the previous photo).
do $$ begin
  create policy "avatars_select_own" on storage.objects
    for select to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

-- 4. Zone sync between the admin app and the player app -------------------
-- The admin app bumps zone_version and sets published_at when it confirms a
-- zone change. Players react only when the version goes up.
alter table public.event_zones add column if not exists current_radius numeric;
alter table public.event_zones add column if not exists zone_version int not null default 0;
alter table public.event_zones add column if not exists published_at timestamptz;

-- Keep realtime updates flowing to players (no-op if already enabled).
do $$ begin
  alter publication supabase_realtime add table public.event_zones;
exception when duplicate_object then null; when undefined_object then null; end $$;
