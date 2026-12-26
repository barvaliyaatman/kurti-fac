# Final Static Re-Validation — `Docs/database-schema-proposal.sql`

**Phase:** Phase 1 — Task 4C (Final Database Schema Re-Validation)  
**Target reviewed:** [Docs/database-schema-proposal.sql](file:///d:/project/Kurti_Factory/Docs/database-schema-proposal.sql) (1,154 lines)  
**Cross-checked against:** [Docs/database-schema-security-review.md](file:///d:/project/Kurti_Factory/Docs/database-schema-security-review.md), [Docs/rules.md](file:///d:/project/Kurti_Factory/Docs/rules.md)  
**Verification type:** Static validation (Task 4C) + **Live Supabase Cloud Migration & Read-Only Verification (Task 6B)** — `Docs/database-schema-proposal.sql` was not modified.

---

## Overall Verdict

**PHASE 1 FOUNDATION MIGRATION APPLIED SUCCESSFULLY ON SUPABASE CLOUD (`bavjqbckftydjpxsemdt`, PostgreSQL 17.12).**

- Static validation: **10 PASS**, **2 WARNING** (V-06, V-11 — **kept as documented warnings**), **0 FAIL**.
- Cloud migration `20261226122531_phase1_foundation.sql`: **APPLIED** (exit code 0, zero SQL errors).
- Read-only live catalog, RLS, grant & `null`-UID helper verification: **ALL PASS**.
- Write/mutation runtime tests (actual inserts, reversals, concurrent transfers, last-`ADMIN` lockout): **NOT RUN** on live Cloud DB (no fake business records or test users were inserted).

---

## Re-Validation Summary (12 Objectives)

| # | Validation Objective | Status | Blocking? | Exact Lines / Objects |
| --- | --- | --- | --- | --- |
| V-01 | SQL syntax valid for PostgreSQL 15+ | **PASS** | No | Section A (L79–885) |
| V-02 | Functions & triggers created in correct dependency order | **PASS** | No | Sections A.1–A.10 (L83–784) |
| V-03 | Referenced schemas, tables, columns & functions exist before use | **PASS** | No | All of Section A |
| V-04 | Composite foreign keys & unique constraints consistent | **PASS** | No | A.8 (L420–475), Section B |
| V-05 | Stock ledger & balance triggers work correctly for `INSERT` | **PASS** | No | A.10b (L593–633), A.10d (L770–784) |
| V-06 | Transfer transactions locked, sealed & balanced at commit | **WARNING** *(PASS with documented limitations)* | No | A.7 (L373), A.10c (L635–766) |
| V-07 | Reversal validation prevents invalid & duplicate reversals | **PASS** *(fixed)* | No | A.8 (L455–475), A.10a (L539–590) |
| V-08 | Stock balance locking prevents concurrent negative balances | **PASS** | No | A.9 (L492–534), A.10b (L593–633) |
| V-09 | RLS policies & grants follow deny-by-default security | **PASS** | No | A.11 (L786–885) |
| V-10 | `SECURITY DEFINER` functions safe (`search_path`, grants, `COALESCE`) | **PASS** | No | A.2, A.4, A.5, A.10, A.11 |
| V-11 | Auth/Profile guard (`current_user`), bootstrap & trusted RPC rules | **WARNING** *(PASS with documented assumptions)* | No | Header (L17–44), A.3, A.5 (L250–318) |
| V-12 | Applicable cleanly to a fresh Supabase PostgreSQL 15+ project | **PASS** *(static; runtime test pending)* | No | Full Section A |

---

## Detailed Re-Validation Findings

### V-01 — PostgreSQL 15+ SQL Syntax — **PASS**
- **SQL Section:** Section A (L79–885)
- **Verified:** `CREATE SCHEMA IF NOT EXISTS app_private`, 4 enums, generated stored column `lower(btrim(fabric_type))`, `xid8` + `pg_catalog.pg_current_xact_id()`, partial unique indexes, `UNIQUE NULLS NOT DISTINCT` (PG 15+), `ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket`, `CREATE CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED`, `WITH (security_invoker = true)` (PG 15+), `BEFORE TRUNCATE ... FOR EACH STATEMENT`, `gen_random_uuid()` (PG 13+; no `pgcrypto` in `public`), `current_user`, and `GREATEST(...)`.

### V-02 — Function & Trigger Creation Order — **PASS**
- **SQL Section:** Sections A.1–A.10 (L83–784)
- **Verified:** Zero forward references. `public.profiles` is created before `LANGUAGE sql` role helpers; `app_private.is_active_admin()` is defined before `guard_profile_sensitive_fields()`; `app_private.guard_stock_ledger_txn_open()` is defined before `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private` (A.11a). On `public.stock_ledger` `BEFORE INSERT`, `trg_stock_ledger_guard_txn_open` runs alphabetically **before** `trg_stock_ledger_validate_reversal`, ensuring `ledger_transactions` is locked first.

### V-03 — Object Existence Before Use — **PASS**
- **SQL Section:** Section A (all active SQL)
- **Verified:** All references (`auth.users`, `auth.uid()`, `pg_catalog.*`, `app_private.*`, `public.*`) exist prior to reference. Future Phase 2–7 tables (`programs`, `program_colors`, etc.) appear only in commented Section B blueprints and deferred FK comments.

### V-04 — Composite Foreign Keys & Unique Constraints — **PASS**
- **SQL Section:** Section A.8 (L425–475), Section B
- **Verified:** `stock_ledger_location_scope` forces `PENDING_STOCK` to have both `program_id` and `program_color_id` `NULL`, Color-level locations (`GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `CUTTING`) to have both `NOT NULL`, and `PRODUCTION` to have `program_id NOT NULL`. Deferred Phase 2 composite FK `(program_id, program_color_id) → program_colors(program_id, id)` and all Phase 2–7 blueprints carry `UNIQUE (program_id, id)` and `ON DELETE RESTRICT`.

### V-05 — Stock Ledger & Balance Triggers on `INSERT` — **PASS**
- **SQL Section:** Section A.10b (L593–633), A.10d (L770–784)
- **Verified:** `trg_stock_ledger_apply_balance` runs **`AFTER INSERT`** (so `NEW.fabric_type_key` **is** populated), atomically upserting `public.stock_balances` via `ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket`. `component` is excluded from both `stock_balances` and `v_stock_balances` so Neck/Dupatta never duplicate physical stock buckets. `v_stock_balances` reads canonical `stock_ledger` for independent drift reconciliation.

### V-06 — Transfer Locking, Sealing & Balancing — **WARNING (Non-Blocking)**
- **SQL Section:** Section A.7 (`public.ledger_transactions.created_txid`, L373), Section A.10c (`app_private.guard_stock_ledger_txn_open`, L659–691; `app_private.check_transfer_transaction_balanced`, L697–766)
- **Verified fixes:**
  - `created_txid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id()` seals each transaction header to its creating 64-bit transaction ID (wraparound-proof).
  - `trg_stock_ledger_guard_txn_open` (`BEFORE INSERT`) locks `public.ledger_transactions` with `FOR UPDATE` and rejects any append to an already-committed header **before** touching `public.stock_balances`.
  - Consistent lock order enforced: **`ledger_transactions (FOR UPDATE)` → `stock_balances (row lock)`**.
  - Deferred `check_transfer_transaction_balanced()` re-locks the header (`FOR UPDATE`) on **both** `public.ledger_transactions` and `public.stock_ledger`, enforcing `v_leg_count >= 2`, `v_distinct_types = 1`, `v_sum_meter = 0`, and `v_sum_pcs = 0` at `COMMIT`.
- **Remaining limitations (documented, non-blocking for migration creation):**
  1. **Subtransaction limitation:** Inserting `ledger_transactions` in an outer transaction and `stock_ledger` inside a subsequent `SAVEPOINT` or PL/pgSQL `EXCEPTION` block produces a child `xid8` that differs from `created_txid` and will be rejected. Future RPCs must insert header + legs within the same transaction scope.
  2. **RPC-level check required:** Transfer RPCs must verify `source_location <> destination_location` (trigger checks zero-sum balance, not distinct locations) and must omit `created_txid` so `DEFAULT` populates it.
  3. **Runtime verification pending:** Deferred constraint trigger behavior and concurrent lock contention must be verified on an isolated PostgreSQL 15+ instance.

### V-07 — Reversal Validation & Duplicate Prevention — **PASS (Fixed)**
- **SQL Section:** Section A.8 (L455–475), Section A.10a (`app_private.validate_stock_ledger_reversal`, L539–590)
- **Verified fix:** Line 570 inside `BEFORE INSERT` trigger now compares:
  ```sql
  OR pg_catalog.lower(pg_catalog.btrim(NEW.fabric_type)) IS DISTINCT FROM v_orig.fabric_type_key
  ```
  It no longer reads `NEW.fabric_type_key` (which is `NULL` in `BEFORE INSERT`). All other checks remain intact: `uq_stock_ledger_reversal_of_id` partial `UNIQUE` index, `stock_ledger_no_self_reversal`, `stock_ledger_reversal_reason_req`, `FOR SHARE` existence lookup, no reversal-of-reversal, matching `program_id`/`program_color_id`/`location`/`component`, and exact negated `delta_meter`/`delta_pcs`.
- **Runtime note:** Test valid reversal, case-insensitive reversal (`'Coral'` reversing `'coral'`), duplicate reversal rejection, and reversal of an already-consumed receipt in an isolated DB.

### V-08 — Non-Negative Stock Balance Locking — **PASS**
- **SQL Section:** Section A.9 (L492–534), Section A.10b (L593–633)
- **Verified:** Zero `FOR UPDATE` on `SUM()`. Row-level locking via `INSERT ... ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO UPDATE` + `CHECK (balance_meter >= 0 AND balance_pcs >= 0)` prevents concurrent negative balances and rejects negative initial inserts into empty buckets. Zero client write grants on `public.stock_balances`.

### V-09 — RLS Policies & Grants (Deny by Default) — **PASS**
- **SQL Section:** Section A.11 (L786–885)
- **Verified:** Explicit `REVOKE ALL` from `PUBLIC, anon, authenticated` on `app_private`, all `app_private` functions, all 5 tables, and `v_stock_balances` (includes `TRUNCATE`). Row-level `UPDATE OR DELETE` **and** statement-level `BEFORE TRUNCATE` triggers guard `audit_logs`, `ledger_transactions`, and `stock_ledger`. Minimal `GRANT SELECT` + column-limited `UPDATE (full_name)` on `profiles` (`ADMIN`-only RLS). Raw `audit_logs`, `ledger_transactions`, `stock_ledger`, `stock_balances` are `ADMIN`-only by default; `OWNER` and `CUTTING_MASTER` have no unnecessary raw access in Phase 1.

### V-10 — `SECURITY DEFINER`, `search_path` & Privilege Escalation — **PASS**
- **SQL Section:** Sections A.2, A.4, A.5, A.10, A.11
- **Verified:** **12/12** functions explicitly set `SET search_path = ''` with schema-qualified identifiers. All 3 `is_active_*()` helpers wrap comparisons in `COALESCE(..., false)` (never return `NULL`). Helper functions live in private non-exposed `app_private`. Only the 5 RLS role helpers grant `EXECUTE` to `authenticated`; trigger functions (including `guard_stock_ledger_txn_open`) remain revoked from `PUBLIC, anon, authenticated`.

### V-11 — Profile Guard, Admin Bootstrap & Trusted Execution — **WARNING (Non-Blocking)**
- **SQL Section:** Header checklist (L17–44), Section A.3 (L151–183), Section A.5 (`app_private.guard_profile_sensitive_fields`, L250–318)
- **Verified fix:** Line 284 uses `current_user IN ('anon', 'authenticated')` instead of `current_setting('role', true) = 'authenticated'`. Direct PostgREST client calls remain blocked from altering `role`, `is_active`, or `mobile_number`, while trusted `SECURITY DEFINER` RPCs owned by `postgres` and `service_role` Edge Functions are not falsely blocked. `id`/`created_by`/`created_at` remain universally immutable; last-active-`ADMIN` advisory-locked lockout guard remains universal; `uq_profiles_single_bootstrap` + `profiles_bootstrap_is_admin` enforce a single bootstrap `ADMIN`.
- **Remaining assumptions/warnings (non-blocking for migration creation):**
  1. **Trusted RPC discipline:** Every future `SECURITY DEFINER` RPC updating `public.profiles` **must** verify `app_private.is_active_admin()`, declare `SET search_path = ''`, validate inputs, log to `audit_logs`, and revoke `EXECUTE` from `PUBLIC, anon`.
  2. **Non-SQL Supabase settings:** Public signup must be disabled (`enable_signup = false`), Phone/password provider enabled **with SMS delivery disabled** (**NO OTP — EVER**), Edge Functions must verify live `profiles` (`role = 'ADMIN' AND is_active = true`) + delete orphan `auth.users` on partial failure, migration must run as `postgres` (`BYPASSRLS`), and `app_private` must stay excluded from PostgREST exposed schemas.

### V-12 — Fresh Supabase PostgreSQL 15+ Applicability — **PASS (Static)**
- **Verified:** Compatible with a fresh Supabase PostgreSQL 15+ project executed once as `postgres` via a versioned migration file. No previously fixed finding (**F-01 through F-09**) was reintroduced.

---

## Static Validation vs. Runtime Testing

| Validation Layer | Status | Scope |
| --- | --- | --- |
| **Static SQL & security review** | **COMPLETE (PASS)** | Line-by-line review of syntax, order, constraints, triggers, RLS, grants, `search_path`, and F-01–F-09 / V-06 / V-07 / V-11 fixes. |
| **Runtime database testing** | **NOT YET RUN** | Applying the migration to an isolated PG 15+ / Supabase instance and testing actual inserts, reversals, concurrent transfers, negative-balance rejections, `TRUNCATE` blocks, RLS isolation across all 3 roles + inactive/missing profile, and last-`ADMIN` lockout guard. |

---

## Task 6B — Live Supabase Cloud Execution Results (`bavjqbckftydjpxsemdt`)

- **Migration file:** `supabase/migrations/20261226122531_phase1_foundation.sql` (exact UTF-8 copy of Section A lines 1–902; Section B excluded)
- **Migration registry:** `supabase_migrations.schema_migrations` recorded `{ version: "20261226122531", name: "phase1_foundation" }`
- **Execution status:** **SUCCEEDED** (exit code 0). *(Harmless local CLI post-push notice: `failed to cache migrations catalog` due to Docker Desktop not running.)*
- **Backup note:** Pre-migration manual backup was explicitly waived by the user after Task 6A verified the target database had 0 tables/views/enums/functions/triggers/policies/`auth.users`/migrations.

| Live Read-Only Check | Result | Details |
| --- | --- | --- |
| `app_private` schema | **PASS** | Exists; `anon` has `USAGE = false` |
| 4 enums (`public`) | **PASS** | `app_role`, `audit_action`, `stock_component`, `stock_location` with exact approved values |
| 5 tables + RLS enabled | **PASS** | `profiles`, `audit_logs`, `ledger_transactions`, `stock_ledger`, `stock_balances` — all `relrowsecurity = true` |
| 1 view (`security_invoker`) | **PASS** | `v_stock_balances` has `reloptions = ["security_invoker=true"]` |
| 12 functions (`app_private`) | **PASS** | All owned by `postgres`; **12/12** have `proconfig = ["search_path=\"\""]`; 9 `SECURITY DEFINER`, 3 invoker triggers |
| 13 triggers (`public`) | **PASS** | Row + `TRUNCATE` immutability on `audit_logs`, `ledger_transactions`, `stock_ledger`; `profiles` updated_at & guard; `stock_ledger` guard_txn_open, validate_reversal, apply_balance; both deferred transfer constraint triggers (`deferrable = true`, `initdeferred = true`) |
| 7 foreign keys | **PASS** | All `ON DELETE RESTRICT` |
| 18 CHECK / UNIQUE constraints | **PASS** | Incl. `profiles_mobile_e164`, `profiles_bootstrap_is_admin`, `stock_balances_non_negative_meter`/`pcs`, `uq_stock_balances_bucket` (`UNIQUE NULLS NOT DISTINCT`), `stock_ledger_location_scope`, `stock_ledger_no_self_reversal`, `stock_ledger_reversal_reason_req` |
| 4 unique/partial indexes | **PASS** | `uq_ledger_txns_idempotency_key`, `uq_profiles_single_bootstrap`, `uq_stock_balances_bucket` (`NULLS NOT DISTINCT`), `uq_stock_ledger_reversal_of_id` |
| 6 RLS policies | **PASS** | `ADMIN`-only on `audit_logs`, `ledger_transactions`, `stock_ledger`, `stock_balances`; `profiles` own-or-Admin `SELECT`, Admin-only `UPDATE` |
| 23 privilege checks | **PASS** | `anon`: `false` on all tables/view/`app_private`/helpers. `authenticated`: `true` only for `profiles SELECT`, `profiles UPDATE (full_name)`, and `is_active_admin() EXECUTE`; **`false`** for `profiles` `INSERT`/`DELETE`/`UPDATE (role, is_active, mobile_number)`, `stock_ledger` `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`, `audit_logs`/`ledger_transactions` `TRUNCATE`, `stock_balances INSERT`, and trigger `EXECUTE` |
| `null`-UID helper checks | **PASS** | `current_user_role()` is `NULL`; `is_active_admin()`, `is_active_owner()`, `is_active_cutting_master()`, `is_authenticated_active()` all strictly return **`false`** |

### Write/Mutation Runtime Tests — **NOT RUN**
No fake business records or test users were inserted into the live Cloud database.

### Remaining Documented Warnings & Follow-Ups
1. **V-06 (WARNING — kept open):** Future RPCs must insert `ledger_transactions` and `stock_ledger` legs in the same transaction scope (no intervening `SAVEPOINT`/`EXCEPTION` block), check `source_location <> destination_location`, and omit `created_txid`.
2. **V-11 (WARNING — kept open):** Future `SECURITY DEFINER` RPCs updating `profiles` must verify `app_private.is_active_admin()`. Verify non-SQL Supabase Dashboard settings on `bavjqbckftydjpxsemdt`: `Enable sign ups = OFF`, `app_private` not in exposed API schemas, Phone/password provider enabled with SMS delivery disabled (**NO OTP — EVER**), and Edge Function live-DB Admin check + orphan cleanup.
3. **Bootstrap Admin:** Not seeded yet (no test users inserted). Seed the single initial `ADMIN` via a protected one-time server/CLI script when starting Auth testing.

*(All Phases 2–9 business Open Decisions remain untouched and unresolved.)*

---

## Task 8 — Security Warning Remediation (Prepared Locally — NOT Applied/Deployed Yet)

Addresses the Task 7D security warnings without executing SQL, applying migrations, or deploying Edge Functions:

1. **Atomic Profile + Audit Creation:**
   - New draft migration: `supabase/migrations/20261226130344_phase1_security_remediation.sql` (**NOT executed**).
   - Adds `public.rpc_admin_create_profile_with_audit(...)` (`SECURITY DEFINER`, `SET search_path = ''`), revoked from `PUBLIC`/`anon`/`authenticated`, granted **only** to `service_role`, plus in-body `current_setting('role', true) = 'service_role'` guard.
   - Verifies live active `ADMIN`, disallows `ADMIN` creation (only `OWNER`/`CUTTING_MASTER`), validates full name & E.164 mobile, and inserts `public.profiles` + immutable `public.audit_logs` inside **one transaction**.
   - `supabase/functions/admin-create-user/handler.js` calls this RPC and runs `auth.admin.deleteUser()` compensation if the RPC fails or returns no profile — never returns `201` without the audit record.
2. **Restricted Allowlist CORS:**
   - Removed wildcard `Access-Control-Allow-Origin: *` from `supabase/functions/admin-create-user/handler.js`.
   - Reads comma-separated `ALLOWED_ORIGINS` from Edge Function env (`index.js`), strips trailing slashes, ignores wildcard `'*'`, echoes only exact matching `Origin` with `Vary: Origin`, and rejects unknown/unconfigured browser origins with `403` and no `Access-Control-Allow-Origin` header.
   - Required before deployment: set `ALLOWED_ORIGINS` via `supabase secrets set` (e.g. local `http://localhost:5173` and your verified Vercel origin — no domain hardcoded/guessed).
3. **Database-Level `profiles.full_name` Update Audit:**
   - Same draft migration adds `app_private.audit_profile_full_name_update()` (`SECURITY DEFINER`, `SET search_path = ''`, revoked from `PUBLIC`/`anon`/`authenticated`) attached as `AFTER UPDATE ON public.profiles WHEN (NEW.full_name IS DISTINCT FROM OLD.full_name)`.
   - Appends immutable `audit_logs` entry (`old_value: { full_name }`, `new_value: { full_name }`, `user_id: auth.uid()`) in the same transaction; existing RLS, column grants, and `guard_profile_sensitive_fields()` remain intact.
4. **Live Status (Updated — Live Rollout Verified):**
   - **APPLIED on `bavjqbckftydjpxsemdt`:**
     - `20261226122531_phase1_foundation.sql`
     - `20261226130344_phase1_security_remediation.sql`
     - `20261226173300_phase1_ledger_trigger_fixes.sql` *(forward runtime bug fixes — see section below)*
   - Edge Functions `admin-create-user` (`ACTIVE`, v1) and `admin-reset-password` (`ACTIVE`, v1) **DEPLOYED** (pure JS entrypoint `index.js`, `verify_jwt = true`, `ALLOWED_ORIGINS=http://localhost:5173`; live CORS/JWT checks PASS).
   - Live Cloud Auth verified (**NO OTP — EVER**): `disable_signup: True`, `external.phone: True` (for `signInWithPassword({ phone, password })`), `external.email: False`, `external.anonymous_users: False`, `phone_autoconfirm: False`, SMS provider disabled with no credentials, `POST /auth/v1/signup` → `422 signup_disabled`, `POST /auth/v1/otp` → `422 otp_disabled`, `app_private` NOT exposed (`406`).

---

## Live Runtime Verification & Forward Trigger Bug Fixes (`20261226173300_phase1_ledger_trigger_fixes.sql`)

During live rollback-safe PostgreSQL 17.12 testing (`BEGIN ... ROLLBACK`) on `bavjqbckftydjpxsemdt`, **two real runtime bugs** in the already-applied foundation migration (`20261226122531`) were caught and fixed via a single forward migration (`20261226173300_phase1_ledger_trigger_fixes.sql`):

1. **Bug 1 — Negative stock movement / reversal bug (`app_private.apply_stock_ledger_to_balances()`):**
   - *Cause:* PostgreSQL evaluates `CHECK (balance_meter >= 0 AND balance_pcs >= 0)` on the candidate `INSERT` tuple **before** `ON CONFLICT ... DO UPDATE` runs, so every negative delta (issue, transfer-out, cutting, reversal) failed even when balance was sufficient.
   - *Fix:* Zero-row `INSERT (..., 0, 0, ...) ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING;` followed by atomic `UPDATE` using `IS NOT DISTINCT FROM` for nullable `program_id`/`program_color_id`, enforcing `balance + delta >= 0` safely under `READ COMMITTED`.
2. **Bug 2 — Transfer trigger cross-table field binding bug (`app_private.check_transfer_transaction_balanced()`):**
   - *Cause:* SQL `CASE WHEN TG_TABLE_NAME = 'ledger_transactions' THEN NEW.id ELSE NEW.transaction_id END` caused PL/pgSQL to resolve `NEW.transaction_id` on `ledger_transactions`, crashing every `INSERT` into `ledger_transactions` with `record "new" has no field "transaction_id"`.
   - *Fix:* Replaced with shared `app_private.assert_transfer_transaction_balanced(uuid)` plus dedicated table-specific wrappers `check_ledger_txn_transfer_balanced()` (`NEW.id`) and `check_stock_ledger_transfer_balanced()` (`NEW.transaction_id`), keeping both `DEFERRABLE INITIALLY DEFERRED`. Dropped obsolete `check_transfer_transaction_balanced()`.

### Live Catalog Verification (After `20261226173300`)
- All 3 migrations recorded in `supabase_migrations.schema_migrations`.
- `old_fn_gone: true`; all `app_private` functions owned by `postgres`, `SECURITY DEFINER`, `search_path=""`, `anon`/`authenticated EXECUTE = false`.
- Both transfer constraint triggers verified `deferrable = true`, `initdeferred = true`, pointing to their matching wrapper functions.

### Live Rollback-Safe Test Matrix (`BEGIN ... ROLLBACK` on PG 17.12)
- **All applicable assertions PASS (0 rows left in all 6 tables verified afterwards):**
  - Initial `auth.users` & `profiles` = `0`; non-ADMIN bootstrap rejected; single bootstrap ADMIN allowed; second bootstrap ADMIN rejected; last-ADMIN deactivate & demote blocked.
  - `full_name` update writes immutable `audit_logs` row; `rpc_admin_create_profile_with_audit` blocks non-`service_role` and `ADMIN` creation, atomically creates `OWNER` + `audit_logs` as `service_role`.
  - `audit_logs` `UPDATE`/`DELETE`/`TRUNCATE` blocked; `stock_ledger` `DELETE`/`TRUNCATE` and `ledger_transactions` `TRUNCATE` blocked.
  - Negative stock on empty bucket rejected; positive receipt (`+25.500`, `+10`) updates `stock_balances`; negative issue with sufficient balance (`-5.500`, `-3`) **PASS** (`20.000`, `7`); insufficient meter (`-25.000`) and PCS (`-10`) on positive bucket rejected.
  - Reversal missing reason blocked; case/whitespace-normalized `'  CORAL  '` reversal (`-12.000`, `-4`) **PASS** (`20.000`, `7`); duplicate reversal blocked.
  - Valid balanced transfer (`PENDING_STOCK` `-40` → `GODOWN` `+40` `'  Coral '`) **PASS** (`pending=60.000, godown=60.000`); unbalanced 1-leg transfer, mismatched `fabric_type_key` transfer, and non-zero sum transfer (`-10`/`+8`) all rejected with exact expected errors.
  - `v_stock_balances` matches `stock_balances` with **`drift_rows = 0`**.
  - RLS checks: `OWNER` sees only own profile (`1`), `0` `audit_logs`/`stock_ledger`, blocked from RPC and role escalation; `ADMIN` sees both profiles (`2`) and `audit_logs` (`2`); inactive user sees `0` `audit_logs`/`stock_ledger` (own profile visible by design for `AuthGate`).
- **PostgreSQL 17 `xid8` note (V-06):** Live probe confirmed `pg_current_xact_id()` returns the top-level transaction ID even inside PL/pgSQL `BEGIN ... EXCEPTION` subtransactions (`outer=hdr=inner=1394`). `trg_stock_ledger_guard_txn_open` (`tgenabled='O'`) checks `created_txid IS DISTINCT FROM pg_catalog.pg_current_xact_id()`. Cross-transaction post-commit rejection was **not** executed live because committing an immutable `ledger_transactions` header leaves a permanent row.

### Remaining Open Warnings & Deferred Items
1. **V-06 (WARNING):** Transfer RPCs must verify `source_location <> destination_location` and omit `created_txid`; cross-transaction post-commit append test pending on a disposable DB.
2. **V-11 (WARNING):** Future `SECURITY DEFINER` RPCs updating `profiles` must verify `app_private.is_active_admin()`.
3. **Bootstrap `ADMIN`:** Not created yet (`auth.users = 0`, `profiles = 0`).
4. **Phone/Password Auth Policy (FINAL — NO OTP EVER):** Phone/SMS/Email OTP, magic links, and self-service recovery are permanently excluded. `external.phone = true` is live with `disable_signup = true` and SMS delivery disabled (`signup_disabled` & `otp_disabled` confirmed via HTTP `422`). Both `admin-create-user` and `admin-reset-password` are deployed (`ACTIVE`, v1). Remaining: local bootstrap `ADMIN` via `scripts/bootstrap-admin.ps1` and live Auth JWT verification.
5. **Vercel live deploy:** Skipped (no CLI, no verified production URL; `vercel.json` SPA rewrite verified).
