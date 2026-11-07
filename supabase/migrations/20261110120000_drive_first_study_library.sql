-- Searchable study-material references and resumable upload metadata only.
-- Full generated content remains in the student's Google Drive.
create table if not exists public.study_materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  title text not null,
  subject text,
  category text not null,
  description text not null default '',
  mime_type text not null,
  file_name text not null,
  drive_file_id text,
  drive_web_view_link text,
  content_size bigint,
  content_hash text,
  status text not null check (status in ('queued','uploading','saved','history_only','failed','disconnected')),
  history_only_requested boolean not null default false,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists study_materials_user_created_idx on public.study_materials(user_id, created_at desc);
create index if not exists study_materials_user_category_idx on public.study_materials(user_id, category, created_at desc);
alter table public.study_materials enable row level security;
drop policy if exists study_materials_owner_read on public.study_materials;
create policy study_materials_owner_read on public.study_materials for select using (auth.uid() = user_id);

-- No content or OAuth/session bearer data is kept here. This is the durable job/status record.
create table if not exists public.study_storage_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  material_id uuid not null references public.study_materials(id) on delete cascade,
  status text not null check (status in ('queued','uploading','saved','history_only','failed','disconnected')),
  attempts integer not null default 0,
  session_url_encrypted text,
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, material_id)
);
create index if not exists study_storage_jobs_pending_idx on public.study_storage_jobs(status, updated_at);
alter table public.study_storage_jobs enable row level security;

-- Atomically claim an upload for one request. A crashed request becomes reclaimable
-- after the lease; refreshed leases are written as resumable chunks are acknowledged.
create or replace function public.claim_study_storage_job(p_user_id uuid, p_material_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare claimed boolean := false;
begin
  update public.study_storage_jobs
     set status = 'uploading', locked_until = now() + interval '10 minutes', updated_at = now()
   where user_id = p_user_id and material_id = p_material_id
     and (locked_until is null or locked_until < now())
     and status not in ('saved','history_only')
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;
revoke all on function public.claim_study_storage_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_study_storage_job(uuid, uuid) to service_role;
