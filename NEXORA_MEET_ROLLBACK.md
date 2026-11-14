# NEXORA MEET Stage 1 rollback

- Original branch: `codex/smart-board-guest-first`
- Original commit: `bb340c577c2625615e8a6d484eec783dd7cfad8f`
- Backup branch: `codex/backup-before-smart-board-stage1-20261114`
- Backup commit: `85e1fced25c6bea8b337a350b240a3fc164a8ae4`
- Stage 1 working branch: `codex/nexora-meet-stage1`
- Source archive: `C:\Users\Nasrullah Ahmed\Documents\nexo-backups\NEXORA-before-smart-board-stage1-2026-11-14.zip`
- Database backup: unavailable; [the read-only preflight note](supabase/backups/2026-11-14-whiteboard-schema-inspection.md) is metadata only, not a verified schema or data dump. No migration has been applied by this Stage 1 work.

## Restore the exact pre-Stage-1 project state

The backup branch is a commit containing the full tracked working state from before Stage 1. To inspect it, run `git switch codex/backup-before-smart-board-stage1-20261114`. To restore it as the working branch, switch to it and continue from backup commit `85e1fce`. The original branch and commit remain available as `codex/smart-board-guest-first` at `bb340c5`.

The ZIP is a source archive of the backup commit. It excludes ignored/generated content such as `.env`, `node_modules`, `dist`, caches, and runtime logs. `.env.example` is included.

## Database rollback

Do not apply or roll back a migration until a database owner has taken and verified an appropriate Supabase backup. Stage 1 database migrations, if any, are additive and must be reviewed and applied manually. For a migration with a companion rollback file, run that file only after confirming the migration was applied and after reviewing the rollback's exact effects. Never drop existing tables or user data as a rollback shortcut.
