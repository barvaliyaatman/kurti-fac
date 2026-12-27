-- =============================================================================
-- Kurti Factory Management App — Phase 3: Design Soft-Delete & Recycle Bin
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261227051500_phase3_neck_dupatta_issues.sql
--                20261227062000_phase3_neck_pcs_and_handwork.sql
--                20261227064500_phase3_production_issue.sql
--
-- SCOPE:
--   - Reuses existing `public.programs` Recycle Bin columns:
--       `deleted_at`, `deleted_by`, `delete_reason`
--   - Reuses existing `public.audit_action` enum values:
--       `'SOFT_DELETE'`, `'RESTORE'`
--   - Admin-only soft delete (`rpc_soft_delete_program`):
--       * Strictly blocks deletion if ANY linked Fabric receipt, stock ledger
--         movement, positive stock balance, Neck/Dupatta issue, Handwork issue,
--         or Production issue exists — explaining the exact reason.
--       * Never cascade-deletes Colors, Fabric receipts, stock ledger,
--         transfers, or audit logs.
--   - Admin-only Recycle Bin list (`rpc_list_deleted_programs`) and restore
--     (`rpc_restore_program`).
--   - NO permanent delete RPC is provided here.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Admin-Only RPC: Soft-Delete a Mistaken Design Safely
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_soft_delete_program(
  p_program_id uuid,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program        public.programs%ROWTYPE;
  v_receipt_count  integer := 0;
  v_ledger_count   integer := 0;
  v_balance_count  integer := 0;
  v_nd_issue_count integer := 0;
  v_hw_issue_count integer := 0;
  v_prod_count     integer := 0;
  v_blockers       text[] := ARRAY[]::text[];
  v_clean_reason   text;
  v_updated        public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can delete Designs.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Design ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_program.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Design "%" is already in the Recycle Bin.', v_program.program_code
      USING ERRCODE = '22023';
  END IF;

  -- Safety checks: never allow deleting a Design that has linked stock or operations.
  SELECT pg_catalog.count(*)::integer INTO v_receipt_count
  FROM public.fabric_receipts AS fr
  WHERE fr.program_id = p_program_id;
  IF v_receipt_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_receipt_count || ' fabric receipt(s)');
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_ledger_count
  FROM public.stock_ledger AS sl
  WHERE sl.program_id = p_program_id;
  IF v_ledger_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_ledger_count || ' stock ledger movement(s)');
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_balance_count
  FROM public.stock_balances AS sb
  WHERE sb.program_id = p_program_id
    AND (sb.balance_meter > 0 OR sb.balance_pcs > 0);
  IF v_balance_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_balance_count || ' active stock balance bucket(s)');
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_nd_issue_count
  FROM public.neck_dupatta_issues AS ndi
  WHERE ndi.program_id = p_program_id;
  IF v_nd_issue_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_nd_issue_count || ' Neck/Dupatta issue(s)');
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_hw_issue_count
  FROM public.handwork_issues AS hwi
  WHERE hwi.program_id = p_program_id;
  IF v_hw_issue_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_hw_issue_count || ' Handwork issue(s)');
  END IF;

  SELECT pg_catalog.count(*)::integer INTO v_prod_count
  FROM public.production_issues AS pi
  WHERE pi.program_id = p_program_id;
  IF v_prod_count > 0 THEN
    v_blockers := pg_catalog.array_append(v_blockers, v_prod_count || ' Production issue(s)');
  END IF;

  IF pg_catalog.cardinality(v_blockers) > 0 THEN
    RAISE EXCEPTION 'Cannot delete Design "%" because it has linked historical/active records: %. Stock and ledger history must be preserved.',
      v_program.program_code,
      pg_catalog.array_to_string(v_blockers, ', ')
      USING ERRCODE = '23503';
  END IF;

  v_clean_reason := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Moved mistaken Design to Recycle Bin'
  );

  -- Soft-delete ONLY the programs row (never cascade-delete Colors or immutable history).
  UPDATE public.programs
  SET
    deleted_at    = pg_catalog.now(),
    deleted_by    = auth.uid(),
    delete_reason = v_clean_reason
  WHERE id = p_program_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_updated.id::text,
    'SOFT_DELETE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_code', v_program.program_code,
      'party_name',   v_program.party_name,
      'status',       v_program.status,
      'deleted_at',   NULL
    ),
    pg_catalog.jsonb_build_object(
      'program_code',  v_updated.program_code,
      'deleted_at',    v_updated.deleted_at,
      'delete_reason', v_updated.delete_reason
    ),
    v_clean_reason,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Admin-Only RPC: List Soft-Deleted Designs (Recycle Bin)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_deleted_programs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can view the Recycle Bin.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',             p.id,
        'program_code',   p.program_code,
        'base_design_no', p.base_design_no,
        'party_name',     p.party_name,
        'program_date',   p.program_date,
        'status',         p.status,
        'notes',          p.notes,
        'deleted_at',     p.deleted_at,
        'deleted_by',     p.deleted_by,
        'delete_reason',  p.delete_reason
      )
      ORDER BY p.deleted_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.programs AS p
  WHERE p.deleted_at IS NOT NULL;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Admin-Only RPC: Restore a Soft-Deleted Design from Recycle Bin
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_restore_program(
  p_program_id uuid,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program      public.programs%ROWTYPE;
  v_updated      public.programs%ROWTYPE;
  v_clean_reason text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can restore Designs.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Design ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_program.deleted_at IS NULL THEN
    RAISE EXCEPTION 'Design "%" is already active.', v_program.program_code
      USING ERRCODE = '22023';
  END IF;

  v_clean_reason := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Restored Design from Recycle Bin'
  );

  UPDATE public.programs
  SET
    deleted_at    = NULL,
    deleted_by    = NULL,
    delete_reason = NULL
  WHERE id = p_program_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_updated.id::text,
    'RESTORE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_code',  v_program.program_code,
      'deleted_at',    v_program.deleted_at,
      'delete_reason', v_program.delete_reason
    ),
    pg_catalog.jsonb_build_object(
      'program_code', v_updated.program_code,
      'deleted_at',   NULL
    ),
    v_clean_reason,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Least-Privilege Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_soft_delete_program(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_soft_delete_program(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_deleted_programs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_deleted_programs() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_restore_program(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_restore_program(uuid, text) TO authenticated;
