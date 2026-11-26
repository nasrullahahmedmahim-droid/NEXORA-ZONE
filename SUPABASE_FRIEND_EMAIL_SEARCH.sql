-- Exact, case-insensitive lookup of a verified account email.
-- Returns the NEXORA user id, display name, and profile photo; never returns the email.
drop function if exists public.nexora_find_student_by_email(text);
create or replace function public.nexora_find_student_by_email(search_email text)
returns table(user_id uuid, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id as user_id,
    left(coalesce(
      nullif(trim(p.display_name), ''),
      nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(split_part(u.email, '@', 1), ''),
      'Student'
    ), 100) as display_name,
    coalesce(nullif(p.avatar_url, ''), nullif(u.raw_user_meta_data ->> 'avatar_url', ''), nullif(u.raw_user_meta_data ->> 'picture', ''), '') as avatar_url
  from auth.users as u
  left join public.nexora_messaging_profiles as p on p.user_id = u.id
  where auth.uid() is not null
    and u.id <> auth.uid()
    and u.email_confirmed_at is not null
    and u.email is not null
    and length(trim(search_email)) <= 254
    and trim(search_email) ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    and lower(u.email) = lower(trim(search_email))
  limit 1;
$$;
revoke all on function public.nexora_find_student_by_email(text) from public;
grant execute on function public.nexora_find_student_by_email(text) to authenticated;

-- Let a signed-in student start a direct chat with any verified account,
-- even if the other student has not opened Messages yet.
create or replace function public.nexora_start_direct_conversation(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  target_email text;
  target_metadata jsonb;
  target_name text;
  computed_direct_key text;
  created_conversation_id uuid;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if target_user_id is null or target_user_id = current_user_id then raise exception 'Choose another student'; end if;

  select u.email, u.raw_user_meta_data
    into target_email, target_metadata
    from auth.users as u
    where u.id = target_user_id and u.email_confirmed_at is not null;
  if not found then raise exception 'That verified account is unavailable'; end if;

  target_name := left(coalesce(
    nullif(trim(target_metadata ->> 'full_name'), ''),
    nullif(trim(target_metadata ->> 'name'), ''),
    nullif(split_part(target_email, '@', 1), ''),
    'Student'
  ), 100);

  insert into public.nexora_messaging_profiles (user_id, display_name, updated_at)
    values (target_user_id, target_name, now())
    on conflict (user_id) do nothing;

  computed_direct_key := least(current_user_id::text, target_user_id::text) || ':' || greatest(current_user_id::text, target_user_id::text);
  insert into public.nexora_conversations (conversation_type, direct_key, created_by)
    values ('direct', computed_direct_key, current_user_id)
    on conflict (direct_key) do nothing
    returning id into created_conversation_id;
  if created_conversation_id is null then
    select c.id into created_conversation_id from public.nexora_conversations as c where c.direct_key = computed_direct_key;
  end if;

  insert into public.nexora_conversation_participants (conversation_id, user_id)
    values (created_conversation_id, current_user_id), (created_conversation_id, target_user_id)
    on conflict on constraint nexora_conversation_participants_conversation_id_user_id_key do nothing;
  return created_conversation_id;
end;
$$;
revoke all on function public.nexora_start_direct_conversation(uuid) from public;
grant execute on function public.nexora_start_direct_conversation(uuid) to authenticated;

notify pgrst, 'reload schema';
