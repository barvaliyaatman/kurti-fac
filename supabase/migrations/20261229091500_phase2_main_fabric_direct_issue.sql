-- =============================================================================
-- Kurti Factory ERP — Main Fabric Selection & Direct Neck/Dupatta Issue
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261227043500_phase2_program_colors.sql
--                20261227053000_phase3_component_stock_allocation.sql
--                20261227060000_phase3_neck_dupatta_returns.sql
--
-- BUSINESS RULES:
--   1. Each Design Color (`public.program_colors`) stores at most ONE active
--      Main Fabric (`main_fabric_type` / generated `main_fabric_type_key`).
--   2. Only the Color's Main Fabric may be used for Neck or Dupatta issues.
--      Non-main fabrics are strictly rejected at the database level.
--   3. Removes the intermediate GENERAL -> NECK/DUPATTA allocation requirement:
--      - `rpc_create_neck_dupatta_issue(...)` debits GODOWN `GENERAL` directly
--        and credits EMBROIDERY_PENDING / KHATLI_PENDING (`NECK` | `DUPATTA`).
--      - `rpc_create_neck_dupatta_return(...)` debits EMBROIDERY_PENDING /
--        KHATLI_PENDING (`NECK` | `DUPATTA`) and credits GODOWN `GENERAL`
--        directly back into the exact same Main Fabric balance.
--   4. Atomic zero-sum transfer validation, row locking, idempotency keys,
--      non-negative balances, immutable history, and audit logs are preserved.
--   5. Zero DROP, TRUNCATE, or DELETE statements.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Main Fabric Columns on `public.program_colors` (One Main Fabric per Color)
-- -----------------------------------------------------------------------------
ALTER TABLE public.program_colors
  ADD COLUMN IF NOT EXISTS main_fabric_type text;

ALTER TABLE public.program_colors
  ADD COLUMN IF NOT EXISTS main_fabric_type_key text
    GENERATED ALWAYS AS (NULLIF(lower(btrim(COALESCE(main_fabric_type, ''))), '')) STORED;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'program_colors_main_fabric_not_blank'
  ) THEN
    ALTER TABLE public.program_colors
      ADD CONSTRAINT program_colors_main_fabric_not_blank
      CHECK (main_fabric_type IS NULL OR btrim(main_fabric_type) <> '');
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Admin-Only RPC: Set (or replace) Main Fabric for a Design Color
--    Guarantees exactly one active Main Fabric per Design Color.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_set_color_main_fabric(
  p_program_id       uuid,
  p_program_color_id uuid,
  p_main_fabric_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_color       public.program_colors%ROWTYPE;
  v_fabric_type text;
  v_old_fabric  text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can set the Main Fabric for a Color.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL OR p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Design ID and Color ID are required.' USING ERRCODE = '22023';
  END IF;

  v_fabric_type := NULLIF(pg_catalog.btrim(COALESCE(p_main_fabric_type, '')), '');
  IF v_fabric_type IS NULL THEN
    RAISE EXCEPTION 'Main Fabric Type cannot be empty.' USING ERRCODE = '22023';
  END IF;

  SELECT pc.* INTO v_color
  FROM public.program_colors AS pc
  WHERE pc.id = p_program_color_id
    AND pc.program_id = p_program_id
    AND pc.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Color does not belong to the specified Design.'
      USING ERRCODE = 'P0002';
  END IF;

  v_old_fabric := v_color.main_fabric_type;

  UPDATE public.program_colors
  SET main_fabric_type = v_fabric_type
  WHERE id = v_color.id
    AND program_id = p_program_id
  RETURNING * INTO v_color;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'program_colors',
    v_color.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_id',       p_program_id,
      'program_color_id', v_color.id,
      'main_fabric_type', v_old_fabric
    ),
    pg_catalog.jsonb_build_object(
      'program_id',       p_program_id,
      'program_color_id', v_color.id,
      'main_fabric_type', v_color.main_fabric_type
    ),
    'Set Main Fabric for Color ' || v_color.color_name || ' to ' || v_color.main_fabric_type,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',                   v_color.id,
    'program_id',           v_color.program_id,
    'color_no',             v_color.color_no,
    'color_name',           v_color.color_name,
    'main_fabric_type',     v_color.main_fabric_type,
    'main_fabric_type_key', v_color.main_fabric_type_key
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `rpc_list_godown_stock()` includes Main Fabric metadata
-- -----------------------------------------------------------------------------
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

  WITH grouped AS (
    SELECT
      sb.program_id,
      sb.program_color_id,
      sb.fabric_type_key,
      MIN(sb.display_fabric_type) AS display_fabric_type,
      COALESCE(SUM(sb.balance_meter) FILTER (WHERE sb.component = 'GENERAL'::public.stock_component), 0)::numeric(12,3) AS general_meters,
      COALESCE(SUM(sb.balance_meter) FILTER (WHERE sb.component = 'NECK'::public.stock_component), 0)::numeric(12,3)    AS neck_meters,
      COALESCE(SUM(sb.balance_meter) FILTER (WHERE sb.component = 'DUPATTA'::public.stock_component), 0)::numeric(12,3) AS dupatta_meters,
      COALESCE(SUM(sb.balance_meter), 0)::numeric(12,3) AS available_meters,
      COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'NECK'::public.stock_component), 0)::integer            AS neck_pcs,
      COALESCE(SUM(sb.balance_pcs) FILTER (WHERE sb.component = 'DUPATTA'::public.stock_component), 0)::integer         AS dupatta_pcs,
      COALESCE(SUM(sb.balance_pcs), 0)::integer         AS available_pcs,
      MAX(sb.last_movement_at)                          AS last_movement_at
    FROM public.stock_balances AS sb
    WHERE sb.location = 'GODOWN'::public.stock_location
    GROUP BY sb.program_id, sb.program_color_id, sb.fabric_type_key
    HAVING COALESCE(SUM(sb.balance_meter), 0) > 0
        OR COALESCE(SUM(sb.balance_pcs), 0) > 0
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'program_id',           g.program_id,
        'program_code',         p.program_code,
        'party_name',           p.party_name,
        'program_color_id',     g.program_color_id,
        'color_no',             pc.color_no,
        'color_name',           pc.color_name,
        'main_fabric_type',     pc.main_fabric_type,
        'is_main_fabric',       (pc.main_fabric_type_key IS NOT NULL AND pc.main_fabric_type_key = g.fabric_type_key),
        'fabric_type',          g.display_fabric_type,
        'fabric_type_key',      g.fabric_type_key,
        'general_meters',       g.general_meters,
        'neck_meters',          g.neck_meters,
        'dupatta_meters',       g.dupatta_meters,
        'available_meters',     g.available_meters,
        'neck_pcs',             g.neck_pcs,
        'dupatta_pcs',          g.dupatta_pcs,
        'available_pcs',        g.available_pcs,
        'last_movement_at',     g.last_movement_at,
        'roll_count', COALESCE((
          SELECT pg_catalog.count(*)::integer
          FROM public.fabric_receipt_meters AS frm
          JOIN public.fabric_receipts AS fr ON fr.id = frm.receipt_id
          WHERE fr.status = 'ASSIGNED'
            AND fr.program_id = g.program_id
            AND fr.program_color_id = g.program_color_id
            AND fr.fabric_type_key = g.fabric_type_key
        ), 0),
        'rolls', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id',            frm.id,
              'receipt_id',    fr.id,
              'entry_order',   frm.entry_order,
              'meter_qty',     frm.meter_qty,
              'bill_number',   fr.bill_number,
              'supplier_name', fr.supplier_name,
              'receipt_date',  fr.receipt_date
            ) ORDER BY fr.receipt_date ASC, fr.created_at ASC, frm.entry_order ASC
          )
          FROM public.fabric_receipt_meters AS frm
          JOIN public.fabric_receipts AS fr ON fr.id = frm.receipt_id
          WHERE fr.status = 'ASSIGNED'
            AND fr.program_id = g.program_id
            AND fr.program_color_id = g.program_color_id
            AND fr.fabric_type_key = g.fabric_type_key
        ), '[]'::jsonb)
      )
      ORDER BY p.program_code ASC, pc.color_name ASC, g.display_fabric_type ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM grouped AS g
  JOIN public.programs AS p ON p.id = g.program_id
  JOIN public.program_colors AS pc ON pc.id = g.program_color_id;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Forward Update: `rpc_create_neck_dupatta_issue(...)`
--    Issues DIRECTLY from GODOWN GENERAL Main Fabric (no allocation step!).
--    Rejects non-main fabrics and missing Main Fabric designation.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_neck_dupatta_issue(
  p_program_id       uuid,
  p_program_color_id uuid,
  p_fabric_type      text,
  p_material_type    text,
  p_destination      text,
  p_issue_date       date,
  p_meter_qty        numeric(12,3),
  p_remarks          text DEFAULT NULL,
  p_idempotency_key  uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program        public.programs%ROWTYPE;
  v_color          public.program_colors%ROWTYPE;
  v_fabric_type    text;
  v_fabric_key     text;
  v_material       text;
  v_material_comp  public.stock_component;
  v_destination    text;
  v_dest_location  public.stock_location;
  v_movement_type  text;
  v_remarks        text;
  v_meter_qty      numeric(12,3);
  v_balance        public.stock_balances%ROWTYPE;
  v_existing       public.neck_dupatta_issues%ROWTYPE;
  v_issue_id       uuid;
  v_txn_id         uuid;
  v_created        public.neck_dupatta_issues%ROWTYPE;
  v_reason         text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can issue Neck or Dupatta stock.'
      USING ERRCODE = '42501';
  END IF;

  v_fabric_type := pg_catalog.btrim(COALESCE(p_fabric_type, ''));
  v_fabric_key  := pg_catalog.lower(v_fabric_type);
  v_material    := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_material_type, '')));
  v_destination := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_destination, '')));
  v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_meter_qty   := p_meter_qty;

  IF p_program_id IS NULL THEN RAISE EXCEPTION 'Design is required.' USING ERRCODE = '22023'; END IF;
  IF p_program_color_id IS NULL THEN RAISE EXCEPTION 'Color is required.' USING ERRCODE = '22023'; END IF;
  IF v_fabric_type = '' THEN RAISE EXCEPTION 'Main Fabric Type is required.' USING ERRCODE = '22023'; END IF;
  IF v_material NOT IN ('NECK', 'DUPATTA') THEN RAISE EXCEPTION 'Material type must be NECK or DUPATTA.' USING ERRCODE = '22023'; END IF;
  IF v_destination NOT IN ('EMBROIDERY', 'KHATLI') THEN RAISE EXCEPTION 'Destination must be EMBROIDERY or KHATLI.' USING ERRCODE = '22023'; END IF;
  IF v_material = 'DUPATTA' AND v_destination <> 'EMBROIDERY' THEN
    RAISE EXCEPTION 'Dupatta can only be issued to Embroidery. Khatli is not allowed for Dupatta.'
      USING ERRCODE = '22023';
  END IF;
  IF p_issue_date IS NULL THEN RAISE EXCEPTION 'Issue date is required.' USING ERRCODE = '22023'; END IF;
  IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
    RAISE EXCEPTION 'Issue meter quantity must be greater than 0.' USING ERRCODE = '22023';
  END IF;

  v_material_comp := v_material::public.stock_component;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT ndi.* INTO v_existing
    FROM public.neck_dupatta_issues AS ndi
    WHERE ndi.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_existing.program_id;
      SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_existing.program_color_id;
      RETURN pg_catalog.jsonb_build_object(
        'id', v_existing.id,
        'transaction_id', v_existing.transaction_id,
        'program_id', v_existing.program_id,
        'program_code', v_program.program_code,
        'party_name', v_program.party_name,
        'program_color_id', v_existing.program_color_id,
        'color_no', v_color.color_no,
        'color_name', v_color.color_name,
        'fabric_type', v_existing.fabric_type,
        'material_type', v_existing.material_type,
        'destination', v_existing.destination,
        'source_location', v_existing.source_location,
        'destination_location', v_existing.destination_location,
        'issue_date', v_existing.issue_date,
        'meter_qty', v_existing.meter_qty,
        'remarks', v_existing.remarks,
        'created_at', v_existing.created_at,
        'deduplicated', true
      );
    END IF;
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Design does not exist or is deleted.' USING ERRCODE = '22023';
  END IF;

  SELECT pc.* INTO v_color
  FROM public.program_colors AS pc
  WHERE pc.id = p_program_color_id
    AND pc.program_id = v_program.id
    AND pc.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Color does not belong to Design %.', v_program.program_code
      USING ERRCODE = '22023';
  END IF;

  -- Strictly enforce single Main Fabric per Design Color
  IF v_color.main_fabric_type_key IS NULL THEN
    RAISE EXCEPTION 'No Main Fabric is designated for Design % / Color %. Set the Main Fabric first.',
      v_program.program_code, v_color.color_name
      USING ERRCODE = '22023';
  END IF;

  IF v_fabric_key <> v_color.main_fabric_type_key THEN
    RAISE EXCEPTION 'Fabric "%" is not the Main Fabric (%) for Design % / Color %. Only Main Fabric can be issued.',
      v_fabric_type, v_color.main_fabric_type, v_program.program_code, v_color.color_name
      USING ERRCODE = '22023';
  END IF;

  IF v_destination = 'EMBROIDERY' THEN
    v_dest_location := 'EMBROIDERY_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_EMBROIDERY';
  ELSE
    v_dest_location := 'KHATLI_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_KHATLI';
  END IF;

  -- Lock canonical GODOWN GENERAL bucket for the Main Fabric directly (no allocation step!)
  SELECT sb.* INTO v_balance
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_program.id
    AND sb.program_color_id = v_color.id
    AND sb.fabric_type_key = v_fabric_key
    AND sb.location = 'GODOWN'::public.stock_location
    AND sb.component = 'GENERAL'::public.stock_component
  FOR UPDATE;

  IF NOT FOUND OR v_balance.balance_meter <= 0 THEN
    RAISE EXCEPTION 'No Godown stock available for Main Fabric % (Design % / Color %).',
      v_color.main_fabric_type, v_program.program_code, v_color.color_name
      USING ERRCODE = '22023';
  END IF;

  IF v_balance.balance_meter < v_meter_qty THEN
    RAISE EXCEPTION 'Insufficient Main Fabric stock in Godown. Available: % m, Requested: % m.',
      v_balance.balance_meter, v_meter_qty
      USING ERRCODE = '22023';
  END IF;

  v_fabric_type := v_balance.display_fabric_type;
  v_issue_id    := pg_catalog.gen_random_uuid();
  v_reason      := COALESCE(
    v_remarks,
    v_material || ' issued directly from Main Fabric ' || v_fabric_type
      || ' to ' || v_destination || ' (Design ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, v_movement_type, true,
    'neck_dupatta_issues', v_issue_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Atomic zero-sum transfer: GODOWN (GENERAL Main Fabric) -> EMBROIDERY/KHATLI (NECK | DUPATTA)
  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, v_program.id, v_color.id, v_fabric_type,
      'GODOWN'::public.stock_location, 'GENERAL'::public.stock_component,
      -v_meter_qty, 0, v_reason, auth.uid()
    ),
    (
      v_txn_id, v_program.id, v_color.id, v_fabric_type,
      v_dest_location, v_material_comp,
      v_meter_qty, 0, v_reason, auth.uid()
    );

  INSERT INTO public.neck_dupatta_issues (
    id, transaction_id, program_id, program_color_id, fabric_type,
    material_type, destination, source_location, destination_location,
    issue_date, meter_qty, remarks, idempotency_key, created_by
  )
  VALUES (
    v_issue_id, v_txn_id, v_program.id, v_color.id, v_fabric_type,
    v_material, v_destination, 'GODOWN'::public.stock_location, v_dest_location,
    p_issue_date, v_meter_qty, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'neck_dupatta_issues',
    v_created.id::text,
    'ISSUE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'location', 'GODOWN',
      'source_component', 'GENERAL',
      'main_fabric_type', v_fabric_type,
      'balance_meter_before', v_balance.balance_meter
    ),
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'transaction_id', v_txn_id,
      'program_id', v_program.id,
      'program_code', v_program.program_code,
      'program_color_id', v_color.id,
      'color_no', v_color.color_no,
      'color_name', v_color.color_name,
      'fabric_type', v_fabric_type,
      'material_type', v_material,
      'destination', v_destination,
      'source_location', 'GODOWN',
      'destination_location', v_dest_location::text,
      'issue_date', v_created.issue_date,
      'meter_qty', v_created.meter_qty,
      'balance_meter_after', v_balance.balance_meter - v_meter_qty,
      'remarks', v_created.remarks
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_created.id,
    'transaction_id', v_created.transaction_id,
    'program_id', v_program.id,
    'program_code', v_program.program_code,
    'party_name', v_program.party_name,
    'program_color_id', v_color.id,
    'color_no', v_color.color_no,
    'color_name', v_color.color_name,
    'fabric_type', v_created.fabric_type,
    'material_type', v_created.material_type,
    'destination', v_created.destination,
    'source_location', v_created.source_location,
    'destination_location', v_created.destination_location,
    'issue_date', v_created.issue_date,
    'meter_qty', v_created.meter_qty,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Forward Update: `rpc_create_neck_dupatta_return(...)`
--    Returns material directly back to GODOWN `GENERAL` Main Fabric balance.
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

  IF p_issue_id IS NULL THEN RAISE EXCEPTION 'Issue record is required.' USING ERRCODE = '22023'; END IF;
  IF p_return_date IS NULL THEN RAISE EXCEPTION 'Return date is required.' USING ERRCODE = '22023'; END IF;
  v_meter_qty := p_meter_qty;
  IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
    RAISE EXCEPTION 'Returned meter quantity must be greater than 0.' USING ERRCODE = '22023';
  END IF;

  v_remarks  := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_req_dest := NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_source_destination, ''))), '');

  IF p_idempotency_key IS NOT NULL THEN
    SELECT r.* INTO v_existing
    FROM public.neck_dupatta_returns AS r
    WHERE r.idempotency_key = p_idempotency_key;
    IF FOUND THEN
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
  END IF;

  SELECT i.* INTO v_issue
  FROM public.neck_dupatta_issues AS i
  WHERE i.id = p_issue_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced Neck/Dupatta issue record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_req_dest IS NOT NULL AND v_req_dest <> v_issue.destination THEN
    RAISE EXCEPTION 'Return destination (%) must match original issue destination (%).',
      v_req_dest, v_issue.destination
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(pg_catalog.sum(r.meter_qty), 0)
    INTO v_returned_prev
  FROM public.neck_dupatta_returns AS r
  WHERE r.issue_id = v_issue.id;

  v_outstanding := v_issue.meter_qty - v_returned_prev;
  IF v_outstanding <= 0 THEN
    RAISE EXCEPTION 'This issue has already been fully returned (Issued: % m).', v_issue.meter_qty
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
      v_issue.material_type, v_issue.destination, COALESCE(v_pending_bal.balance_meter, 0), v_meter_qty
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
      || ' directly to Godown Main Fabric ' || v_issue.fabric_type
      || ' (Design ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, v_movement_type, true,
    'neck_dupatta_returns', v_return_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Atomic zero-sum transfer: EMBROIDERY/KHATLI (NECK | DUPATTA) -> GODOWN (GENERAL Main Fabric)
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
      'GODOWN'::public.stock_location, 'GENERAL'::public.stock_component,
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
      'destination_component', 'GENERAL',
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
-- 6. Least-Privilege Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_set_color_main_fabric(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_color_main_fabric(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_return(uuid, date, numeric, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_return(uuid, date, numeric, text, text, uuid) TO authenticated;
