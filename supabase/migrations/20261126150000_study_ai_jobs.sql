-- Persistent, user-owned generation jobs for Study AI.
-- Payloads/results contain private learning content and are readable only by their owner.
create table if not exists public.study_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  module text not null check (module in ('notes','flashcards','exam','mistake_drill')),
  operation_type text not null,
  idempotency_key text not null,
  document_ids uuid[] not null default '{}',
  input_data jsonb not null,
  result_data jsonb,
  status text not null default 'queued' check (status in ('queued','running','completed','failed','cancelled')),
  stage text not null default 'queued',
  progress integer not null default 0 check (progress between 0 and 100),
  retry_count integer not null default 0,
  error_detail text,
  provider text,
  lease_owner text,
  lease_expires_at timestamptz,
  cancel_requested boolean not null default false,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists study_ai_jobs_owner_recent_idx
  on public.study_ai_jobs(user_id, created_at desc);
create index if not exists study_ai_jobs_queue_lease_idx
  on public.study_ai_jobs(status, lease_expires_at, created_at)
  where status in ('queued','running');
create index if not exists study_ai_jobs_owner_active_idx
  on public.study_ai_jobs(user_id, updated_at desc)
  where status in ('queued','running');

alter table public.study_ai_jobs enable row level security;
revoke all on public.study_ai_jobs from anon, authenticated;
grant select on public.study_ai_jobs to authenticated;
drop policy if exists study_ai_jobs_owner_read on public.study_ai_jobs;
create policy study_ai_jobs_owner_read on public.study_ai_jobs
  for select to authenticated using (auth.uid() = user_id);

-- A lease lets another server process recover a job after a worker disappears.
create or replace function public.claim_study_ai_job(p_job_id uuid, p_worker_id text)
returns setof public.study_ai_jobs
language sql security definer set search_path = public as $$
  update public.study_ai_jobs
     set status = 'running',
         stage = case when stage = 'queued' then 'preparing' else stage end,
         started_at = coalesce(started_at, now()),
         updated_at = now(),
         lease_owner = p_worker_id,
         lease_expires_at = now() + interval '90 seconds'
   where id = p_job_id
     and not cancel_requested
     and (status = 'queued' or (status = 'running' and lease_expires_at < now()))
  returning *;
$$;
revoke all on function public.claim_study_ai_job(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_study_ai_job(uuid, text) to service_role;

notify pgrst, 'reload schema';
