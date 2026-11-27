-- Directory visibility is opt-in. The directory exposes only a display name
-- and avatar; contact details and academic identifiers remain private.
alter table public.nexora_messaging_profiles
  add column if not exists directory_visible boolean not null default false;

-- Restrict direct PostgREST reads as well as the directory RPC. Profile owners,
-- opted-in students, and existing conversation participants can resolve names
-- and avatars; registration IDs and departments are never directly selectable.
drop policy if exists nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles;
create policy nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles
  for select to authenticated using (
    auth.uid() = user_id
    or directory_visible
    or exists (
      select 1
      from public.nexora_conversation_participants viewer
      join public.nexora_conversation_participants counterpart
        on counterpart.conversation_id = viewer.conversation_id
      where viewer.user_id = auth.uid()
        and counterpart.user_id = nexora_messaging_profiles.user_id
    )
  );
revoke select on public.nexora_messaging_profiles from public, anon, authenticated;
grant select (user_id, display_name, avatar_url) on public.nexora_messaging_profiles to authenticated;

create or replace function public.nexora_set_student_directory_visibility(visible boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  insert into public.nexora_messaging_profiles(user_id, display_name, directory_visible, updated_at)
  select auth.uid(), left(coalesce(
    nullif(trim(p.display_name), ''),
    nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
    'Student'
  ), 100), coalesce(visible, false), now()
  from auth.users u
  left join public.nexora_messaging_profiles p on p.user_id = u.id
  where u.id = auth.uid()
  on conflict (user_id) do update
    set directory_visible = excluded.directory_visible,
        updated_at = excluded.updated_at;
  return coalesce(visible, false);
end;
$$;

create or replace function public.nexora_get_student_directory_visibility()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.directory_visible from public.nexora_messaging_profiles p where p.user_id = auth.uid()), false)
$$;

create or replace function public.nexora_search_student_directory(
  search_query text default '',
  page_size integer default 24,
  page_offset integer default 0
)
returns table(user_id uuid, full_name text, profile_image text, registration_id text, department text, gmail_address text)
language sql
stable
security definer
set search_path = ''
as $$
  with query_value as (select left(trim(coalesce(search_query, '')), 120) as value),
  directory_rows as (
    select u.id as student_user_id,
      left(coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), '')), 100) as student_name,
      coalesce(p.avatar_url, nullif(u.raw_user_meta_data ->> 'avatar_url', ''), nullif(u.raw_user_meta_data ->> 'picture', '')) as student_image
    from auth.users u
    join public.nexora_messaging_profiles p on p.user_id = u.id and p.directory_visible
    where auth.uid() is not null and u.id <> auth.uid()
      and u.email_confirmed_at is not null
      and coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), '')) is not null
  )
  select d.student_user_id, d.student_name, d.student_image, null::text, null::text, null::text
  from directory_rows d cross join query_value q
  where q.value = '' or position(lower(q.value) in lower(d.student_name)) > 0
  order by lower(d.student_name), d.student_user_id
  limit greatest(1, least(coalesce(page_size, 24), 50))
  offset greatest(0, least(coalesce(page_offset, 0), 10000));
$$;

revoke all on function public.nexora_set_student_directory_visibility(boolean) from public, anon;
revoke all on function public.nexora_get_student_directory_visibility() from public, anon;
revoke all on function public.nexora_search_student_directory(text, integer, integer) from public, anon;
grant execute on function public.nexora_set_student_directory_visibility(boolean) to authenticated;
grant execute on function public.nexora_get_student_directory_visibility() to authenticated;
grant execute on function public.nexora_search_student_directory(text, integer, integer) to authenticated;
notify pgrst, 'reload schema';
