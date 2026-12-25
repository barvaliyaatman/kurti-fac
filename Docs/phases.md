# Development Phases

> Complete, test, and verify each phase before starting the next.
> **Cross-cutting requirements in EVERY phase:** Mobile-first responsive Material UI (phone + PC), JavaScript only (`.js`/`.jsx`), Supabase Auth + RLS enforcement, input validation, immutable audit/history logging, non-negative stock checks, and isolated tests.

---

## Phase 0 — Baseline Audit & Documentation Alignment
- [x] Inspect repository and existing prototype stack (Express + SQLite + React 18 + Vite).
- [x] Audit and align all six docs (`PRD.md`, `architecture.md`, `rules.md`, `phases.md`, `design.md`, `memory.md`) to confirmed decisions.
- [x] Resolve blocking Phase 0 decisions required before Phase 1 foundation work (Supabase PostgreSQL only / no SQLite migration, preserve `data/kurti_factory.db*`; Supabase Auth mobile + password, Admin-only account creation, mobile OTP password reset; Recycle Bin restore/delete/immutable ledger rules; lint tooling deferred).
- [x] Confirm build and isolated test scripts (`npm run build` passed, `npm test` 8/8 passed on isolated temp DB, `npm run test:e2e` 6/6 passed on isolated temp DB, live DB untouched). *Lint tooling deferred by decision — no ESLint installed in Phase 0.*
**Done:** Docs are reconciled, existing baseline and build/isolated tests are verified, and Phase 1 blocking decisions are recorded.

> **Baseline reality check (not yet migrated):** An early Express + `node:sqlite` prototype currently exists with basic `programs`, `program_colors`, `color_size_breakup`, and `fabric_entries` CRUD. `data/kurti_factory.db*` is preserved unchanged and **must not** be migrated or deleted. SQLite must **not** be used for new features. Do **not** mark Phases 1–10 complete based on the legacy prototype.

---

## Phase 1 — Foundation Migration: Supabase, Auth/RLS, MUI Shell & Core Schema
- [x] SQLite data disposition confirmed in Phase 0 (do not migrate; preserve `data/kurti_factory.db*` unchanged; Supabase PostgreSQL only).
- [ ] Set up Supabase project (PostgreSQL + Auth + SMS/OTP provider for mobile OTP password reset) and Vercel environment configuration (never expose `service_role` credentials in frontend code).
- [ ] Install/configure Material UI (MUI) and remove/replace legacy styling only after approval.
- [ ] Configure mobile-number + password login via Supabase Auth (**no public registration**; **Admin-only account creation** via protected server-side/Edge Function; **mobile OTP password reset**).
- [ ] Implement roles: `ADMIN`, `OWNER`, `CUTTING_MASTER` with `profiles` table and deny-by-default **RLS policies**.
- [ ] Admin user account & permission management screen.
- [ ] Core ledger, `audit_logs` (old value, new value, reason, user, timestamp), and soft-delete (`deleted_at`, `deleted_by`, `delete_reason`) schema foundation.
- [ ] Mobile-first responsive MUI navigation shell (role-scoped for Admin, Owner, Cutting Master).
- [ ] Set up isolated test environment and verify RLS boundaries.
**Done:** All three roles log in securely, RLS blocks unauthorized mutations at DB level, and base shell runs on phone/PC and Vercel.

---

## Phase 2 — Design + Program / Job Card & Owner Requests
- [ ] Separate Program records (e.g., `2005`, `2005-2`, `2005-3`) with strict stock isolation.
- [ ] Fields: Party, Program Date, Colors, user-defined size combinations (multiple per Program; shared pattern across Colors, Color-specific set quantities), notes/remarks.
- [ ] Automatic total calculation (no manual Design Total PCS field).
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

## Explicitly Out of Scope (Not Planned for Initial Release)
- Stitching, Finishing, Press, Packing, Dispatch
- Worker login, attendance, salary/payroll
- Public registration, multi-tenancy, separate backup feature
- Cutting-completion workflow

## Key Open Decisions & Prerequisites for Upcoming Phases
See full list in [Docs/PRD.md](file:///d:/project/Kurti_Factory/Docs/PRD.md#10-open-decisions) and [Docs/memory.md](file:///d:/project/Kurti_Factory/Docs/memory.md#open-decisions).
- **Phase 1 technical prerequisite (not a business blocker):** Provision Supabase project and configure an SMS/OTP provider for mobile OTP password reset; decide whether to formalize Recycle Bin retention period now or keep configurable.
- Before Phase 2: Distinct `Program No.` field vs. `Design No.`; Owner request edit/cancel/reject lifecycle; Party master vs. free text.
- Before Phase 3: Coral + Mal Chanderi PCS-sharing rule; Supplier master vs. free text; extra fabric issue vs. available stock validation.
- Before Phase 4/7: Vendor field rules; `Ghodi Bhari` / `Astar` applicability (if any).
- Before Phase 8/9: Final Dashboard/Report columns; Recycle Bin eligible entities & retention period; offline conflict resolution policy.
