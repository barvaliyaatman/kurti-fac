# Kurti Factory Management App — PRD

## Purpose
A mobile-first factory management web app (PWA for Admin) for tracking Kurti production from Design + Program / Job Card, Fabric Entry & Pending Stock, Godown, Embroidery & Khatli, Neck + Dupatta Management, Combined Neck + Dupatta Production Issue (handoff), through Cutting Issue.

## Primary Users & Roles
Only three roles exist in the initial release. All three log in individually using **mobile number + password** via **Supabase Auth**. There is **no public registration**, **no OTP (no Phone/SMS/Email OTP, no magic links, no self-service recovery)**, and **only Admin can create user accounts and reset passwords**. On the login screen, users are instructed: `"Password reset માટે Admin નો સંપર્ક કરો."`

- **Admin:** Full permissions across all modules. Creates/manages user accounts and permissions, approves Owner Order/Job Card requests, manages stock/issues/cutting, restores soft-deleted records and permanently deletes eligible records from Recycle Bin, and is the only role allowed to use offline entry and synchronization.
- **Owner:** View Only access across authorized records, plus the ability to create an **Order/Job Card request**. Admin must approve a request before it becomes an active Program. Requires Internet.
- **Cutting Master:** View Only access to relevant Job Cards and cutting readiness. Cannot change stock or issue cutting. Requires Internet.

All permissions must be enforced on the server/database (Supabase Row Level Security), not only in the UI.

## Initial Release Scope (Included)
1. Design + Program / Job Card (including Owner request & Admin approval)
2. Fabric Entry + Pending Stock
3. Godown
4. Embroidery + Khatli (general flow & special Neck-to-Khatli PCS flow)
5. Neck + Dupatta Management
6. Combined Neck + Dupatta Production Issue (handoff record)
7. Cutting Management (issue & readiness view)
8. Dashboard, search, reports, history, and Recycle Bin
9. Admin-only offline entry and synchronization (PWA + IndexedDB)

## Explicitly Excluded from Initial Release
- Stitching
- Finishing
- Press
- Packing
- Dispatch
- Worker login, attendance, and salary/payroll
- Public registration
- Separate backup feature (unless explicitly approved later)
- Multi-company / multi-tenant support
- Legacy unapproved roles (Manager, Production Manager, Stitching Supervisor, Production Staff)
- Piece-rate profiles, separate Design Master, disconnected Program module, Global Color Master
- Physical roll-number management
- Cutting-completion workflow
- Complex accounting/CRM

## 1. Design + Program / Job Card (Two-Step Form)
- **Terminology (confirmed):** **Program Number and Design Number are the SAME number** (displayed as **Design Number** throughout the UI; internal DB column `programs.program_code` stays unchanged to keep all foreign keys stable).
- Every Design is tracked separately (e.g., `2005`, `2005-2`, `2005-3`). Stock must **never** be mixed between Designs.
- **Step 1 — Basic Details:** Design Number (auto-suffixed on create if duplicate exists — e.g., `2005` → `2005-2` → `2005-3`; if only `2005-2` exists, `2005` remains available; edit preserves the current Design Number), Party Name, Design Date, Length Type (`Long` or `Short`), Remarks (optional). **No manual Total PCS input in Step 1.**
- **Step 2 — Colors, PCS & Size Combination:** Compact rows containing Color Number (optional), Color Name (required), PCS (independent of size range; positive whole number when entered), reusable **Size Combination** selector (default combinations: `M-XXL`, `M-3XL`, `L-3XL`; quick-create new combination directly from the form or manage/activate/deactivate in Settings; used combinations cannot be deleted), and Add/Remove Color actions. **Total PCS is automatically calculated as the sum of PCS across all Colors.** No individual size-wise PCS entry or automatic size distribution.
- **Unified Godown Management & Issue Material:** Inside the **Godown** page, Admin and Owner see the Design-wise stock list (`Designs`, `Total Colors`, clickable `Pending Colors`), Design Detail (`Design Date`, `Length`, derived `Total PCS`, Color PCS, Size Combination, Fabric Type-wise Rolls, Bill/Supplier/Date sources), separate `Pending Stock`, and unified `Issue & Return History`. Admin performs `General` allocation (`GENERAL → NECK/DUPATTA`), `Neck` meter issue (`EMBROIDERY`/`KHATLI`), `Neck PCS` Handwork send (`Godown → Handwork` only), and `Dupatta` meter issue (`EMBROIDERY` only) directly from a Color row via **Issue Material** — eliminating duplicate Material Allocation / Neck & Dupatta Issue sidebar items.
- **Navigation — Design List → Design Detail:** `Design List` shows Design Number, Party Name, Design Date, Total Colors, Received / Pending Colors, Total PCS (when available), and compact Godown summary. Clicking a Design opens its dedicated `Design Detail` page with Design metadata, Size Combinations, Total Colors, derived Total PCS, expandable Color sections (`Color → Fabric Type → Compact Rolls` with traceable Bill / Supplier / Date and zero physical Roll Numbers), and Admin-only Edit / Fabric Entry / Safe Delete (Recycle Bin).
- **Step 2 — Colors, Sizes & PCS:** Multiple Colors per Design. Each Color has optional Color Number, required Color Name, required Color PCS, selectable sizes (`M`, `L`, `XL`, `XXL`, `3XL`, `4XL`), explicit size-wise PCS (no equal-split guessing; clear mismatch check between Color PCS and size-wise sum), and optional Remarks.
- Owner can submit an Order/Job Card **request**; it does not affect active production/stock until **Admin approves** it.

*(See Open Decisions for whether a distinct `Program No.` field is stored separately from `Design No.`, and the exact request edit/cancel/reject lifecycle.)*

## 2. Fabric Entry & Pending Stock
- **Bills & Receipts:**
  - One bill can contain fabric for multiple Programs.
  - One Program can contain multiple Colors.
  - One Color can contain multiple Fabric Types.
  - One Color / Fabric Type can arrive through multiple bills.
  - Supplier and bill history must be retained.
  - Each receipt supports multiple meter lines; totals are calculated automatically.
  - No physical roll number is required.
- **Pending Stock:**
  - Unassigned incoming fabric must be entered into **Pending Stock** and assigned later to a specific Program → Color → Fabric Type **without duplicating stock**.
- **Fabric Types:**
  - Fabric Types are flexible (user-defined as stock arrives).
  - Do **not** create placeholder fabric types for fabric that has not arrived.
  - **Roman** is mainly Pant fabric and does **not** receive PCS under the current rule.
  - **Coral** and **Mal Chanderi** are Kurti fabrics associated with PCS.

*(See Open Decisions for the Coral + Mal Chanderi PCS-sharing rule and whether Party/Supplier are free text or reusable masters.)*

## 3. Stock Locations & Ledger Rules
- Stock is tracked separately by **Program → Color → Fabric Type**.
- Locations include: **Pending Stock**, **Godown**, **Embroidery Pending**, **Khatli Pending**, **Production**, and **Cutting** as required.
- **Neck** and **Dupatta** are separate components inside Godown (`GENERAL`, `NECK`, `DUPATTA`) backed by `stock_balances` — never mixed together. Ordinary fabric enters as `GENERAL` and is explicitly allocated to `NECK` or `DUPATTA` inside Godown before issue.
- **Meters** (`balance_meter`) and **PCS** (`balance_pcs`) are strictly separate units. Never convert meters into PCS or mix their balances.
- Use a stock-movement / ledger model. Do not silently overwrite or delete important stock history.
- Prevent duplicate stock movements and negative balances.

## 4. Embroidery & Khatli
### General Flow
- **Issue** to Embroidery or Khatli records: Program, Color, Fabric Type, meters, and issue date.
- **Return** supports partial meter-based returns (Issued / Returned / Outstanding) returning strictly to the matching Godown component (`NECK` → `GODOWN NECK`, `DUPATTA` → `GODOWN DUPATTA`, never `GENERAL`) and matching original destination.
- **Dupatta** always goes to **Embroidery**.
- **Neck** can go to **Embroidery** or **Khatli**, depending on the Program/Color.
- Additional issues create **separate history records**.

### Returned Neck PCS from Embroidery & Handwork Flow (PCS Only)
- When embroidered Neck pieces return physically, **Admin** records exact **Returned Neck PCS** (e.g., `102 PCS` received increases Godown Neck PCS stock by exact `102 PCS`), independently of meter returns and with zero meter-to-PCS conversion.
- **Handwork** applies strictly to **NECK PCS only** (no Dupatta, no meters):
  `Godown (Neck PCS) → Handwork Vendor → Godown (Neck PCS)`.
- Direct Embroidery → Handwork transfer is **not** allowed.
- Partial Handwork receives are supported (`Pending = Issued - Received`).

### Special Neck-to-Khatli Flow (PCS Tracking)
- Record Program, Color, PCS issued, and issue date.
- Allow **partial PCS returns**.
- Record PCS returned and return date.
- Display **Total Issued**, **Total Returned**, and **Pending** (`Pending = Issued - Returned`).
- Returned PCS goes back into **Neck Stock**.
- **No** size-wise PCS tracking.

## 5. Combined Neck + Dupatta Production Issue
- **Work Return Receipts vs. Production Issue:** Actual returned **Neck PCS** (from Embroidery/Handwork) and **Dupatta PCS** (from Embroidery) are first received back into Godown as separate PCS balances. Production Issue does **not** recount or convert meters into PCS.
- Once **both** Neck PCS and Dupatta PCS are available in Godown for the selected Program/Color, **Admin** issues **both together** in ONE atomic Production Issue transaction directly to **`CUTTING`** (`GODOWN → CUTTING`; never routed through `PRODUCTION`).
- Neck-only or Dupatta-only Production Issues are not allowed; direct Embroidery → Cutting and Handwork → Cutting transfers are not allowed.
- Cutting Master can view issued Production records read-only. This is a handoff record only (no Stitching/Finishing workflow).

## 6. Cutting Management
- **Admin** issues fabric from Godown for Cutting.
- Issue granularity: **Program + Color + Fabric Type**.
- Normally all available Colors can be issued together.
- **Partial issue** is allowed when some Colors are still pending; Colors can be issued at different times.
- **Coral** and **Roman** can be issued separately.
- Record only the issued quantity / stock movement as required by the workflow.
- Once issued, it is **no longer Godown stock**.
- **Cutting Master** can view relevant cutting information and readiness, but **cannot** change stock or issue cutting.
- **Cutting Stock View (Read-Only):** Displays actual `CUTTING` stock balances from `stock_balances` grouped by Program/Design → Color with separate `Neck Available PCS` and `Dupatta Available PCS`, exact Program search, Color filter, and Production Issue history. Strictly read-only for `ADMIN`, `OWNER`, and `CUTTING_MASTER` (no stock creation, edits, or Cutting Completion/Consumption in initial release).
- Provide a **Cutting** workflow (`Cutting` page) where Admin marks a Design as sent to Cutting (no PCS quantity input, no Neck/Dupatta prerequisite) and a **Cutting Complete** workflow (`Cutting Complete` page) where Admin marks a sent Design complete (no PCS quantity input; never auto-completes pending Neck/Dupatta returns). Completed history stays preserved on a separate tab.
- Provide standalone **Issue Material** and **Return Material** pages for Neck & Dupatta tracking (`Neck -> Embroidery/Khatli`, `Dupatta -> Embroidery only`), showing only positive-stock components as issueable and filtering active history strictly after the latest `STOCK_RESET_ADJUSTMENT` reset cutoff.
- Provide a **Dashboard** with 4 clickable operational metrics: Pending Neck/Dupatta Issue, Pending Neck/Dupatta Return, Designs Sent to Cutting, and Cutting Complete Designs.

## 7. Dashboard, Search, Reports, History & Recycle Bin
- Provide search across Programs/Design, Party, Color, Supplier/Bill, Fabric Type, and Dates as relevant.
- Provide Dashboard overview, operational Reports, and immutable movement/audit History (old value, new value, reason where applicable, user, timestamp).
- Provide a **Recycle Bin** for recoverable deletions rather than silent hard deletes. **Admin** can restore soft-deleted records, and **only Admin** can permanently delete eligible records. **Stock movement ledger/history must remain immutable and must never be permanently deleted.** Retention period should be configurable (see Open Decisions).
- Exact Dashboard metrics, Report columns, and export formats are tracked under Open Decisions.

## 8. Offline & Connectivity
- **Admin only:** PWA + IndexedDB offline entry and safe synchronization without duplicate transactions.
- **Owner & Cutting Master:** Require active Internet connection (online-only).

## 9. UI & Responsiveness
- **Mobile-first** responsive web UI from the beginning (not deferred to a later phase), built with **Material UI (MUI)** on React + Vite.
- Compact, touch-friendly, Design/Program-wise lists with drill-down on phone; no forced wide tables or oversized cards.
- Full usability on PC with wider tables and faster data entry.
- Same backend/database rules and workflows on both phone and PC.

## 10. Open Decisions
1. **Coral + Mal Chanderi PCS-sharing rule:** How PCS is split, shared, or counted when both fabrics appear on the same Program/Color.
2. **Program Number vs. Design Number:** Whether a distinct `Program No.` field is stored separately from `Design No.` (e.g., alongside separate Program IDs like `2005`, `2005-2`, `2005-3`).
3. **Party, Supplier & Vendor masters:** Whether Party, Supplier, and Embroidery/Khatli Vendor should be reusable master tables or free text (and whether vendor is mandatory on issues).
4. **Extra fabric issue vs. available stock balance:** How to handle issuing more meters than currently recorded in Godown while preventing negative balances (strict block vs. explicit adjustment entry).
5. **Ghodi Bhari & Astar applicability:** Earlier drafts referenced optional Ghodi Bhari and Astar; confirm whether either belongs in the initial release and under what rules.
6. **Owner request lifecycle:** Exact rules for editing, cancelling, rejecting, and viewing rejected/pending Order/Job Card requests.
7. **Recycle Bin eligible entities & retention period:** Which exact record types are eligible for permanent deletion and the configurable retention period (if any). *(Resolved: Admin restores soft-deleted records; only Admin permanently deletes eligible records; stock movement ledger/history is immutable and never permanently deleted.)*
8. **Offline conflict resolution:** Exact behavior when an Admin's queued IndexedDB transaction conflicts with newer server state during sync.
9. **Dashboard widgets & Report columns:** Final metrics, filters, columns, and export formats (if any).

## Success Criteria
- Admin, Owner, and Cutting Master log in with mobile number + password with server/DB-enforced permissions (RLS).
- Owner can view and submit Order/Job Card requests; Admin approves them into separate Programs (never mixing stock).
- Bills with multi-Program/multi-Color/multi-Fabric Type receipts and Pending Stock assignments work without duplicating or losing stock.
- General Embroidery/Khatli issues/returns, Neck-to-Khatli partial PCS tracking, Combined Neck + Dupatta Production handoff, and partial Cutting issues maintain an accurate, non-negative ledger with full history and Recycle Bin.
- Admin can record entries offline and sync safely without duplicate movements.
