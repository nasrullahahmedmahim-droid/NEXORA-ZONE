-- Rollback only the additive NALI objects introduced by this migration.
drop table if exists public.concept_relationships;
drop table if exists public.student_memory;
