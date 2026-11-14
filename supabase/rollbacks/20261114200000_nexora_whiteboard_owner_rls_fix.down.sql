-- Restore the previous explicit-owner behavior. RLS remains enabled.
alter table public.nexora_whiteboards
  alter column owner_id drop default;
drop policy if exists nexora_whiteboards_create_owner on public.nexora_whiteboards;
create policy nexora_whiteboards_create_owner
  on public.nexora_whiteboards
  for insert
  to authenticated
  with check (owner_id = auth.uid());
