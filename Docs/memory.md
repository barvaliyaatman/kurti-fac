# Project Memory

## Current Status
- **Project:** Kurti Factory Management App (single-factory internal web app)
- **Existing Code Baseline (Legacy Prototype — Migration NOT Started):**
  - Node.js (`v22.16.0`), Express `^4.21.2`, experimental `node:sqlite` (`data/kurti_factory.db`), React 18, Vite 5, `lucide-react`, plain CSS. Pure JavaScript/JSX.
  - Only basic Program/Color/Size CRUD and Color-level `fabric_entries` exist.
  - **NOT yet implemented:** Supabase, Material UI, Auth/RLS, Program separation (`2005-2`), Owner requests, multi-Program bills, Pending Stock, Embroidery/Khatli, Neck/Dupatta, Combined Production Handoff, Cutting, Reports, Audit/History ledger, Recycle Bin, or PWA/IndexedDB.
- **Phase Status:** **Phase 0 Complete** (all six docs reconciled, build + isolated tests verified, lint tooling deferred, Phase 1 blocking decisions finalized). Phase 1 has **not** started.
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
- Individual **mobile number + password** login via Supabase Auth; **no public registration**; **only Admin can create user accounts**.
- **Password reset:** Uses **mobile OTP verification**. Never expose Supabase `service_role` credentials in frontend code.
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
- **Programs:** Every Program is separate (`2005`, `2005-2`, `2005-3`). Never mix stock between Programs even with the same base Design Number. Each has its own Party, Program Date, Colors, user-defined size combinations (multiple per Program; shared pattern across Colors, Color-specific set quantities), quantities, and notes. No manual Design Total PCS field.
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
