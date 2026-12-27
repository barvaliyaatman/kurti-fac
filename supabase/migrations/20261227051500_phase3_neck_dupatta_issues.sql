-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 1: Neck & Dupatta Issue Foundation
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
--
-- SCOPE (Phase 3 — Task 1 ONLY):
--   Foundation for issuing Neck and Dupatta material from GODOWN to
--   EMBROIDERY_PENDING or KHATLI_PENDING using the EXISTING canonical stock
--   ledger (`public.ledger_transactions`, `public.stock_ledger`,
--   `public.stock_balances`). Does NOT create a second stock-balance system.
--
-- BUSINESS RULES ENFORCED AT DATABASE LEVEL:
--   1. Material types `NECK` and `DUPATTA` stay strictly separate.
--   2. `DUPATTA` -> `EMBROIDERY` (`EMBROIDERY_PENDING`) ONLY. Khatli rejected.
--   3. `NECK`    -> `EMBROIDERY` (`EMBROIDERY_PENDING`) OR `KHATLI` (`KHATLI_PENDING`).
--   4. Program/Color composite FK (F-01) prevents linking Color B to Program A.
--   5. Zero-sum atomic ledger transfer (V-06):
--        Leg 1: -meter_qty from GODOWN (component = NECK | DUPATTA)
--        Leg 2: +meter_qty into EMBROIDERY_PENDING | KHATLI_PENDING
--   6. No negative stock: explicit FOR UPDATE balance check + DB CHECK >= 0.
--   7. Idempotency: UNIQUE `idempotency_key` on both `neck_dupatta_issues` and
--      `ledger_transactions` prevents duplicate issues on retry/offline sync.
--   8. No physical Roll Number fields.
--   9. Immutable history: blocks UPDATE, DELETE, and TRUNCATE.
--
-- IMPORTANT SCHEMA BOUNDARY NOTE (PENDING DECISION):
--   In Phase 1 (`uq_stock_balances_bucket`), `public.stock_balances` is keyed by:
--     (program_id, program_color_id, fabric_type_key, location)
--   with `component` intentionally excluded. This migration does NOT silently
--   alter that unique key or fake `'NECK'`/`'DUPATTA'` as `fabric_type`.
--   Consequently, Godown balance checks validate against the selected physical
--   `fabric_type` bucket in GODOWN, and ledger legs record `component = NECK | DUPATTA`.
--   A future schema decision is required before Godown can separately hold
--   ordinary Kurti fabric vs. Neck vs. Dupatta sub-balances inside the same
--   `(program_id, program_color_id, fabric_type_key, 'GODOWN')` bucket.
--
-- OUT OF SCOPE:
--   - Embroidery/Khatli Return workflow
--   - Neck-to-Khatli special PCS workflow
--   - Combined Neck + Dupatta Production handoff
--   - Cutting issue or readiness workflows
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Immutable Neck & Dupatta Issue Record Table
-- -----------------------------------------------------------------------------
CREATE TABLE public.neck_dupatta_issues (
  id                   uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id       uuid                  NOT NULL UNIQUE
                         REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id           uuid                  NOT NULL
                         REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id     uuid                  NOT NULL,
  fabric_type          text                  NOT NULL,
  fabric_type_key      text                  GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  material_type        text                  NOT NULL,
  destination          text                  NOT NULL,
  source_location      public.stock_location NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  destination_location public.stock_location NOT NULL,
  issue_date           date                  NOT NULL,
  meter_qty            numeric(12,3)         NOT NULL,
  remarks              text,
  idempotency_key      uuid,
  created_by           uuid                  NOT NULL
                         REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at           timestamptz           NOT NULL DEFAULT now(),

  CONSTRAINT fk_neck_dupatta_issues_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT neck_dupatta_issues_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT neck_dupatta_issues_material_check
    CHECK (material_type IN ('NECK', 'DUPATTA')),
  CONSTRAINT neck_dupatta_issues_destination_check
    CHECK (destination IN ('EMBROIDERY', 'KHATLI')),
  CONSTRAINT neck_dupatta_issues_destination_rule
    CHECK (
      (material_type = 'DUPATTA' AND destination = 'EMBROIDERY')
      OR
      (material_type = 'NECK' AND destination IN ('EMBROIDERY', 'KHATLI'))
    ),
  CONSTRAINT neck_dupatta_issues_source_location_check
    CHECK (source_location = 'GODOWN'::public.stock_location),
  CONSTRAINT neck_dupatta_issues_dest_location_rule
    CHECK (
      (destination = 'EMBROIDERY' AND destination_location = 'EMBROIDERY_PENDING'::public.stock_location)
      OR
      (destination = 'KHATLI' AND destination_location = 'KHATLI_PENDING'::public.stock_location)
    ),
  CONSTRAINT neck_dupatta_issues_meter_positive
    CHECK (meter_qty > 0)
);

CREATE UNIQUE INDEX uq_neck_dupatta_issues_idempotency_key
  ON public.neck_dupatta_issues (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_neck_dupatta_issues_material_date
  ON public.neck_dupatta_issues (material_type, issue_date DESC, created_at DESC);

CREATE INDEX idx_neck_dupatta_issues_program_color
  ON public.neck_dupatta_issues (program_id, program_color_id, material_type, issue_date DESC);

CREATE INDEX idx_neck_dupatta_issues_destination
  ON public.neck_dupatta_issues (destination, issue_date DESC);

-- History immutability (blocks UPDATE, DELETE, and TRUNCATE)
CREATE TRIGGER trg_neck_dupatta_issues_immutable_row
  BEFORE UPDATE OR DELETE ON public.neck_dupatta_issues
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_neck_dupatta_issues_immutable_truncate
  BEFORE TRUNCATE ON public.neck_dupatta_issues
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 2. Admin-Only RPC: Issue Neck or Dupatta from GODOWN via Canonical Ledger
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
  -- Strict Admin authorization against live public.profiles
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can issue Neck or Dupatta stock.'
      USING ERRCODE = '42501';
  END IF;

  -- Normalize & validate inputs
  v_fabric_type := pg_catalog.btrim(COALESCE(p_fabric_type, ''));
  v_fabric_key  := pg_catalog.lower(v_fabric_type);
  v_material    := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_material_type, '')));
  v_destination := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_destination, '')));
  v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_meter_qty   := p_meter_qty;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Program is required.' USING ERRCODE = '22023';
  END IF;
  IF p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Program Color is required.' USING ERRCODE = '22023';
  END IF;
  IF v_fabric_type = '' THEN
    RAISE EXCEPTION 'Select a Godown fabric type bucket.' USING ERRCODE = '22023';
  END IF;
  IF v_material NOT IN ('NECK', 'DUPATTA') THEN
    RAISE EXCEPTION 'Material type must be NECK or DUPATTA.' USING ERRCODE = '22023';
  END IF;
  IF v_destination NOT IN ('EMBROIDERY', 'KHATLI') THEN
    RAISE EXCEPTION 'Destination must be EMBROIDERY or KHATLI.' USING ERRCODE = '22023';
  END IF;
  -- Enforce core business rule: Dupatta ALWAYS goes to Embroidery only.
  IF v_material = 'DUPATTA' AND v_destination <> 'EMBROIDERY' THEN
    RAISE EXCEPTION 'Dupatta can only be issued to Embroidery. Khatli is not allowed for Dupatta.'
      USING ERRCODE = '22023';
  END IF;
  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Issue date is required.' USING ERRCODE = '22023';
  END IF;
  IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
    RAISE EXCEPTION 'Issue meter quantity must be greater than 0.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency check: prevent duplicate issues on retry / offline replay
  IF p_idempotency_key IS NOT NULL THEN
    SELECT ndi.*
      INTO v_existing
    FROM public.neck_dupatta_issues AS ndi
    WHERE ndi.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.program_id = p_program_id
         AND v_existing.program_color_id = p_program_color_id
         AND v_existing.fabric_type_key = v_fabric_key
         AND v_existing.material_type = v_material
         AND v_existing.destination = v_destination
         AND v_existing.issue_date = p_issue_date
         AND v_existing.meter_qty = v_meter_qty THEN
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

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Neck/Dupatta issue payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- Verify Program exists and is active (not soft-deleted)
  SELECT p.*
    INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Program does not exist or is deleted.'
      USING ERRCODE = '22023';
  END IF;

  -- Verify Color strictly belongs to this exact Program (F-01)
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

  -- Map destination -> canonical stock_location & movement_type
  IF v_destination = 'EMBROIDERY' THEN
    v_dest_location := 'EMBROIDERY_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_EMBROIDERY';
  ELSE
    v_dest_location := 'KHATLI_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_KHATLI';
  END IF;

  -- Lock canonical GODOWN stock_balances row to serialize concurrent issues
  -- and prevent negative stock with a clear message before posting ledger legs.
  SELECT sb.*
    INTO v_balance
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_program.id
    AND sb.program_color_id = v_color.id
    AND sb.fabric_type_key = v_fabric_key
    AND sb.location = 'GODOWN'::public.stock_location
  FOR UPDATE;

  IF NOT FOUND OR v_balance.balance_meter <= 0 THEN
    RAISE EXCEPTION 'No Godown stock available for Program % / Color % / Fabric %.',
      v_program.program_code, v_color.color_name, v_fabric_type
      USING ERRCODE = '22023';
  END IF;

  IF v_balance.balance_meter < v_meter_qty THEN
    RAISE EXCEPTION 'Insufficient Godown stock. Available: % m, Requested: % m.',
      v_balance.balance_meter, v_meter_qty
      USING ERRCODE = '22023';
  END IF;

  -- Preserve canonical display casing from the existing Godown bucket
  v_fabric_type := v_balance.display_fabric_type;
  v_issue_id    := pg_catalog.gen_random_uuid();
  v_reason      := COALESCE(
    v_remarks,
    v_material || ' issued from Godown to ' || v_destination
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  -- V-06 compliant atomic zero-sum transfer (NO intervening SAVEPOINT/EXCEPTION):
  -- created_txid omitted so DEFAULT seals header to this creating transaction.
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
    'neck_dupatta_issues',
    v_issue_id,
    v_reason,
    auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Leg 1: Deduct from GODOWN | Leg 2: Credit EMBROIDERY_PENDING or KHATLI_PENDING
  -- component tags NECK vs. DUPATTA without faking fabric_type.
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
  VALUES
    (
      v_txn_id,
      v_program.id,
      v_color.id,
      v_fabric_type,
      'GODOWN'::public.stock_location,
      v_material::public.stock_component,
      -v_meter_qty,
      0,
      v_reason,
      auth.uid()
    ),
    (
      v_txn_id,
      v_program.id,
      v_color.id,
      v_fabric_type,
      v_dest_location,
      v_material::public.stock_component,
      v_meter_qty,
      0,
      v_reason,
      auth.uid()
    );

  INSERT INTO public.neck_dupatta_issues (
    id,
    transaction_id,
    program_id,
    program_color_id,
    fabric_type,
    material_type,
    destination,
    source_location,
    destination_location,
    issue_date,
    meter_qty,
    remarks,
    idempotency_key,
    created_by
  )
  VALUES (
    v_issue_id,
    v_txn_id,
    v_program.id,
    v_color.id,
    v_fabric_type,
    v_material,
    v_destination,
    'GODOWN'::public.stock_location,
    v_dest_location,
    p_issue_date,
    v_meter_qty,
    v_remarks,
    p_idempotency_key,
    auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type,
    entity_id,
    action,
    old_value,
    new_value,
    reason,
    user_id
  )
  VALUES (
    'neck_dupatta_issues',
    v_created.id::text,
    'ISSUE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'location', 'GODOWN',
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
-- 3. Curated Read RPC: `rpc_list_neck_dupatta_issues(p_material_type)`
--    Authorized strictly for active ADMIN and OWNER (F-03 compliant).
--    Omits raw auth UUIDs, transaction IDs, and idempotency keys from output.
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

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                   ndi.id,
        'program_id',           ndi.program_id,
        'program_code',         p.program_code,
        'party_name',           p.party_name,
        'program_color_id',     ndi.program_color_id,
        'color_no',             pc.color_no,
        'color_name',           pc.color_name,
        'fabric_type',          ndi.fabric_type,
        'material_type',        ndi.material_type,
        'destination',          ndi.destination,
        'source_location',      ndi.source_location,
        'destination_location', ndi.destination_location,
        'issue_date',           ndi.issue_date,
        'meter_qty',            ndi.meter_qty,
        'remarks',              ndi.remarks,
        'created_at',           ndi.created_at
      )
      ORDER BY ndi.issue_date DESC, ndi.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.neck_dupatta_issues AS ndi
  JOIN public.programs AS p ON p.id = ndi.program_id
  JOIN public.program_colors AS pc ON pc.id = ndi.program_color_id
  WHERE v_filter IS NULL OR ndi.material_type = v_filter;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.neck_dupatta_issues FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.neck_dupatta_issues TO authenticated;
GRANT SELECT, INSERT ON public.neck_dupatta_issues TO service_role;

ALTER TABLE public.neck_dupatta_issues ENABLE ROW LEVEL SECURITY;

-- Raw table access is ADMIN-only; OWNER reads strictly via curated RPC above (F-03).
CREATE POLICY neck_dupatta_issues_select_admin_only
  ON public.neck_dupatta_issues
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_neck_dupatta_issues(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_neck_dupatta_issues(text)
  TO authenticated;
