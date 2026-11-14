-- Revert only this migration's default and Realtime publication additions.
-- This does not delete board rows or change RLS policies.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboards') then
      execute 'alter publication supabase_realtime drop table public.nexora_whiteboards';
    end if;
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboard_elements') then
      execute 'alter publication supabase_realtime drop table public.nexora_whiteboard_elements';
    end if;
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboard_presence') then
      execute 'alter publication supabase_realtime drop table public.nexora_whiteboard_presence';
    end if;
  end if;
end;
$$;

alter table public.nexora_whiteboards
  alter column owner_id drop default;
notify pgrst, 'reload schema';
