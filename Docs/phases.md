# Development Phases

> Complete, test, and verify each phase before starting the next.
> **Cross-cutting requirements in EVERY phase:** Mobile-first responsive Material UI (phone + PC), JavaScript only (`.js`/`.jsx`), Supabase Auth + RLS enforcement, input validation, immutable audit/history logging, non-negative stock checks, and isolated tests.

---

## Phase 0 — Baseline Audit & Documentation Alignment
- [x] Inspect repository and existing prototype stack (Express + SQLite + React 18 + Vite).
- [x] Audit and align all six docs (`PRD.md`, `architecture.md`, `rules.md`, `phases.md`, `design.md`, `memory.md`) to confirmed decisions.
- [x] Resolve blocking Phase 0 decisions required before Phase 1 foundation work (Supabase PostgreSQL only / no SQLite migration, preserve `data/kurti_factory.db*`; Supabase Auth mobile + password, Admin-only account creation & password reset, **no OTP — ever**; Recycle Bin restore/delete/immutable ledger rules; lint tooling deferred).
- [x] Confirm build and isolated test scripts (`npm run build` passed, `npm test` 8/8 passed on isolated temp DB, `npm run test:e2e` 6/6 passed on isolated temp DB, live DB untouched). *Lint tooling deferred by decision — no ESLint installed in Phase 0.*
**Done:** Docs are reconciled, existing baseline and build/isolated tests are verified, and Phase 1 blocking decisions are recorded.

> **Baseline reality check (not yet migrated):** An early Express + `node:sqlite` prototype currently exists with basic `programs`, `program_colors`, `color_size_breakup`, and `fabric_entries` CRUD. `data/kurti_factory.db*` is preserved unchanged and **must not** be migrated or deleted. SQLite must **not** be used for new features. Do **not** mark Phases 1–10 complete based on the legacy prototype.

---

## Phase 1 — Foundation Migration: Supabase, Auth/RLS, MUI Shell & Core Schema
- [x] SQLite data disposition confirmed in Phase 0 (do not migrate; preserve `data/kurti_factory.db*` unchanged; Supabase PostgreSQL only).
- [x] Supabase Cloud project `bavjqbckftydjpxsemdt` (`PostgreSQL 17.12`) created, linked, client configured (`src/lib/supabaseClient.js`), `.env.example` cleaned to placeholders, and `vercel.json` SPA rewrite added.
- [x] **Live infra security checks completed:** Verified `Enable sign ups = OFF` (`AUTH_DISABLE_SIGNUP: True`, `AUTH_EXTERNAL_EMAIL: False`), `app_private` unexposed (`406` on both `anon` and `publishable` keys), and `vercel.json` SPA rewrite.
- [x] **Live Auth & API security configured (NO OTP — EVER):** `disable_signup: True`, `external.phone: True` (enables `signInWithPassword({ phone, password })`), `external.email: False`, `external.anonymous_users: False`, `phone_autoconfirm: False`, SMS provider disabled with no credentials, phone MFA disabled. Verified `POST /auth/v1/signup` → `422 signup_disabled`, `POST /auth/v1/otp` → `422 otp_disabled`, and `app_private` unexposed (`406`).
- [ ] **Remaining setup before closing Phase 1:** Run local [scripts/bootstrap-admin.ps1](file:///d:/project/Kurti_Factory/scripts/bootstrap-admin.ps1) to seed the single bootstrap `ADMIN` account, complete live multi-role Auth JWT & password-reset tests, set Vercel env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`), and deploy live Vercel build once production URL is verified.
- [x] Install and configure Material UI (`@mui/material`, `@mui/icons-material`, `@emotion/react`, `@emotion/styled`, `src/app/theme.js`, `<ThemeProvider>`). *Legacy `src/index.css` preserved pending explicit removal approval.*
- [x] Mobile-number + password login (`authService.js`, `LoginScreen.jsx`, role-aware `AuthGate.jsx`), **no public registration**, **no OTP — ever** (Forgot Password OTP flow removed; displays `"Password reset માટે Admin નો સંપર્ક કરો."`).
- [x] Admin-only account creation & password reset Edge Functions and remediation/fix migrations:
  - `20261226130344_phase1_security_remediation.sql` (`rpc_admin_create_profile_with_audit` + `audit_profile_full_name_update`) — **APPLIED & live verified**.
  - `20261226173300_phase1_ledger_trigger_fixes.sql` (fixes negative-delta `ON CONFLICT` bug and cross-table transfer trigger bug caught in live PG 17.12 testing) — **APPLIED & live verified**.
  - `admin-create-user` Edge Function (pure JS `index.js`, `verify_jwt = true`, `ALLOWED_ORIGINS=http://localhost:5173`) — **DEPLOYED (`ACTIVE`, v1)**; **6/6 live HTTPS CORS & JWT checks PASS**.
  - `admin-reset-password` Edge Function (`supabase/functions/admin-reset-password/`, pure JS `index.js`, `verify_jwt = true`, `ALLOWED_ORIGINS=http://localhost:5173`, active `ADMIN` check, `auth.admin.updateUserById()`, password-free `audit_logs`) — **DEPLOYED (`ACTIVE`, v1)**; live HTTPS CORS & JWT checks verified.
- [ ] **Remaining live auth items:** Run local bootstrap `ADMIN` script (`scripts/bootstrap-admin.ps1`), then run live mobile + password login, role-restriction, inactive-user, and `admin-reset-password` verification (NO OTP).
- [x] Roles (`ADMIN`, `OWNER`, `CUTTING_MASTER`), `profiles` table, and deny-by-default **RLS policies** applied to Supabase Cloud (`20261226122531_phase1_foundation.sql`, live verified).
- [x] Admin user account listing & creation screen (`UsersScreen.jsx`, `userManagementService.js`, `ADMIN`-only nav; `OWNER`/`CUTTING_MASTER` creation only). *Account activation/deactivation and role-edit Edge Functions are deferred.*
- [x] Core ledger, `ledger_transactions`, `stock_balances`, `v_stock_balances`, `audit_logs`, and immutability triggers applied & **live rollback-safe tested** on PostgreSQL 17.12 (`0` rows left in all 6 tables). Soft-delete (`deleted_at`, `deleted_by`, `delete_reason`) pattern documented for eligible Phase 2–7 tables.
- [x] Mobile-first responsive MUI navigation shell (`AppBar`, desktop `Drawer`, mobile `BottomNavigation`), role-scoped across `ADMIN`, `OWNER`, and `CUTTING_MASTER` (plus role-gated `ProgramList`/`ProgramDetail` UI).
- [x] Local automated test suites passing (`auth-profile-tests.js`, `password-reset-tests.js`, `user-management-tests.js`, `ledger-trigger-fixes-tests.js`, isolated SQLite `phase1-tests.js` & `api-e2e-tests.js`).
- [ ] **Remaining runtime checks:** Live cross-transaction post-commit ledger append test, live Auth JWT multi-role HTTP tests (after Phone Auth enablement + bootstrap `ADMIN`), live `admin-reset-password` Edge Function test after deploy, and live Vercel deployment smoke test.
**Done:** Code foundation, all 3 Cloud migrations (including 2 live PG 17.12 trigger bug fixes), Cloud signup lockdown, `admin-create-user` deployment, OTP removal, local `admin-reset-password` implementation, and rollback-safe DB security matrix are verified. Phase 1 remains **INCOMPLETE** until Phone Auth enablement, `admin-reset-password` deploy, bootstrap `ADMIN`, live Vercel deployment, and live Auth JWT smoke tests are executed.

---

## Phase 2 — Design + Program / Job Card & Owner Requests
- [x] **Design-Based Two-Step Program Form (`20261227073000` & `20261227080000` applied live):** Unified **Design Number** UI terminology (internal `program_code` / `program_id` preserved), Step 1 (`Design Number` with DB advisory-lock auto-suffixing on create, `Party Name`, `Design Date`, `Length Type` Long/Short, optional `Remarks`; manual Total PCS removed).
- [x] **Reusable Size Combination Management (`20261227090000` applied live):** Step 2 uses compact Color rows (`Color No.`, `Color Name`, `PCS`, reusable `Size Combination` selector + inline quick-create dialog), defaults `M-XXL`, `M-3XL`, `L-3XL`, Admin **Settings → Size Combinations** screen (create/edit/activate/deactivate; delete blocked when used), and automatic `Total PCS = SUM(color_pcs)`. Legacy `program_color_sizes` preserved read-only.
- [x] **Unified Godown Design-wise Management & Issue Material:** Consolidates Design-wise Godown list, full Design Detail, Fabric Type-wise Rolls, pre-locked **Issue Material** dialog (`General` / `Neck` / `Neck PCS` / `Dupatta`), separate `Pending Colors` & `Pending Stock`, and unified `Issue & Return History`; removes duplicate `Material Allocation` & `Neck & Dupatta` nav entries (zero new SQL migrations needed; 20/20 live).
- [x] **Design List & Dedicated Design Detail (`20261227100000` soft-delete/Recycle Bin applied live):** `Design List → Design Detail → Color → Fabric Type → Compact Rolls` with Color/Rec/Pend counts, derived Total PCS, Godown summary, traceable Bill/Supplier/Date sources, and Admin-only safe Delete & Recycle Bin Restore (20/20 Supabase migrations synchronized).
- [x] Automatic total calculation (no manual Design Total PCS field).
- [ ] Add Color later; edit/history tracking with old/new values, reason, user, timestamp.
- [ ] Owner **Order/Job Card request** creation; Admin **approve** workflow before Program becomes active.
- [ ] Cutting Master read-only view of relevant Job Cards.
- [ ] Soft-delete to Recycle Bin.
**Done:** Programs stay isolated, Owner requests require Admin approval, Cutting Master cannot mutate, and history is recorded.

---

## Phase 3 — Fabric Entry, Multi-Program Bills & Pending Stock
- [ ] Supplier & bill records (one bill → multiple Programs; one Color/Fabric Type → multiple bills).
- [ ] Multiple meter lines per receipt with automatic total calculation (no roll numbers).
- [ ] Flexible Fabric Types (no placeholder types for unarrived fabric).
- [ ] Roman (Pant fabric, no PCS under current rule) and Coral / Mal Chanderi (Kurti fabrics with PCS; apply confirmed PCS-sharing rule once resolved).
- [ ] **Pending Stock** entry for unassigned incoming fabric.
- [ ] Atomic assignment from Pending Stock to `Program → Color → Fabric Type` without duplicating stock.
- [ ] Stock-ledger entries and history; prevent negative balances and duplicates.
**Done:** Multi-Program bills and Pending Stock assignments maintain accurate, auditable ledger balances with zero double counting.

---

## Phase 4 — Godown & Embroidery / Khatli (General Flow)
- [ ] Godown stock view grouped by `Program → Color → Fabric Type` across locations (`PENDING_STOCK`, `GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `PRODUCTION`, `CUTTING`).
- [ ] General **Issue** to Embroidery or Khatli: Program, Color, Fabric Type, meters, issue date (ledger deduction from Godown).
- [ ] General **Return**: **return date only** (no returned meters/PCS fields).
- [ ] Support additional issues as separate history records.
- [ ] Support Neck flow: Embroidery → Godown → later Khatli.
- [ ] Duplicate/negative-balance protection and audit logging.
**Done:** General Embroidery/Khatli issues and date-only returns keep Godown and pending locations accurate with full history.

---

## Phase 5 — Neck + Dupatta Management & Special Neck-to-Khatli PCS Flow
- [ ] Track Neck and Dupatta as components/purposes (not duplicate physical stock buckets).
- [ ] Enter Neck and Dupatta meter quantities **once per Color** (not once per bill).
- [ ] Enforce Dupatta → Embroidery only; Neck → Embroidery or Khatli.
- [ ] Special **Neck-to-Khatli PCS** issue: Program, Color, PCS issued, issue date.
- [ ] **Partial PCS returns**: PCS returned and return date; returned PCS returns to Neck Stock.
- [ ] Show Total Issued, Returned, and Pending (`Pending = Issued - Returned`). No size-wise PCS tracking.
**Done:** Neck and Dupatta component tracking and partial Neck-to-Khatli PCS returns are accurate and auditable.

---

## Phase 6 — Combined Neck + Dupatta Production Issue (Handoff)
- [ ] Enable combined handoff only when **both** Neck and Dupatta are back in Godown for the Program/Design.
- [ ] Admin selects Program/Design and marks both out of Godown for **Production** together.
- [ ] No extra meter or PCS entry required.
- [ ] Record date, user, and history. (Handoff record only — **no** Stitching/Finishing workflow.)
**Done:** Combined Production handoff updates status/location atomically with full history.

---

## Phase 7 — Cutting Management
- [ ] Admin cutting readiness view & issue form (`Program + Color + Fabric Type`).
- [ ] Issue all available Colors together **or** partial/staggered Color issues at different times.
- [ ] Allow **Coral** and **Roman** to be issued separately.
- [ ] Record issued quantity/stock movement; issued stock leaves Godown immediately.
- [ ] **Cutting Master** read-only view of relevant Job Cards & cutting readiness (cannot modify stock or issue cutting).
- [ ] **No** cutting-completion workflow.
**Done:** Partial and separate Color/Fabric issues deduct Godown accurately; Cutting Master is strictly read-only.

---

## Phase 8 — Dashboard, Search, Reports, History & Recycle Bin
- [ ] Role-appropriate Dashboard (final metrics per Open Decisions).
- [ ] Global/module search (Program/Design, Party, Color, Supplier/Bill, Fabric Type, Date).
- [ ] Operational Reports (final columns/exports per Open Decisions).
- [ ] Full audit & stock-movement History viewer (old value, new value, reason, user, timestamp).
- [ ] **Recycle Bin**: list soft-deleted records; Admin restore (with ledger safety checks); Admin-only permanent delete of **eligible** records only (immutable stock movement ledger/history must never be permanently deleted); configurable retention period per Open Decisions.
**Done:** Reports match ledger totals; Recycle Bin safely restores records without breaking balances.

---

## Phase 9 — Admin-Only Offline Entry & Synchronization (PWA + IndexedDB)
- [ ] Installable PWA manifest + Service Worker shell caching.
- [ ] IndexedDB local queue available **only to authenticated Admin**.
- [ ] Owner and Cutting Master screens clearly require Internet and disable mutations offline.
- [ ] Unique `idempotency_key` on every offline mutation; PostgreSQL enforces deduplication.
- [ ] Sync queue UI showing pending, synced, failed, and conflicted entries (conflict rule per Open Decisions).
**Done:** Admin can capture entries offline and sync reliably with zero duplicate stock movements.

---

## Phase 10 — QA, Security/RLS Verification & Vercel Production Launch
- [ ] End-to-end test all initial-release workflows: Program isolation, Owner request approval, multi-Program bills, Pending Stock assignment, Embroidery/Khatli general + Neck-to-Khatli PCS, Combined Production Handoff, partial Cutting, Reports/History, Recycle Bin, Offline sync idempotency.
- [ ] Security & RLS audit across `ADMIN`, `OWNER`, `CUTTING_MASTER` (verify no client secrets, no public signup).
- [ ] Phone & PC responsive/usability check and accessibility check.
- [ ] Production Vercel deployment, environment variables, HTTPS, health/smoke test.
*(Note: No separate backup feature unless explicitly approved later.)*
**Done:** Production app is live, verified, and permission-safe on phone and PC.

---

## Phase 2 Complete Workflow Implementation (Local Code Ready; Migration Draft Pending Approval)
- [x] Audited operational stock reset executed on live `bavjqbckftydjpxsemdt` (`STOCK_RESET_ADJUSTMENT` transaction `0d73e4d6-c9ce-4feb-998f-11556e9b7c0c`, `2026-12-28T16:33:26.000792+00:00`, all 5 `stock_balances` = `0.000 m / 0 PCS`, zero rows deleted).
- [x] Dynamic reset cutoff service (`src/services/workflowCutoffService.js`) and active-history filtering wired across `GodownScreen`, `IssueMaterialPage`, `ReturnMaterialPage`, `DashboardPage`, `CuttingPage`, and `CuttingCompletePage`.
- [x] Four standalone pages + Dashboard implemented and wired in `src/App.jsx` (`Dashboard`, `Issue Material`, `Return Material`, `Cutting`, `Cutting Complete`).
- [x] Main Fabric & Direct Issue migration `supabase/migrations/20261229091500_phase2_main_fabric_direct_issue.sql` created and **applied live** on `bavjqbckftydjpxsemdt` (`22/22` migrations synchronized).
- [x] Design-level `Cutting` & `Cutting Complete` forward-only migration `supabase/migrations/20261228221000_phase2_cutting_workflow_and_cutoff.sql` created and **applied live** on `bavjqbckftydjpxsemdt` (`21/21` migrations synchronized).
- [x] Navigation restricted to the **11 approved items** (`Dashboard`, `Job Card / Design`, `Fabric Entry`, `Godown`, `Design Register`, `Issue Material`, `Return Material`, `Cutting`, `Cutting Complete`, `Settings`, `History / Recycle Bin`). Unnecessary nav items and duplicate shortcuts are **hidden only** (all components/services preserved on disk).
- [x] Unit & static SQL/UI tests (`tests/phase2-workflow-tests.js`) + related suites + `npm run build` passing.

## Explicitly Out of Scope (Not Planned for Initial Release)
- Stitching, Finishing, Press, Packing, Dispatch
- Worker login, attendance, salary/payroll
- Public registration, multi-tenancy, separate backup feature

## Key Open Decisions & Prerequisites for Upcoming Phases
See full list in [Docs/PRD.md](file:///d:/project/Kurti_Factory/Docs/PRD.md#10-open-decisions) and [Docs/memory.md](file:///d:/project/Kurti_Factory/Docs/memory.md#open-decisions).
- **Phase 1 technical prerequisite (not a business blocker):** Enable Phone/password provider on Supabase Cloud (keeping global signup and SMS delivery disabled), deploy `admin-reset-password`, bootstrap single `ADMIN` locally, and formalize Recycle Bin retention period (or keep configurable).
- Before Phase 2: Distinct `Program No.` field vs. `Design No.`; Owner request edit/cancel/reject lifecycle; Party master vs. free text.
- Before Phase 3: Coral + Mal Chanderi PCS-sharing rule; Supplier master vs. free text; extra fabric issue vs. available stock validation.
- Before Phase 4/7: Vendor field rules; `Ghodi Bhari` / `Astar` applicability (if any).
- Before Phase 8/9: Final Dashboard/Report columns; Recycle Bin eligible entities & retention period; offline conflict resolution policy.
