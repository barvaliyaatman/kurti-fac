-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 4B: Neck PCS Stock & Handwork
--                                                  Send / Receive Management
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
--                20261227060000_phase3_neck_dupatta_returns.sql
--                20261227061500_phase3_handwork_location_enum.sql
--
-- BUSINESS RULES ENFORCED AT DATABASE LEVEL:
--   1. METER and PCS remain strictly separate units in canonical stock_ledger
--      and stock_balances (`delta_meter`/`balance_meter` vs `delta_pcs`/`balance_pcs`).
--      Zero meter-to-PCS conversion.
--   2. Returned Neck PCS receipts link to an Embroidery Neck issue (`NECK` +
--      `EMBROIDERY`), support multiple partial receipts independently of meter
--      returns, and credit exact received PCS into GODOWN (`component = 'NECK'`,
--      `delta_meter = 0`, `delta_pcs = +qty`).
--   3. Handwork is strictly NECK ONLY (DUPATTA blocked) and PCS ONLY (`delta_meter = 0`).
--   4. Flow: GODOWN (Neck PCS) -> HANDWORK_PENDING (Neck PCS) -> GODOWN (Neck PCS).
--      Direct Embroidery -> Handwork is NOT allowed.
--   5. Partial Handwork receives serialize via `FOR UPDATE` on parent
--      `handwork_issues` row and never exceed issued PCS.
--   6. Zero-sum transfers (V-06), non-negative CHECK >= 0, idempotency keys,
--      immutable history (UPDATE/DELETE/TRUNCATE blocked), RLS, audit logging,
--      `SET search_path = ''`, and least-privilege grants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Include HANDWORK_PENDING in `stock_ledger_location_scope` CHECK constraint
-- -----------------------------------------------------------------------------
ALTER TABLE public.stock_ledger
  DROP CONSTRAINT IF EXISTS stock_ledger_location_scope;

ALTER TABLE public.stock_ledger
  ADD CONSTRAINT stock_ledger_location_scope CHECK (
    (location = 'PENDING_STOCK'::public.stock_location
      AND program_id IS NULL AND program_color_id IS NULL)
    OR
    (location IN (
      'GODOWN'::public.stock_location,
      'EMBROIDERY_PENDING'::public.stock_location,
      'KHATLI_PENDING'::public.stock_location,
      'HANDWORK_PENDING'::public.stock_location,
      'CUTTING'::public.stock_location
    ) AND program_id IS NOT NULL AND program_color_id IS NOT NULL)
    OR
    (location = 'PRODUCTION'::public.stock_location
      AND program_id IS NOT NULL)
  );

-- -----------------------------------------------------------------------------
-- 2. Immutable Neck PCS Receipts from Embroidery (`GODOWN`, `NECK`, PCS only)
-- -----------------------------------------------------------------------------
CREATE TABLE public.neck_pcs_receipts (
  id               uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id         uuid                   NOT NULL
                     REFERENCES public.neck_dupatta_issues (id) ON DELETE RESTRICT,
  transaction_id   uuid                   NOT NULL UNIQUE
                     REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id       uuid                   NOT NULL
                     REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id uuid                   NOT NULL,
  fabric_type      text                   NOT NULL,
  fabric_type_key  text                   GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  component        public.stock_component NOT NULL DEFAULT 'NECK'::public.stock_component,
  location         public.stock_location  NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  receipt_date     date                   NOT NULL,
  pcs_qty          integer                NOT NULL,
  remarks          text,
  idempotency_key  uuid,
  created_by       uuid                   NOT NULL
                     REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at       timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT fk_neck_pcs_receipts_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT neck_pcs_receipts_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT neck_pcs_receipts_component_neck
    CHECK (component = 'NECK'::public.stock_component),
  CONSTRAINT neck_pcs_receipts_location_godown
    CHECK (location = 'GODOWN'::public.stock_location),
  CONSTRAINT neck_pcs_receipts_pcs_positive
    CHECK (pcs_qty > 0)
);

CREATE UNIQUE INDEX uq_neck_pcs_receipts_idempotency_key
  ON public.neck_pcs_receipts (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_neck_pcs_receipts_issue_date
  ON public.neck_pcs_receipts (issue_id, receipt_date DESC, created_at DESC);

CREATE INDEX idx_neck_pcs_receipts_program_color
  ON public.neck_pcs_receipts (program_id, program_color_id, receipt_date DESC);

CREATE TRIGGER trg_neck_pcs_receipts_immutable_row
  BEFORE UPDATE OR DELETE ON public.neck_pcs_receipts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_neck_pcs_receipts_immutable_truncate
  BEFORE TRUNCATE ON public.neck_pcs_receipts
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 3. Immutable Handwork Issues (`GODOWN` Neck PCS -> `HANDWORK_PENDING` Neck PCS)
-- -----------------------------------------------------------------------------
CREATE TABLE public.handwork_issues (
  id                   uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id       uuid                   NOT NULL UNIQUE
                         REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id           uuid                   NOT NULL
                         REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id     uuid                   NOT NULL,
  fabric_type          text                   NOT NULL,
  fabric_type_key      text                   GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  component            public.stock_component NOT NULL DEFAULT 'NECK'::public.stock_component,
  vendor_name          text                   NOT NULL,
  source_location      public.stock_location  NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  destination_location public.stock_location  NOT NULL DEFAULT 'HANDWORK_PENDING'::public.stock_location,
  issue_date           date                   NOT NULL,
  expected_return_date date,
  issue_pcs            integer                NOT NULL,
  remarks              text,
  idempotency_key      uuid,
  created_by           uuid                   NOT NULL
                         REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at           timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT fk_handwork_issues_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT handwork_issues_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT handwork_issues_vendor_not_blank
    CHECK (btrim(vendor_name) <> ''),
  CONSTRAINT handwork_issues_component_neck
    CHECK (component = 'NECK'::public.stock_component),
  CONSTRAINT handwork_issues_source_godown
    CHECK (source_location = 'GODOWN'::public.stock_location),
  CONSTRAINT handwork_issues_dest_handwork
    CHECK (destination_location = 'HANDWORK_PENDING'::public.stock_location),
  CONSTRAINT handwork_issues_pcs_positive
    CHECK (issue_pcs > 0),
  CONSTRAINT handwork_issues_expected_date_valid
    CHECK (expected_return_date IS NULL OR expected_return_date >= issue_date)
);

CREATE UNIQUE INDEX uq_handwork_issues_idempotency_key
  ON public.handwork_issues (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_handwork_issues_program_color
  ON public.handwork_issues (program_id, program_color_id, issue_date DESC);

CREATE INDEX idx_handwork_issues_vendor_date
  ON public.handwork_issues (lower(btrim(vendor_name)), issue_date DESC);

CREATE TRIGGER trg_handwork_issues_immutable_row
  BEFORE UPDATE OR DELETE ON public.handwork_issues
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_handwork_issues_immutable_truncate
  BEFORE TRUNCATE ON public.handwork_issues
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 4. Immutable Handwork Receives (`HANDWORK_PENDING` Neck PCS -> `GODOWN` Neck PCS)
-- -----------------------------------------------------------------------------
CREATE TABLE public.handwork_receives (
  id                   uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  handwork_issue_id    uuid                   NOT NULL
                         REFERENCES public.handwork_issues (id) ON DELETE RESTRICT,
  transaction_id       uuid                   NOT NULL UNIQUE
                         REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id           uuid                   NOT NULL
                         REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id     uuid                   NOT NULL,
  fabric_type          text                   NOT NULL,
  fabric_type_key      text                   GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  component            public.stock_component NOT NULL DEFAULT 'NECK'::public.stock_component,
  vendor_name          text                   NOT NULL,
  source_location      public.stock_location  NOT NULL DEFAULT 'HANDWORK_PENDING'::public.stock_location,
  destination_location public.stock_location  NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  received_date        date                   NOT NULL,
  received_pcs         integer                NOT NULL,
  remarks              text,
  idempotency_key      uuid,
  created_by           uuid                   NOT NULL
                         REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at           timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT fk_handwork_receives_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT handwork_receives_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT handwork_receives_vendor_not_blank
    CHECK (btrim(vendor_name) <> ''),
  CONSTRAINT handwork_receives_component_neck
    CHECK (component = 'NECK'::public.stock_component),
  CONSTRAINT handwork_receives_source_handwork
    CHECK (source_location = 'HANDWORK_PENDING'::public.stock_location),
  CONSTRAINT handwork_receives_dest_godown
    CHECK (destination_location = 'GODOWN'::public.stock_location),
  CONSTRAINT handwork_receives_pcs_positive
    CHECK (received_pcs > 0)
);

CREATE UNIQUE INDEX uq_handwork_receives_idempotency_key
  ON public.handwork_receives (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_handwork_receives_issue_date
  ON public.handwork_receives (handwork_issue_id, received_date DESC, created_at DESC);

CREATE INDEX idx_handwork_receives_program_color
  ON public.handwork_receives (program_id, program_color_id, received_date DESC);

CREATE TRIGGER trg_handwork_receives_immutable_row
  BEFORE UPDATE OR DELETE ON public.handwork_receives
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_handwork_receives_immutable_truncate
  BEFORE TRUNCATE ON public.handwork_receives
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Record Returned Neck PCS from Embroidery
--    Adds exact physical PCS received into GODOWN `NECK` balance (`delta_meter = 0`).
--    Independent of meter return completion; multiple partial PCS receipts allowed.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_neck_pcs_receipt(
  p_issue_id        uuid,
  p_receipt_date    date,
  p_pcs_qty         integer,
  p_remarks         text DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_issue      public.neck_dupatta_issues%ROWTYPE;
  v_program    public.programs%ROWTYPE;
  v_color      public.program_colors%ROWTYPE;
  v_existing   public.neck_pcs_receipts%ROWTYPE;
  v_created    public.neck_pcs_receipts%ROWTYPE;
  v_remarks    text;
  v_receipt_id uuid;
  v_txn_id     uuid;
  v_reason     text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can record returned Neck PCS.'
      USING ERRCODE = '42501';
  END IF;

  IF p_issue_id IS NULL THEN
    RAISE EXCEPTION 'Embroidery Neck issue record is required.' USING ERRCODE = '22023';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'Receipt date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_pcs_qty IS NULL OR p_pcs_qty <= 0 THEN
    RAISE EXCEPTION 'Received Neck PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;

  v_remarks := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT nr.* INTO v_existing
    FROM public.neck_pcs_receipts AS nr
    WHERE nr.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.issue_id = p_issue_id
         AND v_existing.receipt_date = p_receipt_date
         AND v_existing.pcs_qty = p_pcs_qty THEN
        SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_existing.program_id;
        SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_existing.program_color_id;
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
          'receipt_date', v_existing.receipt_date,
          'pcs_qty', v_existing.pcs_qty,
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Neck PCS receipt payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT i.* INTO v_issue
  FROM public.neck_dupatta_issues AS i
  WHERE i.id = p_issue_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced Neck issue record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_issue.material_type <> 'NECK' THEN
    RAISE EXCEPTION 'Neck PCS receipt only applies to NECK issues (not Dupatta).'
      USING ERRCODE = '22023';
  END IF;

  IF v_issue.destination <> 'EMBROIDERY' THEN
    RAISE EXCEPTION 'Returned Neck PCS receipt must link to a Neck issue sent to Embroidery.'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_issue.program_id;
  SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_issue.program_color_id;

  v_receipt_id := pg_catalog.gen_random_uuid();
  v_reason := COALESCE(
    v_remarks,
    'Received ' || p_pcs_qty || ' Neck PCS from Embroidery into Godown'
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  -- Non-transfer PCS receipt (delta_meter = 0, delta_pcs = +p_pcs_qty).
  -- Never converts or alters meter balances.
  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, 'EMBROIDERY_NECK_PCS_RECEIPT', false,
    'neck_pcs_receipts', v_receipt_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
    'GODOWN'::public.stock_location, 'NECK'::public.stock_component,
    0, p_pcs_qty, v_reason, auth.uid()
  );

  INSERT INTO public.neck_pcs_receipts (
    id, issue_id, transaction_id, program_id, program_color_id,
    fabric_type, component, location, receipt_date, pcs_qty,
    remarks, idempotency_key, created_by
  )
  VALUES (
    v_receipt_id, v_issue.id, v_txn_id, v_issue.program_id, v_issue.program_color_id,
    v_issue.fabric_type, 'NECK'::public.stock_component, 'GODOWN'::public.stock_location,
    p_receipt_date, p_pcs_qty, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'neck_pcs_receipts',
    v_created.id::text,
    'RETURN'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'issue_id', v_issue.id,
      'transaction_id', v_txn_id,
      'program_id', v_issue.program_id,
      'program_code', v_program.program_code,
      'program_color_id', v_issue.program_color_id,
      'color_name', v_color.color_name,
      'fabric_type', v_issue.fabric_type,
      'location', 'GODOWN',
      'component', 'NECK',
      'delta_pcs', p_pcs_qty,
      'receipt_date', v_created.receipt_date,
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
    'receipt_date', v_created.receipt_date,
    'pcs_qty', v_created.pcs_qty,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Admin-Only RPC: Send Neck PCS from GODOWN to Handwork Vendor
--    Zero-sum PCS transfer: GODOWN (-PCS) -> HANDWORK_PENDING (+PCS).
--    Strictly NECK only, PCS only (`delta_meter = 0`).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_handwork_issue(
  p_program_id           uuid,
  p_program_color_id     uuid,
  p_fabric_type          text,
  p_vendor_name          text,
  p_issue_date           date,
  p_issue_pcs            integer,
  p_expected_return_date date DEFAULT NULL,
  p_remarks              text DEFAULT NULL,
  p_idempotency_key      uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program     public.programs%ROWTYPE;
  v_color       public.program_colors%ROWTYPE;
  v_fabric_type text;
  v_fabric_key  text;
  v_vendor      text;
  v_remarks     text;
  v_balance     public.stock_balances%ROWTYPE;
  v_existing    public.handwork_issues%ROWTYPE;
  v_created     public.handwork_issues%ROWTYPE;
  v_issue_id    uuid;
  v_txn_id      uuid;
  v_reason      text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can send Neck PCS to Handwork.'
      USING ERRCODE = '42501';
  END IF;

  v_fabric_type := pg_catalog.btrim(COALESCE(p_fabric_type, ''));
  v_fabric_key  := pg_catalog.lower(v_fabric_type);
  v_vendor      := pg_catalog.btrim(COALESCE(p_vendor_name, ''));
  v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Program is required.' USING ERRCODE = '22023';
  END IF;
  IF p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Program Color is required.' USING ERRCODE = '22023';
  END IF;
  IF v_fabric_type = '' THEN
    RAISE EXCEPTION 'Select a Neck PCS Godown bucket.' USING ERRCODE = '22023';
  END IF;
  IF v_vendor = '' THEN
    RAISE EXCEPTION 'Handwork vendor name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Issue date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_expected_return_date IS NOT NULL AND p_expected_return_date < p_issue_date THEN
    RAISE EXCEPTION 'Expected return date cannot be earlier than issue date.' USING ERRCODE = '22023';
  END IF;
  IF p_issue_pcs IS NULL OR p_issue_pcs <= 0 THEN
    RAISE EXCEPTION 'Issue PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency guard
  IF p_idempotency_key IS NOT NULL THEN
    SELECT hi.* INTO v_existing
    FROM public.handwork_issues AS hi
    WHERE hi.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.program_id = p_program_id
         AND v_existing.program_color_id = p_program_color_id
         AND v_existing.fabric_type_key = v_fabric_key
         AND pg_catalog.lower(pg_catalog.btrim(v_existing.vendor_name)) = pg_catalog.lower(v_vendor)
         AND v_existing.issue_date = p_issue_date
         AND v_existing.issue_pcs = p_issue_pcs THEN
        SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_existing.program_id;
        SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_existing.program_color_id;
        RETURN pg_catalog.jsonb_build_object(
          'id', v_existing.id,
          'program_id', v_existing.program_id,
          'program_code', v_program.program_code,
          'party_name', v_program.party_name,
          'program_color_id', v_existing.program_color_id,
          'color_no', v_color.color_no,
          'color_name', v_color.color_name,
          'fabric_type', v_existing.fabric_type,
          'vendor_name', v_existing.vendor_name,
          'issue_date', v_existing.issue_date,
          'expected_return_date', v_existing.expected_return_date,
          'issue_pcs', v_existing.issue_pcs,
          'total_received_pcs', 0,
          'pending_pcs', v_existing.issue_pcs,
          'status', 'PENDING',
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Handwork issue payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id AND p.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Program does not exist or is deleted.' USING ERRCODE = '22023';
  END IF;

  SELECT pc.* INTO v_color
  FROM public.program_colors AS pc
  WHERE pc.id = p_program_color_id
    AND pc.program_id = v_program.id
    AND pc.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected Color does not belong to Program %.', v_program.program_code
      USING ERRCODE = '22023';
  END IF;

  -- Lock strictly GODOWN NECK PCS bucket (NEVER checks or touches balance_meter!)
  SELECT sb.* INTO v_balance
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_program.id
    AND sb.program_color_id = v_color.id
    AND sb.fabric_type_key = v_fabric_key
    AND sb.location = 'GODOWN'::public.stock_location
    AND sb.component = 'NECK'::public.stock_component
  FOR UPDATE;

  IF NOT FOUND OR v_balance.balance_pcs <= 0 THEN
    RAISE EXCEPTION 'No Neck PCS stock available in Godown for Program % / Color % / Fabric %.',
      v_program.program_code, v_color.color_name, v_fabric_type
      USING ERRCODE = '22023';
  END IF;

  IF v_balance.balance_pcs < p_issue_pcs THEN
    RAISE EXCEPTION 'Insufficient Neck PCS stock in Godown. Available: % PCS, Requested: % PCS.',
      v_balance.balance_pcs, p_issue_pcs
      USING ERRCODE = '22023';
  END IF;

  v_fabric_type := v_balance.display_fabric_type;
  v_issue_id    := pg_catalog.gen_random_uuid();
  v_reason      := COALESCE(
    v_remarks,
    'Issued ' || p_issue_pcs || ' Neck PCS to Handwork vendor ' || v_vendor
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, 'GODOWN_TO_HANDWORK', true,
    'handwork_issues', v_issue_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Zero-sum PCS transfer (delta_meter = 0 on both legs)
  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, v_program.id, v_color.id, v_fabric_type,
      'GODOWN'::public.stock_location, 'NECK'::public.stock_component,
      0, -p_issue_pcs, v_reason, auth.uid()
    ),
    (
      v_txn_id, v_program.id, v_color.id, v_fabric_type,
      'HANDWORK_PENDING'::public.stock_location, 'NECK'::public.stock_component,
      0, p_issue_pcs, v_reason, auth.uid()
    );

  INSERT INTO public.handwork_issues (
    id, transaction_id, program_id, program_color_id, fabric_type,
    component, vendor_name, source_location, destination_location,
    issue_date, expected_return_date, issue_pcs, remarks,
    idempotency_key, created_by
  )
  VALUES (
    v_issue_id, v_txn_id, v_program.id, v_color.id, v_fabric_type,
    'NECK'::public.stock_component, v_vendor,
    'GODOWN'::public.stock_location, 'HANDWORK_PENDING'::public.stock_location,
    p_issue_date, p_expected_return_date, p_issue_pcs, v_remarks,
    p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'handwork_issues',
    v_created.id::text,
    'ISSUE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'location', 'GODOWN',
      'component', 'NECK',
      'balance_pcs_before', v_balance.balance_pcs
    ),
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'transaction_id', v_txn_id,
      'program_id', v_program.id,
      'program_code', v_program.program_code,
      'program_color_id', v_color.id,
      'color_name', v_color.color_name,
      'fabric_type', v_fabric_type,
      'vendor_name', v_vendor,
      'issue_pcs', p_issue_pcs,
      'balance_pcs_after', v_balance.balance_pcs - p_issue_pcs,
      'issue_date', v_created.issue_date,
      'expected_return_date', v_created.expected_return_date,
      'remarks', v_created.remarks
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_created.id,
    'program_id', v_program.id,
    'program_code', v_program.program_code,
    'party_name', v_program.party_name,
    'program_color_id', v_color.id,
    'color_no', v_color.color_no,
    'color_name', v_color.color_name,
    'fabric_type', v_created.fabric_type,
    'vendor_name', v_created.vendor_name,
    'issue_date', v_created.issue_date,
    'expected_return_date', v_created.expected_return_date,
    'issue_pcs', v_created.issue_pcs,
    'total_received_pcs', 0,
    'pending_pcs', v_created.issue_pcs,
    'status', 'PENDING',
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Admin-Only RPC: Receive Neck PCS Back from Handwork Vendor
--    Locks parent `handwork_issues` row FOR UPDATE to prevent concurrent over-receive.
--    Zero-sum PCS transfer: HANDWORK_PENDING (-PCS) -> GODOWN (+PCS).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_handwork_receive(
  p_handwork_issue_id uuid,
  p_received_date     date,
  p_received_pcs      integer,
  p_remarks           text DEFAULT NULL,
  p_idempotency_key   uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_issue          public.handwork_issues%ROWTYPE;
  v_program        public.programs%ROWTYPE;
  v_color          public.program_colors%ROWTYPE;
  v_pending_bal    public.stock_balances%ROWTYPE;
  v_existing       public.handwork_receives%ROWTYPE;
  v_created        public.handwork_receives%ROWTYPE;
  v_remarks        text;
  v_prev_received  integer;
  v_pending_before integer;
  v_total_after    integer;
  v_pending_after  integer;
  v_status         text;
  v_receive_id     uuid;
  v_txn_id         uuid;
  v_reason         text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can receive Neck PCS from Handwork.'
      USING ERRCODE = '42501';
  END IF;

  IF p_handwork_issue_id IS NULL THEN
    RAISE EXCEPTION 'Handwork issue record is required.' USING ERRCODE = '22023';
  END IF;
  IF p_received_date IS NULL THEN
    RAISE EXCEPTION 'Received date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_received_pcs IS NULL OR p_received_pcs <= 0 THEN
    RAISE EXCEPTION 'Received PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;

  v_remarks := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT hr.* INTO v_existing
    FROM public.handwork_receives AS hr
    WHERE hr.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.handwork_issue_id = p_handwork_issue_id
         AND v_existing.received_date = p_received_date
         AND v_existing.received_pcs = p_received_pcs THEN
        SELECT hi.* INTO v_issue FROM public.handwork_issues AS hi WHERE hi.id = v_existing.handwork_issue_id;
        SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_existing.program_id;
        SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_existing.program_color_id;
        SELECT COALESCE(pg_catalog.sum(hr2.received_pcs), 0)::integer
          INTO v_total_after
        FROM public.handwork_receives AS hr2
        WHERE hr2.handwork_issue_id = v_issue.id;
        v_pending_after := GREATEST(v_issue.issue_pcs - v_total_after, 0);
        v_status := CASE
          WHEN v_total_after <= 0 THEN 'PENDING'
          WHEN v_pending_after <= 0 THEN 'FULLY_RECEIVED'
          ELSE 'PARTIALLY_RECEIVED'
        END;

        RETURN pg_catalog.jsonb_build_object(
          'id', v_existing.id,
          'handwork_issue_id', v_existing.handwork_issue_id,
          'program_id', v_existing.program_id,
          'program_code', v_program.program_code,
          'party_name', v_program.party_name,
          'program_color_id', v_existing.program_color_id,
          'color_no', v_color.color_no,
          'color_name', v_color.color_name,
          'fabric_type', v_existing.fabric_type,
          'vendor_name', v_existing.vendor_name,
          'issue_date', v_issue.issue_date,
          'issue_pcs', v_issue.issue_pcs,
          'received_date', v_existing.received_date,
          'received_pcs', v_existing.received_pcs,
          'total_received_pcs', v_total_after,
          'pending_pcs', v_pending_after,
          'status', v_status,
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Handwork receive payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- Lock parent Handwork issue row FOR UPDATE (serializes concurrent partial receives)
  SELECT hi.* INTO v_issue
  FROM public.handwork_issues AS hi
  WHERE hi.id = p_handwork_issue_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Handwork issue record not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(pg_catalog.sum(hr.received_pcs), 0)::integer
    INTO v_prev_received
  FROM public.handwork_receives AS hr
  WHERE hr.handwork_issue_id = v_issue.id;

  v_pending_before := v_issue.issue_pcs - v_prev_received;
  IF v_pending_before <= 0 THEN
    RAISE EXCEPTION 'This Handwork issue has already been fully received (% PCS).',
      v_issue.issue_pcs
      USING ERRCODE = '22023';
  END IF;

  IF p_received_pcs > v_pending_before THEN
    RAISE EXCEPTION 'Received PCS (% PCS) exceeds pending Handwork PCS (% PCS).',
      p_received_pcs, v_pending_before
      USING ERRCODE = '22023';
  END IF;

  -- Lock HANDWORK_PENDING balance row (defense in depth + DB CHECK >= 0)
  SELECT sb.* INTO v_pending_bal
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_issue.program_id
    AND sb.program_color_id = v_issue.program_color_id
    AND sb.fabric_type_key = v_issue.fabric_type_key
    AND sb.location = 'HANDWORK_PENDING'::public.stock_location
    AND sb.component = 'NECK'::public.stock_component
  FOR UPDATE;

  IF NOT FOUND OR v_pending_bal.balance_pcs < p_received_pcs THEN
    RAISE EXCEPTION 'Insufficient Neck PCS pending at Handwork. Available: % PCS, Requested: % PCS.',
      COALESCE(v_pending_bal.balance_pcs, 0), p_received_pcs
      USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_issue.program_id;
  SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_issue.program_color_id;

  v_receive_id    := pg_catalog.gen_random_uuid();
  v_total_after   := v_prev_received + p_received_pcs;
  v_pending_after := v_issue.issue_pcs - v_total_after;
  v_status        := CASE
    WHEN v_pending_after <= 0 THEN 'FULLY_RECEIVED'
    ELSE 'PARTIALLY_RECEIVED'
  END;
  v_reason := COALESCE(
    v_remarks,
    'Received ' || p_received_pcs || ' Neck PCS from Handwork vendor ' || v_issue.vendor_name
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, 'HANDWORK_TO_GODOWN', true,
    'handwork_receives', v_receive_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Zero-sum PCS transfer back to GODOWN Neck PCS (delta_meter = 0)
  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
      'HANDWORK_PENDING'::public.stock_location, 'NECK'::public.stock_component,
      0, -p_received_pcs, v_reason, auth.uid()
    ),
    (
      v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
      'GODOWN'::public.stock_location, 'NECK'::public.stock_component,
      0, p_received_pcs, v_reason, auth.uid()
    );

  INSERT INTO public.handwork_receives (
    id, handwork_issue_id, transaction_id, program_id, program_color_id,
    fabric_type, component, vendor_name, source_location, destination_location,
    received_date, received_pcs, remarks, idempotency_key, created_by
  )
  VALUES (
    v_receive_id, v_issue.id, v_txn_id, v_issue.program_id, v_issue.program_color_id,
    v_issue.fabric_type, 'NECK'::public.stock_component, v_issue.vendor_name,
    'HANDWORK_PENDING'::public.stock_location, 'GODOWN'::public.stock_location,
    p_received_date, p_received_pcs, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'handwork_receives',
    v_created.id::text,
    'RETURN'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'handwork_issue_id', v_issue.id,
      'received_before', v_prev_received,
      'pending_before', v_pending_before
    ),
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'handwork_issue_id', v_issue.id,
      'transaction_id', v_txn_id,
      'program_id', v_issue.program_id,
      'program_code', v_program.program_code,
      'program_color_id', v_issue.program_color_id,
      'color_name', v_color.color_name,
      'fabric_type', v_issue.fabric_type,
      'vendor_name', v_issue.vendor_name,
      'received_pcs', p_received_pcs,
      'total_received_pcs', v_total_after,
      'pending_pcs', v_pending_after,
      'status', v_status,
      'received_date', v_created.received_date,
      'remarks', v_created.remarks
    ),
    v_reason,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id', v_created.id,
    'handwork_issue_id', v_created.handwork_issue_id,
    'program_id', v_created.program_id,
    'program_code', v_program.program_code,
    'party_name', v_program.party_name,
    'program_color_id', v_created.program_color_id,
    'color_no', v_color.color_no,
    'color_name', v_color.color_name,
    'fabric_type', v_created.fabric_type,
    'vendor_name', v_created.vendor_name,
    'issue_date', v_issue.issue_date,
    'issue_pcs', v_issue.issue_pcs,
    'received_date', v_created.received_date,
    'received_pcs', v_created.received_pcs,
    'total_received_pcs', v_total_after,
    'pending_pcs', v_pending_after,
    'status', v_status,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Curated Read RPCs (ADMIN & OWNER ONLY — F-03 compliant)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_neck_pcs_receipts(
  p_issue_id uuid DEFAULT NULL
)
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
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Neck PCS receipts.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',               nr.id,
        'issue_id',         nr.issue_id,
        'program_id',       nr.program_id,
        'program_code',     p.program_code,
        'party_name',       p.party_name,
        'program_color_id', nr.program_color_id,
        'color_no',         pc.color_no,
        'color_name',       pc.color_name,
        'fabric_type',      nr.fabric_type,
        'receipt_date',     nr.receipt_date,
        'pcs_qty',          nr.pcs_qty,
        'remarks',          nr.remarks,
        'created_at',       nr.created_at
      )
      ORDER BY nr.receipt_date DESC, nr.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.neck_pcs_receipts AS nr
  JOIN public.programs AS p ON p.id = nr.program_id
  JOIN public.program_colors AS pc ON pc.id = nr.program_color_id
  WHERE p_issue_id IS NULL OR nr.issue_id = p_issue_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_list_handwork_issues()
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
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Handwork issues.'
      USING ERRCODE = '42501';
  END IF;

  WITH recv_agg AS (
    SELECT
      hr.handwork_issue_id,
      COALESCE(pg_catalog.sum(hr.received_pcs), 0)::integer AS total_received_pcs,
      pg_catalog.count(*)::integer                          AS receive_count
    FROM public.handwork_receives AS hr
    GROUP BY hr.handwork_issue_id
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                   hi.id,
        'program_id',           hi.program_id,
        'program_code',         p.program_code,
        'party_name',           p.party_name,
        'program_color_id',     hi.program_color_id,
        'color_no',             pc.color_no,
        'color_name',           pc.color_name,
        'fabric_type',          hi.fabric_type,
        'vendor_name',          hi.vendor_name,
        'issue_date',           hi.issue_date,
        'expected_return_date', hi.expected_return_date,
        'issue_pcs',            hi.issue_pcs,
        'total_received_pcs',   COALESCE(ra.total_received_pcs, 0),
        'pending_pcs',          GREATEST(hi.issue_pcs - COALESCE(ra.total_received_pcs, 0), 0),
        'receive_count',        COALESCE(ra.receive_count, 0),
        'status',               CASE
                                  WHEN COALESCE(ra.total_received_pcs, 0) <= 0 THEN 'PENDING'
                                  WHEN hi.issue_pcs - COALESCE(ra.total_received_pcs, 0) <= 0 THEN 'FULLY_RECEIVED'
                                  ELSE 'PARTIALLY_RECEIVED'
                                END,
        'remarks',              hi.remarks,
        'created_at',           hi.created_at
      )
      ORDER BY hi.issue_date DESC, hi.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.handwork_issues AS hi
  JOIN public.programs AS p ON p.id = hi.program_id
  JOIN public.program_colors AS pc ON pc.id = hi.program_color_id
  LEFT JOIN recv_agg AS ra ON ra.handwork_issue_id = hi.id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_list_handwork_receives(
  p_handwork_issue_id uuid DEFAULT NULL
)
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
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Handwork receive history.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                hr.id,
        'handwork_issue_id', hr.handwork_issue_id,
        'program_id',        hr.program_id,
        'program_code',      p.program_code,
        'party_name',        p.party_name,
        'program_color_id',  hr.program_color_id,
        'color_no',          pc.color_no,
        'color_name',        pc.color_name,
        'fabric_type',       hr.fabric_type,
        'vendor_name',       hr.vendor_name,
        'issue_date',        hi.issue_date,
        'issue_pcs',         hi.issue_pcs,
        'received_date',     hr.received_date,
        'received_pcs',      hr.received_pcs,
        'remarks',           hr.remarks,
        'created_at',        hr.created_at
      )
      ORDER BY hr.received_date DESC, hr.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.handwork_receives AS hr
  JOIN public.handwork_issues AS hi ON hi.id = hr.handwork_issue_id
  JOIN public.programs AS p ON p.id = hr.program_id
  JOIN public.program_colors AS pc ON pc.id = hr.program_color_id
  WHERE p_handwork_issue_id IS NULL OR hr.handwork_issue_id = p_handwork_issue_id;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. Forward Update: `rpc_list_godown_stock()` Exposes Separate `neck_pcs`
--    Rows with 0 meters AND > 0 Neck PCS now remain visible in Godown!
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
        'program_id',        g.program_id,
        'program_code',      p.program_code,
        'party_name',        p.party_name,
        'program_color_id',  g.program_color_id,
        'color_no',          pc.color_no,
        'color_name',        pc.color_name,
        'fabric_type',       g.display_fabric_type,
        'fabric_type_key',   g.fabric_type_key,
        'general_meters',    g.general_meters,
        'neck_meters',       g.neck_meters,
        'dupatta_meters',    g.dupatta_meters,
        'available_meters',  g.available_meters,
        'neck_pcs',          g.neck_pcs,
        'available_pcs',     g.available_pcs,
        'last_movement_at',  g.last_movement_at,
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
-- 10. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.neck_pcs_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.handwork_issues   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.handwork_receives FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.neck_pcs_receipts TO authenticated;
GRANT SELECT ON public.handwork_issues   TO authenticated;
GRANT SELECT ON public.handwork_receives TO authenticated;

GRANT SELECT, INSERT ON public.neck_pcs_receipts TO service_role;
GRANT SELECT, INSERT ON public.handwork_issues   TO service_role;
GRANT SELECT, INSERT ON public.handwork_receives TO service_role;

ALTER TABLE public.neck_pcs_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handwork_issues   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handwork_receives ENABLE ROW LEVEL SECURITY;

CREATE POLICY neck_pcs_receipts_select_admin_only
  ON public.neck_pcs_receipts FOR SELECT TO authenticated
  USING (app_private.is_active_admin());

CREATE POLICY handwork_issues_select_admin_only
  ON public.handwork_issues FOR SELECT TO authenticated
  USING (app_private.is_active_admin());

CREATE POLICY handwork_receives_select_admin_only
  ON public.handwork_receives FOR SELECT TO authenticated
  USING (app_private.is_active_admin());

REVOKE ALL ON FUNCTION public.rpc_record_neck_pcs_receipt(uuid, date, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_neck_pcs_receipt(uuid, date, integer, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_handwork_issue(uuid, uuid, text, text, date, integer, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_handwork_issue(uuid, uuid, text, text, date, integer, date, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_handwork_receive(uuid, date, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_handwork_receive(uuid, date, integer, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_neck_pcs_receipts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_neck_pcs_receipts(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_handwork_issues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_handwork_issues() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_handwork_receives(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_handwork_receives(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock() TO authenticated;
