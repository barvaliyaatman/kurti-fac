-- =============================================================================
-- Kurti Factory Management App — Phase 3: Reusable Size Combinations
--                                         & Derived Design Total PCS
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT EXECUTE ON LIVE SUPABASE YET.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261227073000_phase3_design_two_step_program.sql
--                20261227080000_phase3_auto_suffix_and_optional_pcs.sql
--
-- CHANGES:
--   1. Create reusable `public.size_combinations` master table with default
--      combinations:
--        - M-XXL  (M, L, XL, XXL)
--        - M-3XL  (M, L, XL, XXL, 3XL)
--        - L-3XL  (L, XL, XXL, 3XL)
--      Enforces valid contiguous ordered size ranges and prevents duplicates by
--      BOTH label (case-insensitive) AND exact ordered size range (`range_key`).
--   2. Add nullable `program_colors.size_combination_id` FK with
--      `ON DELETE RESTRICT` so combinations used by existing Design Colors
--      cannot be deleted (deactivate instead).
--   3. Keep `public.program_color_sizes` untouched so legacy Design records
--      remain 100% readable without data loss.
--   4. Add Admin-only CRUD RPCs + active-authenticated list RPC for
--      Size Combinations with immutable `public.audit_logs` tracking.
--   5. Update `rpc_save_program_colors_and_sizes` to store each Color's
--      `size_combination_id` + independent `color_pcs` (NO size-wise PCS) and
--      automatically derive `programs.total_pcs = SUM(color_pcs)` (NULL if none).
--   6. Update `rpc_create_design_program` (always starts `total_pcs = NULL`) and
--      `rpc_update_design_program` (preserves derived `total_pcs`) while keeping
--      `pg_advisory_xact_lock` auto-suffixing and `base_design_no` preservation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Helper: Validate & Canonicalize Contiguous Ordered Size Range
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_private.normalize_size_combination(
  p_sizes text[]
)
RETURNS TABLE (
  canonical_sizes text[],
  range_key       text,
  default_label   text
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_allowed  CONSTANT text[] := ARRAY['M', 'L', 'XL', 'XXL', '3XL', '4XL'];
  v_raw      text;
  v_code     text;
  v_idx      integer;
  v_indices  integer[] := ARRAY[]::integer[];
  v_min_idx  integer;
  v_max_idx  integer;
  v_i        integer;
  v_ordered  text[] := ARRAY[]::text[];
BEGIN
  IF p_sizes IS NULL OR pg_catalog.cardinality(p_sizes) = 0 THEN
    RAISE EXCEPTION 'Select at least one valid size for the combination.'
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_raw IN ARRAY p_sizes
  LOOP
    v_code := pg_catalog.upper(pg_catalog.btrim(COALESCE(v_raw, '')));
    v_idx  := pg_catalog.array_position(v_allowed, v_code);
    IF v_idx IS NULL THEN
      RAISE EXCEPTION 'Unsupported size "%". Allowed sizes: M, L, XL, XXL, 3XL, 4XL.', v_code
        USING ERRCODE = '22023';
    END IF;
    IF v_idx = ANY(v_indices) THEN
      RAISE EXCEPTION 'Duplicate size "%" in combination.', v_code
        USING ERRCODE = '22023';
    END IF;
    v_indices := pg_catalog.array_append(v_indices, v_idx);
  END LOOP;

  SELECT pg_catalog.min(x), pg_catalog.max(x)
    INTO v_min_idx, v_max_idx
  FROM pg_catalog.unnest(v_indices) AS x;

  -- Require a contiguous ordered range (e.g., M-XXL, M-3XL, L-3XL).
  IF pg_catalog.cardinality(v_indices) <> (v_max_idx - v_min_idx + 1) THEN
    RAISE EXCEPTION 'Size combination must be a contiguous ordered range (e.g., M-XXL, L-3XL).'
      USING ERRCODE = '22023';
  END IF;

  FOR v_i IN v_min_idx..v_max_idx LOOP
    v_ordered := pg_catalog.array_append(v_ordered, v_allowed[v_i]);
  END LOOP;

  canonical_sizes := v_ordered;
  range_key       := pg_catalog.array_to_string(v_ordered, ',');
  default_label   := CASE
                       WHEN v_min_idx = v_max_idx THEN v_allowed[v_min_idx]
                       ELSE v_allowed[v_min_idx] || '-' || v_allowed[v_max_idx]
                     END;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION app_private.normalize_size_combination(text[])
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Table: `public.size_combinations`
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.size_combinations (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  label           text        NOT NULL,
  sizes           text[]      NOT NULL,
  range_key       text        NOT NULL,
  is_active       boolean     NOT NULL DEFAULT true,
  created_by      uuid        REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT size_combinations_label_not_blank CHECK (btrim(label) <> ''),
  CONSTRAINT size_combinations_sizes_nonempty  CHECK (cardinality(sizes) > 0),
  CONSTRAINT size_combinations_range_not_blank CHECK (btrim(range_key) <> '')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_size_combinations_label_normalized
  ON public.size_combinations (lower(btrim(label)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_size_combinations_range_key
  ON public.size_combinations (range_key);

CREATE INDEX IF NOT EXISTS idx_size_combinations_active
  ON public.size_combinations (is_active);

DROP TRIGGER IF EXISTS trg_size_combinations_updated_at ON public.size_combinations;
CREATE TRIGGER trg_size_combinations_updated_at
  BEFORE UPDATE ON public.size_combinations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_updated_at();

-- Seed default reusable combinations idempotently (no fake users required).
INSERT INTO public.size_combinations (label, sizes, range_key, is_active, created_by)
VALUES
  ('M-XXL', ARRAY['M', 'L', 'XL', 'XXL'],       'M,L,XL,XXL',       true, NULL),
  ('M-3XL', ARRAY['M', 'L', 'XL', 'XXL', '3XL'], 'M,L,XL,XXL,3XL',   true, NULL),
  ('L-3XL', ARRAY['L', 'XL', 'XXL', '3XL'],      'L,XL,XXL,3XL',     true, NULL)
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Link `public.program_colors` -> `public.size_combinations`
--    (`ON DELETE RESTRICT` strictly prevents deleting used combinations!)
--    Legacy `public.program_color_sizes` remains untouched for read compatibility.
-- -----------------------------------------------------------------------------
ALTER TABLE public.program_colors
  ADD COLUMN IF NOT EXISTS size_combination_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_program_colors_size_combination'
      AND conrelid = 'public.program_colors'::regclass
  ) THEN
    ALTER TABLE public.program_colors
      ADD CONSTRAINT fk_program_colors_size_combination
        FOREIGN KEY (size_combination_id)
        REFERENCES public.size_combinations (id)
        ON DELETE RESTRICT;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_program_colors_size_combination
  ON public.program_colors (size_combination_id)
  WHERE size_combination_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. RPC: List Size Combinations (with usage_count for Delete vs Deactivate)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_size_combinations(
  p_include_inactive boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_allowed CONSTANT text[] := ARRAY['M', 'L', 'XL', 'XXL', '3XL', '4XL'];
  v_rows    jsonb;
BEGIN
  IF NOT app_private.is_authenticated_active() THEN
    RAISE EXCEPTION 'Active authenticated account required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',          sc.id,
        'label',       sc.label,
        'sizes',       pg_catalog.to_jsonb(sc.sizes),
        'range_key',   sc.range_key,
        'is_active',   sc.is_active,
        'usage_count', (
          SELECT pg_catalog.count(*)::integer
          FROM public.program_colors AS pc
          WHERE pc.size_combination_id = sc.id
            AND pc.deleted_at IS NULL
        ),
        'created_at',  sc.created_at,
        'updated_at',  sc.updated_at
      )
      ORDER BY
        COALESCE(pg_catalog.array_position(v_allowed, sc.sizes[1]), 99) ASC,
        pg_catalog.cardinality(sc.sizes) ASC,
        pg_catalog.lower(sc.label) ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.size_combinations AS sc
  WHERE p_include_inactive OR sc.is_active = true;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-Only RPC: Create Size Combination
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_create_size_combination(
  p_label text,
  p_sizes text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm    record;
  v_label   text;
  v_created public.size_combinations%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can create Size Combinations.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_norm FROM app_private.normalize_size_combination(p_sizes);
  v_label := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_label, '')), ''), v_norm.default_label);

  IF EXISTS (
    SELECT 1 FROM public.size_combinations AS sc
    WHERE pg_catalog.lower(pg_catalog.btrim(sc.label)) = pg_catalog.lower(v_label)
  ) THEN
    RAISE EXCEPTION 'Size Combination "%" already exists.', v_label
      USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.size_combinations AS sc
    WHERE sc.range_key = v_norm.range_key
  ) THEN
    RAISE EXCEPTION 'A Size Combination with range (%) already exists.', v_norm.default_label
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.size_combinations (label, sizes, range_key, is_active, created_by)
  VALUES (v_label, v_norm.canonical_sizes, v_norm.range_key, true, auth.uid())
  RETURNING * INTO v_created;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'size_combinations',
    v_created.id::text,
    'CREATE'::public.audit_action,
    NULL,
    pg_catalog.jsonb_build_object(
      'id', v_created.id,
      'label', v_created.label,
      'sizes', pg_catalog.to_jsonb(v_created.sizes),
      'is_active', v_created.is_active
    ),
    'Created reusable Size Combination ' || v_created.label,
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',          v_created.id,
    'label',       v_created.label,
    'sizes',       pg_catalog.to_jsonb(v_created.sizes),
    'range_key',   v_created.range_key,
    'is_active',   v_created.is_active,
    'usage_count', 0,
    'created_at',  v_created.created_at,
    'updated_at',  v_created.updated_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Admin-Only RPC: Update / Activate / Deactivate Size Combination
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_update_size_combination(
  p_id        uuid,
  p_label     text,
  p_sizes     text[],
  p_is_active boolean DEFAULT NULL,
  p_reason    text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old     public.size_combinations%ROWTYPE;
  v_updated public.size_combinations%ROWTYPE;
  v_norm    record;
  v_label   text;
  v_active  boolean;
  v_usage   integer;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can update Size Combinations.'
      USING ERRCODE = '42501';
  END IF;

  SELECT sc.* INTO v_old
  FROM public.size_combinations AS sc
  WHERE sc.id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Size Combination not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_norm FROM app_private.normalize_size_combination(p_sizes);
  v_label  := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_label, '')), ''), v_norm.default_label);
  v_active := COALESCE(p_is_active, v_old.is_active);

  IF EXISTS (
    SELECT 1 FROM public.size_combinations AS sc
    WHERE sc.id <> p_id
      AND pg_catalog.lower(pg_catalog.btrim(sc.label)) = pg_catalog.lower(v_label)
  ) THEN
    RAISE EXCEPTION 'Size Combination "%" already exists.', v_label
      USING ERRCODE = '23505';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.size_combinations AS sc
    WHERE sc.id <> p_id
      AND sc.range_key = v_norm.range_key
  ) THEN
    RAISE EXCEPTION 'A Size Combination with range (%) already exists.', v_norm.default_label
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.size_combinations
  SET
    label     = v_label,
    sizes     = v_norm.canonical_sizes,
    range_key = v_norm.range_key,
    is_active = v_active
  WHERE id = p_id
  RETURNING * INTO v_updated;

  SELECT pg_catalog.count(*)::integer INTO v_usage
  FROM public.program_colors AS pc
  WHERE pc.size_combination_id = v_updated.id
    AND pc.deleted_at IS NULL;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'size_combinations',
    v_updated.id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'label', v_old.label,
      'sizes', pg_catalog.to_jsonb(v_old.sizes),
      'is_active', v_old.is_active
    ),
    pg_catalog.jsonb_build_object(
      'label', v_updated.label,
      'sizes', pg_catalog.to_jsonb(v_updated.sizes),
      'is_active', v_updated.is_active
    ),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Updated Size Combination'),
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',          v_updated.id,
    'label',       v_updated.label,
    'sizes',       pg_catalog.to_jsonb(v_updated.sizes),
    'range_key',   v_updated.range_key,
    'is_active',   v_updated.is_active,
    'usage_count', v_usage,
    'created_at',  v_updated.created_at,
    'updated_at',  v_updated.updated_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 7. Admin-Only RPC: Delete Unused Size Combination Only
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_delete_size_combination(
  p_id     uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old public.size_combinations%ROWTYPE;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can delete Size Combinations.'
      USING ERRCODE = '42501';
  END IF;

  SELECT sc.* INTO v_old
  FROM public.size_combinations AS sc
  WHERE sc.id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Size Combination not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Check all program_colors rows (including soft-deleted) to match ON DELETE RESTRICT.
  IF EXISTS (
    SELECT 1 FROM public.program_colors AS pc
    WHERE pc.size_combination_id = p_id
  ) THEN
    RAISE EXCEPTION 'Size Combination "%" is already used by existing Design Colors. Deactivate it instead.', v_old.label
      USING ERRCODE = '23503';
  END IF;

  DELETE FROM public.size_combinations WHERE id = p_id;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'size_combinations',
    v_old.id::text,
    'PERMANENT_DELETE'::public.audit_action,
    pg_catalog.jsonb_build_object(
      'label', v_old.label,
      'sizes', pg_catalog.to_jsonb(v_old.sizes),
      'is_active', v_old.is_active
    ),
    NULL,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Deleted unused Size Combination'),
    auth.uid()
  );

  RETURN pg_catalog.jsonb_build_object('deleted', true, 'id', v_old.id);
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. Forward Update: `rpc_create_design_program`
--    Step 1 never collects Total PCS — always starts `total_pcs = NULL`;
--    Total PCS is derived from Step 2 Color PCS sum.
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
  IF v_length NOT IN ('LONG', 'SHORT') THEN
    RAISE EXCEPTION 'Length Type must be LONG or SHORT.' USING ERRCODE = '22023';
  END IF;

  IF v_raw ~ '^.*[0-9]-[0-9]{1,8}$' THEN
    v_base := pg_catalog.regexp_replace(v_raw, '-[0-9]+$', '');
    v_suffix := GREATEST((pg_catalog.substring(v_raw, '-([0-9]+)$'))::integer + 1, 2);
  ELSE
    v_base := v_raw;
    v_suffix := 2;
  END IF;
  v_base_key := pg_catalog.lower(v_base);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.programs:design_no:' || v_base_key, 0)
  );

  v_candidate := v_raw;
  v_cand_key  := pg_catalog.lower(v_candidate);

  WHILE EXISTS (
    SELECT 1 FROM public.programs AS p
    WHERE pg_catalog.lower(pg_catalog.btrim(p.program_code)) = v_cand_key
  ) LOOP
    v_candidate := v_base || '-' || v_suffix::text;
    v_cand_key  := pg_catalog.lower(v_candidate);
    v_suffix    := v_suffix + 1;
  END LOOP;

  -- Total PCS starts NULL; derived strictly from SUM(program_colors.color_pcs).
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
    NULL,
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
-- 9. Forward Update: `rpc_update_design_program`
--    Preserves derived `total_pcs` from Color PCS sum (never overwritten by Step 1).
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
  v_old           public.programs%ROWTYPE;
  v_updated       public.programs%ROWTYPE;
  v_code          text;
  v_key           text;
  v_party         text;
  v_length        text;
  v_status        text;
  v_notes         text;
  v_derived_total integer;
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
  ) THEN
    RAISE EXCEPTION 'Design Number "%" already exists.', v_code
      USING ERRCODE = '23505';
  END IF;

  -- Preserve existing derived total_pcs from active Colors (or legacy value if no Color PCS exist).
  SELECT pg_catalog.sum(pc.color_pcs)::integer INTO v_derived_total
  FROM public.program_colors AS pc
  WHERE pc.program_id = p_program_id
    AND pc.deleted_at IS NULL;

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
    total_pcs      = COALESCE(v_derived_total, v_old.total_pcs),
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
-- 10. Forward Update: `rpc_save_program_colors_and_sizes`
--     Stores Color PCS + reusable `size_combination_id` (NO size-wise PCS).
--     Automatically derives `programs.total_pcs = SUM(program_colors.color_pcs)`.
--     Preserves existing `program_colors.id` rows and legacy `program_color_sizes`.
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
  v_program       public.programs%ROWTYPE;
  v_item          jsonb;
  v_color_id      uuid;
  v_color_no      text;
  v_color_name    text;
  v_color_pcs     integer;
  v_color_note    text;
  v_combo_id      uuid;
  v_combo_raw     text;
  v_color_row     public.program_colors%ROWTYPE;
  v_idx           integer := 0;
  v_saved_count   integer := 0;
  v_derived_total integer;
BEGIN
  IF NOT app_private.is_active_admin() THEN
    RAISE EXCEPTION 'Only an active ADMIN can save Design Colors.'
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
    v_combo_raw  := NULLIF(pg_catalog.btrim(COALESCE(v_item->>'size_combination_id', '')), '');

    IF v_color_name = '' THEN
      RAISE EXCEPTION 'Color %: Color Name is required.', v_idx USING ERRCODE = '22023';
    END IF;

    -- Optional Color PCS (NULL when blank; positive whole number when entered; independent of size combination)
    IF NULLIF(pg_catalog.btrim(COALESCE(v_item->>'color_pcs', '')), '') IS NULL THEN
      v_color_pcs := NULL;
    ELSE
      BEGIN
        v_color_pcs := (v_item->>'color_pcs')::integer;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Color "%": PCS must be a positive whole number.', v_color_name
          USING ERRCODE = '22023';
      END;
      IF v_color_pcs <= 0 THEN
        RAISE EXCEPTION 'Color "%": PCS must be greater than 0.', v_color_name
          USING ERRCODE = '22023';
      END IF;
    END IF;

    -- Optional reusable Size Combination reference
    IF v_combo_raw IS NULL THEN
      v_combo_id := NULL;
    ELSE
      BEGIN
        v_combo_id := v_combo_raw::uuid;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Color "%": Invalid Size Combination ID.', v_color_name
          USING ERRCODE = '22023';
      END;
      IF NOT EXISTS (SELECT 1 FROM public.size_combinations AS sc WHERE sc.id = v_combo_id) THEN
        RAISE EXCEPTION 'Color "%": Selected Size Combination does not exist.', v_color_name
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

      -- Block assigning a newly chosen inactive combination; allow retaining the Color's existing one.
      IF v_combo_id IS NOT NULL
         AND v_combo_id IS DISTINCT FROM v_color_row.size_combination_id
         AND NOT EXISTS (
           SELECT 1 FROM public.size_combinations AS sc
           WHERE sc.id = v_combo_id AND sc.is_active = true
         ) THEN
        RAISE EXCEPTION 'Color "%": Selected Size Combination is inactive.', v_color_name
          USING ERRCODE = '22023';
      END IF;

      UPDATE public.program_colors
      SET
        color_no            = v_color_no,
        color_name          = v_color_name,
        color_pcs           = v_color_pcs,
        size_combination_id = v_combo_id,
        remarks             = v_color_note
      WHERE id = v_color_id
      RETURNING * INTO v_color_row;
    ELSE
      IF v_combo_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.size_combinations AS sc
           WHERE sc.id = v_combo_id AND sc.is_active = true
         ) THEN
        RAISE EXCEPTION 'Color "%": Selected Size Combination is inactive.', v_color_name
          USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.program_colors (
        program_id, color_no, color_name, color_pcs, size_combination_id, remarks, created_by
      )
      VALUES (
        p_program_id, v_color_no, v_color_name, v_color_pcs, v_combo_id, v_color_note, auth.uid()
      )
      RETURNING * INTO v_color_row;
    END IF;

    v_saved_count := v_saved_count + 1;
  END LOOP;

  -- Derive programs.total_pcs automatically from SUM(program_colors.color_pcs)
  SELECT pg_catalog.sum(pc.color_pcs)::integer INTO v_derived_total
  FROM public.program_colors AS pc
  WHERE pc.program_id = p_program_id
    AND pc.deleted_at IS NULL;

  UPDATE public.programs
  SET total_pcs = v_derived_total
  WHERE id = p_program_id;

  INSERT INTO public.audit_logs (
    entity_type, entity_id, action, old_value, new_value, reason, user_id
  )
  VALUES (
    'programs',
    p_program_id::text,
    'UPDATE'::public.audit_action,
    pg_catalog.jsonb_build_object('total_pcs', v_program.total_pcs),
    pg_catalog.jsonb_build_object(
      'program_code', v_program.program_code,
      'saved_color_count', v_saved_count,
      'derived_total_pcs', v_derived_total
    ),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_reason, '')), ''), 'Saved Step 2 Colors, PCS & Size Combinations'),
    auth.uid()
  );

  RETURN public.rpc_get_program_colors_with_sizes(p_program_id);
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. Forward Update: `rpc_get_program_colors_with_sizes`
--     Returns reusable Size Combination metadata AND keeps legacy `sizes`
--     read-only so old Design records stay readable.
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
        'id',                     pc.id,
        'program_id',             pc.program_id,
        'color_no',               pc.color_no,
        'color_name',             pc.color_name,
        'color_pcs',              pc.color_pcs,
        'remarks',                pc.remarks,
        'size_combination_id',    pc.size_combination_id,
        'size_combination_label', sc.label,
        'size_combination_sizes', CASE WHEN sc.id IS NOT NULL THEN pg_catalog.to_jsonb(sc.sizes) ELSE '[]'::jsonb END,
        'size_combination_active', sc.is_active,
        'created_at',             pc.created_at,
        'updated_at',             pc.updated_at,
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
  LEFT JOIN public.size_combinations AS sc
    ON sc.id = pc.size_combination_id
  WHERE pc.program_id = p_program_id
    AND pc.deleted_at IS NULL;

  RETURN v_rows;
END;
$$;

-- -----------------------------------------------------------------------------
-- 12. Least-Privilege Grants & Deny-by-Default RLS
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.size_combinations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.size_combinations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.size_combinations TO service_role;

ALTER TABLE public.size_combinations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS size_combinations_select_active ON public.size_combinations;
CREATE POLICY size_combinations_select_active
  ON public.size_combinations FOR SELECT TO authenticated
  USING (app_private.is_authenticated_active());

REVOKE ALL ON FUNCTION public.rpc_list_size_combinations(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_list_size_combinations(boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_size_combination(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_size_combination(text, text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_size_combination(uuid, text, text[], boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_size_combination(uuid, text, text[], boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_delete_size_combination(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_delete_size_combination(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_design_program(text, text, date, integer, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_design_program(uuid, text, text, date, integer, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_save_program_colors_and_sizes(uuid, jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_get_program_colors_with_sizes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_program_colors_with_sizes(uuid) TO authenticated;
