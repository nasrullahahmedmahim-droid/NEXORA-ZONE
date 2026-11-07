create table if not exists public.nexora_user_data (
  user_id uuid references auth.users(id) on delete cascade primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.nexora_user_data enable row level security;
drop policy if exists "Users manage only their own NEXORA data" on public.nexora_user_data;
create policy "Users manage only their own NEXORA data"
  on public.nexora_user_data
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.nexora_user_data to authenticated;
