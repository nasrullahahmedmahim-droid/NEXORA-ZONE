-- Additive fields and states for voluntary Study Locker commitments.
alter table public.student_learning_sessions
  add column if not exists session_metadata jsonb not null default '{}'::jsonb;

alter table public.student_learning_sessions
  drop constraint if exists student_learning_sessions_status_check;
alter table public.student_learning_sessions
  add constraint student_learning_sessions_status_check
  check (status in ('planned', 'running', 'paused', 'interrupted', 'completed', 'failed', 'cancelled'));

create unique index if not exists student_learning_sessions_locker_idempotency
  on public.student_learning_sessions(user_id, id)
  where activity_type = 'study_locker';

create index if not exists student_learning_sessions_active_locker
  on public.student_learning_sessions(user_id, status, started_at desc)
  where activity_type = 'study_locker';

create unique index if not exists student_learning_sessions_one_active_locker
  on public.student_learning_sessions(user_id)
  where activity_type = 'study_locker' and status in ('planned', 'running', 'paused', 'interrupted');

comment on column public.student_learning_sessions.session_metadata is
  'Bounded, owner-only metadata for voluntary study commitments; keep learning outcome separate from timed commitment outcome.';

notify pgrst, 'reload schema';
