-- Allow current authenticated classroom members to read the board presented
-- in their active classroom. Editing remains controlled separately by
-- nexora_can_edit_whiteboard and the classroom board permission mode.
-- This is additive: it changes one access predicate and preserves all rows,
-- share permissions, and existing RLS policies.
create or replace function public.nexora_can_access_whiteboard(target_board uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.nexora_whiteboards b
    where b.id = target_board
      and b.owner_id = auth.uid()
  )
  or exists (
    select 1
    from public.nexora_whiteboard_permissions p
    where p.board_id = target_board
      and p.user_id = auth.uid()
  )
  or exists (
    select 1
    from public.nexora_classroom_presentations p
    join public.nexora_classrooms c on c.id = p.classroom_id
    join public.nexora_classroom_members m on m.classroom_id = c.id
    where p.mode = 'smartboard'
      and p.board_id = target_board
      and c.status = 'active'
      and m.user_id = auth.uid()
      and m.left_at is null
  );
$$;

revoke all on function public.nexora_can_access_whiteboard(uuid) from public;
grant execute on function public.nexora_can_access_whiteboard(uuid) to authenticated;

notify pgrst, 'reload schema';
