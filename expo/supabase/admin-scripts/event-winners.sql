-- BOUNTY: winner declarations (used by the declare-winner edge function)
-- Paste into Supabase Dashboard -> SQL Editor -> Run. Safe to run more than once.
-- Creates (or completes) the event_winners table and enables Realtime for it.
-- Changes no existing rows.

-- Run this ONLY in the BOUNTY project (ref jmlqcdcegejeunblzemh), the one
-- that holds the events, tickets and profiles tables.

-- 0. Safety check: stop before changing anything in the wrong project ------
do $$ begin
  if to_regclass('public.events') is null
     or to_regclass('public.tickets') is null
     or to_regclass('public.profiles') is null then
    raise exception 'Wrong Supabase project: tables events/tickets/profiles not found. Open the BOUNTY project (jmlqcdcegejeunblzemh) and run this script there.';
  end if;
end $$;

-- 1. Winner table -----------------------------------------------------------
-- One row per hunt: the unique constraint on event_id is what stops a
-- second winner from being declared for the same event.
create table if not exists public.event_winners (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  winner_user_id text not null,
  winner_email text,
  verification_code text not null,
  declared_at timestamptz not null default now(),
  declare_distance_m integer
);

-- If an earlier version of the table exists, fill in any missing columns.
alter table public.event_winners add column if not exists winner_email text;
alter table public.event_winners add column if not exists verification_code text;
alter table public.event_winners add column if not exists declared_at timestamptz default now();
alter table public.event_winners add column if not exists declare_distance_m integer;

-- One winner per event. Skipped if the rule (or its index) already exists:
-- adding a unique constraint creates an index with the same name, and
-- Postgres reports that as "relation already exists" (42P07), which is
-- not caught by the usual duplicate_object handler.
do $$ begin
  if not exists (
        select 1 from pg_constraint
        where conname = 'event_winners_event_id_unique'
          and conrelid = 'public.event_winners'::regclass
      )
     and not exists (
        select 1 from pg_class
        where relname = 'event_winners_event_id_unique'
          and relkind = 'i'
          and relnamespace = 'public'::regnamespace
      ) then
    alter table public.event_winners
      add constraint event_winners_event_id_unique unique (event_id);
  end if;
exception
  when duplicate_object then null;
  when duplicate_table then null;
end $$;

create index if not exists idx_event_winners_event
  on public.event_winners (event_id);
create index if not exists idx_event_winners_user
  on public.event_winners (winner_user_id);

-- 2. Row-level security ------------------------------------------------------
-- Signed-in hunters can read winners (the app shows "found the Bounty").
-- Only the declare-winner edge function (service role) writes rows;
-- no app user can insert or edit a winner directly.
alter table public.event_winners enable row level security;

do $$ begin
  create policy "Authenticated users read event winners"
    on public.event_winners
    for select to authenticated using (true);
exception when duplicate_object then null; end $$;

-- Deliberately NO insert policy for app users: the declare-winner edge
-- function writes with the service role, which bypasses RLS. No signed-in
-- user can create or edit a winner row directly.
drop policy if exists "Service role inserts event winners" on public.event_winners;

-- 3. Realtime ----------------------------------------------------------------
-- Lets every hunter's screen update the moment a winner is declared.
do $$ begin
  alter publication supabase_realtime add table public.event_winners;
exception when duplicate_object then null; end $$;
