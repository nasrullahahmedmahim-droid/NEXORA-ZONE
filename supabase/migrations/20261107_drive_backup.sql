-- Google Drive backup metadata. File contents and Google refresh tokens are
-- stored in Drive and encrypted application-side respectively; Supabase keeps
-- only the encrypted credential plus ownership and file references.

-- Create the Drive tables when this Supabase project has not yet run the
-- broader NEXORA foundation migration. Existing installations keep their rows.
create table if not exists public.drive_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  google_email text,
  encrypted_refresh_token text,
  connected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.drive_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  drive_file_id text not null,
  parent_folder_id text,
  file_name text not null,
  file_type text,
  module_type text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, drive_file_id)
);

alter table public.drive_connections
  add column if not exists google_email text,
  add column if not exists encrypted_refresh_token text,
  add column if not exists connected boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

alter table public.drive_files
  add column if not exists backup_key text,
  add column if not exists content_hash text,
  add column if not exists last_synced_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists drive_files_user_backup_key_key
  on public.drive_files (user_id, backup_key);

-- OAuth state is short-lived and server-only; no client policies are granted.
create table if not exists public.drive_oauth_states (
  nonce text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.drive_oauth_states enable row level security;

alter table public.drive_connections enable row level security;
alter table public.drive_files enable row level security;

drop policy if exists "drive_connections_owner" on public.drive_connections;
create policy "drive_connections_owner" on public.drive_connections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "drive_files_owner" on public.drive_files;
create policy "drive_files_owner" on public.drive_files
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
