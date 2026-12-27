-- =============================================================================
-- Kurti Factory Management App — Design-Based Two-Step Program Form
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261226185000_phase2_program_management.sql
--                20261227043500_phase2_program_colors.sql
--
-- DESIGN TERMINOLOGY NOTE:
--   Program Number and Design Number are the SAME number (`programs.program_code`).
--   Internal column names (`program_code`, `program_id`) stay unchanged so all
--   existing foreign keys, Fabric Receipts, Stock Ledger, Godown, and History
--   links remain 100% intact. Independent codes like `2005`, `2005-2`, `2005-3`
--   remain separate rows and are never merged.
--
-- SCOPE:
--   1. Add Step 1 Design fields to `public.programs`:
--      - `total_pcs`   integer (NULL allowed for legacy rows; > 0 when set)
--      - `length_type` text    (NULL allowed for legacy rows; 'LONG' | 'SHORT')
--   2. Add Step 2 Color fields to `public.program_colors`:
--      - `color_pcs`   integer (NULL allowed for legacy rows; > 0 when set)
--      - `remarks`     text
--   3. Create `public.program_color_sizes` (M, L, XL, XXL, 3XL, 4XL) with
--      composite FK `(program_id, program_color_id) -> program_colors(program_id, id)`
--      and `UNIQUE (program_color_id, size_code)`.
--   4. Add Admin-only RPCs (`SECURITY DEFINER`, `SET search_path = ''`):
--      - `public.rpc_create_design_program(...)`
--      - `public.rpc_update_design_program(...)`
--      - `public.rpc_save_program_colors_and_sizes(...)` (strictly checks
--        SUM(size pcs) = color_pcs; preserves existing Color IDs & FKs!)
--   5. Add read-only RPC `public.rpc_get_program_colors_with_sizes(uuid)`
--      authorized for active authenticated users.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend `public.programs` for Step 1 Design Details (backward compatible)
-- -----------------------------------------------------------------------------
ALTER TABLE public.programs
  ADD COLUMN IF NOT EXISTS total_pcs   integer,
  ADD COLUMN IF NOT EXISTS length_type text;

ALTER TABLE public.programs
  DROP CONSTRAINT IF EXISTS programs_total_pcs_positive;
ALTER TABLE public.programs
  ADD CONSTRAINT programs_total_pcs_positive
    CHECK (total_pcs IS NULL OR total_pcs > 0);

ALTER TABLE public.programs
  DROP CONSTRAINT IF EXISTS programs_length_type_valid;
ALTER TABLE public.programs
  ADD CONSTRAINT programs_length_type_valid
    CHECK (length_type IS NULL OR length_type IN ('LONG', 'SHORT'));

-- -----------------------------------------------------------------------------
-- 2. Extend `public.program_colors` for Step 2 Color PCS & Remarks
-- -----------------------------------------------------------------------------
ALTER TABLE public.program_colors
  ADD COLUMN IF NOT EXISTS color_pcs integer,
  ADD COLUMN IF NOT EXISTS remarks   text;

ALTER TABLE public.program_colors
  DROP CONSTRAINT IF EXISTS program_colors_pcs_positive;
ALTER TABLE public.program_colors
  ADD CONSTRAINT program_colors_pcs_positive
    CHECK (color_pcs IS NULL OR color_pcs > 0);

-- -----------------------------------------------------------------------------
-- 3. Size-Wise PCS Breakdown Table (`M`, `L`, `XL`, `XXL`, `3XL`, `4XL`)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.program_color_sizes (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id       uuid        NOT NULL REFERENCES public.programs (id) ON DELETE RESTRICT,
  program_color_id uuid        NOT NULL,
  size_code        text        NOT NULL,
  pcs_qty          integer     NOT NULL,
  created_by       uuid        NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_program_color_sizes_pair
    FOREIGN KEY (program_id, program_color_id)
    REFERENCES public.program_colors (program_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT program_color_sizes_code_valid
    CHECK (size_code IN ('M', 'L', 'XL', 'XXL', '3XL', '4XL')),
  CONSTRAINT program_color_sizes_pcs_positive
    CHECK (pcs_qty > 0),
  CONSTRAINT uq_program_color_sizes_unique
    UNIQUE (program_color_id, size_code)
);

CREATE INDEX IF NOT EXISTS idx_program_color_sizes_program
  ON public.program_color_sizes (program_id, program_color_id);

DROP TRIGGER IF EXISTS trg_program_color_sizes_updated_at ON public.program_color_sizes;
CREATE TRIGGER trg_program_color_sizes_updated_at
  BEFORE UPDATE ON public.program_color_sizes
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Admin-Only RPC: Create Design (Step 1)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_design_program(
  p_design_no   text,
  p_party_name  text,
  p_design_date date,
  p_total_pcs   integer,
  p_length_type text,
  p_notes       text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code    text;
  v_key     text;
  v_party   text;
  v_length  text;
  v_notes   text;
  v_created public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can create Designs.'
      USING ERRCODE = '42501';
  END IF;

  v_code   := pg_catalog.btrim(COALESCE(p_design_no, ''));
  v_key    := pg_catalog.lower(v_code);
  v_party  := pg_catalog.btrim(COALESCE(p_party_name, ''));
  v_length := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_length_type, '')));
  v_notes  := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

  IF v_code = '' THEN
    RAISE EXCEPTION 'Design Number is required.' USING ERRCODE = '22023';
  END IF;
  IF v_party = '' THEN
    RAISE EXCEPTION 'Party Name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_design_date IS NULL THEN
    RAISE EXCEPTION 'Design Date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_total_pcs IS NULL OR p_total_pcs <= 0 THEN
    RAISE EXCEPTION 'Total PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;
  IF v_length NOT IN ('LONG', 'SHORT') THEN
    RAISE EXCEPTION 'Length Type must be LONG or SHORT.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE pg_catalog.lower(pg_catalog.btrim(p.program_code)) = v_key
      AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Design Number "%" already exists.', v_code
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.programs (
    program_code,
    base_design_no,
    party_name,
    program_date,
    total_pcs,
    length_type,
    notes,
    status,
    created_by
  )
  VALUES (
    v_code,
    v_code,
    v_party,
    p_design_date,
    p_total_pcs,
    v_length,
    v_notes,
    'ACTIVE',
    auth.uid()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_created.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'program_code', v_created.program_code,
      'party_name', v_created.party_name,
      'program_date', v_created.program_date,
      'total_pcs', v_created.total_pcs,
      'length_type', v_created.length_type,
      'notes', v_created.notes
    ),
    'Created Design (Step 1 Basic Details)',
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Update Design (Step 1)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_design_program(
  p_program_id  uuid,
  p_design_no   text,
  p_party_name  text,
  p_design_date date,
  p_total_pcs   integer,
  p_length_type text,
  p_notes       text DEFAULT NULL,
  p_status      text DEFAULT 'ACTIVE',
  p_reason      text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old     public.programs%ROWTYPE;
  v_updated public.programs%ROWTYPE;
  v_code    text;
  v_key     text;
  v_party   text;
  v_length  text;
  v_status  text;
  v_notes   text;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can update Designs.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.* INTO v_old
  FROM public.programs AS p
  WHERE p.id = p_program_id AND p.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design not found.' USING ERRCODE = 'P0002';
  END IF;

  v_code   := pg_catalog.btrim(COALESCE(p_design_no, ''));
  v_key    := pg_catalog.lower(v_code);
  v_party  := pg_catalog.btrim(COALESCE(p_party_name, ''));
  v_length := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_length_type, '')));
  v_status := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_status, 'ACTIVE')));
  v_notes  := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

  IF v_code = '' THEN
    RAISE EXCEPTION 'Design Number is required.' USING ERRCODE = '22023';
  END IF;
  IF v_party = '' THEN
    RAISE EXCEPTION 'Party Name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_design_date IS NULL THEN
    RAISE EXCEPTION 'Design Date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_total_pcs IS NULL OR p_total_pcs <= 0 THEN
    RAISE EXCEPTION 'Total PCS must be a positive whole number.' USING ERRCODE = '22023';
  END IF;
  IF v_length NOT IN ('LONG', 'SHORT') THEN
    RAISE EXCEPTION 'Length Type must be LONG or SHORT.' USING ERRCODE = '22023';
  END IF;
  IF v_status NOT IN ('ACTIVE', 'CLOSED') THEN
    RAISE EXCEPTION 'Status must be ACTIVE or CLOSED.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE p.id <> p_program_id
      AND pg_catalog.lower(pg_catalog.btrim(p.program_code)) = v_key
      AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Design Number "%" already exists.', v_code
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.programs
  SET
    program_code   = v_code,
    base_design_no = v_code,
    party_name     = v_party,
    program_date   = p_design_date,
    total_pcs      = p_total_pcs,
    length_type    = v_length,
    notes          = v_notes,
    status         = v_status
  WHERE id = p_program_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'program_code', v_old.program_code,
      'party_name', v_old.party_name,
      'program_date', v_old.program_date,
      'total_pcs', v_old.total_pcs,
      'length_type', v_old.length_type,
      'notes', v_old.notes,
      'status', v_old.status
    ),
    pg_catalog.jsonb_build_object(
      'program_code', v_updated.program_code,
      'party_name', v_updated.party_name,
      'program_date', v_updated.program_date,
      'total_pcs', v_updated.total_pcs,
      'length_type', v_updated.length_type,
      'notes', v_updated.notes,
      'status', v_updated.status
    ),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Updated Design Basic Details'),
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_updated);
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Admin-Only RPC: Save Step 2 Colors, Sizes & PCS Atomically
--    Preserves existing `program_colors.id` rows (never breaks Fabric/Ledger FKs).
--    Strictly verifies SUM(size pcs_qty) = color_pcs for every Color!
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_save_program_colors_and_sizes(
  p_program_id uuid,
  p_colors     jsonb,
  p_reason     text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_program      public.programs%ROWTYPE;
  v_item         jsonb;
  v_size_item    jsonb;
  v_color_id     uuid;
  v_color_no     text;
  v_color_name   text;
  v_color_pcs    integer;
  v_color_note   text;
  v_size_code    text;
  v_size_pcs     integer;
  v_size_sum     integer;
  v_seen_sizes   text[];
  v_keep_sizes   text[];
  v_color_row    public.program_colors%ROWTYPE;
  v_idx          integer := 0;
  v_saved_count  integer := 0;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can save Design Colors & Sizes.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.* INTO v_program
  FROM public.programs AS p
  WHERE p.id = p_program_id AND p.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Design not found.' USING ERRCODE = 'P0002';
  END IF;

  IF p_colors IS NULL OR pg_catalog.jsonb_typeof(p_colors) <> 'array'
     OR pg_catalog.jsonb_array_length(p_colors) = 0 THEN
    RAISE EXCEPTION 'Add at least one Color with sizes and PCS.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_colors)
  LOOP
    v_idx        := v_idx + 1;
    v_color_id   := CASE
                      WHEN NULLIF(pg_catalog.btrim(COALESCE(v_item->>'id', '')), '') IS NOT NULL
                      THEN (v_item->>'id')::uuid
                      ELSE NULL
                    END;
    v_color_no   := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'color_no', '')), '');
    v_color_name := pg_catalog.btrim(COALESCE(v_item->>'color_name', ''));
    v_color_note := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'remarks', '')), '');

    IF v_color_name = '' THEN
      RAISE EXCEPTION 'Color %: Color Name is required.', v_idx USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_color_pcs := (v_item->>'color_pcs')::integer;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Color "%": Color PCS must be a positive whole number.', v_color_name
        USING ERRCODE = '22023';
    END;
    IF v_color_pcs IS NULL OR v_color_pcs <= 0 THEN
      RAISE EXCEPTION 'Color "%": Color PCS must be greater than 0.', v_color_name
        USING ERRCODE = '22023';
    END IF;

    IF NOT (v_item ? 'sizes')
       OR pg_catalog.jsonb_typeof(v_item->'sizes') <> 'array'
       OR pg_catalog.jsonb_array_length(v_item->'sizes') = 0 THEN
      RAISE EXCEPTION 'Color "%": Select at least one size and enter its PCS.', v_color_name
        USING ERRCODE = '22023';
    END IF;

    v_size_sum   := 0;
    v_seen_sizes := ARRAY[]::text[];
    v_keep_sizes := ARRAY[]::text[];

    FOR v_size_item IN SELECT * FROM pg_catalog.jsonb_array_elements(v_item->'sizes')
    LOOP
      v_size_code := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_size_item->>'size_code', '')));
      IF v_size_code NOT IN ('M', 'L', 'XL', 'XXL', '3XL', '4XL') THEN
        RAISE EXCEPTION 'Color "%": Unsupported size "%".', v_color_name, v_size_code
          USING ERRCODE = '22023';
      END IF;
      IF v_size_code = ANY(v_seen_sizes) THEN
        RAISE EXCEPTION 'Color "%": Duplicate size "%".', v_color_name, v_size_code
          USING ERRCODE = '22023';
      END IF;

      BEGIN
        v_size_pcs := (v_size_item->>'pcs_qty')::integer;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Color "%" size %: PCS must be a positive whole number.', v_color_name, v_size_code
          USING ERRCODE = '22023';
      END;
      IF v_size_pcs IS NULL OR v_size_pcs <= 0 THEN
        RAISE EXCEPTION 'Color "%" size %: PCS must be greater than 0.', v_color_name, v_size_code
          USING ERRCODE = '22023';
      END IF;

      v_seen_sizes := pg_catalog.array_append(v_seen_sizes, v_size_code);
      v_size_sum   := v_size_sum + v_size_pcs;
    END LOOP;

    IF v_size_sum <> v_color_pcs THEN
      RAISE EXCEPTION 'Color "%": Size-wise total (% PCS) does not match Color PCS (% PCS).',
        v_color_name, v_size_sum, v_color_pcs
        USING ERRCODE = '22023';
    END IF;

    IF v_color_id IS NOT NULL THEN
      SELECT pc.* INTO v_color_row
      FROM public.program_colors AS pc
      WHERE pc.id = v_color_id
        AND pc.program_id = p_program_id
        AND pc.deleted_at IS NULL
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Color "%" does not belong to Design %.', v_color_name, v_program.program_code
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.program_colors
      SET
        color_no   = v_color_no,
        color_name = v_color_name,
        color_pcs  = v_color_pcs,
        remarks    = v_color_note
      WHERE id = v_color_id
      RETURNING * INTO v_color_row;
    ELSE
      INSERT INTO public.program_colors (
        program_id, color_no, color_name, color_pcs, remarks, created_by
      )
      VALUES (
        p_program_id, v_color_no, v_color_name, v_color_pcs, v_color_note, auth.uid()
      )
      RETURNING * INTO v_color_row;
    END IF;

    -- Upsert each selected size for this Color
    FOR v_size_item IN SELECT * FROM pg_catalog.jsonb_array_elements(v_item->'sizes')
    LOOP
      v_size_code  := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_size_item->>'size_code', '')));
      v_size_pcs   := (v_size_item->>'pcs_qty')::integer;
      v_keep_sizes := pg_catalog.array_append(v_keep_sizes, v_size_code);

      INSERT INTO public.program_color_sizes (
        program_id, program_color_id, size_code, pcs_qty, created_by
      )
      VALUES (
        p_program_id, v_color_row.id, v_size_code, v_size_pcs, auth.uid()
      )
      ON CONFLICT (program_color_id, size_code)
      DO UPDATE SET
        pcs_qty    = EXCLUDED.pcs_qty,
        updated_at = pg_catalog.now();
    END LOOP;

    -- Remove deselected size rows ONLY for this Color (no effect on Fabric/Ledger)
    DELETE FROM public.program_color_sizes AS pcs
    WHERE pcs.program_color_id = v_color_row.id
      AND NOT (pcs.size_code = ANY(v_keep_sizes));

    v_saved_count := v_saved_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    p_program_id::text,
    'UPDATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'program_code', v_program.program_code,
      'saved_color_count', v_saved_count
    ),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Saved Step 2 Colors, Sizes & PCS'),
    auth.uid()
  );

  RETURN public.rpc_get_program_colors_with_sizes(p_program_id);
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Read-Only RPC: Get Design Colors + Size-Wise PCS Breakdown
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_get_program_colors_with_sizes(
  p_program_id uuid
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
  IF NOT app_private.is_authenticated_active() THEN
    RAISE EXCEPTION 'Active authenticated account required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',         pc.id,
        'program_id', pc.program_id,
        'color_no',   pc.color_no,
        'color_name', pc.color_name,
        'color_pcs',  pc.color_pcs,
        'remarks',    pc.remarks,
        'created_at', pc.created_at,
        'updated_at', pc.updated_at,
        'sizes', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id',        pcs.id,
              'size_code', pcs.size_code,
              'pcs_qty',   pcs.pcs_qty
            )
            ORDER BY CASE pcs.size_code
              WHEN 'M'   THEN 1
              WHEN 'L'   THEN 2
              WHEN 'XL'  THEN 3
              WHEN 'XXL' THEN 4
              WHEN '3XL' THEN 5
              WHEN '4XL' THEN 6
              ELSE 99
            END
          )
          FROM public.program_color_sizes AS pcs
          WHERE pcs.program_color_id = pc.id
        ), '[]'::jsonb)
      )
      ORDER BY pc.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.program_colors AS pc
  WHERE pc.program_id = p_program_id
    AND pc.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.program_color_sizes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.program_color_sizes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.program_color_sizes TO service_role;

ALTER TABLE public.program_color_sizes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS program_color_sizes_select_active ON public.program_color_sizes;
CREATE POLICY program_color_sizes_select_active
  ON public.program_color_sizes FOR SELECT TO authenticated
  USING (app_private.is_authenticated_active());

REVOKE ALL ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_program_colors_with_sizes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_program_colors_with_sizes(uuid) TO authenticated;
