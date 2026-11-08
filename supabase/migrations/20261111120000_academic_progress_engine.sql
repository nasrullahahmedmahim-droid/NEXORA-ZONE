-- Student academic preferences and metadata for the existing QBank progress ledger.
-- student_qbank_progress already stores one row per user and DIUQBank question,
-- with RLS and a unique primary key; do not create a duplicate completion table.

create table if not exists public.student_academic_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  department_id bigint,
  department_name text not null default '',
  batch text,
  section text,
  academic_semester text,
  academic_session text,
  qbank_semester_id bigint,
  qbank_semester_name text,
  selected_courses jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.student_academic_profiles enable row level security;
drop policy if exists student_academic_profiles_owner_all on public.student_academic_profiles;
create policy student_academic_profiles_owner_all on public.student_academic_profiles for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_academic_profiles to authenticated;

-- Ensure the base ledger exists for projects that have not yet applied the
-- student intelligence migration. Its composite key supports idempotent upserts.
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
alter table public.student_qbank_progress
  add column if not exists course_name text,
  add column if not exists semester_name text,
  add column if not exists department_id bigint,
  add column if not exists department_name text,
  add column if not exists exam_type_name text;
create index if not exists student_qbank_progress_user_session_idx
  on public.student_qbank_progress(user_id, semester_id, exam_type_id);
alter table public.student_qbank_progress enable row level security;
drop policy if exists student_qbank_progress_owner_all on public.student_qbank_progress;
create policy student_qbank_progress_owner_all on public.student_qbank_progress for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_qbank_progress to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'student_qbank_progress'
     ) then
    alter publication supabase_realtime add table public.student_qbank_progress;
  end if;
end $$;
