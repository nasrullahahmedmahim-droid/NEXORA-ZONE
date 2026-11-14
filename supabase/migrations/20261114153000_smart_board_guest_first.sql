-- NEXORA Smart Board follow-up: derive cloud-board ownership from the JWT.
-- Apply manually only after reviewing the target Supabase project.
alter table public.nexora_whiteboards
  alter column owner_id set default auth.uid();

-- Publish authorized row changes so collaborative clients can use Postgres Changes.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboards') then
      execute 'alter publication supabase_realtime add table public.nexora_whiteboards';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboard_elements') then
      execute 'alter publication supabase_realtime add table public.nexora_whiteboard_elements';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_whiteboard_presence') then
      execute 'alter publication supabase_realtime add table public.nexora_whiteboard_presence';
    end if;
  end if;
end;
$$;

notify pgrst, 'reload schema';
