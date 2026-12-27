-- =============================================================================
-- Kurti Factory Management App — Phase 3 Task 3: Design Number Auto-Suffix
--                                                  & Optional PCS Fields
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261227073000_phase3_design_two_step_program.sql
--
-- CHANGES:
--   1. Concurrency-safe auto-suffix inside `rpc_create_design_program(...)`:
--      - Uses `pg_advisory_xact_lock` keyed on the normalized base Design Number.
--      - If `2005` already exists, automatically assigns `2005-2`.
--      - If `2005` and `2005-2` exist, automatically assigns `2005-3` (and so on).
--      - Never overwrites, merges, or alters any existing Design row.
--   2. Makes `Total PCS`, `Color PCS`, and size-wise `pcs_qty` genuinely optional
--      (nullable `NULL` instead of `0`; positive integer enforced ONLY when set).
--      Mismatch comparison runs ONLY when `color_pcs` AND every selected size's
--      `pcs_qty` are entered (never guesses or auto-splits missing quantities).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ensure PCS Columns Are Nullable With Positive-When-Present Checks
-- -----------------------------------------------------------------------------
ALTER TABLE public.programs
  ALTER COLUMN total_pcs DROP NOT NULL;

ALTER TABLE public.programs
  DROP CONSTRAINT IF EXISTS programs_total_pcs_positive;
ALTER TABLE public.programs
  ADD CONSTRAINT programs_total_pcs_positive
    CHECK (total_pcs IS NULL OR total_pcs > 0);

ALTER TABLE public.program_colors
  ALTER COLUMN color_pcs DROP NOT NULL;

ALTER TABLE public.program_colors
  DROP CONSTRAINT IF EXISTS program_colors_pcs_positive;
ALTER TABLE public.program_colors
  ADD CONSTRAINT program_colors_pcs_positive
    CHECK (color_pcs IS NULL OR color_pcs > 0);

ALTER TABLE public.program_color_sizes
  ALTER COLUMN pcs_qty DROP NOT NULL;

ALTER TABLE public.program_color_sizes
  DROP CONSTRAINT IF EXISTS program_color_sizes_pcs_positive;
ALTER TABLE public.program_color_sizes
  ADD CONSTRAINT program_color_sizes_pcs_positive
    CHECK (pcs_qty IS NULL OR pcs_qty > 0);

-- -----------------------------------------------------------------------------
-- 2. Forward Update: `rpc_create_design_program` (Auto-Suffix + Optional PCS)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_design_program(
  p_design_no   text,
  p_party_name  text,
  p_design_date date,
  p_total_pcs   integer DEFAULT NULL,
  p_length_type text    DEFAULT NULL,
  p_notes       text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw       text;
  v_base      text;
  v_base_key  text;
  v_candidate text;
  v_cand_key  text;
  v_suffix    integer := 2;
  v_party     text;
  v_length    text;
  v_notes     text;
  v_created   public.programs%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can create Designs.'
      USING ERRCODE = '42501';
  END IF;

  v_raw    := pg_catalog.btrim(COALESCE(p_design_no, ''));
  v_party  := pg_catalog.btrim(COALESCE(p_party_name, ''));
  v_length := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_length_type, '')));
  v_notes  := NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), '');

  IF v_raw = '' THEN
    RAISE EXCEPTION 'Design Number is required.' USING ERRCODE = '22023';
  END IF;
  IF v_party = '' THEN
    RAISE EXCEPTION 'Party Name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_design_date IS NULL THEN
    RAISE EXCEPTION 'Design Date is required.' USING ERRCODE = '22023';
  END IF;
  IF p_total_pcs IS NOT NULL AND p_total_pcs <= 0 THEN
    RAISE EXCEPTION 'Total PCS must be a positive whole number when entered.'
      USING ERRCODE = '22023';
  END IF;
  IF v_length NOT IN ('LONG', 'SHORT') THEN
    RAISE EXCEPTION 'Length Type must be LONG or SHORT.' USING ERRCODE = '22023';
  END IF;

  -- Only treat trailing -<n> as an auto-suffix when the prefix ends with a digit
  -- (e.g., '2005-2' -> base '2005', 'D-100-2' -> base 'D-100', while 'D-100' -> 'D-100-2').
  -- Use two-argument pg_catalog.substring() because SQL `substring(x FROM y)` cannot
  -- be schema-qualified under `SET search_path = ''`.
  IF v_raw ~ '^.*[0-9]-[0-9]{1,8}$' THEN
    v_base := pg_catalog.regexp_replace(v_raw, '-[0-9]+$', '');
    v_suffix := GREATEST((pg_catalog.substring(v_raw, '-([0-9]+)$'))::integer + 1, 2);
  ELSE
    v_base := v_raw;
    v_suffix := 2;
  END IF;
  v_base_key := pg_catalog.lower(v_base);

  -- Serialize concurrent creations sharing the same base Design Number.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.programs:design_no:' || v_base_key, 0)
  );

  v_candidate := v_raw;
  v_cand_key  := pg_catalog.lower(v_candidate);

  -- Match uq_programs_code_normalized (includes soft-deleted rows) so auto-suffixing
  -- never collides with the table-level unique index.
  WHILE EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE pg_catalog.lower(pg_catalog.btrim(p.program_code)) = v_cand_key
  ) LOOP
    v_candidate := v_base || '-' || v_suffix::text;
    v_cand_key  := pg_catalog.lower(v_candidate);
    v_suffix    := v_suffix + 1;
  END LOOP;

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
    v_candidate,
    v_base,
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
      'requested_design_no', v_raw,
      'program_code', v_created.program_code,
      'auto_suffixed', (pg_catalog.lower(v_raw) <> v_cand_key),
      'party_name', v_created.party_name,
      'program_date', v_created.program_date,
      'total_pcs', v_created.total_pcs,
      'length_type', v_created.length_type,
      'notes', v_created.notes
    ),
    CASE
      WHEN pg_catalog.lower(v_raw) <> v_cand_key
      THEN 'Created Design with auto-suffix ' || v_created.program_code || ' (requested ' || v_raw || ')'
      ELSE 'Created Design (Step 1 Basic Details)'
    END,
    auth.uid()
  );

  RETURN pg_catalog.to_jsonb(v_created);
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Forward Update: `rpc_update_design_program` (Optional Total PCS)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_design_program(
  p_program_id  uuid,
  p_design_no   text,
  p_party_name  text,
  p_design_date date,
  p_total_pcs   integer DEFAULT NULL,
  p_length_type text    DEFAULT NULL,
  p_notes       text    DEFAULT NULL,
  p_status      text    DEFAULT 'ACTIVE',
  p_reason      text    DEFAULT NULL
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
  IF p_total_pcs IS NOT NULL AND p_total_pcs <= 0 THEN
    RAISE EXCEPTION 'Total PCS must be a positive whole number when entered.'
      USING ERRCODE = '22023';
  END IF;
  IF v_length NOT IN ('LONG', 'SHORT') THEN
    RAISE EXCEPTION 'Length Type must be LONG or SHORT.' USING ERRCODE = '22023';
  END IF;
  IF v_status NOT IN ('ACTIVE', 'CLOSED') THEN
    RAISE EXCEPTION 'Status must be ACTIVE or CLOSED.' USING ERRCODE = '22023';
  END IF;

  -- Match uq_programs_code_normalized (includes soft-deleted rows).
  IF EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE p.id <> p_program_id
      AND pg_catalog.lower(pg_catalog.btrim(p.program_code)) = v_key
  ) THEN
    RAISE EXCEPTION 'Design Number "%" already exists.', v_code
      USING ERRCODE = '23505';
  END IF;

  -- Preserve existing base_design_no on edit (e.g., editing '2005-2' keeps base '2005').
  UPDATE public.programs
  SET
    program_code   = v_code,
    base_design_no = CASE
                       WHEN pg_catalog.lower(pg_catalog.btrim(v_old.program_code)) = v_key
                         THEN v_old.base_design_no
                       WHEN v_code ~ '^.*[0-9]-[0-9]{1,8}$'
                         THEN pg_catalog.regexp_replace(v_code, '-[0-9]+$', '')
                       ELSE v_code
                     END,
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
-- 4. Forward Update: `rpc_save_program_colors_and_sizes`
--    Color PCS & size-wise PCS are OPTIONAL (`NULL` when blank).
--    Compares SUM(size pcs) = color_pcs ONLY when Color PCS AND every selected
--    size have explicit positive quantities entered.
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
  v_size_raw     text;
  v_size_pcs     integer;
  v_size_sum     integer;
  v_all_filled   boolean;
  v_has_sizes    boolean;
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
    RAISE EXCEPTION 'Add at least one Color.' USING ERRCODE = '22023';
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

    -- Optional Color PCS (NULL when blank; positive integer when entered)
    IF NULLIF(pg_catalog.btrim(COALESCE(v_item->>'color_pcs', '')), '') IS NULL THEN
      v_color_pcs := NULL;
    ELSE
      BEGIN
        v_color_pcs := (v_item->>'color_pcs')::integer;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Color "%": Color PCS must be a positive whole number.', v_color_name
          USING ERRCODE = '22023';
      END;
      IF v_color_pcs <= 0 THEN
        RAISE EXCEPTION 'Color "%": Color PCS must be greater than 0.', v_color_name
          USING ERRCODE = '22023';
      END IF;
    END IF;

    v_has_sizes := (v_item ? 'sizes')
                   AND pg_catalog.jsonb_typeof(v_item->'sizes') = 'array'
                   AND pg_catalog.jsonb_array_length(v_item->'sizes') > 0;
    v_size_sum   := 0;
    v_all_filled := v_has_sizes;
    v_seen_sizes := ARRAY[]::text[];
    v_keep_sizes := ARRAY[]::text[];

    IF v_has_sizes THEN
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

        v_size_raw := NULLIF(pg_catalog.btrim(COALESCE(v_size_item->>'pcs_qty', '')), '');
        IF v_size_raw IS NULL THEN
          v_size_pcs   := NULL;
          v_all_filled := false;
        ELSE
          BEGIN
            v_size_pcs := v_size_raw::integer;
          EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'Color "%" size %: PCS must be a positive whole number.', v_color_name, v_size_code
              USING ERRCODE = '22023';
          END;
          IF v_size_pcs <= 0 THEN
            RAISE EXCEPTION 'Color "%" size %: PCS must be greater than 0.', v_color_name, v_size_code
              USING ERRCODE = '22023';
          END IF;
          v_size_sum := v_size_sum + v_size_pcs;
        END IF;

        v_seen_sizes := pg_catalog.array_append(v_seen_sizes, v_size_code);
      END LOOP;

      -- Only enforce total equality when BOTH Color PCS AND every selected size are entered.
      IF v_color_pcs IS NOT NULL AND v_all_filled AND v_size_sum <> v_color_pcs THEN
        RAISE EXCEPTION 'Color "%": Size-wise total (% PCS) does not match Color PCS (% PCS).',
          v_color_name, v_size_sum, v_color_pcs
          USING ERRCODE = '22023';
      END IF;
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

    IF v_has_sizes THEN
      FOR v_size_item IN SELECT * FROM pg_catalog.jsonb_array_elements(v_item->'sizes')
      LOOP
        v_size_code := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_size_item->>'size_code', '')));
        v_size_raw  := NULLIF(pg_catalog.btrim(COALESCE(v_size_item->>'pcs_qty', '')), '');
        v_size_pcs  := CASE WHEN v_size_raw IS NULL THEN NULL ELSE v_size_raw::integer END;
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
    END IF;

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

REVOKE ALL ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) TO authenticated;
