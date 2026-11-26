create table if not exists public.study_ai_conversations (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_ai_messages (
  id uuid primary key,
  conversation_id uuid not null references public.study_ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now(),
  unique (conversation_id, id)
);

create table if not exists public.study_ai_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  original_filename text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 26214400),
  storage_path text not null unique,
  checksum text not null,
  extraction_status text not null check (extraction_status in ('ready','partial','failed')),
  extraction_version integer not null default 1,
  page_count integer not null default 0,
  extracted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, checksum)
);

create table if not exists public.study_ai_document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.study_ai_documents(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  page_number integer not null default 1,
  section_title text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);

create table if not exists public.study_ai_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.study_ai_conversations(id) on delete cascade,
  message_id uuid not null,
  document_id uuid not null references public.study_ai_documents(id) on delete cascade,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, message_id) references public.study_ai_messages(conversation_id, id) on delete cascade,
  unique (message_id, document_id)
);

create index if not exists study_ai_messages_history_idx on public.study_ai_messages(user_id, conversation_id, created_at);
create index if not exists study_ai_chunks_document_idx on public.study_ai_document_chunks(user_id, document_id, page_number, chunk_index);
create index if not exists study_ai_attachments_conversation_idx on public.study_ai_attachments(user_id, conversation_id, created_at);

alter table public.study_ai_conversations enable row level security;
alter table public.study_ai_messages enable row level security;
alter table public.study_ai_documents enable row level security;
alter table public.study_ai_document_chunks enable row level security;
alter table public.study_ai_attachments enable row level security;

-- Table privileges enable the API operations; RLS below still limits every
-- row to the signed-in owner (auth.uid() = user_id).
grant select, insert, update, delete on public.study_ai_conversations to authenticated;
grant select, insert, update, delete on public.study_ai_messages to authenticated;
grant select, insert, update, delete on public.study_ai_documents to authenticated;
grant select, insert, update, delete on public.study_ai_document_chunks to authenticated;
grant select, insert, update, delete on public.study_ai_attachments to authenticated;

drop policy if exists study_ai_conversations_owner on public.study_ai_conversations;
create policy study_ai_conversations_owner on public.study_ai_conversations for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists study_ai_messages_owner on public.study_ai_messages;
create policy study_ai_messages_owner on public.study_ai_messages for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists study_ai_documents_owner on public.study_ai_documents;
create policy study_ai_documents_owner on public.study_ai_documents for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists study_ai_chunks_owner on public.study_ai_document_chunks;
create policy study_ai_chunks_owner on public.study_ai_document_chunks for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists study_ai_attachments_owner on public.study_ai_attachments;
create policy study_ai_attachments_owner on public.study_ai_attachments for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-ai-private', 'study-ai-private', false, 26214400,
  array['application/pdf','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/markdown','image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists study_ai_storage_owner_read on storage.objects;
create policy study_ai_storage_owner_read on storage.objects for select to authenticated using (bucket_id = 'study-ai-private' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists study_ai_storage_owner_insert on storage.objects;
create policy study_ai_storage_owner_insert on storage.objects for insert to authenticated with check (bucket_id = 'study-ai-private' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists study_ai_storage_owner_delete on storage.objects;
create policy study_ai_storage_owner_delete on storage.objects for delete to authenticated using (bucket_id = 'study-ai-private' and (storage.foldername(name))[1] = auth.uid()::text);

-- Make the new tables and relationships visible to Supabase's REST API now.
notify pgrst, 'reload schema';
