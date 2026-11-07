-- NEXORA student intelligence foundation (versioned: 2026-11-07)
-- This migration adds only learning-intelligence records. It does not seed
-- curriculum data or replace the existing account snapshot/authentication.

create table if not exists public.learning_events (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  occurred_at timestamptz not null default now(),
  course_id text,
  topic_id text,
  module text not null,
  related_resource_id text,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists learning_events_user_time_idx on public.learning_events(user_id, occurred_at desc);
create index if not exists learning_events_user_topic_idx on public.learning_events(user_id, topic_id, occurred_at desc);
alter table public.learning_events enable row level security;
drop policy if exists learning_events_owner_all on public.learning_events;
create policy learning_events_owner_all on public.learning_events for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.learning_events to authenticated;

create table if not exists public.student_learning_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text,
  topic_id text,
  activity_type text not null,
  status text not null check (status in ('running', 'paused', 'completed')),
  started_at timestamptz not null,
  ended_at timestamptz,
  active_seconds integer not null default 0 check (active_seconds >= 0),
  pause_duration_seconds integer not null default 0 check (pause_duration_seconds >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists student_learning_sessions_user_start_idx on public.student_learning_sessions(user_id, started_at desc);
alter table public.student_learning_sessions enable row level security;
drop policy if exists student_learning_sessions_owner_all on public.student_learning_sessions;
create policy student_learning_sessions_owner_all on public.student_learning_sessions for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_learning_sessions to authenticated;

create table if not exists public.student_engagement_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  last_heartbeat_at timestamptz not null default now(),
  ended_at timestamptz,
  active_seconds integer not null default 0 check (active_seconds >= 0),
  module_seconds jsonb not null default '{}'::jsonb
);
create index if not exists student_engagement_user_start_idx on public.student_engagement_sessions(user_id, started_at desc);
alter table public.student_engagement_sessions enable row level security;
drop policy if exists student_engagement_sessions_owner_all on public.student_engagement_sessions;
create policy student_engagement_sessions_owner_all on public.student_engagement_sessions for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_engagement_sessions to authenticated;

create table if not exists public.student_qbank_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_paper_id bigint not null,
  course_id bigint not null,
  semester_id bigint,
  exam_type_id bigint,
  solved boolean not null default false,
  solved_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, question_paper_id)
);
create index if not exists student_qbank_progress_user_course_idx on public.student_qbank_progress(user_id, course_id, semester_id, exam_type_id);
alter table public.student_qbank_progress enable row level security;
drop policy if exists student_qbank_progress_owner_all on public.student_qbank_progress;
create policy student_qbank_progress_owner_all on public.student_qbank_progress for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_qbank_progress to authenticated;

create table if not exists public.student_topic_mastery_states (
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id text not null,
  course_id text,
  probability double precision not null check (probability >= 0 and probability <= 1),
  evidence_count integer not null default 0 check (evidence_count >= 0),
  unique_question_count integer not null default 0 check (unique_question_count >= 0),
  confidence double precision not null check (confidence >= 0 and confidence <= 1),
  classification text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id)
);
alter table public.student_topic_mastery_states enable row level security;
drop policy if exists student_topic_mastery_owner_all on public.student_topic_mastery_states;
create policy student_topic_mastery_owner_all on public.student_topic_mastery_states for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_topic_mastery_states to authenticated;

create table if not exists public.student_recommendations (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text,
  topic_id text,
  title text not null,
  explanation text not null,
  priority_score double precision not null check (priority_score >= 0 and priority_score <= 1),
  evidence jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_recommendations_user_status_idx on public.student_recommendations(user_id, status, priority_score desc);
alter table public.student_recommendations enable row level security;
drop policy if exists student_recommendations_owner_all on public.student_recommendations;
create policy student_recommendations_owner_all on public.student_recommendations for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_recommendations to authenticated;

create table if not exists public.question_skill_mappings (
  question_paper_id bigint not null,
  topic_id text not null,
  course_id text,
  mapping_source text not null,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (question_paper_id, topic_id)
);
alter table public.question_skill_mappings enable row level security;
drop policy if exists question_skill_mappings_verified_read on public.question_skill_mappings;
create policy question_skill_mappings_verified_read on public.question_skill_mappings for select to authenticated using (verified);
grant select on public.question_skill_mappings to authenticated;

-- Curriculum tables are intentionally empty. Populate only from verified DIU
-- curriculum sources; DIUQBank exam sessions are not course-semester mappings.
create table if not exists public.curriculum_versions (
  id uuid primary key default gen_random_uuid(),
  department_id bigint,
  program text not null,
  version_name text not null,
  university_batch text,
  department_batch text,
  source_url text,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  unique (department_id, program, version_name, university_batch, department_batch)
);
create table if not exists public.curriculum_course_mappings (
  id uuid primary key default gen_random_uuid(),
  curriculum_version_id uuid not null references public.curriculum_versions(id) on delete cascade,
  semester_number integer not null check (semester_number > 0),
  course_id text not null,
  course_name text not null,
  required boolean not null default true,
  ordering integer not null default 0,
  verification_source text,
  unique (curriculum_version_id, semester_number, course_id)
);
create table if not exists public.syllabus_topics (
  id text primary key,
  curriculum_version_id uuid not null references public.curriculum_versions(id) on delete cascade,
  course_id text not null,
  parent_id text references public.syllabus_topics(id) on delete cascade,
  item_type text not null check (item_type in ('unit', 'chapter', 'topic', 'subtopic')),
  title text not null,
  description text,
  weight double precision not null default 1 check (weight >= 0),
  required boolean not null default true,
  ordering integer not null default 0,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  verification_source text not null,
  verified boolean not null default false
);
create table if not exists public.student_syllabus_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  syllabus_item_id text not null references public.syllabus_topics(id) on delete cascade,
  studied boolean not null default false,
  understood boolean not null default false,
  needs_revision boolean not null default false,
  self_reported_completed boolean not null default false,
  assessment_verified_completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, syllabus_item_id)
);

alter table public.curriculum_versions enable row level security;
alter table public.curriculum_course_mappings enable row level security;
alter table public.syllabus_topics enable row level security;
alter table public.student_syllabus_progress enable row level security;
drop policy if exists curriculum_versions_verified_read on public.curriculum_versions;
create policy curriculum_versions_verified_read on public.curriculum_versions for select to authenticated using (verified);
drop policy if exists curriculum_course_mappings_verified_read on public.curriculum_course_mappings;
create policy curriculum_course_mappings_verified_read on public.curriculum_course_mappings for select to authenticated
  using (exists (select 1 from public.curriculum_versions v where v.id = curriculum_version_id and v.verified));
drop policy if exists syllabus_topics_verified_read on public.syllabus_topics;
create policy syllabus_topics_verified_read on public.syllabus_topics for select to authenticated
  using (verified and exists (select 1 from public.curriculum_versions v where v.id = curriculum_version_id and v.verified));
drop policy if exists student_syllabus_progress_owner_all on public.student_syllabus_progress;
create policy student_syllabus_progress_owner_all on public.student_syllabus_progress for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select on public.curriculum_versions, public.curriculum_course_mappings, public.syllabus_topics to authenticated;
grant select, insert, update, delete on public.student_syllabus_progress to authenticated;

create table if not exists public.semester_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  curriculum_version_id uuid references public.curriculum_versions(id),
  semester_number integer not null,
  achieved_at timestamptz not null default now(),
  evidence jsonb not null default '{}'::jsonb,
  unique (user_id, curriculum_version_id, semester_number)
);
create table if not exists public.learner_levels (
  user_id uuid primary key references auth.users(id) on delete cascade,
  level integer not null default 1 check (level > 0),
  updated_at timestamptz not null default now(),
  evidence jsonb not null default '{}'::jsonb
);
alter table public.semester_achievements enable row level security;
alter table public.learner_levels enable row level security;
drop policy if exists semester_achievements_owner_all on public.semester_achievements;
create policy semester_achievements_owner_all on public.semester_achievements for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists learner_levels_owner_all on public.learner_levels;
create policy learner_levels_owner_all on public.learner_levels for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.semester_achievements, public.learner_levels to authenticated;

-- Existing student_registrations was not found in this repository's schema
-- or migrations. This migration deliberately does not create a competing
-- registration identity table; inspect the live Supabase schema before wiring
-- academic identity writes to it.
