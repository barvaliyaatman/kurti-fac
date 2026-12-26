-- =============================================================================
-- Kurti Factory Management App — Proposed Supabase PostgreSQL Schema (Revised)
-- Phase 1 – Task 1: Security & Integrity Corrections (F-01 through F-09)
-- =============================================================================
-- STATUS:        PROPOSAL — DO NOT EXECUTE YET (not a live migration).
-- TARGET DB:     Supabase PostgreSQL 15+ (required for security_invoker = true
--                and UNIQUE NULLS NOT DISTINCT). Single-factory; NO multi-tenancy.
-- AUTH:          Supabase Auth (mobile number + password; NO public signup;
--                NO OTP EVER; Admin-only account creation & password reset).
-- SECURITY:      Never expose Supabase service_role credentials in frontend
--                code or VITE_* env vars. Enforce RLS on every exposed table.
-- LEGACY NOTE:   Existing SQLite data (data/kurti_factory.db*) is NOT migrated.
--                Preserve legacy SQLite files unchanged; never use SQLite for
--                new features.
--
-- =============================================================================
-- REQUIRED NON-SQL SUPABASE CONFIGURATION & BOOTSTRAP CHECKLIST (F-05)
-- =============================================================================
-- SQL alone cannot enforce Auth dashboard or Edge Function settings. Before
-- applying any future migration to a Supabase project:
--   1. Disable public signups in Supabase Auth ("Enable sign ups" = OFF /
--      enable_signup = false) and verify unauthenticated signup is rejected.
--   2. Enable Phone/password login with global signup disabled
--      (enable_signup = false) and SMS delivery disabled (NO OTP — EVER).
--   3. Create the FIRST bootstrap ADMIN once via a protected server-side/CLI
--      script (never via frontend code or public HTTP route; never commit
--      credentials). That sole row has created_by = NULL (enforced by
--      uq_profiles_single_bootstrap + CHECK role = 'ADMIN').
--   4. Route ALL subsequent account creation, mobile_number updates, role
--      changes, and activation/deactivation through a protected Edge Function:
--        - Verify caller JWT AND query live public.profiles
--          (role = 'ADMIN' AND is_active = true; never trust JWT claims alone).
--        - Create/update auth.users via server-side Auth Admin API.
--        - Update public.profiles + insert public.audit_logs atomically.
--        - On profile insert failure after auth.users creation, delete the
--          newly created auth.users record (compensation to avoid orphans).
--        - On deactivation: set profiles.is_active = false AND ban/revoke user
--          sessions in Supabase Auth (never hard-delete Auth users referenced
--          by immutable ledger/audit rows).
--   5. Execute migrations as the `postgres` owner role (BYPASSRLS) so
--      SECURITY DEFINER helpers querying public.profiles cannot recurse.
--   6. Confirm `app_private` is NOT added to PostgREST exposed schemas in
--      Supabase API settings.
--
-- =============================================================================
-- EXCLUDED FROM INITIAL RELEASE (intentionally absent from this schema)
-- =============================================================================
--   - Stitching, Finishing, Press, Packing, Dispatch
--   - Worker login, attendance, salary/payroll
--   - Physical roll-number management
--   - Cutting-completion workflow
--   - Multi-company / multi-tenant tables
--   - Separate backup feature tables
--   - Legacy roles (Manager, Production Manager, Stitching Supervisor,
--     Production Staff)
-- =============================================================================


-- =============================================================================
-- SECTION A: PHASE 1 FOUNDATION (REQUIRED IN PHASE 1)
-- =============================================================================
-- Object creation order avoids forward references (F-09):
--   1. Private non-exposed helper schema (app_private) & public enums
--   2. Pure trigger utility functions (SET search_path = '')
--   3. public.profiles (1:1 with auth.users) + bootstrap uniqueness
--   4. app_private RLS role helpers (SECURITY DEFINER, COALESCE -> never NULL)
--   5. Profile sensitive-field & last-Admin guard trigger
--   6. public.audit_logs (immutable: blocks UPDATE, DELETE, TRUNCATE)
--   7. public.ledger_transactions (immutable atomic movement header + idempotency)
--   8. public.stock_ledger (immutable legs + normalized fabric_type_key + reversal rules)
--   9. public.stock_balances (lockable non-negative balance table, DB-enforced)
--  10. Ledger balance/transfer triggers & read-only v_stock_balances view
--  11. Least-privilege REVOKE/GRANT & deny-by-default RLS policies
--
-- Note: gen_random_uuid() is built into PostgreSQL 13+ core; pgcrypto extension
-- is intentionally NOT created in public (F-09).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Private Helper Schema & Public Enum Types
-- -----------------------------------------------------------------------------
-- Keeps SECURITY DEFINER helpers and trigger functions out of PostgREST `/rpc/*`
-- exposure (F-08). Do NOT expose app_private in Supabase API settings.
CREATE SCHEMA IF NOT EXISTS app_private;

CREATE TYPE public.app_role AS ENUM (
  'ADMIN',
  'OWNER',
  'CUTTING_MASTER'
);

-- Approved stock locations for ledger readiness (no workflows built in Phase 1)
CREATE TYPE public.stock_location AS ENUM (
  'PENDING_STOCK',       -- Unassigned incoming fabric
  'GODOWN',              -- Assigned physical fabric in Godown
  'EMBROIDERY_PENDING',  -- Issued to Embroidery, awaiting return
  'KHATLI_PENDING',      -- Issued to Khatli, awaiting return
  'PRODUCTION',          -- Combined Neck + Dupatta handoff record
  'CUTTING'              -- Issued from Godown for Cutting
);

-- Purpose/component tag — NOT a duplicate physical stock bucket
CREATE TYPE public.stock_component AS ENUM (
  'GENERAL',
  'NECK',
  'DUPATTA'
);

CREATE TYPE public.audit_action AS ENUM (
  'CREATE',
  'UPDATE',
  'SOFT_DELETE',
  'RESTORE',
  'PERMANENT_DELETE',
  'APPROVE',
  'REJECT',
  'ADJUST',
  'ISSUE',
  'RETURN'
);

-- -----------------------------------------------------------------------------
-- 2. Pure Trigger Utility Functions (safe search_path — F-08)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.handle_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

-- Unconditionally blocks UPDATE, DELETE (row-level), and TRUNCATE (statement-level)
-- on immutable tables (F-06).
CREATE OR REPLACE FUNCTION app_private.prevent_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is immutable; % operations are not allowed.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Profiles (linked 1:1 to Supabase Auth auth.users) — F-04, F-05
-- -----------------------------------------------------------------------------
-- Passwords live strictly inside auth.users / Supabase Auth (NO OTP EVER).
-- mobile_number is stored in canonical E.164 format (+<country><number>) so
-- duplicate formatting variants cannot bypass uniqueness or drift from Auth.
-- created_by is NULL ONLY for the single initial bootstrap ADMIN.
CREATE TABLE public.profiles (
  id             uuid            PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  mobile_number  text            NOT NULL,
  full_name      text            NOT NULL,
  role           public.app_role NOT NULL,
  is_active      boolean         NOT NULL DEFAULT true,
  created_by     uuid            REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at     timestamptz     NOT NULL DEFAULT now(),
  updated_at     timestamptz     NOT NULL DEFAULT now(),

  CONSTRAINT profiles_mobile_e164        CHECK (mobile_number ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT profiles_full_name_not_blank CHECK (btrim(full_name) <> ''),
  CONSTRAINT profiles_mobile_unique      UNIQUE (mobile_number),
  CONSTRAINT profiles_bootstrap_is_admin CHECK (created_by IS NOT NULL OR role = 'ADMIN'::public.app_role)
);

-- Enforce at most ONE bootstrap ADMIN row (created_by IS NULL) (F-05)
CREATE UNIQUE INDEX uq_profiles_single_bootstrap
  ON public.profiles ((true))
  WHERE created_by IS NULL;

CREATE INDEX idx_profiles_role      ON public.profiles (role);
CREATE INDEX idx_profiles_is_active ON public.profiles (is_active);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. RLS Role Helper Functions (SECURITY DEFINER, safe search_path — F-08)
-- -----------------------------------------------------------------------------
-- Defined AFTER public.profiles so LANGUAGE sql bodies validate with zero
-- forward references (F-09).
-- Must be owned by `postgres` (BYPASSRLS) to prevent RLS recursion on profiles.
-- All boolean helpers wrap comparisons in COALESCE(..., false) so missing or
-- inactive profiles strictly return FALSE, never NULL (fixes 3-valued logic bug).
CREATE OR REPLACE FUNCTION app_private.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.role
  FROM public.profiles AS p
  WHERE p.id = auth.uid()
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION app_private.is_authenticated_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_private.current_user_role() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION app_private.is_active_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(app_private.current_user_role() = 'ADMIN'::public.app_role, false);
$$;

CREATE OR REPLACE FUNCTION app_private.is_active_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(app_private.current_user_role() = 'OWNER'::public.app_role, false);
$$;

CREATE OR REPLACE FUNCTION app_private.is_active_cutting_master()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(app_private.current_user_role() = 'CUTTING_MASTER'::public.app_role, false);
$$;

-- -----------------------------------------------------------------------------
-- 5. Profile Sensitive-Field & Last-Admin Lockout Guard (F-04, F-08, V-11)
-- -----------------------------------------------------------------------------
-- Protects id, created_by, created_at universally (immutable even for Admin /
-- service_role / postgres).
-- Uses `current_user` (NOT `current_setting('role', true)`) to distinguish
-- direct client updates (`authenticated` / `anon`) from trusted server-side
-- execution (`service_role` Edge Function, `postgres`, or SECURITY DEFINER RPC
-- owned by `postgres`):
--   - `current_setting('role', true)` stays 'authenticated' inside a SECURITY
--     DEFINER RPC owned by `postgres`, which would wrongly block trusted RPCs.
--   - `current_user` switches to the function owner inside SECURITY DEFINER.
--
-- TRUSTED EXECUTION ASSUMPTION:
--   Any future SECURITY DEFINER RPC owned by `postgres` that updates
--   public.profiles bypasses the direct-client check below. Therefore, EVERY
--   such RPC MUST explicitly verify `app_private.is_active_admin()`, declare
--   `SET search_path = ''`, validate all inputs, log to public.audit_logs, and
--   revoke EXECUTE from PUBLIC/anon.
--
-- Prevents disabling or demoting the last active ADMIN under advisory lock.
CREATE OR REPLACE FUNCTION app_private.guard_profile_sensitive_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_remaining_admins integer;
BEGIN
  -- Immutable identity/ownership columns (even for service_role / postgres)
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Columns id, created_by, and created_at on public.profiles are immutable.';
  END IF;

  -- Direct client roles cannot alter sensitive auth/permission fields
  IF current_user IN ('anon', 'authenticated') THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.mobile_number IS DISTINCT FROM OLD.mobile_number THEN
      RAISE EXCEPTION 'role, is_active, and mobile_number must be updated via the protected Admin server endpoint.';
    END IF;
  END IF;

  -- Prevent total system lockout by disabling or demoting the last active ADMIN
  IF OLD.role = 'ADMIN'::public.app_role
     AND OLD.is_active = true
     AND (NEW.role <> 'ADMIN'::public.app_role OR NEW.is_active = false) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('public.profiles:last_admin', 0)
    );
    SELECT pg_catalog.count(*)
      INTO v_remaining_admins
    FROM public.profiles AS p
    WHERE p.role = 'ADMIN'::public.app_role
      AND p.is_active = true
      AND p.id <> OLD.id;

    IF v_remaining_admins = 0 THEN
      RAISE EXCEPTION 'Cannot deactivate or demote the last active ADMIN account.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_guard_sensitive
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_profile_sensitive_fields();

-- -----------------------------------------------------------------------------
-- 6. Immutable Audit Log (Phase 1 Foundation) — F-06
-- -----------------------------------------------------------------------------
-- Records old value, new value, reason (where applicable), user, and timestamp.
-- Never supports soft-delete, update, delete, or truncate.
CREATE TABLE public.audit_logs (
  id           uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type  text                NOT NULL,
  entity_id    text                NOT NULL, -- Supports UUID or composite keys as text
  action       public.audit_action NOT NULL,
  old_value    jsonb,
  new_value    jsonb,
  reason       text,
  user_id      uuid                REFERENCES public.profiles(id) ON DELETE RESTRICT, -- NULL only for system bootstrap
  created_at   timestamptz         NOT NULL DEFAULT now(),

  CONSTRAINT audit_logs_entity_type_not_blank CHECK (btrim(entity_type) <> ''),
  CONSTRAINT audit_logs_entity_id_not_blank   CHECK (btrim(entity_id) <> '')
);

CREATE INDEX idx_audit_logs_entity     ON public.audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_logs_user_id    ON public.audit_logs (user_id);
CREATE INDEX idx_audit_logs_action     ON public.audit_logs (action);
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

CREATE TRIGGER trg_audit_logs_immutable_row
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_audit_logs_immutable_truncate
  BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 7. Immutable Ledger Transaction Header (F-02, F-06, F-07)
-- -----------------------------------------------------------------------------
-- One header row per atomic business stock movement (single-leg OR multi-leg
-- transfer such as -X PENDING_STOCK / +X GODOWN).
-- Placing idempotency_key here (NOT on individual stock_ledger rows) ensures
-- multi-leg transfers share ONE client-generated UUID cleanly on offline retry.
-- payload_hash lets RPCs detect accidental key reuse with a different payload.
CREATE TABLE public.ledger_transactions (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key  uuid,
  payload_hash     text,       -- Optional SHA-256 hex digest for idempotency payload verification
  movement_type    text        NOT NULL, -- Module-specific code defined in Phases 3–7 RPCs
  is_transfer      boolean     NOT NULL DEFAULT false, -- When true, legs must sum to 0 & match fabric_type_key
  reference_type   text,
  reference_id     uuid,
  reason           text,
  created_by       uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_txid     xid8        NOT NULL DEFAULT pg_catalog.pg_current_xact_id(), -- Seals header to creating transaction (V-06)
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ledger_txns_movement_type_not_blank CHECK (btrim(movement_type) <> ''),
  CONSTRAINT ledger_txns_reference_pair CHECK (
    (reference_type IS NULL AND reference_id IS NULL)
    OR
    (reference_type IS NOT NULL AND reference_id IS NOT NULL)
  ),
  CONSTRAINT ledger_txns_payload_hash_pair CHECK (
    payload_hash IS NULL OR (idempotency_key IS NOT NULL AND btrim(payload_hash) <> '')
  )
);

CREATE UNIQUE INDEX uq_ledger_txns_idempotency_key
  ON public.ledger_transactions (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX idx_ledger_txns_reference
  ON public.ledger_transactions (reference_type, reference_id)
  WHERE reference_id IS NOT NULL;
CREATE INDEX idx_ledger_txns_created_by_at
  ON public.ledger_transactions (created_by, created_at DESC);

CREATE TRIGGER trg_ledger_txns_immutable_row
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_ledger_txns_immutable_truncate
  BEFORE TRUNCATE ON public.ledger_transactions
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 8. Immutable Append-Only Stock Ledger (F-01, F-02, F-06, F-07)
-- -----------------------------------------------------------------------------
-- Key integrity guarantees:
--   - Stock is tracked separately by: program_id -> program_color_id -> fabric_type_key.
--   - fabric_type_key normalizes case/whitespace ('Coral', 'coral', 'Coral '
--     all map to 'coral') so casing can never split stock buckets (F-02).
--   - PENDING_STOCK requires program_id IS NULL AND program_color_id IS NULL.
--   - Color-level locations (GODOWN, EMBROIDERY_PENDING, KHATLI_PENDING, CUTTING)
--     strictly require BOTH program_id AND program_color_id NOT NULL (F-01).
--   - PRODUCTION requires program_id NOT NULL (program_color_id nullable only
--     if Phase 6 selects Program-level handoff; otherwise tighten in Phase 6).
--   - component (GENERAL / NECK / DUPATTA) is a purpose tag, NOT a duplicate
--     physical stock bucket.
--   - Reversals: unique reversal_of_id (no duplicate reversals), no self-reversal,
--     mandatory non-blank reason, validated against original row (F-06).
--   - Every row belongs to a ledger_transactions header (paired transfers &
--     idempotency enforced at transaction level — F-02).
--
-- DEFERRED FOREIGN KEYS (added in Phase 2 migration when programs/colors exist):
--   ALTER TABLE public.stock_ledger
--     ADD CONSTRAINT fk_stock_ledger_program
--       FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE RESTRICT,
--     ADD CONSTRAINT fk_stock_ledger_program_color_pair
--       FOREIGN KEY (program_id, program_color_id)
--       REFERENCES public.program_colors(program_id, id) ON DELETE RESTRICT;
--   Combined with stock_ledger_location_scope CHECK below, a Color from Program B
--   can NEVER be linked to Program A (even with nullable PRODUCTION color).
CREATE TABLE public.stock_ledger (
  id                uuid                   PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id    uuid                   NOT NULL REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
  program_id        uuid,                  -- FK added in Phase 2 (ON DELETE RESTRICT)
  program_color_id  uuid,                  -- Composite FK added in Phase 2 (ON DELETE RESTRICT)
  fabric_type       text                   NOT NULL, -- Flexible display value; no placeholders
  fabric_type_key   text                   GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
  location          public.stock_location  NOT NULL,
  component         public.stock_component NOT NULL DEFAULT 'GENERAL',
  delta_meter       numeric(12,3)          NOT NULL DEFAULT 0,
  delta_pcs         integer                NOT NULL DEFAULT 0,
  reversal_of_id    uuid                   REFERENCES public.stock_ledger(id) ON DELETE RESTRICT,
  reason            text,
  created_by        uuid                   NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at        timestamptz            NOT NULL DEFAULT now(),

  CONSTRAINT stock_ledger_fabric_type_not_blank CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT stock_ledger_nonzero_movement      CHECK (delta_meter <> 0 OR delta_pcs <> 0),
  CONSTRAINT stock_ledger_no_self_reversal      CHECK (reversal_of_id IS NULL OR reversal_of_id <> id),
  CONSTRAINT stock_ledger_reversal_reason_req   CHECK (
    reversal_of_id IS NULL OR (reason IS NOT NULL AND btrim(reason) <> '')
  ),
  CONSTRAINT stock_ledger_location_scope CHECK (
    (location = 'PENDING_STOCK' AND program_id IS NULL AND program_color_id IS NULL)
    OR
    (location IN ('GODOWN', 'EMBROIDERY_PENDING', 'KHATLI_PENDING', 'CUTTING')
      AND program_id IS NOT NULL AND program_color_id IS NOT NULL)
    OR
    (location = 'PRODUCTION' AND program_id IS NOT NULL)
  )
);

-- Prevent duplicate reversals of the same ledger entry (F-06)
CREATE UNIQUE INDEX uq_stock_ledger_reversal_of_id
  ON public.stock_ledger (reversal_of_id)
  WHERE reversal_of_id IS NOT NULL;

CREATE INDEX idx_stock_ledger_transaction_id
  ON public.stock_ledger (transaction_id);
CREATE INDEX idx_stock_ledger_balance_key
  ON public.stock_ledger (program_id, program_color_id, fabric_type_key, location);
CREATE INDEX idx_stock_ledger_location_created
  ON public.stock_ledger (location, created_at DESC);
CREATE INDEX idx_stock_ledger_created_by_at
  ON public.stock_ledger (created_by, created_at DESC);

CREATE TRIGGER trg_stock_ledger_immutable_row
  BEFORE UPDATE OR DELETE ON public.stock_ledger
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

CREATE TRIGGER trg_stock_ledger_immutable_truncate
  BEFORE TRUNCATE ON public.stock_ledger
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 9. Lockable Materialized Stock Balances (F-07 — DB-Enforced Non-Negative)
-- -----------------------------------------------------------------------------
-- Strategy:
--   PostgreSQL forbids `FOR UPDATE` on `SUM()` aggregate queries, and locking
--   ledger rows misses concurrent inserts into empty buckets.
--   Instead, every stock_ledger INSERT atomically upserts its bucket row here
--   inside the same transaction (`INSERT ... ON CONFLICT DO UPDATE`).
--   - Row-level locking serializes concurrent updates to the same bucket.
--   - CHECK (balance_meter >= 0 AND balance_pcs >= 0) guarantees negative stock
--     is physically IMPOSSIBLE at the database level (even if a new bucket is
--     inserted directly with a negative delta or a future RPC forgets a check).
--   - UNIQUE NULLS NOT DISTINCT (PostgreSQL 15+) groups PENDING_STOCK rows
--     (program_id IS NULL, program_color_id IS NULL) into a single exact bucket.
--   - Component (NECK / DUPATTA) is excluded from the key so Neck & Dupatta
--     never duplicate physical stock buckets.
--
-- NOTE: For extra fabric issue vs. available stock balance (PRD Open Decision #4),
-- no override bypass is invented here. Default behavior strictly enforces >= 0.
CREATE TABLE public.stock_balances (
  id                uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id        uuid,
  program_color_id  uuid,
  fabric_type_key   text                  NOT NULL,
  display_fabric_type text                NOT NULL,
  location          public.stock_location NOT NULL,
  balance_meter     numeric(12,3)         NOT NULL DEFAULT 0,
  balance_pcs       integer               NOT NULL DEFAULT 0,
  last_movement_at  timestamptz           NOT NULL DEFAULT now(),

  CONSTRAINT uq_stock_balances_bucket UNIQUE NULLS NOT DISTINCT (
    program_id, program_color_id, fabric_type_key, location
  ),
  CONSTRAINT stock_balances_non_negative_meter CHECK (balance_meter >= 0),
  CONSTRAINT stock_balances_non_negative_pcs   CHECK (balance_pcs >= 0),
  CONSTRAINT stock_balances_fabric_not_blank   CHECK (btrim(fabric_type_key) <> '')
);

CREATE INDEX idx_stock_balances_program
  ON public.stock_balances (program_id, program_color_id)
  WHERE program_id IS NOT NULL;
CREATE INDEX idx_stock_balances_location
  ON public.stock_balances (location);

-- -----------------------------------------------------------------------------
-- 10. Ledger Integrity Triggers & Read-Only Reconciliation View (F-02, F-06, F-07)
-- -----------------------------------------------------------------------------
-- 10a. Validate reversal rows before insert (F-06)
CREATE OR REPLACE FUNCTION app_private.validate_stock_ledger_reversal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orig public.stock_ledger%ROWTYPE;
BEGIN
  IF NEW.reversal_of_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sl.*
    INTO v_orig
  FROM public.stock_ledger AS sl
  WHERE sl.id = NEW.reversal_of_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced ledger entry % does not exist.', NEW.reversal_of_id;
  END IF;

  IF v_orig.reversal_of_id IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reverse a reversal entry (%).', NEW.reversal_of_id;
  END IF;

  IF NEW.program_id IS DISTINCT FROM v_orig.program_id
     OR NEW.program_color_id IS DISTINCT FROM v_orig.program_color_id
     -- V-07: In BEFORE INSERT, generated column NEW.fabric_type_key is still NULL
     -- (PostgreSQL computes stored generated columns after BEFORE triggers run).
     OR pg_catalog.lower(pg_catalog.btrim(NEW.fabric_type)) IS DISTINCT FROM v_orig.fabric_type_key
     OR NEW.location IS DISTINCT FROM v_orig.location
     OR NEW.component IS DISTINCT FROM v_orig.component THEN
    RAISE EXCEPTION 'Reversal row key/location/component must exactly match original ledger entry %.',
      NEW.reversal_of_id;
  END IF;

  IF NEW.delta_meter <> -v_orig.delta_meter
     OR NEW.delta_pcs <> -v_orig.delta_pcs THEN
    RAISE EXCEPTION 'Reversal deltas must be exact negations of original ledger entry %.',
      NEW.reversal_of_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_stock_ledger_validate_reversal
  BEFORE INSERT ON public.stock_ledger
  FOR EACH ROW
  EXECUTE FUNCTION app_private.validate_stock_ledger_reversal();

-- 10b. Atomically update lockable stock_balances on every ledger insert (F-07)
CREATE OR REPLACE FUNCTION app_private.apply_stock_ledger_to_balances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.stock_balances (
    program_id,
    program_color_id,
    fabric_type_key,
    display_fabric_type,
    location,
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
    NEW.delta_meter,
    NEW.delta_pcs,
    NEW.created_at
  )
  ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket
  DO UPDATE SET
    balance_meter    = public.stock_balances.balance_meter + EXCLUDED.balance_meter,
    balance_pcs      = public.stock_balances.balance_pcs + EXCLUDED.balance_pcs,
    last_movement_at = GREATEST(public.stock_balances.last_movement_at, EXCLUDED.last_movement_at);

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_stock_ledger_apply_balance
  AFTER INSERT ON public.stock_ledger
  FOR EACH ROW
  EXECUTE FUNCTION app_private.apply_stock_ledger_to_balances();

-- 10c. Seal ledger_transactions headers & enforce balanced transfers (F-02, V-06)
-- Lock ordering guarantee (deadlock avoidance):
--   guard_stock_ledger_txn_open() runs BEFORE INSERT on stock_ledger — BEFORE
--   apply_stock_ledger_to_balances() locks public.stock_balances.
--   Therefore every leg insert acquires locks strictly in order:
--     ledger_transactions (FOR UPDATE) -> stock_balances (row lock).
--
-- Sealing guarantee:
--   Compares ledger_transactions.created_txid (xid8) against
--   pg_catalog.pg_current_xact_id(). Any attempt to append stock_ledger rows to
--   an already-committed transaction header (transfer or non-transfer) fails
--   immediately before touching stock_balances.
--
-- KNOWN LIMITATION (PostgreSQL subtransactions):
--   If a future RPC inserts ledger_transactions in the outer transaction and
--   then inserts stock_ledger inside a SAVEPOINT or PL/pgSQL EXCEPTION block,
--   pg_current_xact_id() returns the child subtransaction xid8 (different from
--   the outer header's created_txid) and will be rejected. Future RPCs MUST
--   insert the header and all its legs within the same transaction scope
--   without an intervening SAVEPOINT / EXCEPTION block.
--
-- Additional RPC responsibility (not enforced by this trigger):
--   Transfer RPCs must also verify source and destination locations differ
--   (to avoid no-op same-location transfers summing to 0).
CREATE OR REPLACE FUNCTION app_private.guard_stock_ledger_txn_open()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_created_txid xid8;
BEGIN
  SELECT lt.created_txid
    INTO v_created_txid
  FROM public.ledger_transactions AS lt
  WHERE lt.id = NEW.transaction_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced ledger_transactions header % does not exist.',
      NEW.transaction_id;
  END IF;

  IF v_created_txid IS DISTINCT FROM pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Cannot append stock_ledger rows to closed/committed transaction header %.',
      NEW.transaction_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_stock_ledger_guard_txn_open
  BEFORE INSERT ON public.stock_ledger
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_stock_ledger_txn_open();

-- Enforces balanced zero-sum multi-leg transfers at COMMIT.
-- Catches 0-leg transfer headers, missing credit/debit legs, mismatched
-- fabric_type_key, and duplicated/lost meters across PENDING_STOCK -> GODOWN
-- or any future is_transfer = true transaction.
CREATE OR REPLACE FUNCTION app_private.check_transfer_transaction_balanced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_txn_id         uuid;
  v_is_transfer    boolean;
  v_leg_count      integer;
  v_distinct_types integer;
  v_sum_meter      numeric(12,3);
  v_sum_pcs        integer;
BEGIN
  v_txn_id := CASE
    WHEN TG_TABLE_NAME = 'ledger_transactions' THEN NEW.id
    ELSE NEW.transaction_id
  END;

  -- Re-lock the header row (already locked by creating transaction during INSERT)
  SELECT lt.is_transfer
    INTO v_is_transfer
  FROM public.ledger_transactions AS lt
  WHERE lt.id = v_txn_id
  FOR UPDATE;

  IF NOT COALESCE(v_is_transfer, false) THEN
    RETURN NULL;
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT sl.fabric_type_key),
    COALESCE(pg_catalog.sum(sl.delta_meter), 0),
    COALESCE(pg_catalog.sum(sl.delta_pcs), 0)
  INTO v_leg_count, v_distinct_types, v_sum_meter, v_sum_pcs
  FROM public.stock_ledger AS sl
  WHERE sl.transaction_id = v_txn_id;

  IF v_leg_count < 2 THEN
    RAISE EXCEPTION 'Transfer transaction % must have at least 2 ledger legs (found %).',
      v_txn_id, v_leg_count;
  END IF;

  IF v_distinct_types <> 1 THEN
    RAISE EXCEPTION 'Transfer transaction % must use one normalized fabric_type_key (found %).',
      v_txn_id, v_distinct_types;
  END IF;

  IF v_sum_meter <> 0 OR v_sum_pcs <> 0 THEN
    RAISE EXCEPTION 'Transfer transaction % is unbalanced (meter sum: %, pcs sum: %).',
      v_txn_id, v_sum_meter, v_sum_pcs;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_ledger_txns_transfer_balanced
  AFTER INSERT ON public.ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.check_transfer_transaction_balanced();

-- Also re-verify at COMMIT if legs were inserted in the same transaction scope.
CREATE CONSTRAINT TRIGGER trg_stock_ledger_transfer_balanced
  AFTER INSERT ON public.stock_ledger
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.check_transfer_transaction_balanced();

-- 10d. Read-Only Reconciliation View (aggregates canonical immutable stock_ledger)
-- Uses security_invoker = true (PostgreSQL 15+). Can be compared against
-- public.stock_balances during integrity audits to verify zero drift.
CREATE VIEW public.v_stock_balances
WITH (security_invoker = true) AS
SELECT
  program_id,
  program_color_id,
  fabric_type_key,
  MIN(btrim(fabric_type))                      AS display_fabric_type,
  location,
  COALESCE(SUM(delta_meter), 0)::numeric(12,3) AS balance_meter,
  COALESCE(SUM(delta_pcs), 0)::integer         AS balance_pcs,
  MAX(created_at)                              AS last_movement_at
FROM public.stock_ledger
GROUP BY program_id, program_color_id, fabric_type_key, location;

-- -----------------------------------------------------------------------------
-- 11. Explicit Privileges & Deny-by-Default RLS Policies (F-03, F-08)
-- -----------------------------------------------------------------------------
-- 11a. Lock down app_private schema & functions (never grant triggers to clients)
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated;

-- Only allow authenticated sessions to execute the 5 RLS role helpers
GRANT USAGE ON SCHEMA app_private TO authenticated;
GRANT EXECUTE ON FUNCTION
  app_private.current_user_role(),
  app_private.is_authenticated_active(),
  app_private.is_active_admin(),
  app_private.is_active_owner(),
  app_private.is_active_cutting_master()
TO authenticated;

-- 11b. Lock down table & view privileges explicitly (includes TRUNCATE!)
REVOKE ALL ON public.profiles            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.audit_logs          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.ledger_transactions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.stock_ledger        FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.stock_balances      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_stock_balances    FROM PUBLIC, anon, authenticated;

-- Minimal table grants; RLS policies further restrict rows per role
GRANT SELECT ON public.profiles            TO authenticated;
GRANT UPDATE (full_name) ON public.profiles TO authenticated; -- sensitive cols server-side only
GRANT SELECT ON public.audit_logs          TO authenticated;
GRANT SELECT ON public.ledger_transactions TO authenticated;
GRANT SELECT ON public.stock_ledger        TO authenticated;
GRANT SELECT ON public.stock_balances      TO authenticated;
GRANT SELECT ON public.v_stock_balances    TO authenticated;

-- 11c. Enable RLS on every exposed table
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_ledger        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_balances      ENABLE ROW LEVEL SECURITY;

-- ---- public.profiles ----
-- Users see own profile; active ADMIN sees all profiles.
CREATE POLICY profiles_select_own_or_admin
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR app_private.is_active_admin()
  );

-- Only active ADMIN can update allowed column (full_name) directly;
-- role, is_active, and mobile_number updates run via protected Edge Function.
-- No client INSERT or DELETE policies (deactivate via is_active = false).
CREATE POLICY profiles_update_admin_only
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (app_private.is_active_admin())
  WITH CHECK (app_private.is_active_admin());

-- ---- public.audit_logs (F-03: least privilege — ADMIN only) ----
-- OWNER does NOT get raw audit_logs (may contain Auth/profile/admin metadata).
-- If OWNER later needs production change history, expose a curated view limited
-- to approved production entity types and redacted fields.
CREATE POLICY audit_logs_select_admin_only
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

-- ---- public.ledger_transactions / stock_ledger / stock_balances (F-03: ADMIN only) ----
-- Direct raw ledger/idempotency/balance tables are ADMIN-only by default.
-- Curated read-only views for OWNER (Omitting idempotency_key, payload_hash,
-- internal reversal metadata, and auth UUIDs) and scoped Job Card / cutting
-- readiness views for CUTTING_MASTER will be added in their respective phases
-- once exact visible fields are confirmed.
CREATE POLICY ledger_txns_select_admin_only
  ON public.ledger_transactions
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

CREATE POLICY stock_ledger_select_admin_only
  ON public.stock_ledger
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

CREATE POLICY stock_balances_select_admin_only
  ON public.stock_balances
  FOR SELECT
  TO authenticated
  USING (app_private.is_active_admin());

-- Zero client INSERT / UPDATE / DELETE policies on audit_logs,
-- ledger_transactions, stock_ledger, or stock_balances:
-- All mutations run exclusively via transactional SECURITY DEFINER RPCs
-- checking app_private.is_active_admin().

-- -----------------------------------------------------------------------------
-- 12. Phase 1 Security Warning Remediation (Task 8 — NOT yet applied to Cloud)
-- -----------------------------------------------------------------------------
-- 12a. Server-only atomic profile + audit creation RPC (callable ONLY by service_role)
CREATE OR REPLACE FUNCTION public.rpc_admin_create_profile_with_audit(
  p_user_id       uuid,
  p_mobile_number text,
  p_full_name     text,
  p_role          public.app_role,
  p_created_by    uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_trimmed_name   text;
  v_clean_mobile   text;
  v_caller_profile public.profiles%ROWTYPE;
  v_created        public.profiles%ROWTYPE;
BEGIN
  IF COALESCE(pg_catalog.current_setting('role', true), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: server-side service_role execution required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required.' USING ERRCODE = '22023';
  END IF;

  IF p_created_by IS NULL THEN
    RAISE EXCEPTION 'p_created_by is required (bootstrap ADMIN is not created via this RPC).'
      USING ERRCODE = '22023';
  END IF;

  SELECT p.*
    INTO v_caller_profile
  FROM public.profiles AS p
  WHERE p.id = p_created_by;

  IF NOT FOUND
     OR v_caller_profile.is_active IS NOT TRUE
     OR v_caller_profile.role <> 'ADMIN'::public.app_role THEN
    RAISE EXCEPTION 'Only an active ADMIN can create user accounts.'
      USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('OWNER'::public.app_role, 'CUTTING_MASTER'::public.app_role) THEN
    RAISE EXCEPTION 'Role must be OWNER or CUTTING_MASTER. ADMIN creation is not allowed.'
      USING ERRCODE = '22023';
  END IF;

  v_trimmed_name := pg_catalog.btrim(COALESCE(p_full_name, ''));
  IF pg_catalog.char_length(v_trimmed_name) < 2
     OR pg_catalog.char_length(v_trimmed_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be between 2 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_mobile := pg_catalog.btrim(COALESCE(p_mobile_number, ''));
  IF v_clean_mobile !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Mobile number must be in canonical E.164 format (e.g., +919876543210).'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.profiles (
    id, mobile_number, full_name, role, is_active, created_by
  )
  VALUES (
    p_user_id, v_clean_mobile, v_trimmed_name, p_role, true, p_created_by
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'profiles',
    v_created.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id',            v_created.id,
      'full_name',     v_created.full_name,
      'mobile_number', v_created.mobile_number,
      'role',          v_created.role,
      'is_active',     v_created.is_active,
      'created_by',    v_created.created_by
    ),
    'Admin created user account',
    p_created_by
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',            v_created.id,
    'full_name',     v_created.full_name,
    'mobile_number', v_created.mobile_number,
    'role',          v_created.role,
    'is_active',     v_created.is_active,
    'created_at',    v_created.created_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_profile_with_audit(
  uuid, text, text, public.app_role, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.rpc_admin_create_profile_with_audit(
  uuid, text, text, public.app_role, uuid
) TO service_role;

-- 12b. Database-level audit trigger for public.profiles.full_name updates
CREATE OR REPLACE FUNCTION app_private.audit_profile_full_name_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'profiles',
    NEW.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object('full_name', OLD.full_name),
    pg_catalog.jsonb_build_object('full_name', NEW.full_name),
    'Profile full_name updated',
    auth.uid()
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.audit_profile_full_name_update()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_profiles_audit_full_name_update
  AFTER UPDATE ON public.profiles
  FOR EACH ROW
  WHEN (NEW.full_name IS DISTINCT FROM OLD.full_name)
  EXECUTE FUNCTION app_private.audit_profile_full_name_update();

-- -----------------------------------------------------------------------------
-- 13. Soft-Delete / Recycle Bin Pattern (For Eligible Phase 2–7 Tables ONLY)
-- -----------------------------------------------------------------------------
-- Eligible mutable business tables (NOT stock_ledger, ledger_transactions,
-- stock_balances, or audit_logs) include:
--   deleted_at    timestamptz NULL
--   deleted_by    uuid        NULL REFERENCES public.profiles(id) ON DELETE RESTRICT
--   delete_reason text        NULL
--
-- Rules enforced via RLS & RPCs in Phases 2–8:
--   - Active views filter `WHERE deleted_at IS NULL`.
--   - Only ADMIN can soft-delete, restore from Recycle Bin, or permanently
--     delete eligible records.
--   - Permanent delete fails automatically if any immutable stock_ledger row
--     references the record (ON DELETE RESTRICT).
--   - Retention period & exact eligible entity list remain Open Decisions.


-- =============================================================================
-- SECTION B: RESERVED TABLE BLUEPRINTS FOR LATER PHASES (DO NOT RUN IN PHASE 1)
-- =============================================================================
-- Updated with F-01 composite FKs and F-09 blueprint integrity checks.
-- Do NOT turn any section into a migration until its Open Decisions are resolved.
--
-- -----------------------------------------------------------------------------
-- [PHASE 2] Design + Program / Job Card & Owner Requests
--   Open Decisions before Phase 2 migration:
--     - Distinct `program_no` vs. `design_no` field naming
--     - Party: free text vs. reusable master table FK
--     - Owner request edit / cancel / reject lifecycle rules
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.program_requests (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   requested_by     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   design_no        text NOT NULL,
--   program_code     text,          -- Pending Open Decision #2
--   party_name       text,          -- Pending Open Decision #3 (text vs party_id FK)
--   request_date     date NOT NULL,
--   payload          jsonb NOT NULL, -- Colors, size groups, set quantities, notes
--   status           text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
--   reviewed_by      uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   reviewed_at      timestamptz,
--   review_reason    text,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   updated_at       timestamptz NOT NULL DEFAULT now()
-- );
-- -- Note: Link approval one-way from programs.source_request_id to avoid
-- -- circular FKs (F-09).
--
-- CREATE TABLE public.programs (
--   id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_code      text NOT NULL UNIQUE, -- Separate per Program, e.g. '2005', '2005-2', '2005-3'
--   base_design_no    text NOT NULL,        -- Grouping only; NEVER mix stock by this
--   party_name        text,                 -- Pending Open Decision #3
--   program_date      date NOT NULL,
--   notes             text,
--   status            text NOT NULL DEFAULT 'ACTIVE',
--   source_request_id uuid REFERENCES public.program_requests(id) ON DELETE RESTRICT,
--   created_by        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   deleted_at        timestamptz,
--   deleted_by        uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason     text,
--   created_at        timestamptz NOT NULL DEFAULT now(),
--   updated_at        timestamptz NOT NULL DEFAULT now()
-- );
-- -- Prevent approving the same Owner request twice into duplicate Programs (F-09):
-- -- CREATE UNIQUE INDEX uq_programs_source_request
-- --   ON public.programs (source_request_id) WHERE source_request_id IS NOT NULL;
-- -- Note: NO manual total_pcs column; calculate from Colors/size sets.
--
-- CREATE TABLE public.program_colors (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
--   color_name       text NOT NULL,
--   color_value      text,
--   notes            text,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   updated_at       timestamptz NOT NULL DEFAULT now(),
--   UNIQUE (program_id, color_name),
--   UNIQUE (program_id, id) -- Required target for composite FKs (F-01)
-- );
--
-- -- User-defined size combinations shared across Colors in a Program
-- CREATE TABLE public.program_size_groups (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
--   label            text NOT NULL,        -- e.g. 'Regular', 'Plus'
--   sizes            text[] NOT NULL CHECK (cardinality(sizes) > 0), -- (F-09)
--   sort_order       integer NOT NULL DEFAULT 0,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   UNIQUE (program_id, label),
--   UNIQUE (program_id, id) -- Required target for composite FKs (F-01)
-- );
--
-- -- Set quantities can differ by Color for each shared size group (F-01 composite FKs)
-- CREATE TABLE public.color_size_quantities (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL,
--   program_color_id uuid NOT NULL,
--   size_group_id    uuid NOT NULL,
--   size_name        text NOT NULL, -- Validate membership in program_size_groups.sizes via RPC
--   quantity         integer NOT NULL CHECK (quantity >= 0),
--   updated_at       timestamptz NOT NULL DEFAULT now(),
--   UNIQUE (program_color_id, size_group_id, size_name),
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT,
--   FOREIGN KEY (program_id, size_group_id)
--     REFERENCES public.program_size_groups (program_id, id) ON DELETE RESTRICT
-- );
--
-- -----------------------------------------------------------------------------
-- [PHASE 3] Fabric Entry, Multi-Program Bills & Pending Stock
--   Open Decisions before Phase 3 migration:
--     - Coral + Mal Chanderi PCS-sharing rule
--     - Supplier: free text vs. reusable master table FK
--     - Extra fabric issue vs. available stock balance rule
--     - Whether one Pending Stock bill line may be split across multiple Programs
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.fabric_bills (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   supplier_name    text,                 -- Pending Open Decision #3
--   bill_ref         text,
--   bill_date        date NOT NULL,
--   notes            text,
--   created_by       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   updated_at       timestamptz NOT NULL DEFAULT now()
-- );
--
-- CREATE TABLE public.fabric_bill_lines (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   bill_id          uuid NOT NULL REFERENCES public.fabric_bills(id) ON DELETE RESTRICT,
--   program_id       uuid,
--   program_color_id uuid,
--   fabric_type      text NOT NULL CHECK (btrim(fabric_type) <> ''),
--   fabric_type_key  text GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED, -- (F-02)
--   meter_lines      numeric(12,3)[] NOT NULL CHECK (cardinality(meter_lines) > 0), -- Verify each > 0 & sum = total_meter in RPC (F-09)
--   total_meter      numeric(12,3) NOT NULL CHECK (total_meter > 0),
--   pcs              integer CHECK (pcs IS NULL OR pcs >= 0), -- Roman: NULL/0; Coral/Mal Chanderi: Open Decision #1
--   notes            text,
--   assigned_at      timestamptz,
--   assigned_by      uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   updated_at       timestamptz NOT NULL DEFAULT now(),
--   CHECK ((program_id IS NULL) = (program_color_id IS NULL)), -- (F-02)
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT -- (F-01)
-- );
--
-- -----------------------------------------------------------------------------
-- [PHASE 4] General Embroidery & Khatli Issues (Date-Only Return)
--   Open Decisions before Phase 4 migration:
--     - Vendor: free text vs. master table FK & whether mandatory
--     - Ghodi Bhari applicability (if any)
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.process_issues (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL,
--   program_color_id uuid NOT NULL,
--   fabric_type      text NOT NULL CHECK (btrim(fabric_type) <> ''),
--   fabric_type_key  text GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
--   process_type     text NOT NULL CHECK (process_type IN ('EMBROIDERY','KHATLI')),
--   component        public.stock_component NOT NULL DEFAULT 'GENERAL',
--   vendor_name      text,                 -- Pending Open Decision #3
--   issued_meter     numeric(12,3) NOT NULL CHECK (issued_meter > 0),
--   issue_date       date NOT NULL,
--   return_date      date,                 -- General return records return DATE ONLY (no returned meter/PCS)
--   notes            text,
--   created_by       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   returned_by      uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   updated_at       timestamptz NOT NULL DEFAULT now(),
--   CHECK (component <> 'DUPATTA' OR process_type = 'EMBROIDERY'), -- (F-09)
--   CHECK (return_date IS NULL OR return_date >= issue_date),      -- (F-09)
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT -- (F-01)
-- );
--
-- -----------------------------------------------------------------------------
-- [PHASE 5] Neck + Dupatta Component Meter Baseline & Special Neck-to-Khatli PCS
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.color_component_meters (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL,
--   program_color_id uuid NOT NULL,
--   component        public.stock_component NOT NULL CHECK (component IN ('NECK','DUPATTA')),
--   meter_qty        numeric(12,3) NOT NULL CHECK (meter_qty > 0),
--   entered_by       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   UNIQUE (program_color_id, component),
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT -- (F-01)
-- );
--
-- CREATE TABLE public.neck_khatli_pcs_issues (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL,
--   program_color_id uuid NOT NULL,
--   vendor_name      text,                 -- Pending Open Decision #3
--   pcs_issued       integer NOT NULL CHECK (pcs_issued > 0),
--   issue_date       date NOT NULL,
--   notes            text,
--   created_by       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   deleted_at       timestamptz,
--   deleted_by       uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   delete_reason    text,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT -- (F-01)
-- );
--
-- CREATE TABLE public.neck_khatli_pcs_returns (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   issue_id         uuid NOT NULL REFERENCES public.neck_khatli_pcs_issues(id) ON DELETE RESTRICT,
--   pcs_returned     integer NOT NULL CHECK (pcs_returned > 0),
--   return_date      date NOT NULL,
--   notes            text,
--   recorded_by      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   created_at       timestamptz NOT NULL DEFAULT now()
-- );
--
-- -----------------------------------------------------------------------------
-- [PHASE 6] Combined Neck + Dupatta Production Issue (Handoff Record Only)
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.production_handoffs (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
--   handoff_date     date NOT NULL,
--   notes            text,
--   issued_by        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   UNIQUE (program_id) -- Confirm in Phase 6 if partial/multiple handoffs per Program are ever needed
-- );
--
-- -----------------------------------------------------------------------------
-- [PHASE 7] Cutting Issues (NO cutting-completion workflow)
--   - Open Decision: Astar applicability (if any).
-- -----------------------------------------------------------------------------
-- CREATE TABLE public.cutting_issues (
--   id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
--   program_id       uuid NOT NULL,
--   program_color_id uuid NOT NULL,
--   fabric_type      text NOT NULL CHECK (btrim(fabric_type) <> ''),
--   fabric_type_key  text GENERATED ALWAYS AS (lower(btrim(fabric_type))) STORED,
--   issued_meter     numeric(12,3) CHECK (issued_meter IS NULL OR issued_meter > 0),
--   issued_pcs       integer CHECK (issued_pcs IS NULL OR issued_pcs > 0),
--   issue_date       date NOT NULL,
--   notes            text,
--   issued_by        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
--   created_at       timestamptz NOT NULL DEFAULT now(),
--   CHECK (issued_meter IS NOT NULL OR issued_pcs IS NOT NULL),
--   FOREIGN KEY (program_id, program_color_id)
--     REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT -- (F-01)
-- );
