-- Preserve the existing account-scoped learning event model while making its
-- evidence append-only. Users can still delete their events for privacy.
drop policy if exists learning_events_owner_all on public.learning_events;
drop policy if exists learning_events_owner_select on public.learning_events;
drop policy if exists learning_events_owner_insert on public.learning_events;
drop policy if exists learning_events_owner_delete on public.learning_events;

create policy learning_events_owner_select on public.learning_events
  for select to authenticated using (auth.uid() = user_id);
create policy learning_events_owner_insert on public.learning_events
  for insert to authenticated with check (auth.uid() = user_id);
create policy learning_events_owner_delete on public.learning_events
  for delete to authenticated using (auth.uid() = user_id);

revoke update on public.learning_events from authenticated;
grant select, insert, delete on public.learning_events to authenticated;
