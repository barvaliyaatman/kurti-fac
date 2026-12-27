-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 7: Cutting Stock Read-Only View
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--                20261226180500_phase1_service_role_grants.sql
--                20261227053000_phase3_component_stock_allocation.sql
--                20261227064500_phase3_production_issue.sql
--
-- SCOPE (Phase 3 — Task 7 ONLY):
--   Provides a strictly read-only curated RPC `public.rpc_list_cutting_stock()`
--   returning ACTUAL available Neck PCS and Dupatta PCS at `CUTTING` from the
--   canonical `public.stock_balances` table (never calculated solely from
--   historical issue totals).
--
-- SECURITY:
--   - Authorized for active ADMIN, OWNER, and CUTTING_MASTER (read-only).
--   - Zero mutation capability. Zero auth UUIDs, txn IDs, or idempotency keys.
--   - `STABLE SECURITY DEFINER`, `SET search_path = ''`, least-privilege grants.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_list_cutting_stock()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT app_private.is_authenticated_active() THEN
    RAISE EXCEPTION 'Active authenticated account required to view Cutting Stock.'
      USING ERRCODE = '42501';
  END IF;

  WITH cutting_bal AS (
    SELECT
      sb.program_id,
      sb.program_color_id,
      COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'NECK'::public.stock_component), 0)::integer    AS neck_pcs,
      COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'DUPATTA'::public.stock_component), 0)::integer AS dupatta_pcs,
      MAX(sb.last_movement_at)                                                                                   AS last_movement_at
    FROM public.stock_balances AS sb
    WHERE sb.location = 'CUTTING'::public.stock_location
      AND sb.component IN ('NECK'::public.stock_component, 'DUPATTA'::public.stock_component)
    GROUP BY sb.program_id, sb.program_color_id
    HAVING COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'NECK'::public.stock_component), 0) > 0
        OR COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'DUPATTA'::public.stock_component), 0) > 0
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'program_id',       cb.program_id,
        'program_code',     p.program_code,
        'party_name',       p.party_name,
        'program_color_id', cb.program_color_id,
        'color_no',         pc.color_no,
        'color_name',       pc.color_name,
        'neck_pcs',         cb.neck_pcs,
        'dupatta_pcs',      cb.dupatta_pcs,
        'last_movement_at', cb.last_movement_at
      )
      ORDER BY p.program_code ASC, pc.color_name ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM cutting_bal AS cb
  JOIN public.programs AS p ON p.id = cb.program_id
  JOIN public.program_colors AS pc ON pc.id = cb.program_color_id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_cutting_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_cutting_stock() TO authenticated;
