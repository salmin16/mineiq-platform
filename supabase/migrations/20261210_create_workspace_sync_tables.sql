-- MINEIQ Cross-Device Workspace Cloud Synchronization (Idempotent Migration)
-- Safe to re-run directly in the Supabase SQL Editor or via `supabase db push`.
--
-- Creates user-owned tables for Recents (`mineiq_workspace_sessions`) and
-- Library (`mineiq_workspace_library`) with strict Row Level Security (RLS)
-- and Supabase Realtime publication support.
--
-- Security invariants:
--   * Every row is strictly scoped to `auth.uid() = user_id`.
--   * Clients sanitize titles, messages, excerpts and preview URLs before write
--     so auth tokens, secrets and raw HTML are never stored.

create table if not exists public.mineiq_workspace_sessions (
  id text primary key check (char_length(id) >= 1 and char_length(id) <= 128),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  environment text not null default 'general' check (char_length(environment) <= 64),
  pinned boolean not null default false,
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure columns exist cleanly if table was previously created partially
alter table public.mineiq_workspace_sessions
  add column if not exists environment text not null default 'general';
alter table public.mineiq_workspace_sessions
  add column if not exists pinned boolean not null default false;
alter table public.mineiq_workspace_sessions
  add column if not exists messages jsonb not null default '[]'::jsonb;
alter table public.mineiq_workspace_sessions
  add column if not exists created_at timestamptz not null default now();
alter table public.mineiq_workspace_sessions
  add column if not exists updated_at timestamptz not null default now();

create index if not exists mineiq_workspace_sessions_user_updated_idx
  on public.mineiq_workspace_sessions (user_id, pinned desc, updated_at desc);

grant select, insert, update, delete on public.mineiq_workspace_sessions to authenticated;

alter table public.mineiq_workspace_sessions enable row level security;

drop policy if exists "Users can read own workspace sessions" on public.mineiq_workspace_sessions;
create policy "Users can read own workspace sessions"
  on public.mineiq_workspace_sessions
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own workspace sessions" on public.mineiq_workspace_sessions;
create policy "Users can insert own workspace sessions"
  on public.mineiq_workspace_sessions
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own workspace sessions" on public.mineiq_workspace_sessions;
create policy "Users can update own workspace sessions"
  on public.mineiq_workspace_sessions
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own workspace sessions" on public.mineiq_workspace_sessions;
create policy "Users can delete own workspace sessions"
  on public.mineiq_workspace_sessions
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.mineiq_workspace_library (
  id text primary key check (char_length(id) >= 1 and char_length(id) <= 128),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 200),
  file_type text not null check (file_type in ('image', 'pdf', 'spreadsheet', 'document', 'text')),
  mime_type text not null check (char_length(mime_type) <= 140),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  preview_text text,
  thumbnail_url text,
  session_id text,
  created_at timestamptz not null default now()
);

alter table public.mineiq_workspace_library
  add column if not exists preview_text text;
alter table public.mineiq_workspace_library
  add column if not exists thumbnail_url text;
alter table public.mineiq_workspace_library
  add column if not exists session_id text;
alter table public.mineiq_workspace_library
  add column if not exists created_at timestamptz not null default now();

create index if not exists mineiq_workspace_library_user_created_idx
  on public.mineiq_workspace_library (user_id, created_at desc);

grant select, insert, update, delete on public.mineiq_workspace_library to authenticated;

alter table public.mineiq_workspace_library enable row level security;

drop policy if exists "Users can read own workspace library" on public.mineiq_workspace_library;
create policy "Users can read own workspace library"
  on public.mineiq_workspace_library
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own workspace library" on public.mineiq_workspace_library;
create policy "Users can insert own workspace library"
  on public.mineiq_workspace_library
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own workspace library" on public.mineiq_workspace_library;
create policy "Users can update own workspace library"
  on public.mineiq_workspace_library
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own workspace library" on public.mineiq_workspace_library;
create policy "Users can delete own workspace library"
  on public.mineiq_workspace_library
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Ensure Realtime delivers full row metadata (including user_id on DELETE) for user-filtered postgres_changes
alter table public.mineiq_workspace_sessions replica identity full;
alter table public.mineiq_workspace_library replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'mineiq_workspace_sessions'
    ) then
      alter publication supabase_realtime add table public.mineiq_workspace_sessions;
    end if;

    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'mineiq_workspace_library'
    ) then
      alter publication supabase_realtime add table public.mineiq_workspace_library;
    end if;
  end if;
end $$;
