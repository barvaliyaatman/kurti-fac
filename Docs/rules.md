# AI Coding Rules

## Highest Priority
Do not change the approved factory workflow, roles, scope, or target stack without explicit user approval.

Before coding, read all six files inside `Docs/`:
1. `Docs/PRD.md`
2. `Docs/architecture.md`
3. `Docs/rules.md`
4. `Docs/phases.md`
5. `Docs/design.md`
6. `Docs/memory.md`

Inspect the actual repository before modifying it. Note that the current repo is a legacy Express + SQLite prototype; migration to Supabase + Material UI + PWA/IndexedDB has not started yet.

## JavaScript Only
- Use `.js` / `.jsx`.
- Do **NOT** create `.ts` / `.tsx`.
- Do **NOT** migrate to TypeScript without explicit approval.

## Approved Stack & Dependencies
- Target stack: React + Vite + **Material UI (MUI)**, JavaScript only, **Supabase PostgreSQL** (only final application database) + Supabase Auth (with RLS), PWA + IndexedDB (Admin-only offline), Vercel deployment.
- **Legacy SQLite rule:** Do **not** migrate existing SQLite prototype data. Preserve `data/kurti_factory.db` and related files unchanged for now (do not delete). Do **not** use SQLite for new application features.
- **Lint tooling:** Do not install ESLint or additional lint packages in Phase 0; consider separately later.
- **Never** install a new npm package without explicit approval.
- Do not replace libraries or introduce a new architecture (or microservices, queues, multi-tenancy, separate backup system) silently.

## Scope & Excluded Features
- Build **only** initial-release modules: Design + Program / Job Card (with Owner request & Admin approval), Fabric Entry + Pending Stock, Godown, Embroidery + Khatli, Neck + Dupatta Management, Combined Neck + Dupatta Production Issue, Cutting Management, Dashboard/search/reports/history/Recycle Bin, and Admin-only offline sync.
- Do **NOT** add excluded modules: Stitching, Finishing, Press, Packing, Dispatch, worker login/attendance/salary, public registration, or cutting-completion workflow.
- Do **NOT** re-introduce removed roles (Manager, Production Manager, Stitching Supervisor, Production Staff).
- Modify only required files; do not rewrite unrelated working features or delete files/migrations/tests without approval.

## Roles, Auth & Security
- Only three roles: `ADMIN`, `OWNER`, `CUTTING_MASTER`.
- Individual **mobile-number + password** login via Supabase Auth. **No public registration.** **No OTP — EVER** (no Phone/SMS/Email OTP, no magic links, no self-service password recovery).
- **Only Admin can create user accounts and reset passwords** (via protected server-side Edge Functions `admin-create-user` and `admin-reset-password`; never store or log plaintext passwords).
- Enforce permissions on the **server/database via Supabase RLS** and protected RPCs — never only in the UI.
- `ADMIN`: full access, user management, request approval, Recycle Bin restore & permanent delete of eligible records, offline sync.
- `OWNER`: View Only + create Order/Job Card requests (Admin approves before active). Requires Internet.
- `CUTTING_MASTER`: View Only for relevant Job Cards & cutting readiness; **cannot** change stock or issue cutting. Requires Internet.
- Never hardcode keys, credentials, tokens, or secrets. **Never** expose Supabase `service_role` credentials in frontend code or `VITE_*` variables. Validate all inputs server-side.

## Core Business Rules
- **Unified Issue Material Rules (Godown):** Issue Material starts from a selected Design + Color inside Godown using canonical ledger services (zero duplicate balance system): `GENERAL` allocates inside Godown to `NECK` or `DUPATTA`; `NECK` meters issue to `EMBROIDERY` or `KHATLI`; `NECK_PCS` sends to Handwork vendor strictly from Godown after Embroidery return (no direct `Embroidery → Handwork`); `DUPATTA` meters issue to `EMBROIDERY` only. Never issue more than available stock; partial returns always credit back to the matching Godown component.
- **Design Number, Two-Step Form & Size Combinations:** Program Number and Design Number are the **same** identifier (displayed as **Design Number** across the UI; internal DB columns `program_code` / `program_id` stay unchanged). Keep `2005`, `2005-2`, and `2005-3` strictly separate. On create, duplicate Design Numbers auto-suffix atomically (`2005` → `2005-2` → `2005-3`) under `pg_advisory_xact_lock` while keeping `2005` available if only `2005-2` exists; edit preserves the current Design Number and `base_design_no`. Step 1 collects Design Number, Party Name, Design Date, Length Type (`Long` / `Short`), and optional Remarks — **no manual Total PCS input**. Step 2 collects compact Color rows: Color Number (optional), Color Name (required), PCS (optional positive integer, independent of size combination), and a reusable **Size Combination** selector (defaults: `M-XXL`, `M-3XL`, `L-3XL`; quick-create in Design Form or manage in Settings; valid contiguous ordered ranges only; no duplicate labels or ranges; used combinations cannot be deleted — deactivate instead). **Total PCS is strictly derived as `SUM(color_pcs)` across all Colors (`NULL` if none entered).** Do not collect individual size-wise PCS or auto-distribute sizes.
- **Fabric & Bills:** Multi-Program bills, multi-Color Programs, multi-Fabric Type Colors, multi-bill Color/Fabric arrivals. Multiple meter lines with automatic totals. No roll numbers. Supplier/bill history retained.
- **Pending Stock:** Unassigned incoming fabric goes into Pending Stock and is assigned later without duplicating stock.
- **Fabric Types:** Flexible; do not create placeholder fabric types for unarrived fabric. Roman = Pant fabric (no PCS under current rule). Coral & Mal Chanderi = Kurti fabrics with PCS (PCS-sharing rule remains an Open Decision — do not invent it).
- **Stock Key:** Track by `Program → Color → Fabric Type → Location → Component` across `PENDING_STOCK`, `GODOWN`, `EMBROIDERY_PENDING`, `KHATLI_PENDING`, `HANDWORK_PENDING`, `PRODUCTION`, and `CUTTING`. Keep `METER` and `PCS` strictly separate (never convert meters into PCS).
- **Neck & Dupatta Component Stock:** Ordinary fabric enters Godown as `GENERAL`. Admin explicitly allocates `GENERAL → NECK` or `DUPATTA` inside Godown before issuing. Neck issues deduct only from `NECK`; Dupatta issues deduct only from `DUPATTA`.
- **Embroidery / Khatli & Handwork:** Dupatta always → Embroidery (no Khatli, no Handwork). Neck → Embroidery or Khatli. Partial meter returns credit back strictly to the matching Godown component (`NECK`/`DUPATTA`) and matching destination. Returned Neck PCS from Embroidery is recorded independently in exact physical PCS (e.g., 102 PCS received → +102 Neck PCS in Godown). Handwork uses Neck PCS only: `Godown (Neck PCS) → Handwork Vendor → Godown (Neck PCS)` (no direct Embroidery → Handwork).
- **Special Neck-to-Khatli Flow:** Record Program, Color, PCS issued, issue date. Partial PCS returns allowed (PCS returned + return date). Show issued, returned, and pending (`Pending = Issued - Returned`). Returned PCS goes back to Neck Stock. No size-wise PCS tracking.
- **Combined Neck + Dupatta Production Issue:** Work return receipts (`neck_pcs_receipts`, `handwork_receives`, `dupatta_pcs_receipts`) must credit Godown PCS first; Production Issue uses actual available Godown PCS (never meters, never fixed counts). Both Neck PCS and Dupatta PCS must be issued **together** in one atomic transaction directly to **`CUTTING`** (`GODOWN → CUTTING`; never routed through `PRODUCTION`). No direct Embroidery/Handwork → Cutting transfers. Cutting Master views issued records read-only.
- **Cutting:** Admin issues from Godown at `Program + Color + Fabric Type` level. Partial/staggered Color issues allowed; Coral & Roman may be issued separately. Issued stock leaves Godown immediately. No cutting-completion workflow.
- **Cutting Stock View (Read-Only):** Accessible read-only to `ADMIN`, `OWNER`, and `CUTTING_MASTER` via `rpc_list_cutting_stock()`, reading actual `CUTTING` balances from canonical `stock_balances` (separate Neck PCS and Dupatta PCS). Zero mutations, receipts, edits, deletions, or Cutting Completion/Consumption actions on this screen.

## Stock Safety, History & Recycle Bin
- Use an append-only **stock-movement / ledger** approach inside database transactions.
- **No negative balances.** **No duplicate stock movements.**
- **Never** silently overwrite or hard-delete important stock or Program history. Preserve old value, new value, reason (where applicable), user, and timestamp.
- Use soft-delete / **Recycle Bin** for recoverable deletions. **Admin** can restore soft-deleted records; **only Admin** can permanently delete eligible records. **Stock movement ledger/history must remain immutable and must never be permanently deleted.**
- Do **not** invent a separate backup feature.

## Main Fabric & Direct Issue Rules (Updated 2026-12-29 — Design-wise Main Fabric)
- Each **Design** may designate **only one active Main Fabric** (`programs.main_fabric_type`), shared across all Colors of that Design.
- Marking a Fabric Type as Main in any Color automatically applies that same Fabric Type as Main to all other Colors of that Design where it exists (including Colors added later).
- If a Color does **not** have the Design's Main Fabric Type, no different Fabric Type is automatically promoted to Main.
- Neck and Dupatta material may be issued **only** from the **Design's** designated Main Fabric. Non-main fabric types must never appear as issue options and must be blocked at both UI and database levels.
- **No intermediate General → Neck/Dupatta allocation step.** Issues deduct directly from the Main Fabric balance in Godown (`GODOWN GENERAL` → `EMBROIDERY_PENDING | KHATLI_PENDING`), and returns credit directly back to the same Main Fabric balance in Godown.
- Ready stock list on `Issue Material` must show strictly **one row per eligible Design + Color + Main Fabric** combination.

## Phase 2 Operational Reset Cutoff & Cutting Independence Rules
- Active operational views MUST filter history strictly after the latest committed `STOCK_RESET_ADJUSTMENT` timestamp retrieved dynamically from `ledger_transactions` via `rpc_get_operational_reset_cutoff()`. Never hardcode reset dates and never delete pre-reset immutable ledger/audit rows.
- `Issue Material` MUST list only Neck/Dupatta component rows with Godown balance `> 0`. Zero-stock components must never be issueable.
- `Cutting` and `Cutting Complete` record Design-level `SENT` / `COMPLETED` events ONLY — **no PCS quantity input** and **no Neck/Dupatta return prerequisite**. Marking a Design `Cutting Complete` must **never** auto-complete pending Neck or Dupatta returns.
- Prevent duplicate active Cutting sends and duplicate completion records (enforced at both UI and DB levels via row lock + unique partial index `uq_design_cutting_events_single_complete`).

## Offline Sync Rules (Admin Only)
- IndexedDB + PWA offline entry is **Admin-only**. Owner and Cutting Master require Internet.
- Every offline mutation must carry a unique `idempotency_key` enforced server-side to guarantee zero duplicate transactions on retry/reconnect.
- Surface pending/failed/conflict sync states clearly to Admin; never drop queued entries silently.

## UI & Mobile-First Rules
- **Mobile-first** responsive Material UI from the very first phase — PC remains fully usable.
- Compact, data-first factory UI. No oversized cards, no forced horizontal scrolling on phone, no full-page reloads after mutations.
- Prefer button-level loading; never block unrelated content after a local mutation.

## Forms & Error Handling
- Validate required fields, prevent duplicate submissions, preserve entered data after failures, and display errors near the relevant field.
- No empty catch blocks. Show clear, useful errors. Never expose stack traces, raw DB internals, or secrets.

## Testing
- Test every phase against an **isolated** test database/environment (never mutate production/live data).
- Cover: Program isolation, Owner request approval, multi-Program bills, Pending Stock assignment (no double count), general Embroidery/Khatli date-only returns, Neck-to-Khatli partial PCS, Combined Production handoff gating, partial Cutting issues, ledger non-negativity, Recycle Bin restore, RLS permission boundaries (Admin/Owner/Cutting Master), and Admin offline sync idempotency.

## Git
- Keep focused commits. Check `git status` and branch before major work. Never commit broken code. Never force-push unless explicitly requested.

## Ask Before Doing
- Resolving any Open Decision (do not assume missing business rules)
- Destructive changes or deleting files/data
- Installing dependencies or changing stack/libraries
- Changing workflows, roles, RLS model, or database migrations
- Global design changes

## Documentation
When a permanent decision changes, update `Docs/memory.md` and the affected document(s) so all six files stay consistent.
