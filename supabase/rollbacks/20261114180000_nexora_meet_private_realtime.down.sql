-- Remove only the private-channel policies and topic helper introduced by this migration.
drop policy if exists nexora_meet_broadcast_read on realtime.messages;
drop policy if exists nexora_meet_broadcast_write on realtime.messages;
drop policy if exists nexora_meet_presence_read on realtime.messages;
drop policy if exists nexora_meet_presence_write on realtime.messages;
drop function if exists public.nexora_realtime_board_id(text);
