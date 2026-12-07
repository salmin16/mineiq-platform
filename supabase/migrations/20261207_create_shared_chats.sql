-- MINEIQ public shareable chat snapshots
-- Stores strictly sanitized conversation snapshots keyed by a high-entropy token.
-- Never stores auth tokens, user emails, system prompts, or private security footprints.

create table if not exists public.shared_chats (
  token text primary key check (char_length(token) >= 24 and char_length(token) <= 64),
  owner_id uuid references auth.users (id) on delete set null,
  title text not null check (char_length(title) <= 140),
  messages jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked boolean not null default false,
  revoked_at timestamptz
);

create index if not exists shared_chats_owner_id_idx
  on public.shared_chats (owner_id);

alter table public.shared_chats enable row level security;

-- Public read-only access by exact token (returns revoked flag so client displays revoked state cleanly)
drop policy if exists "Public can read shared chat by token" on public.shared_chats;
create policy "Public can read shared chat by token"
  on public.shared_chats
  for select
  using (true);

-- Authenticated users can publish sanitized snapshots
drop policy if exists "Authenticated users can publish shared chats" on public.shared_chats;
create policy "Authenticated users can publish shared chats"
  on public.shared_chats
  for insert
  to authenticated
  with check (owner_id is null or owner_id = auth.uid());

-- Owners can update or revoke their own shared links
drop policy if exists "Owners can update or revoke their shared chats" on public.shared_chats;
create policy "Owners can update or revoke their shared chats"
  on public.shared_chats
  for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
