-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 2: Component-Level Godown Stock
--                                                  & Material Allocation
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
--
-- SCOPE (Phase 3 — Task 2 ONLY):
--   Upgrades the EXISTING canonical stock ledger/balance design to track
--   separate component-level balances (`GENERAL`, `NECK`, `DUPATTA`) inside
--   the single `public.stock_balances` table. Does NOT create a second
--   balance system and does NOT modify already-applied Phase 1 migrations.
--
--   1. Add `component` (`public.stock_component NOT NULL DEFAULT 'GENERAL'`)
--      to `public.stock_balances` and extend `uq_stock_balances_bucket` to:
--        (program_id, program_color_id, fabric_type_key, location, component)
--      Existing Phase 2 receipts remain `GENERAL`.
--   2. Forward update `app_private.apply_stock_ledger_to_balances()` preserving
--      the PG 17.12 zero-row INSERT + atomic UPDATE fix, keyed by `component`.
--   3. Forward update `public.v_stock_balances` (appending `component` column)
--      so reconciliation matches `public.stock_balances` per component.
--   4. Strictly harden `app_private.assert_transfer_transaction_balanced()` to
--      explicitly validate same-location `GODOWN_COMPONENT_ALLOCATION` while
--      requiring distinct locations for all other `is_transfer = true` movements.
--   5. Create immutable `public.godown_material_allocations` table + Admin RPC
--      `public.rpc_allocate_godown_material(...)` + curated read RPC
--      `public.rpc_list_godown_material_allocations()`.
--   6. Forward update `public.rpc_create_neck_dupatta_issue(...)`:
--      - `NECK` issues deduct strictly from `component = 'NECK'` in GODOWN.
--      - `DUPATTA` issues deduct strictly from `component = 'DUPATTA'` in GODOWN.
--      - NEVER deducts from `GENERAL`!
--   7. Forward update `public.rpc_list_godown_stock()` to return separate
--      `general_meters`, `neck_meters`, `dupatta_meters`, and physical total
--      `available_meters` while keeping original `fabric_receipt_meters` intact.
--
-- OUT OF SCOPE:
--   - Return workflows (Embroidery/Khatli returns)
--   - Neck-to-Khatli PCS workflow
--   - Combined Production Handoff & Cutting workflows
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend Canonical `public.stock_balances` with `component`
-- -----------------------------------------------------------------------------
ALTER TABLE public.stock_balances
  ADD COLUMN IF NOT EXISTS component public.stock_component
    NOT NULL DEFAULT 'GENERAL'::public.stock_component;

-- Ensure any pre-existing null/untagged rows resolve to GENERAL (defensive).
UPDATE public.stock_balances
SET component = 'GENERAL'::public.stock_component
WHERE component IS NULL;

ALTER TABLE public.stock_balances
  DROP CONSTRAINT IF EXISTS uq_stock_balances_bucket;

ALTER TABLE public.stock_balances
  ADD CONSTRAINT uq_stock_balances_bucket UNIQUE NULLS NOT DISTINCT (
    program_id, program_color_id, fabric_type_key, location, component
  );

CREATE INDEX IF NOT EXISTS idx_stock_balances_program_component
  ON public.stock_balances (program_id, program_color_id, fabric_type_key, location, component)
  WHERE program_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Forward Update: `app_private.apply_stock_ledger_to_balances()`
--    Preserves PG 17.12 zero-row INSERT ... ON CONFLICT DO NOTHING + UPDATE.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.apply_stock_ledger_to_balances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_component public.stock_component;
BEGIN
  v_component := COALESCE(NEW.component, 'GENERAL'::public.stock_component);

  -- Step 1: Ensure bucket row exists with zero balances (passes CHECK >= 0).
  INSERT INTO public.stock_balances (
    program_id,
    program_color_id,
    fabric_type_key,
    display_fabric_type,
    location,
    component,
    balance_meter,
    balance_pcs,
    last_movement_at
  )
  VALUES (
    NEW.program_id,
    NEW.program_color_id,
    NEW.fabric_type_key,
    pg_catalog.btrim(NEW.fabric_type),
    NEW.location,
    v_component,
    0,
    0,
    NEW.created_at
  )
  ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING;

  -- Step 2: Atomically lock and apply delta to this exact component bucket.
  -- CHECK (balance_meter >= 0 AND balance_pcs >= 0) enforces non-negative
  -- balance independently for GENERAL, NECK, and DUPATTA.
  UPDATE public.stock_balances
  SET
    balance_meter    = public.stock_balances.balance_meter + NEW.delta_meter,
    balance_pcs      = public.stock_balances.balance_pcs   + NEW.delta_pcs,
    last_movement_at = GREATEST(public.stock_balances.last_movement_at, NEW.created_at)
  WHERE public.stock_balances.program_id       IS NOT DISTINCT FROM NEW.program_id
    AND public.stock_balances.program_color_id IS NOT DISTINCT FROM NEW.program_color_id
    AND public.stock_balances.fabric_type_key  = NEW.fabric_type_key
    AND public.stock_balances.location         = NEW.location
    AND public.stock_balances.component        = v_component;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Failed to locate stock_balances bucket for ledger row %.', NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.apply_stock_ledger_to_balances()
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `public.v_stock_balances` (appends `component` column)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_stock_balances
WITH (security_invoker = true) AS
SELECT
  program_id,
  program_color_id,
  fabric_type_key,
  MIN(btrim(fabric_type))                      AS display_fabric_type,
  location,
  COALESCE(SUM(delta_meter), 0)::numeric(12,3) AS balance_meter,
  COALESCE(SUM(delta_pcs), 0)::integer         AS balance_pcs,
  MAX(created_at)                              AS last_movement_at,
  component
FROM public.stock_ledger
GROUP BY program_id, program_color_id, fabric_type_key, location, component;

-- -----------------------------------------------------------------------------
-- 4. Strengthen Transfer Balance Validation (Explicit Component Conversion Rule)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.assert_transfer_transaction_balanced(
  p_txn_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_transfer        boolean;
  v_movement_type      text;
  v_leg_count          integer;
  v_distinct_types     integer;
  v_distinct_locations integer;
  v_distinct_programs  integer;
  v_distinct_colors    integer;
  v_distinct_comps     integer;
  v_sum_meter          numeric(12,3);
  v_sum_pcs            integer;
BEGIN
  SELECT lt.is_transfer, lt.movement_type
    INTO v_is_transfer, v_movement_type
  FROM public.ledger_transactions AS lt
  WHERE lt.id = p_txn_id
  FOR UPDATE;

  IF NOT COALESCE(v_is_transfer, false) THEN
    RETURN;
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT sl.fabric_type_key),
    pg_catalog.count(DISTINCT sl.location),
    pg_catalog.count(DISTINCT sl.program_id),
    pg_catalog.count(DISTINCT sl.program_color_id),
    pg_catalog.count(DISTINCT sl.component),
    COALESCE(pg_catalog.sum(sl.delta_meter), 0),
    COALESCE(pg_catalog.sum(sl.delta_pcs), 0)
  INTO
    v_leg_count,
    v_distinct_types,
    v_distinct_locations,
    v_distinct_programs,
    v_distinct_colors,
    v_distinct_comps,
    v_sum_meter,
    v_sum_pcs
  FROM public.stock_ledger AS sl
  WHERE sl.transaction_id = p_txn_id;

  IF v_leg_count < 2 THEN
    RAISE EXCEPTION 'Transfer transaction % must have at least 2 ledger legs (found %).',
      p_txn_id, v_leg_count;
  END IF;

  IF v_distinct_types <> 1 THEN
    RAISE EXCEPTION 'Transfer transaction % must use one normalized fabric_type_key (found %).',
      p_txn_id, v_distinct_types;
  END IF;

  IF v_sum_meter <> 0 OR v_sum_pcs <> 0 THEN
    RAISE EXCEPTION 'Transfer transaction % is unbalanced (meter sum: %, pcs sum: %).',
      p_txn_id, v_sum_meter, v_sum_pcs;
  END IF;

  IF v_movement_type = 'GODOWN_COMPONENT_ALLOCATION' THEN
    -- Same-location conversion strictly inside GODOWN for one Program + Color
    -- converting between two distinct components (e.g., GENERAL -> NECK/DUPATTA).
    IF v_distinct_locations <> 1 OR EXISTS (
      SELECT 1 FROM public.stock_ledger AS sl
      WHERE sl.transaction_id = p_txn_id
        AND sl.location <> 'GODOWN'::public.stock_location
    ) THEN
      RAISE EXCEPTION 'Component allocation transaction % must stay strictly within GODOWN.',
        p_txn_id;
    END IF;
    IF v_distinct_programs <> 1 OR v_distinct_colors <> 1 THEN
      RAISE EXCEPTION 'Component allocation transaction % cannot mix Programs or Colors.',
        p_txn_id;
    END IF;
    IF v_distinct_comps <> 2 THEN
      RAISE EXCEPTION 'Component allocation transaction % must convert between two distinct components.',
        p_txn_id;
    END IF;
  ELSE
    -- All other transfers must move stock between distinct locations (no same-location no-op).
    IF v_distinct_locations < 2 THEN
      RAISE EXCEPTION 'Transfer transaction % must move stock between distinct locations.',
        p_txn_id;
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_private.assert_transfer_transaction_balanced(uuid)
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Immutable Godown Material Allocation Table (GENERAL -> NECK | DUPATTA)
-- -----------------------------------------------------------------------------
CREATE TABLE public.godown_material_allocations (
  id               uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id   uuid                   NOT NULL UNIQUE
                     REFERENCES public.ledger_transactions (id) ON DELETE RESTRICT,
  program_id       uuid                   NOT NULL
                     REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id uuid                   NOT NULL,
  fabric_type      text                   NOT NULL,
  fabric_type_key  text                   GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  source_component public.stock_component NOT NULL DEFAULT 'GENERAL'::public.stock_component,
  target_component public.stock_component NOT NULL,
  location         public.stock_location  NOT NULL DEFAULT 'GODOWN'::public.stock_location,
  allocation_date  date                   NOT NULL,
  meter_qty        numeric(12,3)          NOT NULL,
  remarks          text,
  idempotency_key  uuid,
  created_by       uuid                   NOT NULL
                     REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at       timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT fk_godown_alloc_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT godown_alloc_fabric_not_blank
    CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT godown_alloc_source_general
    CHECK (source_component = 'GENERAL'::public.stock_component),
  CONSTRAINT godown_alloc_target_component
    CHECK (target_component IN ('NECK'::public.stock_component, 'DUPATTA'::public.stock_component)),
  CONSTRAINT godown_alloc_location_godown
    CHECK (location = 'GODOWN'::public.stock_location),
  CONSTRAINT godown_alloc_meter_positive
    CHECK (meter_qty > 0)
);

CREATE UNIQUE INDEX uq_godown_allocations_idempotency_key
  ON public.godown_material_allocations (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_godown_allocations_program_color
  ON public.godown_material_allocations (program_id, program_color_id, allocation_date DESC);

CREATE INDEX idx_godown_allocations_date
  ON public.godown_material_allocations (allocation_date DESC, created_at DESC);

CREATE TRIGGER trg_godown_allocations_immutable_row
  BEFORE UPDATE OR DELETE ON public.godown_material_allocations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_godown_allocations_immutable_truncate
  BEFORE TRUNCATE ON public.godown_material_allocations
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 6. Admin-Only RPC: Allocate Godown Stock from GENERAL -> NECK or DUPATTA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_allocate_godown_material(
  p_program_id       uuid,
  p_program_color_id uuid,
  p_fabric_type      text,
  p_target_component text,
  p_allocation_date  date,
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
  v_program      public.programs%ROWTYPE;
  v_color        public.program_colors%ROWTYPE;
  v_fabric_type  text;
  v_fabric_key   text;
  v_target_text  text;
  v_target_comp  public.stock_component;
  v_remarks      text;
  v_meter_qty    numeric(12,3);
  v_general_bal  public.stock_balances%ROWTYPE;
  v_existing     public.godown_material_allocations%ROWTYPE;
  v_alloc_id     uuid;
  v_txn_id       uuid;
  v_created      public.godown_material_allocations%ROWTYPE;
  v_reason       text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can allocate Godown material.'
      USING ERRCODE = '42501';
  END IF;

  v_fabric_type := pg_catalog.btrim(COALESCE(p_fabric_type, ''));
  v_fabric_key  := pg_catalog.lower(v_fabric_type);
  v_target_text := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_target_component, '')));
  v_remarks     := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');
  v_meter_qty   := p_meter_qty;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Program is required.' USING ERRCODE = '22023';
  END IF;
  IF p_program_color_id IS NULL THEN
    RAISE EXCEPTION 'Program Color is required.' USING ERRCODE = '22023';
  END IF;
  IF v_fabric_type = '' THEN
    RAISE EXCEPTION 'Fabric type is required.' USING ERRCODE = '22023';
  END IF;
  IF v_target_text NOT IN ('NECK', 'DUPATTA') THEN
    RAISE EXCEPTION 'Allocate To must be NECK or DUPATTA.' USING ERRCODE = '22023';
  END IF;
  IF p_allocation_date IS NULL THEN
    RAISE EXCEPTION 'Allocation date is required.' USING ERRCODE = '22023';
  END IF;
  IF v_meter_qty IS NULL OR v_meter_qty <= 0 THEN
    RAISE EXCEPTION 'Allocation meter quantity must be greater than 0.' USING ERRCODE = '22023';
  END IF;

  v_target_comp := v_target_text::public.stock_component;

  -- Idempotency guard: prevent duplicate allocations on retry/offline replay
  IF p_idempotency_key IS NOT NULL THEN
    SELECT a.*
      INTO v_existing
    FROM public.godown_material_allocations AS a
    WHERE a.idempotency_key = p_idempotency_key;

    IF FOUND THEN
      IF v_existing.program_id = p_program_id
         AND v_existing.program_color_id = p_program_color_id
         AND v_existing.fabric_type_key = v_fabric_key
         AND v_existing.target_component = v_target_comp
         AND v_existing.allocation_date = p_allocation_date
         AND v_existing.meter_qty = v_meter_qty THEN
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
          'source_component', v_existing.source_component,
          'target_component', v_existing.target_component,
          'allocation_date', v_existing.allocation_date,
          'meter_qty', v_existing.meter_qty,
          'remarks', v_existing.remarks,
          'created_at', v_existing.created_at,
          'deduplicated', true
        );
      END IF;

      RAISE EXCEPTION 'Duplicate idempotency key used for a different material allocation payload.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- Verify active Program & strictly matching Color (F-01)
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

  -- Lock canonical GODOWN GENERAL bucket row ONLY
  SELECT sb.* INTO v_general_bal
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_program.id
    AND sb.program_color_id = v_color.id
    AND sb.fabric_type_key = v_fabric_key
    AND sb.location = 'GODOWN'::public.stock_location
    AND sb.component = 'GENERAL'::public.stock_component
  FOR UPDATE;

  IF NOT FOUND OR v_general_bal.balance_meter <= 0 THEN
    RAISE EXCEPTION 'No GENERAL Godown stock available for Program % / Color % / Fabric %.',
      v_program.program_code, v_color.color_name, v_fabric_type
      USING ERRCODE = '22023';
  END IF;

  IF v_general_bal.balance_meter < v_meter_qty THEN
    RAISE EXCEPTION 'Insufficient GENERAL Godown stock. Available: % m, Requested: % m.',
      v_general_bal.balance_meter, v_meter_qty
      USING ERRCODE = '22023';
  END IF;

  v_fabric_type := v_general_bal.display_fabric_type;
  v_alloc_id    := pg_catalog.gen_random_uuid();
  v_reason      := COALESCE(
    v_remarks,
    'Allocated ' || v_meter_qty || ' m from GENERAL to ' || v_target_text
      || ' inside Godown (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
  );

  -- V-06 compliant atomic zero-sum same-location component conversion:
  -- Total physical stock in GODOWN does NOT change.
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
    'GODOWN_COMPONENT_ALLOCATION',
    true,
    'godown_material_allocations',
    v_alloc_id,
    v_reason,
    auth.uid()
  )
  RETURNING id INTO v_txn_id;

  -- Leg 1: Debit GENERAL | Leg 2: Credit NECK or DUPATTA (both inside GODOWN)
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
      'GODOWN'::public.stock_location, v_target_comp,
      v_meter_qty, 0, v_reason, auth.uid()
    );

  INSERT INTO public.godown_material_allocations (
    id, transaction_id, program_id, program_color_id, fabric_type,
    source_component, target_component, location,
    allocation_date, meter_qty, remarks, idempotency_key, created_by
  )
  VALUES (
    v_alloc_id, v_txn_id, v_program.id, v_color.id, v_fabric_type,
    'GENERAL'::public.stock_component, v_target_comp, 'GODOWN'::public.stock_location,
    p_allocation_date, v_meter_qty, v_remarks, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'godown_material_allocations',
    v_created.id::text,
    'ADJUST'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'location', 'GODOWN',
      'source_component', 'GENERAL',
      'general_balance_before', v_general_bal.balance_meter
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
      'source_component', 'GENERAL',
      'target_component', v_target_text,
      'meter_qty', v_meter_qty,
      'general_balance_after', v_general_bal.balance_meter - v_meter_qty,
      'allocation_date', v_created.allocation_date,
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
    'source_component', v_created.source_component,
    'target_component', v_created.target_component,
    'allocation_date', v_created.allocation_date,
    'meter_qty', v_created.meter_qty,
    'remarks', v_created.remarks,
    'created_at', v_created.created_at,
    'deduplicated', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Curated Read RPC: `rpc_list_godown_material_allocations()`
--    ADMIN & OWNER only (F-03 compliant; no auth UUIDs / idempotency keys).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_godown_material_allocations()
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
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Godown material allocations.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',               a.id,
        'program_id',       a.program_id,
        'program_code',     p.program_code,
        'party_name',       p.party_name,
        'program_color_id', a.program_color_id,
        'color_no',         pc.color_no,
        'color_name',       pc.color_name,
        'fabric_type',      a.fabric_type,
        'source_component', a.source_component,
        'target_component', a.target_component,
        'allocation_date',  a.allocation_date,
        'meter_qty',        a.meter_qty,
        'remarks',          a.remarks,
        'created_at',       a.created_at
      )
      ORDER BY a.allocation_date DESC, a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.godown_material_allocations AS a
  JOIN public.programs AS p ON p.id = a.program_id
  JOIN public.program_colors AS pc ON pc.id = a.program_color_id;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Forward Update: `rpc_create_neck_dupatta_issue(...)`
--    STRICT component deduction:
--      * NECK issue    -> deducts ONLY from GODOWN component = 'NECK'
--      * DUPATTA issue -> deducts ONLY from GODOWN component = 'DUPATTA'
--      * NEVER deducts from 'GENERAL'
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

  v_material_comp := v_material::public.stock_component;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT ndi.* INTO v_existing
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

  IF v_destination = 'EMBROIDERY' THEN
    v_dest_location := 'EMBROIDERY_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_EMBROIDERY';
  ELSE
    v_dest_location := 'KHATLI_PENDING'::public.stock_location;
    v_movement_type := 'GODOWN_TO_KHATLI';
  END IF;

  -- Lock strictly the MATCHING component bucket in GODOWN (NECK or DUPATTA).
  -- NEVER reads or deducts from GENERAL stock!
  SELECT sb.* INTO v_balance
  FROM public.stock_balances AS sb
  WHERE sb.program_id = v_program.id
    AND sb.program_color_id = v_color.id
    AND sb.fabric_type_key = v_fabric_key
    AND sb.location = 'GODOWN'::public.stock_location
    AND sb.component = v_material_comp
  FOR UPDATE;

  IF NOT FOUND OR v_balance.balance_meter <= 0 THEN
    RAISE EXCEPTION 'No % stock available in Godown for Program % / Color % / Fabric %. Allocate from GENERAL first.',
      v_material, v_program.program_code, v_color.color_name, v_fabric_type
      USING ERRCODE = '22023';
  END IF;

  IF v_balance.balance_meter < v_meter_qty THEN
    RAISE EXCEPTION 'Insufficient % stock in Godown. Available: % m, Requested: % m.',
      v_material, v_balance.balance_meter, v_meter_qty
      USING ERRCODE = '22023';
  END IF;

  v_fabric_type := v_balance.display_fabric_type;
  v_issue_id    := pg_catalog.gen_random_uuid();
  v_reason      := COALESCE(
    v_remarks,
    v_material || ' issued from Godown to ' || v_destination
      || ' (Program ' || v_program.program_code || ' / Color ' || v_color.color_name || ')'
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

  -- Leg 1: Deduct ONLY from matching component (NECK or DUPATTA) in GODOWN
  -- Leg 2: Credit matching component into EMBROIDERY_PENDING or KHATLI_PENDING
  INSERT INTO public.stock_ledger (
    transaction_id, program_id, program_color_id, fabric_type,
    location, component, delta_meter, delta_pcs, reason, created_by
  )
  VALUES
    (
      v_txn_id, v_program.id, v_color.id, v_fabric_type,
      'GODOWN'::public.stock_location, v_material_comp,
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
      'component', v_material,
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
-- 9. Forward Update: `rpc_list_godown_stock()` Returns Separate Component Balances
--    GENERAL, NECK, DUPATTA + physical total (`available_meters`).
--    Original `fabric_receipt_meters` stay intact with zero invented roll IDs.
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
      COALESCE(SUM(sb.balance_pcs), 0)::integer         AS available_pcs,
      MAX(sb.last_movement_at)                          AS last_movement_at
    FROM public.stock_balances AS sb
    WHERE sb.location = 'GODOWN'::public.stock_location
    GROUP BY sb.program_id, sb.program_color_id, sb.fabric_type_key
    HAVING COALESCE(SUM(sb.balance_meter), 0) > 0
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
REVOKE ALL ON public.godown_material_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.godown_material_allocations TO authenticated;
GRANT SELECT, INSERT ON public.godown_material_allocations TO service_role;

ALTER TABLE public.godown_material_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY godown_material_allocations_select_admin_only
  ON public.godown_material_allocations
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

REVOKE ALL ON FUNCTION public.rpc_allocate_godown_material(uuid, uuid, text, text, date, numeric, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_allocate_godown_material(uuid, uuid, text, text, date, numeric, text, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_material_allocations()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_material_allocations()
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_neck_dupatta_issue(uuid, uuid, text, text, text, date, numeric, text, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_godown_stock()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_godown_stock()
  TO authenticated;
