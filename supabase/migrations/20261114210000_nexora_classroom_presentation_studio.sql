-- Upgrade existing Live Classroom presentation state for the multi-mode studio.
-- RLS remains enabled; mutations continue through the authenticated API.
alter table public.nexora_classroom_presentations
  drop constraint if exists nexora_classroom_presentations_mode_check;
alter table public.nexora_classroom_presentations
  drop constraint if exists nexora_classroom_presentations_check;
update public.nexora_classroom_presentations set mode = 'meeting' where mode = 'none';
update public.nexora_classroom_presentations set mode = 'smartboard' where mode = 'board';
alter table public.nexora_classroom_presentations
  add constraint nexora_classroom_presentations_mode_check check (mode in ('meeting', 'smartboard', 'code', 'screen'));
alter table public.nexora_classroom_presentations
  add constraint nexora_classroom_presentations_smartboard_check check ((mode = 'smartboard' and board_id is not null) or mode <> 'smartboard');
alter table public.nexora_classroom_presentations
  add column if not exists code_state jsonb not null default '{"language":"python","source":"print(\"Hello, classroom!\")\\n","stdin":"","stdout":"","stderr":"","status":"READY","diagnostics":""}'::jsonb,
  add column if not exists code_version bigint not null default 0 check (code_version >= 0);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nexora_classroom_presentations_code_state_check' and conrelid = 'public.nexora_classroom_presentations'::regclass) then
    alter table public.nexora_classroom_presentations
      add constraint nexora_classroom_presentations_code_state_check check (jsonb_typeof(code_state) = 'object' and octet_length(code_state::text) <= 100000);
  end if;
end $$;

alter table public.nexora_classroom_members
  add column if not exists can_edit_code boolean not null default false;

notify pgrst, 'reload schema';
