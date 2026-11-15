-- NALI shared account-scoped learning memory and verified prerequisite graph.
-- Additive only; existing learning records and RLS remain intact.
create table if not exists public.student_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_type text not null check (memory_type in ('episodic','semantic','procedural')),
  content text not null check (char_length(content) between 1 and 1200),
  source_event_id text not null,
  confidence double precision not null default 0.5 check (confidence >= 0 and confidence <= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source_event_id)
);
create index if not exists student_memory_owner_type_updated_idx on public.student_memory(user_id, memory_type, updated_at desc);
alter table public.student_memory enable row level security;
drop policy if exists student_memory_owner_all on public.student_memory;
create policy student_memory_owner_all on public.student_memory for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_memory to authenticated;

create table if not exists public.concept_relationships (
  concept_id text not null,
  prerequisite_id text not null,
  relationship_type text not null default 'prerequisite' check (relationship_type in ('prerequisite')),
  strength double precision not null default 1 check (strength >= 0 and strength <= 1),
  verification_source text not null,
  verified boolean not null default false,
  primary key (concept_id, prerequisite_id),
  check (concept_id <> prerequisite_id)
);
alter table public.concept_relationships enable row level security;
drop policy if exists concept_relationships_verified_read on public.concept_relationships;
create policy concept_relationships_verified_read on public.concept_relationships for select to authenticated using (verified);
grant select on public.concept_relationships to authenticated;
