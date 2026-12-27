-- =============================================================================
-- Kurti Factory Management App — Phase 2 Task 5: Godown Stock Management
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
--
-- SCOPE (Phase 2 — Task 5 ONLY):
--   Reuses the EXISTING immutable stock ledger (`public.ledger_transactions`,
--   `public.stock_ledger`, `public.stock_balances`, `public.v_stock_balances`).
--   Does NOT create a second stock-balance system!
--
--   1. Enforce F-01 composite foreign keys on `public.stock_ledger`:
--      - `program_id -> public.programs(id) ON DELETE RESTRICT`
--      - `(program_id, program_color_id) -> public.program_colors(program_id, id) ON DELETE RESTRICT`
--   2. Forward `CREATE OR REPLACE` of `public.rpc_create_fabric_bill_receipts`:
--      - Unassigned (`PENDING`) lines post `+v_total_meter` to `PENDING_STOCK`.
--      - Directly assigned (`ASSIGNED`) lines post `+v_total_meter` directly to
--        `GODOWN` (`GODOWN_RECEIPT`) in the same atomic transaction, linked by
--        `program_id` + `program_color_id` + normalized `fabric_type`.
--   3. Forward `CREATE OR REPLACE` of `public.rpc_assign_pending_fabric_receipt_with_color`:
--      - Performs a true ZERO-SUM BALANCED ATOMIC TRANSFER (`is_transfer = true`,
--        `movement_type = 'PENDING_TO_GODOWN'`):
--          Leg 1: `-meter_qty` from `PENDING_STOCK` (`program_id=NULL, program_color_id=NULL`)
--          Leg 2: `+meter_qty` into `GODOWN` (`program_id=v_program.id, program_color_id=v_color.id`)
--      - Updates the existing `fabric_receipts` row in place (preserving ALL
--        individual `public.fabric_receipt_meters` rows without duplicating/merging).
--      - Verifies `source_location <> destination_location`, omits `created_txid`,
--        and keeps both legs inside one transaction scope (satisfies V-06).
--   4. Admin-only `public.rpc_post_assigned_receipt_to_godown(p_receipt_id, p_reason)`:
--      - Safely posts any pre-Task-5 `ASSIGNED` receipt (that has no GODOWN ledger
--        entry yet) into `GODOWN` once, guarded against duplicate posting.
--   5. Curated read RPC `public.rpc_list_godown_stock()`:
--      - Authorized ONLY for active `ADMIN` and active `OWNER` (F-03 compliant:
--        never exposes raw `stock_ledger` or `audit_logs` to `OWNER`; denies
--        `CUTTING_MASTER`, inactive, and `anon` with 42501).
--      - Reads canonical `public.stock_balances` (`location = 'GODOWN' AND balance_meter > 0`)
--        joined with `programs`, `program_colors`, `fabric_receipts`, and
--        individual `fabric_receipt_meters` (NO physical Roll Numbers).
--
-- OUT OF SCOPE:
--   - Embroidery, Khatli, Neck/Dupatta, Cutting, and Production Issue workflows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enforce Composite Program/Color Foreign Keys on public.stock_ledger (F-01)
-- -----------------------------------------------------------------------------
ALTER TABLE public.stock_ledger
  DROP CONSTRAINT IF EXISTS fk_stock_ledger_program;

ALTER TABLE public.stock_ledger
  ADD CONSTRAINT fk_stock_ledger_program
    FOREIGN KEY (program_id)
    REFERENCES public.programs (id)
    ON DELETE RESTRICT;

ALTER TABLE public.stock_ledger
  DROP CONSTRAINT IF EXISTS fk_stock_ledger_program_color_pair;

ALTER TABLE public.stock_ledger
  ADD CONSTRAINT fk_stock_ledger_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT;

-- Partial index for fast receipt-to-ledger duplicate posting checks
CREATE INDEX IF NOT EXISTS idx_ledger_txns_receipt_godown_ref
  ON public.ledger_transactions (reference_type, reference_id, movement_type)
  WHERE reference_type = 'fabric_receipts' AND reference_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Forward Update: `rpc_create_fabric_bill_receipts` Posts Directly to GODOWN
--    for Assigned Lines and to PENDING_STOCK for Unassigned Lines
-- -----------------------------------------------------------------------------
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
  v_supplier         text;
  v_bill             text;
  v_line             jsonb;
  v_line_idx         integer := 0;
  v_program_id       uuid;
  v_program_color_id uuid;
  v_color_row        public.program_colors%ROWTYPE;
  v_color_no         text;
  v_color_name       text;
  v_color_no_key     text;
  v_color_name_key   text;
  v_fabric_type      text;
  v_remarks          text;
  v_roll_elem        jsonb;
  v_roll_val         numeric(12,3);
  v_roll_order       integer;
  v_roll_list        numeric(12,3)[];
  v_total_meter      numeric(12,3);
  v_status           text;
  v_assigned_at      timestamptz;
  v_assigned_by      uuid;
  v_created          public.fabric_receipts%ROWTYPE;
  v_created_meter    public.fabric_receipt_meters%ROWTYPE;
  v_meter_json       jsonb;
  v_results          jsonb := '[]'::jsonb;
  v_pending_txn      uuid := NULL;
  v_godown_txn       uuid := NULL;
  v_line_key         uuid;
  v_existing_row     public.fabric_receipts%ROWTYPE;
  v_existing_meters  jsonb;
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

  IF p_idempotency_key IS NOT NULL AND pg_catalog.jsonb_array_length(p_lines) = 1 THEN
    SELECT fr.* INTO v_existing_row
    FROM public.fabric_receipts AS fr
    WHERE fr.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT COALESCE(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', frm.id,
            'entry_order', frm.entry_order,
            'meter_qty', frm.meter_qty,
            'created_at', frm.created_at
          ) ORDER BY frm.entry_order
        ),
        '[]'::jsonb
      )
      INTO v_existing_meters
      FROM public.fabric_receipt_meters AS frm
      WHERE frm.receipt_id = v_existing_row.id;

      RETURN pg_catalog.jsonb_build_array(
        pg_catalog.to_jsonb(v_existing_row)
        || pg_catalog.jsonb_build_object('fabric_receipt_meters', v_existing_meters)
      );
    END IF;
  END IF;

  FOR v_line IN SELECT * FROM pg_catalog.jsonb_array_elements(p_lines)
  LOOP
    v_line_idx := v_line_idx + 1;
    v_color_no         := NULLIF(pg_catalog.btrim(COALESCE(v_line->>'color_no', '')), '');
    v_color_name       := pg_catalog.btrim(COALESCE(v_line->>'color_name', ''));
    v_fabric_type      := pg_catalog.btrim(COALESCE(v_line->>'fabric_type', ''));
    v_remarks          := NULLIF(pg_catalog.btrim(COALESCE(v_line->>'remarks', '')), '');
    v_program_color_id := NULL;
    v_roll_list        := ARRAY[]::numeric(12,3)[];
    v_total_meter      := 0;

    -- Parse individual roll meters (preferred) OR legacy single meter_qty
    IF v_line ? 'roll_meters' AND pg_catalog.jsonb_typeof(v_line->'roll_meters') = 'array' THEN
      IF pg_catalog.jsonb_array_length(v_line->'roll_meters') = 0 THEN
        RAISE EXCEPTION 'Line %: At least one roll meter quantity is required.', v_line_idx
          USING ERRCODE = '22023';
      END IF;
      FOR v_roll_elem IN SELECT * FROM pg_catalog.jsonb_array_elements(v_line->'roll_meters')
      LOOP
        BEGIN
          v_roll_val := (v_roll_elem #>> '{}')::numeric(12,3);
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION 'Line %: Each roll meter quantity must be a valid number.', v_line_idx
            USING ERRCODE = '22023';
        END;
        IF v_roll_val IS NULL OR v_roll_val <= 0 THEN
          RAISE EXCEPTION 'Line %: Each roll meter quantity must be greater than 0.', v_line_idx
            USING ERRCODE = '22023';
        END IF;
        v_roll_list   := pg_catalog.array_append(v_roll_list, v_roll_val);
        v_total_meter := v_total_meter + v_roll_val;
      END LOOP;
    ELSE
      BEGIN
        v_roll_val := (v_line->>'meter_qty')::numeric(12,3);
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Line %: Meter quantity must be a valid number.', v_line_idx
          USING ERRCODE = '22023';
      END;
      IF v_roll_val IS NULL OR v_roll_val <= 0 THEN
        RAISE EXCEPTION 'Line %: Meter quantity must be greater than 0.', v_line_idx
          USING ERRCODE = '22023';
      END IF;
      v_roll_list   := ARRAY[v_roll_val];
      v_total_meter := v_roll_val;
    END IF;

    -- Resolve Program & Color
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

      IF NULLIF(pg_catalog.btrim(COALESCE(v_line->>'program_color_id', '')), '') IS NOT NULL THEN
        v_program_color_id := (v_line->>'program_color_id')::uuid;
        SELECT pc.* INTO v_color_row
        FROM public.program_colors AS pc
        WHERE pc.id = v_program_color_id
          AND pc.program_id = v_program_id
          AND pc.deleted_at IS NULL;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Line %: selected Color does not belong to this Program.', v_line_idx
            USING ERRCODE = '22023';
        END IF;
        IF v_color_name = '' THEN v_color_name := v_color_row.color_name; END IF;
        IF v_color_no IS NULL THEN v_color_no := v_color_row.color_no; END IF;
      ELSE
        IF v_color_name = '' THEN
          RAISE EXCEPTION 'Line %: Color name is required.', v_line_idx USING ERRCODE = '22023';
        END IF;
        v_color_no_key   := NULLIF(pg_catalog.lower(COALESCE(v_color_no, '')), '');
        v_color_name_key := pg_catalog.lower(v_color_name);

        IF v_color_no_key IS NOT NULL THEN
          SELECT pc.* INTO v_color_row
          FROM public.program_colors AS pc
          WHERE pc.program_id = v_program_id
            AND pc.color_no_key = v_color_no_key
            AND pc.deleted_at IS NULL
          LIMIT 1;
        ELSE
          SELECT pc.* INTO v_color_row
          FROM public.program_colors AS pc
          WHERE pc.program_id = v_program_id
            AND pc.color_no_key IS NULL
            AND pc.color_name_key = v_color_name_key
            AND pc.deleted_at IS NULL
          LIMIT 1;
        END IF;

        IF FOUND THEN
          v_program_color_id := v_color_row.id;
        ELSE
          INSERT INTO public.program_colors (program_id, color_no, color_name, created_by)
          VALUES (v_program_id, v_color_no, v_color_name, auth.uid())
          RETURNING * INTO v_color_row;
          v_program_color_id := v_color_row.id;

          INSERT INTO public.audit_logs (
            entity_type, entity_id, action, old_value, new_value, reason, user_id
          )
          VALUES (
            'program_colors',
            v_color_row.id::text,
            'CREATE'::public.audit_action,
            NULL,
            pg_catalog.jsonb_build_object(
              'id', v_color_row.id,
              'program_id', v_color_row.program_id,
              'color_no', v_color_row.color_no,
              'color_name', v_color_row.color_name
            ),
            'Created Color from Fabric Entry bill ' || v_bill,
            auth.uid()
          );
        END IF;
      END IF;

      v_status      := 'ASSIGNED';
      v_assigned_at := pg_catalog.now();
      v_assigned_by := auth.uid();
    END IF;

    IF v_color_name = '' THEN
      RAISE EXCEPTION 'Line %: Color name is required.', v_line_idx USING ERRCODE = '22023';
    END IF;
    IF v_fabric_type = '' THEN
      RAISE EXCEPTION 'Line %: Fabric type is required.', v_line_idx USING ERRCODE = '22023';
    END IF;

    v_line_key := CASE
      WHEN v_line_idx = 1 AND pg_catalog.jsonb_array_length(p_lines) = 1 THEN p_idempotency_key
      ELSE NULL
    END;

    INSERT INTO public.fabric_receipts (
      program_id,
      program_color_id,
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
      v_program_color_id,
      v_supplier,
      v_bill,
      v_color_no,
      v_color_name,
      v_fabric_type,
      v_total_meter,
      p_receipt_date,
      v_remarks,
      v_status,
      v_assigned_at,
      v_assigned_by,
      v_line_key,
      auth.uid()
    )
    RETURNING * INTO v_created;

    -- Insert EVERY physical roll meter as its own immutable child record
    v_meter_json := '[]'::jsonb;
    v_roll_order := 0;
    FOREACH v_roll_val IN ARRAY v_roll_list
    LOOP
      v_roll_order := v_roll_order + 1;
      INSERT INTO public.fabric_receipt_meters (
        receipt_id, entry_order, meter_qty, created_by
      )
      VALUES (
        v_created.id, v_roll_order, v_roll_val, auth.uid()
      )
      RETURNING * INTO v_created_meter;

      v_meter_json := v_meter_json || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'id', v_created_meter.id,
          'entry_order', v_created_meter.entry_order,
          'meter_qty', v_created_meter.meter_qty,
          'created_at', v_created_meter.created_at
        )
      );
    END LOOP;

    -- Post canonical immutable stock ledger movement:
    --   * PENDING  -> +total_meter into PENDING_STOCK
    --   * ASSIGNED -> +total_meter directly into GODOWN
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
        transaction_id, program_id, program_color_id, fabric_type,
        location, component, delta_meter, delta_pcs, reason, created_by
      )
      VALUES (
        v_pending_txn, NULL, NULL, v_created.fabric_type,
        'PENDING_STOCK'::public.stock_location, 'GENERAL'::public.stock_component,
        v_total_meter, 0, 'Unassigned fabric receipt from bill ' || v_bill, auth.uid()
      );
    ELSE
      -- One GODOWN_RECEIPT header per assigned receipt (idempotent lookup target)
      INSERT INTO public.ledger_transactions (
        movement_type,
        is_transfer,
        reference_type,
        reference_id,
        reason,
        created_by
      )
      VALUES (
        'GODOWN_RECEIPT',
        false,
        'fabric_receipts',
        v_created.id,
        'Assigned fabric received into Godown from bill ' || v_bill,
        auth.uid()
      )
      RETURNING id INTO v_godown_txn;

      INSERT INTO public.stock_ledger (
        transaction_id, program_id, program_color_id, fabric_type,
        location, component, delta_meter, delta_pcs, reason, created_by
      )
      VALUES (
        v_godown_txn, v_program_id, v_program_color_id, v_created.fabric_type,
        'GODOWN'::public.stock_location, 'GENERAL'::public.stock_component,
        v_total_meter, 0, 'Assigned fabric receipt into Godown from bill ' || v_bill, auth.uid()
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
        'program_color_id', v_created.program_color_id,
        'supplier_name', v_created.supplier_name,
        'bill_number', v_created.bill_number,
        'color_no', v_created.color_no,
        'color_name', v_created.color_name,
        'fabric_type', v_created.fabric_type,
        'roll_count', pg_catalog.array_length(v_roll_list, 1),
        'roll_meters', v_roll_list,
        'meter_qty', v_total_meter,
        'receipt_date', v_created.receipt_date,
        'status', v_created.status,
        'stock_location', CASE WHEN v_status = 'PENDING' THEN 'PENDING_STOCK' ELSE 'GODOWN' END
      ),
      CASE
        WHEN v_status = 'PENDING' THEN 'Recorded Pending Stock fabric receipt with individual roll meters'
        ELSE 'Recorded Program & Color fabric receipt into Godown with individual roll meters'
      END,
      auth.uid()
    );

    v_results := v_results || pg_catalog.jsonb_build_array(
      pg_catalog.to_jsonb(v_created)
      || pg_catalog.jsonb_build_object('fabric_receipt_meters', v_meter_json)
    );
  END LOOP;

  RETURN v_results;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `rpc_assign_pending_fabric_receipt_with_color`
--    Paired Zero-Sum Atomic Transfer: PENDING_STOCK (-m) -> GODOWN (+m)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_assign_pending_fabric_receipt_with_color(
  p_receipt_id       uuid,
  p_program_id       uuid,
  p_program_color_id uuid DEFAULT NULL,
  p_new_color_name   text DEFAULT NULL,
  p_new_color_no     text DEFAULT NULL,
  p_reason           text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_receipt      public.fabric_receipts%ROWTYPE;
  v_program      public.programs%ROWTYPE;
  v_color        public.program_colors%ROWTYPE;
  v_updated      public.fabric_receipts%ROWTYPE;
  v_target_name  text;
  v_target_no    text;
  v_no_key       text;
  v_name_key     text;
  v_txn_id       uuid;
  v_clean_note   text;
  v_roll_total   numeric(12,3);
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

  -- Prevent duplicate transfer if a PENDING_TO_GODOWN movement already exists
  IF EXISTS (
    SELECT 1 FROM public.ledger_transactions AS lt
    WHERE lt.reference_type = 'fabric_receipts'
      AND lt.reference_id = v_receipt.id
      AND lt.movement_type IN ('PENDING_TO_GODOWN', 'GODOWN_RECEIPT')
  ) THEN
    RAISE EXCEPTION 'Fabric receipt % has already been moved into Godown.',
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

  IF p_program_color_id IS NOT NULL THEN
    SELECT pc.*
      INTO v_color
    FROM public.program_colors AS pc
    WHERE pc.id = p_program_color_id
      AND pc.program_id = v_program.id
      AND pc.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected Color does not belong to Program %.', v_program.program_code
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_target_name := pg_catalog.btrim(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_new_color_name, '')), ''), v_receipt.color_name));
    v_target_no   := NULLIF(pg_catalog.btrim(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_new_color_no, '')), ''), COALESCE(v_receipt.color_no, ''))), '');
    v_no_key      := NULLIF(pg_catalog.lower(COALESCE(v_target_no, '')), '');
    v_name_key    := pg_catalog.lower(v_target_name);

    IF v_target_name = '' THEN
      RAISE EXCEPTION 'Color name is required to create a Color.' USING ERRCODE = '22023';
    END IF;

    IF v_no_key IS NOT NULL THEN
      SELECT pc.* INTO v_color
      FROM public.program_colors AS pc
      WHERE pc.program_id = v_program.id
        AND pc.color_no_key = v_no_key
        AND pc.deleted_at IS NULL
      LIMIT 1;
    ELSE
      SELECT pc.* INTO v_color
      FROM public.program_colors AS pc
      WHERE pc.program_id = v_program.id
        AND pc.color_no_key IS NULL
        AND pc.color_name_key = v_name_key
        AND pc.deleted_at IS NULL
      LIMIT 1;
    END IF;

    IF NOT FOUND THEN
      INSERT INTO public.program_colors (program_id, color_no, color_name, created_by)
      VALUES (v_program.id, v_target_no, v_target_name, auth.uid())
      RETURNING * INTO v_color;

      INSERT INTO public.audit_logs (
        entity_type, entity_id, action, old_value, new_value, reason, user_id
      )
      VALUES (
        'program_colors',
        v_color.id::text,
        'CREATE'::public.audit_action,
        NULL,
        pg_catalog.jsonb_build_object(
          'id', v_color.id,
          'program_id', v_color.program_id,
          'color_no', v_color.color_no,
          'color_name', v_color.color_name
        ),
        'Created Color while assigning Pending Stock to Godown',
        auth.uid()
      );
    END IF;
  END IF;

  -- Sum individual roll meters (fallback to receipt.meter_qty only if no child rows exist)
  SELECT COALESCE(pg_catalog.sum(frm.meter_qty), v_receipt.meter_qty)
    INTO v_roll_total
  FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = v_receipt.id;

  IF v_roll_total IS NULL OR v_roll_total <= 0 THEN
    RAISE EXCEPTION 'Receipt % has no valid roll meter total.', v_receipt.id
      USING ERRCODE = '22023';
  END IF;

  v_clean_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Moved Pending Stock to Godown: Program ' || v_program.program_code || ' / Color ' || v_color.color_name
  );

  -- Update EXISTING receipt row in place; ALL child `fabric_receipt_meters` stay intact!
  UPDATE public.fabric_receipts
  SET
    program_id       = v_program.id,
    program_color_id = v_color.id,
    status           = 'ASSIGNED',
    assigned_at      = pg_catalog.now(),
    assigned_by      = auth.uid()
  WHERE id = v_receipt.id
  RETURNING * INTO v_updated;

  -- V-06 compliant paired zero-sum transfer: PENDING_STOCK (-m) -> GODOWN (+m)
  -- Distinct locations verified; created_txid omitted so DEFAULT seals header.
  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'PENDING_TO_GODOWN', true, 'fabric_receipts', v_updated.id, v_clean_note, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type, location,
    component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, NULL, NULL, v_updated.fabric_type,
      'PENDING_STOCK'::public.stock_location, 'GENERAL'::public.stock_component,
      -v_roll_total, 0, v_clean_note, auth.uid()
    ),
    (
      v_txn_id, v_program.id, v_color.id, v_updated.fabric_type,
      'GODOWN'::public.stock_location, 'GENERAL'::public.stock_component,
      v_roll_total, 0, v_clean_note, auth.uid()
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
      'location', 'PENDING_STOCK',
      'program_id', v_receipt.program_id,
      'program_color_id', v_receipt.program_color_id
    ),
    pg_catalog.jsonb_build_object(
      'status', v_updated.status,
      'location', 'GODOWN',
      'program_id', v_updated.program_id,
      'program_code', v_program.program_code,
      'program_color_id', v_updated.program_color_id,
      'color_name', v_color.color_name,
      'meter_qty', v_roll_total,
      'assigned_at', v_updated.assigned_at
    ),
    v_clean_note,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Post Pre-Existing Unposted Assigned Receipt to Godown Once
-- -----------------------------------------------------------------------------
-- Safely handles any historical ASSIGNED receipt created before Task 5 that
-- lacks a GODOWN_RECEIPT / PENDING_TO_GODOWN ledger transaction.
CREATE OR REPLACE FUNCTION public.rpc_post_assigned_receipt_to_godown(
  p_receipt_id uuid,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_receipt    public.fabric_receipts%ROWTYPE;
  v_roll_total numeric(12,3);
  v_txn_id     uuid;
  v_note       text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can post stock into Godown.'
      USING ERRCODE = '42501';
  END IF;

  SELECT fr.* INTO v_receipt
  FROM public.fabric_receipts AS fr
  WHERE fr.id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric receipt not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_receipt.status <> 'ASSIGNED' OR v_receipt.program_id IS NULL OR v_receipt.program_color_id IS NULL THEN
    RAISE EXCEPTION 'Receipt must be assigned to a Program and Color before posting to Godown.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ledger_transactions AS lt
    WHERE lt.reference_type = 'fabric_receipts'
      AND lt.reference_id = v_receipt.id
      AND lt.movement_type IN ('GODOWN_RECEIPT', 'PENDING_TO_GODOWN')
  ) THEN
    RAISE EXCEPTION 'Receipt % is already posted to Godown.', v_receipt.id
      USING ERRCODE = '23505';
  END IF;

  SELECT COALESCE(pg_catalog.sum(frm.meter_qty), v_receipt.meter_qty)
    INTO v_roll_total
  FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = v_receipt.id;

  v_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Posted assigned receipt into Godown (bill ' || v_receipt.bill_number || ')'
  );

  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'GODOWN_RECEIPT', false, 'fabric_receipts', v_receipt.id, v_note, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type, location,
    component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_txn_id, v_receipt.program_id, v_receipt.program_color_id, v_receipt.fabric_type,
    'GODOWN'::public.stock_location, 'GENERAL'::public.stock_component,
    v_roll_total, 0, v_note, auth.uid()
  );

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'stock_ledger',
    v_txn_id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'receipt_id', v_receipt.id,
      'program_id', v_receipt.program_id,
      'program_color_id', v_receipt.program_color_id,
      'fabric_type', v_receipt.fabric_type,
      'location', 'GODOWN',
      'delta_meter', v_roll_total
    ),
    v_note,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'receipt_id', v_receipt.id,
    'transaction_id', v_txn_id,
    'location', 'GODOWN',
    'posted_meters', v_roll_total
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Curated Read RPC: `rpc_list_godown_stock()` (ADMIN & OWNER ONLY — F-03)
-- -----------------------------------------------------------------------------
-- Reads CANONICAL `public.stock_balances` (`location = 'GODOWN' AND balance_meter > 0`)
-- — NOT simply summing fabric_receipts — and attaches individual roll meter
-- details from `public.fabric_receipt_meters` (NO physical Roll Numbers).
-- Never exposes raw `stock_ledger` or `audit_logs` to OWNER.
CREATE OR REPLACE FUNCTION public.rpc_list_godown_stock()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT (app_private.is_active_admin() OR app_private.is_active_owner()) THEN
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Godown stock.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'program_id',        sb.program_id,
        'program_code',      p.program_code,
        'party_name',        p.party_name,
        'program_color_id',  sb.program_color_id,
        'color_no',          pc.color_no,
        'color_name',        pc.color_name,
        'fabric_type',       sb.display_fabric_type,
        'fabric_type_key',   sb.fabric_type_key,
        'available_meters',  sb.balance_meter,
        'available_pcs',     sb.balance_pcs,
        'last_movement_at',  sb.last_movement_at,
        'roll_count', COALESCE((
          SELECT pg_catalog.count(*)::integer
          FROM public.fabric_receipt_meters AS frm
          JOIN public.fabric_receipts AS fr ON fr.id = frm.receipt_id
          WHERE fr.status = 'ASSIGNED'
            AND fr.program_id = sb.program_id
            AND fr.program_color_id = sb.program_color_id
            AND fr.fabric_type_key = sb.fabric_type_key
        ), 0),
        'rolls', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id',           frm.id,
              'receipt_id',   fr.id,
              'entry_order',  frm.entry_order,
              'meter_qty',    frm.meter_qty,
              'bill_number',  fr.bill_number,
              'supplier_name', fr.supplier_name,
              'receipt_date', fr.receipt_date
            ) ORDER BY fr.receipt_date ASC, fr.created_at ASC, frm.entry_order ASC
          )
          FROM public.fabric_receipt_meters AS frm
          JOIN public.fabric_receipts AS fr ON fr.id = frm.receipt_id
          WHERE fr.status = 'ASSIGNED'
            AND fr.program_id = sb.program_id
            AND fr.program_color_id = sb.program_color_id
            AND fr.fabric_type_key = sb.fabric_type_key
        ), '[]'::jsonb)
      )
      ORDER BY p.program_code ASC, pc.color_name ASC, sb.display_fabric_type ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.stock_balances AS sb
  JOIN public.programs AS p ON p.id = sb.program_id
  JOIN public.program_colors AS pc ON pc.id = sb.program_color_id
  WHERE sb.location = 'GODOWN'::public.stock_location
    AND sb.balance_meter > 0;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Least-Privilege Function Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_post_assigned_receipt_to_godown(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_post_assigned_receipt_to_godown(uuid, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock()
  TO authenticated;
