import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

export const HANDWORK_STATUSES = Object.freeze([
  'PENDING',
  'PARTIALLY_RECEIVED',
  'FULLY_RECEIVED',
]);

/**
 * Computes Handwork issue status cleanly from issued & received PCS totals.
 */
export function computeHandworkStatus(issuePcs, receivedPcs) {
  const issued = Number(issuePcs ?? 0);
  const received = Number(receivedPcs ?? 0);
  if (!Number.isFinite(received) || received <= 0) return 'PENDING';
  if (issued - received <= 0) return 'FULLY_RECEIVED';
  return 'PARTIALLY_RECEIVED';
}

export function getHandworkStatusLabel(status) {
  if (status === 'FULLY_RECEIVED') return 'Fully Received';
  if (status === 'PARTIALLY_RECEIVED') return 'Partially Received';
  return 'Pending';
}

/**
 * Classifies Supabase / PostgREST / network errors for Neck PCS & Handwork operations.
 */
export function classifyHandworkError(err) {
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
    ((lower.includes('handwork_') || lower.includes('neck_pcs_receipts')) && lower.includes('does not exist'))
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Neck PCS & Handwork tables are not yet applied on Supabase. Apply the Phase 3 Task 4 local draft migrations (20261227061500 & 20261227062000).',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform or view Handwork / Neck PCS records.',
    };
  }

  if (code === '23505' || lower.includes('duplicate')) {
    return {
      code: 'DUPLICATE_RECORD',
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
    message: message || 'Unable to complete the Handwork operation right now.',
  };
}

function parsePositiveInteger(raw) {
  if (raw === '' || raw === null || raw === undefined) return NaN;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return NaN;
  const n = Number(str);
  return Number.isSafeInteger(n) && n > 0 ? n : NaN;
}

/**
 * Validates recording actual Returned Neck PCS from an Embroidery Neck issue.
 * Independent of meter quantities — accepts exact physical PCS received (e.g., 102 PCS).
 */
export function validateNeckPcsReceiptInput(input = {}, { issue = null } = {}) {
  const errors = {};
  const issueId = typeof input.issueId === 'string' ? input.issueId.trim() : '';
  const receiptDate = typeof input.receiptDate === 'string' ? input.receiptDate.trim() : '';
  const pcs = parsePositiveInteger(input.pcsQty);

  if (!issueId) {
    errors.issueId = 'Select an Embroidery Neck issue.';
  } else if (issue) {
    if (issue.material_type !== 'NECK') {
      errors.issueId = 'Returned Neck PCS applies to NECK issues only (not Dupatta).';
    } else if (issue.destination !== 'EMBROIDERY') {
      errors.issueId = 'Returned Neck PCS must come from an Embroidery Neck issue.';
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
    sanitized: {
      issueId,
      receiptDate,
      pcsQty: pcs,
      remarks: remarks || null,
    },
  };
}

/**
 * Validates sending Neck PCS from Godown to a Handwork vendor.
 * Strictly NECK PCS only (never meters, never Dupatta, never direct from Embroidery).
 */
export function validateHandworkIssueInput(input = {}, { availableNeckPcs = null } = {}) {
  const errors = {};
  const programId = typeof input.programId === 'string' ? input.programId.trim() : '';
  const programColorId = typeof input.programColorId === 'string' ? input.programColorId.trim() : '';
  const fabricType = typeof input.fabricType === 'string' ? input.fabricType.trim() : '';
  const vendorName = typeof input.vendorName === 'string' ? input.vendorName.trim() : '';
  const issueDate = typeof input.issueDate === 'string' ? input.issueDate.trim() : '';
  const expectedReturnDate = typeof input.expectedReturnDate === 'string'
    ? input.expectedReturnDate.trim()
    : '';
  const pcs = parsePositiveInteger(input.issuePcs);

  if (!programId) errors.programId = 'Select a Program.';
  if (!programColorId) errors.programColorId = 'Select a Color for this Program.';
  if (!fabricType) errors.fabricType = 'Select a Neck PCS stock bucket in Godown.';
  if (!vendorName) errors.vendorName = 'Enter Handwork vendor / person name.';
  if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    errors.issueDate = 'Enter a valid issue date (YYYY-MM-DD).';
  }
  if (expectedReturnDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedReturnDate)) {
      errors.expectedReturnDate = 'Enter a valid expected return date (YYYY-MM-DD).';
    } else if (issueDate && expectedReturnDate < issueDate) {
      errors.expectedReturnDate = 'Expected return date cannot be before issue date.';
    }
  }

  if (!Number.isFinite(pcs)) {
    errors.issuePcs = 'Enter a positive whole number of PCS.';
  } else if (availableNeckPcs !== null && availableNeckPcs !== undefined) {
    const avail = Number(availableNeckPcs);
    if (!Number.isFinite(avail) || avail <= 0) {
      errors.issuePcs = 'No Neck PCS stock is available in Godown for this Program & Color.';
    } else if (pcs > avail) {
      errors.issuePcs = `Insufficient Neck PCS stock in Godown. Available: ${avail} PCS.`;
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
      fabricType,
      vendorName,
      issueDate,
      expectedReturnDate: expectedReturnDate || null,
      issuePcs: pcs,
      remarks: remarks || null,
    },
  };
}

/**
 * Validates receiving Neck PCS back from a Handwork vendor (partial or full).
 */
export function validateHandworkReceiveInput(input = {}, { issue = null } = {}) {
  const errors = {};
  const handworkIssueId = typeof input.handworkIssueId === 'string' ? input.handworkIssueId.trim() : '';
  const receivedDate = typeof input.receivedDate === 'string' ? input.receivedDate.trim() : '';
  const pcs = parsePositiveInteger(input.receivedPcs);

  if (!handworkIssueId) errors.handworkIssueId = 'Select a pending Handwork issue.';
  if (!receivedDate || !/^\d{4}-\d{2}-\d{2}$/.test(receivedDate)) {
    errors.receivedDate = 'Enter a valid received date (YYYY-MM-DD).';
  }

  if (issue) {
    const issuedQty = Number(issue.issue_pcs ?? 0);
    const receivedQty = Number(issue.total_received_pcs ?? 0);
    const pending = issue.pending_pcs !== undefined
      ? Math.max(Number(issue.pending_pcs), 0)
      : Math.max(issuedQty - receivedQty, 0);

    if (pending <= 0) {
      errors.receivedPcs = 'This Handwork issue is already fully received.';
    } else if (!Number.isFinite(pcs)) {
      errors.receivedPcs = 'Enter a positive whole number of PCS.';
    } else if (pcs > pending) {
      errors.receivedPcs = `Received PCS exceeds pending balance (${pending} PCS).`;
    }
  } else if (!Number.isFinite(pcs)) {
    errors.receivedPcs = 'Enter a positive whole number of PCS.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
  return {
    valid: true,
    errors: {},
    sanitized: {
      handworkIssueId,
      receivedDate,
      receivedPcs: pcs,
      remarks: remarks || null,
    },
  };
}

export function normalizeNeckPcsReceiptRow(row) {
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

export function normalizeHandworkIssueRow(row) {
  if (!row) return null;
  const issuePcs = Number(row.issue_pcs ?? 0);
  const receivedPcs = Number(row.total_received_pcs ?? 0);
  const pendingPcs = row.pending_pcs !== undefined
    ? Math.max(Number(row.pending_pcs), 0)
    : Math.max(issuePcs - receivedPcs, 0);
  const status = HANDWORK_STATUSES.includes(row.status)
    ? row.status
    : computeHandworkStatus(issuePcs, receivedPcs);

  return {
    id: row.id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    vendor_name: row.vendor_name ?? '',
    issue_date: row.issue_date ?? '',
    expected_return_date: row.expected_return_date ?? null,
    issue_pcs: issuePcs,
    total_received_pcs: receivedPcs,
    pending_pcs: pendingPcs,
    receive_count: Number(row.receive_count ?? 0),
    status,
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

export function normalizeHandworkReceiveRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    handwork_issue_id: row.handwork_issue_id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    vendor_name: row.vendor_name ?? '',
    issue_date: row.issue_date ?? '',
    issue_pcs: Number(row.issue_pcs ?? 0),
    received_date: row.received_date ?? '',
    received_pcs: Number(row.received_pcs ?? 0),
    total_received_pcs: row.total_received_pcs !== undefined ? Number(row.total_received_pcs) : undefined,
    pending_pcs: row.pending_pcs !== undefined ? Number(row.pending_pcs) : undefined,
    status: row.status ?? undefined,
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
  };
}

export function filterHandworkRows(rows, { searchProgram = '', color = '', vendor = '' } = {}) {
  const qProg = searchProgram.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  const qVendor = vendor.trim().toLowerCase();
  return (rows || []).filter((item) => {
    if (qProg && !(item.program_code || '').toLowerCase().includes(qProg)) return false;
    if (qColor) {
      const col = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!col.includes(qColor)) return false;
    }
    if (qVendor && !(item.vendor_name || '').toLowerCase().includes(qVendor)) return false;
    return true;
  });
}

export function filterPendingHandwork(rows, filters = {}) {
  return filterHandworkRows(rows, filters).filter((r) => Number(r.pending_pcs ?? 0) > 0);
}

export function getHandworkSummary(rows) {
  const list = rows || [];
  return {
    count: list.length,
    totalIssuedPcs: list.reduce((s, r) => s + Number(r.issue_pcs || 0), 0),
    totalReceivedPcs: list.reduce((s, r) => s + Number(r.total_received_pcs || 0), 0),
    totalPendingPcs: list.reduce((s, r) => s + Number(r.pending_pcs || 0), 0),
  };
}

/**
 * Supabase-backed Neck PCS & Handwork service (zero SQLite, canonical ledger RPCs).
 */
export function createHandworkService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listNeckPcsReceipts({ issueId = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_neck_pcs_receipts', {
        p_issue_id: issueId || null,
      });
      if (error) return { data: [], error: classifyHandworkError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeNeckPcsReceiptRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
  }

  async function recordNeckPcsReceipt(input, { issue = null, idempotencyKey = null } = {}) {
    const validation = validateNeckPcsReceiptInput(input, { issue });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();
    try {
      const { data, error } = await supabase.rpc('rpc_record_neck_pcs_receipt', {
        p_issue_id: s.issueId,
        p_receipt_date: s.receiptDate,
        p_pcs_qty: s.pcsQty,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) return { success: false, fieldErrors: {}, error: classifyHandworkError(error).message, data: null };
      return { success: true, fieldErrors: {}, error: null, data: normalizeNeckPcsReceiptRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
  }

  async function listHandworkIssues() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_handwork_issues');
      if (error) return { data: [], error: classifyHandworkError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeHandworkIssueRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
  }

  async function listHandworkReceives({ handworkIssueId = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_handwork_receives', {
        p_handwork_issue_id: handworkIssueId || null,
      });
      if (error) return { data: [], error: classifyHandworkError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeHandworkReceiveRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyHandworkError(err) };
    }
  }

  async function createHandworkIssue(input, { availableNeckPcs = null, idempotencyKey = null } = {}) {
    const validation = validateHandworkIssueInput(input, { availableNeckPcs });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();
    try {
      const { data, error } = await supabase.rpc('rpc_create_handwork_issue', {
        p_program_id: s.programId,
        p_program_color_id: s.programColorId,
        p_fabric_type: s.fabricType,
        p_vendor_name: s.vendorName,
        p_issue_date: s.issueDate,
        p_issue_pcs: s.issuePcs,
        p_expected_return_date: s.expectedReturnDate,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) return { success: false, fieldErrors: {}, error: classifyHandworkError(error).message, data: null };
      return { success: true, fieldErrors: {}, error: null, data: normalizeHandworkIssueRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
  }

  async function createHandworkReceive(input, { issue = null, idempotencyKey = null } = {}) {
    const validation = validateHandworkReceiveInput(input, { issue });
    if (!validation.valid) {
      return { success: false, fieldErrors: validation.errors, error: 'Please correct the highlighted fields.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();
    try {
      const { data, error } = await supabase.rpc('rpc_create_handwork_receive', {
        p_handwork_issue_id: s.handworkIssueId,
        p_received_date: s.receivedDate,
        p_received_pcs: s.receivedPcs,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) return { success: false, fieldErrors: {}, error: classifyHandworkError(error).message, data: null };
      return { success: true, fieldErrors: {}, error: null, data: normalizeHandworkReceiveRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyHandworkError(err).message, data: null };
    }
  }

  return {
    listNeckPcsReceipts,
    recordNeckPcsReceipt,
    listHandworkIssues,
    listHandworkReceives,
    createHandworkIssue,
    createHandworkReceive,
  };
}

const defaultHandworkService = createHandworkService();
export default defaultHandworkService;
