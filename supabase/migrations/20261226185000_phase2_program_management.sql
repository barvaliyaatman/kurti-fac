-- =============================================================================
-- Kurti Factory Management App — Phase 2 Task 2: Program Management RPC
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--                20261226180500_phase1_service_role_grants.sql
--                20261226183000_phase2_fabric_entry_pending_stock.sql
--
-- SCOPE:
--   - Reuses the existing `public.programs` table (NO duplicate Program table).
--   - Adds Admin-only `public.rpc_update_program(...)` with row locking,
--     normalized uniqueness preservation (`2005`, `2005-2`, `2005-3` stay
--     strictly separate), and immutable `public.audit_logs` tracking capturing
--     both `old_value` and `new_value`.
--   - Existing RLS policies, `uq_programs_code_normalized`, and least-privilege
--     grants remain intact.
--   - Does NOT execute SQL against live Supabase.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_update_program(
  p_program_id   uuid,
  p_program_code text,
  p_party_name   text DEFAULT NULL,
  p_program_date date DEFAULT NULL,
  p_notes        text DEFAULT NULL,
  p_status       text DEFAULT NULL,
  p_reason       text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing   public.programs%ROWTYPE;
  v_updated    public.programs%ROWTYPE;
  v_code       text;
  v_party      text;
  v_notes      text;
  v_status     text;
  v_audit_note text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can update Programs.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Program ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT p.*
    INTO v_existing
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program not found.' USING ERRCODE = 'P0002';
  END IF;

  v_code := pg_catalog.btrim(COALESCE(p_program_code, ''));
  IF v_code = '' THEN
    RAISE EXCEPTION 'Program number is required.' USING ERRCODE = '22023';
  END IF;

  v_party  := NULLIF(pg_catalog.btrim(COALESCE(p_party_name, '')), '');
  v_notes  := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');
  v_status := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_status, '')), ''), v_existing.status);

  IF v_status NOT IN ('ACTIVE', 'CLOSED') THEN
    RAISE EXCEPTION 'Program status must be ACTIVE or CLOSED.' USING ERRCODE = '22023';
  END IF;

  -- Preserve base_design_no, created_by, created_at, and linked fabric_receipts.
  UPDATE public.programs
  SET
    program_code = v_code,
    party_name   = v_party,
    program_date = COALESCE(p_program_date, v_existing.program_date),
    notes        = v_notes,
    status       = v_status
  WHERE id = v_existing.id
  RETURNING * INTO v_updated;

  v_audit_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Admin updated Program details'
  );

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_code', v_existing.program_code,
      'party_name',   v_existing.party_name,
      'program_date', v_existing.program_date,
      'notes',        v_existing.notes,
      'status',       v_existing.status
    ),
    pg_catalog.jsonb_build_object(
      'program_code', v_updated.program_code,
      'party_name',   v_updated.party_name,
      'program_date', v_updated.program_date,
      'notes',        v_updated.notes,
      'status',       v_updated.status
    ),
    v_audit_note,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_program(uuid, text, text, date, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_program(uuid, text, text, date, text, text, text)
  TO authenticated;
