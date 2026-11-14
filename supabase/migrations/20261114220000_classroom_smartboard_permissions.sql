-- Classroom Smart Board access is derived from the active presentation and
-- persisted classroom membership. Apply after the classroom and whiteboard migrations.
alter table public.nexora_classroom_presentations
  add column if not exists board_permission_mode text not null default 'teacher_only'
  check (board_permission_mode in ('teacher_only', 'view_only', 'collaborative'));

create or replace function public.nexora_can_edit_whiteboard(target_board uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select case
    when exists (
      select 1 from public.nexora_classroom_presentations p
      join public.nexora_classrooms c on c.id = p.classroom_id
      where p.mode = 'smartboard' and p.board_id = target_board and c.status = 'active'
    ) then exists (
      select 1 from public.nexora_classroom_presentations p
      join public.nexora_classrooms c on c.id = p.classroom_id
      join public.nexora_classroom_members m on m.classroom_id = c.id and m.user_id = auth.uid() and m.left_at is null
      where p.mode = 'smartboard' and p.board_id = target_board and c.status = 'active'
        and case p.board_permission_mode
          when 'view_only' then false
          when 'collaborative' then m.role in ('host', 'teacher') or m.can_edit_board
          else m.role = 'host' and c.owner_id = auth.uid()
        end
    )
    else exists (
      select 1 from public.nexora_whiteboards b where b.id = target_board and b.owner_id = auth.uid()
      union all
      select 1 from public.nexora_whiteboard_permissions p where p.board_id = target_board and p.user_id = auth.uid() and p.can_edit
    )
  end;
$$;
revoke all on function public.nexora_can_edit_whiteboard(uuid) from public;
grant execute on function public.nexora_can_edit_whiteboard(uuid) to authenticated;

-- The original owner update policy also permits title/share changes. Explicitly
-- guard canvas state so ownership cannot bypass a classroom's view-only lock.
create or replace function public.nexora_guard_classroom_board_canvas()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
begin
  if new.canvas_state is distinct from old.canvas_state and not public.nexora_can_edit_whiteboard(old.id) then
    raise exception 'This classroom Smart Board is view-only for your account';
  end if;
  return new;
end;
$$;
drop trigger if exists nexora_classroom_board_canvas_guard on public.nexora_whiteboards;
create trigger nexora_classroom_board_canvas_guard before update on public.nexora_whiteboards
  for each row execute function public.nexora_guard_classroom_board_canvas();

notify pgrst, 'reload schema';
