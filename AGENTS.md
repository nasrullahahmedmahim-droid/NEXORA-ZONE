# NEXORA development rules

- Extend the existing application; do not replace the AI gateway, NALI, authentication, DIU identity, document pipeline, Google Drive storage direction, Workspace, or deployment setup.
- Read `TASK_STATE.md` and inspect `git status` before each prompt. Work on one numbered prompt at a time and inspect that prompt's relevant source and research.
- Keep changes additive and narrow. Preserve account ownership and Supabase RLS; never use a client-supplied user ID as the persisted owner.
- Do not add a database, queue, vector store, model gateway, or framework without a demonstrated need and compatibility review.
- Do not copy upstream code or assets until source, license, maintenance, and compatibility have been reviewed. Treat Reddit posts as anecdotal user evidence.
- Keep raw assessment evidence traceable and preserve attempts. Expensive or optional work must fail independently of tutoring and core workflows.
- Run the narrowest relevant tests first, then lint/build/regression checks appropriate to the changed surface. Report any integration/deployment check that could not be performed.
- Update `TASK_STATE.md` after each prompt with completed work, files, commands/results, known limitations, and the exact next prompt.
- Never stage, commit, deploy, publish, change account credentials, or delete user data unless directly requested.
