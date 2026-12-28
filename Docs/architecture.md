# System Architecture

## Status: Current Baseline vs. Approved Target Stack

### Existing Repository Baseline (Migration NOT Started)
The current codebase in this repository is an early **Express + SQLite prototype** containing only basic Program/Color/Size CRUD and Color-level `fabric_entries`:
- **Runtime:** Node.js (`v22.16.0`), pure JavaScript/JSX (`.js`/`.jsx`, ES modules)
- **Backend:** Express `^4.21.2`, `cors`, experimental built-in `node:sqlite` (`DatabaseSync` at `data/kurti_factory.db`)
- **Frontend:** React `^18.3.1`, Vite `^5.4.10`, `lucide-react`, plain CSS custom properties
- **Auth / RLS / Audit / Offline:** **Not implemented** (no users, no roles, no audit/history table, no Recycle Bin, no PWA/IndexedDB)

### Approved Target Architecture (Planned Migration)
- **Frontend:** React + Vite + **Material UI (MUI)** — **JavaScript only (`.js` / `.jsx`)**, no TypeScript
- **Backend / Database / Auth:** **Supabase PostgreSQL + Supabase Auth** with **Row Level Security (RLS)** and transactional PostgreSQL RPCs/functions for coupled stock movements
- **Offline (Admin only):** **PWA + IndexedDB** local queue with idempotent synchronization
- **Deployment:** **Vercel**
- **Single-factory app:** No multi-company / multi-tenant architecture unless explicitly approved later.

> **Database decision (confirmed):** **Supabase PostgreSQL** is the **only** final application database. Do **not** migrate the existing SQLite prototype data. Preserve `data/kurti_factory.db` (and `-shm`/`-wal`) unchanged for now — do not delete them. SQLite must **not** be used for new application features. Migration to Supabase PostgreSQL + Auth + Material UI + PWA/IndexedDB has **not** started yet.

## High-Level Target Diagram
```text
Phone / PC Browser (PWA for Admin)
        ↓
React + Vite + Material UI (Mobile-First, JS/JSX)
  ├── Online (Admin / Owner / Cutting Master)
  └── IndexedDB Offline Queue (Admin ONLY) → Idempotent Sync
        ↓ HTTPS
Supabase Auth (Mobile No. + Password) & API / RPC Functions
        ↓
Supabase PostgreSQL + Row Level Security (RLS)
  ├── Transactional Stock Ledger
  ├── Audit / History Log
  └── Soft-Delete / Recycle Bin
```

## Core Principle
**PostgreSQL (database) is the single source of truth.** All permissions (RLS), balance checks, ledger integrity, and idempotency rules must be enforced server-side/in PostgreSQL — never solely in the UI.

## Initial Release Domain Flow
```text
Owner Request (optional) → Admin Approval
  → Design + Program / Job Card (separate per Program, e.g. 2005, 2005-2)
  → Fabric Bills / Receipts → Pending Stock (if unassigned)
  → Assigned Stock: Program → Color → Fabric Type
  → Godown
      ├── Dupatta → Embroidery → Godown
      ├── Neck → Embroidery / Khatli (general or partial PCS flow) → Godown
      ├── Combined Neck + Dupatta Production Issue (handoff record only)
      └── Cutting Issue (Program + Color + Fabric Type; partial/separate allowed)
```

Excluded from initial release: Stitching, Finishing, Press, Packing, Dispatch, Worker login/attendance/salary, cutting-completion workflow, and separate backup feature.

## Suggested Target Domain Entities
Use only entities actually required after schema review:
- **Auth & Users:** `profiles` (linked to `auth.users`), `role` enum (`ADMIN`, `OWNER`, `CUTTING_MASTER`), user permissions/status (`is_active`), no public signup
- **Godown Design-wise Management & Unified Issue Material:** `GodownScreen.jsx` consolidates the Design-wise Godown list, full Design Detail (`Design → Color → Fabric Type → Compact Rolls` with Bill/Supplier/Date traceability), **IssueMaterialDialog** (pre-locked to selected Design + Color; delegates directly to canonical `materialAllocationService`, `neckDupattaService`, and `handworkService` RPCs with `idempotencyKey`), separate `Pending Colors` and `Pending Stock`, and unified `Issue & Return History` (reusing `ReturnEntryDialog`, `NeckPcsReceiptDialog`, `DupattaPcsReceiptDialog`, and `HandworkReceiveDialog`). Duplicate `Material Allocation` and `Neck & Dupatta` sidebar/mobile nav entries are removed and redirected cleanly to `godown`. Migration `20261227100000_phase3_program_soft_delete_recycle_bin.sql` (**applied live**) adds Admin-only `rpc_soft_delete_program`, `rpc_list_deleted_programs`, and `rpc_restore_program`.
- **Programs, Designs & Size Combinations:** `programs` (internal column `program_code` represents **Design Number** — same identifier, keeping `2005`, `2005-2`, `2005-3` separate; `20261227073000` & `20261227080000` applied live with `pg_advisory_xact_lock` auto-suffixing and preserved `base_design_no` on edit), `size_combinations` (migration `20261227090000` **applied live**; default seeds `M-XXL`, `M-3XL`, `L-3XL`; unique label and unique ordered `range_key`; Admin-only CRUD RPCs + active-authenticated list RPC; audit delete uses `'PERMANENT_DELETE'`), and `program_colors` (extended with `size_combination_id` FK `ON DELETE RESTRICT` so used combinations cannot be deleted — deactivate instead). `programs.total_pcs` is automatically derived from `SUM(program_colors.color_pcs)` (`NULL` if no Color PCS entered). Legacy `program_color_sizes` remains untouched for read compatibility. `ProgramList.jsx` enriches rows with Color/Received/Pending counts, Total PCS, and Godown summary; clicking opens the dedicated `ProgramDetail.jsx` page (`Color → Fabric Type → Compact Rolls` with traceable Bill/Supplier/Date lines).
- **Fabric & Bills:** `fabric_bills` (supplier, bill ref, date, notes), `fabric_bill_lines` (multiple meter lines, calculated totals, flexible fabric type, optional assignment), `fabric_types` (flexible lookup/entries — no placeholder types for unarrived fabric), `pending_fabric_stock` (or unassigned bill lines/ledger state)
- **Stock Ledger & Locations:** `stock_ledger` (immutable movement entries keyed by `program_id`, `program_color_id`, `fabric_type`, `location`, `component`, `delta_meter`, `delta_pcs`, `movement_type`, `reference_id`, `idempotency_key`, `created_by`, `created_at`) and canonical `stock_balances` keyed by `(program_id, program_color_id, fabric_type_key, location, component)`
  - Locations: `PENDING_STOCK`, `GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `HANDWORK_PENDING`, `PRODUCTION`, `CUTTING`
  - Components: `GENERAL`, `NECK`, `DUPATTA` (strictly separate inside `GODOWN`).
  - Units: `METER` (`balance_meter`) and `PCS` (`balance_pcs`) are strictly separate columns — never converted or mixed.
- **Embroidery, Khatli & Handwork:** `godown_material_allocations` (`GENERAL → NECK | DUPATTA` inside `GODOWN`), `neck_dupatta_issues` (`DUPATTA → EMBROIDERY` only; `NECK → EMBROIDERY | KHATLI`), `neck_dupatta_returns` (partial meter returns back to matching Godown component), `neck_pcs_receipts` (independent Embroidery Returned Neck PCS into `GODOWN NECK`), `handwork_issues` / `handwork_receives` (`GODOWN NECK PCS → HANDWORK_PENDING → GODOWN NECK PCS`, Neck PCS only), plus `neck_khatli_pcs_issues` & `neck_khatli_pcs_returns` where applicable.
- **Production Handoff:** `dupatta_pcs_receipts` (independent Embroidery Returned Dupatta PCS into `GODOWN DUPATTA`) and `production_issues` (immutable combined Neck + Dupatta PCS issue from `GODOWN` directly to `CUTTING` backed by two zero-sum transfer headers in one atomic transaction — never routed through `PRODUCTION`; supports same or different `fabric_type` per component).
- **Cutting Stock View:** Read-only `rpc_list_cutting_stock()` aggregates actual `CUTTING` balances (`NECK` / `DUPATTA` PCS kept separate) from canonical `public.stock_balances`, accessible to active `ADMIN`, `OWNER`, and `CUTTING_MASTER` with zero mutation controls.
- **Cutting:** `cutting_issues` (Program, Color, Fabric Type, issued quantity, date, user; partial/separate issues allowed; leaves Godown stock; no completion workflow)
- **Audit & Recycle Bin:** `audit_logs` (entity, entity_id, action, `old_value`, `new_value`, `reason`, `user_id`, `created_at`), soft-delete fields (`deleted_at`, `deleted_by`, `delete_reason`) enabling Recycle Bin & restore. Admin can restore soft-deleted records and only Admin can permanently delete eligible records. **`stock_ledger` and audit history are immutable and must never be permanently deleted** (enforced at the database/RLS level). Retention period is configurable (see Open Decisions).

*(Note: Whether Party, Supplier, and Vendor are free-text fields or master tables remains an Open Decision.)*

## Critical Data & Ledger Rules
1. **Strict Program isolation:** Never mix stock across Programs even if they share a base Design Number.
2. **No negative balances:** Validate available balance inside PostgreSQL transactions before any outward movement/assignment.
3. **No duplicate stock on assignment:** Assigning Pending Stock to Program → Color → Fabric Type moves stock from `PENDING_STOCK` to target location atomically in one transaction.
4. **No duplicate offline movements:** Every offline-created mutation carries a client-generated UUID `idempotency_key` enforced with a `UNIQUE` constraint in PostgreSQL.
5. **Immutable history:** Stock-ledger rows are append-only; corrections create reversal/adjustment entries with `old_value`, `new_value`, `reason`, `user_id`, and timestamp.
6. **General Embroidery/Khatli return:** Record return date only (no returned meters/PCS prompt).
7. **Neck & Dupatta meter entry:** Entered once per Color (not once per bill). Additional issues create separate history rows.
8. **Neck-to-Khatli PCS rule:** `Pending = Issued - Returned`; partial returns go back into Neck Stock; no size-wise PCS tracking.
9. **Combined Production Handoff:** Requires both Neck and Dupatta back in Godown for the selected Program/Design; records date, user, and history only.
10. **Cutting Issue:** Removes issued quantity from Godown stock atomically; Coral and Roman may be issued separately; Cutting Master cannot mutate stock.

## Authentication, Authorization & RLS
- **Provider:** Supabase Auth with individual **mobile number + password** login; **no public registration** (disabled in Supabase Auth settings; **only Admin can create user accounts**).
- **Password reset:** **NO OTP — EVER.** No Phone OTP, SMS OTP, Email OTP, magic-link login, or self-service recovery. **Only an active `ADMIN`** can reset user passwords through the protected server-side `admin-reset-password` Edge Function (`auth.admin.updateUserById()`), logging a password-free `UPDATE` event in `public.audit_logs`.
- **Roles:** `ADMIN`, `OWNER`, `CUTTING_MASTER`.
- **RLS Policy Principles:**
  - Deny by default; enable RLS on every exposed table.
  - `ADMIN`: full read/write permissions, account management, request approval, Recycle Bin restore and permanent delete of **eligible** records only (no delete/update on immutable `stock_ledger` / `audit_logs`).
  - `OWNER`: `SELECT` on authorized records; `INSERT` only on Order/Job Card requests (pending Admin approval); cannot modify active Programs, stock, or cutting.
  - `CUTTING_MASTER`: `SELECT` on relevant Job Cards and cutting readiness; **no** `INSERT`/`UPDATE`/`DELETE` on stock, ledger, or cutting issue tables.
- **Security Requirements:**
  - Privileged Admin actions (creating/disabling Auth users, role assignment) must run via protected server-side/Edge Function endpoints verifying the caller is an active `ADMIN`.
  - **Never** expose Supabase `service_role` credentials in frontend code, Vite env vars (`VITE_*`), or version control. Use only the public `anon` key client-side with strict RLS.
  - Enforce HTTPS, session validation, strict `ALLOWED_ORIGINS` CORS allowlists, and password-free audit logging on auth/account changes (including Admin password resets).

## API / Data Access Strategy
Target Supabase access uses typed/validated service modules in `src/services/` calling PostgREST (protected by RLS) and PostgreSQL **RPC functions** for atomic multi-step mutations:
- `rpc_approve_program_request`
- `rpc_assign_pending_fabric`
- `rpc_create_process_issue` / `rpc_record_process_return`
- `rpc_issue_neck_khatli_pcs` / `rpc_return_neck_khatli_pcs`
- `rpc_issue_combined_production_handoff`
- `rpc_issue_cutting`
- `rpc_soft_delete` / `rpc_restore_record`

*(Legacy Express baseline routes currently mounted are `/api/health`, `/api/programs`, `POST /api/programs/:id/colors`, `POST /api/programs/colors/:colorId/fabric-entries`, `DELETE /api/programs/fabric-entries/:id`. Note that comments in the legacy `server/routes/programs.js` inconsistently omit `/programs` prefix for fabric routes.)*

## Offline Architecture (Admin Only)
- **Technology:** Service Worker (PWA) + **IndexedDB** mutation queue.
- **Who:** Strictly restricted to authenticated **Admin** sessions. Owner and Cutting Master screens require Internet and disable mutation actions when offline.
- **Sync Guarantees:**
  - Every queued action stores `idempotency_key` (UUID), payload, entity reference, timestamp, and user ID.
  - Sync replays queued operations in order once connectivity returns.
  - Duplicate submissions are rejected/deduplicated by `idempotency_key` on PostgreSQL.
  - Sync status, pending count, and failed/conflicted entries must be visibly surfaced to Admin (no silent drops).

## Frontend Organization (Target)
```text
src/
  app/                # App shell, MUI theme, router, auth/role guards
  components/
    ui/               # Shared MUI wrappers & primitives
    shared/           # Status chips, quantity blocks, offline indicator, confirm dialogs
  features/
    auth/
    dashboard/
    programs/         # Job Cards & Owner requests/approvals
    fabric/           # Bills, receipts, meter lines & Pending Stock
    godown/
    embroidery/       # Embroidery & Khatli (general + Neck-to-Khatli PCS)
    neck-dupatta/     # Component tracking & combined Production handoff
    cutting/          # Admin issue & Cutting Master readiness view
    reports/          # Search, reports & movement history
    recycle-bin/
    users/            # Admin account/permission management
  offline/            # PWA helpers, IndexedDB queue & sync manager (Admin only)
  lib/                # Supabase client, constants, validators
  hooks/
  services/           # Data & RPC service layer (keep rules out of components)
```
*(Current baseline only contains `src/App.jsx`, `src/main.jsx`, `src/index.css`, `src/services/api.js`, and `src/features/programs/`.)*

## Phase 2 Complete Workflow Additions
- **Dynamic Reset Cutoff (`src/services/workflowCutoffService.js`):** Queries `public.rpc_get_operational_reset_cutoff()` to read the latest committed `STOCK_RESET_ADJUSTMENT` timestamp from `public.ledger_transactions` (no hardcoded dates). Active operational views (`GodownScreen`, `IssueMaterialPage`, `ReturnMaterialPage`, `DashboardPage`, `CuttingPage`, `CuttingCompletePage`) filter history strictly after that boundary via `filterAfterResetCutoff`, leaving immutable DB ledger/audit rows untouched.
- **Independent Design Cutting Workflow (`src/services/cuttingWorkflowService.js`):** Backed by local draft migration `supabase/migrations/20261228221000_phase2_cutting_workflow_and_cutoff.sql` (NOT yet applied live) adding immutable append-only `public.design_cutting_events` (`SENT` / `COMPLETED`, no PCS column, `uq_design_cutting_events_single_complete`, immutability triggers, RLS) and RPCs `rpc_list_cutting_workflow`, `rpc_send_design_to_cutting`, and `rpc_complete_design_cutting`.
- **Standalone Pages Wired in `src/App.jsx`:**
  - `src/features/dashboard/DashboardPage.jsx` — 4 clickable workflow metrics.
  - `src/features/neck-dupatta/IssueMaterialPage.jsx` — pending positive-stock Neck/Dupatta issues (`buildPendingIssueRows` in `src/services/neckDupattaService.js`), preselect from Godown/Design Detail.
  - `src/features/neck-dupatta/ReturnMaterialPage.jsx` — active post-reset returns & Embroidery PCS receipts (reusing `ReturnEntryDialog`, `NeckPcsReceiptDialog`, `DupattaPcsReceiptDialog`).
  - `src/features/cutting/CuttingPage.jsx` & `src/features/cutting/CuttingCompletePage.jsx` — PCS-free Design send/complete workflow independent of Neck/Dupatta returns.

## Performance & Security
- Mobile networks matter: avoid refetch loops, oversized payloads, and full-page reloads. Prefer targeted updates and button-level loading.
- Never hardcode secrets or expose `service_role` keys client-side. Validate all inputs client- and server-side.
- Do not introduce microservices, message queues, multi-tenancy, or external backup infrastructure unless explicitly approved.

## Testing Strategy
- Unit/integration tests for stock ledger math, Program isolation, Pending Stock assignment, Embroidery/Khatli flows, Neck-to-Khatli partial PCS (`Pending = Issued - Returned`), Combined Production Handoff gating, Cutting partial issues, Recycle Bin soft-delete/restore, and offline idempotency.
- **RLS & permission boundary tests** verifying Admin, Owner, and Cutting Master restrictions directly at the database level.
- Mobile (phone) + PC responsive verification in every phase.
- Isolate all tests from live/production data (note: existing legacy Express tests currently touch `data/kurti_factory.db`).
