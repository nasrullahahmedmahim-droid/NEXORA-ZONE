-- Add normalized, replayable learning-event fields without changing current RLS.
alter table public.learning_events
  add column if not exists event_version integer not null default 1 check (event_version > 0),
  add column if not exists source text,
  add column if not exists difficulty double precision check (difficulty is null or (difficulty >= 0 and difficulty <= 1)),
  add column if not exists result boolean,
  add column if not exists confidence double precision check (confidence is null or (confidence >= 0 and confidence <= 1)),
  add column if not exists idempotency_key text;

create unique index if not exists learning_events_user_idempotency_idx
  on public.learning_events(user_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists learning_events_pending_mastery_idx
  on public.learning_events(occurred_at, user_id, topic_id)
  where topic_id is not null;

-- Stores processing watermarks only, never the underlying question or student text.
create table if not exists public.nali_processed_learning_events (
  event_id text primary key references public.learning_events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  processed_at timestamptz not null default now()
);
alter table public.nali_processed_learning_events enable row level security;
revoke all on public.nali_processed_learning_events from anon, authenticated;
grant select, insert, update, delete on public.nali_processed_learning_events to service_role;

-- A correction keeps an account-scoped historical snapshot. Deleting a memory
-- cascades to its history so the user's delete action removes both current and old text.
create table if not exists public.student_memory_history (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.student_memory(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_type text not null,
  content text not null,
  confidence double precision not null,
  source_event_id text not null,
  recorded_at timestamptz not null default now()
);
create index if not exists student_memory_history_owner_time_idx
  on public.student_memory_history(user_id, recorded_at desc);
alter table public.student_memory_history enable row level security;
drop policy if exists student_memory_history_owner_all on public.student_memory_history;
create policy student_memory_history_owner_all on public.student_memory_history for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, delete on public.student_memory_history to authenticated;

create or replace function public.archive_student_memory_revision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.content is distinct from new.content
     or old.memory_type is distinct from new.memory_type
     or old.confidence is distinct from new.confidence then
    insert into public.student_memory_history(memory_id,user_id,memory_type,content,confidence,source_event_id)
    values (old.id,old.user_id,old.memory_type,old.content,old.confidence,old.source_event_id);
  end if;
  return new;
end;
$$;
revoke all on function public.archive_student_memory_revision() from public, anon, authenticated;
drop trigger if exists student_memory_archive_revision on public.student_memory;
create trigger student_memory_archive_revision
  before update on public.student_memory
  for each row execute function public.archive_student_memory_revision();

-- Service-role-only daily mastery update from actual verified events.
create or replace function public.process_nali_learning_events(p_limit integer default 1000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event record;
  v_inserted text;
  v_unique boolean;
  v_correct boolean;
  v_previous public.student_topic_mastery_states%rowtype;
  v_prior double precision;
  v_slip double precision;
  v_guess double precision;
  v_likelihood_known double precision;
  v_likelihood_unknown double precision;
  v_posterior double precision;
  v_probability double precision;
  v_evidence integer;
  v_unique_count integer;
  v_confidence double precision;
  v_classification text;
  v_topic_updates integer := 0;
  v_memory_updates integer := 0;
  v_events_processed integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'p_limit must be between 1 and 5000';
  end if;
  perform pg_advisory_xact_lock(hashtext('nali_learning_event_processor'));
  for v_event in
    select e.* from public.learning_events e
    where e.topic_id is not null
      and (e.event_type in ('question_correct','question_incorrect')
        or (e.event_type in ('question_answered','flashcard_reviewed','coding_test_result')
          and (e.result is not null or e.metadata->>'correct' in ('true','false'))))
      and not exists (select 1 from public.nali_processed_learning_events p where p.event_id=e.id)
    order by e.occurred_at, e.id
    limit p_limit
  loop
    insert into public.nali_processed_learning_events(event_id,user_id)
      values (v_event.id,v_event.user_id)
      on conflict (event_id) do nothing returning event_id into v_inserted;
    if v_inserted is null then continue; end if;
    v_events_processed := v_events_processed + 1;
    v_correct := case
      when v_event.result is not null then v_event.result
      when v_event.event_type='question_correct' then true
      when v_event.event_type='question_incorrect' then false
      else coalesce(v_event.metadata->>'correct'='true',false)
    end;
    select * into v_previous from public.student_topic_mastery_states
      where user_id=v_event.user_id and topic_id=v_event.topic_id for update;
    v_prior := case when found then
      greatest(0,least(1,v_previous.probability * power(0.99,greatest(0,extract(epoch from (v_event.occurred_at-v_previous.updated_at))/86400))))
      else 0.2 end;
    v_slip := greatest(0,least(0.49,0.1*(1+0.5*(coalesce(v_event.difficulty,0.5)-0.5))));
    v_guess := greatest(0,least(0.49,0.2*(1-0.5*(coalesce(v_event.difficulty,0.5)-0.5))));
    v_likelihood_known := case when v_correct then 1-v_slip else v_slip end;
    v_likelihood_unknown := case when v_correct then v_guess else 1-v_guess end;
    v_posterior := (v_prior*v_likelihood_known) / nullif(v_prior*v_likelihood_known+(1-v_prior)*v_likelihood_unknown,0);
    v_probability := greatest(0,least(1,coalesce(v_posterior,v_prior)+(1-coalesce(v_posterior,v_prior))*0.15));
    v_evidence := case when found then v_previous.evidence_count else 0 end;
    v_unique_count := case when found then v_previous.unique_question_count else 0 end;
    v_unique := not exists (
      select 1 from public.learning_events prior
      where prior.user_id=v_event.user_id and prior.topic_id=v_event.topic_id
        and prior.related_resource_id is not distinct from v_event.related_resource_id
        and prior.id<>v_event.id
        and (prior.occurred_at,prior.id)<(v_event.occurred_at,v_event.id)
        and prior.id in (select pe.event_id from public.nali_processed_learning_events pe)
        and v_event.related_resource_id is not null
    );
    v_evidence := v_evidence + 1;
    v_unique_count := v_unique_count + case when v_unique then 1 else 0 end;
    v_confidence := 1-exp(-v_unique_count::double precision/5);
    v_classification := case when v_unique_count<5 then 'insufficient-evidence'
      when v_probability<0.4 then 'weak' when v_probability<0.6 then 'developing'
      when v_probability<0.8 then 'proficient' when v_probability<0.95 then 'strong' else 'mastered' end;
    insert into public.student_topic_mastery_states(user_id,topic_id,course_id,probability,evidence_count,unique_question_count,confidence,classification,updated_at)
    values(v_event.user_id,v_event.topic_id,v_event.course_id,v_probability,v_evidence,v_unique_count,v_confidence,v_classification,v_event.occurred_at)
    on conflict(user_id,topic_id) do update set course_id=coalesce(excluded.course_id,student_topic_mastery_states.course_id),
      probability=excluded.probability,evidence_count=excluded.evidence_count,unique_question_count=excluded.unique_question_count,
      confidence=excluded.confidence,classification=excluded.classification,updated_at=excluded.updated_at;
    v_topic_updates := v_topic_updates + 1;
    if v_unique_count>=3 and v_probability<0.6 then
      insert into public.student_recommendations(id,user_id,course_id,topic_id,title,explanation,priority_score,evidence,status)
      values('nali_revision_'||md5(v_event.user_id::text||':'||v_event.topic_id),v_event.user_id,v_event.course_id,v_event.topic_id,
        'Review '||left(v_event.topic_id,120),'Recent verified practice suggests this topic may benefit from focused revision.',
        greatest(0,least(1,(1-v_probability)*0.65+v_confidence*0.15)),
        jsonb_build_object('verifiedEvidenceCount',v_evidence,'uniqueEvidenceCount',v_unique_count,'mastery',v_probability),'pending')
      on conflict(id) do update set course_id=excluded.course_id,explanation=excluded.explanation,priority_score=excluded.priority_score,
        evidence=excluded.evidence,updated_at=now(),status=case when student_recommendations.status='pending' then 'pending' else student_recommendations.status end;
    end if;
  end loop;
  insert into public.student_memory(user_id,memory_type,content,source_event_id,confidence,course_id,topic_id,importance,updated_at)
  select e.user_id,'temporal',
    format('Recent verified practice recorded %s correct and %s incorrect outcomes across %s unique question or exercise IDs. This is an evidence summary, not a judgment.',
      count(*) filter (where e.result is true or e.event_type='question_correct' or e.metadata->>'correct'='true'),
      count(*) filter (where e.result is false or e.event_type='question_incorrect' or e.metadata->>'correct'='false'),
      count(distinct coalesce(e.related_resource_id,e.id))),
    'nali-temporal:'||e.topic_id,
    greatest(0,least(1,1-exp(-count(*)::double precision/5))),
    max(e.course_id),e.topic_id,0.75,now()
  from public.learning_events e
  join public.nali_processed_learning_events p on p.event_id=e.id
  where e.topic_id is not null and e.occurred_at>=now()-interval '90 days'
  group by e.user_id,e.topic_id
  having count(*)>=3
  on conflict(user_id,source_event_id) do update set content=excluded.content,confidence=excluded.confidence,
    course_id=excluded.course_id,topic_id=excluded.topic_id,importance=excluded.importance,updated_at=excluded.updated_at;
  get diagnostics v_memory_updates = row_count;
  return jsonb_build_object('processedEvents',v_events_processed,'masteryUpdates',v_topic_updates,'temporalMemoriesUpdated',v_memory_updates);
end;
$$;
revoke all on function public.process_nali_learning_events(integer) from public, anon, authenticated;
grant execute on function public.process_nali_learning_events(integer) to service_role;
