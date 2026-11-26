-- Privacy-minimized NALI operations reports. The job aggregates event types;
-- it never returns or persists student IDs, evidence, messages, or metadata.
create table if not exists public.nali_quality_reports (
  id uuid primary key default gen_random_uuid(),
  period text not null check (period in ('daily', 'weekly')),
  window_start timestamptz not null,
  window_end timestamptz not null,
  event_counts jsonb not null default '{}'::jsonb,
  job_result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (period, window_start)
);
alter table public.nali_quality_reports enable row level security;
revoke all on public.nali_quality_reports from anon, authenticated;
grant select, insert on public.nali_quality_reports to service_role;

create or replace function public.run_nali_quality_job(p_period text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_end timestamptz := date_trunc('hour', now());
  v_start timestamptz;
  v_counts jsonb;
  v_job_result jsonb := '{}'::jsonb;
begin
  if p_period is null or p_period not in ('daily', 'weekly') then
    raise exception 'p_period must be daily or weekly';
  end if;
  if p_period = 'daily' then
    v_job_result := public.process_nali_learning_events(1000);
  end if;
  v_start := v_end - case when p_period = 'daily' then interval '24 hours' else interval '7 days' end;
  select coalesce(jsonb_object_agg(event_type, event_count), '{}'::jsonb)
    into v_counts
    from (
      select event_type, count(*)::integer as event_count
      from public.learning_events
      where occurred_at >= v_start and occurred_at < v_end
      group by event_type
      having count(*) >= 3
      union all
      select 'answer_feedback_unhelpful', count(*)::integer
      from public.learning_events
      where occurred_at >= v_start and occurred_at < v_end
        and event_type = 'answer_feedback' and metadata ->> 'helpful' = 'false'
      having count(*) >= 3
    ) counts;
  insert into public.nali_quality_reports(period, window_start, window_end, event_counts,job_result)
    values (p_period, v_start, v_end, v_counts,v_job_result)
    on conflict (period, window_start) do update
      set window_end = excluded.window_end, event_counts = excluded.event_counts,job_result=excluded.job_result;
  return jsonb_build_object('period', p_period, 'windowStart', v_start, 'windowEnd', v_end, 'eventCounts', v_counts,'jobResult',v_job_result);
end;
$$;
revoke all on function public.run_nali_quality_job(text) from public, anon, authenticated;
grant execute on function public.run_nali_quality_job(text) to service_role;
