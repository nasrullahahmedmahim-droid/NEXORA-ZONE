-- Repair whiteboard INSERT defaults and the signed-in owner INSERT check.
-- Review and apply only to the NEXORA Supabase project after a database backup.
alter table public.nexora_whiteboards
  alter column owner_id set default auth.uid();

alter table public.nexora_whiteboards enable row level security;
drop policy if exists nexora_whiteboards_create_owner on public.nexora_whiteboards;
create policy nexora_whiteboards_create_owner
  on public.nexora_whiteboards
  for insert
  to authenticated
  with check (owner_id = auth.uid());

grant insert on public.nexora_whiteboards to authenticated;

notify pgrst, 'reload schema';
