-- Persist chess clock state and player avatars used by the arena UI.
alter table public.nexora_messaging_profiles
  add column if not exists avatar_url text;

alter table public.nexora_chess_games
  add column if not exists time_control_seconds integer not null default 0 check (time_control_seconds in (0, 180, 300, 600)),
  add column if not exists white_time_ms integer not null default 0 check (white_time_ms >= 0),
  add column if not exists black_time_ms integer not null default 0 check (black_time_ms >= 0),
  add column if not exists clock_started_at timestamptz;

create or replace function public.apply_nexora_chess_move(
  p_game_id uuid,
  p_actor_id uuid,
  p_expected_revision integer,
  p_fen text,
  p_pgn text,
  p_turn text,
  p_status text,
  p_winner_id uuid,
  p_white_time_ms integer,
  p_black_time_ms integer,
  p_clock_started_at timestamptz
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
         white_time_ms = p_white_time_ms,
         black_time_ms = p_black_time_ms,
         clock_started_at = p_clock_started_at,
         revision = game.revision + 1,
         updated_at = now()
   where game.id = p_game_id
     and game.revision = p_expected_revision
     and game.status = 'active'
     and p_status in ('active', 'finished')
     and p_turn in ('w', 'b')
     and p_white_time_ms >= 0 and p_black_time_ms >= 0
     and ((game.turn = 'w' and game.host_id = p_actor_id)
       or (game.turn = 'b' and game.guest_id = p_actor_id))
     and (p_winner_id is null or p_winner_id in (game.host_id, game.guest_id))
  returning game.*;
$$;

revoke all on function public.apply_nexora_chess_move(uuid, uuid, integer, text, text, text, text, uuid, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_nexora_chess_move(uuid, uuid, integer, text, text, text, text, uuid, integer, integer, timestamptz) to service_role;

notify pgrst, 'reload schema';
