-- =============================================================================
-- Kurti Factory ERP — Optional Separate Bill Date on `public.fabric_receipts`
-- =============================================================================
-- STATUS:        LOCAL DRAFT MIGRATION — DO NOT APPLY WITHOUT USER APPROVAL.
-- TARGET DB:     Supabase PostgreSQL 15+ (current project: PG 17.12).
-- DEPENDS ON:    20261226183000_phase2_fabric_entry_pending_stock.sql
--                20261227043500_phase2_program_colors.sql
--                20261227044200_phase2_individual_roll_meters.sql
--
-- EXPLANATION:
--   `public.fabric_receipts` currently stores `receipt_date` (Received Date)
--   only. This additive migration adds an optional `bill_date date` column so
--   Bills can store Bill Date and Received Date separately while existing
--   records stay untouched (UI falls back to `receipt_date` when NULL).
--   No tables, columns, or existing rows are deleted, truncated, or reset.
-- =============================================================================

ALTER TABLE public.fabric_receipts
  ADD COLUMN IF NOT EXISTS bill_date date;

COMMENT ON COLUMN public.fabric_receipts.bill_date IS
  'Original supplier bill date (optional; defaults to receipt_date in UI when NULL).';

-- Keep `bill_date` immutable after insert, matching `receipt_date`.
CREATE OR REPLACE FUNCTION app_private.guard_fabric_receipt_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id               IS DISTINCT FROM OLD.id
     OR NEW.supplier_name IS DISTINCT FROM OLD.supplier_name
     OR NEW.bill_number   IS DISTINCT FROM OLD.bill_number
     OR NEW.bill_date     IS DISTINCT FROM OLD.bill_date
     OR NEW.color_no      IS DISTINCT FROM OLD.color_no
     OR NEW.color_name    IS DISTINCT FROM OLD.color_name
     OR NEW.fabric_type   IS DISTINCT FROM OLD.fabric_type
     OR NEW.meter_qty     IS DISTINCT FROM OLD.meter_qty
     OR NEW.receipt_date  IS DISTINCT FROM OLD.receipt_date
     OR NEW.created_by    IS DISTINCT FROM OLD.created_by
     OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Original fabric receipt fields are immutable history and cannot be edited.'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'ASSIGNED' AND NEW.status <> 'ASSIGNED' THEN
    RAISE EXCEPTION 'Assigned fabric receipts cannot revert to PENDING.'
      USING ERRCODE = '22023';
  END IF;

  IF OLD.status = 'ASSIGNED' AND (
    NEW.program_id IS DISTINCT FROM OLD.program_id
    OR NEW.program_color_id IS DISTINCT FROM OLD.program_color_id
    OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
    OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by
  ) THEN
    RAISE EXCEPTION 'Already assigned fabric receipt cannot be reassigned.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;
