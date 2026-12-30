import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { buildDesignMainFabricMap } from './colorService.js';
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
 * with positive available Godown stock (direct from the DESIGN's single Main Fabric —
 * NO intermediate allocation). Non-main fabrics are NEVER returned as issue options.
 * Colors that do not have the Design's Main Fabric Type are NOT eligible and never
 * auto-promote a different fabric.
 */
export function buildDirectMainFabricIssueRows(godownRows = [], programColors = [], programs = []) {
  const designMainMap = buildDesignMainFabricMap({ programs, programColors, godownRows });

  const byDesignColor = new Map();
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    const fKey = (r.fabric_type_key || r.fabric_type || '').trim().toLowerCase();
    const declaredMain = designMainMap.get(r.program_id) || null;
    const declaredKey = declaredMain ? declaredMain.trim().toLowerCase() : null;

    if (!declaredKey || fKey !== declaredKey) continue;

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
 * Pure helper: lists Designs (grouped with their available Godown fabrics) that
 * have positive Godown fabric stock but do NOT yet have a Design-level Main Fabric.
 * If a Design already has a Main Fabric chosen, Colors lacking that fabric are NOT
 * listed here (never auto-select or prompt a different Main Fabric for a single Color).
 */
export function getUnselectedMainFabricColors(godownRows = [], programColors = [], programs = []) {
  const designMainMap = buildDesignMainFabricMap({ programs, programColors, godownRows });
  const map = new Map();
  for (const r of godownRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    if (designMainMap.has(r.program_id)) continue;
    const avail = Number(r.general_meters ?? r.available_meters ?? 0);
    if (avail <= 0) continue;
    const dKey = r.program_id;
    if (!map.has(dKey)) {
      map.set(dKey, {
        key: dKey,
        program_id: r.program_id,
        program_code: r.program_code,
        program_color_id: r.program_color_id,
        color_no: r.color_no,
        color_name: r.color_name,
        fabrics: [],
      });
    }
    const entry = map.get(dKey);
    const fKey = (r.fabric_type_key || r.fabric_type || '').trim().toLowerCase();
    const existing = entry.fabrics.find((f) => f.key === fKey);
    if (existing) {
      existing.available_meters = Number((existing.available_meters + avail).toFixed(3));
    } else {
      entry.fabrics.push({
        key: fKey,
        fabric_type: r.fabric_type,
        available_meters: avail,
      });
    }
  }
  return [...map.values()].sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
  );
}

/**
 * Groups eligible direct Main Fabric stock strictly by Design (`program_id`).
 * - Returns ONLY Designs that have at least one issueable Color (`available_meters > 0`).
 * - Inside each Design, lists every Color of that Design, clearly marking which are
 *   available for issue (`available: true`) and which are unavailable (`available: false`).
 * - Tracks separate already-issued Neck and Dupatta meters per Color from real issue rows.
 * - Never merges stock across Designs or Colors.
 */
export function groupEligibleStockByDesign(eligibleRows = [], programColors = [], issues = []) {
  const issuedByColor = new Map();
  for (const iss of issues || []) {
    if (!iss?.program_id || !iss?.program_color_id) continue;
    const key = `${iss.program_id}::${iss.program_color_id}`;
    const cur = issuedByColor.get(key) || { neck: 0, dupatta: 0 };
    const qty = Number(iss.meter_qty ?? 0);
    if (iss.material_type === 'DUPATTA') {
      cur.dupatta = Number((cur.dupatta + qty).toFixed(3));
    } else if (iss.material_type === 'NECK') {
      cur.neck = Number((cur.neck + qty).toFixed(3));
    }
    issuedByColor.set(key, cur);
  }

  const eligibleByDesign = new Map();
  for (const r of eligibleRows || []) {
    if (!r?.program_id || !r?.program_color_id) continue;
    const avail = Number(r.available_meters ?? 0);
    if (avail <= 0) continue;
    if (!eligibleByDesign.has(r.program_id)) {
      eligibleByDesign.set(r.program_id, {
        program_id: r.program_id,
        program_code: r.program_code || '',
        party_name: r.party_name || '',
        main_fabric_type: r.fabric_type || '',
        eligibleMap: new Map(),
      });
    }
    eligibleByDesign.get(r.program_id).eligibleMap.set(r.program_color_id, {
      program_id: r.program_id,
      program_code: r.program_code || '',
      party_name: r.party_name || '',
      program_color_id: r.program_color_id,
      color_no: r.color_no ?? null,
      color_name: r.color_name || '',
      fabric_type: r.fabric_type || '',
      available_meters: Number(avail.toFixed(3)),
      roll_count: Number(r.roll_count ?? 0),
    });
  }

  const colorsByDesign = new Map();
  for (const pc of programColors || []) {
    if (!pc?.program_id || !pc?.id) continue;
    if (!colorsByDesign.has(pc.program_id)) colorsByDesign.set(pc.program_id, []);
    colorsByDesign.get(pc.program_id).push(pc);
  }

  const designs = [];
  for (const [programId, meta] of eligibleByDesign.entries()) {
    const colorMap = new Map();
    for (const [colorId, elig] of meta.eligibleMap.entries()) {
      const issued = issuedByColor.get(`${programId}::${colorId}`) || { neck: 0, dupatta: 0 };
      colorMap.set(colorId, {
        ...elig,
        available: true,
        neck_issued_meters: issued.neck,
        dupatta_issued_meters: issued.dupatta,
      });
    }

    for (const pc of colorsByDesign.get(programId) || []) {
      if (colorMap.has(pc.id)) continue;
      const issued = issuedByColor.get(`${programId}::${pc.id}`) || { neck: 0, dupatta: 0 };
      colorMap.set(pc.id, {
        program_id: programId,
        program_code: meta.program_code,
        party_name: meta.party_name,
        program_color_id: pc.id,
        color_no: pc.color_no ?? null,
        color_name: pc.color_name || '',
        fabric_type: meta.main_fabric_type,
        available_meters: 0,
        roll_count: 0,
        available: false,
        neck_issued_meters: issued.neck,
        dupatta_issued_meters: issued.dupatta,
      });
    }

    const colors = [...colorMap.values()].sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1;
      return (a.color_name || '').localeCompare(b.color_name || '');
    });

    const availableColors = colors.filter((c) => c.available);
    const totalAvailableMeters = Number(
      availableColors.reduce((sum, c) => sum + c.available_meters, 0).toFixed(3)
    );
    const totalNeckIssuedMeters = Number(
      colors.reduce((sum, c) => sum + c.neck_issued_meters, 0).toFixed(3)
    );
    const totalDupattaIssuedMeters = Number(
      colors.reduce((sum, c) => sum + c.dupatta_issued_meters, 0).toFixed(3)
    );

    designs.push({
      program_id: programId,
      program_code: meta.program_code,
      party_name: meta.party_name,
      main_fabric_type: meta.main_fabric_type,
      colors,
      available_color_count: availableColors.length,
      unavailable_color_count: colors.length - availableColors.length,
      total_color_count: colors.length,
      total_available_meters: totalAvailableMeters,
      total_neck_issued_meters: totalNeckIssuedMeters,
      total_dupatta_issued_meters: totalDupattaIssuedMeters,
    });
  }

  return designs.sort((a, b) =>
    (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
  );
}

/**
 * Validates issuing Neck or Dupatta across one or multiple selected Colors of a single Design.
 * Supports:
 *  - `quantityMode === 'COMMON'`: one meter quantity applied separately to every selected Color.
 *  - `quantityMode === 'INDIVIDUAL'`: custom meter quantity per selected Color.
 * Enforces every selected Color's own available balance (never pools stock across Colors).
 */
export function validateBatchIssueSelection({
  design = null,
  selectedColorIds = [],
  quantityMode = 'COMMON',
  commonMeterQty = '',
  individualMeters = {},
  materialType = 'NECK',
  destination = 'EMBROIDERY',
  issueDate = '',
  remarks = '',
} = {}) {
  const colorErrors = {};
  const formErrors = {};

  if (!design?.program_id) {
    formErrors.design = 'Expand a Design and select at least one Color.';
    return { valid: false, formErrors, colorErrors, items: [], totalMeters: 0 };
  }

  const normalizedMaterial = typeof materialType === 'string' ? materialType.trim().toUpperCase() : '';
  const effectiveDest = normalizedMaterial === 'DUPATTA'
    ? 'EMBROIDERY'
    : (typeof destination === 'string' ? destination.trim().toUpperCase() : '');

  if (!MATERIAL_TYPES.includes(normalizedMaterial)) {
    formErrors.materialType = 'Select Neck or Dupatta.';
  }
  if (!ISSUE_DESTINATIONS.includes(effectiveDest)) {
    formErrors.destination = 'Select Embroidery or Khatli.';
  } else if (normalizedMaterial === 'DUPATTA' && effectiveDest !== 'EMBROIDERY') {
    formErrors.destination = 'Dupatta can only be issued to Embroidery.';
  }
  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate.trim())) {
    formErrors.issueDate = 'Enter a valid issue date.';
  }

  const ids = [...new Set((selectedColorIds || []).filter(Boolean))];
  if (ids.length === 0) {
    formErrors.selection = 'Select at least one available Color.';
    return { valid: false, formErrors, colorErrors, items: [], totalMeters: 0 };
  }

  const items = [];
  let totalMeters = 0;

  for (const colorId of ids) {
    const color = (design.colors || []).find((c) => c.program_color_id === colorId);
    if (!color || !color.available || Number(color.available_meters) <= 0) {
      colorErrors[colorId] = 'No available stock for this Color.';
      continue;
    }

    const rawVal = quantityMode === 'INDIVIDUAL' ? individualMeters?.[colorId] : commonMeterQty;
    const validation = validateNeckDupattaIssueInput(
      {
        programId: design.program_id,
        programColorId: color.program_color_id,
        fabricType: color.fabric_type || design.main_fabric_type,
        materialType: normalizedMaterial,
        destination: effectiveDest,
        issueDate: issueDate.trim(),
        meterQty: rawVal,
        remarks,
      },
      { availableMeters: color.available_meters }
    );

    if (!validation.valid) {
      colorErrors[colorId] = validation.errors.meterQty || Object.values(validation.errors)[0];
      continue;
    }

    items.push({
      color,
      payload: validation.sanitized,
    });
    totalMeters = Number((totalMeters + validation.sanitized.meterQty).toFixed(3));
  }

  if (quantityMode === 'COMMON') {
    const parsedCommon = commonMeterQty === '' || commonMeterQty === null || commonMeterQty === undefined
      ? NaN
      : Number(commonMeterQty);
    if (!Number.isFinite(parsedCommon) || parsedCommon <= 0) {
      formErrors.commonMeterQty = 'Enter meter quantity greater than 0.';
    }
  }

  const valid = Object.keys(formErrors).length === 0 && Object.keys(colorErrors).length === 0 && items.length === ids.length;
  return { valid, formErrors, colorErrors, items, totalMeters };
}

/**
 * Validates Neck only ('NECK'), Dupatta only ('DUPATTA'), or combined Neck + Dupatta ('BOTH')
 * issuing across one or multiple selected Colors of a single Design.
 *
 * CRITICAL STOCK SAFETY:
 *  - In 'BOTH' mode, Neck and Dupatta both draw from the SAME Color's Godown Main Fabric balance.
 *  - Validates `neckQty + dupattaQty <= available_meters` per Color so combined requests can
 *    NEVER accidentally over-issue a Color.
 *  - Produces separate per-(Color, Component) RPC payloads; never mixes Designs or Colors.
 */
export function validateCombinedIssueSelection({
  design = null,
  selectedColorIds = [],
  issueMode = 'NECK', // 'NECK' | 'DUPATTA' | 'BOTH'
  quantityMode = 'COMMON', // 'COMMON' | 'INDIVIDUAL'
  commonNeckQty = '',
  commonDupattaQty = '',
  individualNeckMeters = {},
  individualDupattaMeters = {},
  neckDestination = 'EMBROIDERY',
  issueDate = '',
  remarks = '',
} = {}) {
  const formErrors = {};
  const colorErrors = {};

  if (!design?.program_id) {
    formErrors.design = 'Select a Design to issue material.';
    return { valid: false, formErrors, colorErrors, items: [], perColor: [], neckTotalMeters: 0, dupattaTotalMeters: 0, totalMeters: 0 };
  }

  const mode = ['NECK', 'DUPATTA', 'BOTH'].includes(issueMode) ? issueMode : 'NECK';
  const includeNeck = mode === 'NECK' || mode === 'BOTH';
  const includeDupatta = mode === 'DUPATTA' || mode === 'BOTH';
  const effNeckDest = typeof neckDestination === 'string' && neckDestination.trim().toUpperCase() === 'KHATLI'
    ? 'KHATLI'
    : 'EMBROIDERY';

  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate.trim())) {
    formErrors.issueDate = 'Enter a valid issue date.';
  }

  if (quantityMode === 'COMMON') {
    if (includeNeck) {
      const n = commonNeckQty === '' || commonNeckQty === null || commonNeckQty === undefined ? NaN : Number(commonNeckQty);
      if (!Number.isFinite(n) || n <= 0) {
        formErrors.commonNeckQty = 'Enter Neck meters greater than 0.';
      }
    }
    if (includeDupatta) {
      const d = commonDupattaQty === '' || commonDupattaQty === null || commonDupattaQty === undefined ? NaN : Number(commonDupattaQty);
      if (!Number.isFinite(d) || d <= 0) {
        formErrors.commonDupattaQty = 'Enter Dupatta meters greater than 0.';
      }
    }
  }

  const ids = [...new Set((selectedColorIds || []).filter(Boolean))];
  if (ids.length === 0) {
    formErrors.selection = 'Select at least one available Color.';
    return { valid: false, formErrors, colorErrors, items: [], perColor: [], neckTotalMeters: 0, dupattaTotalMeters: 0, totalMeters: 0 };
  }

  const items = [];
  const perColor = [];
  let neckTotalMeters = 0;
  let dupattaTotalMeters = 0;

  for (const colorId of ids) {
    const color = (design.colors || []).find((c) => c.program_color_id === colorId);
    if (!color || !color.available || Number(color.available_meters) <= 0) {
      colorErrors[colorId] = 'No available stock for this Color.';
      continue;
    }

    const avail = Number(color.available_meters);
    const rawNeck = quantityMode === 'INDIVIDUAL' ? individualNeckMeters?.[colorId] : commonNeckQty;
    const rawDup = quantityMode === 'INDIVIDUAL' ? individualDupattaMeters?.[colorId] : commonDupattaQty;

    const nQty = includeNeck
      ? (rawNeck === '' || rawNeck === null || rawNeck === undefined ? NaN : Number(rawNeck))
      : 0;
    const dQty = includeDupatta
      ? (rawDup === '' || rawDup === null || rawDup === undefined ? NaN : Number(rawDup))
      : 0;

    if (includeNeck && (!Number.isFinite(nQty) || nQty <= 0)) {
      colorErrors[colorId] = 'Enter Neck meters greater than 0.';
      continue;
    }
    if (includeDupatta && (!Number.isFinite(dQty) || dQty <= 0)) {
      colorErrors[colorId] = 'Enter Dupatta meters greater than 0.';
      continue;
    }

    const combined = Number((nQty + dQty).toFixed(3));
    if (combined - avail > 0.0005) {
      colorErrors[colorId] = mode === 'BOTH'
        ? `Neck + Dupatta (${combined.toFixed(2)} m) exceeds available (${avail.toFixed(2)} m).`
        : `Exceeds available stock (${avail.toFixed(2)} m).`;
      continue;
    }

    let remainingForDup = avail;
    if (includeNeck) {
      const nv = validateNeckDupattaIssueInput(
        {
          programId: design.program_id,
          programColorId: color.program_color_id,
          fabricType: color.fabric_type || design.main_fabric_type,
          materialType: 'NECK',
          destination: effNeckDest,
          issueDate: issueDate.trim(),
          meterQty: nQty,
          remarks,
        },
        { availableMeters: avail }
      );
      if (!nv.valid) {
        colorErrors[colorId] = nv.errors.meterQty || Object.values(nv.errors)[0];
        continue;
      }
      items.push({ color, component: 'NECK', payload: nv.sanitized });
      neckTotalMeters = Number((neckTotalMeters + nv.sanitized.meterQty).toFixed(3));
      remainingForDup = Number((avail - nv.sanitized.meterQty).toFixed(3));
    }

    if (includeDupatta) {
      const dv = validateNeckDupattaIssueInput(
        {
          programId: design.program_id,
          programColorId: color.program_color_id,
          fabricType: color.fabric_type || design.main_fabric_type,
          materialType: 'DUPATTA',
          destination: 'EMBROIDERY',
          issueDate: issueDate.trim(),
          meterQty: dQty,
          remarks,
        },
        { availableMeters: remainingForDup }
      );
      if (!dv.valid) {
        // Roll back Neck item for this Color if Dupatta check failed
        if (includeNeck) {
          const last = items.pop();
          if (last) neckTotalMeters = Number((neckTotalMeters - last.payload.meterQty).toFixed(3));
        }
        colorErrors[colorId] = dv.errors.meterQty || Object.values(dv.errors)[0];
        continue;
      }
      items.push({ color, component: 'DUPATTA', payload: dv.sanitized });
      dupattaTotalMeters = Number((dupattaTotalMeters + dv.sanitized.meterQty).toFixed(3));
    }

    perColor.push({
      color,
      neckMeters: includeNeck ? Number(nQty.toFixed(3)) : 0,
      dupattaMeters: includeDupatta ? Number(dQty.toFixed(3)) : 0,
      combinedMeters: combined,
      remainingMeters: Number(Math.max(avail - combined, 0).toFixed(3)),
    });
  }

  const totalMeters = Number((neckTotalMeters + dupattaTotalMeters).toFixed(3));
  const valid = Object.keys(formErrors).length === 0 && Object.keys(colorErrors).length === 0 && perColor.length === ids.length;
  return { valid, formErrors, colorErrors, items, perColor, neckTotalMeters, dupattaTotalMeters, totalMeters };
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
