-- =============================================================================
-- Kurti Factory Management App — Phase 2 Task 1: Fabric Entry & Pending Stock
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--                20261226180500_phase1_service_role_grants.sql
--
-- SCOPE (Phase 2 — Task 1 ONLY):
--   1. Minimal `public.programs` table so Fabric Entry enforces real FKs and
--      strict Program separation (`2005`, `2005-2`, `2005-3` stay distinct).
--      (Full Job Card, Size Groups & Owner Request approval tables are deferred
--       to the Program/Job Card task.)
--   2. `public.fabric_receipts` — independent row per received fabric color/line:
--      - NO physical Roll Number column (meters only).
--      - Supports multiple Programs per bill, multiple bills per Program,
--        multiple colors per bill, and multiple separate meter entries per color.
--      - Supports unassigned Pending Stock (`program_id IS NULL, status='PENDING'`)
--        assigned later IN PLACE without duplicating the receipt.
--   3. Strict guard trigger preventing double assignment or silent mutation of
--      original supplier, bill, color, fabric type, meter qty, or receipt date.
--   4. SECURITY DEFINER Admin-only RPCs with `SET search_path = ''`, atomic
--      `audit_logs` entries, idempotency protection, and `FOR UPDATE` locking
--      to prevent concurrent double assignment.
--   5. Deny-by-default RLS & explicit least-privilege grants (compatible with
--      Supabase Cloud `auto_expose_new_tables = false`).
--
-- OUT OF SCOPE (NOT included here):
--   - Godown allocation, Embroidery, Khatli, Neck, Dupatta, Cutting workflows.
--   - NOTE on stock_ledger integration:
--     * PENDING receipts atomically post `+meter_qty` to `public.stock_ledger`
--       at location `PENDING_STOCK` (`program_id = NULL, program_color_id = NULL`).
--     * Assigning a PENDING receipt atomically posts `-meter_qty` from
--       `PENDING_STOCK` so pending balance decreases accurately without
--       duplicating stock.
--     * Paired `PENDING_STOCK -> GODOWN` transfer legs require `program_colors`
--       (Phase 1 constraint `stock_ledger_location_scope` enforces NOT NULL
--       `program_color_id` for `GODOWN`) and will be connected in the Godown /
--       Color-allocation phase.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Programs (Minimal Prerequisite Table for Strict Program Separation)
-- -----------------------------------------------------------------------------
CREATE TABLE public.programs (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_code    text        NOT NULL,
  base_design_no  text        NOT NULL,
  party_name      text,
  program_date    date        NOT NULL DEFAULT CURRENT_DATE,
  notes           text,
  status          text        NOT NULL DEFAULT 'ACTIVE',
  created_by      uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deleted_at      timestamptz,
  deleted_by      uuid        REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delete_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT programs_code_not_blank        CHECK (btrim(program_code) <> ''),
  CONSTRAINT programs_base_design_not_blank CHECK (btrim(base_design_no) <> ''),
  CONSTRAINT programs_status_valid          CHECK (status IN ('ACTIVE', 'CLOSED')),
  CONSTRAINT programs_code_unique           UNIQUE (program_code)
);

-- Enforce case/whitespace-insensitive uniqueness for program_code (e.g. '2005' vs '2005 ')
CREATE UNIQUE INDEX uq_programs_code_normalized
  ON public.programs (lower(btrim(program_code)));

CREATE INDEX idx_programs_base_design_no ON public.programs (base_design_no);
CREATE INDEX idx_programs_status         ON public.programs (status) WHERE deleted_at IS NULL;

CREATE TRIGGER trg_programs_updated_at
  BEFORE UPDATE ON public.programs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Fabric Receipts (One Independent Row per Received Color / Meter Line)
-- -----------------------------------------------------------------------------
CREATE TABLE public.fabric_receipts (
  id               uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id       uuid          REFERENCES public.programs(id) ON DELETE RESTRICT,
  supplier_name    text          NOT NULL,
  bill_number      text          NOT NULL,
  color_no         text,
  color_name       text          NOT NULL,
  fabric_type      text          NOT NULL,
  fabric_type_key  text          GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  meter_qty        numeric(12,3) NOT NULL,
  receipt_date     date          NOT NULL,
  remarks          text,
  status           text          NOT NULL DEFAULT 'PENDING',
  assigned_at      timestamptz,
  assigned_by      uuid          REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key  uuid,
  created_by       uuid          NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at       timestamptz   NOT NULL DEFAULT now(),
  updated_at       timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT fabric_receipts_supplier_not_blank   CHECK (btrim(supplier_name) <> ''),
  CONSTRAINT fabric_receipts_bill_not_blank       CHECK (btrim(bill_number) <> ''),
  CONSTRAINT fabric_receipts_color_name_not_blank CHECK (btrim(color_name) <> ''),
  CONSTRAINT fabric_receipts_fabric_not_blank     CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT fabric_receipts_meter_positive       CHECK (meter_qty > 0),
  CONSTRAINT fabric_receipts_status_valid         CHECK (status IN ('PENDING', 'ASSIGNED')),
  CONSTRAINT fabric_receipts_assignment_consistent CHECK (
    (status = 'PENDING' AND program_id IS NULL AND assigned_at IS NULL AND assigned_by IS NULL)
    OR
    (status = 'ASSIGNED' AND program_id IS NOT NULL AND assigned_at IS NOT NULL AND assigned_by IS NOT NULL)
  )
);

-- Deduplicate single-line offline/retry submissions cleanly
CREATE UNIQUE INDEX uq_fabric_receipts_idempotency_key
  ON public.fabric_receipts (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_fabric_receipts_status_date
  ON public.fabric_receipts (status, receipt_date DESC, created_at DESC);

CREATE INDEX idx_fabric_receipts_program_date
  ON public.fabric_receipts (program_id, receipt_date DESC, created_at DESC)
  WHERE program_id IS NOT NULL;

CREATE INDEX idx_fabric_receipts_supplier_bill
  ON public.fabric_receipts (lower(btrim(supplier_name)), lower(btrim(bill_number)));

CREATE INDEX idx_fabric_receipts_color_name
  ON public.fabric_receipts (lower(btrim(color_name)));

CREATE TRIGGER trg_fabric_receipts_updated_at
  BEFORE UPDATE ON public.fabric_receipts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Preserve Original Receipt Details & Block Double Assignment
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.guard_fabric_receipt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Receipt identity and original bill/fabric values are immutable history.
  IF NEW.id            IS DISTINCT FROM OLD.id
     OR NEW.supplier_name IS DISTINCT FROM OLD.supplier_name
     OR NEW.bill_number   IS DISTINCT FROM OLD.bill_number
     OR NEW.color_no      IS DISTINCT FROM OLD.color_no
     OR NEW.color_name    IS DISTINCT FROM OLD.color_name
     OR NEW.fabric_type   IS DISTINCT FROM OLD.fabric_type
     OR NEW.meter_qty     IS DISTINCT FROM OLD.meter_qty
     OR NEW.receipt_date  IS DISTINCT FROM OLD.receipt_date
     OR NEW.remarks       IS DISTINCT FROM OLD.remarks
     OR NEW.created_by    IS DISTINCT FROM OLD.created_by
     OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Original fabric receipt fields cannot be overwritten.';
  END IF;

  -- Strictly block double assignment or reassignment.
  IF OLD.status = 'ASSIGNED' THEN
    RAISE EXCEPTION 'Fabric receipt % is already assigned to a Program and cannot be reassigned.',
      OLD.id;
  END IF;

  -- Only allow transition PENDING -> ASSIGNED.
  IF OLD.status = 'PENDING' AND NEW.status <> 'ASSIGNED' THEN
    RAISE EXCEPTION 'Pending fabric receipt % can only transition to ASSIGNED.',
      OLD.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_fabric_receipt_mutation()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_fabric_receipts_guard_mutation
  BEFORE UPDATE ON public.fabric_receipts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_fabric_receipt_mutation();

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Quick-Create Separate Program Code
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_program_quick(
  p_program_code   text,
  p_base_design_no text DEFAULT NULL,
  p_party_name     text DEFAULT NULL,
  p_program_date   date DEFAULT CURRENT_DATE,
  p_notes          text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code    text;
  v_base    text;
  v_party   text;
  v_notes   text;
  v_created public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can create Programs.'
      USING ERRCODE = '42501';
  END IF;

  v_code := pg_catalog.btrim(COALESCE(p_program_code, ''));
  IF v_code = '' THEN
    RAISE EXCEPTION 'Program number is required.' USING ERRCODE = '22023';
  END IF;

  v_base := pg_catalog.btrim(COALESCE(p_base_design_no, ''));
  IF v_base = '' THEN
    v_base := v_code;
  END IF;

  v_party := NULLIF(pg_catalog.btrim(COALESCE(p_party_name, '')), '');
  v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

  INSERT INTO public.programs (
    program_code,
    base_design_no,
    party_name,
    program_date,
    notes,
    status,
    created_by
  )
  VALUES (
    v_code,
    v_base,
    v_party,
    COALESCE(p_program_date, CURRENT_DATE),
    v_notes,
    'ACTIVE',
    auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_created.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'program_code', v_created.program_code,
      'base_design_no', v_created.base_design_no,
      'party_name', v_created.party_name,
      'program_date', v_created.program_date
    ),
    'Admin created Program',
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Create Multi-Line Fabric Bill Receipts (Independent Rows)
-- -----------------------------------------------------------------------------
-- Each item in `p_lines` (JSON array) becomes its own `public.fabric_receipts`
-- row so a single bill can contain multiple colors AND multiple Programs (or
-- unassigned Pending Stock lines with program_id = NULL).
--
-- Expected line keys:
--   { program_id (uuid|null), color_no (text|null), color_name (text),
--     fabric_type (text), meter_qty (number > 0), remarks (text|null) }
CREATE OR REPLACE FUNCTION public.rpc_create_fabric_bill_receipts(
  p_supplier_name   text,
  p_bill_number     text,
  p_receipt_date    date,
  p_lines           jsonb,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_supplier     text;
  v_bill         text;
  v_line         jsonb;
  v_line_idx     integer := 0;
  v_program_id   uuid;
  v_color_no     text;
  v_color_name   text;
  v_fabric_type  text;
  v_meter_qty    numeric(12,3);
  v_remarks      text;
  v_status       text;
  v_assigned_at  timestamptz;
  v_assigned_by  uuid;
  v_created      public.fabric_receipts%ROWTYPE;
  v_results      jsonb := '[]'::jsonb;
  v_pending_txn  uuid := NULL;
  v_line_key     uuid;
  v_existing_row public.fabric_receipts%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can record fabric receipts.'
      USING ERRCODE = '42501';
  END IF;

  v_supplier := pg_catalog.btrim(COALESCE(p_supplier_name, ''));
  v_bill     := pg_catalog.btrim(COALESCE(p_bill_number, ''));

  IF v_supplier = '' THEN
    RAISE EXCEPTION 'Supplier name is required.' USING ERRCODE = '22023';
  END IF;
  IF v_bill = '' THEN
    RAISE EXCEPTION 'Bill number is required.' USING ERRCODE = '22023';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'Receipt date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_lines IS NULL OR pg_catalog.jsonb_typeof(p_lines) <> 'array'
     OR pg_catalog.jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'At least one fabric receipt line is required.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency check on the first line key (only single-line calls reuse key directly)
  IF p_idempotency_key IS NOT NULL AND pg_catalog.jsonb_array_length(p_lines) = 1 THEN
    SELECT fr.* INTO v_existing_row
    FROM public.fabric_receipts AS fr
    WHERE fr.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(v_existing_row));
    END IF;
  END IF;

  -- Create a PENDING_STOCK ledger header lazily only if any line is unassigned.
  FOR v_line IN SELECT * FROM pg_catalog.jsonb_array_elements(p_lines)
  LOOP
    v_line_idx := v_line_idx + 1;

    IF NULLIF(pg_catalog.btrim(COALESCE(v_line->>'program_id', '')), '') IS NULL THEN
      v_program_id  := NULL;
      v_status      := 'PENDING';
      v_assigned_at := NULL;
      v_assigned_by := NULL;
    ELSE
      v_program_id := (v_line->>'program_id')::uuid;
      IF NOT EXISTS (
        SELECT 1 FROM public.programs AS p
        WHERE p.id = v_program_id AND p.deleted_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Line %: selected Program does not exist or is deleted.', v_line_idx
          USING ERRCODE = '22023';
      END IF;
      v_status      := 'ASSIGNED';
      v_assigned_at := pg_catalog.now();
      v_assigned_by := auth.uid();
    END IF;

    v_color_no    := NULLIF(pg_catalog.btrim(COALESCE(v_line->>'color_no', '')), '');
    v_color_name  := pg_catalog.btrim(COALESCE(v_line->>'color_name', ''));
    v_fabric_type := pg_catalog.btrim(COALESCE(v_line->>'fabric_type', ''));
    v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(v_line->>'remarks', '')), '');

    IF v_color_name = '' THEN
      RAISE EXCEPTION 'Line %: Color name is required.', v_line_idx USING ERRCODE = '22023';
    END IF;
    IF v_fabric_type = '' THEN
      RAISE EXCEPTION 'Line %: Fabric type is required.', v_line_idx USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_meter_qty := (v_line->>'meter_qty')::numeric(12,3);
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Line %: Meter quantity must be a valid number.', v_line_idx
        USING ERRCODE = '22023';
    END;

    IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
      RAISE EXCEPTION 'Line %: Meter quantity must be greater than 0.', v_line_idx
        USING ERRCODE = '22023';
    END IF;

    v_line_key := CASE
      WHEN v_line_idx = 1 AND pg_catalog.jsonb_array_length(p_lines) = 1 THEN p_idempotency_key
      ELSE NULL
    END;

    INSERT INTO public.fabric_receipts (
      program_id,
      supplier_name,
      bill_number,
      color_no,
      color_name,
      fabric_type,
      meter_qty,
      receipt_date,
      remarks,
      status,
      assigned_at,
      assigned_by,
      idempotency_key,
      created_by
    )
    VALUES (
      v_program_id,
      v_supplier,
      v_bill,
      v_color_no,
      v_color_name,
      v_fabric_type,
      v_meter_qty,
      p_receipt_date,
      v_remarks,
      v_status,
      v_assigned_at,
      v_assigned_by,
      v_line_key,
      auth.uid()
    )
    RETURNING * INTO v_created;

    -- Record PENDING_STOCK receipt movement inside the canonical append-only ledger.
    IF v_status = 'PENDING' THEN
      IF v_pending_txn IS NULL THEN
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
          CASE WHEN pg_catalog.jsonb_array_length(p_lines) > 1 THEN p_idempotency_key ELSE NULL END,
          'PENDING_RECEIPT',
          false,
          'fabric_receipts',
          v_created.id,
          'Incoming unassigned fabric placed in Pending Stock',
          auth.uid()
        )
        RETURNING id INTO v_pending_txn;
      END IF;

      INSERT INTO public.stock_ledger (
        transaction_id,
        program_id,
        program_color_id,
        fabric_type,
        location,
        component,
        delta_meter,
        delta_pcs,
        reason,
        created_by
      )
      VALUES (
        v_pending_txn,
        NULL,
        NULL,
        v_created.fabric_type,
        'PENDING_STOCK'::public.stock_location,
        'GENERAL'::public.stock_component,
        v_created.meter_qty,
        0,
        'Unassigned fabric receipt from bill ' || v_bill,
        auth.uid()
      );
    END IF;

    INSERT INTO public.audit_logs (
      entity_type, entity_id, action, old_value, new_value, reason, user_id
    )
    VALUES (
      'fabric_receipts',
      v_created.id::text,
      'CREATE'::public.audit_action,
      NULL,
      pg_catalog.jsonb_build_object(
        'id', v_created.id,
        'program_id', v_created.program_id,
        'supplier_name', v_created.supplier_name,
        'bill_number', v_created.bill_number,
        'color_no', v_created.color_no,
        'color_name', v_created.color_name,
        'fabric_type', v_created.fabric_type,
        'meter_qty', v_created.meter_qty,
        'receipt_date', v_created.receipt_date,
        'status', v_created.status
      ),
      CASE
        WHEN v_status = 'PENDING' THEN 'Recorded Pending Stock fabric receipt'
        ELSE 'Recorded Program-assigned fabric receipt'
      END,
      auth.uid()
    );

    v_results := v_results || pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(v_created));
  END LOOP;

  RETURN v_results;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Admin-Only RPC: Assign Pending Fabric Receipt In Place (No Duplicate!)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_assign_pending_fabric_receipt(
  p_receipt_id uuid,
  p_program_id uuid,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_receipt     public.fabric_receipts%ROWTYPE;
  v_program     public.programs%ROWTYPE;
  v_updated     public.fabric_receipts%ROWTYPE;
  v_txn_id      uuid;
  v_clean_note  text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can assign Pending Stock receipts.'
      USING ERRCODE = '42501';
  END IF;

  IF p_receipt_id IS NULL THEN
    RAISE EXCEPTION 'Receipt ID is required.' USING ERRCODE = '22023';
  END IF;
  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Target Program is required.' USING ERRCODE = '22023';
  END IF;

  -- Lock receipt row to strictly eliminate concurrent double-assignment races.
  SELECT fr.*
    INTO v_receipt
  FROM public.fabric_receipts AS fr
  WHERE fr.id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric receipt not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'PENDING' OR v_receipt.program_id IS NOT NULL THEN
    RAISE EXCEPTION 'Fabric receipt % is already assigned and cannot be assigned again.',
      v_receipt.id
      USING ERRCODE = '23505';
  END IF;

  SELECT p.*
    INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target Program does not exist or is deleted.' USING ERRCODE = '22023';
  END IF;

  v_clean_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Assigned Pending Stock receipt to Program ' || v_program.program_code
  );

  -- Update the EXISTING receipt record in place (never create a duplicate).
  UPDATE public.fabric_receipts
  SET
    program_id  = v_program.id,
    status      = 'ASSIGNED',
    assigned_at = pg_catalog.now(),
    assigned_by = auth.uid()
  WHERE id = v_receipt.id
  RETURNING * INTO v_updated;

  -- Deduct assigned meters from PENDING_STOCK balance atomically.
  -- Paired GODOWN leg connects once program_colors / Godown phase is implemented.
  INSERT INTO public.ledger_transactions (
    movement_type,
    is_transfer,
    reference_type,
    reference_id,
    reason,
    created_by
  )
  VALUES (
    'PENDING_ASSIGNED',
    false,
    'fabric_receipts',
    v_updated.id,
    v_clean_note,
    auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id,
    program_id,
    program_color_id,
    fabric_type,
    location,
    component,
    delta_meter,
    delta_pcs,
    reason,
    created_by
  )
  VALUES (
    v_txn_id,
    NULL,
    NULL,
    v_updated.fabric_type,
    'PENDING_STOCK'::public.stock_location,
    'GENERAL'::public.stock_component,
    -v_updated.meter_qty,
    0,
    v_clean_note,
    auth.uid()
  );

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_receipts',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'status', v_receipt.status,
      'program_id', v_receipt.program_id
    ),
    pg_catalog.jsonb_build_object(
      'status', v_updated.status,
      'program_id', v_updated.program_id,
      'program_code', v_program.program_code,
      'assigned_at', v_updated.assigned_at
    ),
    v_clean_note,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Row Level Security & Explicit Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.programs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.programs        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.fabric_receipts FROM PUBLIC, anon, authenticated;

-- Programs: active authenticated users can read; active ADMIN creates/updates via RPC/policy.
GRANT SELECT ON TABLE public.programs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.programs TO service_role;

CREATE POLICY programs_select_active
  ON public.programs
  FOR SELECT
  TO authenticated
  USING (app_private.is_authenticated_active());

CREATE POLICY programs_insert_admin
  ON public.programs
  FOR INSERT
  TO authenticated
  WITH CHECK (app_private.is_active_admin());

CREATE POLICY programs_update_admin
  ON public.programs
  FOR UPDATE
  TO authenticated
  USING (app_private.is_active_admin())
  WITH CHECK (app_private.is_active_admin());

-- Fabric Receipts: active authenticated users can read; ALL mutations strictly via Admin RPCs.
GRANT SELECT ON TABLE public.fabric_receipts TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.fabric_receipts TO service_role;

CREATE POLICY fabric_receipts_select_active
  ON public.fabric_receipts
  FOR SELECT
  TO authenticated
  USING (app_private.is_authenticated_active());

-- RPC execution strictly revoked from PUBLIC and anon; granted only to authenticated
-- (each RPC enforces `app_private.is_active_admin()` internally).
REVOKE ALL ON FUNCTION public.rpc_create_program_quick(text, text, text, date, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_program_quick(text, text, text, date, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_fabric_bill_receipts(text, text, date, jsonb, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_fabric_bill_receipts(text, text, date, jsonb, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_assign_pending_fabric_receipt(uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_assign_pending_fabric_receipt(uuid, uuid, text)
  TO authenticated;
