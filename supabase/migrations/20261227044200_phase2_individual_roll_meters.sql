-- =============================================================================
-- Kurti Factory Management App — Phase 2 Task 4: Individual Roll Meter Entries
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
--
-- BUSINESS CORRECTION:
--   Fabric is received in physical rolls. For each Bill -> Program -> Color ->
--   Fabric Type receipt, store EVERY roll's meter quantity as an independently
--   identifiable record — NOT just one combined total.
--     Example: 75.50 m + 100.50 m + 80.00 m = 256.00 m
--     -> 1 `public.fabric_receipts` header row (`meter_qty = 256.000`)
--     -> 3 independent `public.fabric_receipt_meters` rows (75.500, 100.500, 80.000)
--   NO physical Roll Number column or user-visible Roll ID.
--
-- BACKWARD COMPATIBILITY:
--   - Reuses `public.fabric_receipts` so Pending Stock assignment updates the
--     existing header row in place and automatically preserves ALL child roll
--     meter rows without duplicating or combining them.
--   - Existing `public.fabric_receipts` rows (if any) are backfilled with one
--     `public.fabric_receipt_meters` row (`entry_order = 1`) preserving the
--     exact original `meter_qty`.
--   - `rpc_create_fabric_bill_receipts` accepts `roll_meters` (preferred array)
--     OR legacy single `meter_qty` (wrapped as a 1-roll array).
--
-- SECURITY:
--   - `public.fabric_receipt_meters` is immutable (UPDATE/DELETE/TRUNCATE
--     blocked by `app_private.prevent_immutable_mutation()`).
--   - RLS enabled, explicit least-privilege grants, Admin-only RPC writes.
--   - Does NOT execute SQL against live Supabase or modify earlier migrations.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Independent Individual Roll Meter Child Table (NO Roll Number!)
-- -----------------------------------------------------------------------------
CREATE TABLE public.fabric_receipt_meters (
  id           uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id   uuid          NOT NULL REFERENCES public.fabric_receipts(id) ON DELETE RESTRICT,
  entry_order  integer       NOT NULL,
  meter_qty    numeric(12,3) NOT NULL,
  created_by   uuid          NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at   timestamptz   NOT NULL DEFAULT now(),

  CONSTRAINT fabric_receipt_meters_order_positive CHECK (entry_order >= 1),
  CONSTRAINT fabric_receipt_meters_qty_positive   CHECK (meter_qty > 0),
  CONSTRAINT fabric_receipt_meters_order_unique   UNIQUE (receipt_id, entry_order)
);

CREATE INDEX idx_fabric_receipt_meters_receipt_order
  ON public.fabric_receipt_meters (receipt_id, entry_order ASC);

-- Individual roll meter entries are immutable history (never silently merged/edited/deleted).
CREATE TRIGGER trg_fabric_receipt_meters_immutable_row
  BEFORE UPDATE OR DELETE ON public.fabric_receipt_meters
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_fabric_receipt_meters_immutable_truncate
  BEFORE TRUNCATE ON public.fabric_receipt_meters
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 2. Backfill Compatibility for Any Pre-Existing `fabric_receipts` Rows
-- -----------------------------------------------------------------------------
INSERT INTO public.fabric_receipt_meters (
  receipt_id, entry_order, meter_qty, created_by, created_at
)
SELECT
  fr.id,
  1,
  fr.meter_qty,
  fr.created_by,
  fr.created_at
FROM public.fabric_receipts AS fr
WHERE NOT EXISTS (
  SELECT 1 FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = fr.id
);

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `rpc_create_fabric_bill_receipts` Stores Individual Rolls
-- -----------------------------------------------------------------------------
-- Each item in `p_lines` supports:
--   {
--     program_id       (uuid|null),
--     program_color_id (uuid|null),
--     color_no         (text|null),
--     color_name       (text),
--     fabric_type      (text),
--     roll_meters      (number[] — each > 0; preferred),
--     meter_qty        (number > 0 — legacy single-roll fallback),
--     remarks          (text|null)
--   }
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

    -- Resolve Program & Color (Pending Stock leaves both NULL and preserves text)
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

    -- Insert receipt header with calculated total from individual rolls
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

    -- Insert EVERY physical roll meter quantity as its own immutable child record
    v_meter_json := '[]'::jsonb;
    v_roll_order := 0;
    FOREACH v_roll_val IN ARRAY v_roll_list
    LOOP
      v_roll_order := v_roll_order + 1;
      INSERT INTO public.fabric_receipt_meters (
        receipt_id,
        entry_order,
        meter_qty,
        created_by
      )
      VALUES (
        v_created.id,
        v_roll_order,
        v_roll_val,
        auth.uid()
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

    -- Post PENDING_STOCK ledger entry using calculated total of individual rolls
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
        v_total_meter,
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
        'status', v_created.status
      ),
      CASE
        WHEN v_status = 'PENDING' THEN 'Recorded Pending Stock fabric receipt with individual roll meters'
        ELSE 'Recorded Program & Color fabric receipt with individual roll meters'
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
-- 4. Row Level Security & Explicit Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.fabric_receipt_meters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fabric_receipt_meters FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fabric_receipt_meters TO authenticated;
GRANT SELECT, INSERT ON TABLE public.fabric_receipt_meters TO service_role;

CREATE POLICY fabric_receipt_meters_select_active
  ON public.fabric_receipt_meters
  FOR SELECT
  TO authenticated
  USING (app_private.is_authenticated_active());
