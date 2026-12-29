import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

/**
 * Classifies Supabase / PostgREST / network errors for Godown stock operations.
 */
export function classifyGodownError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  const lower = message.toLowerCase();

  if (
    lower.includes('missing required supabase environment variable') ||
    lower.includes('invalid vite_supabase_url')
  ) {
    return {
      code: 'CONFIG_ERROR',
      message: 'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    lower.includes('could not find the function') ||
    lower.includes('does not exist')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Godown stock function is not yet applied on Supabase. Apply the Phase 2 migrations including 20261227045000_phase2_godown_stock_management.sql.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to access or move Godown stock.',
    };
  }

  if (code === '23505' || lower.includes('already been moved') || lower.includes('already posted')) {
    return {
      code: 'ALREADY_POSTED',
      message: message || 'This receipt has already been posted to Godown.',
    };
  }

  if (err?.name === 'TypeError' || lower.includes('failed to fetch') || lower.includes('network')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Unable to reach Supabase right now. Check your internet connection and retry.',
    };
  }

  return {
    code: code || 'UNKNOWN_ERROR',
    message: message || 'Unable to load Godown stock right now.',
  };
}

/**
 * Normalizes a Godown stock balance row returned from `rpc_list_godown_stock()`.
 * Canonical `available_meters` strictly comes from `public.stock_balances`.
 */
export function normalizeGodownStockRow(row) {
  if (!row) return null;
  const rolls = Array.isArray(row.rolls)
    ? row.rolls.map((roll, idx) => ({
      id: roll.id ?? null,
      receipt_id: roll.receipt_id ?? null,
      roll_seq: idx + 1,
      entry_order: Number(roll.entry_order ?? idx + 1),
      meter_qty: Number(roll.meter_qty ?? 0),
      bill_number: roll.bill_number ?? '',
      supplier_name: roll.supplier_name ?? '',
      receipt_date: roll.receipt_date ?? '',
    }))
    : [];

  const receiptMeterSum = Number(
    rolls.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0).toFixed(3)
  );
  const availableMeters = Number(Number(row.available_meters ?? 0).toFixed(3));
  const generalMeters = row.general_meters !== undefined
    ? Number(Number(row.general_meters).toFixed(3))
    : availableMeters;
  const neckMeters = Number(Number(row.neck_meters ?? 0).toFixed(3));
  const dupattaMeters = Number(Number(row.dupatta_meters ?? 0).toFixed(3));
  const neckPcs = Number(row.neck_pcs ?? 0);
  const dupattaPcs = Number(row.dupatta_pcs ?? 0);

  return {
    key: `${row.program_id}::${row.program_color_id}::${row.fabric_type_key || row.fabric_type}`,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    main_fabric_type: row.main_fabric_type ?? null,
    is_main_fabric: Boolean(row.is_main_fabric),
    fabric_type: row.fabric_type ?? '',
    fabric_type_key: row.fabric_type_key ?? (row.fabric_type || '').trim().toLowerCase(),
    general_meters: generalMeters,
    neck_meters: neckMeters,
    dupatta_meters: dupattaMeters,
    available_meters: availableMeters,
    neck_pcs: neckPcs,
    dupatta_pcs: dupattaPcs,
    available_pcs: Number(row.available_pcs ?? 0),
    roll_count: Number(row.roll_count ?? rolls.length),
    rolls,
    receipt_meter_sum: receiptMeterSum,
    has_movement_diff: Math.abs(availableMeters - receiptMeterSum) > 0.001,
    last_movement_at: row.last_movement_at ?? null,
  };
}

/**
 * Filters Godown stock rows by Program Number (strict substring or exact) and Color (name or no.).
 */
export function filterGodownStock(
  rows,
  { searchProgram = '', color = '', fabricType = '' } = {}
) {
  const qProg = searchProgram.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  const qFabric = fabricType.trim().toLowerCase();

  return (rows || []).filter((item) => {
    if (qProg && !(item.program_code || '').toLowerCase().includes(qProg)) {
      return false;
    }
    if (qColor) {
      const colorText = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!colorText.includes(qColor)) return false;
    }
    if (qFabric && !(item.fabric_type || '').toLowerCase().includes(qFabric)) {
      return false;
    }
    return true;
  });
}

/**
 * Returns component-specific available meters inside a normalized Godown row.
 */
export function getComponentAvailableMeters(row, component) {
  if (!row) return 0;
  const comp = typeof component === 'string' ? component.trim().toUpperCase() : 'GENERAL';
  if (comp === 'NECK') return Number(row.neck_meters ?? 0);
  if (comp === 'DUPATTA') return Number(row.dupatta_meters ?? 0);
  return Number(row.general_meters ?? row.available_meters ?? 0);
}

/**
 * Computes summary metrics for displayed Godown stock rows.
 */
export function getGodownSummary(rows) {
  const list = rows || [];
  const programs = new Set(list.map((r) => r.program_id));
  const totalMeters = list.reduce((sum, r) => sum + Number(r.available_meters || 0), 0);
  const totalGeneralMeters = list.reduce((sum, r) => sum + Number(r.general_meters ?? r.available_meters ?? 0), 0);
  const totalNeckMeters = list.reduce((sum, r) => sum + Number(r.neck_meters ?? 0), 0);
  const totalDupattaMeters = list.reduce((sum, r) => sum + Number(r.dupatta_meters ?? 0), 0);
  const totalNeckPcs = list.reduce((sum, r) => sum + Number(r.neck_pcs ?? 0), 0);
  const totalDupattaPcs = list.reduce((sum, r) => sum + Number(r.dupatta_pcs ?? 0), 0);
  const totalRolls = list.reduce((sum, r) => sum + Number(r.roll_count || 0), 0);
  return {
    rowCount: list.length,
    programCount: programs.size,
    totalRolls,
    totalGeneralMeters: Number(totalGeneralMeters.toFixed(3)),
    totalNeckMeters: Number(totalNeckMeters.toFixed(3)),
    totalDupattaMeters: Number(totalDupattaMeters.toFixed(3)),
    totalMeters: Number(totalMeters.toFixed(3)),
    totalNeckPcs,
    totalDupattaPcs,
  };
}

/**
 * Compact Dashboard Godown Stock summary derived strictly from canonical
 * `rpc_list_godown_stock()` rows (`public.stock_balances`).
 */
export function summarizeGodownDashboardStock(rows) {
  const positive = (rows || []).filter((r) => hasPositiveGodownStock(r));
  const summary = getGodownSummary(positive);
  const colorSet = new Set(positive.map((r) => r.program_color_id).filter(Boolean));
  return {
    designCount: summary.programCount,
    colorCount: colorSet.size,
    generalMeters: summary.totalGeneralMeters,
    neckMeters: summary.totalNeckMeters,
    dupattaMeters: summary.totalDupattaMeters,
    neckPcs: summary.totalNeckPcs,
    hasStock: positive.length > 0,
  };
}

/**
 * Pending Color rule (strictly NO Required Meter / expected quantity):
 * A Color has positive Godown stock iff ANY applicable category is > 0.
 */
export function hasPositiveGodownStock(bucket) {
  if (!bucket) return false;
  return (
    Number(bucket.general_meters ?? 0) > 0 ||
    Number(bucket.neck_meters ?? 0) > 0 ||
    Number(bucket.dupatta_meters ?? 0) > 0 ||
    Number(bucket.neck_pcs ?? 0) > 0 ||
    Number(bucket.dupatta_pcs ?? 0) > 0
  );
}

export const ISSUE_COMPONENTS = Object.freeze(['GENERAL', 'NECK', 'NECK_PCS', 'DUPATTA']);

/**
 * Returns permitted destinations for each unified Issue Material component.
 * Preserves all confirmed factory rules:
 *   - GENERAL  -> allocate inside Godown to NECK or DUPATTA
 *   - NECK     -> issue meters to EMBROIDERY or KHATLI
 *   - NECK_PCS -> send Neck PCS from Godown to HANDWORK vendor (never direct from Embroidery)
 *   - DUPATTA  -> issue meters to EMBROIDERY only (never Khatli)
 */
export function getPermittedIssueDestinations(component) {
  const comp = typeof component === 'string' ? component.trim().toUpperCase() : '';
  if (comp === 'GENERAL') return ['NECK', 'DUPATTA'];
  if (comp === 'NECK') return ['EMBROIDERY', 'KHATLI'];
  if (comp === 'NECK_PCS') return ['HANDWORK'];
  if (comp === 'DUPATTA') return ['EMBROIDERY'];
  return [];
}

/**
 * Groups assigned fabric receipts strictly by Fabric Type for a single Program + Color,
 * keeping individual roll meter entries compact and every Bill / Supplier / Date source
 * traceable (different bills and suppliers never merge).
 */
export function buildColorFabricTypeGroups({
  programId,
  programColorId,
  receipts = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));
  const fabricMap = new Map();

  for (const r of receipts || []) {
    if (!r) continue;
    if (programId && r.program_id !== programId) continue;
    if (programColorId && r.program_color_id !== programColorId) continue;

    const displayFabric = typeof r.fabric_type === 'string' && r.fabric_type.trim()
      ? r.fabric_type.trim()
      : 'Unspecified';
    const fKey = displayFabric.toLowerCase();

    if (!fabricMap.has(fKey)) {
      fabricMap.set(fKey, {
        fabric_type_key: fKey,
        fabric_type: displayFabric,
        roll_count: 0,
        total_meters: 0,
        rolls: [],
        sourcesMap: new Map(),
      });
    }
    const fg = fabricMap.get(fKey);

    const rawRolls = Array.isArray(r.roll_meters) && r.roll_meters.length > 0
      ? r.roll_meters
      : (Number(r.meter_qty) > 0 ? [{ id: null, meter_qty: Number(r.meter_qty) }] : []);

    const billNo = r.bill_number || '—';
    const supplier = r.supplier_name || '—';
    const receiptDate = r.receipt_date || '—';
    const sKey = `${billNo.toLowerCase()}::${supplier.toLowerCase()}::${receiptDate}`;

    if (!fg.sourcesMap.has(sKey)) {
      fg.sourcesMap.set(sKey, {
        key: sKey,
        bill_number: billNo,
        supplier_name: supplier,
        receipt_date: receiptDate,
        roll_count: 0,
        total_meters: 0,
      });
    }
    const sg = fg.sourcesMap.get(sKey);

    for (const m of rawRolls) {
      const qty = Number(typeof m === 'object' && m !== null ? m.meter_qty : m);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      fg.roll_count += 1;
      fg.total_meters = round3(fg.total_meters + qty);
      fg.rolls.push({
        id: m?.id || null,
        meter_qty: round3(qty),
        bill_number: billNo,
        supplier_name: supplier,
        receipt_date: receiptDate,
      });
      sg.roll_count += 1;
      sg.total_meters = round3(sg.total_meters + qty);
    }
  }

  return [...fabricMap.values()]
    .map((fg) => ({
      fabric_type_key: fg.fabric_type_key,
      fabric_type: fg.fabric_type,
      roll_count: fg.roll_count,
      total_meters: fg.total_meters,
      rolls: fg.rolls,
      sources: [...fg.sourcesMap.values()].sort((a, b) =>
        (b.receipt_date || '').localeCompare(a.receipt_date || '')
      ),
    }))
    .sort((a, b) => a.fabric_type.localeCompare(b.fabric_type));
}

/**
 * Computes per-Color previously issued / returned / pending summaries from
 * canonical Neck/Dupatta issue and Handwork issue records.
 */
export function buildColorIssueSummary({
  programId,
  programColorId,
  neckDupattaIssues = [],
  handworkIssues = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));
  const neckEmb = { issued: 0, returned: 0, pending: 0 };
  const neckKhatli = { issued: 0, returned: 0, pending: 0 };
  const dupEmb = { issued: 0, returned: 0, pending: 0 };
  const handwork = { issued: 0, returned: 0, pending: 0 };

  for (const issue of neckDupattaIssues || []) {
    if (!issue || issue.program_id !== programId || issue.program_color_id !== programColorId) continue;
    const issued = Number(issue.meter_qty || 0);
    const returned = Number(issue.total_returned_meters || 0);
    const pending = issue.outstanding_meters !== undefined
      ? Math.max(Number(issue.outstanding_meters), 0)
      : Math.max(issued - returned, 0);

    if (issue.material_type === 'DUPATTA') {
      dupEmb.issued = round3(dupEmb.issued + issued);
      dupEmb.returned = round3(dupEmb.returned + returned);
      dupEmb.pending = round3(dupEmb.pending + pending);
    } else if (issue.destination === 'KHATLI') {
      neckKhatli.issued = round3(neckKhatli.issued + issued);
      neckKhatli.returned = round3(neckKhatli.returned + returned);
      neckKhatli.pending = round3(neckKhatli.pending + pending);
    } else {
      neckEmb.issued = round3(neckEmb.issued + issued);
      neckEmb.returned = round3(neckEmb.returned + returned);
      neckEmb.pending = round3(neckEmb.pending + pending);
    }
  }

  for (const hw of handworkIssues || []) {
    if (!hw || hw.program_id !== programId || hw.program_color_id !== programColorId) continue;
    const issued = Number(hw.issue_pcs || 0);
    const returned = Number(hw.total_received_pcs || 0);
    const pending = hw.pending_pcs !== undefined
      ? Math.max(Number(hw.pending_pcs), 0)
      : Math.max(issued - returned, 0);
    handwork.issued += issued;
    handwork.returned += returned;
    handwork.pending += pending;
  }

  return {
    neckEmb,
    neckKhatli,
    dupEmb,
    handwork,
    hasActivity: (
      neckEmb.issued > 0 ||
      neckKhatli.issued > 0 ||
      dupEmb.issued > 0 ||
      handwork.issued > 0
    ),
  };
}

/**
 * Builds the Design-wise Godown Stock Dashboard view directly from:
 *   - Active `programs`
 *   - Their `program_colors`
 *   - Canonical ledger rows from `rpc_list_godown_stock()`
 *   - Optional `colorMetaById` (color_pcs, size_combination_label) and `receipts`
 *
 * Keeps GENERAL, NECK, DUPATTA meters and NECK/DUPATTA PCS strictly separate.
 * Never creates Required Meter or expected meter values.
 */
export function buildGodownDesignDashboard({
  programs = [],
  programColors = [],
  godownRows = [],
  colorMetaById = null,
  receipts = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));

  const stockByProgramColor = new Map();
  const stockProgramsWithPositive = new Set();
  const programMetaFromStock = new Map();

  for (const rawRow of godownRows || []) {
    const row = rawRow?.key ? rawRow : normalizeGodownStockRow(rawRow);
    if (!row || !row.program_id) continue;

    if (!programMetaFromStock.has(row.program_id)) {
      programMetaFromStock.set(row.program_id, {
        id: row.program_id,
        program_code: row.program_code || '',
        party_name: row.party_name ?? null,
        status: 'ACTIVE',
      });
    }

    if (hasPositiveGodownStock(row)) {
      stockProgramsWithPositive.add(row.program_id);
    }

    if (!stockByProgramColor.has(row.program_id)) {
      stockByProgramColor.set(row.program_id, new Map());
    }
    const colorMap = stockByProgramColor.get(row.program_id);
    if (!colorMap.has(row.program_color_id)) {
      colorMap.set(row.program_color_id, []);
    }
    colorMap.get(row.program_color_id).push(row);
  }

  const colorsByProgram = new Map();
  for (const c of programColors || []) {
    if (!c || !c.program_id) continue;
    if (!colorsByProgram.has(c.program_id)) {
      colorsByProgram.set(c.program_id, []);
    }
    colorsByProgram.get(c.program_id).push(c);
  }

  // Relevant Designs: active Designs + any Design that still holds positive Godown stock.
  const designMap = new Map();
  for (const p of programs || []) {
    if (!p || !p.id) continue;
    if (p.status !== 'CLOSED' || stockProgramsWithPositive.has(p.id)) {
      designMap.set(p.id, {
        id: p.id,
        program_code: p.program_code || '',
        party_name: p.party_name ?? null,
        program_date: p.program_date ?? '',
        length_type: p.length_type ?? null,
        total_pcs: p.total_pcs !== null && p.total_pcs !== undefined ? Number(p.total_pcs) : null,
        status: p.status || 'ACTIVE',
      });
    }
  }
  // Safely include any Design present in stock rows even if missing from programs fetch.
  for (const [pid, meta] of programMetaFromStock.entries()) {
    if (!designMap.has(pid) && stockProgramsWithPositive.has(pid)) {
      designMap.set(pid, { ...meta, program_date: '', length_type: null, total_pcs: null });
    }
  }

  const designs = [];
  for (const [programId, meta] of designMap.entries()) {
    const colorStockMap = stockByProgramColor.get(programId) || new Map();
    const seenColorIds = new Set();
    const rawColors = [];

    for (const c of colorsByProgram.get(programId) || []) {
      seenColorIds.add(c.id);
      rawColors.push({
        program_color_id: c.id,
        color_no: c.color_no ?? null,
        color_name: c.color_name ?? '',
      });
    }
    // Preserve any stock row whose color isn't in programColors list so ledger stock is never hidden.
    for (const [cid, rows] of colorStockMap.entries()) {
      if (!seenColorIds.has(cid) && rows.length > 0) {
        rawColors.push({
          program_color_id: cid,
          color_no: rows[0].color_no ?? null,
          color_name: rows[0].color_name ?? '',
        });
      }
    }

    const colors = rawColors.map((c) => {
      const fabrics = colorStockMap.get(c.program_color_id) || [];
      const generalMeters = round3(fabrics.reduce((s, r) => s + Number(r.general_meters ?? r.available_meters ?? 0), 0));
      const neckMeters = round3(fabrics.reduce((s, r) => s + Number(r.neck_meters ?? 0), 0));
      const dupattaMeters = round3(fabrics.reduce((s, r) => s + Number(r.dupatta_meters ?? 0), 0));
      const neckPcs = fabrics.reduce((s, r) => s + Number(r.neck_pcs ?? 0), 0);
      const dupattaPcs = fabrics.reduce((s, r) => s + Number(r.dupatta_pcs ?? 0), 0);
      const rollCount = fabrics.reduce((s, r) => s + Number(r.roll_count ?? r.rolls?.length ?? 0), 0);

      const hasStock = hasPositiveGodownStock({
        general_meters: generalMeters,
        neck_meters: neckMeters,
        dupatta_meters: dupattaMeters,
        neck_pcs: neckPcs,
        dupatta_pcs: dupattaPcs,
      });

      const metaColor = colorMetaById instanceof Map
        ? colorMetaById.get(c.program_color_id)
        : (colorMetaById && typeof colorMetaById === 'object' ? colorMetaById[c.program_color_id] : null);
      const savedColorPcs = metaColor?.color_pcs !== null && metaColor?.color_pcs !== undefined
        ? Number(metaColor.color_pcs)
        : (c.color_pcs !== null && c.color_pcs !== undefined ? Number(c.color_pcs) : null);
      const fabricTypeGroups = buildColorFabricTypeGroups({
        programId,
        programColorId: c.program_color_id,
        receipts,
      });
      const receivedRollCount = fabricTypeGroups.reduce((s, g) => s + g.roll_count, 0);
      const receivedTotalMeters = round3(fabricTypeGroups.reduce((s, g) => s + g.total_meters, 0));

      return {
        key: `${programId}::${c.program_color_id}`,
        program_id: programId,
        program_code: meta.program_code,
        party_name: meta.party_name,
        program_color_id: c.program_color_id,
        color_no: c.color_no,
        color_name: c.color_name,
        color_pcs: savedColorPcs,
        size_combination_label: metaColor?.size_combination_label ?? c.size_combination_label ?? null,
        size_combination_sizes: Array.isArray(metaColor?.size_combination_sizes)
          ? metaColor.size_combination_sizes
          : [],
        general_meters: generalMeters,
        neck_meters: neckMeters,
        dupatta_meters: dupattaMeters,
        neck_pcs: neckPcs,
        dupatta_pcs: dupattaPcs,
        roll_count: rollCount || receivedRollCount,
        received_roll_count: receivedRollCount,
        received_total_meters: receivedTotalMeters,
        fabric_type_groups: fabricTypeGroups,
        has_stock: hasStock,
        status: hasStock ? 'RECEIVED' : 'PENDING',
        fabrics,
      };
    });

    const totalColors = colors.length;
    const receivedColors = colors.filter((c) => c.has_stock).length;
    const pendingColors = totalColors - receivedColors;

    const generalMeters = round3(colors.reduce((s, c) => s + c.general_meters, 0));
    const neckMeters = round3(colors.reduce((s, c) => s + c.neck_meters, 0));
    const dupattaMeters = round3(colors.reduce((s, c) => s + c.dupatta_meters, 0));
    const neckPcs = colors.reduce((s, c) => s + c.neck_pcs, 0);
    const dupattaPcs = colors.reduce((s, c) => s + c.dupatta_pcs, 0);
    const rollCount = colors.reduce((s, c) => s + c.roll_count, 0);

    const colorPcsValues = colors
      .map((c) => c.color_pcs)
      .filter((v) => v !== null && v !== undefined && Number.isFinite(v) && v > 0);
    const derivedTotalPcs = colorPcsValues.length > 0
      ? colorPcsValues.reduce((s, v) => s + v, 0)
      : (meta.total_pcs !== null && meta.total_pcs !== undefined && meta.total_pcs > 0 ? meta.total_pcs : null);

    let status = 'NO_STOCK';
    if (totalColors > 0 && pendingColors === 0 && receivedColors === totalColors) {
      status = 'RECEIVED';
    } else if (receivedColors > 0 && pendingColors > 0) {
      status = 'PARTIAL';
    } else if (receivedColors > 0) {
      status = 'RECEIVED';
    }

    designs.push({
      program_id: programId,
      program_code: meta.program_code,
      party_name: meta.party_name,
      program_date: meta.program_date,
      length_type: meta.length_type,
      total_pcs: derivedTotalPcs,
      program_status: meta.status,
      total_colors: totalColors,
      received_colors: receivedColors,
      pending_colors: pendingColors,
      general_meters: generalMeters,
      neck_meters: neckMeters,
      dupatta_meters: dupattaMeters,
      neck_pcs: neckPcs,
      dupatta_pcs: dupattaPcs,
      roll_count: rollCount,
      status,
      colors,
    });
  }

  return designs.sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
  );
}

/**
 * Filters Design-wise dashboard entries by unified search (Design No., Party,
 * Color Name/No., Fabric Type) and status ('ALL' | 'RECEIVED' | 'PARTIAL' | 'NO_STOCK').
 */
export function filterGodownDesigns(
  designs,
  { search = '', statusFilter = 'ALL' } = {}
) {
  const q = typeof search === 'string' ? search.trim().toLowerCase() : '';
  return (designs || []).filter((d) => {
    if (statusFilter !== 'ALL' && d.status !== statusFilter) {
      return false;
    }
    if (!q) return true;

    if ((d.program_code || '').toLowerCase().includes(q)) return true;
    if ((d.party_name || '').toLowerCase().includes(q)) return true;

    for (const c of d.colors || []) {
      const colorText = `${c.color_no || ''} ${c.color_name || ''}`.toLowerCase();
      if (colorText.includes(q)) return true;
      for (const f of c.fabrics || []) {
        if ((f.fabric_type || '').toLowerCase().includes(q)) return true;
      }
    }
    return false;
  });
}

/**
 * Computes clickable summary metrics from the active (filtered) Design list.
 */
export function getGodownDashboardMetrics(designs) {
  const list = designs || [];
  const pendingColorList = [];
  let totalColors = 0;
  let receivedColors = 0;
  let receivedDesigns = 0;
  let partialDesigns = 0;
  let noStockDesigns = 0;

  for (const d of list) {
    totalColors += d.total_colors;
    receivedColors += d.received_colors;
    if (d.status === 'RECEIVED') receivedDesigns += 1;
    else if (d.status === 'PARTIAL') partialDesigns += 1;
    else noStockDesigns += 1;

    for (const c of d.colors || []) {
      if (!c.has_stock) {
        pendingColorList.push({
          key: c.key,
          program_id: d.program_id,
          program_code: d.program_code,
          party_name: d.party_name,
          program_color_id: c.program_color_id,
          color_no: c.color_no,
          color_name: c.color_name,
        });
      }
    }
  }

  return {
    designCount: list.length,
    totalColors,
    receivedColors,
    pendingColors: pendingColorList.length,
    pendingColorList,
    receivedDesigns,
    partialDesigns,
    noStockDesigns,
  };
}

/**
 * Groups individual roll entries strictly by (Bill Number, Supplier, Receipt Date, Fabric Type).
 * Multiple bills or suppliers NEVER merge into one source group.
 * Individual rolls remain inside `group.rolls` for optional drill-down expansion.
 */
export function groupFabricRollsBySource(rolls, fallbackFabricType = '') {
  const groups = new Map();

  for (const roll of rolls || []) {
    const bill = typeof roll?.bill_number === 'string' && roll.bill_number.trim()
      ? roll.bill_number.trim()
      : 'Unknown Bill';
    const supplier = typeof roll?.supplier_name === 'string' && roll.supplier_name.trim()
      ? roll.supplier_name.trim()
      : 'Unknown Supplier';
    const receiptDate = typeof roll?.receipt_date === 'string' && roll.receipt_date.trim()
      ? roll.receipt_date.trim()
      : '—';
    const fabricType = typeof roll?.fabric_type === 'string' && roll.fabric_type.trim()
      ? roll.fabric_type.trim()
      : (fallbackFabricType || '—');

    const key = `${bill.toLowerCase()}::${supplier.toLowerCase()}::${receiptDate}::${fabricType.toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        bill_number: bill,
        supplier_name: supplier,
        receipt_date: receiptDate,
        fabric_type: fabricType,
        roll_count: 0,
        total_meters: 0,
        rolls: [],
      });
    }
    const g = groups.get(key);
    const meters = Number(roll?.meter_qty || 0);
    g.roll_count += 1;
    g.total_meters = Number((g.total_meters + meters).toFixed(3));
    g.rolls.push({
      ...roll,
      roll_seq: g.rolls.length + 1,
      meter_qty: Number(meters.toFixed(3)),
    });
  }

  return [...groups.values()].sort((a, b) => {
    const cmpDate = (b.receipt_date || '').localeCompare(a.receipt_date || '');
    if (cmpDate !== 0) return cmpDate;
    return (a.bill_number || '').localeCompare(b.bill_number || '', undefined, { numeric: true });
  });
}

/**
 * Formats an ISO date YYYY-MM-DD as DD-MM-YYYY for crisp display.
 */
export function formatDisplayDate(rawDate) {
  if (!rawDate || typeof rawDate !== 'string') return '—';
  const match = rawDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return rawDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/**
 * Builds separate real ledger-backed stock flow summaries for Neck and Dupatta
 * inside a single Design. Never confuses issued quantities with Godown available
 * quantities, and never invents quantities or expected meters.
 *
 * Workflow preserved: Embroidery -> Godown -> Handwork -> Godown (no direct jump).
 */
export function buildDesignComponentFlow({
  design,
  neckDupattaIssues = [],
  handworkIssues = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));
  const programId = design?.program_id || design?.id || '';

  const neck = {
    godown_meters: round3(design?.neck_meters ?? 0),
    godown_pcs: Number(design?.neck_pcs ?? 0),
    embroidery_issued_meters: 0,
    embroidery_returned_meters: 0,
    embroidery_pending_meters: 0,
    khatli_issued_meters: 0,
    khatli_returned_meters: 0,
    khatli_pending_meters: 0,
    handwork_issued_pcs: 0,
    handwork_received_pcs: 0,
    handwork_pending_pcs: 0,
  };

  const dupatta = {
    godown_meters: round3(design?.dupatta_meters ?? 0),
    godown_pcs: Number(design?.dupatta_pcs ?? 0),
    embroidery_issued_meters: 0,
    embroidery_returned_meters: 0,
    embroidery_pending_meters: 0,
  };

  for (const issue of neckDupattaIssues || []) {
    if (!issue || issue.program_id !== programId) continue;
    const issued = Number(issue.meter_qty || 0);
    const returned = Number(issue.total_returned_meters || 0);
    const pending = issue.outstanding_meters !== undefined
      ? Math.max(Number(issue.outstanding_meters), 0)
      : Math.max(issued - returned, 0);

    if (issue.material_type === 'DUPATTA') {
      dupatta.embroidery_issued_meters = round3(dupatta.embroidery_issued_meters + issued);
      dupatta.embroidery_returned_meters = round3(dupatta.embroidery_returned_meters + returned);
      dupatta.embroidery_pending_meters = round3(dupatta.embroidery_pending_meters + pending);
    } else if (issue.material_type === 'NECK') {
      if (issue.destination === 'KHATLI') {
        neck.khatli_issued_meters = round3(neck.khatli_issued_meters + issued);
        neck.khatli_returned_meters = round3(neck.khatli_returned_meters + returned);
        neck.khatli_pending_meters = round3(neck.khatli_pending_meters + pending);
      } else {
        neck.embroidery_issued_meters = round3(neck.embroidery_issued_meters + issued);
        neck.embroidery_returned_meters = round3(neck.embroidery_returned_meters + returned);
        neck.embroidery_pending_meters = round3(neck.embroidery_pending_meters + pending);
      }
    }
  }

  // Handwork strictly applies to NECK PCS only (Godown -> Handwork -> Godown).
  for (const hw of handworkIssues || []) {
    if (!hw || hw.program_id !== programId) continue;
    const issued = Number(hw.issue_pcs || 0);
    const received = Number(hw.total_received_pcs || 0);
    const pending = hw.pending_pcs !== undefined
      ? Math.max(Number(hw.pending_pcs), 0)
      : Math.max(issued - received, 0);

    neck.handwork_issued_pcs += issued;
    neck.handwork_received_pcs += received;
    neck.handwork_pending_pcs += pending;
  }

  neck.has_activity = (
    neck.godown_meters > 0 ||
    neck.godown_pcs > 0 ||
    neck.embroidery_issued_meters > 0 ||
    neck.khatli_issued_meters > 0 ||
    neck.handwork_issued_pcs > 0
  );

  dupatta.has_activity = (
    dupatta.godown_meters > 0 ||
    dupatta.godown_pcs > 0 ||
    dupatta.embroidery_issued_meters > 0
  );

  return {
    neck,
    dupatta,
    has_any_flow: neck.has_activity || dupatta.has_activity,
  };
}

/**
 * Supabase-backed Godown Stock service (zero SQLite, single canonical stock_balances ledger).
 */
export function createGodownService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listGodownStock() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyGodownError(err) };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_godown_stock');
      if (error) {
        return { data: [], error: classifyGodownError(error) };
      }
      const rows = Array.isArray(data)
        ? data.map(normalizeGodownStockRow).filter(Boolean)
        : [];
      return { data: rows, error: null };
    } catch (err) {
      return { data: [], error: classifyGodownError(err) };
    }
  }

  async function postAssignedReceiptToGodown({ receiptId, reason = '' } = {}) {
    if (!receiptId || typeof receiptId !== 'string' || !receiptId.trim()) {
      return {
        success: false,
        error: 'Receipt ID is required.',
        data: null,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return {
        success: false,
        error: classifyGodownError(err).message,
        data: null,
      };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_post_assigned_receipt_to_godown', {
        p_receipt_id: receiptId.trim(),
        p_reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
      });
      if (error) {
        return {
          success: false,
          error: classifyGodownError(error).message,
          data: null,
        };
      }
      return { success: true, error: null, data };
    } catch (err) {
      return {
        success: false,
        error: classifyGodownError(err).message,
        data: null,
      };
    }
  }

  return {
    listGodownStock,
    postAssignedReceiptToGodown,
  };
}

const defaultGodownService = createGodownService();

export const listGodownStock = defaultGodownService.listGodownStock;
export const postAssignedReceiptToGodown = defaultGodownService.postAssignedReceiptToGodown;

export default defaultGodownService;
