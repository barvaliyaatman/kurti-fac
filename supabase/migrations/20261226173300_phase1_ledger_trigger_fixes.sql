-- =============================================================================
-- Kurti Factory Management App — Phase 1 Ledger Trigger Runtime Bug Fixes
-- =============================================================================
-- TARGET DB:     Supabase PostgreSQL 15+ (verified target: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226130344_phase1_security_remediation.sql
--
-- FIXES TWO CONFIRMED POSTGRESQL 17.12 RUNTIME BUGS FOUND IN LIVE TESTING:
--
--   1. Negative stock movement bug — app_private.apply_stock_ledger_to_balances()
--      PostgreSQL evaluates CHECK constraints (balance_meter >= 0, balance_pcs >= 0)
--      on the candidate INSERT row BEFORE resolving ON CONFLICT ... DO UPDATE.
--      The previous single INSERT ... VALUES (..., NEW.delta_meter, NEW.delta_pcs)
--      ON CONFLICT DO UPDATE rejected every negative delta (issues, transfer-outs,
--      cutting issues, and reversals) even when existing balance was sufficient.
--      FIX: Ensure the bucket row exists with (0, 0) via ON CONFLICT DO NOTHING,
--           then atomically lock and UPDATE the row with NEW.delta_meter and
--           NEW.delta_pcs so CHECK constraints validate the resulting balance.
--
--   2. Transfer balance trigger bug — app_private.check_transfer_transaction_balanced()
--      The previous single trigger function used:
--        CASE WHEN TG_TABLE_NAME = 'ledger_transactions' THEN NEW.id
--             ELSE NEW.transaction_id END
--      PL/pgSQL binds both branches against the concrete NEW record, crashing
--      every ledger_transactions INSERT at COMMIT with:
--        ERROR: record "new" has no field "transaction_id"
--      FIX: Extract shared validation into app_private.assert_transfer_transaction_balanced(uuid)
--           and attach dedicated table-specific trigger functions:
--             - app_private.check_ledger_txn_transfer_balanced()   (reads NEW.id)
--             - app_private.check_stock_ledger_transfer_balanced() (reads NEW.transaction_id)
--           Both remain DEFERRABLE INITIALLY DEFERRED constraint triggers.
--
-- SECURITY:
--   - Does NOT edit or reapply previous migrations.
--   - Does NOT weaken any CHECK, UNIQUE, FK, RLS, grant, or immutability rule.
--   - All functions use SECURITY DEFINER, SET search_path = '', and explicit
--     REVOKE ALL FROM PUBLIC, anon, authenticated.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Fix app_private.apply_stock_ledger_to_balances()
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.apply_stock_ledger_to_balances()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Step 1: Ensure the lockable balance bucket row exists with zero balances.
  -- Satisfies CHECK (balance_meter >= 0 AND balance_pcs >= 0) even when the
  -- incoming movement delta is negative.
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
    0,
    0,
    NEW.created_at
  )
  ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING;

  -- Step 2: Atomically lock and apply the delta.
  -- Under READ COMMITTED, concurrent inserts block on the unique index above
  -- and this UPDATE re-reads the committed row balance before applying delta.
  -- CHECK constraints validate the resulting (balance + delta) >= 0.
  UPDATE public.stock_balances
  SET
    balance_meter    = public.stock_balances.balance_meter + NEW.delta_meter,
    balance_pcs      = public.stock_balances.balance_pcs   + NEW.delta_pcs,
    last_movement_at = GREATEST(public.stock_balances.last_movement_at, NEW.created_at)
  WHERE public.stock_balances.program_id       IS NOT DISTINCT FROM NEW.program_id
    AND public.stock_balances.program_color_id IS NOT DISTINCT FROM NEW.program_color_id
    AND public.stock_balances.fabric_type_key  = NEW.fabric_type_key
    AND public.stock_balances.location         = NEW.location;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Failed to locate stock_balances bucket for ledger row %.', NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.apply_stock_ledger_to_balances()
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Fix Transfer Balance Validation with Dedicated Table-Specific Triggers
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
  v_is_transfer    boolean;
  v_leg_count      integer;
  v_distinct_types integer;
  v_sum_meter      numeric(12,3);
  v_sum_pcs        integer;
BEGIN
  -- Re-lock the transaction header row before checking balance totals.
  SELECT lt.is_transfer
    INTO v_is_transfer
  FROM public.ledger_transactions AS lt
  WHERE lt.id = p_txn_id
  FOR UPDATE;

  IF NOT COALESCE(v_is_transfer, false) THEN
    RETURN;
  END IF;

  SELECT
    pg_catalog.count(*),
    pg_catalog.count(DISTINCT sl.fabric_type_key),
    COALESCE(pg_catalog.sum(sl.delta_meter), 0),
    COALESCE(pg_catalog.sum(sl.delta_pcs), 0)
  INTO v_leg_count, v_distinct_types, v_sum_meter, v_sum_pcs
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
END;
$$;

-- Trigger wrapper strictly for public.ledger_transactions (reads NEW.id only)
CREATE OR REPLACE FUNCTION app_private.check_ledger_txn_transfer_balanced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM app_private.assert_transfer_transaction_balanced(NEW.id);
  RETURN NULL;
END;
$$;

-- Trigger wrapper strictly for public.stock_ledger (reads NEW.transaction_id only)
CREATE OR REPLACE FUNCTION app_private.check_stock_ledger_transfer_balanced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM app_private.assert_transfer_transaction_balanced(NEW.transaction_id);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION app_private.assert_transfer_transaction_balanced(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.check_ledger_txn_transfer_balanced()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.check_stock_ledger_transfer_balanced()
  FROM PUBLIC, anon, authenticated;

-- Reattach deferred constraint triggers to the dedicated wrappers
DROP TRIGGER IF EXISTS trg_ledger_txns_transfer_balanced ON public.ledger_transactions;
CREATE CONSTRAINT TRIGGER trg_ledger_txns_transfer_balanced
  AFTER INSERT ON public.ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.check_ledger_txn_transfer_balanced();

DROP TRIGGER IF EXISTS trg_stock_ledger_transfer_balanced ON public.stock_ledger;
CREATE CONSTRAINT TRIGGER trg_stock_ledger_transfer_balanced
  AFTER INSERT ON public.stock_ledger
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.check_stock_ledger_transfer_balanced();

-- Remove the replaced broken cross-table trigger function
DROP FUNCTION IF EXISTS app_private.check_transfer_transaction_balanced();
