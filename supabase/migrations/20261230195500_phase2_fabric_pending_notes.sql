-- =============================================================================
-- Kurti Factory ERP — Design-wise Fabric Pending Notes (Local Draft)
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--                20261226185000_phase2_program_management.sql
--                20261227043500_phase2_program_colors.sql
--
-- PURPOSE:
--   Manually record fabric still pending for a specific Design (with optional
--   Color link), visible as active reminders on Dashboard and managed inside
--   Design Details. Notes persist across reloads/logouts and never alter
--   stock_ledger, stock_balances, or fabric_receipts.
--
-- PERMISSIONS (enforced by RLS + SECURITY DEFINER RPCs):
--   - ADMIN:          View, add, edit, mark Completed/Pending, soft-delete.
--   - OWNER:          View only (read-only).
--   - CUTTING_MASTER: Denied (no SELECT, no mutations).
--   - anon / inactive: Denied.
--
-- SAFETY GUARANTEES:
--   - Composite FK (program_id, program_color_id) -> program_colors(program_id, id)
--     prevents linking a Color from another Design.
--   - Soft-delete only (`deleted_at`, `deleted_by`) — zero DROP/DELETE/TRUNCATE.
--   - Immutable audit trail written to `public.audit_logs`.
--   - All RPCs use `SET search_path = ''` and explicit least-privilege grants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Table: public.fabric_pending_notes
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fabric_pending_notes (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id        uuid        NOT NULL REFERENCES public.programs(id) ON DELETE RESTRICT,
  program_color_id  uuid,
  fabric_type       text        NOT NULL,
  pending_details   text        NOT NULL,
  status            text        NOT NULL DEFAULT 'PENDING',
  completed_at      timestamptz,
  completed_by      uuid        REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_by        uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by        uuid        REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deleted_at        timestamptz,
  deleted_by        uuid        REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fpn_fabric_type_not_blank     CHECK (btrim(fabric_type) <> ''),
  CONSTRAINT fpn_pending_details_not_blank CHECK (btrim(pending_details) <> ''),
  CONSTRAINT fpn_status_valid              CHECK (status IN ('PENDING', 'COMPLETED')),
  CONSTRAINT fpn_completion_consistency    CHECK (
    (status = 'PENDING' AND completed_at IS NULL AND completed_by IS NULL)
    OR (status = 'COMPLETED' AND completed_at IS NOT NULL)
  ),
  CONSTRAINT fk_fpn_program_color_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_fpn_program_active
  ON public.fabric_pending_notes (program_id, status, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_fpn_active_pending
  ON public.fabric_pending_notes (created_at DESC)
  WHERE deleted_at IS NULL AND status = 'PENDING';

DROP TRIGGER IF EXISTS trg_fabric_pending_notes_updated_at ON public.fabric_pending_notes;
CREATE TRIGGER trg_fabric_pending_notes_updated_at
  BEFORE UPDATE ON public.fabric_pending_notes
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Deny-by-Default RLS & Least-Privilege Table Grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.fabric_pending_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fabric_pending_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.fabric_pending_notes TO authenticated;

-- Read access strictly for active ADMIN and OWNER (blocks CUTTING_MASTER, anon, inactive).
DROP POLICY IF EXISTS fpn_select_admin_owner ON public.fabric_pending_notes;
CREATE POLICY fpn_select_admin_owner
  ON public.fabric_pending_notes
  FOR SELECT
  TO authenticated
  USING (
    deleted_at IS NULL
    AND (app_private.is_active_admin() OR app_private.is_active_owner())
  );

-- No direct client INSERT/UPDATE/DELETE policies; all mutations go through Admin-only RPCs.

-- -----------------------------------------------------------------------------
-- 3. RPC: List Fabric Pending Notes (ADMIN or OWNER)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_fabric_pending_notes(
  p_program_id uuid DEFAULT NULL,
  p_status     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_rows   jsonb;
BEGIN
  IF NOT (app_private.is_active_admin() OR app_private.is_active_owner()) THEN
    RAISE EXCEPTION 'Only an active ADMIN or OWNER can view Fabric Pending Notes.'
      USING ERRCODE = '42501';
  END IF;

  v_status := NULLIF(upper(pg_catalog.btrim(COALESCE(p_status, ''))), '');
  IF v_status IS NOT NULL AND v_status NOT IN ('PENDING', 'COMPLETED') THEN
    RAISE EXCEPTION 'Invalid status filter. Use PENDING or COMPLETED.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                n.id,
        'program_id',        n.program_id,
        'program_code',      p.program_code,
        'party_name',        p.party_name,
        'program_color_id',  n.program_color_id,
        'color_no',          pc.color_no,
        'color_name',        pc.color_name,
        'fabric_type',       n.fabric_type,
        'pending_details',   n.pending_details,
        'status',            n.status,
        'completed_at',      n.completed_at,
        'completed_by',      n.completed_by,
        'completed_by_name', cb.full_name,
        'created_by',        n.created_by,
        'created_by_name',   cr.full_name,
        'created_at',        n.created_at,
        'updated_at',        n.updated_at
      )
      ORDER BY
        CASE WHEN n.status = 'PENDING' THEN 0 ELSE 1 END ASC,
        COALESCE(n.completed_at, n.created_at) DESC,
        n.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.fabric_pending_notes AS n
  INNER JOIN public.programs AS p
    ON p.id = n.program_id
   AND p.deleted_at IS NULL
  LEFT JOIN public.program_colors AS pc
    ON pc.id = n.program_color_id
   AND pc.program_id = n.program_id
  LEFT JOIN public.profiles AS cr
    ON cr.id = n.created_by
  LEFT JOIN public.profiles AS cb
    ON cb.id = n.completed_by
  WHERE n.deleted_at IS NULL
    AND (p_program_id IS NULL OR n.program_id = p_program_id)
    AND (v_status IS NULL OR n.status = v_status);

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC: Create Fabric Pending Note (ADMIN Only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_fabric_pending_note(
  p_program_id       uuid,
  p_fabric_type      text,
  p_pending_details  text,
  p_program_color_id uuid DEFAULT NULL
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
  v_details      text;
  v_note         public.fabric_pending_notes%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can add Fabric Pending Notes.'
      USING ERRCODE = '42501';
  END IF;

  IF p_program_id IS NULL THEN
    RAISE EXCEPTION 'Design ID is required.' USING ERRCODE = '22023';
  END IF;

  v_fabric_type := NULLIF(pg_catalog.btrim(COALESCE(p_fabric_type, '')), '');
  IF v_fabric_type IS NULL THEN
    RAISE EXCEPTION 'Fabric Type is required.' USING ERRCODE = '22023';
  END IF;

  v_details := NULLIF(pg_catalog.btrim(COALESCE(p_pending_details, '')), '');
  IF v_details IS NULL THEN
    RAISE EXCEPTION 'Pending details or quantity is required.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id
    AND p.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design does not exist or is deleted.' USING ERRCODE = 'P0002';
  END IF;

  IF p_program_color_id IS NOT NULL THEN
    SELECT pc.* INTO v_color
    FROM public.program_colors AS pc
    WHERE pc.id = p_program_color_id
      AND pc.program_id = v_program.id
      AND pc.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected Color does not belong to this Design.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.fabric_pending_notes (
    program_id,
    program_color_id,
    fabric_type,
    pending_details,
    status,
    created_by,
    updated_by
  )
  VALUES (
    v_program.id,
    p_program_color_id,
    v_fabric_type,
    v_details,
    'PENDING',
    auth.uid(),
    auth.uid()
  )
  RETURNING * INTO v_note;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_pending_notes',
    v_note.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id',               v_note.id,
      'program_id',       v_note.program_id,
      'program_code',     v_program.program_code,
      'program_color_id', v_note.program_color_id,
      'fabric_type',      v_note.fabric_type,
      'pending_details',  v_note.pending_details,
      'status',           v_note.status
    ),
    'Added Fabric Pending Note for Design ' || v_program.program_code,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',               v_note.id,
    'program_id',       v_note.program_id,
    'program_code',     v_program.program_code,
    'party_name',       v_program.party_name,
    'program_color_id', v_note.program_color_id,
    'color_no',         v_color.color_no,
    'color_name',       v_color.color_name,
    'fabric_type',      v_note.fabric_type,
    'pending_details',  v_note.pending_details,
    'status',           v_note.status,
    'completed_at',     v_note.completed_at,
    'completed_by',     v_note.completed_by,
    'created_by',       v_note.created_by,
    'created_at',       v_note.created_at,
    'updated_at',       v_note.updated_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. RPC: Update Fabric Pending Note (ADMIN Only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_fabric_pending_note(
  p_note_id          uuid,
  p_fabric_type      text,
  p_pending_details  text,
  p_program_color_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old          public.fabric_pending_notes%ROWTYPE;
  v_note         public.fabric_pending_notes%ROWTYPE;
  v_program      public.programs%ROWTYPE;
  v_color        public.program_colors%ROWTYPE;
  v_fabric_type  text;
  v_details      text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can edit Fabric Pending Notes.'
      USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'Note ID is required.' USING ERRCODE = '22023';
  END IF;

  v_fabric_type := NULLIF(pg_catalog.btrim(COALESCE(p_fabric_type, '')), '');
  IF v_fabric_type IS NULL THEN
    RAISE EXCEPTION 'Fabric Type is required.' USING ERRCODE = '22023';
  END IF;

  v_details := NULLIF(pg_catalog.btrim(COALESCE(p_pending_details, '')), '');
  IF v_details IS NULL THEN
    RAISE EXCEPTION 'Pending details or quantity is required.' USING ERRCODE = '22023';
  END IF;

  SELECT n.* INTO v_old
  FROM public.fabric_pending_notes AS n
  WHERE n.id = p_note_id
    AND n.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric Pending Note does not exist or is deleted.' USING ERRCODE = 'P0002';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = v_old.program_id;

  IF p_program_color_id IS NOT NULL THEN
    SELECT pc.* INTO v_color
    FROM public.program_colors AS pc
    WHERE pc.id = p_program_color_id
      AND pc.program_id = v_old.program_id
      AND pc.deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected Color does not belong to this Design.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.fabric_pending_notes
  SET program_color_id = p_program_color_id,
      fabric_type      = v_fabric_type,
      pending_details  = v_details,
      updated_by       = auth.uid()
  WHERE id = v_old.id
  RETURNING * INTO v_note;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_pending_notes',
    v_note.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_color_id', v_old.program_color_id,
      'fabric_type',      v_old.fabric_type,
      'pending_details',  v_old.pending_details,
      'status',           v_old.status
    ),
    pg_catalog.jsonb_build_object(
      'program_color_id', v_note.program_color_id,
      'fabric_type',      v_note.fabric_type,
      'pending_details',  v_note.pending_details,
      'status',           v_note.status
    ),
    'Updated Fabric Pending Note for Design ' || COALESCE(v_program.program_code, v_old.program_id::text),
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',               v_note.id,
    'program_id',       v_note.program_id,
    'program_code',     v_program.program_code,
    'party_name',       v_program.party_name,
    'program_color_id', v_note.program_color_id,
    'color_no',         v_color.color_no,
    'color_name',       v_color.color_name,
    'fabric_type',      v_note.fabric_type,
    'pending_details',  v_note.pending_details,
    'status',           v_note.status,
    'completed_at',     v_note.completed_at,
    'completed_by',     v_note.completed_by,
    'created_by',       v_note.created_by,
    'created_at',       v_note.created_at,
    'updated_at',       v_note.updated_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC: Set Note Status (PENDING <-> COMPLETED) (ADMIN Only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_set_fabric_pending_note_status(
  p_note_id uuid,
  p_status  text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status  text;
  v_old     public.fabric_pending_notes%ROWTYPE;
  v_note    public.fabric_pending_notes%ROWTYPE;
  v_program public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can update Fabric Pending Note status.'
      USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'Note ID is required.' USING ERRCODE = '22023';
  END IF;

  v_status := upper(pg_catalog.btrim(COALESCE(p_status, '')));
  IF v_status NOT IN ('PENDING', 'COMPLETED') THEN
    RAISE EXCEPTION 'Status must be PENDING or COMPLETED.' USING ERRCODE = '22023';
  END IF;

  SELECT n.* INTO v_old
  FROM public.fabric_pending_notes AS n
  WHERE n.id = p_note_id
    AND n.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric Pending Note does not exist or is deleted.' USING ERRCODE = 'P0002';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = v_old.program_id;

  UPDATE public.fabric_pending_notes
  SET status       = v_status,
      completed_at = CASE WHEN v_status = 'COMPLETED' THEN pg_catalog.now() ELSE NULL END,
      completed_by = CASE WHEN v_status = 'COMPLETED' THEN auth.uid() ELSE NULL END,
      updated_by   = auth.uid()
  WHERE id = v_old.id
  RETURNING * INTO v_note;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_pending_notes',
    v_note.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object('status', v_old.status, 'completed_at', v_old.completed_at),
    pg_catalog.jsonb_build_object('status', v_note.status, 'completed_at', v_note.completed_at),
    'Marked Fabric Pending Note ' || v_status || ' for Design ' || COALESCE(v_program.program_code, v_old.program_id::text),
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',           v_note.id,
    'program_id',   v_note.program_id,
    'status',       v_note.status,
    'completed_at', v_note.completed_at,
    'completed_by', v_note.completed_by,
    'updated_at',   v_note.updated_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. RPC: Soft-Delete Fabric Pending Note (ADMIN Only)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_delete_fabric_pending_note(
  p_note_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old     public.fabric_pending_notes%ROWTYPE;
  v_deleted public.fabric_pending_notes%ROWTYPE;
  v_program public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can delete Fabric Pending Notes.'
      USING ERRCODE = '42501';
  END IF;

  IF p_note_id IS NULL THEN
    RAISE EXCEPTION 'Note ID is required.' USING ERRCODE = '22023';
  END IF;

  SELECT n.* INTO v_old
  FROM public.fabric_pending_notes AS n
  WHERE n.id = p_note_id
    AND n.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fabric Pending Note does not exist or is already deleted.' USING ERRCODE = 'P0002';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = v_old.program_id;

  UPDATE public.fabric_pending_notes
  SET deleted_at = pg_catalog.now(),
      deleted_by = auth.uid(),
      updated_by = auth.uid()
  WHERE id = v_old.id
  RETURNING * INTO v_deleted;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'fabric_pending_notes',
    v_deleted.id::text,
    'SOFT_DELETE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_id',      v_old.program_id,
      'fabric_type',     v_old.fabric_type,
      'pending_details', v_old.pending_details,
      'status',          v_old.status
    ),
    pg_catalog.jsonb_build_object(
      'deleted_at', v_deleted.deleted_at,
      'deleted_by', v_deleted.deleted_by
    ),
    'Deleted Fabric Pending Note for Design ' || COALESCE(v_program.program_code, v_old.program_id::text),
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',         v_deleted.id,
    'program_id', v_deleted.program_id,
    'deleted_at', v_deleted.deleted_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Explicit Least-Privilege Function Grants
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_list_fabric_pending_notes(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_fabric_pending_notes(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_fabric_pending_note(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_fabric_pending_note(uuid, text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_fabric_pending_note(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_fabric_pending_note(uuid, text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_set_fabric_pending_note_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_set_fabric_pending_note_status(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_delete_fabric_pending_note(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_fabric_pending_note(uuid) TO authenticated;
