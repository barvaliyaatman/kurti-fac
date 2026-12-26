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

## 1. Design + Program / Job Card
- Every Program is tracked separately (e.g., `2005`, `2005-2`, `2005-3`).
- Stock must **never** be mixed between Programs, even when they share the same base Design Number.
- Each Program has its own:
  - Party
  - Program Date
  - Colors
  - Size combinations
  - Quantities
  - Notes / Remarks
- There is **no** manual Design Total PCS field; totals are calculated from Color quantities where applicable.
- Size combinations are **user-defined**, not hard-coded.
- One Program can have multiple size combinations.
- The same size pattern is shared across Colors in a Program, while set quantities can differ by Color.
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
- **Neck** and **Dupatta** are components/purposes, **not** duplicate physical stock buckets.
- Use a stock-movement / ledger model. Do not silently overwrite or delete important stock history.
- Prevent duplicate stock movements and negative balances.

## 4. Embroidery & Khatli
### General Flow
- **Issue** to Embroidery or Khatli records: Program, Color, Fabric Type, meters, and issue date.
- **Return** records **return date only**; do **not** ask for returned meters or pieces.
- **Dupatta** always goes to **Embroidery**.
- **Neck** can go to **Embroidery** or **Khatli**, depending on the Program/Color.
- Neck and Dupatta meter quantities are entered **only once per Color**, not once per bill.
- Additional issues must create **separate history records**.
- Neck may go to Embroidery, return to Godown, and later go to Khatli.

### Special Neck-to-Khatli Flow (PCS Tracking)
- Record Program, Color, PCS issued, and issue date.
- Allow **partial PCS returns**.
- Record PCS returned and return date.
- Display **Total Issued**, **Total Returned**, and **Pending** (`Pending = Issued - Returned`).
- Returned PCS goes back into **Neck Stock**.
- **No** size-wise PCS tracking.

## 5. Combined Neck + Dupatta Production Issue
- Once **both** Neck (from Embroidery or Khatli) and Dupatta (from Embroidery) are back in Godown, **Admin** can select the Program/Design and mark both out of Godown for **Production** together.
- No additional meter or PCS entry is required for this combined handoff.
- Record date, user, and history.
- This is **only a Production handoff record**, not a full Stitching or Finishing workflow.

## 6. Cutting Management
- **Admin** issues fabric from Godown for Cutting.
- Issue granularity: **Program + Color + Fabric Type**.
- Normally all available Colors can be issued together.
- **Partial issue** is allowed when some Colors are still pending; Colors can be issued at different times.
- **Coral** and **Roman** can be issued separately.
- Record only the issued quantity / stock movement as required by the workflow.
- Once issued, it is **no longer Godown stock**.
- **Cutting Master** can view relevant cutting information and readiness, but **cannot** change stock or issue cutting.
- Do **not** introduce a cutting-completion workflow in the initial release.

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
