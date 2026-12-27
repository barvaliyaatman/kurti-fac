-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 5: Dupatta PCS Receipts &
--                                                  Combined Production Issue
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
--                20261227062000_phase3_neck_pcs_and_handwork.sql
--
-- SCOPE (Phase 3 — Task 5 ONLY):
--   1. Adds missing `public.dupatta_pcs_receipts` + Admin RPC
--      `rpc_record_dupatta_pcs_receipt(...)` + read RPC
--      `rpc_list_dupatta_pcs_receipts()` mirroring `neck_pcs_receipts`:
--        * Links strictly to a `DUPATTA` + `EMBROIDERY` issue.
--        * Independent of meter returns; zero meter-to-PCS conversion.
--        * Credits exact physical Dupatta PCS into GODOWN (`component = 'DUPATTA'`,
--          `delta_meter = 0`, `delta_pcs = +qty`).
--   2. Forward updates `rpc_list_godown_stock()` to expose `dupatta_pcs`
--      alongside `neck_pcs`, `general_meters`, `neck_meters`, `dupatta_meters`.
--   3. Adds immutable `public.production_issues` + Admin RPC
--      `rpc_create_production_issue(...)`:
--        * Combined issue ONLY — BOTH `neck_pcs > 0` AND `dupatta_pcs > 0`.
--        * Deducts ONLY from GODOWN PCS balances (`NECK` and `DUPATTA`) and
--          transfers directly to `CUTTING` (NEVER routed through `PRODUCTION`).
--        * Never deducts from meters, Embroidery, or Handwork directly.
--        * Posts TWO zero-sum transfer headers inside ONE atomic transaction
--          (one for Neck, one for Dupatta) so Neck and Dupatta can have the
--          same OR different `fabric_type` without weakening
--          `assert_transfer_transaction_balanced()`.
--        * Deterministic row locking (`FOR UPDATE`) prevents deadlocks and
--          concurrent over-issuing.
--        * Idempotency key prevents duplicate combined issues.
--   4. Curated read RPC `rpc_list_production_issues()`:
--        * Accessible to active `ADMIN`, `OWNER`, AND `CUTTING_MASTER`
--          (CUTTING_MASTER views issued Production records only; read-only).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Immutable Dupatta PCS Receipts from Embroidery (`GODOWN`, `DUPATTA`, PCS)
-- -----------------------------------------------------------------------------
CREATE TABLE public.dupatta_pcs_receipts (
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
  component        public.stock_component NOT NULL DEFAULT 'DUPATTA'::public.stock_component,
  location         public.stock_location  NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  receipt_date     date                   NOT NULL,
  pcs_qty          integer                NOT NULL,
  remarks          text,
  idempotency_key  uuid,
  created_by       uuid                   NOT NULL
                     REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at       timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT fk_dupatta_pcs_receipts_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT dupatta_pcs_receipts_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT dupatta_pcs_receipts_component_dupatta
    CHECK (component = 'DUPATTA'::public.stock_component),
  CONSTRAINT dupatta_pcs_receipts_location_godown
    CHECK (location = 'GODOWN'::public.stock_location),
  CONSTRAINT dupatta_pcs_receipts_pcs_positive
    CHECK (pcs_qty > 0)
);

CREATE UNIQUE INDEX uq_dupatta_pcs_receipts_idempotency_key
  ON public.dupatta_pcs_receipts (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_dupatta_pcs_receipts_issue_date
  ON public.dupatta_pcs_receipts (issue_id, receipt_date DESC, created_at DESC);

CREATE INDEX idx_dupatta_pcs_receipts_program_color
  ON public.dupatta_pcs_receipts (program_id, program_color_id, receipt_date DESC);

CREATE TRIGGER trg_dupatta_pcs_receipts_immutable_row
  BEFORE UPDATE OR DELETE ON public.dupatta_pcs_receipts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_dupatta_pcs_receipts_immutable_truncate
  BEFORE TRUNCATE ON public.dupatta_pcs_receipts
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 2. Immutable Combined Production Issue Table (Neck + Dupatta PCS Together)
-- -----------------------------------------------------------------------------
CREATE TABLE public.production_issues (
  id                     uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  neck_transaction_id    uuid                  NOT NULL UNIQUE
                           REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  dupatta_transaction_id uuid                  NOT NULL UNIQUE
                           REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id             uuid                  NOT NULL
                           REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id       uuid                  NOT NULL,
  neck_fabric_type       text                  NOT NULL,
  dupatta_fabric_type    text                  NOT NULL,
  neck_pcs               integer               NOT NULL,
  dupatta_pcs            integer               NOT NULL,
  source_location        public.stock_location NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  destination_location   public.stock_location NOT NULL DEFAULT 'CUTTING'::public.stock_location,
  issue_date             date                  NOT NULL,
  remarks                text,
  idempotency_key        uuid,
  created_by             uuid                  NOT NULL
                           REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at             timestamptz           NOT NULL DEFAULT now(),

  CONSTRAINT fk_production_issues_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT production_issues_neck_fabric_not_blank
    CHECK (btrim(neck_fabric_type) <> ''),
  CONSTRAINT production_issues_dupatta_fabric_not_blank
    CHECK (btrim(dupatta_fabric_type) <> ''),
  CONSTRAINT production_issues_distinct_txns
    CHECK (neck_transaction_id <> dupatta_transaction_id),
  CONSTRAINT production_issues_neck_pcs_positive
    CHECK (neck_pcs > 0),
  CONSTRAINT production_issues_dupatta_pcs_positive
    CHECK (dupatta_pcs > 0),
  CONSTRAINT production_issues_source_godown
    CHECK (source_location = 'GODOWN'::public.stock_location),
  CONSTRAINT production_issues_dest_cutting
    CHECK (destination_location = 'CUTTING'::public.stock_location)
);

CREATE UNIQUE INDEX uq_production_issues_idempotency_key
  ON public.production_issues (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_production_issues_program_color
  ON public.production_issues (program_id, program_color_id, issue_date DESC);

CREATE INDEX idx_production_issues_date
  ON public.production_issues (issue_date DESC, created_at DESC);

CREATE TRIGGER trg_production_issues_immutable_row
  BEFORE UPDATE OR DELETE ON public.production_issues
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_production_issues_immutable_truncate
  BEFORE TRUNCATE ON public.production_issues
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 3. Admin-Only RPC: Record Returned Dupatta PCS from Embroidery
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_record_dupatta_pcs_receipt(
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
  v_existing   public.dupatta_pcs_receipts%ROWTYPE;
  v_created    public.dupatta_pcs_receipts%ROWTYPE;
  v_remarks    text;
  v_receipt_id uuid;
  v_txn_id     uuid;
  v_reason     text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can record returned Dupatta PCS.'
      USING ERRCODE = '42501';
  END IF;

  IF p_issue_id IS NULL THEN
    RAISE EXCEPTION 'Embroidery Dupatta issue record is required.' USING ERRCODE = '22023';
  END IF;
  IF p_receipt_date IS NULL THEN
    RAISE EXCEPTION 'Receipt date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_pcs_qty IS NULL OR p_pcs_qty <= 0 THEN
    RAISE EXCEPTION 'Received Dupatta PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;

  v_remarks := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  IF p_idempotency_key IS NOT NULL THEN
    SELECT dr.* INTO v_existing
    FROM public.dupatta_pcs_receipts AS dr
    WHERE dr.idempotency_key = p_idempotency_key;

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

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Dupatta PCS receipt payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT i.* INTO v_issue
  FROM public.neck_dupatta_issues AS i
  WHERE i.id = p_issue_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced Dupatta issue record not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_issue.material_type <> 'DUPATTA' THEN
    RAISE EXCEPTION 'Dupatta PCS receipt only applies to DUPATTA issues.'
      USING ERRCODE = '22023';
  END IF;

  IF v_issue.destination <> 'EMBROIDERY' THEN
    RAISE EXCEPTION 'Returned Dupatta PCS receipt must link to a Dupatta issue sent to Embroidery.'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program FROM public.programs AS p WHERE p.id = v_issue.program_id;
  SELECT pc.* INTO v_color FROM public.program_colors AS pc WHERE pc.id = v_issue.program_color_id;

  v_receipt_id := pg_catalog.gen_random_uuid();
  v_reason := COALESCE(
    v_remarks,
    'Received ' || p_pcs_qty || ' Dupatta PCS from Embroidery into Godown'
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, 'EMBROIDERY_DUPATTA_PCS_RECEIPT', false,
    'dupatta_pcs_receipts', v_receipt_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Strictly PCS-only credit into GODOWN DUPATTA (delta_meter = 0)
  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES (
    v_txn_id, v_issue.program_id, v_issue.program_color_id, v_issue.fabric_type,
    'GODOWN'::public.stock_location, 'DUPATTA'::public.stock_component,
    0, p_pcs_qty, v_reason, auth.uid()
  );

  INSERT INTO public.dupatta_pcs_receipts (
    id, issue_id, transaction_id, program_id, program_color_id,
    fabric_type, component, location, receipt_date, pcs_qty,
    remarks, idempotency_key, created_by
  )
  VALUES (
    v_receipt_id, v_issue.id, v_txn_id, v_issue.program_id, v_issue.program_color_id,
    v_issue.fabric_type, 'DUPATTA'::public.stock_component, 'GODOWN'::public.stock_location,
    p_receipt_date, p_pcs_qty, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'dupatta_pcs_receipts',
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
      'component', 'DUPATTA',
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
-- 4. Admin-Only RPC: Atomic Combined Production Issue (Neck + Dupatta Together)
--    Posts two balanced zero-sum transfers in ONE database transaction:
--      * Neck:    GODOWN (-neck_pcs)    -> CUTTING (+neck_pcs)
--      * Dupatta: GODOWN (-dupatta_pcs) -> CUTTING (+dupatta_pcs)
--    Never routes stock through PRODUCTION.
--    Supports same OR different fabric_type for Neck and Dupatta without
--    weakening `assert_transfer_transaction_balanced()`.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_production_issue(
  p_program_id          uuid,
  p_program_color_id    uuid,
  p_neck_fabric_type    text,
  p_dupatta_fabric_type text,
  p_neck_pcs            integer,
  p_dupatta_pcs         integer,
  p_issue_date          date,
  p_remarks             text DEFAULT NULL,
  p_idempotency_key     uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program      public.programs%ROWTYPE;
  v_color        public.program_colors%ROWTYPE;
  v_neck_fab     text;
  v_dup_fab      text;
  v_neck_key     text;
  v_dup_key      text;
  v_remarks      text;
  v_neck_bal     public.stock_balances%ROWTYPE;
  v_dup_bal      public.stock_balances%ROWTYPE;
  v_existing     public.production_issues%ROWTYPE;
  v_created      public.production_issues%ROWTYPE;
  v_issue_id     uuid;
  v_neck_txn_id  uuid;
  v_dup_txn_id   uuid;
  v_reason       text;
  v_locked_row   public.stock_balances%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can create Production Issues to Cutting.'
      USING ERRCODE = '42501';
  END IF;

  v_neck_fab := pg_catalog.btrim(COALESCE(p_neck_fabric_type, ''));
  v_dup_fab  := pg_catalog.btrim(COALESCE(p_dupatta_fabric_type, ''));
  v_neck_key := pg_catalog.lower(v_neck_fab);
  v_dup_key  := pg_catalog.lower(v_dup_fab);
  v_remarks  := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Program is required.' USING ERRCODE = '22023';
  END IF;
  IF p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Program Color is required.' USING ERRCODE = '22023';
  END IF;
  IF v_neck_fab = '' THEN
    RAISE EXCEPTION 'Select a Neck PCS Godown stock bucket.' USING ERRCODE = '22023';
  END IF;
  IF v_dup_fab = '' THEN
    RAISE EXCEPTION 'Select a Dupatta PCS Godown stock bucket.' USING ERRCODE = '22023';
  END IF;
  IF p_neck_pcs IS NULL OR p_neck_pcs <= 0 THEN
    RAISE EXCEPTION 'Combined Production Issue requires Neck PCS > 0.' USING ERRCODE = '22023';
  END IF;
  IF p_dupatta_pcs IS NULL OR p_dupatta_pcs <= 0 THEN
    RAISE EXCEPTION 'Combined Production Issue requires Dupatta PCS > 0.' USING ERRCODE = '22023';
  END IF;
  IF p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Issue date is required.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT pi.* INTO v_existing
    FROM public.production_issues AS pi
    WHERE pi.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.program_id = p_program_id
         AND v_existing.program_color_id = p_program_color_id
         AND pg_catalog.lower(pg_catalog.btrim(v_existing.neck_fabric_type)) = v_neck_key
         AND pg_catalog.lower(pg_catalog.btrim(v_existing.dupatta_fabric_type)) = v_dup_key
         AND v_existing.neck_pcs = p_neck_pcs
         AND v_existing.dupatta_pcs = p_dupatta_pcs
         AND v_existing.issue_date = p_issue_date THEN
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
          'neck_fabric_type', v_existing.neck_fabric_type,
          'dupatta_fabric_type', v_existing.dupatta_fabric_type,
          'neck_pcs', v_existing.neck_pcs,
          'dupatta_pcs', v_existing.dupatta_pcs,
          'source_location', v_existing.source_location,
          'destination_location', v_existing.destination_location,
          'issue_date', v_existing.issue_date,
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different Production Issue payload.'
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

  -- Deterministic lock order (by stock_balances.id) prevents deadlocks
  -- when two combined issues contend for the same Godown PCS rows.
  FOR v_locked_row IN
    SELECT sb.*
    FROM public.stock_balances AS sb
    WHERE sb.program_id = v_program.id
      AND sb.program_color_id = v_color.id
      AND sb.location = 'GODOWN'::public.stock_location
      AND (
        (sb.component = 'NECK'::public.stock_component AND sb.fabric_type_key = v_neck_key)
        OR
        (sb.component = 'DUPATTA'::public.stock_component AND sb.fabric_type_key = v_dup_key)
      )
    ORDER BY sb.id
    FOR UPDATE
  LOOP
    IF v_locked_row.component = 'NECK'::public.stock_component THEN
      v_neck_bal := v_locked_row;
    ELSE
      v_dup_bal := v_locked_row;
    END IF;
  END LOOP;

  IF v_neck_bal.id IS NULL OR v_neck_bal.balance_pcs <= 0 THEN
    RAISE EXCEPTION 'No Neck PCS available in Godown for Program % / Color % / Fabric %.',
      v_program.program_code, v_color.color_name, v_neck_fab
      USING ERRCODE = '22023';
  END IF;
  IF v_neck_bal.balance_pcs < p_neck_pcs THEN
    RAISE EXCEPTION 'Insufficient Neck PCS in Godown. Available: % PCS, Requested: % PCS.',
      v_neck_bal.balance_pcs, p_neck_pcs
      USING ERRCODE = '22023';
  END IF;

  IF v_dup_bal.id IS NULL OR v_dup_bal.balance_pcs <= 0 THEN
    RAISE EXCEPTION 'No Dupatta PCS available in Godown for Program % / Color % / Fabric %.',
      v_program.program_code, v_color.color_name, v_dup_fab
      USING ERRCODE = '22023';
  END IF;
  IF v_dup_bal.balance_pcs < p_dupatta_pcs THEN
    RAISE EXCEPTION 'Insufficient Dupatta PCS in Godown. Available: % PCS, Requested: % PCS.',
      v_dup_bal.balance_pcs, p_dupatta_pcs
      USING ERRCODE = '22023';
  END IF;

  v_neck_fab := v_neck_bal.display_fabric_type;
  v_dup_fab  := v_dup_bal.display_fabric_type;
  v_issue_id := pg_catalog.gen_random_uuid();
  v_reason   := COALESCE(
    v_remarks,
    'Combined Production Issue to Cutting: ' || p_neck_pcs || ' Neck PCS + '
      || p_dupatta_pcs || ' Dupatta PCS (Program ' || v_program.program_code
      || ' / Color ' || v_color.color_name || ')'
  );

  -- Transfer 1 (Neck): GODOWN (-neck_pcs) -> CUTTING (+neck_pcs)
  INSERT INTO public.ledger_transactions (
    idempotency_key, movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    p_idempotency_key, 'GODOWN_TO_CUTTING_NECK', true,
    'production_issues', v_issue_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_neck_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_neck_txn_id, v_program.id, v_color.id, v_neck_fab,
      'GODOWN'::public.stock_location, 'NECK'::public.stock_component,
      0, -p_neck_pcs, v_reason, auth.uid()
    ),
    (
      v_neck_txn_id, v_program.id, v_color.id, v_neck_fab,
      'CUTTING'::public.stock_location, 'NECK'::public.stock_component,
      0, p_neck_pcs, v_reason, auth.uid()
    );

  -- Transfer 2 (Dupatta): GODOWN (-dupatta_pcs) -> CUTTING (+dupatta_pcs)
  -- (Same DB transaction: either both Neck & Dupatta commit together or neither does.)
  INSERT INTO public.ledger_transactions (
    movement_type, is_transfer,
    reference_type, reference_id, reason, created_by
  )
  VALUES (
    'GODOWN_TO_CUTTING_DUPATTA', true,
    'production_issues', v_issue_id, v_reason, auth.uid()
  )
  RETURNING id INTO v_dup_txn_id;

  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_dup_txn_id, v_program.id, v_color.id, v_dup_fab,
      'GODOWN'::public.stock_location, 'DUPATTA'::public.stock_component,
      0, -p_dupatta_pcs, v_reason, auth.uid()
    ),
    (
      v_dup_txn_id, v_program.id, v_color.id, v_dup_fab,
      'CUTTING'::public.stock_location, 'DUPATTA'::public.stock_component,
      0, p_dupatta_pcs, v_reason, auth.uid()
    );

  INSERT INTO public.production_issues (
    id, neck_transaction_id, dupatta_transaction_id,
    program_id, program_color_id,
    neck_fabric_type, dupatta_fabric_type,
    neck_pcs, dupatta_pcs,
    source_location, destination_location,
    issue_date, remarks, idempotency_key, created_by
  )
  VALUES (
    v_issue_id, v_neck_txn_id, v_dup_txn_id,
    v_program.id, v_color.id,
    v_neck_fab, v_dup_fab,
    p_neck_pcs, p_dupatta_pcs,
    'GODOWN'::public.stock_location, 'CUTTING'::public.stock_location,
    p_issue_date, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'production_issues',
    v_created.id::text,
    'ISSUE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'neck_pcs_before', v_neck_bal.balance_pcs,
      'dupatta_pcs_before', v_dup_bal.balance_pcs
    ),
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'neck_transaction_id', v_neck_txn_id,
      'dupatta_transaction_id', v_dup_txn_id,
      'program_id', v_program.id,
      'program_code', v_program.program_code,
      'program_color_id', v_color.id,
      'color_name', v_color.color_name,
      'neck_fabric_type', v_neck_fab,
      'dupatta_fabric_type', v_dup_fab,
      'neck_pcs', p_neck_pcs,
      'dupatta_pcs', p_dupatta_pcs,
      'source_location', 'GODOWN',
      'destination_location', 'CUTTING',
      'neck_pcs_after', v_neck_bal.balance_pcs - p_neck_pcs,
      'dupatta_pcs_after', v_dup_bal.balance_pcs - p_dupatta_pcs,
      'issue_date', v_created.issue_date,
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
    'neck_fabric_type', v_created.neck_fabric_type,
    'dupatta_fabric_type', v_created.dupatta_fabric_type,
    'neck_pcs', v_created.neck_pcs,
    'dupatta_pcs', v_created.dupatta_pcs,
    'source_location', v_created.source_location,
    'destination_location', v_created.destination_location,
    'issue_date', v_created.issue_date,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Curated Read RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_dupatta_pcs_receipts(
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
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Dupatta PCS receipts.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',               dr.id,
        'issue_id',         dr.issue_id,
        'program_id',       dr.program_id,
        'program_code',     p.program_code,
        'party_name',       p.party_name,
        'program_color_id', dr.program_color_id,
        'color_no',         pc.color_no,
        'color_name',       pc.color_name,
        'fabric_type',      dr.fabric_type,
        'receipt_date',     dr.receipt_date,
        'pcs_qty',          dr.pcs_qty,
        'remarks',          dr.remarks,
        'created_at',       dr.created_at
      )
      ORDER BY dr.receipt_date DESC, dr.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.dupatta_pcs_receipts AS dr
  JOIN public.programs AS p ON p.id = dr.program_id
  JOIN public.program_colors AS pc ON pc.id = dr.program_color_id
  WHERE p_issue_id IS NULL OR dr.issue_id = p_issue_id;

  RETURN v_rows;
END;
$$;

-- Accessible to active ADMIN, OWNER, and CUTTING_MASTER (read-only issued info).
CREATE OR REPLACE FUNCTION public.rpc_list_production_issues()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT app_private.is_authenticated_active() THEN
    RAISE EXCEPTION 'Active authenticated account required to view Production Issues.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                  pi.id,
        'program_id',          pi.program_id,
        'program_code',        p.program_code,
        'party_name',          p.party_name,
        'program_color_id',    pi.program_color_id,
        'color_no',            pc.color_no,
        'color_name',          pc.color_name,
        'neck_fabric_type',    pi.neck_fabric_type,
        'dupatta_fabric_type', pi.dupatta_fabric_type,
        'neck_pcs',             pi.neck_pcs,
        'dupatta_pcs',          pi.dupatta_pcs,
        'source_location',      pi.source_location,
        'destination_location', pi.destination_location,
        'issue_date',           pi.issue_date,
        'remarks',             pi.remarks,
        'created_at',          pi.created_at
      )
      ORDER BY pi.issue_date DESC, pi.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.production_issues AS pi
  JOIN public.programs AS p ON p.id = pi.program_id
  JOIN public.program_colors AS pc ON pc.id = pi.program_color_id;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Forward Update: `rpc_list_godown_stock()` Exposes `dupatta_pcs` Too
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
        'dupatta_pcs',       g.dupatta_pcs,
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
-- 7. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.dupatta_pcs_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.production_issues    FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.dupatta_pcs_receipts TO authenticated;
GRANT SELECT ON public.production_issues    TO authenticated;

GRANT SELECT, INSERT ON public.dupatta_pcs_receipts TO service_role;
GRANT SELECT, INSERT ON public.production_issues    TO service_role;

ALTER TABLE public.dupatta_pcs_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_issues    ENABLE ROW LEVEL SECURITY;

CREATE POLICY dupatta_pcs_receipts_select_admin_only
  ON public.dupatta_pcs_receipts FOR SELECT TO authenticated
  USING (app_private.is_active_admin());

CREATE POLICY production_issues_select_admin_only
  ON public.production_issues FOR SELECT TO authenticated
  USING (app_private.is_active_admin());

REVOKE ALL ON FUNCTION public.rpc_record_dupatta_pcs_receipt(uuid, date, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_dupatta_pcs_receipt(uuid, date, integer, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_production_issue(uuid, uuid, text, text, integer, integer, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_production_issue(uuid, uuid, text, text, integer, integer, date, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_dupatta_pcs_receipts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_dupatta_pcs_receipts(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_production_issues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_production_issues() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock() TO authenticated;
