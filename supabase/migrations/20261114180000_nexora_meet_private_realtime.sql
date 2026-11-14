-- Private, permission-aware Realtime topics for NEXORA MEET.
-- Review the target project and obtain a verified database backup before applying.

create or replace function public.nexora_realtime_board_id(topic_name text)
returns uuid
language sql
stable
set search_path = public, realtime
as $$
  select case
    when topic_name ~* '^nexora-whiteboard:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(edit|presence)$'
      then split_part(topic_name, ':', 2)::uuid
    else null
  end;
$$;

revoke all on function public.nexora_realtime_board_id(text) from public;
grant execute on function public.nexora_realtime_board_id(text) to authenticated;

drop policy if exists nexora_meet_broadcast_read on realtime.messages;
create policy nexora_meet_broadcast_read on realtime.messages
  for select to authenticated
  using (
    extension = 'broadcast'
    and public.nexora_realtime_board_id(realtime.topic()) is not null
    and (
      (realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':edit'
        and public.nexora_can_access_whiteboard(public.nexora_realtime_board_id(realtime.topic())))
      or
      (realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':presence'
        and public.nexora_can_access_whiteboard(public.nexora_realtime_board_id(realtime.topic())))
    )
  );

drop policy if exists nexora_meet_broadcast_write on realtime.messages;
create policy nexora_meet_broadcast_write on realtime.messages
  for insert to authenticated
  with check (
    extension = 'broadcast'
    and public.nexora_realtime_board_id(realtime.topic()) is not null
    and (
      (realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':edit'
        and public.nexora_can_edit_whiteboard(public.nexora_realtime_board_id(realtime.topic())))
      or
      (realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':presence'
        and public.nexora_can_access_whiteboard(public.nexora_realtime_board_id(realtime.topic())))
    )
  );

drop policy if exists nexora_meet_presence_read on realtime.messages;
create policy nexora_meet_presence_read on realtime.messages
  for select to authenticated
  using (
    extension = 'presence'
    and public.nexora_realtime_board_id(realtime.topic()) is not null
    and realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':presence'
    and public.nexora_can_access_whiteboard(public.nexora_realtime_board_id(realtime.topic()))
  );

drop policy if exists nexora_meet_presence_write on realtime.messages;
create policy nexora_meet_presence_write on realtime.messages
  for insert to authenticated
  with check (
    extension = 'presence'
    and public.nexora_realtime_board_id(realtime.topic()) is not null
    and realtime.topic() = 'nexora-whiteboard:' || public.nexora_realtime_board_id(realtime.topic())::text || ':presence'
    and public.nexora_can_access_whiteboard(public.nexora_realtime_board_id(realtime.topic()))
  );
