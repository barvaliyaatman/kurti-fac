# Project Memory

## Current Status
- **Project:** Kurti Factory Management App (single-factory internal web app)
- **Existing Code Baseline (Legacy Prototype — Migration NOT Started):**
  - Node.js (`v22.16.0`), Express `^4.21.2`, experimental `node:sqlite` (`data/kurti_factory.db`), React 18, Vite 5, `lucide-react`, plain CSS. Pure JavaScript/JSX.
  - Only basic Program/Color/Size CRUD and Color-level `fabric_entries` exist.
  - **NOT yet implemented:** Supabase, Material UI, Auth/RLS, Program separation (`2005-2`), Owner requests, multi-Program bills, Pending Stock, Embroidery/Khatli, Neck/Dupatta, Combined Production Handoff, Cutting, Reports, Audit/History ledger, Recycle Bin, or PWA/IndexedDB.
- **Phase Status:** **Phase 0 Complete**; **Phase 1 Live Cloud Auth & Both Edge Functions Deployed (NO OTP) — INCOMPLETE pending local Bootstrap Admin, live Auth JWT tests, and Vercel Deploy** (Phase 2 has **not** started):
  - **Applied & live-verified on Cloud (`bavjqbckftydjpxsemdt`, PG 17.12):**
    1. `20261226122531_phase1_foundation.sql` (`app_private`, 4 enums, 5 RLS tables, `v_stock_balances`, functions with `search_path=""`, triggers, 6 RLS policies).
    2. `20261226130344_phase1_security_remediation.sql` (`rpc_admin_create_profile_with_audit` `service_role`-only + `audit_profile_full_name_update` trigger).
    3. `20261226173300_phase1_ledger_trigger_fixes.sql` (fixes negative-delta `ON CONFLICT` CHECK bug and cross-table transfer trigger field-binding bug caught during live PG 17.12 testing).
  - **Live Cloud Auth & PostgREST verified (NO OTP — EVER):** `disable_signup: True`, `external.phone: True` (for mobile + password login), `external.email: False`, `external.anonymous_users: False`, `phone_autoconfirm: False`, SMS provider disabled (no credentials), `POST /auth/v1/signup` → `422 signup_disabled`, `POST /auth/v1/otp` → `422 otp_disabled`, `app_private` NOT exposed (`406`), `rpc_admin_create_profile_with_audit` NOT exposed to `anon`/publishable (`404`).
  - **Deployed Edge Functions (both pure JS, `verify_jwt: true`, `ALLOWED_ORIGINS=http://localhost:5173`):** `admin-create-user` (`ACTIVE`, v1) and `admin-reset-password` (`ACTIVE`, v1).
  - **Live rollback-safe PG 17.12 test matrix:** All applicable security, bootstrap, audit immutability, negative stock issue, insufficient-balance block, case-normalized `'  CORAL  '` reversal, duplicate reversal block, valid balanced transfer, unbalanced/mismatched transfer blocks, zero-drift `v_stock_balances`, and RLS assertions **PASS** (`0` rows remain across all 6 tables).
  - **Built locally:** MUI theme & responsive navigation shell (`App.jsx`), Supabase client, mobile + password Auth ONLY (`authService.js`, `LoginScreen.jsx` showing `"Password reset માટે Admin નો સંપર્ક કરો."`, **no OTP anywhere**), `profileService.js`, role-aware `AuthGate.jsx`, role-gated `ProgramList`/`ProgramDetail`, `UsersScreen.jsx` (with Admin-only Reset Password dialog) + `userManagementService.js`, `scripts/bootstrap-admin.ps1` (**not executed yet**), `vercel.json`, and regression tests.
  - **Still pending before closing Phase 1:** Run `scripts/bootstrap-admin.ps1` locally to seed single bootstrap `ADMIN`, execute live mobile + password login / role-restriction / `admin-reset-password` / inactive-user checks, live Vercel deployment (verify domain & env vars), and cross-transaction post-commit ledger append test.
  - **Deferred beyond Phase 1 foundation:** Account activation/deactivation & role-change Edge Functions; removing legacy `src/index.css` & migrating Program/Fabric screens from Express+SQLite to Supabase (Phases 2–3).
- **Database Decision:** **Supabase PostgreSQL** is the only final application database. Do **not** migrate existing SQLite prototype data. Preserve `data/kurti_factory.db` (and `-shm`/`-wal`) unchanged for now — do not delete. SQLite must **not** be used for new application features.
- **Lint Decision:** Do not install ESLint or additional lint packages in Phase 0; lint tooling can be considered separately later.

## Approved Target Stack
- **Frontend:** React + Vite + **Material UI (MUI)** — **JavaScript only (`.js` / `.jsx`, no TypeScript)**
- **Backend / Database / Auth:** **Supabase PostgreSQL + Supabase Auth** with **Row Level Security (RLS)**
- **Offline:** **PWA + IndexedDB** for **Admin-only** offline entry & safe synchronization
- **Connectivity:** Owner and Cutting Master require Internet
- **Deployment:** **Vercel**
- **Architecture boundary:** Single factory (no multi-tenancy). No separate backup feature unless explicitly approved.

## Approved Roles & Auth
- **Roles ONLY:** `ADMIN`, `OWNER`, `CUTTING_MASTER` (old Manager, Production Manager, Stitching Supervisor, Production Staff, and Worker login removed).
- Individual **mobile number + password** login via Supabase Auth; **no public registration**; **NO OTP — EVER** (no Phone/SMS/Email OTP, no magic links, no self-service password recovery).
- **Only Admin can create user accounts and reset passwords** (via protected server-side Edge Functions `admin-create-user` and `admin-reset-password`). Never expose Supabase `service_role` credentials in frontend code. Never log or store plaintext passwords in audit records.
- **Admin:** Full permissions, creates/manages users & permissions, approves Owner requests, restores soft-deleted records and permanently deletes eligible records in Recycle Bin, offline entry/sync.
- **Owner:** View Only + create Order/Job Card requests (Admin must approve before active).
- **Cutting Master:** View relevant Job Cards & cutting readiness; cannot change stock or issue cutting.
- Enforce permissions on the server/database (RLS), not only in UI.

## Initial Release Scope
**Included:**
1. Design + Program / Job Card (incl. Owner request & Admin approval)
2. Fabric Entry + Pending Stock
3. Godown
4. Embroidery + Khatli
5. Neck + Dupatta Management
6. Combined Neck + Dupatta Production Issue (handoff record)
7. Cutting Management (issue & readiness view)
8. Dashboard, search, reports, history, and Recycle Bin
9. Admin-only offline entry and synchronization

**Explicitly Excluded:**
- Stitching, Finishing, Press, Packing, Dispatch
- Worker login, attendance, salary/payroll
- Cutting-completion workflow
- Public registration, multi-tenancy, separate backup feature
- Physical roll-number management

## Key Confirmed Business Rules
- **Bill-wise Fabric Entry & History (Updated 2026-12-29):**
  - `FabricEntryScreen` now has 2 tabs: **`New Fabric Entry`** (includes `Bill Date` + `Received Date` and duplicate `Supplier + Bill Number` detection with `Add to Existing Bill`) and **`Bill History`** (`BillHistoryPanel.jsx`: compact bill list with search by Bill No./Supplier/Design No., full **Bill Detail** page showing `Design → Color → Fabric Type (Main/Other) → Individual Rolls → Received & Available Meters`, `Back to Bill History`, and Admin **`Add More Fabric to This Bill`** reusing the same bill header without duplicating bill headers or overwriting rolls).
  - Local draft migration `supabase/migrations/20261229215500_phase2_fabric_bill_date.sql` adds optional nullable `bill_date date` to `public.fabric_receipts` (awaiting user approval before applying live; frontend falls back cleanly to `receipt_date` until applied).
- **Design-wise Main Fabric & Direct Issue Rule (Updated 2026-12-29):**
  - Main Fabric is selected at the **Design level** (`programs.main_fabric_type`), **not** independently per Color. Exactly **one** Main Fabric Type per Design.
  - Selecting a Main Fabric in any Color automatically applies that same Fabric Type across all Colors of the Design where it exists (including future Colors added later). If another Color lacks that Fabric Type, no other Fabric Type is auto-selected.
  - Non-main fabrics are excluded from Neck/Dupatta issue options and rejected at the DB level.
  - **Local draft migration `supabase/migrations/20261229222500_phase2_design_main_fabric.sql`** adds `programs.main_fabric_type` + `rpc_set_design_main_fabric(uuid, text)` and updates `rpc_set_color_main_fabric`, `rpc_list_godown_stock`, and `rpc_create_neck_dupatta_issue` (awaiting user approval before applying live; frontend uses `setDesignMainFabric` with a safe fallback that syncs all active Colors of the Design via `rpc_set_color_main_fabric` until applied).
  - **Intermediate General → Neck/Dupatta allocation workflow is removed from UI.** Neck & Dupatta issue **directly** from Godown's Main Fabric stock (`GODOWN GENERAL` → `EMBROIDERY_PENDING | KHATLI_PENDING NECK | DUPATTA`) and return directly back to `GODOWN GENERAL`.
  - Migration `supabase/migrations/20261229091500_phase2_main_fabric_direct_issue.sql` is **applied live** on `bavjqbckftydjpxsemdt` (`22/22` migrations synchronized).
- **ERP 7-Item Navigation & Workflow (Updated 2026-12-29):**
  - Navigation: `Dashboard`, `Job Card / Design`, `Fabric Entry`, `Godown`, `Design Register` (nested `Design Detail`), `Issue Material` (`Pending Issue` / `Given / Issue History`), `Return Material` (`Pending Return` / `Completed`).
  - `Dashboard`: Live counts (`Total Designs`, `Total Colors`, `Pending Neck Issue`, `Pending Dupatta Issue`, `Pending Neck Return`, `Pending Dupatta Return`, `Sent to Cutting` ONLY — NO Cutting Completed count) + Design-wise Stock Overview (Fabric Types, Color count & names; NO meter totals or cross-design sums).
  - `Design Detail` (Fabric Diary layout, updated 2026-12-29): Header (`Design No.`, `Party`, `Date`, `Length Type`, `Total PCS`, `Total Colors`, `Remarks`, `Cutting Status`), open Color-wise Fabric Diary cards (`Color No.`, `Color Name`, `PCS`, `Size Combination`), each Fabric Type separately (`Main Fabric` / `Other Fabric`, Roll Count, sequential `Roll 1`, `Roll 2`, ... meter entries, `Total Received`, `Current Available`), and **ISSUE-ONLY** `Neck` / `Dupatta` sections (`Total Issued` + separate issue dates/quantities, or `0 / No Issue`; strictly NO returned meters, return dates, or return history). Admin actions: `Issue Neck`, `Issue Dupatta` (Main Fabric direct-issue), independent `Send to Cutting`.
  - `Return Material`: Design enters `Completed` ONLY when all issued Neck and Dupatta returns are fully completed. Cutting status never blocks Neck/Dupatta issue or return.
- **Phase 2 Complete Workflow (Updated 2026-12-28):**
  - Operational stock reset completed on live `bavjqbckftydjpxsemdt` via audited `STOCK_RESET_ADJUSTMENT` (`id: 0d73e4d6-c9ce-4feb-998f-11556e9b7c0c`, `created_at: 2026-12-28T16:33:26.000792+00:00`). Zero rows deleted; all 5 `stock_balances` buckets = `0.000 m / 0 PCS`. Recoverable backup saved outside Git.
  - Added `Dashboard` (4 clickable metrics) + 4 standalone pages wired in `src/App.jsx`: **`Issue Material`**, **`Return Material`**, **`Cutting`**, **`Cutting Complete`** (reusing canonical services/dialogs, zero duplicate business logic).
  - Active history views filter strictly after the dynamic reset cutoff via `rpc_get_operational_reset_cutoff()` (no hardcoded dates).
  - **Approved policy update:** `Cutting` & `Cutting Complete` are now part of the workflow as **Design-level, PCS-free, immutable `SENT`/`COMPLETED` events** strictly independent of Neck/Dupatta return completion.
  - **Live migration status:** All **21 / 21** migrations (`20261226122531`–`20261228221000`) are applied live on `bavjqbckftydjpxsemdt` (`local === remote`). `20261228221000_phase2_cutting_workflow_and_cutoff.sql` added `rpc_get_operational_reset_cutoff()`, `design_cutting_events`, `rpc_list_cutting_workflow()`, `rpc_send_design_to_cutting(...)`, and `rpc_complete_design_cutting(...)`.
  - **Approved 11-item navigation (same on mobile & desktop):** `Dashboard`, `Job Card / Design`, `Fabric Entry`, `Godown`, `Design Register`, `Issue Material`, `Return Material`, `Cutting`, `Cutting Complete`, `Settings`, `History / Recycle Bin`. Legacy screens (`Pending Stock`, `Handwork`, `Production Issue`, `Cutting Stock`, `Users`) and duplicate shortcuts are **hidden only** (never deleted).
- **Live Supabase Synchronized (20/20 migrations):** All migrations `20261226122531` through `20261227100000` are applied live on `bavjqbckftydjpxsemdt` (`local === remote`). `20261227090000` (`size_combinations` + `'PERMANENT_DELETE'` audit enum fix + default seeds `M-XXL`, `M-3XL`, `L-3XL`) and `20261227100000` (`rpc_soft_delete_program`, `rpc_list_deleted_programs`, `rpc_restore_program`) are live and verified.
- **Design List & Detail Hierarchy:** `ProgramList` shows Design No., Party, Date, Total Colors, Rec/Pend Colors, derived Total PCS (`NULL` if none), and compact Godown summary. Clicking opens dedicated `ProgramDetail` (`Color → Fabric Type → Compact Rolls` with Bill/Supplier/Date traceability and zero physical Roll Numbers).
- **Godown Dashboard & Safe Design Delete:** `GodownScreen` uses a clean `Design → Color → Fabric Source → optional Rolls` hierarchy with real separate Neck & Dupatta stock flow (`Embroidery → Godown → Handwork → Godown`), source grouping by `Bill · Supplier · Date · Fabric Type` (rolls collapsed behind `Show rolls`), clickable metrics (`Designs`, `Total Colors`, `Pending Colors`), and separate `Pending Stock`. Admin-only soft-delete & Recycle Bin restore live in `ProgramList` / `ProgramDetail` (no permanent delete; blocked if linked stock/operations exist).
- **Design Number, Two-Step Form & Size Combinations:** Program Number and Design Number are the SAME number (displayed as **Design Number** throughout UI; internal `programs.program_code` / `program_id` unchanged). `2005`, `2005-2`, `2005-3` stay strictly separate. Migrations `20261227073000`, `20261227080000`, and `20261227090000` are all applied live. Step 1 has NO manual Total PCS input. Step 2 uses compact Color rows (`Color No.`, `Color Name`, `PCS`, reusable `Size Combination` selector + quick-create dialog) with **derived `Total PCS = SUM(color_pcs)`** (`NULL` if none) and NO size-wise PCS inputs. Admin **Settings → Size Combinations** manages defaults and custom contiguous ordered ranges.
- **All Phase 2 & 3 Migrations (through `20261227070000`):** Applied live on Supabase Cloud `bavjqbckftydjpxsemdt` (`16/16` matching remote). Live counts confirmed `profiles = 2`, all business tables = `0` rows; legacy SQLite `data/kurti_factory.db` = `0` rows across all 4 tables.
- **Fabric & Bills:** Multi-Program bills, multi-Color Programs, multi-Fabric Type Colors, multi-bill Color/Fabric arrivals. Keep supplier & bill history. Multiple meter lines per receipt with automatic totals. No roll numbers.
- **Pending Stock:** Unassigned fabric enters Pending Stock and is assigned later without duplicating stock.
- **Fabric Types:** Flexible; do not create placeholder fabric types for unarrived fabric. **Roman** = Pant fabric (no PCS under current rule). **Coral** & **Mal Chanderi** = Kurti fabrics associated with PCS.
- **Stock & Ledger:** Track separately by `Program → Color → Fabric Type` across locations (`PENDING_STOCK`, `GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `PRODUCTION`, `CUTTING`). Append-only ledger, no negative balances, no duplicate movements. **Recycle Bin:** Admin can restore soft-deleted records; only Admin can permanently delete eligible records; **stock movement ledger/history is immutable and must never be permanently deleted**. Preserve old value, new value, reason (where applicable), user, and timestamp.
- **Neck & Dupatta:** Components/purposes, **not** duplicate physical stock buckets. Meter quantities entered once per Color (not per bill). Additional issues create separate history records.
- **Embroidery & Khatli (General):** Issue records Program, Color, Fabric Type, meters, issue date. Return records **return date only** (no returned meters or pieces). Dupatta always → Embroidery. Neck → Embroidery or Khatli (may return to Godown and later go to Khatli).
- **Special Neck-to-Khatli Flow:** Record Program, Color, PCS issued, issue date. Allow partial PCS returns (PCS returned + return date). Show issued, returned, pending (`Pending = Issued - Returned`). Returned PCS goes back into Neck Stock. No size-wise PCS tracking.
- **Combined Neck + Dupatta Production Issue:** Once both are back in Godown, Admin selects Program/Design and marks both out for Production together. No extra meter/PCS entry. Record date, user, history. Handoff record only (not Stitching/Finishing).
- **Cutting:** Admin issues from Godown at `Program + Color + Fabric Type` level. All Colors together or partial/staggered issues allowed. Coral and Roman can be issued separately. Issued stock leaves Godown immediately. Cutting Master is view-only. No cutting-completion workflow.
- **Offline Sync:** Admin-only PWA + IndexedDB queue with unique idempotency keys preventing duplicate transactions on sync.
- **UI:** Mobile-first responsive Material UI from Phase 1 onward; PC fully usable.

## Open Decisions
1. **Coral + Mal Chanderi PCS-sharing rule** — unresolved how PCS is shared/split/counted when both appear on the same Program/Color.
2. **Separate `Program No.` vs. `Design No.`** — whether a distinct `Program No.` column is stored separately alongside separate Program identifiers (`2005`, `2005-2`, `2005-3`).
3. **Party, Supplier & Vendor masters vs. free text** — and whether vendor is required on Embroidery/Khatli issues.
4. **Extra fabric issue vs. available stock validation** — strict block vs. explicit adjustment entry while upholding no negative balances.
5. **Ghodi Bhari & Astar applicability** — whether either applies in initial release (mentioned in earlier drafts, not confirmed).
6. **Owner request lifecycle** — editing/cancelling pending requests, rejection reasons, visibility of rejected requests.
7. **Recycle Bin eligible entities & configurable retention period** — which exact record types are eligible for permanent deletion and retention duration (if any). *(Resolved: Admin restores; only Admin permanently deletes eligible records; immutable stock ledger/history is never permanently deleted.)*
8. **Offline conflict resolution policy** — handling stale balances or concurrent edits when Admin's IndexedDB queue syncs.
9. **Dashboard widgets & Report columns/exports** — final metrics, filters, columns, and export formats.

## Working Rule
Do not assume unresolved business rules. Update `Docs/memory.md` and affected docs whenever a permanent decision is confirmed. Work phase-by-phase with tests, RLS verification, and mobile-first UI in every phase.
