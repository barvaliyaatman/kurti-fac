-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 4A: Add HANDWORK_PENDING Location
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261227060000_phase3_neck_dupatta_returns.sql
--
-- WHY SEPARATE FILE:
--   PostgreSQL forbids referencing a newly added enum value inside constraints,
--   defaults, or data changes within the same transaction that added it.
--   Committing this single statement first lets 20261227062000 safely use
--   'HANDWORK_PENDING'::public.stock_location.
-- =============================================================================

ALTER TYPE public.stock_location
  ADD VALUE IF NOT EXISTS 'HANDWORK_PENDING';
