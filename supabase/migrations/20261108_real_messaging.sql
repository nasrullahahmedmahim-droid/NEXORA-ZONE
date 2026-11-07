-- Authenticated, participant-scoped text messaging for NEXORA.
-- Apply in the Supabase SQL Editor. Directory entries expose display names only.

create table if not exists public.nexora_messaging_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.nexora_messaging_profiles enable row level security;
drop policy if exists nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles;
create policy nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles
  for select to authenticated using (true);
drop policy if exists nexora_messaging_profiles_owner_write on public.nexora_messaging_profiles;
create policy nexora_messaging_profiles_owner_write on public.nexora_messaging_profiles
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists nexora_messaging_profiles_owner_update on public.nexora_messaging_profiles;
create policy nexora_messaging_profiles_owner_update on public.nexora_messaging_profiles
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.nexora_messaging_profiles to authenticated;

create table if not exists public.nexora_conversations (
  id uuid primary key default gen_random_uuid(),
  conversation_type text not null default 'direct' check (conversation_type in ('direct', 'group')),
  title text,
  direct_key text unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((conversation_type = 'direct' and direct_key is not null) or conversation_type = 'group')
);
create index if not exists nexora_conversations_updated_idx on public.nexora_conversations(updated_at desc);

create table if not exists public.nexora_conversation_participants (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.nexora_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  is_muted boolean not null default false,
  is_archived boolean not null default false,
  unique (conversation_id, user_id)
);
create index if not exists nexora_participants_user_idx on public.nexora_conversation_participants(user_id, is_archived, conversation_id);

create or replace function public.nexora_is_conversation_participant(target_conversation uuid, target_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.nexora_conversation_participants p where p.conversation_id = target_conversation and p.user_id = target_user); $$;
revoke all on function public.nexora_is_conversation_participant(uuid, uuid) from public;
grant execute on function public.nexora_is_conversation_participant(uuid, uuid) to authenticated;

alter table public.nexora_conversations enable row level security;
alter table public.nexora_conversation_participants enable row level security;
drop policy if exists nexora_conversations_participant_read on public.nexora_conversations;
create policy nexora_conversations_participant_read on public.nexora_conversations for select to authenticated
  using (public.nexora_is_conversation_participant(id, auth.uid()));
drop policy if exists nexora_participants_shared_read on public.nexora_conversation_participants;
create policy nexora_participants_shared_read on public.nexora_conversation_participants for select to authenticated
  using (public.nexora_is_conversation_participant(conversation_id, auth.uid()));
drop policy if exists nexora_participant_owner_update on public.nexora_conversation_participants;
create policy nexora_participant_owner_update on public.nexora_conversation_participants for update to authenticated
  using (auth.uid() = user_id and public.nexora_is_conversation_participant(conversation_id, auth.uid()))
  with check (auth.uid() = user_id and public.nexora_is_conversation_participant(conversation_id, auth.uid()));
grant select on public.nexora_conversations, public.nexora_conversation_participants to authenticated;
grant update (last_read_at, is_muted, is_archived) on public.nexora_conversation_participants to authenticated;

create table if not exists public.nexora_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.nexora_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (length(trim(content)) between 1 and 5000),
  message_type text not null default 'text' check (message_type = 'text'),
  reply_to_message_id uuid references public.nexora_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists nexora_messages_conversation_time_idx on public.nexora_messages(conversation_id, created_at desc);
create index if not exists nexora_messages_sender_time_idx on public.nexora_messages(sender_id, created_at desc);
alter table public.nexora_messages enable row level security;
drop policy if exists nexora_messages_participant_read on public.nexora_messages;
create policy nexora_messages_participant_read on public.nexora_messages for select to authenticated
  using (public.nexora_is_conversation_participant(conversation_id, auth.uid()));
drop policy if exists nexora_messages_member_insert on public.nexora_messages;
create policy nexora_messages_member_insert on public.nexora_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.nexora_is_conversation_participant(conversation_id, auth.uid()));
drop policy if exists nexora_messages_sender_update on public.nexora_messages;
create policy nexora_messages_sender_update on public.nexora_messages for update to authenticated
  using (sender_id = auth.uid() and public.nexora_is_conversation_participant(conversation_id, auth.uid()))
  with check (sender_id = auth.uid() and public.nexora_is_conversation_participant(conversation_id, auth.uid()));
drop policy if exists nexora_messages_sender_delete on public.nexora_messages;
create policy nexora_messages_sender_delete on public.nexora_messages for delete to authenticated
  using (sender_id = auth.uid() and public.nexora_is_conversation_participant(conversation_id, auth.uid()));
grant select, insert, update, delete on public.nexora_messages to authenticated;

create or replace function public.nexora_start_direct_conversation(target_user_id uuid)
returns uuid language plpgsql security definer set search_path = public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  key text;
  conversation_id uuid;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if target_user_id is null or target_user_id = current_user_id then raise exception 'Choose another student'; end if;
  if not exists (select 1 from public.nexora_messaging_profiles p where p.user_id = target_user_id) then
    raise exception 'That student has not enabled Messages';
  end if;
  key := least(current_user_id::text, target_user_id::text) || ':' || greatest(current_user_id::text, target_user_id::text);
  insert into public.nexora_conversations (conversation_type, direct_key, created_by)
    values ('direct', key, current_user_id) on conflict (direct_key) do nothing returning id into conversation_id;
  if conversation_id is null then select id into conversation_id from public.nexora_conversations where direct_key = key; end if;
  insert into public.nexora_conversation_participants (conversation_id, user_id)
    values (conversation_id, current_user_id), (conversation_id, target_user_id) on conflict (conversation_id, user_id) do nothing;
  return conversation_id;
end;
$$;
revoke all on function public.nexora_start_direct_conversation(uuid) from public;
grant execute on function public.nexora_start_direct_conversation(uuid) to authenticated;

create or replace function public.nexora_touch_conversation_after_message()
returns trigger language plpgsql security definer set search_path = public
as $$ begin update public.nexora_conversations set updated_at = new.created_at where id = new.conversation_id; return new; end; $$;
drop trigger if exists nexora_message_touch_conversation on public.nexora_messages;
create trigger nexora_message_touch_conversation after insert on public.nexora_messages
  for each row execute function public.nexora_touch_conversation_after_message();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexora_messages') then
    alter publication supabase_realtime add table public.nexora_messages;
  end if;
end $$;
