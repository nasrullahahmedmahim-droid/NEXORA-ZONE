-- Keep teachers and classroom hosts able to edit in every board mode.
-- Students can edit only in collaborative mode after an explicit membership grant.
-- Standalone whiteboard owner/share permissions remain unchanged.
create or replace function public.nexora_can_edit_whiteboard(target_board uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select case
    when exists (
      select 1
      from public.nexora_classroom_presentations p
      join public.nexora_classrooms c on c.id = p.classroom_id
      where p.mode = 'smartboard'
        and p.board_id = target_board
        and c.status = 'active'
    ) then exists (
      select 1
      from public.nexora_classroom_presentations p
      join public.nexora_classrooms c on c.id = p.classroom_id
      join public.nexora_classroom_members m
        on m.classroom_id = c.id
       and m.user_id = auth.uid()
       and m.left_at is null
      where p.mode = 'smartboard'
        and p.board_id = target_board
        and c.status = 'active'
        and (
          m.role in ('host', 'teacher')
          or (p.board_permission_mode = 'collaborative' and m.can_edit_board)
        )
    )
    else exists (
      select 1
      from public.nexora_whiteboards b
      where b.id = target_board and b.owner_id = auth.uid()
      union all
      select 1
      from public.nexora_whiteboard_permissions p
      where p.board_id = target_board and p.user_id = auth.uid() and p.can_edit
    )
  end;
$$;

revoke all on function public.nexora_can_edit_whiteboard(uuid) from public;
grant execute on function public.nexora_can_edit_whiteboard(uuid) to authenticated;

notify pgrst, 'reload schema';
