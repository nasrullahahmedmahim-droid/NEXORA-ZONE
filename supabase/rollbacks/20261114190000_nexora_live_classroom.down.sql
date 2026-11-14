-- Destructive rollback: removes all classroom records created with this schema.
-- Export any required classroom history first. Run only after reviewing impact.
drop table if exists public.nexora_classroom_chat;
drop table if exists public.nexora_classroom_presentations;
drop table if exists public.nexora_classroom_members;
drop table if exists public.nexora_classrooms;
drop function if exists public.nexora_is_classroom_member(uuid);
