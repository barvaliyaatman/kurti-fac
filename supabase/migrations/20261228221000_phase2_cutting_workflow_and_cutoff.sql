-- =============================================================================
-- Kurti Factory Management App — Phase 2 Workflow:
--   1. Dynamic Operational Reset Cutoff RPC (`rpc_get_operational_reset_cutoff`)
--   2. Independent Design Cutting & Cutting Complete Workflow
--      (`public.design_cutting_events` — NO PCS quantity fields)
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226183000_phase2_fabric_entry_pending_stock.sql
--
-- SAFETY:
--   - Forward-only, additive schema only. Zero DROP, TRUNCATE, or DELETE.
--   - Preserves all existing immutable ledger, audit logs, Programs, Colors,
--     Size Combinations, and profiles.
--   - Cutting send/complete tracks Design-level status ONLY (zero PCS fields,
--     zero stock_balances mutations, zero Neck/Dupatta return auto-completion).
--   - Prevents duplicate active send transactions and duplicate completions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Read-Only RPC: Dynamic Operational Reset Cutoff
--    Reads the latest committed STOCK_RESET_ADJUSTMENT timestamp directly from
--    `public.ledger_transactions` (no hardcoded dates in application code).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_operational_reset_cutoff()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_txn record;
BEGIN
  IF NOT app_private.is_authenticated_active() THEN
    RAISE EXCEPTION 'Active authenticated account required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT lt.id, lt.created_at, lt.reason
    INTO v_txn
  FROM public.ledger_transactions AS lt
  WHERE lt.movement_type = 'STOCK_RESET_ADJUSTMENT'
  ORDER BY lt.created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'transaction_id', NULL,
      'reset_at',       NULL,
      'reason',         NULL
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'transaction_id', v_txn.id,
    'reset_at',       v_txn.created_at,
    'reason',         v_txn.reason
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Immutable Append-Only Table: `public.design_cutting_events`
--    Records ONLY Design Sent to Cutting & Cutting Complete events.
--    NO PCS quantity column. Independent from Neck/Dupatta issue & return.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.design_cutting_events (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id      uuid        NOT NULL REFERENCES public.programs (id) ON DELETE RESTRICT,
  event_type      text        NOT NULL,
  send_event_id   uuid        REFERENCES public.design_cutting_events (id) ON DELETE RESTRICT,
  event_at        timestamptz NOT NULL DEFAULT now(),
  remarks         text,
  idempotency_key uuid,
  created_by      uuid        NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT design_cutting_events_type_valid CHECK (event_type IN ('SENT', 'COMPLETED')),
  CONSTRAINT design_cutting_events_link_consistent CHECK (
    (event_type = 'SENT' AND send_event_id IS NULL)
    OR
    (event_type = 'COMPLETED' AND send_event_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_design_cutting_events_idempotency
  ON public.design_cutting_events (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_design_cutting_events_single_complete
  ON public.design_cutting_events (send_event_id)
  WHERE event_type = 'COMPLETED';

CREATE INDEX IF NOT EXISTS idx_design_cutting_events_program_time
  ON public.design_cutting_events (program_id, event_at DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_design_cutting_events_immutable_row ON public.design_cutting_events;
CREATE TRIGGER trg_design_cutting_events_immutable_row
  BEFORE DELETE OR UPDATE ON public.design_cutting_events
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

DROP TRIGGER IF EXISTS trg_design_cutting_events_immutable_truncate ON public.design_cutting_events;
CREATE TRIGGER trg_design_cutting_events_immutable_truncate
  BEFORE TRUNCATE ON public.design_cutting_events
  FOR EACH STATEMENT
  EXECUTE FUNCTION app_private.prevent_immutable_mutation();

-- -----------------------------------------------------------------------------
-- 3. Read-Only RPC: List Design Cutting Workflow Status & History
--    Accessible to ADMIN, OWNER, and CUTTING_MASTER (active accounts only).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_cutting_workflow()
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
    RAISE EXCEPTION 'Active authenticated account required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'program_id',           p.id,
        'program_code',         p.program_code,
        'party_name',           p.party_name,
        'program_date',         p.program_date,
        'total_pcs',            p.total_pcs,
        'length_type',          p.length_type,
        'program_status',       p.status,
        'cutting_status',       CASE
                                  WHEN latest_send.id IS NULL THEN 'NOT_SENT'
                                  WHEN comp.id IS NULL THEN 'SENT'
                                  ELSE 'COMPLETED'
                                END,
        'active_send_event_id', CASE
                                  WHEN latest_send.id IS NOT NULL AND comp.id IS NULL THEN latest_send.id
                                  ELSE NULL
                                END,
        'last_send_event_id',   latest_send.id,
        'sent_at',              latest_send.event_at,
        'sent_by_name',         send_prof.full_name,
        'sent_remarks',         latest_send.remarks,
        'completed_event_id',   comp.id,
        'completed_at',         comp.event_at,
        'completed_by_name',    comp_prof.full_name,
        'completed_remarks',    comp.remarks,
        'events', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id',             ev.id,
              'event_type',     ev.event_type,
              'send_event_id',  ev.send_event_id,
              'event_at',       ev.event_at,
              'remarks',        ev.remarks,
              'user_name',      ep.full_name
            )
            ORDER BY ev.event_at DESC, ev.created_at DESC
          )
          FROM public.design_cutting_events AS ev
          LEFT JOIN public.profiles AS ep ON ep.id = ev.created_by
          WHERE ev.program_id = p.id
        ), '[]'::jsonb)
      )
      ORDER BY p.program_date DESC, p.program_code ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.programs AS p
  LEFT JOIN LATERAL (
    SELECT e.*
    FROM public.design_cutting_events AS e
    WHERE e.program_id = p.id
      AND e.event_type = 'SENT'
    ORDER BY e.event_at DESC, e.created_at DESC
    LIMIT 1
  ) AS latest_send ON true
  LEFT JOIN public.design_cutting_events AS comp
    ON comp.send_event_id = latest_send.id
   AND comp.event_type = 'COMPLETED'
  LEFT JOIN public.profiles AS send_prof ON send_prof.id = latest_send.created_by
  LEFT JOIN public.profiles AS comp_prof ON comp_prof.id = comp.created_by
  WHERE p.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Send Design to Cutting (NO PCS, NO Neck/Dupatta Prerequisite)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_send_design_to_cutting(
  p_program_id      uuid,
  p_remarks         text DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program  public.programs%ROWTYPE;
  v_existing public.design_cutting_events%ROWTYPE;
  v_created  public.design_cutting_events%ROWTYPE;
  v_notes    text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can send Designs to Cutting.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Design ID is required.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL THEN
    SELECT ev.* INTO v_existing
    FROM public.design_cutting_events AS ev
    WHERE ev.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN pg_catalog.to_jsonb(v_existing);
    END IF;
  END IF;

  -- Lock Design row to strictly prevent duplicate concurrent active sends.
  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design not found or is deleted.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.design_cutting_events AS s
    WHERE s.program_id = p_program_id
      AND s.event_type = 'SENT'
      AND NOT EXISTS (
        SELECT 1
        FROM public.design_cutting_events AS c
        WHERE c.send_event_id = s.id
          AND c.event_type = 'COMPLETED'
      )
  ) THEN
    RAISE EXCEPTION 'Design "%" is already sent to Cutting and awaiting completion.', v_program.program_code
      USING ERRCODE = '23505';
  END IF;

  v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  INSERT INTO public.design_cutting_events (
    program_id, event_type, send_event_id, event_at, remarks, idempotency_key, created_by
  )
  VALUES (
    p_program_id, 'SENT', NULL, pg_catalog.now(), v_notes, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'design_cutting_events',
    v_created.id::text,
    'ISSUE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'program_id',   v_program.id,
      'program_code', v_program.program_code,
      'event_type',   'SENT',
      'event_at',     v_created.event_at
    ),
    COALESCE(v_notes, 'Sent Design ' || v_program.program_code || ' to Cutting'),
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Mark Design as Cutting Complete
--    Independent of Neck/Dupatta returns (never modifies stock or return rows).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_complete_design_cutting(
  p_send_event_id   uuid,
  p_remarks         text DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_send     public.design_cutting_events%ROWTYPE;
  v_program  public.programs%ROWTYPE;
  v_existing public.design_cutting_events%ROWTYPE;
  v_created  public.design_cutting_events%ROWTYPE;
  v_notes    text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can mark Cutting Complete.'
      USING ERRCODE = '42501';
  END IF;

  IF p_send_event_id IS NULL THEN
    RAISE EXCEPTION 'Original send transaction reference is required.' USING ERRCODE = '22023';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT ev.* INTO v_existing
    FROM public.design_cutting_events AS ev
    WHERE ev.idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN pg_catalog.to_jsonb(v_existing);
    END IF;
  END IF;

  SELECT ev.* INTO v_send
  FROM public.design_cutting_events AS ev
  WHERE ev.id = p_send_event_id
    AND ev.event_type = 'SENT'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Original Cutting send transaction not found.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.design_cutting_events AS c
    WHERE c.send_event_id = p_send_event_id
      AND c.event_type = 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'This Cutting send transaction is already marked complete.'
      USING ERRCODE = '23505';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = v_send.program_id;

  v_notes := NULLIF(pg_catalog.btrim(COALESCE(p_remarks, '')), '');

  INSERT INTO public.design_cutting_events (
    program_id, event_type, send_event_id, event_at, remarks, idempotency_key, created_by
  )
  VALUES (
    v_send.program_id, 'COMPLETED', v_send.id, pg_catalog.now(), v_notes, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'design_cutting_events',
    v_created.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'send_event_id', v_send.id,
      'program_code',  v_program.program_code,
      'cutting_status', 'SENT'
    ),
    pg_catalog.jsonb_build_object(
      'send_event_id',  v_send.id,
      'program_code',   v_program.program_code,
      'cutting_status', 'COMPLETED',
      'completed_at',   v_created.event_at
    ),
    COALESCE(v_notes, 'Marked Cutting Complete for Design ' || v_program.program_code),
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.design_cutting_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.design_cutting_events TO authenticated;
GRANT SELECT, INSERT ON public.design_cutting_events TO service_role;

ALTER TABLE public.design_cutting_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS design_cutting_events_select_active ON public.design_cutting_events;
CREATE POLICY design_cutting_events_select_active
  ON public.design_cutting_events FOR SELECT TO authenticated
  USING (app_private.is_authenticated_active());

REVOKE ALL ON FUNCTION public.rpc_get_operational_reset_cutoff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_operational_reset_cutoff() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_list_cutting_workflow() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_cutting_workflow() TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_send_design_to_cutting(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_send_design_to_cutting(uuid, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_complete_design_cutting(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_complete_design_cutting(uuid, text, uuid) TO authenticated;
