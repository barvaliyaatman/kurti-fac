import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

function parsePositiveInteger(raw) {
  if (raw === '' || raw === null || raw === undefined) return NaN;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return NaN;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : NaN;
}

/**
 * Classifies Supabase / PostgREST / network errors for Dupatta PCS & Production Issue.
 */
export function classifyProductionIssueError(err) {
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
    ((lower.includes('production_issues') || lower.includes('dupatta_pcs_receipts')) && lower.includes('does not exist'))
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Production Issue tables are not yet applied on Supabase. Apply the Phase 3 Task 5 local draft migration (20261227064500_phase3_production_issue.sql).',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this Production Issue action.',
    };
  }

  if (code === '23505' || lower.includes('duplicate')) {
    return {
      code: 'DUPLICATE_ISSUE',
      message: message || 'This transaction was already submitted.',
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
    message: message || 'Unable to complete the Production Issue operation right now.',
  };
}

/**
 * Validates recording actual Returned Dupatta PCS from an Embroidery Dupatta issue.
 */
export function validateDupattaPcsReceiptInput(input = {}, { issue = null } = {}) {
  const errors = {};
  const issueId = typeof input.issueId === 'string' ? input.issueId.trim() : '';
  const receiptDate = typeof input.receiptDate === 'string' ? input.receiptDate.trim() : '';
  const pcs = parsePositiveInteger(input.pcsQty);

  if (!issueId) {
    errors.issueId = 'Select an Embroidery Dupatta issue.';
  } else if (issue) {
    if (issue.material_type !== 'DUPATTA') {
      errors.issueId = 'Dupatta PCS receipt applies to DUPATTA issues only.';
    } else if (issue.destination !== 'EMBROIDERY') {
      errors.issueId = 'Dupatta PCS receipt must link to an Embroidery issue.';
    }
  }
  if (!receiptDate || !/^\d{4}-\d{2}-\d{2}$/.test(receiptDate)) {
    errors.receiptDate = 'Enter a valid receipt date (YYYY-MM-DD).';
  }
  if (!Number.isFinite(pcs)) {
    errors.pcsQty = 'Enter a positive whole number of PCS.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
  return {
    valid: true,
    errors: {},
    sanitized: { issueId, receiptDate, pcsQty: pcs, remarks: remarks || null },
  };
}

/**
 * Validates a COMBINED Production Issue (BOTH Neck PCS > 0 AND Dupatta PCS > 0 required).
 */
export function validateCombinedProductionIssueInput(
  input = {},
  { availableNeckPcs = null, availableDupattaPcs = null } = {}
) {
  const errors = {};
  const programId = typeof input.programId === 'string' ? input.programId.trim() : '';
  const programColorId = typeof input.programColorId === 'string' ? input.programColorId.trim() : '';
  const neckFabricType = typeof input.neckFabricType === 'string' ? input.neckFabricType.trim() : '';
  const dupattaFabricType = typeof input.dupattaFabricType === 'string' ? input.dupattaFabricType.trim() : '';
  const issueDate = typeof input.issueDate === 'string' ? input.issueDate.trim() : '';
  const neckPcs = parsePositiveInteger(input.neckPcs);
  const dupattaPcs = parsePositiveInteger(input.dupattaPcs);

  if (!programId) errors.programId = 'Select a Program / Design.';
  if (!programColorId) errors.programColorId = 'Select a Color for this Program.';
  if (!neckFabricType) errors.neckFabricType = 'No Neck PCS bucket selected.';
  if (!dupattaFabricType) errors.dupattaFabricType = 'No Dupatta PCS bucket selected.';
  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    errors.issueDate = 'Enter a valid issue date (YYYY-MM-DD).';
  }

  if (!Number.isFinite(neckPcs)) {
    errors.neckPcs = 'Enter Neck PCS greater than 0 (both Neck & Dupatta required).';
  } else if (availableNeckPcs !== null && availableNeckPcs !== undefined) {
    const avail = Number(availableNeckPcs);
    if (!Number.isFinite(avail) || avail <= 0) {
      errors.neckPcs = 'No Neck PCS available in Godown.';
    } else if (neckPcs > avail) {
      errors.neckPcs = `Insufficient Neck PCS. Available: ${avail} PCS.`;
    }
  }

  if (!Number.isFinite(dupattaPcs)) {
    errors.dupattaPcs = 'Enter Dupatta PCS greater than 0 (both Neck & Dupatta required).';
  } else if (availableDupattaPcs !== null && availableDupattaPcs !== undefined) {
    const avail = Number(availableDupattaPcs);
    if (!Number.isFinite(avail) || avail <= 0) {
      errors.dupattaPcs = 'No Dupatta PCS available in Godown.';
    } else if (dupattaPcs > avail) {
      errors.dupattaPcs = `Insufficient Dupatta PCS. Available: ${avail} PCS.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
  return {
    valid: true,
    errors: {},
    sanitized: {
      programId,
      programColorId,
      neckFabricType,
      dupattaFabricType,
      neckPcs,
      dupattaPcs,
      issueDate,
      remarks: remarks || null,
    },
  };
}

export function normalizeDupattaPcsReceiptRow(row) {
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
    receipt_date: row.receipt_date ?? '',
    pcs_qty: Number(row.pcs_qty ?? 0),
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

export function normalizeProductionIssueRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    neck_fabric_type: row.neck_fabric_type ?? '',
    dupatta_fabric_type: row.dupatta_fabric_type ?? '',
    neck_pcs: Number(row.neck_pcs ?? 0),
    dupatta_pcs: Number(row.dupatta_pcs ?? 0),
    source_location: row.source_location ?? 'GODOWN',
    destination_location: row.destination_location ?? 'CUTTING',
    issue_date: row.issue_date ?? '',
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

export function filterProductionIssues(rows, { searchProgram = '', color = '' } = {}) {
  const qProg = searchProgram.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  return (rows || []).filter((item) => {
    if (qProg && !(item.program_code || '').toLowerCase().includes(qProg)) return false;
    if (qColor) {
      const col = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!col.includes(qColor)) return false;
    }
    return true;
  });
}

export function getProductionIssueSummary(rows) {
  const list = rows || [];
  return {
    count: list.length,
    totalNeckPcs: list.reduce((s, r) => s + Number(r.neck_pcs || 0), 0),
    totalDupattaPcs: list.reduce((s, r) => s + Number(r.dupatta_pcs || 0), 0),
  };
}

/**
 * Supabase-backed Dupatta PCS Receipt & Combined Production Issue service.
 */
export function createProductionIssueService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listDupattaPcsReceipts({ issueId = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyProductionIssueError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_dupatta_pcs_receipts', {
        p_issue_id: issueId || null,
      });
      if (error) return { data: [], error: classifyProductionIssueError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeDupattaPcsReceiptRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyProductionIssueError(err) };
    }
  }

  async function recordDupattaPcsReceipt(input, { issue = null, idempotencyKey = null } = {}) {
    const validation = validateDupattaPcsReceiptInput(input, { issue });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProductionIssueError(err).message, data: null };
    }
    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();
    try {
      const { data, error } = await supabase.rpc('rpc_record_dupatta_pcs_receipt', {
        p_issue_id: s.issueId,
        p_receipt_date: s.receiptDate,
        p_pcs_qty: s.pcsQty,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) return { success: false, fieldErrors: {}, error: classifyProductionIssueError(error).message, data: null };
      return { success: true, fieldErrors: {}, error: null, data: normalizeDupattaPcsReceiptRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProductionIssueError(err).message, data: null };
    }
  }

  async function listProductionIssues() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyProductionIssueError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_production_issues');
      if (error) return { data: [], error: classifyProductionIssueError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeProductionIssueRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyProductionIssueError(err) };
    }
  }

  async function createProductionIssue(
    input,
    { availableNeckPcs = null, availableDupattaPcs = null, idempotencyKey = null } = {}
  ) {
    const validation = validateCombinedProductionIssueInput(input, {
      availableNeckPcs,
      availableDupattaPcs,
    });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProductionIssueError(err).message, data: null };
    }
    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();
    try {
      const { data, error } = await supabase.rpc('rpc_create_production_issue', {
        p_program_id: s.programId,
        p_program_color_id: s.programColorId,
        p_neck_fabric_type: s.neckFabricType,
        p_dupatta_fabric_type: s.dupattaFabricType,
        p_neck_pcs: s.neckPcs,
        p_dupatta_pcs: s.dupattaPcs,
        p_issue_date: s.issueDate,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) return { success: false, fieldErrors: {}, error: classifyProductionIssueError(error).message, data: null };
      return { success: true, fieldErrors: {}, error: null, data: normalizeProductionIssueRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyProductionIssueError(err).message, data: null };
    }
  }

  return {
    listDupattaPcsReceipts,
    recordDupattaPcsReceipt,
    listProductionIssues,
    createProductionIssue,
  };
}

const defaultProductionIssueService = createProductionIssueService();
export default defaultProductionIssueService;
