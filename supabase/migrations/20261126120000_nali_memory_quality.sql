-- Extend existing account-scoped NALI memory with temporal/source dimensions.
-- Existing user_id RLS remains the authority; no existing records are removed.
alter table public.student_memory
  drop constraint if exists student_memory_memory_type_check;
alter table public.student_memory
  add constraint student_memory_memory_type_check
  check (memory_type in ('episodic', 'semantic', 'procedural', 'temporal'));

alter table public.student_memory
  add column if not exists course_id text,
  add column if not exists topic_id text,
  add column if not exists importance double precision not null default 0.5
    check (importance >= 0 and importance <= 1);

create index if not exists student_memory_owner_topic_updated_idx
  on public.student_memory(user_id, course_id, topic_id, updated_at desc);

-- Quality feedback is stored as an authenticated learning_events row; stable
-- event IDs provide feedback de-duplication without a duplicate signal table.
