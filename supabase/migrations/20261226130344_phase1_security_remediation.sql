-- =============================================================================
-- Kurti Factory Management App — Phase 1 Security Warning Remediation Migration
-- Phase 1 – Task 8
-- =============================================================================
-- STATUS:        DRAFT MIGRATION — DO NOT EXECUTE YET (not applied to Cloud).
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226122531_phase1_foundation.sql
--
-- ADDRESSES TASK 7D WARNINGS:
--   1. Atomic profile + audit creation via server-only RPC:
--      public.rpc_admin_create_profile_with_audit(...)
--      - Callable ONLY by `service_role` (REVOKE from PUBLIC, anon, authenticated;
--        in-body check enforces current_setting('role', true) = 'service_role').
--      - Strictly allows ONLY OWNER and CUTTING_MASTER creation (blocks ADMIN).
--      - Inserts public.profiles AND public.audit_logs inside ONE PostgreSQL
--        transaction so an unaudited profile can never commit.
--   2. Database-level audit trigger for public.profiles.full_name updates:
--      app_private.audit_profile_full_name_update()
--      - Runs AFTER UPDATE ON public.profiles WHEN (NEW.full_name IS DISTINCT FROM OLD.full_name).
--      - Appends immutable audit_logs entry inside the same transaction so
--        Admin full_name updates cannot silently bypass auditing.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Server-Only Atomic Profile + Audit Creation RPC
-- -----------------------------------------------------------------------------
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
  -- Strict defense-in-depth: server-side service_role callers ONLY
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

  -- Verify live caller is an active ADMIN (never trust JWT claims alone)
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

  -- Strictly disallow ADMIN creation via this RPC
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

  -- Atomic insert 1: public.profiles (never stores passwords)
  INSERT INTO public.profiles (
    id,
    mobile_number,
    full_name,
    role,
    is_active,
    created_by
  )
  VALUES (
    p_user_id,
    v_clean_mobile,
    v_trimmed_name,
    p_role,
    true,
    p_created_by
  )
  RETURNING * INTO v_created;

  -- Atomic insert 2: immutable public.audit_logs (failure rolls back profile insert)
  INSERT INTO public.audit_logs (
    entity_type,
    entity_id,
    action,
    old_value,
    new_value,
    reason,
    user_id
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

-- Strictly limit execution to server-side service_role only
REVOKE ALL ON FUNCTION public.rpc_admin_create_profile_with_audit(
  uuid, text, text, public.app_role, uuid
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.rpc_admin_create_profile_with_audit(
  uuid, text, text, public.app_role, uuid
) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Database-Level Audit Trigger for public.profiles.full_name Updates
-- -----------------------------------------------------------------------------
-- Ensures direct Admin updates to full_name (and any server-side full_name
-- changes) always append an immutable audit_logs record in the same transaction.
-- Does not alter existing RLS, column grants, or guard_profile_sensitive_fields().
CREATE OR REPLACE FUNCTION app_private.audit_profile_full_name_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    entity_type,
    entity_id,
    action,
    old_value,
    new_value,
    reason,
    user_id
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
