-- Student directory fields are served only through authenticated RPCs.
-- Gmail is intentionally always returned; every other profile field is
-- controlled by the account owner's saved visibility preference.

alter table public.nexora_messaging_profiles
  add column if not exists directory_avatar_visible boolean,
  add column if not exists directory_full_name_visible boolean,
  add column if not exists directory_registration_id_visible boolean,
  add column if not exists directory_department_visible boolean,
  add column if not exists directory_semester_visible boolean,
  add column if not exists directory_university_visible boolean;

-- Preserve the old directory opt-in for the fields it previously exposed.
-- Null only occurs when these columns are first introduced; rerunning this
-- migration will not overwrite a student's later choices.
update public.nexora_messaging_profiles
set directory_avatar_visible = coalesce(directory_avatar_visible, directory_visible, false),
    directory_full_name_visible = coalesce(directory_full_name_visible, directory_visible, false),
    directory_registration_id_visible = coalesce(directory_registration_id_visible, false),
    directory_department_visible = coalesce(directory_department_visible, false),
    directory_semester_visible = coalesce(directory_semester_visible, false),
    directory_university_visible = coalesce(directory_university_visible, false)
where directory_avatar_visible is null
   or directory_full_name_visible is null
   or directory_registration_id_visible is null
   or directory_department_visible is null
   or directory_semester_visible is null
   or directory_university_visible is null;

alter table public.nexora_messaging_profiles
  alter column directory_avatar_visible set default false,
  alter column directory_avatar_visible set not null,
  alter column directory_full_name_visible set default false,
  alter column directory_full_name_visible set not null,
  alter column directory_registration_id_visible set default false,
  alter column directory_registration_id_visible set not null,
  alter column directory_department_visible set default false,
  alter column directory_department_visible set not null,
  alter column directory_semester_visible set default false,
  alter column directory_semester_visible set not null,
  alter column directory_university_visible set default false,
  alter column directory_university_visible set not null;

-- Do not let direct table reads skip the field-level filtering in the RPC.
-- Owners and existing conversation participants retain the limited profile
-- reads used by messaging (user_id, display_name, avatar_url only).
drop policy if exists nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles;
create policy nexora_messaging_profiles_authenticated_read on public.nexora_messaging_profiles
  for select to authenticated using (
    auth.uid() = user_id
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

create or replace function public.nexora_get_student_directory_preferences()
returns table(
  avatar_visible boolean,
  full_name_visible boolean,
  registration_id_visible boolean,
  department_visible boolean,
  semester_visible boolean,
  university_visible boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.directory_avatar_visible, false),
    coalesce(p.directory_full_name_visible, false),
    coalesce(p.directory_registration_id_visible, false),
    coalesce(p.directory_department_visible, false),
    coalesce(p.directory_semester_visible, false),
    coalesce(p.directory_university_visible, false)
  from (select auth.uid() as user_id) signed_in
  left join public.nexora_messaging_profiles p on p.user_id = signed_in.user_id
  where signed_in.user_id is not null;
$$;

create or replace function public.nexora_set_student_directory_preferences(
  avatar_visible boolean,
  full_name_visible boolean,
  registration_id_visible boolean,
  department_visible boolean,
  semester_visible boolean,
  university_visible boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  insert into public.nexora_messaging_profiles(
    user_id, display_name, directory_avatar_visible, directory_full_name_visible,
    directory_registration_id_visible, directory_department_visible,
    directory_semester_visible, directory_university_visible, updated_at
  )
  select current_user_id,
    left(coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), ''), nullif(split_part(u.email, '@', 1), ''), 'Student'), 100),
    coalesce(avatar_visible, false), coalesce(full_name_visible, false),
    coalesce(registration_id_visible, false), coalesce(department_visible, false),
    coalesce(semester_visible, false), coalesce(university_visible, false), now()
  from auth.users u
  left join public.nexora_messaging_profiles p on p.user_id = u.id
  where u.id = current_user_id
  on conflict (user_id) do update set
    directory_avatar_visible = excluded.directory_avatar_visible,
    directory_full_name_visible = excluded.directory_full_name_visible,
    directory_registration_id_visible = excluded.directory_registration_id_visible,
    directory_department_visible = excluded.directory_department_visible,
    directory_semester_visible = excluded.directory_semester_visible,
    directory_university_visible = excluded.directory_university_visible,
    updated_at = excluded.updated_at;

  return true;
end;
$$;

-- Account snapshots store each localStorage value as a JSON string. Parse the
-- two profile snapshots defensively so one malformed legacy value cannot make
-- the whole directory fail to load.
create or replace function public.nexora_directory_profile_json(account_payload jsonb, storage_key text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  stored_value jsonb := account_payload -> storage_key;
begin
  if jsonb_typeof(stored_value) = 'object' then
    return stored_value;
  elsif jsonb_typeof(stored_value) = 'string' then
    begin
      return (stored_value #>> '{}')::jsonb;
    exception when others then
      return '{}'::jsonb;
    end;
  end if;
  return '{}'::jsonb;
end;
$$;

create or replace function public.nexora_search_student_directory_internal(
  search_query text,
  page_size integer,
  page_offset integer,
  include_private_fields boolean
)
returns table(
  user_id uuid,
  full_name text,
  profile_image text,
  registration_id text,
  department text,
  gmail_address text,
  semester text,
  university text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  query_value text := left(trim(coalesce(search_query, '')), 120);
  signed_in_user uuid := auth.uid();
  authorized_admin boolean := coalesce(auth.jwt() -> 'app_metadata' ->> 'nexora_directory_admin', 'false') = 'true';
begin
  if signed_in_user is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;
  if include_private_fields and not authorized_admin then
    raise exception 'Directory administrator access is required.' using errcode = '42501';
  end if;

  return query
  with account_rows as (
    select u.id as account_id,
      left(u.email, 254) as account_email,
      public.nexora_directory_profile_json(d.payload, 'nexora_user_profile') as profile_data,
      public.nexora_directory_profile_json(
        d.payload,
        'nexora_academic_profile_' || u.id::text
      ) as academic_data,
      p.display_name as messaging_name,
      u.raw_user_meta_data as auth_metadata,
      p.avatar_url as messaging_avatar,
      case when authorized_admin then true else coalesce(p.directory_full_name_visible, false) end as show_name,
      case when authorized_admin then true else coalesce(p.directory_avatar_visible, false) end as show_avatar,
      case when authorized_admin then true else coalesce(p.directory_registration_id_visible, false) end as show_registration_id,
      case when authorized_admin then true else coalesce(p.directory_department_visible, false) end as show_department,
      case when authorized_admin then true else coalesce(p.directory_semester_visible, false) end as show_semester,
      case when authorized_admin then true else coalesce(p.directory_university_visible, false) end as show_university,
      coalesce(nullif(trim(p.student_registration_id), ''), nullif(trim(u.raw_user_meta_data ->> 'student_id'), ''), substring(u.email from '(\d{2}[0-3]-\d{2}-\d{3})')) as stored_registration_id,
      coalesce(nullif(trim(p.department), ''), nullif(trim(u.raw_user_meta_data ->> 'department'), '')) as stored_department
    from auth.users u
    left join public.nexora_user_data d on d.user_id = u.id
    left join public.nexora_messaging_profiles p on p.user_id = u.id
    where (authorized_admin or u.id <> signed_in_user)
      and u.email_confirmed_at is not null
      and u.email is not null
      and u.last_sign_in_at is not null
  ), visible_rows as (
    select a.account_id,
      a.account_email,
      case when a.show_name then left(coalesce(
        nullif(trim(a.profile_data ->> 'displayName'), ''),
        nullif(trim(a.messaging_name), ''),
        nullif(trim(a.auth_metadata ->> 'full_name'), ''),
        nullif(trim(a.auth_metadata ->> 'name'), ''),
        nullif(trim(a.profile_data ->> 'name'), ''),
        nullif(trim(a.profile_data ->> 'full_name'), '')
      ), 100) end as visible_name,
      case when a.show_avatar then coalesce(
        nullif(a.profile_data ->> 'avatarUrl', ''),
        nullif(a.messaging_avatar, ''),
        nullif(a.profile_data ->> 'picture', ''),
        nullif(a.auth_metadata ->> 'avatar_url', ''),
        nullif(a.auth_metadata ->> 'picture', '')
      ) end as visible_avatar,
      case when a.show_registration_id then left(coalesce(
        nullif(trim(a.profile_data ->> 'studentId'), ''), a.stored_registration_id
      ), 40) end as visible_registration_id,
      case when a.show_department then left(coalesce(
        nullif(trim(a.profile_data ->> 'department'), ''),
        a.stored_department,
        nullif(trim(a.academic_data ->> 'departmentName'), '')
      ), 120) end as visible_department,
      case when a.show_semester then left(coalesce(
        nullif(trim(a.profile_data ->> 'semester'), ''),
        nullif(trim(a.academic_data ->> 'curriculumSemester'), ''),
        nullif(trim(a.academic_data ->> 'academicSemester'), ''),
        nullif(trim(a.profile_data ->> 'curriculumSemester'), ''),
        nullif(trim(a.auth_metadata ->> 'semester'), '')
      ), 80) end as visible_semester,
      case when a.show_university then left(coalesce(nullif(trim(a.profile_data ->> 'university'), ''), nullif(trim(a.auth_metadata ->> 'university'), '')), 160) end as visible_university,
      a.show_name, a.show_registration_id, a.show_department, a.show_semester, a.show_university
    from account_rows a
  )
  select v.account_id, v.visible_name, v.visible_avatar,
    v.visible_registration_id, v.visible_department, v.account_email,
    v.visible_semester, v.visible_university
  from visible_rows v
  where query_value = '' or position(lower(query_value) in lower(concat_ws(' ',
    v.visible_name,
    v.account_email,
    case when v.show_registration_id then v.visible_registration_id end,
    case when v.show_department then v.visible_department end,
    case when v.show_semester then v.visible_semester end,
    case when v.show_university then v.visible_university end
  ))) > 0
  order by lower(coalesce(v.visible_name, v.account_email)), v.account_id
  limit greatest(1, least(coalesce(page_size, 24), 50))
  offset greatest(0, least(coalesce(page_offset, 0), 10000));
end;
$$;

drop function if exists public.nexora_search_student_directory(text, integer, integer);
create function public.nexora_search_student_directory(
  search_query text default '',
  page_size integer default 24,
  page_offset integer default 0
)
returns table(user_id uuid, full_name text, profile_image text, registration_id text, department text, gmail_address text, semester text, university text)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.nexora_search_student_directory_internal(search_query, page_size, page_offset, false)
$$;

create or replace function public.nexora_admin_search_student_directory(
  search_query text default '',
  page_size integer default 24,
  page_offset integer default 0
)
returns table(user_id uuid, full_name text, profile_image text, registration_id text, department text, gmail_address text, semester text, university text)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.nexora_search_student_directory_internal(search_query, page_size, page_offset, true)
$$;

revoke all on function public.nexora_get_student_directory_preferences() from public, anon;
revoke all on function public.nexora_set_student_directory_preferences(boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.nexora_directory_profile_json(jsonb, text) from public, anon, authenticated;
revoke all on function public.nexora_search_student_directory_internal(text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.nexora_search_student_directory(text, integer, integer) from public, anon;
revoke all on function public.nexora_admin_search_student_directory(text, integer, integer) from public, anon;
grant execute on function public.nexora_get_student_directory_preferences() to authenticated;
grant execute on function public.nexora_set_student_directory_preferences(boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.nexora_search_student_directory(text, integer, integer) to authenticated;
grant execute on function public.nexora_admin_search_student_directory(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
