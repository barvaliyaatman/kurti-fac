-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 3: Embroidery & Khatli Returns
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--                20261226180500_phase1_service_role_grants.sql
--                20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261226185000_phase2_program_management.sql
--                20261227043500_phase2_program_colors.sql
--                20261227044200_phase2_individual_roll_meters.sql
--                20261227045000_phase2_godown_stock_management.sql
--                20261227051500_phase3_neck_dupatta_issues.sql
--                20261227053000_phase3_component_stock_allocation.sql
--
-- SCOPE (Phase 3 — Task 3 ONLY):
--   Implements partial and full Returns for Neck and Dupatta material issued
--   from Godown to Embroidery or Khatli. Reuses the EXISTING canonical stock
--   ledger (`public.ledger_transactions`, `public.stock_ledger`,
--   `public.stock_balances`). Zero second balance system.
--
-- BUSINESS RULES ENFORCED AT DATABASE LEVEL:
--   1. NECK issued to EMBROIDERY returns from EMBROIDERY_PENDING -> GODOWN (NECK).
--   2. NECK issued to KHATLI     returns from KHATLI_PENDING     -> GODOWN (NECK).
--   3. DUPATTA issued to EMBROIDERY returns from EMBROIDERY_PENDING -> GODOWN (DUPATTA).
--   4. Cross-destination returns are strictly rejected.
--   5. Returned meters NEVER go into GENERAL stock.
--   6. Supports multiple partial returns per issue (`SUM(returns) <= issued`).
--   7. Parent issue row locked `FOR UPDATE` to serialize concurrent partial
--      returns and prevent over-return under concurrency.
--   8. Zero-sum atomic ledger transfer (V-06):
--        Leg 1: -meter_qty from EMBROIDERY_PENDING | KHATLI_PENDING (component = NECK | DUPATTA)
--        Leg 2: +meter_qty into GODOWN (component = NECK | DUPATTA)
--   9. Idempotency: UNIQUE `idempotency_key` prevents duplicate returns.
--  10. Immutable history: blocks UPDATE, DELETE, and TRUNCATE.
--  11. No physical Roll Number fields.
--
-- DOC NOTE (tracked in task report):
--   Implements meter-based partial returns explicitly requested for Phase 3
--   Task 3 (vs. earlier general date-only return note in Docs/PRD.md).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Immutable Neck & Dupatta Return Table
-- -----------------------------------------------------------------------------
CREATE TABLE public.neck_dupatta_returns (
  id                   uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id             uuid                  NOT NULL
                         REFERENCES public.neck_dupatta_issues (id) ON DELETE RESTRICT,
  transaction_id       uuid                  NOT NULL UNIQUE
                         REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id           uuid                  NOT NULL
                         REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id     uuid                  NOT NULL,
  fabric_type          text                  NOT NULL,
  fabric_type_key      text                  GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  material_type        text                  NOT NULL,
  source_destination   text                  NOT NULL,
  source_location      public.stock_location NOT NULL,
  destination_location public.stock_location NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  return_date          date                  NOT NULL,
  meter_qty            numeric(12,3)         NOT NULL,
  remarks              text,
  idempotency_key      uuid,
  created_by           uuid                  NOT NULL
                         REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at           timestamptz           NOT NULL DEFAULT now(),

  CONSTRAINT fk_neck_dupatta_returns_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT neck_dupatta_returns_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT neck_dupatta_returns_material_check
    CHECK (material_type IN ('NECK', 'DUPATTA')),
  CONSTRAINT neck_dupatta_returns_destination_check
    CHECK (source_destination IN ('EMBROIDERY', 'KHATLI')),
  CONSTRAINT neck_dupatta_returns_destination_rule
    CHECK (
      (material_type = 'DUPATTA' AND source_destination = 'EMBROIDERY')
      OR
      (material_type = 'NECK' AND source_destination IN ('EMBROIDERY', 'KHATLI'))
    ),
  CONSTRAINT neck_dupatta_returns_source_loc_rule
    CHECK (
      (source_destination = 'EMBROIDERY' AND source_location = 'EMBROIDERY_PENDING'::public.stock_location)
      OR
      (source_destination = 'KHATLI' AND source_location = 'KHATLI_PENDING'::public.stock_location)
    ),
  CONSTRAINT neck_dupatta_returns_dest_loc_godown
    CHECK (destination_location = 'GODOWN'::public.stock_location),
  CONSTRAINT neck_dupatta_returns_meter_positive
    CHECK (meter_qty > 0)
);

CREATE UNIQUE INDEX uq_neck_dupatta_returns_idempotency_key
  ON public.neck_dupatta_returns (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_neck_dupatta_returns_issue_date
  ON public.neck_dupatta_returns (issue_id, return_date DESC, created_at DESC);

CREATE INDEX idx_neck_dupatta_returns_material_date
  ON public.neck_dupatta_returns (material_type, return_date DESC, created_at DESC);

CREATE INDEX idx_neck_dupatta_returns_program_color
  ON public.neck_dupatta_returns (program_id, program_color_id, material_type, return_date DESC);

CREATE INDEX idx_neck_dupatta_returns_destination
  ON public.neck_dupatta_returns (source_destination, return_date DESC);

CREATE TRIGGER trg_neck_dupatta_returns_immutable_row
  BEFORE UPDATE OR DELETE ON public.neck_dupatta_returns
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_neck_dupatta_returns_immutable_truncate
  BEFORE TRUNCATE ON public.neck_dupatta_returns
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 2. Admin-Only RPC: Record Partial or Full Return into Godown Component Stock
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_neck_dupatta_return(
  p_issue_id           uuid,
  p_return_date        date,
  p_meter_qty          numeric(12,3),
  p_remarks            text DEFAULT NULL,
  p_source_destination text DEFAULT NULL,
  p_idempotency_key    uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_issue          public.neck_dupatta_issues%ROWTYPE;
  v_program        public.programs%ROWTYPE;
  v_color          public.program_colors%ROWTYPE;
  v_pending_bal    public.stock_balances%ROWTYPE;
  v_existing       public.neck_dupatta_returns%ROWTYPE;
  v_created        public.neck_dupatta_returns%ROWTYPE;
  v_req_dest       text;
  v_remarks        text;
  v_meter_qty      numeric(12,3);
  v_returned_prev  numeric(12,3);
  v_outstanding    numeric(12,3);
  v_returned_after numeric(12,3);
  v_out_after      numeric(12,3);
  v_status         text;
  v_source_loc     public.stock_location;
  v_movement_type  text;
  v_component      public.stock_component;
  v_return_id      uuid;
  v_txn_id         uuid;
  v_reason         text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can record Embroidery or Khatli returns.'
      USING ERRCODE = '42501';
  END IF;

  IF p_issue_id IS NULL THEN
    RAISE EXCEPTION 'Issue record is required.' USING ERRCODE = '22023';
  END IF;
  IF p_return_date IS NULL THEN
    RAISE EXCEPTION 'Return date is required.' USING ERRCODE = '22023';
  END IF;
  v_meter_qty := p_meter_qty;
  IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
    RAISE EXCEPTION 'Returned meter quantity must be greater than 0.' USING ERRCODE = '22023';
  END IF;

  v_remarks  := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_req_dest := NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_source_destination, ''))), '');

  -- Idempotency guard: prevent duplicate returns on retry / offline replay
  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.* INTO v_existing
    FROM public.neck_dupatta_returns AS r
    WHERE r.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.issue_id = p_issue_id
         AND v_existing.return_date = p_return_date
         AND v_existing.meter_qty = v_meter_qty
         AND (v_req_dest IS NULL OR v_existing.source_destination = v_req_dest) THEN
        SELECT i.* INTO v_issue FROM public.neck_dupatta_issues AS i WHERE i.id = v_existing.issue_id;
        SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_existing.program_id;
        SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_existing.program_color_id;
        SELECT COALESCE(pg_catalog.sum(r2.meter_qty), 0)
          INTO v_returned_after
        FROM public.neck_dupatta_returns AS r2
        WHERE r2.issue_id = v_existing.issue_id;
        v_out_after := GREATEST(v_issue.meter_qty - v_returned_after, 0);
        v_status := CASE
          WHEN v_returned_after <= 0 THEN 'PENDING'
          WHEN v_out_after <= 0 THEN 'FULLY_RETURNED'
          ELSE 'PARTIALLY_RETURNED'
        END;

        RETURN pg_catalog.jsonb_build_object(
          'id', v_existing.id,
          'issue_id', v_existing.issue_id,
          'program_id', v_existing.program_id,
          'program_code', v_program.program_code,
          'party_name', v_program.party_name,
          'program_color_id', v_existing.program_color_id,
          'color_no', v_color.color_no,
          'color_name', v_color.color_name,
          'fabric_type', v_existing.fabric_type,
          'material_type', v_existing.material_type,
          'source_destination', v_existing.source_destination,
          'source_location', v_existing.source_location,
          'destination_location', v_existing.destination_location,
          'issue_date', v_issue.issue_date,
          'issued_meter_qty', v_issue.meter_qty,
          'return_date', v_existing.return_date,
          'meter_qty', v_existing.meter_qty,
          'total_returned_meters', v_returned_after,
          'outstanding_meters', v_out_after,
          'return_status', v_status,
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different return payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- Lock parent issue row FOR UPDATE to serialize concurrent partial returns
  -- and strictly enforce SUM(returns) <= issued_meter_qty.
  SELECT i.* INTO v_issue
  FROM public.neck_dupatta_issues AS i
  WHERE i.id = p_issue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced Neck/Dupatta issue record not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Enforce destination match (never return through a different stage)
  IF v_req_dest IS NOT NULL AND v_req_dest <> v_issue.destination THEN
    RAISE EXCEPTION 'Return destination (%) must match original issue destination (%).',
      v_req_dest, v_issue.destination
      USING ERRCODE = '22023';
  END IF;

  -- Compute current returned & outstanding meters under parent row lock
  SELECT COALESCE(pg_catalog.sum(r.meter_qty), 0)
    INTO v_returned_prev
  FROM public.neck_dupatta_returns AS r
  WHERE r.issue_id = v_issue.id;

  v_outstanding := v_issue.meter_qty - v_returned_prev;
  IF v_outstanding <= 0 THEN
    RAISE EXCEPTION 'This issue has already been fully returned (Issued: % m).',
      v_issue.meter_qty
      USING ERRCODE = '22023';
  END IF;

  IF v_meter_qty > v_outstanding THEN
    RAISE EXCEPTION 'Return quantity (% m) exceeds outstanding issued quantity (% m).',
      v_meter_qty, v_outstanding
      USING ERRCODE = '22023';
  END IF;

  v_component := v_issue.material_type::public.stock_component;
  IF v_issue.destination = 'EMBROIDERY' THEN
    v_source_loc    := 'EMBROIDERY_PENDING'::public.stock_location;
    v_movement_type := 'EMBROIDERY_TO_GODOWN';
  ELSE
    v_source_loc    := 'KHATLI_PENDING'::public.stock_location;
    v_movement_type := 'KHATLI_TO_GODOWN';
  END IF;

  -- Lock source pending balance row (defense in depth + DB CHECK >= 0)
  SELECT sb.* INTO v_pending_bal
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_issue.program_id
    AND sb.program_color_id = v_issue.program_color_id
    AND sb.fabric_type_key = v_issue.fabric_type_key
    AND sb.location = v_source_loc
    AND sb.component = v_component
  FOR UPDATE;

  IF NOT FOUND OR v_pending_bal.balance_meter < v_meter_qty THEN
    RAISE EXCEPTION 'Insufficient % pending stock at % to complete return. Available: % m, Requested: % m.',
      v_issue.material_type,
      v_issue.destination,
      COALESCE(v_pending_bal.balance_meter, 0),
      v_meter_qty
      USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_issue.program_id;
  SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_issue.program_color_id;

  v_return_id      := pg_catalog.gen_random_uuid();
  v_returned_after := v_returned_prev + v_meter_qty;
  v_out_after      := v_issue.meter_qty - v_returned_after;
  v_status         := CASE
    WHEN v_out_after <= 0 THEN 'FULLY_RETURNED'
    ELSE 'PARTIALLY_RETURNED'
  END;
  v_reason := COALESCE(
    v_remarks,
    v_issue.material_type || ' returned from ' || v_issue.destination
      || ' to Godown ' || v_issue.material_type
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  -- V-06 compliant atomic zero-sum transfer (NO SAVEPOINT / EXCEPTION block):
  -- Moves strictly between distinct locations (EMBROIDERY_PENDING|KHATLI_PENDING -> GODOWN)
  -- and credits ONLY the matching component (NECK -> NECK, DUPATTA -> DUPATTA; NEVER GENERAL).
  INSERT INTO public.ledger_transactions (
    idempotency_key,
    movement_type,
    is_transfer,
    reference_type,
    reference_id,
    reason,
    created_by
  )
  VALUES (
    p_idempotency_key,
    v_movement_type,
    true,
    'neck_dupatta_returns',
    v_return_id,
    v_reason,
    auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
      v_source_loc, v_component,
      -v_meter_qty, 0, v_reason, auth.uid()
    ),
    (
      v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
      'GODOWN'::public.stock_location, v_component,
      v_meter_qty, 0, v_reason, auth.uid()
    );

  INSERT INTO public.neck_dupatta_returns (
    id, issue_id, transaction_id, program_id, program_color_id,
    fabric_type, material_type, source_destination,
    source_location, destination_location,
    return_date, meter_qty, remarks, idempotency_key, created_by
  )
  VALUES (
    v_return_id, v_issue.id, v_txn_id, v_issue.program_id, v_issue.program_color_id,
    v_issue.fabric_type, v_issue.material_type, v_issue.destination,
    v_source_loc, 'GODOWN'::public.stock_location,
    p_return_date, v_meter_qty, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'neck_dupatta_returns',
    v_created.id::text,
    'RETURN'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'issue_id', v_issue.id,
      'returned_before', v_returned_prev,
      'outstanding_before', v_outstanding,
      'source_location', v_source_loc::text,
      'component', v_issue.material_type
    ),
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'issue_id', v_issue.id,
      'transaction_id', v_txn_id,
      'program_id', v_issue.program_id,
      'program_code', v_program.program_code,
      'program_color_id', v_issue.program_color_id,
      'color_no', v_color.color_no,
      'color_name', v_color.color_name,
      'fabric_type', v_issue.fabric_type,
      'material_type', v_issue.material_type,
      'source_destination', v_issue.destination,
      'source_location', v_source_loc::text,
      'destination_location', 'GODOWN',
      'component', v_issue.material_type,
      'return_date', v_created.return_date,
      'meter_qty', v_created.meter_qty,
      'total_returned_meters', v_returned_after,
      'outstanding_meters', v_out_after,
      'return_status', v_status,
      'remarks', v_created.remarks
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_created.id,
    'issue_id', v_created.issue_id,
    'program_id', v_created.program_id,
    'program_code', v_program.program_code,
    'party_name', v_program.party_name,
    'program_color_id', v_created.program_color_id,
    'color_no', v_color.color_no,
    'color_name', v_color.color_name,
    'fabric_type', v_created.fabric_type,
    'material_type', v_created.material_type,
    'source_destination', v_created.source_destination,
    'source_location', v_created.source_location,
    'destination_location', v_created.destination_location,
    'issue_date', v_issue.issue_date,
    'issued_meter_qty', v_issue.meter_qty,
    'return_date', v_created.return_date,
    'meter_qty', v_created.meter_qty,
    'total_returned_meters', v_returned_after,
    'outstanding_meters', v_out_after,
    'return_status', v_status,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `rpc_list_neck_dupatta_issues()` Includes Return Progress
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_neck_dupatta_issues(
  p_material_type text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_filter text;
  v_rows   jsonb;
BEGIN
  IF NOT (app_private.is_active_admin() OR app_private.is_active_owner()) THEN
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Neck & Dupatta issue history.'
      USING ERRCODE = '42501';
  END IF;

  v_filter := NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_material_type, ''))), '');
  IF v_filter IS NOT NULL AND v_filter NOT IN ('NECK', 'DUPATTA') THEN
    RAISE EXCEPTION 'Material type filter must be NECK or DUPATTA.'
      USING ERRCODE = '22023';
  END IF;

  WITH ret_agg AS (
    SELECT
      r.issue_id,
      COALESCE(pg_catalog.sum(r.meter_qty), 0)::numeric(12,3) AS total_returned_meters,
      pg_catalog.count(*)::integer                            AS return_count
    FROM public.neck_dupatta_returns AS r
    GROUP BY r.issue_id
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                    ndi.id,
        'program_id',            ndi.program_id,
        'program_code',          p.program_code,
        'party_name',            p.party_name,
        'program_color_id',      ndi.program_color_id,
        'color_no',              pc.color_no,
        'color_name',            pc.color_name,
        'fabric_type',           ndi.fabric_type,
        'material_type',         ndi.material_type,
        'destination',           ndi.destination,
        'source_location',       ndi.source_location,
        'destination_location',  ndi.destination_location,
        'issue_date',            ndi.issue_date,
        'meter_qty',             ndi.meter_qty,
        'total_returned_meters', COALESCE(ra.total_returned_meters, 0),
        'outstanding_meters',    GREATEST(ndi.meter_qty - COALESCE(ra.total_returned_meters, 0), 0),
        'return_count',          COALESCE(ra.return_count, 0),
        'return_status',         CASE
                                   WHEN COALESCE(ra.total_returned_meters, 0) <= 0 THEN 'PENDING'
                                   WHEN ndi.meter_qty - COALESCE(ra.total_returned_meters, 0) <= 0 THEN 'FULLY_RETURNED'
                                   ELSE 'PARTIALLY_RETURNED'
                                 END,
        'remarks',               ndi.remarks,
        'created_at',            ndi.created_at
      )
      ORDER BY ndi.issue_date DESC, ndi.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.neck_dupatta_issues AS ndi
  JOIN public.programs AS p ON p.id = ndi.program_id
  JOIN public.program_colors AS pc ON pc.id = ndi.program_color_id
  LEFT JOIN ret_agg AS ra ON ra.issue_id = ndi.id
  WHERE v_filter IS NULL OR ndi.material_type = v_filter;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Curated Read RPC: `rpc_list_neck_dupatta_returns()` (ADMIN & OWNER ONLY)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_neck_dupatta_returns(
  p_material_type text DEFAULT NULL,
  p_issue_id      uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_filter text;
  v_rows   jsonb;
BEGIN
  IF NOT (app_private.is_active_admin() OR app_private.is_active_owner()) THEN
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Embroidery & Khatli return history.'
      USING ERRCODE = '42501';
  END IF;

  v_filter := NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_material_type, ''))), '');
  IF v_filter IS NOT NULL AND v_filter NOT IN ('NECK', 'DUPATTA') THEN
    RAISE EXCEPTION 'Material type filter must be NECK or DUPATTA.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                   r.id,
        'issue_id',             r.issue_id,
        'program_id',           r.program_id,
        'program_code',         p.program_code,
        'party_name',           p.party_name,
        'program_color_id',     r.program_color_id,
        'color_no',             pc.color_no,
        'color_name',           pc.color_name,
        'fabric_type',          r.fabric_type,
        'material_type',        r.material_type,
        'source_destination',   r.source_destination,
        'source_location',      r.source_location,
        'destination_location', r.destination_location,
        'issue_date',           i.issue_date,
        'issued_meter_qty',     i.meter_qty,
        'return_date',          r.return_date,
        'meter_qty',            r.meter_qty,
        'remarks',              r.remarks,
        'created_at',           r.created_at
      )
      ORDER BY r.return_date DESC, r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.neck_dupatta_returns AS r
  JOIN public.neck_dupatta_issues AS i ON i.id = r.issue_id
  JOIN public.programs AS p ON p.id = r.program_id
  JOIN public.program_colors AS pc ON pc.id = r.program_color_id
  WHERE (v_filter IS NULL OR r.material_type = v_filter)
    AND (p_issue_id IS NULL OR r.issue_id = p_issue_id);

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.neck_dupatta_returns FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.neck_dupatta_returns TO authenticated;
GRANT SELECT, INSERT ON public.neck_dupatta_returns TO service_role;

ALTER TABLE public.neck_dupatta_returns ENABLE ROW LEVEL SECURITY;

-- Raw table access is ADMIN-only; OWNER reads strictly via curated RPC (F-03).
CREATE POLICY neck_dupatta_returns_select_admin_only
  ON public.neck_dupatta_returns
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_return(uuid, date, numeric, text, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_return(uuid, date, numeric, text, text, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_neck_dupatta_issues(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_neck_dupatta_issues(text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_neck_dupatta_returns(text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_neck_dupatta_returns(text, uuid)
  TO authenticated;
