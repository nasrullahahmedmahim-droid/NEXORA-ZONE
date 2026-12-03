create table if not exists public.nexora_knowledge_nodes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  canonical_key text not null,
  label text not null,
  normalized_label text not null,
  node_type text not null check (node_type in ('student','course','chapter','topic','concept','definition','formula','question','document','research_paper','flashcard','learning_objective')),
  course_id text,
  definition text,
  confidence numeric not null default 0.5 check (confidence between 0 and 1),
  verification_status text not null default 'candidate' check (verification_status in ('candidate','verified','rejected')),
  model_version text not null default 'kg-v1',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, canonical_key),
  unique (user_id, id)
);

create table if not exists public.nexora_knowledge_edges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  from_node_id uuid not null,
  to_node_id uuid not null,
  relation_type text not null check (relation_type in ('BELONGS_TO','CONTAINS','REQUIRES','EXPLAINS','APPEARS_IN','TESTS','REINFORCES','CITES','STRUGGLES_WITH','MASTERED')),
  confidence numeric not null default 0.5 check (confidence between 0 and 1),
  verification_status text not null default 'candidate' check (verification_status in ('candidate','verified','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (user_id, from_node_id) references public.nexora_knowledge_nodes(user_id,id) on delete cascade,
  foreign key (user_id, to_node_id) references public.nexora_knowledge_nodes(user_id,id) on delete cascade,
  check (from_node_id <> to_node_id),
  unique (user_id, from_node_id, to_node_id, relation_type)
);

create table if not exists public.nexora_knowledge_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  node_id uuid,
  edge_id uuid,
  document_id uuid not null references public.study_ai_documents(id) on delete cascade,
  source_chunk_id uuid not null references public.study_ai_document_chunks(id) on delete cascade,
  page_number integer not null check (page_number > 0),
  citation text not null,
  passage text not null,
  extraction_method text not null,
  confidence numeric not null default 0.5 check (confidence between 0 and 1),
  source_version integer not null default 1,
  source_key text not null,
  verification_status text not null default 'candidate' check (verification_status in ('candidate','verified','rejected')),
  created_at timestamptz not null default now(),
  foreign key (user_id,node_id) references public.nexora_knowledge_nodes(user_id,id) on delete cascade,
  foreign key (user_id,edge_id) references public.nexora_knowledge_edges(user_id,id) on delete cascade,
  check (node_id is not null or edge_id is not null),
  unique (user_id,source_key)
);

create index if not exists nexora_knowledge_nodes_owner_type on public.nexora_knowledge_nodes(user_id,node_type,verification_status);
create index if not exists nexora_knowledge_edges_owner_from on public.nexora_knowledge_edges(user_id,from_node_id,verification_status);
create index if not exists nexora_knowledge_edges_owner_to on public.nexora_knowledge_edges(user_id,to_node_id,verification_status);
create index if not exists nexora_knowledge_evidence_owner_source on public.nexora_knowledge_evidence(user_id,document_id,page_number);

alter table public.nexora_knowledge_nodes enable row level security;
alter table public.nexora_knowledge_edges enable row level security;
alter table public.nexora_knowledge_evidence enable row level security;
create policy nexora_knowledge_nodes_owner on public.nexora_knowledge_nodes for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy nexora_knowledge_edges_owner on public.nexora_knowledge_edges for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy nexora_knowledge_evidence_owner on public.nexora_knowledge_evidence for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select,insert,update,delete on public.nexora_knowledge_nodes,public.nexora_knowledge_edges,public.nexora_knowledge_evidence to authenticated;

create or replace function public.nexora_prune_knowledge_graph_orphans() returns trigger language plpgsql security invoker set search_path=public as $$
begin
  delete from public.nexora_knowledge_edges e where e.user_id=old.user_id and not exists (select 1 from public.nexora_knowledge_evidence v where v.edge_id=e.id);
  delete from public.nexora_knowledge_nodes n where n.user_id=old.user_id and not exists (select 1 from public.nexora_knowledge_evidence v where v.node_id=n.id);
  return old;
end; $$;
drop trigger if exists knowledge_evidence_prune_graph on public.nexora_knowledge_evidence;
create trigger knowledge_evidence_prune_graph after delete on public.nexora_knowledge_evidence for each row execute function public.nexora_prune_knowledge_graph_orphans();
drop trigger if exists study_ai_document_prune_knowledge_graph on public.study_ai_documents;
create trigger study_ai_document_prune_knowledge_graph after delete on public.study_ai_documents for each row execute function public.nexora_prune_knowledge_graph_orphans();

notify pgrst, 'reload schema';
