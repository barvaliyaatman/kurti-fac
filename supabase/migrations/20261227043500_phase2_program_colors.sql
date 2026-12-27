-- =============================================================================
-- Kurti Factory Management App — Phase 2 Task 3: Program Color Master
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--                20261226173300_phase1_ledger_trigger_fixes.sql
--                20261226180500_phase1_service_role_grants.sql
--                20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261226185000_phase2_program_management.sql
--
-- SCOPE (Phase 2 — Task 3 ONLY):
--   1. Create `public.program_colors` — strictly scoped per `program_id`:
--      - `2005` Red and `2005-2` Red are separate rows and never merge.
--      - When `color_no` is present: unique `(program_id, lower(btrim(color_no)))`.
--      - When `color_no` is absent: unique `(program_id, lower(btrim(color_name)))`.
--      - Exposes `UNIQUE (program_id, id)` for composite foreign keys (F-01).
--   2. Add `program_color_id` to `public.fabric_receipts` with composite FK
--      `(program_id, program_color_id) -> public.program_colors(program_id, id)`
--      so a Color from Program B can NEVER be linked to Program A.
--   3. Update `app_private.guard_fabric_receipt_mutation()` so original receipt
--      fields remain immutable while PENDING -> ASSIGNED sets `program_id` and
--      `program_color_id` together (still blocking double assignment).
--   4. Add Admin-only SECURITY DEFINER RPCs (`SET search_path = ''`):
--      - `public.rpc_create_program_color(...)`
--      - `public.rpc_update_program_color(...)`
--      - `public.rpc_assign_pending_fabric_receipt_with_color(...)`
--      - Forward `CREATE OR REPLACE` of `rpc_create_fabric_bill_receipts(...)`
--        and `rpc_assign_pending_fabric_receipt(...)` supporting Color links.
--   5. Deny-by-default RLS & explicit least-privilege grants.
--
-- OUT OF SCOPE:
--   - Godown, Embroidery, Khatli, Neck, Dupatta, Cutting workflows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Program Color Master (Independent per Program ID)
-- -----------------------------------------------------------------------------
CREATE TABLE public.program_colors (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id      uuid        NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
  color_no        text,
  color_name      text        NOT NULL,
  color_no_key    text        GENERATED ALWAYS AS (NULLIF(lower(btrim(COALESCE(color_no, ''))), '')) STORED,
  color_name_key  text        GENERATED ALWAYS AS (lower(btrim(color_name))) STORED,
  created_by      uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deleted_at      timestamptz,
  deleted_by      uuid        REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delete_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT program_colors_name_not_blank CHECK (btrim(color_name) <> ''),
  CONSTRAINT program_colors_program_id_id_key UNIQUE (program_id, id)
);

-- Rule 5: When Color Number IS present, it is the primary unique identity within the Program.
CREATE UNIQUE INDEX uq_program_colors_program_color_no
  ON public.program_colors (program_id, color_no_key)
  WHERE color_no_key IS NOT NULL AND deleted_at IS NULL;

-- Rule 6: When Color Number IS absent, normalized Color Name prevents duplicates within the Program.
CREATE UNIQUE INDEX uq_program_colors_program_color_name_no_num
  ON public.program_colors (program_id, color_name_key)
  WHERE color_no_key IS NULL AND deleted_at IS NULL;

CREATE INDEX idx_program_colors_program_created
  ON public.program_colors (program_id, created_at ASC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_program_colors_updated_at
  BEFORE UPDATE ON public.program_colors
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Link Fabric Receipts to Program Color with Composite FK (F-01)
-- -----------------------------------------------------------------------------
ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS program_color_id uuid;

ALTER TABLE public.fabric_receipts
  DROP CONSTRAINT IF EXISTS fk_fabric_receipts_program_color_pair;

ALTER TABLE public.fabric_receipts
  ADD CONSTRAINT fk_fabric_receipts_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT;

ALTER TABLE public.fabric_receipts
  DROP CONSTRAINT IF EXISTS fabric_receipts_pending_no_color;

ALTER TABLE public.fabric_receipts
  ADD CONSTRAINT fabric_receipts_pending_no_color
    CHECK (status <> 'PENDING' OR program_color_id IS NULL);

CREATE INDEX IF NOT EXISTS idx_fabric_receipts_program_color_date
  ON public.fabric_receipts (program_color_id, receipt_date DESC, created_at DESC)
  WHERE program_color_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 3. Guard Trigger Update (Original Receipt Fields Remain Immutable)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.guard_fabric_receipt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Receipt identity and original bill/fabric values are immutable history.
  IF NEW.id               IS DISTINCT FROM OLD.id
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

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Create Program Color
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_program_color(
  p_program_id uuid,
  p_color_name text,
  p_color_no   text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name      text;
  v_no        text;
  v_no_key    text;
  v_name_key  text;
  v_created   public.program_colors%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can add Colors to a Program.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE p.id = p_program_id AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Selected Program does not exist or is deleted.'
      USING ERRCODE = '22023';
  END IF;

  v_name := pg_catalog.btrim(COALESCE(p_color_name, ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Color name is required.' USING ERRCODE = '22023';
  END IF;

  v_no       := NULLIF(pg_catalog.btrim(COALESCE(p_color_no, '')), '');
  v_no_key   := NULLIF(pg_catalog.lower(COALESCE(v_no, '')), '');
  v_name_key := pg_catalog.lower(v_name);

  IF v_no_key IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.program_colors AS pc
      WHERE pc.program_id = p_program_id
        AND pc.color_no_key = v_no_key
        AND pc.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Color Number "%" already exists in this Program.', v_no
        USING ERRCODE = '23505';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.program_colors AS pc
      WHERE pc.program_id = p_program_id
        AND pc.color_no_key IS NULL
        AND pc.color_name_key = v_name_key
        AND pc.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Color "%" (without Color Number) already exists in this Program.', v_name
        USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.program_colors (
    program_id, color_no, color_name, created_by
  )
  VALUES (
    p_program_id, v_no, v_name, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'program_colors',
    v_created.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'program_id', v_created.program_id,
      'color_no', v_created.color_no,
      'color_name', v_created.color_name
    ),
    'Admin added Program Color',
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Update Program Color (Color No. & Name within Same Program)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_program_color(
  p_color_id   uuid,
  p_color_name text,
  p_color_no   text DEFAULT NULL,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.program_colors%ROWTYPE;
  v_updated  public.program_colors%ROWTYPE;
  v_name     text;
  v_no       text;
  v_no_key   text;
  v_name_key text;
  v_note     text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can edit Program Colors.'
      USING ERRCODE = '42501';
  END IF;

  IF p_color_id IS NULL THEN
    RAISE EXCEPTION 'Color ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT pc.*
    INTO v_existing
  FROM public.program_colors AS pc
  WHERE pc.id = p_color_id
    AND pc.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program Color not found.' USING ERRCODE = 'P0002';
  END IF;

  v_name := pg_catalog.btrim(COALESCE(p_color_name, ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Color name is required.' USING ERRCODE = '22023';
  END IF;

  v_no       := NULLIF(pg_catalog.btrim(COALESCE(p_color_no, '')), '');
  v_no_key   := NULLIF(pg_catalog.lower(COALESCE(v_no, '')), '');
  v_name_key := pg_catalog.lower(v_name);

  IF v_no_key IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.program_colors AS pc
      WHERE pc.program_id = v_existing.program_id
        AND pc.id <> v_existing.id
        AND pc.color_no_key = v_no_key
        AND pc.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Color Number "%" already exists in this Program.', v_no
        USING ERRCODE = '23505';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.program_colors AS pc
      WHERE pc.program_id = v_existing.program_id
        AND pc.id <> v_existing.id
        AND pc.color_no_key IS NULL
        AND pc.color_name_key = v_name_key
        AND pc.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Color "%" (without Color Number) already exists in this Program.', v_name
        USING ERRCODE = '23505';
    END IF;
  END IF;

  UPDATE public.program_colors
  SET
    color_no   = v_no,
    color_name = v_name
  WHERE id = v_existing.id
  RETURNING * INTO v_updated;

  v_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Admin updated Program Color'
  );

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'program_colors',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'color_no', v_existing.color_no,
      'color_name', v_existing.color_name
    ),
    pg_catalog.jsonb_build_object(
      'color_no', v_updated.color_no,
      'color_name', v_updated.color_name
    ),
    v_note,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Forward Update: Multi-Line Fabric Bill Receipts (Supports program_color_id)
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
  v_meter_qty        numeric(12,3);
  v_remarks          text;
  v_status           text;
  v_assigned_at      timestamptz;
  v_assigned_by      uuid;
  v_created          public.fabric_receipts%ROWTYPE;
  v_results          jsonb := '[]'::jsonb;
  v_pending_txn      uuid := NULL;
  v_line_key         uuid;
  v_existing_row     public.fabric_receipts%ROWTYPE;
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
      RETURN pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(v_existing_row));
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

    IF NULLIF(pg_catalog.btrim(COALESCE(v_line->>'program_id', '')), '') IS NULL THEN
      -- Pending Stock: preserve entered Color No. & Color Name without creating Program Color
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
        -- Preserve snapshot values from the selected Program Color if omitted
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
        'program_color_id', v_created.program_color_id,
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
        ELSE 'Recorded Program & Color assigned fabric receipt'
      END,
      auth.uid()
    );

    v_results := v_results || pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(v_created));
  END LOOP;

  RETURN v_results;
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Admin-Only RPC: Assign Pending Receipt to Program + Color (In Place!)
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
  v_receipt        public.fabric_receipts%ROWTYPE;
  v_program        public.programs%ROWTYPE;
  v_color          public.program_colors%ROWTYPE;
  v_updated        public.fabric_receipts%ROWTYPE;
  v_target_name    text;
  v_target_no      text;
  v_no_key         text;
  v_name_key       text;
  v_txn_id         uuid;
  v_clean_note     text;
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

  SELECT p.*
    INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target Program does not exist or is deleted.' USING ERRCODE = '22023';
  END IF;

  -- Link existing Program Color OR create a new Program Color strictly inside p_program_id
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
        'Created Color while assigning Pending Stock receipt',
        auth.uid()
      );
    END IF;
  END IF;

  v_clean_note := COALESCE(
    NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''),
    'Assigned Pending Stock receipt to Program ' || v_program.program_code || ' / Color ' || v_color.color_name
  );

  -- Update EXISTING receipt row in place; original bill/supplier/color/meter fields preserved!
  UPDATE public.fabric_receipts
  SET
    program_id       = v_program.id,
    program_color_id = v_color.id,
    status           = 'ASSIGNED',
    assigned_at      = pg_catalog.now(),
    assigned_by      = auth.uid()
  WHERE id = v_receipt.id
  RETURNING * INTO v_updated;

  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'PENDING_ASSIGNED', false, 'fabric_receipts', v_updated.id, v_clean_note, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type, location,
    component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_txn_id, NULL, NULL, v_updated.fabric_type,
    'PENDING_STOCK'::public.stock_location, 'GENERAL'::public.stock_component,
    -v_updated.meter_qty, 0, v_clean_note, auth.uid()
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
      'program_id', v_receipt.program_id,
      'program_color_id', v_receipt.program_color_id
    ),
    pg_catalog.jsonb_build_object(
      'status', v_updated.status,
      'program_id', v_updated.program_id,
      'program_code', v_program.program_code,
      'program_color_id', v_updated.program_color_id,
      'color_name', v_color.color_name,
      'assigned_at', v_updated.assigned_at
    ),
    v_clean_note,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- Keep legacy 3-arg wrapper delegating cleanly to the Color-aware RPC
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
BEGIN
  RETURN public.rpc_assign_pending_fabric_receipt_with_color(
    p_receipt_id, p_program_id, NULL, NULL, NULL, p_reason
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Row Level Security & Explicit Least-Privilege Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.program_colors ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.program_colors FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.program_colors TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.program_colors TO service_role;

CREATE POLICY program_colors_select_active
  ON public.program_colors
  FOR SELECT
  TO authenticated
  USING (app_private.is_authenticated_active());

REVOKE ALL ON FUNCTION public.rpc_create_program_color(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_program_color(uuid, text, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_program_color(uuid, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_program_color(uuid, text, text, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_assign_pending_fabric_receipt_with_color(uuid, uuid, uuid, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_assign_pending_fabric_receipt_with_color(uuid, uuid, uuid, text, text, text)
  TO authenticated;
