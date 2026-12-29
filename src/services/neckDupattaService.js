import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

export const MATERIAL_TYPES = Object.freeze(['NECK', 'DUPATTA']);
export const ISSUE_DESTINATIONS = Object.freeze(['EMBROIDERY', 'KHATLI']);
export const RETURN_STATUSES = Object.freeze([
  'PENDING',
  'PARTIALLY_RETURNED',
  'FULLY_RETURNED',
]);

/**
 * Derives return status cleanly from issued & returned meter totals.
 */
export function computeReturnStatus(issuedMeters, returnedMeters) {
  const issued = Number(issuedMeters ?? 0);
  const returned = Number(returnedMeters ?? 0);
  if (!Number.isFinite(returned) || returned <= 0) return 'PENDING';
  if (issued - returned <= 0.0005) return 'FULLY_RETURNED';
  return 'PARTIALLY_RETURNED';
}

/**
 * Human-readable label for a return status code.
 */
export function getReturnStatusLabel(status) {
  if (status === 'FULLY_RETURNED') return 'Fully Returned';
  if (status === 'PARTIALLY_RETURNED') return 'Partially Returned';
  return 'Pending';
}

/**
 * Returns the allowed processing destinations for a given material type.
 * Business rule:
 *   - DUPATTA -> EMBROIDERY only (never Khatli).
 *   - NECK    -> EMBROIDERY or KHATLI.
 */
export function getAllowedDestinations(materialType) {
  const normalized = typeof materialType === 'string' ? materialType.trim().toUpperCase() : '';
  if (normalized === 'DUPATTA') return ['EMBROIDERY'];
  if (normalized === 'NECK') return ['EMBROIDERY', 'KHATLI'];
  return [];
}

/**
 * Classifies Supabase / PostgREST / network errors for Neck & Dupatta issue operations.
 */
export function classifyNeckDupattaError(err) {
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
    (lower.includes('neck_dupatta_issues') && lower.includes('does not exist'))
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Neck & Dupatta issue tables are not yet applied on Supabase. Apply the Phase 3 draft migrations (20261227051500 & 20261227053000) to enable live saving.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform or view this Neck & Dupatta action.',
    };
  }

  if (code === '23505' || lower.includes('duplicate')) {
    return {
      code: 'DUPLICATE_ISSUE',
      message: message || 'This issue transaction was already submitted.',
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
    message: message || 'Unable to complete the Neck & Dupatta operation right now.',
  };
}

/**
 * Validates a Neck or Dupatta material issue request before calling the RPC.
 * Enforces:
 *   - Dupatta -> Embroidery only (blocks Khatli)
 *   - Neck    -> Embroidery or Khatli
 *   - Must select an explicit Godown fabric bucket with sufficient available meters
 *   - Rejects zero, negative, or over-available meter quantities
 */
export function validateNeckDupattaIssueInput(input = {}, { availableMeters = null } = {}) {
  const errors = {};
  const programId = typeof input.programId === 'string' ? input.programId.trim() : '';
  const programColorId = typeof input.programColorId === 'string' ? input.programColorId.trim() : '';
  const fabricType = typeof input.fabricType === 'string' ? input.fabricType.trim() : '';
  const materialType = typeof input.materialType === 'string' ? input.materialType.trim().toUpperCase() : '';
  const destination = typeof input.destination === 'string' ? input.destination.trim().toUpperCase() : '';
  const issueDate = typeof input.issueDate === 'string' ? input.issueDate.trim() : '';
  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';

  if (!programId) {
    errors.programId = 'Select a Program.';
  }
  if (!programColorId) {
    errors.programColorId = 'Select a Color for this Program.';
  }
  if (!fabricType) {
    errors.fabricType = 'Select an available Godown fabric stock bucket.';
  }
  if (!MATERIAL_TYPES.includes(materialType)) {
    errors.materialType = 'Select material type: Neck or Dupatta.';
  }
  if (!ISSUE_DESTINATIONS.includes(destination)) {
    errors.destination = 'Select destination: Embroidery or Khatli.';
  } else if (materialType === 'DUPATTA' && destination !== 'EMBROIDERY') {
    errors.destination = 'Dupatta can only be issued to Embroidery. Khatli is not allowed for Dupatta.';
  }

  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    errors.issueDate = 'Enter a valid issue date (YYYY-MM-DD).';
  }

  const rawMeter = input.meterQty === '' || input.meterQty === null || input.meterQty === undefined
    ? NaN
    : Number(input.meterQty);
  if (!Number.isFinite(rawMeter) || rawMeter <= 0) {
    errors.meterQty = 'Enter meter quantity greater than 0.';
  } else if (availableMeters !== null && availableMeters !== undefined) {
    const avail = Number(availableMeters);
    const label = MATERIAL_TYPES.includes(materialType) ? materialType : 'component';
    if (!Number.isFinite(avail) || avail <= 0) {
      errors.meterQty = `No ${label} stock is available in Godown. Allocate from GENERAL first.`;
    } else if (rawMeter > avail) {
      errors.meterQty = `Insufficient ${label} stock in Godown. Available: ${avail.toFixed(2)} m.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      programId,
      programColorId,
      fabricType,
      materialType,
      destination,
      issueDate,
      meterQty: Number(rawMeter.toFixed(3)),
      remarks: remarks || null,
    },
  };
}

/**
 * Validates a partial or full return against an existing Neck/Dupatta issue.
 * Strictly enforces:
 *   - Return destination matches original issue destination (never cross-stage).
 *   - DUPATTA can only return from EMBROIDERY.
 *   - Returned meters > 0 and <= outstanding issued meters.
 */
export function validateNeckDupattaReturnInput(input = {}, { issue = null } = {}) {
  const errors = {};
  const issueId = typeof input.issueId === 'string' ? input.issueId.trim() : '';
  const returnDate = typeof input.returnDate === 'string' ? input.returnDate.trim() : '';
  const requestedDest = typeof input.sourceDestination === 'string'
    ? input.sourceDestination.trim().toUpperCase()
    : '';

  if (!issueId) {
    errors.issueId = 'Select an issued record to return.';
  }
  if (!returnDate || !/^\d{4}-\d{2}-\d{2}$/.test(returnDate)) {
    errors.returnDate = 'Enter a valid return date (YYYY-MM-DD).';
  }

  const rawMeter = input.meterQty === '' || input.meterQty === null || input.meterQty === undefined
    ? NaN
    : Number(input.meterQty);

  if (issue) {
    const issuedDest = (issue.destination || '').toUpperCase();
    if (requestedDest && requestedDest !== issuedDest) {
      errors.sourceDestination = `Return must be from ${issuedDest} (original issue destination).`;
    } else if (issue.material_type === 'DUPATTA' && issuedDest !== 'EMBROIDERY') {
      errors.sourceDestination = 'Dupatta can only return from Embroidery.';
    }

    const issuedQty = Number(issue.meter_qty ?? 0);
    const returnedQty = Number(issue.total_returned_meters ?? 0);
    const outstanding = Number(
      (issue.outstanding_meters !== undefined ? issue.outstanding_meters : Math.max(issuedQty - returnedQty, 0)).toFixed(3)
    );

    if (outstanding <= 0) {
      errors.meterQty = 'This issue is already fully returned.';
    } else if (!Number.isFinite(rawMeter) || rawMeter <= 0) {
      errors.meterQty = 'Enter returned meter quantity greater than 0.';
    } else if (rawMeter > outstanding) {
      errors.meterQty = `Return quantity exceeds outstanding balance (${outstanding.toFixed(2)} m).`;
    }
  } else if (!Number.isFinite(rawMeter) || rawMeter <= 0) {
    errors.meterQty = 'Enter returned meter quantity greater than 0.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
  return {
    valid: true,
    errors: {},
    sanitized: {
      issueId,
      returnDate,
      meterQty: Number(rawMeter.toFixed(3)),
      sourceDestination: issue ? (issue.destination || '').toUpperCase() : (requestedDest || null),
      remarks: remarks || null,
    },
  };
}

/**
 * Normalizes a curated issue row returned from `rpc_list_neck_dupatta_issues()`.
 */
export function normalizeNeckDupattaIssueRow(row) {
  if (!row) return null;
  const issuedMeters = Number(Number(row.meter_qty ?? 0).toFixed(3));
  const returnedMeters = Number(Number(row.total_returned_meters ?? 0).toFixed(3));
  const outstandingMeters = row.outstanding_meters !== undefined
    ? Number(Math.max(Number(row.outstanding_meters), 0).toFixed(3))
    : Number(Math.max(issuedMeters - returnedMeters, 0).toFixed(3));
  const returnStatus = RETURN_STATUSES.includes(row.return_status)
    ? row.return_status
    : computeReturnStatus(issuedMeters, returnedMeters);

  return {
    id: row.id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    material_type: row.material_type === 'DUPATTA' ? 'DUPATTA' : 'NECK',
    destination: row.destination === 'KHATLI' ? 'KHATLI' : 'EMBROIDERY',
    source_location: row.source_location ?? 'GODOWN',
    destination_location:
      row.destination_location ?? (row.destination === 'KHATLI' ? 'KHATLI_PENDING' : 'EMBROIDERY_PENDING'),
    issue_date: row.issue_date ?? '',
    meter_qty: issuedMeters,
    total_returned_meters: returnedMeters,
    outstanding_meters: outstandingMeters,
    return_count: Number(row.return_count ?? 0),
    return_status: returnStatus,
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

/**
 * Normalizes a curated return row returned from `rpc_list_neck_dupatta_returns()`.
 */
export function normalizeNeckDupattaReturnRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    issue_id: row.issue_id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    material_type: row.material_type === 'DUPATTA' ? 'DUPATTA' : 'NECK',
    source_destination: row.source_destination === 'KHATLI' ? 'KHATLI' : 'EMBROIDERY',
    source_location:
      row.source_location ?? (row.source_destination === 'KHATLI' ? 'KHATLI_PENDING' : 'EMBROIDERY_PENDING'),
    destination_location: row.destination_location ?? 'GODOWN',
    issue_date: row.issue_date ?? '',
    issued_meter_qty: Number(row.issued_meter_qty ?? 0),
    return_date: row.return_date ?? '',
    meter_qty: Number(row.meter_qty ?? 0),
    total_returned_meters: row.total_returned_meters !== undefined ? Number(row.total_returned_meters) : undefined,
    outstanding_meters: row.outstanding_meters !== undefined ? Number(row.outstanding_meters) : undefined,
    return_status: row.return_status ?? undefined,
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

/**
 * Computes summary metrics for a list of Neck or Dupatta issue records.
 */
export function getIssueHistorySummary(rows) {
  const list = rows || [];
  const totalMeters = list.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0);
  const totalReturned = list.reduce((sum, r) => sum + Number(r.total_returned_meters || 0), 0);
  const totalOutstanding = list.reduce((sum, r) => sum + Number(r.outstanding_meters ?? r.meter_qty ?? 0), 0);
  const embroideryCount = list.filter((r) => r.destination === 'EMBROIDERY').length;
  const khatliCount = list.filter((r) => r.destination === 'KHATLI').length;
  return {
    count: list.length,
    embroideryCount,
    khatliCount,
    totalMeters: Number(totalMeters.toFixed(3)),
    totalReturnedMeters: Number(totalReturned.toFixed(3)),
    totalOutstandingMeters: Number(totalOutstanding.toFixed(3)),
  };
}

/**
 * Computes summary metrics for Return History rows.
 */
export function getReturnHistorySummary(rows) {
  const list = rows || [];
  const totalReturnedMeters = list.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0);
  return {
    count: list.length,
    totalReturnedMeters: Number(totalReturnedMeters.toFixed(3)),
  };
}

/**
 * Filters issue history strictly by material type, destination, Program, Color & optional search.
 */
export function filterNeckDupattaIssues(
  rows,
  { materialType = 'ALL', destination = 'ALL', searchProgram = '', color = '', search = '' } = {}
) {
  const qProg = searchProgram.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  const q = search.trim().toLowerCase();
  return (rows || []).filter((item) => {
    if (materialType === 'NECK' && item.material_type !== 'NECK') return false;
    if (materialType === 'DUPATTA' && item.material_type !== 'DUPATTA') return false;
    if (destination === 'EMBROIDERY' && item.destination !== 'EMBROIDERY') return false;
    if (destination === 'KHATLI' && item.destination !== 'KHATLI') return false;
    if (qProg && !(item.program_code || '').toLowerCase().includes(qProg)) return false;
    if (qColor) {
      const colText = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!colText.includes(qColor)) return false;
    }
    if (q) {
      const hay = `${item.program_code || ''} ${item.color_no || ''} ${item.color_name || ''} ${item.fabric_type || ''} ${item.destination || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Returns only issues that still have outstanding unreturned meters (> 0).
 */
export function filterPendingReturns(rows, filters = {}) {
  return filterNeckDupattaIssues(rows, filters).filter(
    (item) => Number(item.outstanding_meters ?? item.meter_qty ?? 0) > 0
  );
}

/**
 * Filters return history records by material type, destination, Program, Color & optional search.
 */
export function filterNeckDupattaReturns(
  rows,
  { materialType = 'ALL', destination = 'ALL', searchProgram = '', color = '', search = '' } = {}
) {
  const qProg = searchProgram.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  const q = search.trim().toLowerCase();
  return (rows || []).filter((item) => {
    if (materialType === 'NECK' && item.material_type !== 'NECK') return false;
    if (materialType === 'DUPATTA' && item.material_type !== 'DUPATTA') return false;
    if (destination === 'EMBROIDERY' && item.source_destination !== 'EMBROIDERY') return false;
    if (destination === 'KHATLI' && item.source_destination !== 'KHATLI') return false;
    if (qProg && !(item.program_code || '').toLowerCase().includes(qProg)) return false;
    if (qColor) {
      const colText = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!colText.includes(qColor)) return false;
    }
    if (q) {
      const hay = `${item.program_code || ''} ${item.color_no || ''} ${item.color_name || ''} ${item.fabric_type || ''} ${item.source_destination || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Pure helper: derives issueable (Design + Color + Fabric + Component) rows strictly
 * where the corresponding component balance in Godown is > 0.
 * Zero-stock components are NEVER returned as issueable.
 */
export function buildPendingIssueRows(godownRows = []) {
  const result = [];
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    const neckM = Number(r.neck_meters ?? 0);
    const dupM = Number(r.dupatta_meters ?? 0);
    if (neckM > 0) {
      result.push({
        key: `${r.key}::NECK`,
        program_id: r.program_id,
        program_code: r.program_code,
        party_name: r.party_name,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabric_type: r.fabric_type,
        component: 'NECK',
        available_meters: Number(neckM.toFixed(3)),
      });
    }
    if (dupM > 0) {
      result.push({
        key: `${r.key}::DUPATTA`,
        program_id: r.program_id,
        program_code: r.program_code,
        party_name: r.party_name,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabric_type: r.fabric_type,
        component: 'DUPATTA',
        available_meters: Number(dupM.toFixed(3)),
      });
    }
  }
  return result.sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true }) ||
    (a.color_name || '').localeCompare(b.color_name || '') ||
    a.component.localeCompare(b.component)
  );
}

/**
 * Pure helper: derives Godown GENERAL fabric rows with positive balance (> 0)
 * that can be allocated into independent NECK or DUPATTA stock before issuing.
 */
export function buildGodownGeneralRows(godownRows = []) {
  const result = [];
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    const generalM = Number(r.general_meters ?? 0);
    if (generalM > 0) {
      result.push({
        key: `${r.key}::GENERAL`,
        program_id: r.program_id,
        program_code: r.program_code,
        party_name: r.party_name,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabric_type: r.fabric_type,
        available_general_meters: Number(generalM.toFixed(3)),
        neck_meters: Number(Number(r.neck_meters ?? 0).toFixed(3)),
        dupatta_meters: Number(Number(r.dupatta_meters ?? 0).toFixed(3)),
      });
    }
  }
  return result.sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true }) ||
    (a.color_name || '').localeCompare(b.color_name || '') ||
    (a.fabric_type || '').localeCompare(b.fabric_type || '')
  );
}

/**
 * Pure helper: derives EXACTLY ONE eligible issue row per (Design + Color + Main Fabric)
 * with positive available Godown stock (direct from Main Fabric — NO intermediate allocation).
 * Non-main fabrics are NEVER returned as issue options.
 */
export function buildDirectMainFabricIssueRows(godownRows = [], programColors = []) {
  const mainByColor = new Map();
  for (const c of programColors || []) {
    if (!c?.id) continue;
    const key = typeof c.main_fabric_type === 'string' && c.main_fabric_type.trim()
      ? c.main_fabric_type.trim().toLowerCase()
      : null;
    if (key) mainByColor.set(c.id, { key, label: c.main_fabric_type.trim() });
  }

  const byDesignColor = new Map();
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    const fKey = (r.fabric_type_key || r.fabric_type || '').trim().toLowerCase();
    const declaredMain = mainByColor.get(r.program_color_id)
      || (r.main_fabric_type ? { key: r.main_fabric_type.trim().toLowerCase(), label: r.main_fabric_type.trim() } : null);

    const isMain = Boolean(r.is_main_fabric) || (declaredMain && fKey === declaredMain.key);
    if (!isMain) continue;

    // Direct Godown stock balance for Main Fabric (general_meters primarily; never merges non-main fabrics)
    const availMeters = Number(Number(r.general_meters ?? r.available_meters ?? 0).toFixed(3));
    if (availMeters <= 0) continue;

    const dcKey = `${r.program_id}::${r.program_color_id}`;
    if (!byDesignColor.has(dcKey)) {
      byDesignColor.set(dcKey, {
        key: dcKey,
        program_id: r.program_id,
        program_code: r.program_code,
        party_name: r.party_name,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabric_type: r.fabric_type,
        fabric_type_key: fKey,
        available_meters: availMeters,
        roll_count: Number(r.roll_count ?? 0),
      });
    }
  }

  return [...byDesignColor.values()].sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true }) ||
    (a.color_name || '').localeCompare(b.color_name || '')
  );
}

/**
 * Pure helper: lists Design Colors that have positive Godown fabric stock
 * but do NOT yet have a designated Main Fabric.
 */
export function getUnselectedMainFabricColors(godownRows = [], programColors = []) {
  const hasMain = new Set();
  for (const c of programColors || []) {
    if (c?.id && typeof c.main_fabric_type === 'string' && c.main_fabric_type.trim()) {
      hasMain.add(c.id);
    }
  }
  const map = new Map();
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    if (r.is_main_fabric || r.main_fabric_type) {
      hasMain.add(r.program_color_id);
      continue;
    }
    if (hasMain.has(r.program_color_id)) continue;
    const avail = Number(r.general_meters ?? r.available_meters ?? 0);
    if (avail <= 0) continue;
    const dcKey = `${r.program_id}::${r.program_color_id}`;
    if (!map.has(dcKey)) {
      map.set(dcKey, {
        key: dcKey,
        program_id: r.program_id,
        program_code: r.program_code,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabrics: [],
      });
    }
    const entry = map.get(dcKey);
    if (!entry.fabrics.some((f) => f.key === (r.fabric_type_key || r.fabric_type))) {
      entry.fabrics.push({
        key: r.fabric_type_key || r.fabric_type,
        fabric_type: r.fabric_type,
        available_meters: avail,
      });
    }
  }
  return [...map.values()].sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true }) ||
    (a.color_name || '').localeCompare(b.color_name || '')
  );
}

/**
 * Supabase-backed Neck & Dupatta Issue service (zero SQLite, canonical stock ledger RPCs).
 */
export function createNeckDupattaService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listIssues({ materialType = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyNeckDupattaError(err) };
    }

    const filter = materialType === 'NECK' || materialType === 'DUPATTA' ? materialType : null;

    try {
      const { data, error } = await supabase.rpc('rpc_list_neck_dupatta_issues', {
        p_material_type: filter,
      });
      if (error) {
        return { data: [], error: classifyNeckDupattaError(error) };
      }
      const rows = Array.isArray(data)
        ? data.map(normalizeNeckDupattaIssueRow).filter(Boolean)
        : [];
      return { data: rows, error: null };
    } catch (err) {
      return { data: [], error: classifyNeckDupattaError(err) };
    }
  }

  async function createIssue(input, { availableMeters = null, idempotencyKey = null } = {}) {
    const validation = validateNeckDupattaIssueInput(input, { availableMeters });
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
        error: classifyNeckDupattaError(err).message,
        data: null,
      };
    }

    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();

    try {
      const { data, error } = await supabase.rpc('rpc_create_neck_dupatta_issue', {
        p_program_id: s.programId,
        p_program_color_id: s.programColorId,
        p_fabric_type: s.fabricType,
        p_material_type: s.materialType,
        p_destination: s.destination,
        p_issue_date: s.issueDate,
        p_meter_qty: s.meterQty,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) {
        return {
          success: false,
          fieldErrors: {},
          error: classifyNeckDupattaError(error).message,
          data: null,
        };
      }
      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeNeckDupattaIssueRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyNeckDupattaError(err).message,
        data: null,
      };
    }
  }

  async function listReturns({ materialType = null, issueId = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyNeckDupattaError(err) };
    }

    const filter = materialType === 'NECK' || materialType === 'DUPATTA' ? materialType : null;

    try {
      const { data, error } = await supabase.rpc('rpc_list_neck_dupatta_returns', {
        p_material_type: filter,
        p_issue_id: issueId || null,
      });
      if (error) {
        return { data: [], error: classifyNeckDupattaError(error) };
      }
      const rows = Array.isArray(data)
        ? data.map(normalizeNeckDupattaReturnRow).filter(Boolean)
        : [];
      return { data: rows, error: null };
    } catch (err) {
      return { data: [], error: classifyNeckDupattaError(err) };
    }
  }

  async function createReturn(input, { issue = null, idempotencyKey = null } = {}) {
    const validation = validateNeckDupattaReturnInput(input, { issue });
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
        error: classifyNeckDupattaError(err).message,
        data: null,
      };
    }

    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();

    try {
      const { data, error } = await supabase.rpc('rpc_create_neck_dupatta_return', {
        p_issue_id: s.issueId,
        p_return_date: s.returnDate,
        p_meter_qty: s.meterQty,
        p_remarks: s.remarks,
        p_source_destination: s.sourceDestination,
        p_idempotency_key: key,
      });
      if (error) {
        return {
          success: false,
          fieldErrors: {},
          error: classifyNeckDupattaError(error).message,
          data: null,
        };
      }
      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeNeckDupattaReturnRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyNeckDupattaError(err).message,
        data: null,
      };
    }
  }

  return {
    listIssues,
    createIssue,
    listReturns,
    createReturn,
  };
}

const defaultNeckDupattaService = createNeckDupattaService();

export const listNeckDupattaIssues = defaultNeckDupattaService.listIssues;
export const createNeckDupattaIssue = defaultNeckDupattaService.createIssue;
export const listNeckDupattaReturns = defaultNeckDupattaService.listReturns;
export const createNeckDupattaReturn = defaultNeckDupattaService.createReturn;

export default defaultNeckDupattaService;
