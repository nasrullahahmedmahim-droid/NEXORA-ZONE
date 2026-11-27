-- Repair classrooms whose starter source contains a literal backslash-n.
-- The JSON value stores a real newline, so Python can parse and run the sample.
update public.nexora_classroom_presentations
set code_state = jsonb_set(
  jsonb_set(
    jsonb_set(
      code_state,
      '{source}',
      '"print(\"Hello, classroom!\")\n"'::jsonb
    ),
    '{status}',
    '"READY"'::jsonb
  ),
  '{diagnostics}',
  '""'::jsonb
),
code_version = code_version + 1,
updated_at = now()
where code_state->>'language' = 'python'
  and code_state->>'source' = 'print("Hello, classroom!")\n'
;
