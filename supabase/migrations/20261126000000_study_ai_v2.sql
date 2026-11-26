-- Study AI v2 schema repair: conversation-level attachments, extraction validation
-- reports, and full-text search support while preserving existing v1 tables.

-- Composite unique keys let attachment rows prove ownership at the database
-- boundary as well as in the authenticated API.
create unique index if not exists study_ai_conversations_id_user_uidx
  on public.study_ai_conversations(id, user_id);
create unique index if not exists study_ai_documents_id_user_uidx
  on public.study_ai_documents(id, user_id);

create table if not exists public.study_ai_conversation_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.study_ai_conversations(id) on delete cascade,
  document_id uuid not null references public.study_ai_documents(id) on delete cascade,
  attached_at timestamptz not null default now(),
  unique (conversation_id, document_id),
  constraint study_ai_conv_docs_owner_conversation_fk
    foreign key (conversation_id, user_id)
    references public.study_ai_conversations(id, user_id) on delete cascade,
  constraint study_ai_conv_docs_owner_document_fk
    foreign key (document_id, user_id)
    references public.study_ai_documents(id, user_id) on delete cascade
);

-- Also install owner-bound constraints when an earlier draft of this v2
-- migration already created these relations without the composite foreign keys.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_ai_conversation_documents'::regclass
      and conname = 'study_ai_conv_docs_owner_conversation_fk'
  ) then
    alter table public.study_ai_conversation_documents
      add constraint study_ai_conv_docs_owner_conversation_fk
      foreign key (conversation_id, user_id)
      references public.study_ai_conversations(id, user_id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_ai_conversation_documents'::regclass
      and conname = 'study_ai_conv_docs_owner_document_fk'
  ) then
    alter table public.study_ai_conversation_documents
      add constraint study_ai_conv_docs_owner_document_fk
      foreign key (document_id, user_id)
      references public.study_ai_documents(id, user_id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_ai_attachments'::regclass
      and conname = 'study_ai_attachments_owner_conversation_fk'
  ) then
    alter table public.study_ai_attachments
      add constraint study_ai_attachments_owner_conversation_fk
      foreign key (conversation_id, user_id)
      references public.study_ai_conversations(id, user_id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_ai_attachments'::regclass
      and conname = 'study_ai_attachments_owner_document_fk'
  ) then
    alter table public.study_ai_attachments
      add constraint study_ai_attachments_owner_document_fk
      foreign key (document_id, user_id)
      references public.study_ai_documents(id, user_id) on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_ai_document_chunks'::regclass
      and conname = 'study_ai_chunks_owner_document_fk'
  ) then
    alter table public.study_ai_document_chunks
      add constraint study_ai_chunks_owner_document_fk
      foreign key (document_id, user_id)
      references public.study_ai_documents(id, user_id) on delete cascade;
  end if;
end $$;

alter table public.study_ai_documents
  add column if not exists extraction_report jsonb not null default '{}'::jsonb,
  add column if not exists pages_data jsonb not null default '[]'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists study_ai_conv_docs_user_conv_idx
  on public.study_ai_conversation_documents(user_id, conversation_id, attached_at);

create index if not exists study_ai_chunks_fts_idx
  on public.study_ai_document_chunks using gin (to_tsvector('english', content));

alter table public.study_ai_conversation_documents enable row level security;

grant select, insert, update, delete on public.study_ai_conversation_documents to authenticated;

drop policy if exists study_ai_conv_docs_owner on public.study_ai_conversation_documents;
create policy study_ai_conv_docs_owner
  on public.study_ai_conversation_documents
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Backfill conversation-level document links from historical message attachments.
insert into public.study_ai_conversation_documents (user_id, conversation_id, document_id, attached_at)
select distinct on (a.conversation_id, a.document_id)
  a.user_id, a.conversation_id, a.document_id, a.created_at
from public.study_ai_attachments a
on conflict (conversation_id, document_id) do nothing;

notify pgrst, 'reload schema';
