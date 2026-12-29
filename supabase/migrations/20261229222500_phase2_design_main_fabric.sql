-- =============================================================================
-- Kurti Factory ERP — Design-Wise Main Fabric Selection (Local Draft)
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261229091500_phase2_main_fabric_direct_issue.sql
--
-- BUSINESS RULES:
--   1. Main Fabric is designated at the DESIGN level (`public.programs`),
--      NOT independently per Color. Exactly ONE Main Fabric Type per Design.
--   2. Marking a Fabric Type as Main in any Color updates the Design's single
--      `main_fabric_type` and applies automatically to all Colors of that Design
--      where that Fabric Type exists (including Colors added later).
--   3. If a Color does NOT have that Fabric Type, no other Fabric Type is
--      automatically promoted to Main.
--   4. Neck and Dupatta direct issues strictly validate against the Design's
--      single Main Fabric Type (`programs.main_fabric_type_key`).
--   5. Preserves ALL existing stock balances, receipts, and issue history.
--   6. Zero DROP, TRUNCATE, or DELETE statements.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Design-Level Main Fabric Columns on `public.programs`
-- -----------------------------------------------------------------------------
ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS main_fabric_type text;

ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS main_fabric_type_key text
    GENERATED ALWAYS AS (NULLIF(lower(btrim(COALESCE(main_fabric_type, ''))), '')) STORED;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'programs_main_fabric_not_blank'
  ) THEN
    ALTER TABLE public.programs
      ADD CONSTRAINT programs_main_fabric_not_blank
      CHECK (main_fabric_type IS NULL OR btrim(main_fabric_type) <> '');
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Non-Destructive Backfill from Existing `program_colors.main_fabric_type`
--    Uses the most recently updated non-null designation per active Design.
--    Syncs active Colors of each backfilled Design for backward consistency.
-- -----------------------------------------------------------------------------
WITH chosen AS (
  SELECT DISTINCT ON (pc.program_id)
    pc.program_id,
    pc.main_fabric_type
  FROM public.program_colors AS pc
  WHERE pc.deleted_at IS NULL
    AND pc.main_fabric_type IS NOT NULL
    AND pg_catalog.btrim(pc.main_fabric_type) <> ''
  ORDER BY pc.program_id, pc.updated_at DESC NULLS LAST, pc.created_at ASC, pc.id ASC
)
UPDATE public.programs AS p
SET main_fabric_type = c.main_fabric_type
FROM chosen AS c
WHERE p.id = c.program_id
  AND p.main_fabric_type IS NULL;

UPDATE public.program_colors AS pc
SET main_fabric_type = p.main_fabric_type
FROM public.programs AS p
WHERE pc.program_id = p.id
  AND pc.deleted_at IS NULL
  AND p.main_fabric_type IS NOT NULL
  AND COALESCE(pc.main_fabric_type_key, '') IS DISTINCT FROM COALESCE(p.main_fabric_type_key, '');

-- -----------------------------------------------------------------------------
-- 3. Admin-Only RPC: Set (or replace) Main Fabric for an Entire Design
--    Enforces ONE Main Fabric Type across all Colors of the Design.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_set_design_main_fabric(
  p_program_id       uuid,
  p_main_fabric_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program     public.programs%ROWTYPE;
  v_fabric_type text;
  v_old_fabric  text;
  v_synced_cnt  integer := 0;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can set the Main Fabric for a Design.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Design ID is required.' USING ERRCODE = '22023';
  END IF;

  v_fabric_type := NULLIF(pg_catalog.btrim(COALESCE(p_main_fabric_type, '')), '');
  IF v_fabric_type IS NULL THEN
    RAISE EXCEPTION 'Main Fabric Type cannot be empty.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design does not exist or is deleted.'
      USING ERRCODE = 'P0002';
  END IF;

  v_old_fabric := v_program.main_fabric_type;

  UPDATE public.programs
  SET main_fabric_type = v_fabric_type
  WHERE id = v_program.id
  RETURNING * INTO v_program;

  -- Sync active Colors of this Design so any legacy reader sees the same Main Fabric.
  UPDATE public.program_colors
  SET main_fabric_type = v_fabric_type
  WHERE program_id = v_program.id
    AND deleted_at IS NULL
    AND COALESCE(main_fabric_type_key, '') IS DISTINCT FROM COALESCE(v_program.main_fabric_type_key, '');

  GET DIAGNOSTICS v_synced_cnt = ROW_COUNT;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_program.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_id',       v_program.id,
      'program_code',     v_program.program_code,
      'main_fabric_type', v_old_fabric
    ),
    pg_catalog.jsonb_build_object(
      'program_id',          v_program.id,
      'program_code',        v_program.program_code,
      'main_fabric_type',    v_program.main_fabric_type,
      'synced_color_count',  v_synced_cnt
    ),
    'Set Design-wide Main Fabric for Design ' || v_program.program_code || ' to ' || v_program.main_fabric_type,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',                   v_program.id,
    'program_id',           v_program.id,
    'program_code',         v_program.program_code,
    'main_fabric_type',     v_program.main_fabric_type,
    'main_fabric_type_key', v_program.main_fabric_type_key,
    'synced_color_count',   v_synced_cnt
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Forward Update: `rpc_set_color_main_fabric(...)` delegates Design-wide
--    Any existing caller automatically applies Main Fabric to the entire Design.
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
  v_color  public.program_colors%ROWTYPE;
  v_result jsonb;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can set the Main Fabric for a Design.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL OR p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Design ID and Color ID are required.' USING ERRCODE = '22023';
  END IF;

  SELECT pc.* INTO v_color
  FROM public.program_colors AS pc
  WHERE pc.id = p_program_color_id
    AND pc.program_id = p_program_id
    AND pc.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Color does not belong to the specified Design.'
      USING ERRCODE = 'P0002';
  END IF;

  v_result := public.rpc_set_design_main_fabric(p_program_id, p_main_fabric_type);

  SELECT pc.* INTO v_color
  FROM public.program_colors AS pc
  WHERE pc.id = p_program_color_id;

  RETURN pg_catalog.jsonb_build_object(
    'id',                   v_color.id,
    'program_id',           v_color.program_id,
    'color_no',             v_color.color_no,
    'color_name',           v_color.color_name,
    'main_fabric_type',     v_result->>'main_fabric_type',
    'main_fabric_type_key', v_result->>'main_fabric_type_key'
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Forward Update: `rpc_list_godown_stock()` resolves Main Fabric at Design level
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
        'main_fabric_type',     COALESCE(p.main_fabric_type, pc.main_fabric_type),
        'is_main_fabric',       (
          COALESCE(p.main_fabric_type_key, pc.main_fabric_type_key) IS NOT NULL
          AND COALESCE(p.main_fabric_type_key, pc.main_fabric_type_key) = g.fabric_type_key
        ),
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
-- 6. Forward Update: `rpc_create_neck_dupatta_issue(...)`
--    Strictly validates against the Design's single Main Fabric Type.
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
  v_main_fabric    text;
  v_main_key       text;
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

  -- Strictly enforce single Design-level Main Fabric
  v_main_fabric := COALESCE(v_program.main_fabric_type, v_color.main_fabric_type);
  v_main_key    := COALESCE(v_program.main_fabric_type_key, v_color.main_fabric_type_key);

  IF v_main_key IS NULL THEN
    RAISE EXCEPTION 'No Main Fabric is designated for Design %. Set the Main Fabric first.',
      v_program.program_code
      USING ERRCODE = '22023';
  END IF;

  IF v_fabric_key <> v_main_key THEN
    RAISE EXCEPTION 'Fabric "%" is not the Main Fabric (%) for Design %. Only the Design''s Main Fabric can be issued.',
      v_fabric_type, v_main_fabric, v_program.program_code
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
      v_main_fabric, v_program.program_code, v_color.color_name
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
    v_material || ' issued directly from Design Main Fabric ' || v_fabric_type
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
-- 7. Least-Privilege Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_set_design_main_fabric(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_design_main_fabric(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_set_color_main_fabric(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_color_main_fabric(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid) TO authenticated;
