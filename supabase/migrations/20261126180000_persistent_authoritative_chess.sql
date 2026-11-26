-- Make friend and room chess games durable, room joinable, and server-authoritative.
-- The Express API verifies Supabase bearer tokens, validates moves with chess.js,
-- and writes through the service-role-only compare-and-swap RPC below.
alter table public.nexora_chess_games alter column guest_id drop not null;
alter table public.nexora_chess_games add column if not exists room_code text;
alter table public.nexora_chess_games add column if not exists revision integer not null default 0;
create unique index if not exists nexora_chess_games_room_code_unique
  on public.nexora_chess_games(room_code) where room_code is not null;

drop policy if exists nexora_chess_games_update_participant on public.nexora_chess_games;
revoke update on public.nexora_chess_games from authenticated;
revoke update (status, fen, pgn, turn, winner_id, updated_at) on public.nexora_chess_games from authenticated;

create or replace function public.apply_nexora_chess_move(
  p_game_id uuid,
  p_actor_id uuid,
  p_expected_revision integer,
  p_fen text,
  p_pgn text,
  p_turn text,
  p_status text,
  p_winner_id uuid
)
returns setof public.nexora_chess_games
language sql
security definer
set search_path = public
as $$
  update public.nexora_chess_games as game
     set fen = p_fen,
         pgn = p_pgn,
         turn = p_turn,
         status = p_status,
         winner_id = p_winner_id,
         revision = game.revision + 1,
         updated_at = now()
   where game.id = p_game_id
     and game.revision = p_expected_revision
     and game.status = 'active'
     and p_status in ('active', 'finished')
     and p_turn in ('w', 'b')
     and ((game.turn = 'w' and game.host_id = p_actor_id)
       or (game.turn = 'b' and game.guest_id = p_actor_id))
     and (p_winner_id is null or p_winner_id in (game.host_id, game.guest_id))
  returning game.*;
$$;

revoke all on function public.apply_nexora_chess_move(uuid, uuid, integer, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_nexora_chess_move(uuid, uuid, integer, text, text, text, text, uuid) to service_role;

notify pgrst, 'reload schema';
