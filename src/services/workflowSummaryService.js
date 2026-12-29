/**
 * Single shared calculation helpers derived strictly from canonical Supabase data
 * (`programs`, `program_colors`, `rpc_list_godown_stock`, `rpc_list_neck_dupatta_issues`,
 *  `rpc_list_cutting_workflow`). Never creates parallel stock balances.
 */

import { buildDirectMainFabricIssueRows } from './neckDupattaService.js';

const round3 = (n) => Number(Number(n || 0).toFixed(3));

/**
 * Computes consistent Dashboard summary counts AND Design-wise overview
 * (strictly NO General / Neck / Dupatta meter totals on Dashboard, and NO
 *  Cutting Completed count).
 */
export function buildDashboardOverview({
  programs = [],
  programColors = [],
  godownRows = [],
  issues = [],
  cuttingStatuses = [],
} = {}) {
  const activePrograms = Array.isArray(programs) ? programs : [];
  const activeProgramIds = new Set(activePrograms.map((p) => p.id));

  const colorsByProgram = new Map();
  let totalColors = 0;
  for (const c of programColors || []) {
    if (!c?.program_id || !activeProgramIds.has(c.program_id)) continue;
    totalColors += 1;
    if (!colorsByProgram.has(c.program_id)) colorsByProgram.set(c.program_id, []);
    colorsByProgram.get(c.program_id).push(c);
  }

  // Distinct available Fabric Types per Design from canonical Godown stock rows
  const fabricTypesByProgram = new Map();
  for (const g of godownRows || []) {
    if (!g?.program_id || !activeProgramIds.has(g.program_id)) continue;
    const generalM = Number(g.general_meters ?? 0);
    const neckM = Number(g.neck_meters ?? 0);
    const dupM = Number(g.dupatta_meters ?? 0);

    if (generalM > 0 || neckM > 0 || dupM > 0) {
      if (!fabricTypesByProgram.has(g.program_id)) fabricTypesByProgram.set(g.program_id, new Map());
      const ft = typeof g.fabric_type === 'string' && g.fabric_type.trim() ? g.fabric_type.trim() : '';
      if (ft) {
        const key = ft.toLowerCase();
        if (!fabricTypesByProgram.get(g.program_id).has(key)) {
          fabricTypesByProgram.get(g.program_id).set(key, ft);
        }
      }
    }
  }

  // Consistent with Issue Material: eligible Design Main Fabric rows available directly in Godown
  const eligibleMainRows = buildDirectMainFabricIssueRows(godownRows, programColors, activePrograms)
    .filter((r) => activeProgramIds.has(r.program_id));
  const pendingNeckIssue = eligibleMainRows.length;
  const pendingDupattaIssue = eligibleMainRows.length;

  // Outstanding returns strictly by component (independent of Cutting status)
  let pendingNeckReturn = 0;
  let pendingDupattaReturn = 0;
  for (const i of issues || []) {
    if (!i) continue;
    const pending = Math.max(Number(i.outstanding_meters ?? (Number(i.meter_qty || 0) - Number(i.total_returned_meters || 0))), 0);
    if (pending > 0) {
      if (i.material_type === 'DUPATTA') pendingDupattaReturn += 1;
      else if (i.material_type === 'NECK') pendingNeckReturn += 1;
    }
  }

  // Strictly Sent to Cutting count ONLY (do NOT show Cutting Completed count)
  const sentToCutting = (cuttingStatuses || []).filter(
    (cs) => cs?.is_sent || cs?.cutting_status === 'SENT'
  ).length;

  // Design-wise Stock Overview (NO meter totals displayed or summed across designs!)
  const designStockOverview = activePrograms
    .map((p) => {
      const cols = colorsByProgram.get(p.id) || [];
      const ftMap = fabricTypesByProgram.get(p.id);
      const fabricTypes = ftMap ? [...ftMap.values()].sort((a, b) => a.localeCompare(b)) : [];
      const colorNames = cols.map((c) => c.color_name).filter(Boolean);
      return {
        program_id: p.id,
        program_code: p.program_code,
        party_name: p.party_name || '',
        fabric_types: fabricTypes,
        color_count: cols.length,
        color_names: colorNames,
        has_stock: fabricTypes.length > 0,
      };
    })
    .sort((a, b) =>
      (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    );

  return {
    summary: {
      totalDesigns: activePrograms.length,
      totalColors,
      pendingNeckIssue,
      pendingDupattaIssue,
      pendingNeckReturn,
      pendingDupattaReturn,
      sentToCutting,
    },
    designStockOverview,
  };
}

/**
 * Computes per-Color Neck & Dupatta issue/return/pending summary for a single Design
 * so Design Detail matches Issue Material & Return Material identically.
 */
export function buildDesignColorComponentStats({
  programId,
  godownRows = [],
  issues = [],
} = {}) {
  const byColor = new Map();
  const ensure = (colorId) => {
    if (!byColor.has(colorId)) {
      byColor.set(colorId, {
        neck_available_m: 0,
        neck_issued_m: 0,
        neck_returned_m: 0,
        neck_pending_m: 0,
        dupatta_available_m: 0,
        dupatta_issued_m: 0,
        dupatta_returned_m: 0,
        dupatta_pending_m: 0,
        general_available_m: 0,
      });
    }
    return byColor.get(colorId);
  };

  for (const g of godownRows || []) {
    if (programId && g.program_id !== programId) continue;
    if (!g.program_color_id) continue;
    const st = ensure(g.program_color_id);
    st.general_available_m = round3(st.general_available_m + Number(g.general_meters ?? 0));
    st.neck_available_m = round3(st.neck_available_m + Number(g.neck_meters ?? 0));
    st.dupatta_available_m = round3(st.dupatta_available_m + Number(g.dupatta_meters ?? 0));
  }

  for (const i of issues || []) {
    if (programId && i.program_id !== programId) continue;
    if (!i.program_color_id) continue;
    const st = ensure(i.program_color_id);
    const issued = Number(i.meter_qty || 0);
    const returned = Number(i.total_returned_meters || 0);
    const pending = Math.max(Number(i.outstanding_meters ?? (issued - returned)), 0);
    if (i.material_type === 'DUPATTA') {
      st.dupatta_issued_m = round3(st.dupatta_issued_m + issued);
      st.dupatta_returned_m = round3(st.dupatta_returned_m + returned);
      st.dupatta_pending_m = round3(st.dupatta_pending_m + pending);
    } else if (i.material_type === 'NECK') {
      st.neck_issued_m = round3(st.neck_issued_m + issued);
      st.neck_returned_m = round3(st.neck_returned_m + returned);
      st.neck_pending_m = round3(st.neck_pending_m + pending);
    }
  }

  return byColor;
}

/**
 * Builds per-Color Neck & Dupatta ISSUE-ONLY logs for the Fabric Diary Design Detail page.
 * - Preserves every individual issue entry separately (never merges distinct dates).
 * - Excludes ALL return fields (returned meters, return dates, return history).
 */
export function buildDesignColorIssueLogs({ programId, issues = [] } = {}) {
  const byColor = new Map();
  const ensure = (colorId) => {
    if (!byColor.has(colorId)) {
      byColor.set(colorId, {
        neck_total_issued_m: 0,
        neck_entries: [],
        dupatta_total_issued_m: 0,
        dupatta_entries: [],
      });
    }
    return byColor.get(colorId);
  };

  for (const i of issues || []) {
    if (programId && i.program_id !== programId) continue;
    if (!i.program_color_id) continue;
    const qty = Number(i.meter_qty || 0);
    if (!Number.isFinite(qty) || qty <= 0) continue;

    const bucket = ensure(i.program_color_id);
    const entry = {
      id: i.id,
      issue_date: i.issue_date || '',
      meter_qty: round3(qty),
      destination: i.destination || '',
      fabric_type: i.fabric_type || '',
      created_at: i.created_at || '',
    };

    if (i.material_type === 'DUPATTA') {
      bucket.dupatta_total_issued_m = round3(bucket.dupatta_total_issued_m + qty);
      bucket.dupatta_entries.push(entry);
    } else if (i.material_type === 'NECK') {
      bucket.neck_total_issued_m = round3(bucket.neck_total_issued_m + qty);
      bucket.neck_entries.push(entry);
    }
  }

  const sortEntries = (a, b) =>
    (a.issue_date || '').localeCompare(b.issue_date || '') ||
    (a.created_at || '').localeCompare(b.created_at || '');

  for (const bucket of byColor.values()) {
    bucket.neck_entries.sort(sortEntries);
    bucket.dupatta_entries.sort(sortEntries);
  }

  return byColor;
}

/**
 * Groups issued material entries by Design for the Return Material page so:
 * - A Design appears in `pendingDesigns` if ANY of its Neck OR Dupatta returns remain pending.
 * - A Design appears in `completedDesigns` ONLY when ALL issued Neck AND Dupatta quantities
 *   are fully returned (keeps full component-wise status & history intact).
 * - Independent of Cutting status.
 */
export function partitionReturnDesigns(issues = []) {
  const byDesign = new Map();
  for (const i of issues || []) {
    if (!i?.program_id) continue;
    if (!byDesign.has(i.program_id)) {
      byDesign.set(i.program_id, {
        program_id: i.program_id,
        program_code: i.program_code || '',
        party_name: i.party_name || '',
        entries: [],
        neck_issued_m: 0,
        neck_returned_m: 0,
        neck_pending_m: 0,
        dupatta_issued_m: 0,
        dupatta_returned_m: 0,
        dupatta_pending_m: 0,
      });
    }
    const group = byDesign.get(i.program_id);
    const issued = Number(i.meter_qty || 0);
    const returned = Number(i.total_returned_meters || 0);
    const pending = Math.max(Number(i.outstanding_meters ?? (issued - returned)), 0);
    group.entries.push({
      ...i,
      outstanding_meters: round3(pending),
    });
    if (i.material_type === 'DUPATTA') {
      group.dupatta_issued_m = round3(group.dupatta_issued_m + issued);
      group.dupatta_returned_m = round3(group.dupatta_returned_m + returned);
      group.dupatta_pending_m = round3(group.dupatta_pending_m + pending);
    } else if (i.material_type === 'NECK') {
      group.neck_issued_m = round3(group.neck_issued_m + issued);
      group.neck_returned_m = round3(group.neck_returned_m + returned);
      group.neck_pending_m = round3(group.neck_pending_m + pending);
    }
  }

  const pendingDesigns = [];
  const completedDesigns = [];

  for (const g of byDesign.values()) {
    const neckStatus = g.neck_issued_m <= 0
      ? 'NONE'
      : g.neck_pending_m > 0
        ? 'PENDING'
        : 'COMPLETED';
    const dupattaStatus = g.dupatta_issued_m <= 0
      ? 'NONE'
      : g.dupatta_pending_m > 0
        ? 'PENDING'
        : 'COMPLETED';

    const enriched = {
      ...g,
      neck_status: neckStatus,
      dupatta_status: dupattaStatus,
      has_pending: g.neck_pending_m > 0 || g.dupatta_pending_m > 0,
    };

    if (enriched.has_pending) pendingDesigns.push(enriched);
    else completedDesigns.push(enriched);
  }

  const sortByCode = (a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true });
  pendingDesigns.sort(sortByCode);
  completedDesigns.sort(sortByCode);

  return { pendingDesigns, completedDesigns };
}

/**
 * Computes Fabric Types list and Fabric availability status label for a Design
 * in Design Register (`Available`, `Partial`, `Pending Fabric`, or `No Colors`).
 */
export function buildDesignFabricMetaMap(godownRows = [], receipts = []) {
  const ftByProgram = new Map();
  const ensure = (pid) => {
    if (!ftByProgram.has(pid)) ftByProgram.set(pid, new Map());
    return ftByProgram.get(pid);
  };

  for (const g of godownRows || []) {
    if (!g?.program_id) continue;
    const ft = typeof g.fabric_type === 'string' && g.fabric_type.trim() ? g.fabric_type.trim() : '';
    if (ft) ensure(g.program_id).set(ft.toLowerCase(), ft);
  }
  for (const r of receipts || []) {
    if (!r?.program_id || r.status !== 'ASSIGNED') continue;
    const ft = typeof r.fabric_type === 'string' && r.fabric_type.trim() ? r.fabric_type.trim() : '';
    if (ft && !ensure(r.program_id).has(ft.toLowerCase())) {
      ensure(r.program_id).set(ft.toLowerCase(), ft);
    }
  }

  const out = new Map();
  for (const [pid, m] of ftByProgram.entries()) {
    out.set(pid, [...m.values()].sort((a, b) => a.localeCompare(b)));
  }
  return out;
}

export function getFabricAvailabilityStatus(design) {
  const totalColors = Number(design?.total_colors ?? 0);
  const receivedColors = Number(design?.received_colors ?? 0);
  if (totalColors === 0) return { label: 'No Colors', color: 'default' };
  if (receivedColors === 0) return { label: 'Pending Fabric', color: 'warning' };
  if (receivedColors < totalColors) return { label: 'Partial', color: 'info' };
  return { label: 'Available', color: 'success' };
}
