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
- **Programs:** Every Program is separate (e.g., `2005`, `2005-2`, `2005-3`). Never mix stock between Programs even with the same base Design Number.
- **Sizes:** User-defined size combinations; multiple combinations per Program allowed; shared pattern across Colors with Color-specific set quantities. No manual Design Total PCS field.
- **Fabric & Bills:** Multi-Program bills, multi-Color Programs, multi-Fabric Type Colors, multi-bill Color/Fabric arrivals. Multiple meter lines with automatic totals. No roll numbers. Supplier/bill history retained.
- **Pending Stock:** Unassigned incoming fabric goes into Pending Stock and is assigned later without duplicating stock.
- **Fabric Types:** Flexible; do not create placeholder fabric types for unarrived fabric. Roman = Pant fabric (no PCS under current rule). Coral & Mal Chanderi = Kurti fabrics with PCS (PCS-sharing rule remains an Open Decision — do not invent it).
- **Stock Key:** Track by `Program → Color → Fabric Type` across locations (Pending Stock, Godown, Embroidery Pending, Khatli Pending, Production, Cutting).
- **Neck & Dupatta:** Components/purposes, not duplicate physical stock buckets. Meter quantities entered once per Color (not per bill). Additional issues create separate history records.
- **Embroidery / Khatli (General):** Issue records Program, Color, Fabric Type, meters, issue date. Return records **return date only** (do not prompt for returned meters/PCS). Dupatta always → Embroidery. Neck → Embroidery or Khatli (may return to Godown and later go to Khatli).
- **Special Neck-to-Khatli Flow:** Record Program, Color, PCS issued, issue date. Partial PCS returns allowed (PCS returned + return date). Show issued, returned, and pending (`Pending = Issued - Returned`). Returned PCS goes back to Neck Stock. No size-wise PCS tracking.
- **Combined Neck + Dupatta Production Issue:** Only when both are back in Godown. Admin marks both out together; no extra meter/PCS entry; record date, user, history. Handoff record only (not Stitching/Finishing).
- **Cutting:** Admin issues from Godown at `Program + Color + Fabric Type` level. Partial/staggered Color issues allowed; Coral & Roman may be issued separately. Issued stock leaves Godown immediately. No cutting-completion workflow.

## Stock Safety, History & Recycle Bin
- Use an append-only **stock-movement / ledger** approach inside database transactions.
- **No negative balances.** **No duplicate stock movements.**
- **Never** silently overwrite or hard-delete important stock or Program history. Preserve old value, new value, reason (where applicable), user, and timestamp.
- Use soft-delete / **Recycle Bin** for recoverable deletions. **Admin** can restore soft-deleted records; **only Admin** can permanently delete eligible records. **Stock movement ledger/history must remain immutable and must never be permanently deleted.**
- Do **not** invent a separate backup feature.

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
