create table if not exists public.coding_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  language text not null check (language in ('c', 'cpp', 'python')),
  source_code text not null default '',
  stdin text not null default '',
  test_cases jsonb not null default '[]'::jsonb check (jsonb_typeof(test_cases) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index if not exists coding_projects_user_updated_idx on public.coding_projects (user_id, updated_at desc);

create table if not exists public.coding_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid,
  language text not null check (language in ('c', 'cpp', 'python')),
  status text not null check (status in ('COMPLETED', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'TIMEOUT', 'MEMORY_LIMIT', 'CANCELLED', 'UNAVAILABLE')),
  stdout text not null default '',
  stderr text not null default '',
  diagnostics text not null default '',
  provider text not null,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  exit_code integer,
  created_at timestamptz not null default now(),
  constraint coding_submissions_project_owner_fk foreign key (project_id, user_id)
    references public.coding_projects(id, user_id) on delete cascade
);

create index if not exists coding_submissions_user_created_idx on public.coding_submissions (user_id, created_at desc);
create index if not exists coding_submissions_project_created_idx on public.coding_submissions (project_id, created_at desc);

alter table public.coding_projects enable row level security;
alter table public.coding_submissions enable row level security;

drop policy if exists "Students read their coding projects" on public.coding_projects;
create policy "Students read their coding projects" on public.coding_projects for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students create their coding projects" on public.coding_projects;
create policy "Students create their coding projects" on public.coding_projects for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Students update their coding projects" on public.coding_projects;
create policy "Students update their coding projects" on public.coding_projects for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Students delete their coding projects" on public.coding_projects;
create policy "Students delete their coding projects" on public.coding_projects for delete to authenticated using (auth.uid() = user_id);

drop policy if exists "Students read their coding submissions" on public.coding_submissions;
create policy "Students read their coding submissions" on public.coding_submissions for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Students create their coding submissions" on public.coding_submissions;
create policy "Students create their coding submissions" on public.coding_submissions for insert to authenticated with check (
  auth.uid() = user_id and (project_id is null or exists (
    select 1 from public.coding_projects p where p.id = project_id and p.user_id = auth.uid()
  ))
);
drop policy if exists "Students delete their coding submissions" on public.coding_submissions;
create policy "Students delete their coding submissions" on public.coding_submissions for delete to authenticated using (auth.uid() = user_id);

revoke all on public.coding_projects, public.coding_submissions from anon;
grant select, insert, update, delete on public.coding_projects, public.coding_submissions to authenticated;

create or replace function public.prune_coding_submissions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.coding_submissions where user_id = new.user_id and created_at < now() - interval '30 days';
  delete from public.coding_submissions where user_id = new.user_id and id in (
    select id from public.coding_submissions where user_id = new.user_id
    order by created_at desc offset 100
  );
  return new;
end;
$$;

drop trigger if exists coding_submissions_prune_after_insert on public.coding_submissions;
create trigger coding_submissions_prune_after_insert after insert on public.coding_submissions
for each row execute function public.prune_coding_submissions();
