# Security & Database Integrity Review — `Docs/database-schema-proposal.sql`

**Scope:** Focused review of [Docs/database-schema-proposal.sql](file:///d:/project/Kurti_Factory/Docs/database-schema-proposal.sql) against [Docs/architecture.md](file:///d:/project/Kurti_Factory/Docs/architecture.md), [Docs/rules.md](file:///d:/project/Kurti_Factory/Docs/rules.md), and [Docs/PRD.md](file:///d:/project/Kurti_Factory/Docs/PRD.md).  
**Status:** Review only — no SQL executed, no schema edited, no migrations created, no code/packages modified.

---

## Summary Table

| ID | Area | Severity | Blocks Migration? |
| --- | --- | --- | --- |
| F-01 | Cross-Program `program_color_id` / `program_id` mismatch | **Critical** | **Yes** (before Phase 2+ FKs; define pattern now) |
| F-02 | `PENDING_STOCK` transfer pairing, `idempotency_key` & fabric-type casing | **High** | **Yes** (Phase 1 ledger design) |
| F-03 | `OWNER` overly broad read access to `audit_logs` & raw `stock_ledger` | **Medium** | **Yes** (Phase 1 RLS least-privilege) |
| F-04 | Profile sensitive fields unguarded, E.164 format, Admin lockout & Auth phone sync | **High** | **Yes** (Phase 1) |
| F-05 | Admin bootstrap uniqueness, Auth signup disablement & partial-create orphans | **High** | **Yes** (Phase 1) |
| F-06 | Duplicate reversals, unvalidated reversal rows & `TRUNCATE` bypass on immutable tables | **Critical** | **Yes** (Phase 1) |
| F-07 | Non-negative stock race conditions & invalid `FOR UPDATE` on `SUM()` | **Critical** | **Yes** (design before Phase 3; establish in Phase 1) |
| F-08 | `is_*()` returning `NULL` (3-valued logic bypass), mutable `search_path`, missing `REVOKE`/`GRANT` | **High** | **Yes** (Phase 1) |
| F-09 | Fresh Supabase PostgreSQL compatibility & blueprint integrity checks | **Medium** | **Partial** (`pgcrypto`, `COALESCE`, explicit grants block Phase 1; blueprint checks block Phases 2–5) |

---

## Detailed Findings

### F-01 — Cross-Program `program_color_id` ↔ `program_id` Mismatch
- **Severity:** **Critical**
- **Affected SQL:**
  - `public.stock_ledger` (L268–279, L297–301)
  - Blueprints: `color_size_quantities` (L520–528), `fabric_bill_lines` (L555–572), `process_issues` (L580–601), `color_component_meters` (L609–617), `neck_khatli_pcs_issues` (L619–632), `cutting_issues` (L667–679)
- **Why it is a risk:**
  - Separate single-column foreign keys (`program_id → programs(id)` and `program_color_id → program_colors(id)`) allow inserting `(program_id = Program A, program_color_id = Color from Program B)`.
  - In `color_size_quantities`, `program_color_id` and `size_group_id` can belong to two different Programs.
  - PostgreSQL composite foreign keys default to `MATCH SIMPLE`: if `program_color_id` is `NULL` while `program_id` is non-`NULL` (currently allowed by `stock_ledger_pending_vs_assigned` L297–301 for `location <> 'PENDING_STOCK'`), the composite FK check is skipped.
  - This directly violates the core rule: **never mix stock between Programs**, even with the same base Design Number.
- **Recommended correction:**
  1. Add `UNIQUE (program_id, id)` on `public.program_colors` and `public.program_size_groups` (Phase 2).
  2. Replace separate FKs with composite FKs `FOREIGN KEY (program_id, program_color_id) REFERENCES public.program_colors (program_id, id) ON DELETE RESTRICT` on `stock_ledger` (deferred in Phase 2), `fabric_bill_lines`, `process_issues`, `neck_khatli_pcs_issues`, `cutting_issues`, and `color_component_meters` (add `program_id` there too).
  3. On `color_size_quantities`, add `program_id` and composite FKs to both `program_colors (program_id, id)` and `program_size_groups (program_id, id)`.
  4. On `stock_ledger`, either require `program_color_id IS NOT NULL` for all Color-level locations (`GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `CUTTING`) or use `MATCH FULL` with explicit handling for Program-level `PRODUCTION` handoff rows (confirm in Phase 6).
- **Blocks migration?** **Yes** — lock this FK constraint pattern before Phase 1 ledger finalization and Phase 2+ migrations.

---

### F-02 — `PENDING_STOCK` → Assigned Program Transfer Integrity
- **Severity:** **High**
- **Affected SQL:**
  - `public.stock_ledger` (L276–312)
  - `public.v_stock_balances` (L340–351)
  - Blueprint `public.fabric_bill_lines` (L555–572)
- **Why it is a risk:**
  1. **No paired-leg / transaction linkage:** Nothing binds the outbound `-X` row from `PENDING_STOCK` to the inbound `+X` row into `GODOWN`. A partial write or buggy RPC can duplicate stock (credit without debit) or lose stock (debit without credit).
  2. **Single-row `idempotency_key` breaks multi-leg transfers:** `uq_stock_ledger_idempotency_key` (L310–312) enforces uniqueness on **one ledger row**. An atomic transfer inserts **two** rows (`-X` and `+X`), so both rows cannot share the client's `idempotency_key`. Developers may omit the key on the second leg, breaking retry/offline deduplication.
  3. **`fabric_bill_lines` lacks paired-null check & casing normalization:** `program_id` and `program_color_id` are independently nullable (allowing half-assigned rows). `fabric_type` (`text`) has no canonical normalization, so `'Coral'`, `'coral'`, and `'Coral '` silently split stock into separate buckets in `v_stock_balances`.
  4. *(Open Decision check)* Blueprint `fabric_bill_lines` holds only a single `program_id`/`program_color_id` pair; if one Pending Stock line may ever be split across multiple Programs/Colors, a separate allocation table or ledger-only assignment model is needed (do not assume yet).
- **Recommended correction:**
  1. Introduce a `public.ledger_transactions` header table (one row per atomic business movement, holding `idempotency_key UNIQUE`, optional `request_hash`, `movement_type`, `reason`, `created_by`, `created_at`) and add `transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT` to `public.stock_ledger`.
  2. Validate inside transfer RPCs that paired `PENDING_STOCK → GODOWN` transfers sum to `0` for `delta_meter` and `delta_pcs` within the same `transaction_id` and same normalized `fabric_type` (optionally backed by a deferred constraint trigger).
  3. Store/index normalized `fabric_type` (e.g., trimmed lowercase key column or `citext`/generated `fabric_type_key`) so `'Coral'` and `'coral '` never split balances.
  4. On `fabric_bill_lines`, add `CHECK ((program_id IS NULL) = (program_color_id IS NULL))` plus the composite FK from F-01.
- **Blocks migration?** **Yes** — `ledger_transactions` (or `transaction_id` + `idempotency_key` placement) belongs in Phase 1 before any stock RPCs depend on `stock_ledger`.

---

### F-03 — `OWNER` Overly Broad Access to `audit_logs` & Raw `stock_ledger`
- **Severity:** **Medium**
- **Affected SQL:**
  - `audit_logs_select_admin_owner` (L390–397)
  - `stock_ledger_select_admin_owner` (L407–414)
  - `public.v_stock_balances` (L340–351)
  - `profiles_select_own_or_admin` (L368–375)
- **Why it is a risk:**
  - [Docs/PRD.md](file:///d:/project/Kurti_Factory/Docs/PRD.md#L10) grants `OWNER` "View Only access across **authorized** records" plus creating Order/Job Card requests — it does **not** justify giving `OWNER` raw access to **all** system/security audit entries.
  - Raw `audit_logs` can contain Admin account-management events, `mobile_number` / role changes inside `old_value`/`new_value` JSONB, and Recycle Bin permanent-delete metadata.
  - Raw `stock_ledger` exposes internal `idempotency_key`, raw UUIDs (`created_by`, `reversal_of_id`), and low-level system records beyond standard read-only production visibility.
  - Also, `profiles_select_own_or_admin` blocks `OWNER` from reading other users' names, so displaying `created_by`/`user_id` directly shows opaque UUIDs unless mediated via a restricted view.
- **Recommended correction:**
  - Restrict direct `SELECT` on `public.audit_logs` and `public.stock_ledger` to **`ADMIN` only** by default (minimum required permissions).
  - Expose `OWNER` read-only access via curated **views** (excluding `idempotency_key`, sensitive auth/profile `old_value`/`new_value` payloads, and internal metadata), filtered only to approved production entities (`programs`, `program_requests`, balances, and production/stock movement summaries).
  - Decide explicitly whether `OWNER` requires viewing production history records (and with or without actor display names).
- **Blocks migration?** **Yes** — tighten Phase 1 RLS to least privilege before deployment; widen later only via justified views/policies.

---

### F-04 — Profile Security: Unguarded Sensitive Fields, Format Drift & Admin Lockout
- **Severity:** **High**
- **Affected SQL:**
  - `public.profiles` (L115–136)
  - `public.guard_profile_sensitive_fields()` (L140–154)
  - `profiles_update_admin_only` (L379–384)
- **Why it is a risk:**
  1. **Unguarded columns:** `guard_profile_sensitive_fields()` only checks `role` and `is_active` (L145). It does **not** protect `id`, `mobile_number`, `created_by`, or `created_at`. If any future policy lets users edit their own profile name, they could tamper with `mobile_number` or ownership/timestamp fields.
  2. **Self-lockout / last-Admin removal:** Nothing stops the only active `ADMIN` from setting their own `is_active = false` or changing their `role` to `OWNER`, permanently locking out user management and approvals.
  3. **`mobile_number` normalization & Auth drift:** `CHECK (btrim(mobile_number) <> '')` (L125) allows duplicate representations (`9876543210`, `09876543210`, `+919876543210`). Updating `profiles.mobile_number` directly from client does **not** update `auth.users.phone`, breaking mobile OTP password reset integrity.
  4. **Role check fragility:** `current_setting('role', true) = 'authenticated'` (L146) should be paired with strict column privileges and `COALESCE(public.is_active_admin(), false)` (see F-08).
- **Recommended correction:**
  1. Enforce immutable columns in trigger (`id`, `created_by`, `created_at` never changeable) and restrict `UPDATE` of `mobile_number`, `role`, and `is_active` to server-side Admin Edge Function (or `service_role`) — keeping `profiles.mobile_number` synchronized with `auth.users.phone`.
  2. Enforce canonical E.164 format CHECK on `mobile_number` (e.g., `mobile_number ~ '^\+[1-9][0-9]{7,14}$'`).
  3. Add trigger guard preventing deactivation/demotion of the **last active `ADMIN`** (count remaining active `ADMIN` rows under lock).
  4. Restrict `UPDATE` column grants on `public.profiles` for `authenticated` explicitly (e.g., never grant `UPDATE` on `id`, `created_by`, `created_at`).
- **Blocks migration?** **Yes** — Phase 1 security blocker.

---

### F-05 — Admin Account Creation & Bootstrap Security
- **Severity:** **High**
- **Affected SQL:**
  - `public.profiles` (L111–121, L377)
  - `public.audit_logs` (L232)
- **Why it is a risk:**
  1. **Unconstrained bootstrap `NULL`:** `created_by` is nullable "only for bootstrap first Admin", yet nothing prevents inserting multiple `ADMIN` profiles with `created_by IS NULL` via privileged paths or accidental re-seeding.
  2. **Public signup risk outside SQL:** Comment L114 states public signup must be disabled, which is a Supabase Auth config setting (not enforced by PostgreSQL). If left enabled, public callers could still create `auth.users` rows and trigger OTP/SMS traffic even with `profiles` locked down.
  3. **Partial-create orphans & stale JWTs:** Creating `auth.users` and `public.profiles` in two calls without compensation leaves orphan auth rows. Also, Edge Functions must query live `public.profiles` (`role = 'ADMIN' AND is_active = true`) rather than trusting cached JWT claims, because JWTs remain valid until expiry after deactivation.
- **Recommended correction:**
  1. Add partial unique index: `CREATE UNIQUE INDEX uq_profiles_single_bootstrap ON public.profiles ((true)) WHERE created_by IS NULL;` so only one bootstrap Admin row can ever exist.
  2. Require Phase 1 deployment checklist to verify `enable_signup = false` in Supabase Auth AND confirm automated test proves public signup is rejected.
  3. In the Admin-only Edge Function: verify caller JWT → query live `public.profiles` (`role = 'ADMIN' AND is_active = true`) → create Auth user → insert `profiles` + `audit_logs` → delete Auth user on profile-insert failure (compensation).
  4. Add explicit note that first bootstrap Admin is created once via controlled server/CLI script (never exposed via public HTTP route or frontend code, never committing credentials).
- **Blocks migration?** **Yes** — add the single-bootstrap constraint and Edge Function contract before Phase 1 Auth rollout.

---

### F-06 — Immutable Ledger Reversal Rules & `TRUNCATE` Bypass
- **Severity:** **Critical**
- **Affected SQL:**
  - `public.prevent_immutable_mutation()` (L98–106)
  - `public.stock_ledger` (L288, L322–324, L329–332)
  - `public.audit_logs` (L244–247)
- **Why it is a risk:**
  1. **Duplicate reversals allowed:** `idx_stock_ledger_reversal` (L322–324) is **not `UNIQUE`**. Concurrent calls or retries can reverse the exact same `stock_ledger` row multiple times, corrupting stock balances.
  2. **Unvalidated reversal rows:** Nothing prevents a reversal row from:
     - Pointing to itself (`reversal_of_id = id`).
     - Having a `NULL` or blank `reason` (violating audit rules).
     - Referencing a different `(program_id, program_color_id, fabric_type, location, component)` than the original row.
     - Having the wrong sign or magnitude instead of exact negation `(-delta_meter, -delta_pcs)`.
     - Chaining reversals of reversals ambiguously.
  3. **`TRUNCATE` bypasses `BEFORE UPDATE OR DELETE`!** Both `trg_stock_ledger_immutable` and `trg_audit_logs_immutable` are `FOR EACH ROW` triggers; PostgreSQL `TRUNCATE` does **not** fire row-level triggers!
- **Recommended correction:**
  1. Replace `idx_stock_ledger_reversal` with a **partial UNIQUE index**:
     ```sql
     CREATE UNIQUE INDEX uq_stock_ledger_reversal_of_id
       ON public.stock_ledger (reversal_of_id)
       WHERE reversal_of_id IS NOT NULL;
     ```
  2. Add `CHECK (reversal_of_id IS NULL OR reversal_of_id <> id)` and `CHECK (reversal_of_id IS NULL OR (reason IS NOT NULL AND btrim(reason) <> ''))`.
  3. Add a `BEFORE INSERT` validation trigger (or strict reversal-only RPC check) verifying that when `reversal_of_id IS NOT NULL`: original row exists, original row itself is not a reversal (`orig.reversal_of_id IS NULL`), `(program_id, program_color_id, fabric_type, location, component)` all match (`IS NOT DISTINCT FROM`), and `delta_meter = -orig.delta_meter` and `delta_pcs = -orig.delta_pcs`.
  4. Add `BEFORE TRUNCATE` statement-level triggers (`FOR EACH STATEMENT`) calling `prevent_immutable_mutation()` on both `public.stock_ledger` and `public.audit_logs`, and explicitly `REVOKE TRUNCATE` from `PUBLIC`, `anon`, and `authenticated`.
- **Blocks migration?** **Yes** — Phase 1 ledger-integrity blocker.

---

### F-07 — Non-Negative Stock Enforcement & Locking / Concurrency
- **Severity:** **Critical**
- **Affected SQL:**
  - `public.stock_ledger` (L264–266, L276–307)
  - `public.v_stock_balances` (L340–351)
- **Why it is a risk:**
  1. **TOCTOU race condition:** Without deterministic row locking, two concurrent outward mutations (e.g., online Admin + offline sync replay, or double submit) can both read `balance = 100m`, both validate `100 - 80 >= 0`, and both insert `-80m`, yielding `-60m`.
  2. **Invalid lock pattern:** PostgreSQL **forbids** `SELECT SUM(...) ... FOR UPDATE`. Locking existing ledger rows also fails when the bucket is empty or misses concurrent `INSERT`s.
  3. **No DB-enforced non-negative invariant:** Relying solely on a comment saying "RPCs must check" leaves the table defenseless if any future RPC misses a lock.
  4. **Extra-issue policy still open:** Per [Docs/PRD.md](file:///d:/project/Kurti_Factory/Docs/PRD.md) Open Decision #4, issuing above available balance must be decided before Phase 3/4 (do not invent an override rule; default to enforcing `>= 0`).
  5. **Idempotency payload conflict:** `idempotency_key` alone doesn't detect a reused key submitted with a *different* payload.
- **Recommended correction:**
  1. Preferred atomic pattern (define before Phase 3 stock RPCs, optionally scaffold in Phase 1): maintain a companion `public.stock_balances` table updated **only** inside the same DB trigger/RPC that appends to `public.stock_ledger`, with:
     - `UNIQUE NULLS NOT DISTINCT (program_id, program_color_id, fabric_type_key, location)` *(PostgreSQL 15+)*
     - `CHECK (balance_meter >= 0 AND balance_pcs >= 0)`
     This makes negative stock **physically impossible** at the database level and serializes concurrent updates per bucket automatically via row lock (`INSERT ... ON CONFLICT ... DO UPDATE`).
  2. Alternatively (if keeping ledger-only without `stock_balances`), acquire `pg_advisory_xact_lock(hashtextextended(bucket_key, 0))` in sorted lock order inside every mutation RPC before checking `SUM()`.
  3. Keep `stock_balances` (if added) strictly read-only for clients (`REVOKE INSERT/UPDATE/DELETE` from `anon`/`authenticated`).
  4. Store `payload_hash` alongside `idempotency_key` in `ledger_transactions` (see F-02) to detect accidental key reuse with mismatched payloads.
- **Blocks migration?** **Yes** — architecture decision needed before finalizing Phase 1 ledger foundation / Phase 3 stock RPCs.

---

### F-08 — RLS, `SECURITY DEFINER`, `search_path`, Grants & Three-Valued Logic Bypass
- **Severity:** **High**
- **Affected SQL:**
  - `handle_updated_at()` (L87–95)
  - `prevent_immutable_mutation()` (L98–106)
  - `guard_profile_sensitive_fields()` (L140–154)
  - `current_user_role()` & `is_*()` helpers (L160–212)
  - `REVOKE` / RLS block (L356–420)
- **Why it is a risk:**
  1. **REAL PL/pgSQL 3-valued logic bug (L147, L191, L201, L211):**
     - When `auth.uid()` is missing or `is_active = false`, `current_user_role()` returns `NULL`.
     - `SELECT NULL = 'ADMIN'::public.app_role` returns **`NULL`** (NOT `false`!).
     - In `guard_profile_sensitive_fields()` L147: `IF NOT public.is_active_admin() THEN RAISE EXCEPTION ...` — **`NOT NULL` evaluates to `NULL` (falsy in PL/pgSQL `IF`), silently skipping the `RAISE EXCEPTION`!** (Masked today by RLS on `profiles`, but a real bypass inside the trigger itself.)
  2. **Mutable `search_path` on 3 trigger functions:** `handle_updated_at()` (L87), `prevent_immutable_mutation()` (L98), and `guard_profile_sensitive_fields()` (L140) omit `SET search_path = ''` (flagged by Supabase Security Advisor).
  3. **Default `EXECUTE` privilege to `PUBLIC`:** PostgreSQL grants `EXECUTE` on new functions to `PUBLIC` by default. Helper functions (`current_user_role`, `is_active_admin`, etc.) are callable by `anon` via `/rest/v1/rpc/...` unless revoked.
  4. **Missing `REVOKE` from `PUBLIC` and write `REVOKE` from `authenticated`:** Lines 357–360 only revoke from `anon`. Default Supabase grants may give `authenticated` table-level `INSERT, UPDATE, DELETE, TRUNCATE` (and `TRUNCATE` ignores RLS completely!).
  5. **Function ownership / RLS recursion dependency:** `current_user_role()` avoids infinite recursion on `public.profiles` **only** if owned by a role with `BYPASSRLS` (e.g., `postgres` on Supabase). If applied under a non-`BYPASSRLS` role, `profiles` queries recurse infinitely.
  6. **Explicit `GRANT SELECT` missing for `authenticated`:** If default privileges are hardened/stripped in a Supabase project, `authenticated` needs explicit `GRANT SELECT` on authorized tables/views (plus `GRANT EXECUTE` on RLS helper functions used in policies).
- **Recommended correction:**
  1. Wrap comparisons in `COALESCE(..., false)` inside `is_active_admin()`, `is_active_owner()`, `is_active_cutting_master()`, and in `guard_profile_sensitive_fields()`: `IF NOT COALESCE(public.is_active_admin(), false) THEN RAISE EXCEPTION ...`.
  2. Add `SET search_path = ''` to `handle_updated_at()`, `prevent_immutable_mutation()`, and `guard_profile_sensitive_fields()` (and schema-qualify all references).
  3. Explicitly run:
     ```sql
     REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
     REVOKE ALL ON FUNCTION public.is_authenticated_active() FROM PUBLIC, anon;
     REVOKE ALL ON FUNCTION public.is_active_admin() FROM PUBLIC, anon;
     REVOKE ALL ON FUNCTION public.is_active_owner() FROM PUBLIC, anon;
     REVOKE ALL ON FUNCTION public.is_active_cutting_master() FROM PUBLIC, anon;
     GRANT EXECUTE ON FUNCTION public.current_user_role(),
       public.is_authenticated_active(),
       public.is_active_admin(),
       public.is_active_owner(),
       public.is_active_cutting_master() TO authenticated;
     ```
     *(Or keep helper functions in a private non-exposed schema such as `app_private` so PostgREST never exposes them as `/rpc/*` endpoints!)*
  4. Explicitly `REVOKE ALL` from `PUBLIC, anon` and `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` from `authenticated` on `audit_logs`, `stock_ledger`, `v_stock_balances` (and `INSERT, DELETE, TRUNCATE` on `profiles`); grant only minimum `SELECT` (and column-limited `UPDATE` on `profiles` if needed).
  5. Confirm migration owner is `postgres` (with `BYPASSRLS`) and test RLS policies directly as `anon` and `authenticated` JWTs for all 3 roles + an inactive profile + missing profile.
- **Blocks migration?** **Yes** — Phase 1 security blocker.

---

### F-09 — Fresh Supabase PostgreSQL Compatibility & Blueprint Checks
- **Severity:** **Medium**
- **Affected SQL:**
  - L43 (`pgcrypto`), L140–217 (definition order), L340–341 (`security_invoker`), L357–360 (explicit grants), L555–617 (commented blueprints)
- **Findings:**
  1. **`CREATE EXTENSION IF NOT EXISTS pgcrypto;` (L43):** On fresh Supabase projects, `pgcrypto` lives in the `extensions` schema. `gen_random_uuid()` is built into PostgreSQL 13+ core — this line is unnecessary and can create/expect `pgcrypto` in `public`. Remove it or specify `WITH SCHEMA extensions` only if cryptographic functions beyond `gen_random_uuid()` are ever needed.
  2. **Function definition order (L140 vs. L184):** `guard_profile_sensitive_fields()` references `public.is_active_admin()` before L184. PostgreSQL accepts this at `CREATE FUNCTION` time, but `plpgsql_check` / linters flag forward references. Define helper functions first.
  3. **`WITH (security_invoker = true)` (L341):** Requires PostgreSQL 15+ (supported on fresh Supabase PG 15/17; would fail on PG 14 or older). Document PG 15+ requirement.
  4. **Non-idempotent DDL:** Bare `CREATE TYPE` / `CREATE TABLE` / `CREATE POLICY` statements will fail if re-run directly in SQL Editor. Apply strictly via versioned Supabase migration files (one-time per migration), never re-running raw proposal scripts.
  5. **`auth.users` FK with `ON DELETE RESTRICT` (L116):** Valid on Supabase `postgres` role; note that deleting a user from the Supabase Auth Dashboard will intentionally fail if a `profiles` row exists (deactivate via `is_active = false` + ban user in Auth instead).
  6. **Commented blueprint gaps (must fix before Phases 2–5):**
     - `fabric_bill_lines` (L561–562): add `CHECK (cardinality(meter_lines) > 0)` and validate all elements `> 0` and sum equals `total_meter` server-side.
     - `process_issues` (L587–592): uncomment `CHECK (component <> 'DUPATTA' OR process_type = 'EMBROIDERY')` and add `CHECK (return_date IS NULL OR return_date >= issue_date)`.
     - `program_requests` ↔ `programs` (L466, L482): avoid circular FK maintenance issues; enforce `UNIQUE (source_request_id)` on `programs` (where not null) so one Owner request cannot be approved twice into duplicate Programs!
     - `program_size_groups.sizes` (L513): add `CHECK (cardinality(sizes) > 0)`.
     - `color_size_quantities` (L524): validate `size_name` belongs to the referenced `program_size_groups.sizes` inside the save RPC (or normalize size rows into a child table for FK integrity).
     - `production_handoffs` (L650–658): keep partial vs. single handoff per Program as an explicit Phase 6 check before finalizing `UNIQUE (program_id)`.
- **Blocks migration?** **Partial** — fix `pgcrypto`, `COALESCE`, explicit grants, and definition order before Phase 1 migration; fix blueprint checks before their respective Phases 2–5 migrations.

---

## Non-Blocked Open Decisions Confirmed Unchanged
Per approved documentation, this review does **not** invent answers to:
- Coral + Mal Chanderi PCS-sharing rule
- Distinct `program_no` vs. `design_no`
- Party / Supplier / Vendor as free text vs. master tables (and vendor mandatory flag)
- Extra fabric issue vs. available stock balance rule
- `Ghodi Bhari` & `Astar` applicability
- Owner request edit/cancel/reject lifecycle
- Recycle Bin eligible record list & configurable retention period
- Offline conflict resolution policy
- Dashboard widgets & Report columns/exports
- Exact `OWNER` visibility into production history & actor names (see F-03)
- Whether a single `PENDING_STOCK` bill line can be split across multiple Programs/Colors (see F-02)
- Single vs. multiple `production_handoffs` per Program (see F-09)

---

**Stopping here and waiting for your approval before updating `Docs/database-schema-proposal.sql` or creating any Phase 1 migration.**
