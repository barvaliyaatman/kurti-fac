import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const PROGRAM_SELECT_COLUMNS =
  'id, program_code, base_design_no, party_name, program_date, notes, status, created_by, created_at, updated_at';

export const PROGRAM_SELECT_COLUMNS_V2 =
  'id, program_code, base_design_no, party_name, program_date, total_pcs, length_type, notes, status, created_by, created_at, updated_at';

export const PROGRAM_SELECT_COLUMNS_V3 =
  'id, program_code, base_design_no, party_name, program_date, total_pcs, length_type, main_fabric_type, notes, status, created_by, created_at, updated_at';

export const PROGRAM_STATUS_OPTIONS = Object.freeze(['ACTIVE', 'CLOSED']);
export const LENGTH_TYPE_OPTIONS = Object.freeze(['LONG', 'SHORT']);
export const SUPPORTED_SIZES = Object.freeze(['M', 'L', 'XL', 'XXL', '3XL', '4XL']);

const DESIGN_FORM_OBJECT_MARKERS = Object.freeze([
  'rpc_create_design_program',
  'rpc_update_design_program',
  'rpc_save_program_colors_and_sizes',
  'rpc_get_program_colors_with_sizes',
  'program_color_sizes',
]);

const RECYCLE_BIN_OBJECT_MARKERS = Object.freeze([
  'rpc_soft_delete_program',
  'rpc_list_deleted_programs',
  'rpc_restore_program',
]);

const PHASE2_PROGRAM_OBJECT_MARKERS = Object.freeze([
  'rpc_create_program_quick',
  'rpc_update_program',
  'public.programs',
  "table 'programs'",
  'relation "programs"',
  'relation "public.programs"',
]);

function isMissingColumnError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

function parsePositiveInteger(raw) {
  if (raw === '' || raw === null || raw === undefined) return NaN;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return NaN;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : NaN;
}

/**
 * Normalizes a Program Number for comparison ONLY (never strips -2 / -3 suffixes).
 * '2005' and '2005-2' stay strictly distinct.
 */
export function normalizeProgramCodeKey(rawCode) {
  return typeof rawCode === 'string' ? rawCode.trim().toLowerCase() : '';
}

/**
 * Maps Supabase / PostgREST / network errors to clear human-readable messages.
 */
export function classifyProgramError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  const details = typeof err?.details === 'string' ? err.details : '';
  const hint = typeof err?.hint === 'string' ? err.hint : '';
  const lower = `${message} ${details} ${hint}`.toLowerCase();

  if (
    lower.includes('missing required supabase environment variable') ||
    lower.includes('invalid vite_supabase_url')
  ) {
    return {
      code: 'CONFIG_ERROR',
      message: 'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Only an active Admin can create or edit Designs.',
    };
  }

  if (
    err?.name === 'TypeError' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Unable to reach Supabase right now. Check your internet connection and retry.',
    };
  }

  if (code === '23503' || lower.includes('cannot delete design')) {
    return {
      code: 'DELETE_BLOCKED',
      message: message || 'Cannot delete this Design because it has linked stock or history records.',
    };
  }

  if (code === '23505' || lower.includes('duplicate key') || lower.includes('already exists')) {
    return {
      code: 'DUPLICATE_PROGRAM',
      message: 'A Design with this exact Design Number already exists.',
    };
  }

  const isMissingObject =
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function') ||
    (lower.includes('relation') && lower.includes('does not exist')) ||
    (lower.includes('function') && lower.includes('does not exist'));

  if (isMissingObject) {
    if (RECYCLE_BIN_OBJECT_MARKERS.some((marker) => lower.includes(marker))) {
      return {
        code: 'RECYCLE_BIN_MIGRATION_PENDING',
        message:
          'Design Recycle Bin functions are not yet applied on Supabase. Apply draft migration 20261227100000_phase3_program_soft_delete_recycle_bin.sql.',
      };
    }

    if (DESIGN_FORM_OBJECT_MARKERS.some((marker) => lower.includes(marker))) {
      return {
        code: 'DESIGN_FORM_MIGRATION_PENDING',
        message:
          'Two-step Design Form functions/table are not yet applied on Supabase. Apply draft migrations (20261227073000 & 20261227080000). Core Phase 2 Program tables are already live.',
      };
    }

    if (PHASE2_PROGRAM_OBJECT_MARKERS.some((marker) => lower.includes(marker))) {
      return {
        code: 'MIGRATION_PENDING',
        message:
          'Program tables/functions are not yet applied on Supabase. Apply Phase 2 migrations (20261226183000 & 20261226185000) to enable live Program management.',
      };
    }

    return {
      code: code || 'SCHEMA_MISMATCH',
      message: message || 'A required database table or function was not found on Supabase.',
    };
  }

  return {
    code: code || 'UNKNOWN_ERROR',
    message: message || 'Unable to complete the Program operation right now.',
  };
}

/**
 * Validates Program create/edit input.
 * Only Program Number is mandatory (no invented required fields).
 */
export function validateProgramInput(
  {
    programCode,
    baseDesignNo = '',
    partyName = '',
    programDate = '',
    notes = '',
    status = 'ACTIVE',
  } = {},
  { existingPrograms = [], excludeProgramId = null } = {}
) {
  const errors = {};
  const trimmedCode = typeof programCode === 'string' ? programCode.trim() : '';
  const trimmedBase = typeof baseDesignNo === 'string' ? baseDesignNo.trim() : '';
  const trimmedParty = typeof partyName === 'string' ? partyName.trim() : '';
  const trimmedDate = typeof programDate === 'string' ? programDate.trim() : '';
  const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
  const normalizedStatus = typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : 'ACTIVE';

  if (!trimmedCode) {
    errors.programCode = 'Design Number is required (e.g., 2005 or 2005-2).';
  } else {
    const key = normalizeProgramCodeKey(trimmedCode);
    const conflict = (existingPrograms || []).find(
      (p) => p.id !== excludeProgramId && normalizeProgramCodeKey(p.program_code) === key
    );
    if (conflict) {
      errors.programCode = `Design "${conflict.program_code}" already exists.`;
    }
  }

  if (trimmedDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    errors.programDate = 'Enter a valid date (YYYY-MM-DD).';
  }

  if (!PROGRAM_STATUS_OPTIONS.includes(normalizedStatus)) {
    errors.status = 'Status must be ACTIVE or CLOSED.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      programCode: trimmedCode,
      baseDesignNo: trimmedBase || trimmedCode,
      partyName: trimmedParty || null,
      programDate: trimmedDate || new Date().toISOString().slice(0, 10),
      notes: trimmedNotes || null,
      status: normalizedStatus,
    },
  };
}

/**
 * Filters Programs strictly:
 * - `exactProgramCode` matches EXACT normalized Program Number ('2005' !== '2005-2').
 */
export function filterPrograms(
  programs,
  { exactProgramCode = '', partyName = '', status = 'ALL' } = {}
) {
  const qExact = normalizeProgramCodeKey(exactProgramCode);
  const qParty = typeof partyName === 'string' ? partyName.trim().toLowerCase() : '';

  return (programs || []).filter((p) => {
    if (status === 'ACTIVE' && p.status !== 'ACTIVE') return false;
    if (status === 'CLOSED' && p.status !== 'CLOSED') return false;
    if (qExact && normalizeProgramCodeKey(p.program_code) !== qExact) return false;
    if (qParty && !(p.party_name || '').toLowerCase().includes(qParty)) return false;
    return true;
  });
}

/**
 * Resolves the next available Design Number without modifying existing rows.
 * Examples:
 *   existing ['2005']                      + input '2005' -> '2005-2'
 *   existing ['2005', '2005-2']            + input '2005' -> '2005-3'
 *   existing ['2005', '2005-2', '2005-3']  + input '2005' -> '2005-4'
 *   existing ['2005', '2005-2']            + input '2005-2' -> '2005-3'
 */
export function resolveNextAvailableDesignNumber(rawInput, existingPrograms = []) {
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!trimmed) {
    return { original: '', resolved: '', base: '', autoSuffixed: false };
  }

  const used = new Set(
    (existingPrograms || [])
      .map((p) => normalizeProgramCodeKey(typeof p === 'string' ? p : p?.program_code))
      .filter(Boolean)
  );

  if (!used.has(normalizeProgramCodeKey(trimmed))) {
    const match = trimmed.match(/^(.*\d)-(\d+)$/);
    return {
      original: trimmed,
      resolved: trimmed,
      base: match ? match[1] : trimmed,
      autoSuffixed: false,
    };
  }

  // Only treat trailing -<n> as an existing suffix when the prefix itself ends with a digit
  // (e.g., '2005-2' -> base '2005', 'd-100-2' -> base 'd-100', while 'd-100' -> base 'd-100').
  const match = trimmed.match(/^(.*\d)-(\d+)$/);
  const base = match ? match[1] : trimmed;
  let suffix = match ? Math.max(Number(match[2]) + 1, 2) : 2;
  let candidate = `${base}-${suffix}`;

  while (used.has(normalizeProgramCodeKey(candidate))) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }

  return {
    original: trimmed,
    resolved: candidate,
    base,
    autoSuffixed: true,
  };
}

/**
 * Validates Step 1 of the two-step Design Form:
 *   - Design Number (required; auto-suffixed on CREATE if duplicate exists)
 *   - Party Name (required)
 *   - Design Date (required YYYY-MM-DD)
 *   - Length Type (required LONG | SHORT — no silent default)
 *   - Remarks (optional)
 *
 * NOTE: Total PCS is NOT collected in Step 1 — it is automatically derived
 * from the sum of Color PCS in Step 2.
 */
export function validateDesignStep1Input(
  {
    programCode,
    partyName = '',
    programDate = '',
    lengthType = '',
    notes = '',
    status = 'ACTIVE',
  } = {},
  { existingPrograms = [], excludeProgramId = null, allowAutoSuffix = false } = {}
) {
  const errors = {};
  const trimmedCode = typeof programCode === 'string' ? programCode.trim() : '';
  const trimmedParty = typeof partyName === 'string' ? partyName.trim() : '';
  const trimmedDate = typeof programDate === 'string' ? programDate.trim() : '';
  const normalizedLength = typeof lengthType === 'string' ? lengthType.trim().toUpperCase() : '';
  const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
  const normalizedStatus = typeof status === 'string' && status.trim() ? status.trim().toUpperCase() : 'ACTIVE';

  let finalCode = trimmedCode;
  if (!trimmedCode) {
    errors.programCode = 'Design Number is required (e.g., 2005 or 2005-2).';
  } else if (allowAutoSuffix && !excludeProgramId) {
    const resolved = resolveNextAvailableDesignNumber(trimmedCode, existingPrograms);
    finalCode = resolved.resolved;
  } else {
    const key = normalizeProgramCodeKey(trimmedCode);
    const conflict = (existingPrograms || []).find(
      (p) => p.id !== excludeProgramId && normalizeProgramCodeKey(p.program_code) === key
    );
    if (conflict) {
      errors.programCode = `Design "${conflict.program_code}" already exists.`;
    }
  }

  if (!trimmedParty) {
    errors.partyName = 'Party Name is required.';
  }

  if (!trimmedDate || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    errors.programDate = 'Design Date is required (YYYY-MM-DD).';
  }

  if (!LENGTH_TYPE_OPTIONS.includes(normalizedLength)) {
    errors.lengthType = 'Select Length Type: Long or Short.';
  }

  if (!PROGRAM_STATUS_OPTIONS.includes(normalizedStatus)) {
    errors.status = 'Status must be ACTIVE or CLOSED.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      programCode: finalCode,
      requestedCode: trimmedCode,
      partyName: trimmedParty,
      programDate: trimmedDate,
      lengthType: normalizedLength,
      notes: trimmedNotes || null,
      status: normalizedStatus,
    },
  };
}

/**
 * Computes Total PCS strictly as the sum of positive whole-number Color PCS.
 * Returns null (never 0) when no Color PCS values are entered.
 */
export function computeDerivedTotalPcs(colors = []) {
  let sum = 0;
  let hasAny = false;
  for (const c of colors || []) {
    const raw = c?.colorPcs !== undefined ? c.colorPcs : c?.color_pcs;
    const parsed = parsePositiveInteger(raw);
    if (Number.isFinite(parsed)) {
      sum += parsed;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

function hasAnyPositiveGodownStock(bucket) {
  if (!bucket) return false;
  return (
    Number(bucket.general_meters ?? 0) > 0 ||
    Number(bucket.neck_meters ?? 0) > 0 ||
    Number(bucket.dupatta_meters ?? 0) > 0 ||
    Number(bucket.neck_pcs ?? 0) > 0 ||
    Number(bucket.dupatta_pcs ?? 0) > 0
  );
}

/**
 * Enriches Design List rows with:
 *   - total_colors, received_colors, pending_colors
 *   - derived_total_pcs (sum of saved Color PCS, or program.total_pcs, or null — never 0)
 *   - Godown stock summary (general / neck / dupatta meters & PCS)
 */
export function buildDesignListSummaries({
  programs = [],
  programColors = [],
  godownRows = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));

  const colorsByProgram = new Map();
  for (const c of programColors || []) {
    if (!c?.program_id) continue;
    if (!colorsByProgram.has(c.program_id)) colorsByProgram.set(c.program_id, []);
    colorsByProgram.get(c.program_id).push(c);
  }

  const stockByProgramColor = new Map();
  const stockSummaryByProgram = new Map();
  for (const r of godownRows || []) {
    if (!r?.program_id) continue;
    if (!stockSummaryByProgram.has(r.program_id)) {
      stockSummaryByProgram.set(r.program_id, {
        general_meters: 0,
        neck_meters: 0,
        dupatta_meters: 0,
        neck_pcs: 0,
        dupatta_pcs: 0,
      });
    }
    const agg = stockSummaryByProgram.get(r.program_id);
    agg.general_meters = round3(agg.general_meters + Number(r.general_meters ?? r.available_meters ?? 0));
    agg.neck_meters = round3(agg.neck_meters + Number(r.neck_meters ?? 0));
    agg.dupatta_meters = round3(agg.dupatta_meters + Number(r.dupatta_meters ?? 0));
    agg.neck_pcs += Number(r.neck_pcs ?? 0);
    agg.dupatta_pcs += Number(r.dupatta_pcs ?? 0);

    if (r.program_color_id) {
      const ck = `${r.program_id}::${r.program_color_id}`;
      if (!stockByProgramColor.has(ck)) {
        stockByProgramColor.set(ck, {
          general_meters: 0,
          neck_meters: 0,
          dupatta_meters: 0,
          neck_pcs: 0,
          dupatta_pcs: 0,
        });
      }
      const cagg = stockByProgramColor.get(ck);
      cagg.general_meters = round3(cagg.general_meters + Number(r.general_meters ?? r.available_meters ?? 0));
      cagg.neck_meters = round3(cagg.neck_meters + Number(r.neck_meters ?? 0));
      cagg.dupatta_meters = round3(cagg.dupatta_meters + Number(r.dupatta_meters ?? 0));
      cagg.neck_pcs += Number(r.neck_pcs ?? 0);
      cagg.dupatta_pcs += Number(r.dupatta_pcs ?? 0);
    }
  }

  return (programs || []).map((p) => {
    const cols = colorsByProgram.get(p.id) || [];
    const totalColors = cols.length;
    const receivedColors = cols.filter((c) => hasAnyPositiveGodownStock(stockByProgramColor.get(`${p.id}::${c.id}`))).length;
    const pendingColors = Math.max(totalColors - receivedColors, 0);

    const stock = stockSummaryByProgram.get(p.id) || {
      general_meters: 0,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
      dupatta_pcs: 0,
    };

    const godownTotalMeters = round3(stock.general_meters + stock.neck_meters + stock.dupatta_meters);
    const derivedFromCols = computeDerivedTotalPcs(cols);
    const resolvedTotalPcs = derivedFromCols !== null
      ? derivedFromCols
      : (p.total_pcs !== null && p.total_pcs !== undefined && Number(p.total_pcs) > 0 ? Number(p.total_pcs) : null);

    return {
      ...p,
      total_pcs: resolvedTotalPcs,
      total_colors: totalColors,
      received_colors: receivedColors,
      pending_colors: pendingColors,
      godown_summary: {
        ...stock,
        total_meters: godownTotalMeters,
        has_stock: godownTotalMeters > 0 || stock.neck_pcs > 0 || stock.dupatta_pcs > 0,
      },
    };
  });
}

/**
 * Builds the dedicated Design Detail hierarchy:
 *   Design -> Color -> Fabric Type -> Individual Roll Meters (traceable Bill/Supplier/Date)
 *
 * Strictly uses saved `color_pcs` (never derives Color PCS from size combinations).
 * Never generates physical Roll Numbers; never merges distinct Colors or Designs.
 */
export function buildDesignDetailColorHierarchy({
  programId,
  colorsWithSizes = [],
  programColors = [],
  receipts = [],
  godownRows = [],
} = {}) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));

  // Merge colors from RPC & table safely (strictly scoped to programId) so zero Colors are ever dropped or mixed.
  const colorMap = new Map();
  for (const c of colorsWithSizes || []) {
    if (!c?.id) continue;
    if (programId && c.program_id && c.program_id !== programId) continue;
    colorMap.set(c.id, {
      id: c.id,
      color_no: c.color_no ?? null,
      color_name: c.color_name ?? '',
      color_pcs: c.color_pcs !== null && c.color_pcs !== undefined ? Number(c.color_pcs) : null,
      remarks: c.remarks ?? null,
      size_combination_id: c.size_combination_id ?? null,
      size_combination_label: c.size_combination_label ?? null,
      size_combination_sizes: Array.isArray(c.size_combination_sizes) ? c.size_combination_sizes : [],
      legacy_sizes: Array.isArray(c.sizes) ? c.sizes : [],
    });
  }
  for (const c of programColors || []) {
    if (!c?.id || colorMap.has(c.id)) continue;
    if (programId && c.program_id && c.program_id !== programId) continue;
    colorMap.set(c.id, {
      id: c.id,
      color_no: c.color_no ?? null,
      color_name: c.color_name ?? '',
      color_pcs: null,
      remarks: null,
      size_combination_id: null,
      size_combination_label: null,
      size_combination_sizes: [],
      legacy_sizes: [],
    });
  }

  // Group receipts strictly by program_id + program_color_id
  const receiptsByColor = new Map();
  const unlinkedReceipts = [];
  for (const r of receipts || []) {
    if (programId && r.program_id !== programId) continue;
    if (!r.program_color_id || !colorMap.has(r.program_color_id)) {
      unlinkedReceipts.push(r);
      continue;
    }
    if (!receiptsByColor.has(r.program_color_id)) {
      receiptsByColor.set(r.program_color_id, []);
    }
    receiptsByColor.get(r.program_color_id).push(r);
  }

  // Index canonical Godown stock balances strictly by program_id + program_color_id
  const godownByColor = new Map();
  for (const g of godownRows || []) {
    if (programId && g.program_id !== programId) continue;
    if (!g.program_color_id) continue;
    if (!godownByColor.has(g.program_color_id)) {
      godownByColor.set(g.program_color_id, {
        general_meters: 0,
        neck_meters: 0,
        dupatta_meters: 0,
        neck_pcs: 0,
        dupatta_pcs: 0,
      });
    }
    const agg = godownByColor.get(g.program_color_id);
    agg.general_meters = round3(agg.general_meters + Number(g.general_meters ?? g.available_meters ?? 0));
    agg.neck_meters = round3(agg.neck_meters + Number(g.neck_meters ?? 0));
    agg.dupatta_meters = round3(agg.dupatta_meters + Number(g.dupatta_meters ?? 0));
    agg.neck_pcs += Number(g.neck_pcs ?? 0);
    agg.dupatta_pcs += Number(g.dupatta_pcs ?? 0);
  }

  const sizeComboSet = new Set();
  const colorEntries = [];

  for (const c of colorMap.values()) {
    if (c.size_combination_label) sizeComboSet.add(c.size_combination_label);

    const matchedReceipts = receiptsByColor.get(c.id) || [];
    const fabricMap = new Map();

    for (const r of matchedReceipts) {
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
        : (Number(r.meter_qty) > 0 ? [{ id: null, entry_order: 1, meter_qty: Number(r.meter_qty) }] : []);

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
          rolls: [],
        });
      }
      const sg = fg.sourcesMap.get(sKey);

      for (const m of rawRolls) {
        const qty = Number(typeof m === 'object' && m !== null ? m.meter_qty : m);
        if (!Number.isFinite(qty) || qty <= 0) continue;
        const entry = {
          id: m?.id || null,
          meter_qty: round3(qty),
          bill_number: billNo,
          supplier_name: supplier,
          receipt_date: receiptDate,
        };
        fg.roll_count += 1;
        fg.total_meters = round3(fg.total_meters + qty);
        fg.rolls.push(entry);

        sg.roll_count += 1;
        sg.total_meters = round3(sg.total_meters + qty);
        sg.rolls.push(entry);
      }
    }

    const fabricGroups = [...fabricMap.values()]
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

    const totalRolls = fabricGroups.reduce((s, f) => s + f.roll_count, 0);
    const totalMeters = round3(fabricGroups.reduce((s, f) => s + f.total_meters, 0));
    const godown = godownByColor.get(c.id) || {
      general_meters: 0,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
      dupatta_pcs: 0,
    };

    colorEntries.push({
      ...c,
      fabric_groups: fabricGroups,
      total_fabric_types: fabricGroups.length,
      total_rolls: totalRolls,
      total_meters: totalMeters,
      godown,
      has_godown_stock: hasAnyPositiveGodownStock(godown),
    });
  }

  return {
    colors: colorEntries,
    total_colors: colorEntries.length,
    derived_total_pcs: computeDerivedTotalPcs(colorEntries),
    size_combinations: [...sizeComboSet],
    unlinked_receipts: unlinkedReceipts,
  };
}

/**
 * Validates one Color entry in Step 2:
 *   - Color Number (optional)
 *   - Color Name (required)
 *   - PCS (optional positive whole number; blank saves as null, never 0)
 *   - Size Combination ID (optional reusable combination reference)
 *   - Remarks (optional)
 *
 * NO size-wise PCS quantities and NO automatic size distribution.
 */
export function validateColorSizeEntry(color = {}) {
  const errors = {};
  const colorNo = typeof color.colorNo === 'string' ? color.colorNo.trim() : '';
  const colorName = typeof color.colorName === 'string' ? color.colorName.trim() : '';
  const remarks = typeof color.remarks === 'string' ? color.remarks.trim() : '';
  const sizeCombinationId =
    typeof color.sizeCombinationId === 'string' && color.sizeCombinationId.trim()
      ? color.sizeCombinationId.trim()
      : null;

  const isBlankColorPcs = color.colorPcs === '' || color.colorPcs === null || color.colorPcs === undefined;
  const colorPcs = isBlankColorPcs ? null : parsePositiveInteger(color.colorPcs);

  if (!colorName) {
    errors.colorName = 'Color Name is required.';
  }
  if (!isBlankColorPcs && !Number.isFinite(colorPcs)) {
    errors.colorPcs = 'PCS must be a positive whole number when entered.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sizeSum: 0, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sizeSum: 0,
    sanitized: {
      ...(color.id ? { id: color.id } : {}),
      color_no: colorNo || null,
      color_name: colorName,
      color_pcs: colorPcs,
      size_combination_id: sizeCombinationId,
      remarks: remarks || null,
    },
  };
}

/**
 * Validates the full Step 2 Color list and computes derived Total PCS.
 */
export function validateDesignStep2Colors(colors = []) {
  const list = Array.isArray(colors) ? colors : [];
  if (list.length === 0) {
    return {
      valid: false,
      formError: 'Add at least one Color.',
      colorErrors: [],
      totalColorPcs: 0,
      derivedTotalPcs: null,
      sanitized: [],
    };
  }

  const colorErrors = [];
  const sanitized = [];
  const seenColorNos = new Set();
  const seenNoNumNames = new Set();
  let totalColorPcs = 0;
  let hasAnyPcs = false;
  let hasError = false;

  for (const c of list) {
    const res = validateColorSizeEntry(c);
    const errs = { ...res.errors };

    const cNoKey = typeof c.colorNo === 'string' ? c.colorNo.trim().toLowerCase() : '';
    const cNameKey = typeof c.colorName === 'string' ? c.colorName.trim().toLowerCase() : '';
    if (cNoKey) {
      if (seenColorNos.has(cNoKey)) {
        errs.colorNo = `Duplicate Color Number "${c.colorNo.trim()}" in this Design.`;
      } else {
        seenColorNos.add(cNoKey);
      }
    } else if (cNameKey) {
      if (seenNoNumNames.has(cNameKey)) {
        errs.colorName = `Duplicate Color "${c.colorName.trim()}" in this Design.`;
      } else {
        seenNoNumNames.add(cNameKey);
      }
    }

    const parsedColorPcs = parsePositiveInteger(c.colorPcs);
    if (Number.isFinite(parsedColorPcs)) {
      totalColorPcs += parsedColorPcs;
      hasAnyPcs = true;
    }

    if (!res.valid || Object.keys(errs).length > 0) {
      hasError = true;
      colorErrors.push(errs);
    } else {
      colorErrors.push({});
      sanitized.push(res.sanitized);
    }
  }

  return {
    valid: !hasError,
    formError: hasError ? 'Fix the highlighted Color errors before saving.' : '',
    colorErrors,
    totalColorPcs,
    derivedTotalPcs: hasAnyPcs ? totalColorPcs : null,
    sanitized: hasError ? [] : sanitized,
  };
}

function normalizeProgramRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    program_code: row.program_code ?? '',
    base_design_no: row.base_design_no ?? row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_date: row.program_date ?? '',
    total_pcs: row.total_pcs !== undefined && row.total_pcs !== null ? Number(row.total_pcs) : null,
    length_type: row.length_type === 'LONG' || row.length_type === 'SHORT' ? row.length_type : null,
    main_fabric_type: typeof row.main_fabric_type === 'string' && row.main_fabric_type.trim() ? row.main_fabric_type.trim() : null,
    notes: row.notes ?? null,
    status: row.status === 'CLOSED' ? 'CLOSED' : 'ACTIVE',
    created_by: row.created_by ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

/**
 * Creates the Supabase-backed Program Master service.
 * Single source of truth for Program List, Detail, Create/Edit, Fabric Entry,
 * and Pending Stock assignment. Zero SQLite usage.
 */
export function createProgramService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listPrograms() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyProgramError(err) };
    }

    try {
      let { data, error } = await supabase
        .from('programs')
        .select(PROGRAM_SELECT_COLUMNS_V3)
        .is('deleted_at', null)
        .order('program_code', { ascending: true });

      // Safe fallback when Design-level main_fabric_type migration is not yet applied live
      if (error && isMissingColumnError(error)) {
        const retryV2 = await supabase
          .from('programs')
          .select(PROGRAM_SELECT_COLUMNS_V2)
          .is('deleted_at', null)
          .order('program_code', { ascending: true });
        data = retryV2.data;
        error = retryV2.error;
      }

      // Safe fallback when Phase 3 two-step migration is not yet applied live
      if (error && isMissingColumnError(error)) {
        const retry = await supabase
          .from('programs')
          .select(PROGRAM_SELECT_COLUMNS)
          .is('deleted_at', null)
          .order('program_code', { ascending: true });
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return { data: [], error: classifyProgramError(error) };
      }

      const sorted = (data || [])
        .map(normalizeProgramRow)
        .filter(Boolean)
        .sort((a, b) => a.program_code.localeCompare(b.program_code, undefined, { numeric: true }));

      return { data: sorted, error: null };
    } catch (err) {
      return { data: [], error: classifyProgramError(err) };
    }
  }

  async function getProgramById(id) {
    if (!id) {
      return { data: null, error: { code: 'INVALID_ID', message: 'Program ID is required.' } };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: null, error: classifyProgramError(err) };
    }

    try {
      let { data, error } = await supabase
        .from('programs')
        .select(PROGRAM_SELECT_COLUMNS_V3)
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle();

      if (error && isMissingColumnError(error)) {
        const retryV2 = await supabase
          .from('programs')
          .select(PROGRAM_SELECT_COLUMNS_V2)
          .eq('id', id)
          .is('deleted_at', null)
          .maybeSingle();
        data = retryV2.data;
        error = retryV2.error;
      }

      if (error && isMissingColumnError(error)) {
        const retry = await supabase
          .from('programs')
          .select(PROGRAM_SELECT_COLUMNS)
          .eq('id', id)
          .is('deleted_at', null)
          .maybeSingle();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return { data: null, error: classifyProgramError(error) };
      }

      if (!data) {
        return { data: null, error: { code: 'NOT_FOUND', message: 'Program not found.' } };
      }

      return { data: normalizeProgramRow(data), error: null };
    } catch (err) {
      return { data: null, error: classifyProgramError(err) };
    }
  }

  async function createProgram(input, options = {}) {
    const validation = validateProgramInput(input, options);
    if (!validation.valid) {
      return {
        success: false,
        fieldErrors: validation.errors,
        error: 'Please correct the highlighted fields.',
        data: null,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProgramError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_create_program_quick', {
        p_program_code: s.programCode,
        p_base_design_no: s.baseDesignNo,
        p_party_name: s.partyName,
        p_program_date: s.programDate,
        p_notes: s.notes,
      });

      if (error) {
        const classified = classifyProgramError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_PROGRAM' ? { programCode: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }

      return { success: true, fieldErrors: {}, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProgramError(err).message,
        data: null,
      };
    }
  }

  async function updateProgram(programId, input, options = {}) {
    if (!programId) {
      return {
        success: false,
        fieldErrors: {},
        error: 'Program ID is required.',
        data: null,
      };
    }

    const validation = validateProgramInput(input, {
      ...options,
      excludeProgramId: programId,
    });
    if (!validation.valid) {
      return {
        success: false,
        fieldErrors: validation.errors,
        error: 'Please correct the highlighted fields.',
        data: null,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProgramError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_update_program', {
        p_program_id: programId,
        p_program_code: s.programCode,
        p_party_name: s.partyName,
        p_program_date: s.programDate,
        p_notes: s.notes,
        p_status: s.status,
        p_reason: input?.reason || null,
      });

      if (error) {
        const classified = classifyProgramError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_PROGRAM' ? { programCode: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }

      return { success: true, fieldErrors: {}, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProgramError(err).message,
        data: null,
      };
    }
  }

  async function createDesignProgram(input, options = {}) {
    const validation = validateDesignStep1Input(input, {
      ...options,
      allowAutoSuffix: true,
    });
    if (!validation.valid) {
      return {
        success: false,
        fieldErrors: validation.errors,
        error: 'Please correct the highlighted fields.',
        data: null,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProgramError(err).message, data: null };
    }

    try {
      const s = validation.sanitized;
      // Pass the user's requested code so PostgreSQL advisory lock resolves
      // the authoritative next available suffix safely under concurrency.
      const { data, error } = await supabase.rpc('rpc_create_design_program', {
        p_design_no: s.requestedCode,
        p_party_name: s.partyName,
        p_design_date: s.programDate,
        p_total_pcs: null,
        p_length_type: s.lengthType,
        p_notes: s.notes,
      });

      if (error) {
        const classified = classifyProgramError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_PROGRAM' ? { programCode: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }
      return { success: true, fieldErrors: {}, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProgramError(err).message, data: null };
    }
  }

  async function updateDesignProgram(programId, input, options = {}) {
    if (!programId) {
      return { success: false, fieldErrors: {}, error: 'Design ID is required.', data: null };
    }
    const validation = validateDesignStep1Input(input, { ...options, excludeProgramId: programId });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProgramError(err).message, data: null };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_update_design_program', {
        p_program_id: programId,
        p_design_no: s.programCode,
        p_party_name: s.partyName,
        p_design_date: s.programDate,
        p_total_pcs: null,
        p_length_type: s.lengthType,
        p_notes: s.notes,
        p_status: s.status,
        p_reason: input?.reason || null,
      });

      if (error) {
        const classified = classifyProgramError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_PROGRAM' ? { programCode: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }
      return { success: true, fieldErrors: {}, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProgramError(err).message, data: null };
    }
  }

  async function getProgramColorsWithSizes(programId) {
    if (!programId) return { data: [], error: null, featureUnavailable: false };
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyProgramError(err), featureUnavailable: false };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_get_program_colors_with_sizes', {
        p_program_id: programId,
      });
      if (error) {
        const classified = classifyProgramError(error);
        // When only Phase 2 migrations are live (draft migrations 20261227073000 &
        // 20261227080000 not yet applied), let ProgramDetail/ProgramForm load cleanly
        // without falsely reporting that Phase 2 tables are missing.
        if (classified.code === 'DESIGN_FORM_MIGRATION_PENDING') {
          return { data: [], error: null, featureUnavailable: true, notice: classified.message };
        }
        return { data: [], error: classified, featureUnavailable: false };
      }
      return { data: Array.isArray(data) ? data : [], error: null, featureUnavailable: false };
    } catch (err) {
      return { data: [], error: classifyProgramError(err), featureUnavailable: false };
    }
  }

  async function saveProgramColorsAndSizes(programId, colors, { reason = null } = {}) {
    if (!programId) {
      return { success: false, formError: 'Design ID is required.', colorErrors: [], data: [] };
    }
    const validation = validateDesignStep2Colors(colors);
    if (!validation.valid) {
      return {
        success: false,
        formError: validation.formError,
        colorErrors: validation.colorErrors,
        data: [],
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, formError: classifyProgramError(err).message, colorErrors: [], data: [] };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_save_program_colors_and_sizes', {
        p_program_id: programId,
        p_colors: validation.sanitized,
        p_reason: reason || null,
      });
      if (error) {
        return { success: false, formError: classifyProgramError(error).message, colorErrors: [], data: [] };
      }
      return { success: true, formError: '', colorErrors: [], data: Array.isArray(data) ? data : [] };
    } catch (err) {
      return { success: false, formError: classifyProgramError(err).message, colorErrors: [], data: [] };
    }
  }

  async function softDeleteProgram(programId, { reason = null } = {}) {
    if (!programId) {
      return { success: false, code: 'INVALID_ID', error: 'Design ID is required.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      const classified = classifyProgramError(err);
      return { success: false, code: classified.code, error: classified.message, data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_soft_delete_program', {
        p_program_id: programId,
        p_reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
      });
      if (error) {
        const classified = classifyProgramError(error);
        return { success: false, code: classified.code, error: classified.message, data: null };
      }
      return { success: true, code: null, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      const classified = classifyProgramError(err);
      return { success: false, code: classified.code, error: classified.message, data: null };
    }
  }

  async function listDeletedPrograms() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyProgramError(err) };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_deleted_programs');
      if (error) {
        return { data: [], error: classifyProgramError(error) };
      }
      return { data: Array.isArray(data) ? data : [], error: null };
    } catch (err) {
      return { data: [], error: classifyProgramError(err) };
    }
  }

  async function restoreProgram(programId, { reason = null } = {}) {
    if (!programId) {
      return { success: false, error: 'Design ID is required.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyProgramError(err).message, data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_restore_program', {
        p_program_id: programId,
        p_reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
      });
      if (error) {
        return { success: false, error: classifyProgramError(error).message, data: null };
      }
      return { success: true, error: null, data: normalizeProgramRow(data) };
    } catch (err) {
      return { success: false, error: classifyProgramError(err).message, data: null };
    }
  }

  return {
    listPrograms,
    getProgramById,
    createProgram,
    updateProgram,
    createDesignProgram,
    updateDesignProgram,
    getProgramColorsWithSizes,
    saveProgramColorsAndSizes,
    softDeleteProgram,
    listDeletedPrograms,
    restoreProgram,
  };
}

const defaultProgramService = createProgramService();

export const listPrograms = defaultProgramService.listPrograms;
export const getProgramById = defaultProgramService.getProgramById;
export const createProgram = defaultProgramService.createProgram;
export const updateProgram = defaultProgramService.updateProgram;
export const createDesignProgram = defaultProgramService.createDesignProgram;
export const updateDesignProgram = defaultProgramService.updateDesignProgram;
export const getProgramColorsWithSizes = defaultProgramService.getProgramColorsWithSizes;
export const saveProgramColorsAndSizes = defaultProgramService.saveProgramColorsAndSizes;
export const softDeleteProgram = defaultProgramService.softDeleteProgram;
export const listDeletedPrograms = defaultProgramService.listDeletedPrograms;
export const restoreProgram = defaultProgramService.restoreProgram;

export default defaultProgramService;
