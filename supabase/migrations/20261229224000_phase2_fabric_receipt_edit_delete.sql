-- =============================================================================
-- Kurti Factory ERP — Safe Transactional Fabric Entry Edit & Delete
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261227043500_phase2_program_colors.sql
--                20261227044200_phase2_individual_roll_meters.sql
--                20261227045000_phase2_godown_stock_management.sql
--                20261227051500_phase3_neck_dupatta_issues.sql
--
-- SAFETY GUARANTEES:
--   1. Append-only stock ledger: edits post an atomic REVERSAL + REPOST pair;
--      deletes post an atomic REVERSAL. Ledger & audit rows are NEVER deleted.
--   2. Soft-delete ONLY on individual `public.fabric_receipts` rows — never
--      deletes the entire bill or hard-deletes roll/audit history.
--   3. Strict issued/balance safety guards:
--      - Blocks edit or delete if ANY `neck_dupatta_issues` exist for the
--        receipt's (program_id, program_color_id, fabric_type_key).
--      - Locks the canonical `stock_balances` row `FOR UPDATE` and blocks if
--        `balance_meter < OLD.meter_qty` (stock already issued/allocated/moved).
--   4. Direct table mutations remain strictly blocked by trigger guards unless
--      performed inside these Admin-only SECURITY DEFINER RPCs via transaction-
--      local flag `app.fabric_rpc_edit = '1'`.
--   5. Zero DROP TABLE, TRUNCATE TABLE, or ledger DELETE statements.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Additive Columns for Soft-Delete & Optional Bill Date
-- -----------------------------------------------------------------------------
ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS bill_date date;

ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS delete_reason text;

CREATE INDEX IF NOT EXISTS idx_fabric_receipts_active
  ON public.fabric_receipts (receipt_date DESC, created_at DESC)
  WHERE deleted_at IS NULL;

-- -----------------------------------------------------------------------------
-- 2. Scoped Mutation Guards (Direct Writes Stay Blocked; Only Trusted RPCs Pass)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.guard_fabric_receipt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Trusted Admin-only RPCs (`rpc_edit_fabric_receipt`, `rpc_delete_fabric_receipt`)
  -- set a transaction-local flag so normal direct updates remain strictly blocked.
  IF pg_catalog.current_setting('app.fabric_rpc_edit', true) = '1' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Fabric receipt identity fields cannot be changed.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id               IS DISTINCT FROM OLD.id
     OR NEW.supplier_name IS DISTINCT FROM OLD.supplier_name
     OR NEW.bill_number   IS DISTINCT FROM OLD.bill_number
     OR NEW.bill_date     IS DISTINCT FROM OLD.bill_date
     OR NEW.color_no      IS DISTINCT FROM OLD.color_no
     OR NEW.color_name    IS DISTINCT FROM OLD.color_name
     OR NEW.fabric_type   IS DISTINCT FROM OLD.fabric_type
     OR NEW.meter_qty     IS DISTINCT FROM OLD.meter_qty
     OR NEW.receipt_date  IS DISTINCT FROM OLD.receipt_date
     OR NEW.remarks       IS DISTINCT FROM OLD.remarks
     OR NEW.deleted_at    IS DISTINCT FROM OLD.deleted_at
     OR NEW.deleted_by    IS DISTINCT FROM OLD.deleted_by
     OR NEW.delete_reason IS DISTINCT FROM OLD.delete_reason
     OR NEW.created_by    IS DISTINCT FROM OLD.created_by
     OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Original fabric receipt fields cannot be modified directly. Use the Admin Edit/Delete RPC.'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'ASSIGNED' AND NEW.status <> 'ASSIGNED' THEN
    RAISE EXCEPTION 'Assigned fabric receipts cannot revert to PENDING directly.'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'ASSIGNED' AND (
    NEW.program_id IS DISTINCT FROM OLD.program_id
    OR NEW.program_color_id IS DISTINCT FROM OLD.program_color_id
    OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
    OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
  ) THEN
    RAISE EXCEPTION 'Already assigned fabric receipt cannot be reassigned directly.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_fabric_receipt_mutation()
  FROM PUBLIC, anon, authenticated;

-- Scoped guard ONLY for `public.fabric_receipt_meters` (keeps `prevent_immutable_mutation()`
-- untouched for `stock_ledger` and `audit_logs`).
CREATE OR REPLACE FUNCTION app_private.guard_fabric_receipt_meters_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF pg_catalog.current_setting('app.fabric_rpc_edit', true) = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Individual roll meter entries cannot be modified or deleted directly. Use the Admin Edit RPC.'
    USING ERRCODE = '22023';
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_fabric_receipt_meters_mutation()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_fabric_receipt_meters_immutable_row ON public.fabric_receipt_meters;
CREATE TRIGGER trg_fabric_receipt_meters_immutable_row
  BEFORE UPDATE OR DELETE ON public.fabric_receipt_meters
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_fabric_receipt_meters_mutation();

-- -----------------------------------------------------------------------------
-- 3. Admin-Only RPC: Edit a Single Fabric Receipt (Atomic Reversal + Repost)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_edit_fabric_receipt(
  p_receipt_id       uuid,
  p_supplier_name    text,
  p_bill_number      text,
  p_bill_date        date,
  p_receipt_date     date,
  p_program_id       uuid,
  p_program_color_id uuid,
  p_color_no         text,
  p_color_name       text,
  p_fabric_type      text,
  p_roll_meters      jsonb,
  p_remarks          text DEFAULT NULL,
  p_reason           text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old            public.fabric_receipts%ROWTYPE;
  v_old_rolls      jsonb;
  v_old_bal        public.stock_balances%ROWTYPE;
  v_old_loc        public.stock_location;
  v_new_loc        public.stock_location;
  v_supplier       text;
  v_bill           text;
  v_fabric_type    text;
  v_color_no       text;
  v_color_name     text;
  v_remarks        text;
  v_reason         text;
  v_new_status     text;
  v_color_row      public.program_colors%ROWTYPE;
  v_roll_elem      jsonb;
  v_roll_val       numeric(12,3);
  v_roll_list      numeric(12,3)[] := ARRAY[]::numeric(12,3)[];
  v_new_total      numeric(12,3) := 0;
  v_roll_order     integer := 0;
  v_rev_txn        uuid;
  v_repost_txn     uuid;
  v_updated        public.fabric_receipts%ROWTYPE;
  v_new_rolls      jsonb;
  v_issue_exists   boolean := false;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can edit fabric entries.'
      USING ERRCODE = '42501';
  END IF;

  IF p_receipt_id IS NULL THEN
    RAISE EXCEPTION 'Fabric receipt ID is required.' USING ERRCODE = '22023';
  END IF;

  v_supplier    := pg_catalog.btrim(COALESCE(p_supplier_name, ''));
  v_bill        := pg_catalog.btrim(COALESCE(p_bill_number, ''));
  v_fabric_type := pg_catalog.btrim(COALESCE(p_fabric_type, ''));
  v_color_no    := NULLIF(pg_catalog.btrim(COALESCE(p_color_no, '')), '');
  v_color_name  := pg_catalog.btrim(COALESCE(p_color_name, ''));
  v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_reason      := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Admin edited fabric entry');

  IF v_supplier = '' THEN RAISE EXCEPTION 'Supplier name is required.' USING ERRCODE = '22023'; END IF;
  IF v_bill = '' THEN RAISE EXCEPTION 'Bill number is required.' USING ERRCODE = '22023'; END IF;
  IF p_receipt_date IS NULL THEN RAISE EXCEPTION 'Received date is required.' USING ERRCODE = '22023'; END IF;
  IF v_fabric_type = '' THEN RAISE EXCEPTION 'Fabric type is required.' USING ERRCODE = '22023'; END IF;

  IF p_roll_meters IS NULL OR pg_catalog.jsonb_typeof(p_roll_meters) <> 'array'
     OR pg_catalog.jsonb_array_length(p_roll_meters) = 0 THEN
    RAISE EXCEPTION 'At least one roll meter value is required.' USING ERRCODE = '22023';
  END IF;

  FOR v_roll_elem IN SELECT * FROM pg_catalog.jsonb_array_elements(p_roll_meters)
  LOOP
    BEGIN
      v_roll_val := (v_roll_elem #>> '{}')::numeric(12,3);
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Each roll meter value must be a valid number.' USING ERRCODE = '22023';
    END;
    IF v_roll_val IS NULL OR v_roll_val <= 0 THEN
      RAISE EXCEPTION 'Each roll meter value must be greater than 0.' USING ERRCODE = '22023';
    END IF;
    v_roll_list := pg_catalog.array_append(v_roll_list, v_roll_val);
    v_new_total := v_new_total + v_roll_val;
  END LOOP;

  -- Lock target receipt row
  SELECT fr.* INTO v_old
  FROM public.fabric_receipts AS fr
  WHERE fr.id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric entry not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This fabric entry has already been deleted and cannot be edited.'
      USING ERRCODE = '22023';
  END IF;

  -- Validate new Design / Color pair
  IF p_program_id IS NULL THEN
    v_new_status := 'PENDING';
    v_new_loc    := 'PENDING_STOCK'::public.stock_location;
    IF v_color_name = '' THEN
      RAISE EXCEPTION 'Color name is required for Pending Stock.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.programs AS p
      WHERE p.id = p_program_id AND p.deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'Selected Design does not exist or is deleted.' USING ERRCODE = '22023';
    END IF;

    IF p_program_color_id IS NULL THEN
      RAISE EXCEPTION 'Select a Color for the assigned Design.' USING ERRCODE = '22023';
    END IF;

    SELECT pc.* INTO v_color_row
    FROM public.program_colors AS pc
    WHERE pc.id = p_program_color_id
      AND pc.program_id = p_program_id
      AND pc.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected Color does not belong to the specified Design.' USING ERRCODE = '22023';
    END IF;

    v_color_no   := v_color_row.color_no;
    v_color_name := v_color_row.color_name;
    v_new_status := 'ASSIGNED';
    v_new_loc    := 'GODOWN'::public.stock_location;
  END IF;

  -- SAFETY CHECK: Block edit if OLD stock was already partially or fully issued/moved.
  IF v_old.status = 'ASSIGNED' THEN
    v_old_loc := 'GODOWN'::public.stock_location;

    SELECT EXISTS (
      SELECT 1 FROM public.neck_dupatta_issues AS ndi
      WHERE ndi.program_id = v_old.program_id
        AND ndi.program_color_id = v_old.program_color_id
        AND ndi.fabric_type_key = v_old.fabric_type_key
    ) INTO v_issue_exists;

    IF v_issue_exists THEN
      RAISE EXCEPTION 'Cannot edit this fabric entry because Neck/Dupatta stock has already been issued for this Design / Color / Fabric Type. Existing issue history must stay intact.'
        USING ERRCODE = '22023';
    END IF;

    SELECT sb.* INTO v_old_bal
    FROM public.stock_balances AS sb
    WHERE sb.program_id = v_old.program_id
      AND sb.program_color_id = v_old.program_color_id
      AND sb.fabric_type_key = v_old.fabric_type_key
      AND sb.location = 'GODOWN'::public.stock_location
      AND sb.component = 'GENERAL'::public.stock_component
    FOR UPDATE;
  ELSE
    v_old_loc := 'PENDING_STOCK'::public.stock_location;

    SELECT sb.* INTO v_old_bal
    FROM public.stock_balances AS sb
    WHERE sb.program_id IS NULL
      AND sb.program_color_id IS NULL
      AND sb.fabric_type_key = v_old.fabric_type_key
      AND sb.location = 'PENDING_STOCK'::public.stock_location
      AND sb.component = 'GENERAL'::public.stock_component
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR v_old_bal.balance_meter < v_old.meter_qty THEN
    RAISE EXCEPTION 'Cannot edit this fabric entry safely because current available stock (% m) is less than the original receipt quantity (% m).',
      COALESCE(v_old_bal.balance_meter, 0), v_old.meter_qty
      USING ERRCODE = '22023';
  END IF;

  -- Capture old rolls for audit log
  SELECT COALESCE(
    pg_catalog.jsonb_agg(frm.meter_qty ORDER BY frm.entry_order),
    '[]'::jsonb
  ) INTO v_old_rolls
  FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = v_old.id;

  -- 1) Append-only REVERSAL of original stock posting
  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'RECEIPT_EDIT_REVERSAL', false, 'fabric_receipts', v_old.id, v_reason, auth.uid()
  )
  RETURNING id INTO v_rev_txn;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_rev_txn,
    v_old.program_id,
    v_old.program_color_id,
    v_old.fabric_type,
    v_old_loc,
    'GENERAL'::public.stock_component,
    -v_old.meter_qty,
    0,
    'Edit reversal: ' || v_reason,
    auth.uid()
  );

  -- 2) Append-only REPOST of updated stock posting
  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'RECEIPT_EDIT_REPOST', false, 'fabric_receipts', v_old.id, v_reason, auth.uid()
  )
  RETURNING id INTO v_repost_txn;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_repost_txn,
    p_program_id,
    p_program_color_id,
    v_fabric_type,
    v_new_loc,
    'GENERAL'::public.stock_component,
    v_new_total,
    0,
    'Edit repost: ' || v_reason,
    auth.uid()
  );

  -- 3) Update receipt header & individual rolls under transaction-local RPC guard
  PERFORM pg_catalog.set_config('app.fabric_rpc_edit', '1', true);

  DELETE FROM public.fabric_receipt_meters WHERE receipt_id = v_old.id;

  FOREACH v_roll_val IN ARRAY v_roll_list
  LOOP
    v_roll_order := v_roll_order + 1;
    INSERT INTO public.fabric_receipt_meters (receipt_id, entry_order, meter_qty, created_by)
    VALUES (v_old.id, v_roll_order, v_roll_val, auth.uid());
  END LOOP;

  UPDATE public.fabric_receipts
  SET
    supplier_name    = v_supplier,
    bill_number      = v_bill,
    bill_date        = p_bill_date,
    receipt_date     = p_receipt_date,
    program_id       = p_program_id,
    program_color_id = p_program_color_id,
    color_no         = v_color_no,
    color_name       = v_color_name,
    fabric_type      = v_fabric_type,
    meter_qty        = v_new_total,
    remarks          = v_remarks,
    status           = v_new_status,
    assigned_at      = CASE WHEN v_new_status = 'ASSIGNED' THEN COALESCE(v_old.assigned_at, now()) ELSE NULL END,
    assigned_by      = CASE WHEN v_new_status = 'ASSIGNED' THEN COALESCE(v_old.assigned_by, auth.uid()) ELSE NULL END
  WHERE id = v_old.id
  RETURNING * INTO v_updated;

  PERFORM pg_catalog.set_config('app.fabric_rpc_edit', '0', true);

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
  ) INTO v_new_rolls
  FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = v_updated.id;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_receipts',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'supplier_name', v_old.supplier_name,
      'bill_number', v_old.bill_number,
      'bill_date', v_old.bill_date,
      'receipt_date', v_old.receipt_date,
      'program_id', v_old.program_id,
      'program_color_id', v_old.program_color_id,
      'color_no', v_old.color_no,
      'color_name', v_old.color_name,
      'fabric_type', v_old.fabric_type,
      'meter_qty', v_old.meter_qty,
      'roll_meters', v_old_rolls,
      'remarks', v_old.remarks
    ),
    pg_catalog.jsonb_build_object(
      'supplier_name', v_updated.supplier_name,
      'bill_number', v_updated.bill_number,
      'bill_date', v_updated.bill_date,
      'receipt_date', v_updated.receipt_date,
      'program_id', v_updated.program_id,
      'program_color_id', v_updated.program_color_id,
      'color_no', v_updated.color_no,
      'color_name', v_updated.color_name,
      'fabric_type', v_updated.fabric_type,
      'meter_qty', v_updated.meter_qty,
      'roll_meters', pg_catalog.to_jsonb(v_roll_list),
      'remarks', v_updated.remarks,
      'reversal_txn_id', v_rev_txn,
      'repost_txn_id', v_repost_txn
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated)
    || pg_catalog.jsonb_build_object('fabric_receipt_meters', v_new_rolls);
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Soft-Delete a Single Fabric Receipt (Atomic Reversal)
--    Never deletes the whole bill, roll rows, or ledger/audit history.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_delete_fabric_receipt(
  p_receipt_id uuid,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old          public.fabric_receipts%ROWTYPE;
  v_old_bal      public.stock_balances%ROWTYPE;
  v_old_loc      public.stock_location;
  v_old_rolls    jsonb;
  v_reason       text;
  v_rev_txn      uuid;
  v_deleted      public.fabric_receipts%ROWTYPE;
  v_issue_exists boolean := false;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can delete fabric entries.'
      USING ERRCODE = '42501';
  END IF;

  IF p_receipt_id IS NULL THEN
    RAISE EXCEPTION 'Fabric receipt ID is required.' USING ERRCODE = '22023';
  END IF;

  v_reason := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Admin deleted incorrect fabric entry');

  SELECT fr.* INTO v_old
  FROM public.fabric_receipts AS fr
  WHERE fr.id = p_receipt_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric entry not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'This fabric entry is already deleted.' USING ERRCODE = '22023';
  END IF;

  -- SAFETY CHECK: Block delete if stock was already issued or insufficient balance remains.
  IF v_old.status = 'ASSIGNED' THEN
    v_old_loc := 'GODOWN'::public.stock_location;

    SELECT EXISTS (
      SELECT 1 FROM public.neck_dupatta_issues AS ndi
      WHERE ndi.program_id = v_old.program_id
        AND ndi.program_color_id = v_old.program_color_id
        AND ndi.fabric_type_key = v_old.fabric_type_key
    ) INTO v_issue_exists;

    IF v_issue_exists THEN
      RAISE EXCEPTION 'Cannot delete this fabric entry because Neck/Dupatta stock has already been issued for this Design / Color / Fabric Type. Existing issue history must stay intact.'
        USING ERRCODE = '22023';
    END IF;

    SELECT sb.* INTO v_old_bal
    FROM public.stock_balances AS sb
    WHERE sb.program_id = v_old.program_id
      AND sb.program_color_id = v_old.program_color_id
      AND sb.fabric_type_key = v_old.fabric_type_key
      AND sb.location = 'GODOWN'::public.stock_location
      AND sb.component = 'GENERAL'::public.stock_component
    FOR UPDATE;
  ELSE
    v_old_loc := 'PENDING_STOCK'::public.stock_location;

    SELECT sb.* INTO v_old_bal
    FROM public.stock_balances AS sb
    WHERE sb.program_id IS NULL
      AND sb.program_color_id IS NULL
      AND sb.fabric_type_key = v_old.fabric_type_key
      AND sb.location = 'PENDING_STOCK'::public.stock_location
      AND sb.component = 'GENERAL'::public.stock_component
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR v_old_bal.balance_meter < v_old.meter_qty THEN
    RAISE EXCEPTION 'Cannot delete this fabric entry safely because current available stock (% m) is less than this entry quantity (% m).',
      COALESCE(v_old_bal.balance_meter, 0), v_old.meter_qty
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(frm.meter_qty ORDER BY frm.entry_order),
    '[]'::jsonb
  ) INTO v_old_rolls
  FROM public.fabric_receipt_meters AS frm
  WHERE frm.receipt_id = v_old.id;

  -- Append-only reversal in canonical stock ledger
  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer, reference_type, reference_id, reason, created_by
  )
  VALUES (
    'RECEIPT_DELETE_REVERSAL', false, 'fabric_receipts', v_old.id, v_reason, auth.uid()
  )
  RETURNING id INTO v_rev_txn;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_rev_txn,
    v_old.program_id,
    v_old.program_color_id,
    v_old.fabric_type,
    v_old_loc,
    'GENERAL'::public.stock_component,
    -v_old.meter_qty,
    0,
    'Delete reversal: ' || v_reason,
    auth.uid()
  );

  -- Soft-delete ONLY this single receipt row (roll history remains preserved for audit)
  PERFORM pg_catalog.set_config('app.fabric_rpc_edit', '1', true);

  UPDATE public.fabric_receipts
  SET
    deleted_at    = now(),
    deleted_by    = auth.uid(),
    delete_reason = v_reason
  WHERE id = v_old.id
  RETURNING * INTO v_deleted;

  PERFORM pg_catalog.set_config('app.fabric_rpc_edit', '0', true);

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_receipts',
    v_deleted.id::text,
    'SOFT_DELETE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'supplier_name', v_old.supplier_name,
      'bill_number', v_old.bill_number,
      'bill_date', v_old.bill_date,
      'receipt_date', v_old.receipt_date,
      'program_id', v_old.program_id,
      'program_color_id', v_old.program_color_id,
      'color_no', v_old.color_no,
      'color_name', v_old.color_name,
      'fabric_type', v_old.fabric_type,
      'meter_qty', v_old.meter_qty,
      'roll_meters', v_old_rolls,
      'status', v_old.status
    ),
    pg_catalog.jsonb_build_object(
      'deleted_at', v_deleted.deleted_at,
      'deleted_by', v_deleted.deleted_by,
      'delete_reason', v_deleted.delete_reason,
      'reversal_txn_id', v_rev_txn
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_deleted.id,
    'bill_number', v_deleted.bill_number,
    'supplier_name', v_deleted.supplier_name,
    'meter_qty', v_deleted.meter_qty,
    'reversal_txn_id', v_rev_txn,
    'deleted_at', v_deleted.deleted_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_edit_fabric_receipt(uuid, text, text, date, date, uuid, uuid, text, text, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_edit_fabric_receipt(uuid, text, text, date, date, uuid, uuid, text, text, text, jsonb, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_delete_fabric_receipt(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_fabric_receipt(uuid, text) TO authenticated;
