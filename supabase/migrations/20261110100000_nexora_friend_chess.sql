-- Persistent friend chess challenges and games.
create table if not exists public.nexora_chess_games (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  guest_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'active', 'declined', 'finished')),
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn text not null default '',
  turn text not null default 'w' check (turn in ('w', 'b')),
  winner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (host_id <> guest_id)
);
create index if not exists nexora_chess_games_host_recent_idx on public.nexora_chess_games(host_id, updated_at desc);
create index if not exists nexora_chess_games_guest_recent_idx on public.nexora_chess_games(guest_id, updated_at desc);
alter table public.nexora_chess_games enable row level security;
drop policy if exists nexora_chess_games_read_participant on public.nexora_chess_games;
create policy nexora_chess_games_read_participant on public.nexora_chess_games
  for select to authenticated using (auth.uid() = host_id or auth.uid() = guest_id);
drop policy if exists nexora_chess_games_create_invite on public.nexora_chess_games;
create policy nexora_chess_games_create_invite on public.nexora_chess_games
  for insert to authenticated with check (auth.uid() = host_id and status = 'invited' and turn = 'w');
drop policy if exists nexora_chess_games_update_participant on public.nexora_chess_games;
create policy nexora_chess_games_update_participant on public.nexora_chess_games
  for update to authenticated using (auth.uid() = host_id or auth.uid() = guest_id)
  with check (auth.uid() = host_id or auth.uid() = guest_id);
grant select, insert on public.nexora_chess_games to authenticated;
revoke update on public.nexora_chess_games from authenticated;
grant update (status, fen, pgn, turn, winner_id, updated_at) on public.nexora_chess_games to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_chess_games') then
    alter publication supabase_realtime add table public.nexora_chess_games;
  end if;
end $$;
notify pgrst, 'reload schema';
