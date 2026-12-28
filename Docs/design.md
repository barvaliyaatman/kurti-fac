# Design System & UI Rules

## Product Vision
A **mobile-first** professional factory management web app (PWA for Admin). Practical, fast, compact, and data-focused — not a marketing site.

## Target UI Library
- **Target:** **Material UI (MUI)** on React + Vite (**JavaScript only**, `.js`/`.jsx`).
- **Existing baseline note:** The legacy Express + SQLite prototype currently uses plain CSS custom properties in `src/index.css` and `lucide-react`. Migration to MUI happens in Phase 1.

## Core Principles
1. Clarity over decoration.
2. Data first (Program → Color → Fabric Type drill-down).
3. **Mobile-first from day one** (not deferred to a later phase), fully usable on PC.
4. Consistency across modules.
5. Immediate feedback without full-page reloads (button-level loading).
6. Role-aware UI (always backed by server/DB RLS enforcement).

## Theme (Light Professional Factory Theme)
Configure in MUI `createTheme()` (matching baseline tokens):
```js
primary:    '#2563eb' (hover '#1d4ed8')
background: '#f7f8fa'
surface:    '#ffffff'
surfaceMuted: '#f1f3f5'
border:     '#e2e5e9'
textMain:   '#17202a'
textMuted:  '#667085'
success:    '#16a34a'
warning:    '#d97706'
error:      '#dc2626'
info:       '#2563eb'
```

## Typography & Spacing
- Font: `Inter, system-ui, sans-serif`
- Page title: 22–28px | Section: 16–20px | Body: 14–16px | Meta: 12–14px
- Spacing scale: 4, 8, 12, 16, 20, 24, 32px
- Radius: Inputs/buttons ~8px, cards 10–12px, status chips fully rounded.

## Status Indicators (Always Include Text, Never Color Alone)
- **Green:** Active / Approved / Returned / In Godown / Ready
- **Amber:** Pending Approval / Pending Stock / Partial / Pending Return
- **Red:** Rejected / Error / Invalid / Deleted (Recycle Bin)
- **Blue:** In Progress / Embroidery Pending / Khatli Pending / Handed to Production / Issued to Cutting

## Role-Based UI & Navigation
Show only controls authorized for the logged-in role (and never rely on hiding UI as the only security control — Supabase RLS enforces access). Auth screens support **mobile number + password** login only (no public registration / signup screen, **no OTP or Forgot Password recovery flow**). The login screen displays `"Password reset માટે Admin નો સંપર્ક કરો."`; only Admin creates accounts and resets passwords.

- **Admin:** Full navigation — Dashboard, Programs / Job Cards (incl. Requests), Fabric & Pending Stock, Godown, Embroidery & Khatli, Neck & Dupatta / Production Issue, Cutting, Reports & History, Recycle Bin (restore soft-deleted; permanently delete **eligible** records only — never immutable stock ledger/history), Users & Settings (plus Offline Sync status badge).
- **Owner:** View Only navigation + **"New Order / Job Card Request"** action. No stock edit, issue, cutting, Recycle Bin restore, or user-management buttons. Shows online-required message if offline.
- **Cutting Master:** Focused read-only navigation — relevant Job Cards and Cutting Readiness only. No stock mutation or cutting-issue buttons. Shows online-required message if offline.

**Responsive Navigation:**
- **Mobile:** Compact bottom navigation for top daily sections + `More` drawer for secondary items (Reports, History, Recycle Bin, Users/Settings).
- **PC / Desktop:** Collapsible sidebar grouped logically: Dashboard, Programs & Requests, Fabric & Godown, Embroidery & Khatli / Neck & Dupatta, Cutting, Reports & History, Recycle Bin, Admin (Users/Settings).

*(Do not include navigation items for excluded modules: Stitching, Finishing, Press, Packing, Dispatch, Attendance, or Salary.)*

## Layout Patterns
- **Main lists are Design-wise** (Program Number = Design Number; displayed as **Design Number** across forms, tables, filters, and selectors; never mix `2005` and `2005-2`):
  ```text
  2005   — Party A — 3 Colors — Partial Ready
  2005-2 — Party B — 2 Colors — In Godown
  ```
  Drill down into **Program → Color → Fabric Type** for details.
- **Mobile:** Compact cards, touch-friendly controls (≥44px tap targets), no horizontal scrolling, no oversized cards, filter sheets/dialogs.
- **PC:** MUI tables/data grids where multi-column scanning speeds up entry.

## Forms & Quantity Display
- Group fields logically; never ask for data that is not known yet (e.g., no manual Design Total PCS field; no returned meters/PCS on general Embroidery/Khatli returns; no extra meter/PCS entry on Combined Neck + Dupatta Production Issue; no size-wise PCS on Neck-to-Khatli flow; no roll numbers; no placeholder Fabric Types).
- Navigation hierarchy for Designs: **Design List → Design Detail → Color (expandable) → Fabric Type → Compact Rolls** (showing traceable Bill / Supplier / Date source lines without physical Roll Numbers).
- **Godown** houses the unified Design-wise management list, Design Detail, Color Fabric Type-wise Rolls, single **Issue Material** dialog, and post-reset **Issue & Return History**. Dedicated standalone workflow pages complement Godown without duplicating business logic:
  - **Dashboard:** 4 clickable live workflow metrics (`Pending Neck / Dupatta Issue`, `Pending Neck / Dupatta Return`, `Designs Sent to Cutting`, `Cutting Complete Designs`).
  - **Issue Material:** Pending positive-stock Neck & Dupatta issue queue (preselectable from Godown & Design Detail) + post-reset issue history.
  - **Return Material:** Active post-reset issues with outstanding returns, partial return dialog, and Embroidery Neck/Dupatta PCS receipt actions.
  - **Cutting:** Designs not yet sent to Cutting; Admin confirms Send (no PCS field, independent of Neck/Dupatta status).
  - **Cutting Complete:** Designs awaiting completion + Completed history tab (no PCS field, never auto-completes Neck/Dupatta returns).
- Clear inline meter/PCS blocks:
  - Fabric Receipt: Multiple meter lines → auto-calculated Total Meters.
  - Neck-to-Khatli PCS: `Issued`, `Returned`, `Pending (Issued - Returned)`.
  - Cutting Readiness: Color-by-Color & Fabric Type status (Godown / Pending / Issued to Cutting; Coral & Roman clearly distinct).
- Show validation errors near the relevant field; preserve entered data on failures; prevent duplicate submits.

## Offline & Connectivity Indicators
- **Admin:** Persistent compact sync indicator showing `Online`, `Offline (Queuing Locally)`, `Syncing (N)`, or `Sync Issues (N)` with a queue drawer to inspect pending/failed entries.
- **Owner / Cutting Master:** Clear banner when offline explaining that Internet is required and disabling request/action submissions.

## Loading, Empty & Error States
- Use button-level loading indicators; avoid full-screen blocking spinners after local saves.
- Empty states explain what is missing and the next allowed action for the user's role.
- Error states show actionable, human-readable messages without stack traces or internal DB errors.

## Accessibility & Motion
- Good contrast, visible labels, visible focus rings, keyboard navigation on PC, touch-friendly targets on phone.
- Subtle 150–200ms transitions only; avoid heavy animation.

## Don't
- Huge cards or decorative dashboards
- Mixing separate Programs (e.g., `2005` and `2005-2`)
- Flat Color lists across many Programs
- Desktop-only wide tables forced onto phones
- Full-page reloads after mutations
- Adding UI for excluded modules (Stitching, Finishing, Press, Packing, Dispatch, Workers)
- Asking for fields excluded by the workflow (general return meters/PCS, combined handoff meters/PCS, roll numbers, size-wise Neck-to-Khatli PCS, cutting completion)
