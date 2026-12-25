# Phase 1 — Database Foundation Migration Report

**Status:** **Blocked — No migration directory exists yet.** Per task instructions, no arbitrary directory or migration SQL file was created.  
**Safety Confirmation:** No SQL was executed in Supabase, no live tables were created, `Docs/database-schema-proposal.sql` was not modified, no frontend/backend/package/other-doc files were modified, and no Git commits were made.

---

## 1. Migration Directory Check

Scanned `D:\project\Kurti_Factory` (excluding `node_modules`, `.git`, `dist`). Existing directories:
- `data/`, `dist/`, `Docs/`, `server/`, `server/routes/`, `src/`, `src/features/`, `src/features/programs/`, `src/lib/`, `src/services/`, `tests/`

**Finding:** Neither `supabase/migrations/` nor any other migration directory exists in this repository.  
**Local Tooling:** Global Supabase CLI is installed at `C:\Users\Admin\AppData\Roaming\npm\supabase.ps1` (`supabase init` has **not** been run).  
**Required Approval:** Confirm creating `supabase/migrations/` (standard Supabase CLI convention, e.g. `supabase/migrations/20261225000001_phase1_foundation.sql`) so the numbered migration file can be written there in the next step.

---

## 2. Planned Phase 1 Foundation Objects (Incorporating Security Review F-01–F-09)

Once `supabase/migrations/` is approved, the first migration will create **only** the 10 approved Phase 1 scope items — **no** forward references to Phase 2–7 tables (`programs`, `program_colors`, etc.):

### Enums
1. `public.app_role` — `'ADMIN'`, `'OWNER'`, `'CUTTING_MASTER'`
2. `public.stock_location` — `'PENDING_STOCK'`, `'GODOWN'`, `'EMBROIDERY_PENDING'`, `'KHATLI_PENDING'`, `'PRODUCTION'`, `'CUTTING'`
3. `public.stock_component` — `'GENERAL'`, `'NECK'`, `'DUPATTA'` *(purpose tag, not duplicate physical buckets)*
4. `public.audit_action` — `'CREATE'`, `'UPDATE'`, `'SOFT_DELETE'`, `'RESTORE'`, `'PERMANENT_DELETE'`, `'APPROVE'`, `'REJECT'`, `'ADJUST'`, `'ISSUE'`, `'RETURN'`

### Tables & View
5. `public.profiles` — 1:1 with `auth.users(id)` (`ON DELETE RESTRICT`). Columns: `id`, `mobile_number` (`UNIQUE`, canonical E.164 check), `full_name`, `role`, `is_active`, `created_by` (`ON DELETE RESTRICT`, partial unique index limiting `created_by IS NULL` to **one** bootstrap Admin), `created_at`, `updated_at`.
6. `public.audit_logs` — **Immutable append-only** trail (`id`, `entity_type`, `entity_id`, `action`, `old_value`, `new_value`, `reason`, `user_id` FK `ON DELETE RESTRICT`, `created_at`).
7. `public.stock_ledger` — **Immutable append-only** foundation ledger (`id`, `program_id` nullable only for `PENDING_STOCK`, `program_color_id` nullable only for `PENDING_STOCK`, `fabric_type` + normalized key preventing casing splits, `location`, `component`, `delta_meter`, `delta_pcs`, `movement_type`, `reference_type`, `reference_id`, `reversal_of_id` FK `ON DELETE RESTRICT` with **partial `UNIQUE` index**, `reason`, `idempotency_key` partial `UNIQUE` index, `created_by` FK `ON DELETE RESTRICT`, `created_at`). *No stock workflows or future table FKs added in Phase 1; composite FK `(program_id, program_color_id) → program_colors(program_id, id)` will be added in Phase 2.*
8. `public.v_stock_balances` — Read-only view (`WITH (security_invoker = true)`, PG 15+) aggregating `delta_meter` / `delta_pcs` by `(program_id, program_color_id, fabric_type, location)` (excludes `component` so Neck/Dupatta never duplicate physical stock).

### Helper Functions & Triggers
9. **Functions & Triggers (all with `SET search_path = ''`, defined before use):**
   - `public.handle_updated_at()` — keeps `updated_at` current on `profiles`.
   - `public.prevent_immutable_mutation()` — attached `BEFORE UPDATE OR DELETE` (`FOR EACH ROW`) **and** `BEFORE TRUNCATE` (`FOR EACH STATEMENT`) on both `audit_logs` and `stock_ledger`.
   - `public.current_user_role()` — `SECURITY DEFINER`, `STABLE`, `SET search_path = ''`, queries `public.profiles` for `auth.uid()` where `is_active = true`.
   - `public.is_authenticated_active()`, `public.is_active_admin()`, `public.is_active_owner()`, `public.is_active_cutting_master()` — all wrap comparisons in `COALESCE(..., false)` so missing/inactive profiles return **`false`**, never `NULL` (fixes the PL/pgSQL 3-valued logic bug F-08).
   - `public.guard_profile_sensitive_fields()` — blocks changes to `id`, `created_by`, `created_at`; blocks non-Admin/direct client edits to `role`, `is_active`, and `mobile_number` (using `COALESCE(public.is_active_admin(), false)`); blocks deactivating/demoting the **last active `ADMIN`**.
   - `public.validate_stock_ledger_reversal()` — `BEFORE INSERT` trigger verifying when `reversal_of_id IS NOT NULL`: not self-referencing, `reason` non-blank, original row exists and is not itself a reversal, matching `(program_id, program_color_id, fabric_type, location, component)`, exact negated `(-delta_meter, -delta_pcs)`.

### RLS Policies & Explicit Grants (Deny by Default)
10. **Privileges & RLS:**
    - `REVOKE ALL` from `PUBLIC` and `anon` on all Phase 1 tables, `v_stock_balances`, and `SECURITY DEFINER` helper functions.
    - `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` from `authenticated` on `audit_logs`, `stock_ledger`, `v_stock_balances`; `REVOKE INSERT, DELETE, TRUNCATE` from `authenticated` on `profiles` (and column-limit `UPDATE` on `profiles`).
    - Explicit `GRANT SELECT` to `authenticated` on RLS-protected objects (so policies decide visibility cleanly).
    - Explicit `GRANT EXECUTE` on RLS helper functions only to `authenticated` (or place helpers in a private non-exposed schema such as `app_private`).
    - `profiles`: `SELECT` own row or active `ADMIN`; `UPDATE` active `ADMIN` only (sensitive fields guarded by trigger; `mobile_number` synced with Auth via Edge Function); no client `INSERT` or `DELETE`.
    - `audit_logs`: `SELECT` **active `ADMIN` only** by default (least privilege; `OWNER` curated history view deferred until exact fields are approved; `CUTTING_MASTER` denied). Zero client `INSERT`/`UPDATE`/`DELETE`.
    - `stock_ledger`: `SELECT` **active `ADMIN` only** by default (least privilege; `OWNER` & `CUTTING_MASTER` get scoped read views in later phases). Zero client `INSERT`/`UPDATE`/`DELETE` (writes happen only through transactional `ADMIN` RPCs).

---

## 3. Security & Integrity Decisions Applied
- **Immutability:** Row-level `UPDATE`/`DELETE` **and** statement-level `TRUNCATE` triggers + revoked privileges on `audit_logs` and `stock_ledger`.
- **Single-Admin bootstrap & no public signup:** Partial unique index prevents multiple `created_by IS NULL` rows; public signup disabled in Supabase Auth; Admin account creation strictly via protected server-side/Edge Function checking live `profiles` (`role = 'ADMIN' AND is_active = true`).
- **No self-escalation / lockout:** Users cannot change their own `role`, `mobile_number`, or `is_active`; last active `ADMIN` cannot be deactivated or demoted; `id`, `created_by`, `created_at` are immutable.
- **No duplicate reversals:** Partial `UNIQUE` index on `reversal_of_id` + reversal validation trigger.
- **No `pgcrypto` in `public`:** Uses built-in PostgreSQL `gen_random_uuid()`.
- **No `service_role` in frontend:** All privileged account operations stay server-side.
- **SQLite untouched:** Existing `data/kurti_factory.db*` preserved unchanged; zero data migrated.
- **No future table references:** All FKs referencing Phase 2+ tables (`programs`, `program_colors`) are deferred cleanly to Phase 2 migrations using composite FKs `(program_id, program_color_id) → program_colors(program_id, id) ON DELETE RESTRICT`.

---

## 4. Unresolved Issues to Confirm Before Writing the Migration SQL
1. **Migration directory approval:** Approve creating `supabase/migrations/` (standard Supabase CLI path) and generating the first numbered migration file there.
2. **Ledger companion tables (F-02 & F-07) vs. strict 10-object scope:**
   - **Option A (recommended for DB-enforced safety):** Add two minimal Phase 1 foundation helper tables alongside `stock_ledger`:
     - `public.ledger_transactions` (holds `idempotency_key UNIQUE`, `payload_hash`, grouping multi-leg transfers such as `-X PENDING_STOCK` / `+X GODOWN` under one atomic `transaction_id`).
     - `public.stock_balances` (maintained transactionally with `UNIQUE NULLS NOT DISTINCT` and `CHECK (balance_meter >= 0 AND balance_pcs >= 0)` so negative stock is physically impossible at DB level and concurrent updates serialize safely without `FOR UPDATE` on `SUM()`).
   - **Option B (strict 10 items only):** Keep only `stock_ledger` + `v_stock_balances` in Phase 1 and enforce locking (`pg_advisory_xact_lock`) & multi-leg checks inside Phase 3+ RPCs (note: leaves single-row `idempotency_key` limitation on 2-leg transfers to address before Phase 3).
3. **`OWNER` read visibility (F-03):** Confirm keeping `audit_logs` and raw `stock_ledger` `ADMIN`-only in Phase 1, exposing curated production views to `OWNER` in later phases.
4. **Helper schema location:** Keep RLS helper functions in `public` (with `REVOKE EXECUTE FROM PUBLIC, anon`) vs. a private non-exposed schema (`app_private`).
5. **Unchanged later-phase Open Decisions:** Coral + Mal Chanderi PCS-sharing rule; `program_no` vs. `design_no`; Party/Supplier/Vendor masters vs. free text; extra fabric issue vs. balance rule; `Ghodi Bhari` & `Astar` applicability; Owner request lifecycle; Recycle Bin eligible entities & retention period; offline conflict resolution; Dashboard/Report columns.

---

## 5. Exact Steps Required Before Applying the Migration to Supabase
1. Approve the migration folder (`supabase/migrations/`) and confirm Options #2–#4 above.
2. Generate and review the numbered migration file (`supabase/migrations/<timestamp>_phase1_foundation.sql`).
3. Verify Supabase project version is **PostgreSQL 15+** (required for `security_invoker = true` and `NULLS NOT DISTINCT`).
4. In **Supabase Dashboard → Authentication**:
   - Disable **public signups** (`Enable sign ups = OFF`).
   - Confirm mobile/phone auth + SMS/OTP provider is configured for **mobile OTP password reset**.
5. Confirm migration execution role is `postgres` (with `BYPASSRLS`) so `SECURITY DEFINER` helpers do not recurse on `public.profiles`.
6. Test the migration first on an **isolated/branch/local** Supabase database and run permission boundary checks across `anon`, `ADMIN`, `OWNER`, `CUTTING_MASTER`, inactive profile, and missing profile.
7. Seed **only** the single initial bootstrap `ADMIN` account via a protected one-time server/CLI script (never committed, never in frontend code).
8. Apply to the target Supabase project only after verification and explicit approval.
