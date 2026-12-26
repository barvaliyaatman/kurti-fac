-- =============================================================================
-- Kurti Factory Management App — Phase 1 service_role Least-Privilege Grants
-- =============================================================================
-- TARGET DB:     Supabase PostgreSQL 15+ (verified target: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--
-- ROOT CAUSE:
--   Under Supabase Cloud's `auto_expose_new_tables = false` default, new tables
--   and views created in `public` receive ZERO grants for `service_role` unless
--   explicitly granted. This caused HTTP 403 Forbidden on:
--     - scripts/bootstrap-admin.ps1 (one-time bootstrap ADMIN + audit row)
--     - admin-create-user Edge Function (live ADMIN & duplicate mobile checks)
--     - admin-reset-password Edge Function (live ADMIN & target lookup + audit row)
--
-- SECURITY:
--   - Grants strictly MINIMUM privileges to server-side `service_role` ONLY.
--   - Does NOT grant DELETE or TRUNCATE on any table.
--   - Does NOT grant INSERT/UPDATE on public.stock_balances (trigger-only).
--   - Does NOT change any privilege for PUBLIC, anon, or authenticated.
--   - Does NOT weaken RLS, immutability triggers, or column guards.
-- =============================================================================

GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO service_role;
GRANT SELECT, INSERT         ON TABLE public.audit_logs TO service_role;
GRANT SELECT, INSERT         ON TABLE public.ledger_transactions TO service_role;
GRANT SELECT, INSERT         ON TABLE public.stock_ledger TO service_role;
GRANT SELECT                 ON TABLE public.stock_balances TO service_role;
GRANT SELECT                 ON TABLE public.v_stock_balances TO service_role;
