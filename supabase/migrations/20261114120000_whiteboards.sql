-- Additive NEXORA Meet Stage 1 schema. Review and back up the database before applying.
create table if not exists public.nexora_whiteboards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled board' check (length(trim(title)) between 1 and 120),
  canvas_state jsonb not null default '{}'::jsonb check (jsonb_typeof(canvas_state) = 'object' and octet_length(canvas_state::text) <= 8192),
  share_token uuid unique,
  share_enabled boolean not null default false,
  share_can_edit boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nexora_whiteboards_owner_updated_idx on public.nexora_whiteboards(owner_id, updated_at desc);

create table if not exists public.nexora_whiteboard_permissions (
  board_id uuid not null references public.nexora_whiteboards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  can_edit boolean not null default false,
  shared_by_link boolean not null default false,
  granted_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
create index if not exists nexora_whiteboard_permissions_user_idx on public.nexora_whiteboard_permissions(user_id, board_id);

create table if not exists public.nexora_whiteboard_elements (
  board_id uuid not null references public.nexora_whiteboards(id) on delete cascade,
  element_id text not null check (length(element_id) between 1 and 128),
  element jsonb not null check (jsonb_typeof(element) = 'object' and octet_length(element::text) <= 180000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (board_id, element_id)
);
create index if not exists nexora_whiteboard_elements_board_updated_idx on public.nexora_whiteboard_elements(board_id, updated_at);

create table if not exists public.nexora_whiteboard_presence (
  board_id uuid not null references public.nexora_whiteboards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Student' check (length(trim(display_name)) between 1 and 80),
  avatar_url text not null default '' check (length(avatar_url) <= 2048),
  can_edit boolean not null default false,
  cursor jsonb check (cursor is null or (jsonb_typeof(cursor) = 'object' and octet_length(cursor::text) <= 4096)),
  updated_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
create index if not exists nexora_whiteboard_presence_updated_idx on public.nexora_whiteboard_presence(board_id, updated_at desc);

create or replace function public.nexora_can_access_whiteboard(target_board uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.nexora_whiteboards b where b.id = target_board and b.owner_id = auth.uid()
    union all
    select 1 from public.nexora_whiteboard_permissions p where p.board_id = target_board and p.user_id = auth.uid()
  );
$$;
create or replace function public.nexora_can_edit_whiteboard(target_board uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.nexora_whiteboards b where b.id = target_board and b.owner_id = auth.uid()
    union all
    select 1 from public.nexora_whiteboard_permissions p where p.board_id = target_board and p.user_id = auth.uid() and p.can_edit
  );
$$;
revoke all on function public.nexora_can_access_whiteboard(uuid) from public;
revoke all on function public.nexora_can_edit_whiteboard(uuid) from public;
grant execute on function public.nexora_can_access_whiteboard(uuid) to authenticated;
grant execute on function public.nexora_can_edit_whiteboard(uuid) to authenticated;

alter table public.nexora_whiteboards enable row level security;
alter table public.nexora_whiteboard_permissions enable row level security;
alter table public.nexora_whiteboard_elements enable row level security;
alter table public.nexora_whiteboard_presence enable row level security;

drop policy if exists nexora_whiteboards_read_access on public.nexora_whiteboards;
create policy nexora_whiteboards_read_access on public.nexora_whiteboards for select to authenticated
  using (public.nexora_can_access_whiteboard(id));
drop policy if exists nexora_whiteboards_create_owner on public.nexora_whiteboards;
create policy nexora_whiteboards_create_owner on public.nexora_whiteboards for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists nexora_whiteboards_update_owner on public.nexora_whiteboards;
create policy nexora_whiteboards_update_owner on public.nexora_whiteboards for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists nexora_whiteboards_update_editors on public.nexora_whiteboards;
create policy nexora_whiteboards_update_editors on public.nexora_whiteboards for update to authenticated
  using (public.nexora_can_edit_whiteboard(id)) with check (public.nexora_can_edit_whiteboard(id));
drop policy if exists nexora_whiteboards_delete_owner on public.nexora_whiteboards;
create policy nexora_whiteboards_delete_owner on public.nexora_whiteboards for delete to authenticated
  using (owner_id = auth.uid());
grant select, insert, update, delete on public.nexora_whiteboards to authenticated;

create or replace function public.nexora_guard_whiteboard_metadata()
returns trigger language plpgsql set search_path = public, auth
as $$
begin
  if auth.uid() <> old.owner_id and (
    new.id is distinct from old.id or new.owner_id is distinct from old.owner_id or new.title is distinct from old.title
    or new.share_token is distinct from old.share_token or new.share_enabled is distinct from old.share_enabled
    or new.share_can_edit is distinct from old.share_can_edit or new.created_at is distinct from old.created_at
  ) then raise exception 'Only the board owner can change board metadata or sharing'; end if;
  return new;
end;
$$;
drop trigger if exists nexora_whiteboard_metadata_guard on public.nexora_whiteboards;
create trigger nexora_whiteboard_metadata_guard before update on public.nexora_whiteboards
  for each row execute function public.nexora_guard_whiteboard_metadata();

drop policy if exists nexora_whiteboard_permissions_read_access on public.nexora_whiteboard_permissions;
create policy nexora_whiteboard_permissions_read_access on public.nexora_whiteboard_permissions for select to authenticated
  using (public.nexora_can_access_whiteboard(board_id));
drop policy if exists nexora_whiteboard_permissions_manage_owner on public.nexora_whiteboard_permissions;
create policy nexora_whiteboard_permissions_manage_owner on public.nexora_whiteboard_permissions for all to authenticated
  using (exists (select 1 from public.nexora_whiteboards b where b.id = board_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.nexora_whiteboards b where b.id = board_id and b.owner_id = auth.uid()));
grant select, insert, update, delete on public.nexora_whiteboard_permissions to authenticated;

drop policy if exists nexora_whiteboard_elements_read_access on public.nexora_whiteboard_elements;
create policy nexora_whiteboard_elements_read_access on public.nexora_whiteboard_elements for select to authenticated
  using (public.nexora_can_access_whiteboard(board_id));
drop policy if exists nexora_whiteboard_elements_insert_editors on public.nexora_whiteboard_elements;
create policy nexora_whiteboard_elements_insert_editors on public.nexora_whiteboard_elements for insert to authenticated
  with check (public.nexora_can_edit_whiteboard(board_id));
drop policy if exists nexora_whiteboard_elements_update_editors on public.nexora_whiteboard_elements;
create policy nexora_whiteboard_elements_update_editors on public.nexora_whiteboard_elements for update to authenticated
  using (public.nexora_can_edit_whiteboard(board_id)) with check (public.nexora_can_edit_whiteboard(board_id));
grant select, insert, update on public.nexora_whiteboard_elements to authenticated;

drop policy if exists nexora_whiteboard_presence_read on public.nexora_whiteboard_presence;
create policy nexora_whiteboard_presence_read on public.nexora_whiteboard_presence for select to authenticated
  using (public.nexora_can_access_whiteboard(board_id));
drop policy if exists nexora_whiteboard_presence_insert_self on public.nexora_whiteboard_presence;
create policy nexora_whiteboard_presence_insert_self on public.nexora_whiteboard_presence for insert to authenticated
  with check (user_id = auth.uid() and public.nexora_can_access_whiteboard(board_id) and can_edit = public.nexora_can_edit_whiteboard(board_id));
drop policy if exists nexora_whiteboard_presence_update_self on public.nexora_whiteboard_presence;
create policy nexora_whiteboard_presence_update_self on public.nexora_whiteboard_presence for update to authenticated
  using (user_id = auth.uid() and public.nexora_can_access_whiteboard(board_id))
  with check (user_id = auth.uid() and public.nexora_can_access_whiteboard(board_id) and can_edit = public.nexora_can_edit_whiteboard(board_id));
drop policy if exists nexora_whiteboard_presence_delete_self on public.nexora_whiteboard_presence;
create policy nexora_whiteboard_presence_delete_self on public.nexora_whiteboard_presence for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on public.nexora_whiteboard_presence to authenticated;

-- Atomic per-element last-writer resolution. Higher Excalidraw versions win;
-- equal versions use versionNonce as a deterministic tie-break. Tombstones persist.
create or replace function public.nexora_merge_whiteboard_element()
returns trigger language plpgsql set search_path = public
as $$
declare old_version bigint; new_version bigint; old_nonce bigint; new_nonce bigint;
begin
  if new.element->>'id' is distinct from new.element_id then raise exception 'Element ID mismatch'; end if;
  if tg_op = 'INSERT' then
    perform 1 from public.nexora_whiteboards where id = new.board_id for update;
    if (select count(*) from public.nexora_whiteboard_elements where board_id = new.board_id) >= 2000 then
      raise exception 'This board reached the 2,000 editable-element limit';
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    old_version := coalesce((old.element->>'version')::bigint, 0);
    new_version := coalesce((new.element->>'version')::bigint, 0);
    old_nonce := coalesce((old.element->>'versionNonce')::bigint, 0);
    new_nonce := coalesce((new.element->>'versionNonce')::bigint, 0);
    if new_version < old_version or (new_version = old_version and new_nonce <= old_nonce) then return old; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists nexora_whiteboard_element_merge on public.nexora_whiteboard_elements;
create trigger nexora_whiteboard_element_merge before insert or update on public.nexora_whiteboard_elements
  for each row execute function public.nexora_merge_whiteboard_element();

create or replace function public.nexora_set_whiteboard_sharing(target_board uuid, enabled boolean, allow_edit boolean default true)
returns uuid language plpgsql security definer set search_path = public, auth
as $$
declare owner_id uuid; token uuid; currently_enabled boolean; currently_editable boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select b.owner_id, b.share_token, b.share_enabled, b.share_can_edit
    into owner_id, token, currently_enabled, currently_editable
    from public.nexora_whiteboards b where b.id = target_board for update;
  if owner_id is null or owner_id <> auth.uid() then raise exception 'Only the board owner can change sharing'; end if;
  if enabled and currently_enabled and currently_editable = allow_edit then return token; end if;
  delete from public.nexora_whiteboard_permissions where board_id = target_board and shared_by_link;
  if enabled then
    token := gen_random_uuid();
    update public.nexora_whiteboards set share_enabled = true, share_can_edit = allow_edit, share_token = token, updated_at = now() where id = target_board;
    return token;
  end if;
  update public.nexora_whiteboards set share_enabled = false, share_token = null, updated_at = now() where id = target_board;
  return null;
end;
$$;

create or replace function public.nexora_accept_whiteboard_share(token uuid)
returns uuid language plpgsql security definer set search_path = public, auth
as $$
declare target_board uuid; allow_edit boolean;
begin
  if auth.uid() is null then raise exception 'Sign in to open this shared board'; end if;
  select b.id, b.share_can_edit into target_board, allow_edit from public.nexora_whiteboards b
    where b.share_token = token and b.share_enabled;
  if target_board is null then raise exception 'This sharing link is invalid or has been revoked'; end if;
  insert into public.nexora_whiteboard_permissions(board_id, user_id, can_edit, shared_by_link)
    values (target_board, auth.uid(), allow_edit, true)
    on conflict (board_id, user_id) do nothing;
  return target_board;
end;
$$;
revoke all on function public.nexora_set_whiteboard_sharing(uuid, boolean, boolean) from public;
revoke all on function public.nexora_accept_whiteboard_share(uuid) from public;
grant execute on function public.nexora_set_whiteboard_sharing(uuid, boolean, boolean) to authenticated;
grant execute on function public.nexora_accept_whiteboard_share(uuid) to authenticated;

-- Ensure PostgREST notices the new tables and RPCs immediately.
notify pgrst, 'reload schema';
