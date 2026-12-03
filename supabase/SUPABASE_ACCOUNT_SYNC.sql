-- NEXORA account-scoped local progress snapshot.
-- Safe to run more than once in the Supabase SQL Editor.
create table if not exists public.nexora_user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.nexora_user_data
  add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.nexora_user_data
  add column if not exists updated_at timestamptz not null default now();
alter table public.nexora_user_data enable row level security;

-- Remove any legacy/broad policies so only the authenticated owner can access a row.
do $$
declare policy_row record;
begin
  for policy_row in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'nexora_user_data'
  loop
    execute format('drop policy if exists %I on public.nexora_user_data', policy_row.policyname);
  end loop;
end $$;

create policy nexora_user_data_owner_only
  on public.nexora_user_data
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.nexora_user_data from public, anon, authenticated;
grant select, insert, update, delete on public.nexora_user_data to authenticated;

notify pgrst, 'reload schema';
