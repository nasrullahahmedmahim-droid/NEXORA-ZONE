-- NEXORA Live Classroom foundation (review and back up before applying).
-- Apply only in the intended Supabase project after reviewing RLS and grants.

create table if not exists public.nexora_classrooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  meeting_code text not null unique check (meeting_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  status text not null default 'active' check (status in ('active', 'ended')),
  is_locked boolean not null default false,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists nexora_classrooms_owner_created_idx on public.nexora_classrooms(owner_id, created_at desc);

create table if not exists public.nexora_classroom_members (
  classroom_id uuid not null references public.nexora_classrooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'student' check (role in ('host', 'teacher', 'student')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  hand_raised boolean not null default false,
  can_edit_board boolean not null default false,
  can_edit_code boolean not null default false,
  can_share_screen boolean not null default false,
  primary key (classroom_id, user_id)
);
create index if not exists nexora_classroom_members_user_active_idx on public.nexora_classroom_members(user_id, classroom_id) where left_at is null;

create table if not exists public.nexora_classroom_presentations (
  classroom_id uuid primary key references public.nexora_classrooms(id) on delete cascade,
  presenter_id uuid references auth.users(id) on delete set null,
  mode text not null default 'meeting' check (mode in ('meeting', 'smartboard', 'code', 'screen')),
  board_id uuid,
  share_token uuid,
  scene_id text,
  version bigint not null default 0 check (version >= 0),
  annotation_state jsonb not null default '[]'::jsonb check (jsonb_typeof(annotation_state) = 'array' and octet_length(annotation_state::text) <= 250000),
  annotation_version bigint not null default 0 check (annotation_version >= 0),
  code_state jsonb not null default '{"language":"python","source":"print(\"Hello, classroom!\")\\n","stdin":"","stdout":"","stderr":"","status":"READY","diagnostics":""}'::jsonb check (jsonb_typeof(code_state) = 'object' and octet_length(code_state::text) <= 100000),
  code_version bigint not null default 0 check (code_version >= 0),
  updated_at timestamptz not null default now(),
  check ((mode = 'smartboard' and board_id is not null) or mode <> 'smartboard')
);

create table if not exists public.nexora_classroom_chat (
  id uuid primary key default gen_random_uuid(),
  classroom_id uuid not null references public.nexora_classrooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  content text not null check (length(trim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists nexora_classroom_chat_room_created_idx on public.nexora_classroom_chat(classroom_id, created_at desc);

create or replace function public.nexora_is_classroom_member(target_classroom uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.nexora_classroom_members m
    where m.classroom_id = target_classroom and m.user_id = auth.uid() and m.left_at is null
  );
$$;
revoke all on function public.nexora_is_classroom_member(uuid) from public;
grant execute on function public.nexora_is_classroom_member(uuid) to authenticated;

alter table public.nexora_classrooms enable row level security;
alter table public.nexora_classroom_members enable row level security;
alter table public.nexora_classroom_presentations enable row level security;
alter table public.nexora_classroom_chat enable row level security;

drop policy if exists nexora_classrooms_member_read on public.nexora_classrooms;
create policy nexora_classrooms_member_read on public.nexora_classrooms for select to authenticated
  using (public.nexora_is_classroom_member(id));
drop policy if exists nexora_classrooms_owner_insert on public.nexora_classrooms;
create policy nexora_classrooms_owner_insert on public.nexora_classrooms for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists nexora_classrooms_host_update on public.nexora_classrooms;
create policy nexora_classrooms_host_update on public.nexora_classrooms for update to authenticated
  using (exists (select 1 from public.nexora_classroom_members m where m.classroom_id = id and m.user_id = auth.uid() and m.role = 'host' and m.left_at is null))
  with check (exists (select 1 from public.nexora_classroom_members m where m.classroom_id = id and m.user_id = auth.uid() and m.role = 'host' and m.left_at is null));

drop policy if exists nexora_classroom_members_read on public.nexora_classroom_members;
create policy nexora_classroom_members_read on public.nexora_classroom_members for select to authenticated
  using (public.nexora_is_classroom_member(classroom_id));
-- Join, moderation, and role changes are performed only by the authenticated,
-- permission-checking Express API using the server-only service role.

drop policy if exists nexora_classroom_presentation_read on public.nexora_classroom_presentations;
create policy nexora_classroom_presentation_read on public.nexora_classroom_presentations for select to authenticated
  using (public.nexora_is_classroom_member(classroom_id));
drop policy if exists nexora_classroom_chat_read on public.nexora_classroom_chat;
create policy nexora_classroom_chat_read on public.nexora_classroom_chat for select to authenticated
  using (public.nexora_is_classroom_member(classroom_id));
grant select on public.nexora_classrooms, public.nexora_classroom_members,
  public.nexora_classroom_presentations, public.nexora_classroom_chat to authenticated;
grant all on public.nexora_classrooms, public.nexora_classroom_members,
  public.nexora_classroom_presentations, public.nexora_classroom_chat to service_role;

notify pgrst, 'reload schema';
