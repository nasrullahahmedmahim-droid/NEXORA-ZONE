-- Minimal public student directory fields. Private learning/profile data stays in
-- nexora_user_data and is never exposed by this directory query.
alter table public.nexora_messaging_profiles
  add column if not exists student_registration_id text not null default '',
  add column if not exists department text not null default '';

create index if not exists nexora_messaging_profiles_directory_name_idx
  on public.nexora_messaging_profiles (lower(display_name));
create index if not exists nexora_messaging_profiles_directory_registration_idx
  on public.nexora_messaging_profiles (lower(student_registration_id));

create or replace function public.nexora_search_student_directory(
  search_query text default '',
  page_size integer default 24,
  page_offset integer default 0
)
returns table(
  user_id uuid,
  full_name text,
  profile_image text,
  registration_id text,
  department text,
  gmail_address text
)
language sql
stable
security definer
set search_path = ''
as $$
  with query_value as (
    select left(trim(coalesce(search_query, '')), 120) as value
  ), directory_rows as (
    select u.id as student_user_id,
      left(coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), '')), 100) as student_name,
      coalesce(p.avatar_url, nullif(u.raw_user_meta_data ->> 'avatar_url', ''), nullif(u.raw_user_meta_data ->> 'picture', '')) as student_image,
      left(coalesce(nullif(trim(p.student_registration_id), ''), nullif(trim(u.raw_user_meta_data ->> 'student_id'), ''), substring(u.email from '(\d{2}[0-3]-\d{2}-\d{3})')), 40) as student_registration,
      left(coalesce(nullif(trim(p.department), ''), nullif(trim(u.raw_user_meta_data ->> 'department'), '')), 120) as student_department,
      left(u.email, 254) as student_email
    from auth.users as u
    left join public.nexora_messaging_profiles as p on p.user_id = u.id
    where auth.uid() is not null
      and u.id <> auth.uid()
      and u.email_confirmed_at is not null
      and u.email is not null
      and coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), '')) is not null
  )
  select d.student_user_id, d.student_name, d.student_image, d.student_registration, d.student_department, d.student_email
  from directory_rows as d
  cross join query_value as q
  where (
      q.value = ''
      or d.student_name ilike ('%' || replace(replace(replace(q.value, '\', '\\'), '%', '\%'), '_', '\_') || '%') escape '\'
      or d.student_registration ilike ('%' || replace(replace(replace(q.value, '\', '\\'), '%', '\%'), '_', '\_') || '%') escape '\'
      or d.student_email ilike ('%' || replace(replace(replace(q.value, '\', '\\'), '%', '\%'), '_', '\_') || '%') escape '\'
    )
  order by lower(d.student_name), d.student_user_id
  limit greatest(1, least(coalesce(page_size, 24), 50))
  offset greatest(0, least(coalesce(page_offset, 0), 10000));
$$;
revoke all on function public.nexora_search_student_directory(text, integer, integer) from public;
revoke all on function public.nexora_search_student_directory(text, integer, integer) from anon;
grant execute on function public.nexora_search_student_directory(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';
