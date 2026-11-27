-- Minimal authenticated, cross-device progress schema and summary RPC.
-- The production project did not contain these learning tables, so create only
-- the tables required by current progress ingestion and reporting. Every row
-- is owner-scoped; no learning data is seeded or backfilled here.

create table if not exists public.learning_events (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null,
  occurred_at timestamptz not null default now(),
  course_id text,
  topic_id text,
  module text not null,
  related_resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  event_version integer not null default 1 check (event_version > 0),
  source text,
  difficulty double precision check (difficulty is null or difficulty between 0 and 1),
  result boolean,
  confidence double precision check (confidence is null or confidence between 0 and 1),
  idempotency_key text
);
create index if not exists learning_events_user_time_idx on public.learning_events(user_id, occurred_at desc);
create index if not exists learning_events_user_type_time_idx on public.learning_events(user_id, event_type, occurred_at desc);
create unique index if not exists learning_events_user_idempotency_idx
  on public.learning_events(user_id, idempotency_key) where idempotency_key is not null;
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
  updated_at timestamptz not null default now(),
  source_device_id text,
  time_zone text
);
create index if not exists student_learning_sessions_user_start_idx on public.student_learning_sessions(user_id, started_at desc);
create index if not exists student_learning_sessions_user_status_start_idx on public.student_learning_sessions(user_id, status, started_at desc);
alter table public.student_learning_sessions enable row level security;
drop policy if exists student_learning_sessions_owner_all on public.student_learning_sessions;
create policy student_learning_sessions_owner_all on public.student_learning_sessions for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_learning_sessions to authenticated;

create table if not exists public.student_qbank_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_paper_id bigint not null,
  course_id bigint not null,
  semester_id bigint,
  exam_type_id bigint,
  solved boolean not null default false,
  solved_at timestamptz,
  updated_at timestamptz not null default now(),
  course_name text,
  semester_name text,
  department_id bigint,
  department_name text,
  exam_type_name text,
  primary key (user_id, question_paper_id)
);
create index if not exists student_qbank_progress_user_course_idx
  on public.student_qbank_progress(user_id, course_id, semester_id, exam_type_id);
alter table public.student_qbank_progress enable row level security;
drop policy if exists student_qbank_progress_owner_all on public.student_qbank_progress;
create policy student_qbank_progress_owner_all on public.student_qbank_progress for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.student_qbank_progress to authenticated;

create index if not exists student_learning_sessions_user_status_start_idx
  on public.student_learning_sessions(user_id, status, started_at desc);

create index if not exists learning_events_user_type_time_idx
  on public.learning_events(user_id, event_type, occurred_at desc);

alter table public.student_learning_sessions
  add column if not exists source_device_id text,
  add column if not exists time_zone text;

create or replace function public.nexora_get_my_progress_metrics(p_timezone text default 'Asia/Dhaka')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_timezone text := coalesce(nullif(p_timezone, ''), 'Asia/Dhaka');
  v_today date;
  v_qualified date[];
  v_current integer := 0;
  v_longest integer := 0;
  v_run integer := 0;
  v_previous date;
  v_day date;
  v_total_seconds bigint;
  v_sessions bigint;
  v_daily jsonb;
  v_quizzes jsonb;
  v_qbank jsonb;
  v_flashcards jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;
  if not exists (select 1 from pg_timezone_names where name = v_timezone) then
    v_timezone := 'Asia/Dhaka';
  end if;

  v_today := (now() at time zone v_timezone)::date;

  select coalesce(sum(active_seconds), 0), count(*)
    into v_total_seconds, v_sessions
  from public.student_learning_sessions
  where user_id = v_user_id
    and status = 'completed'
    and active_seconds > 0
    and started_at <= now()
    and (ended_at is null or ended_at >= started_at)
    and active_seconds <= greatest(0, extract(epoch from (coalesce(ended_at, now()) - started_at))::integer + 30);

  select coalesce(array_agg(study_date order by study_date), '{}'::date[])
    into v_qualified
  from (
    select (started_at at time zone v_timezone)::date as study_date
    from public.student_learning_sessions
    where user_id = v_user_id and status = 'completed' and active_seconds > 0
      and started_at <= now() and (ended_at is null or ended_at >= started_at)
      and active_seconds <= greatest(0, extract(epoch from (coalesce(ended_at, now()) - started_at))::integer + 30)
    group by (started_at at time zone v_timezone)::date
    having sum(active_seconds) >= 600
  ) qualified_days;

  foreach v_day in array v_qualified loop
    if v_previous is null or v_day <> v_previous + 1 then v_run := 1;
    else v_run := v_run + 1;
    end if;
    v_longest := greatest(v_longest, v_run);
    v_previous := v_day;
  end loop;

  v_day := case when v_today = any(v_qualified) then v_today
                when v_today - 1 = any(v_qualified) then v_today - 1
                else null end;
  while v_day is not null and v_day = any(v_qualified) loop
    v_current := v_current + 1;
    v_day := v_day - 1;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
      'date', day_date::text,
      'minutes', coalesce(minutes, 0),
      'isToday', day_date = v_today
    ) order by day_date), '[]'::jsonb)
    into v_daily
  from (
    select d::date as day_date,
      round(coalesce(sum(s.active_seconds), 0) / 60.0)::integer as minutes
    from generate_series(v_today - 6, v_today, interval '1 day') d
    left join public.student_learning_sessions s
      on s.user_id = v_user_id and s.status = 'completed' and s.active_seconds > 0
      and (s.started_at at time zone v_timezone)::date = d::date
      and s.started_at <= now() and (s.ended_at is null or s.ended_at >= s.started_at)
      and s.active_seconds <= greatest(0, extract(epoch from (coalesce(s.ended_at, now()) - s.started_at))::integer + 30)
    group by d
  ) weekly;

  with valid_quizzes as (
    select occurred_at, (metadata->>'percentage')::numeric as percentage
    from public.learning_events
    where user_id = v_user_id and event_type = 'quiz_completed'
      and case when (metadata->>'percentage') ~ '^(100(\.0+)?|[0-9]{1,2}(\.[0-9]+)?)$'
        then (metadata->>'percentage')::numeric between 0 and 100 else false end
  )
  select jsonb_build_object(
    'completed', count(*),
    'bestPercent', max(percentage),
    'averagePercent', avg(percentage),
    'recentAveragePercent', (select avg(recent.percentage) from (select percentage from valid_quizzes order by occurred_at desc limit 5) recent)
  ) into v_quizzes
  from valid_quizzes;

  select jsonb_build_object(
    'uniqueQuestionsAttempted', count(distinct related_resource_id) filter (where event_type in ('question_attempted','question_answered') and module = 'qbank'),
    'correctAnswers', count(*) filter (where module = 'qbank' and (event_type = 'question_correct' or result is true)),
    'incorrectAnswers', count(*) filter (where module = 'qbank' and (event_type = 'question_incorrect' or result is false)),
    'completedPapers', (select count(*) from public.student_qbank_progress q where q.user_id = v_user_id and q.solved)
  ) into v_qbank
  from public.learning_events where user_id = v_user_id;

  select jsonb_build_object(
    'totalReviewed', count(*),
    'correctReviews', count(*) filter (where result is true or metadata->>'correct' = 'true'),
    'reviewDays30', count(distinct (occurred_at at time zone v_timezone)::date)
      filter (where occurred_at >= now() - interval '30 days'),
    'retentionEstimateAvailable', false
  ) into v_flashcards
  from public.learning_events
  where user_id = v_user_id and event_type = 'flashcard_reviewed';

  return jsonb_build_object(
    'timezone', v_timezone,
    'totalStudyMinutes', round(v_total_seconds / 60.0)::integer,
    'loggedStudySessions', v_sessions,
    'currentStreak', v_current,
    'longestStreak', v_longest,
    'todayStudyMinutes', coalesce((select (elem->>'minutes')::integer from jsonb_array_elements(v_daily) elem where elem->>'isToday' = 'true'), 0),
    'dailyStudyMinutes', v_daily,
    'quizzes', v_quizzes,
    'qbank', v_qbank,
    'flashcards', v_flashcards
  );
end;
$$;

revoke all on function public.nexora_get_my_progress_metrics(text) from public, anon;
grant execute on function public.nexora_get_my_progress_metrics(text) to authenticated;
