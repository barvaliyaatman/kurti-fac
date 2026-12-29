import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { buildDesignMainFabricMap } from './colorService.js';

export const FABRIC_RECEIPT_SELECT = `
  id,
  program_id,
  program_color_id,
  supplier_name,
  bill_number,
  color_no,
  color_name,
  fabric_type,
  meter_qty,
  receipt_date,
  remarks,
  status,
  assigned_at,
  assigned_by,
  created_by,
  created_at,
  updated_at,
  programs:program_id (
    id,
    program_code,
    base_design_no,
    party_name
  ),
  fabric_receipt_meters (
    id,
    entry_order,
    meter_qty,
    created_at
  )
`;

export const FABRIC_RECEIPT_SELECT_V2 = `
  id,
  program_id,
  program_color_id,
  supplier_name,
  bill_number,
  bill_date,
  color_no,
  color_name,
  fabric_type,
  meter_qty,
  receipt_date,
  remarks,
  status,
  assigned_at,
  assigned_by,
  deleted_at,
  created_by,
  created_at,
  updated_at,
  programs:program_id (
    id,
    program_code,
    base_design_no,
    party_name
  ),
  fabric_receipt_meters (
    id,
    entry_order,
    meter_qty,
    created_at
  )
`;

function isMissingBillDateColumn(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('bill_date') &&
      (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

export const PROGRAM_SELECT =
  'id, program_code, base_design_no, party_name, program_date, notes, status, created_at';

export const SUGGESTED_FABRIC_TYPES = Object.freeze([
  'Coral',
  'Mal Chanderi',
  'Roman',
]);

/**
 * Generates a client-side UUID idempotency key when supported.
 */
export function generateIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Maps Supabase / PostgREST / network errors to concise, user-friendly messages.
 */
export function classifyFabricError(err) {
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
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    lower.includes('does not exist') && lower.includes('fabric_receipts') ||
    lower.includes('does not exist') && lower.includes('programs') ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Fabric Entry tables are not yet applied on Supabase. Apply the Phase 2 migration (20261226183000_phase2_fabric_entry_pending_stock.sql) to enable live saving.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Only an active Admin can perform this Fabric Entry action.',
    };
  }

  if (code === '23505' || lower.includes('already assigned')) {
    return {
      code: 'DUPLICATE_OR_ASSIGNED',
      message: message || 'This record already exists or has already been assigned.',
    };
  }

  if (
    err?.name === 'TypeError' ||
    lower.includes('failed to fetch') ||
    lower.includes('network')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Unable to reach Supabase right now. Check your internet connection and retry.',
    };
  }

  return {
    code: code || 'UNKNOWN_ERROR',
    message: message || 'Unable to complete the fabric operation right now.',
  };
}

/**
 * Validates a single quick-create Program form payload.
 * Strict separation: '2005' and '2005-2' are independent program codes.
 */
export function validateQuickProgramInput({
  programCode,
  baseDesignNo = '',
  partyName = '',
  programDate = '',
  notes = '',
} = {}) {
  const errors = {};
  const trimmedCode = typeof programCode === 'string' ? programCode.trim() : '';
  const trimmedBase = typeof baseDesignNo === 'string' ? baseDesignNo.trim() : '';
  const trimmedParty = typeof partyName === 'string' ? partyName.trim() : '';
  const trimmedDate = typeof programDate === 'string' ? programDate.trim() : '';
  const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';

  if (!trimmedCode) {
    errors.programCode = 'Program number is required (e.g., 2005 or 2005-2).';
  }
  if (trimmedDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    errors.programDate = 'Enter a valid date (YYYY-MM-DD).';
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
    },
  };
}

const POSITIVE_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;

/**
 * Parses a single text input containing space- or comma-separated roll meters.
 * Examples:
 *   "90 42 100 10"        -> { valid: true, meters: [90, 42, 100, 10], rollCount: 4, totalMeters: 242, error: '' }
 *   "90,42,100,10"        -> { valid: true, meters: [90, 42, 100, 10], rollCount: 4, totalMeters: 242, error: '' }
 *   "75.50, 100.50, 80"   -> { valid: true, meters: [75.5, 100.5, 80], rollCount: 3, totalMeters: 256, error: '' }
 */
export function parseRollMetersInput(rawInput) {
  const text = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!text) {
    return {
      valid: false,
      meters: [],
      rollCount: 0,
      totalMeters: 0,
      error: 'Enter at least one roll meter value (e.g., 90 42 100 10).',
    };
  }

  const tokens = text.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0) {
    return {
      valid: false,
      meters: [],
      rollCount: 0,
      totalMeters: 0,
      error: 'Enter at least one roll meter value (e.g., 90 42 100 10).',
    };
  }

  const meters = [];
  for (const token of tokens) {
    if (token.startsWith('-')) {
      return {
        valid: false,
        meters: [],
        rollCount: 0,
        totalMeters: 0,
        error: `Invalid negative meter value "${token}". Every roll must be greater than 0.`,
      };
    }
    if (!POSITIVE_DECIMAL_REGEX.test(token)) {
      return {
        valid: false,
        meters: [],
        rollCount: 0,
        totalMeters: 0,
        error: `Invalid meter value "${token}". Use positive numbers separated by spaces or commas.`,
      };
    }
    const num = Number(token);
    if (!Number.isFinite(num) || num <= 0) {
      return {
        valid: false,
        meters: [],
        rollCount: 0,
        totalMeters: 0,
        error: `Meter value "${token}" must be greater than 0.`,
      };
    }
    meters.push(Number(num.toFixed(3)));
  }

  const totalMeters = sumRollMeters(meters);
  return {
    valid: true,
    meters,
    rollCount: meters.length,
    totalMeters,
    error: '',
  };
}

/**
 * Sums an array of individual roll meter quantities cleanly.
 */
export function sumRollMeters(rollMeters) {
  let sum = 0;
  for (const val of rollMeters || []) {
    const n = typeof val === 'object' && val !== null ? Number(val.meter_qty) : Number(val);
    if (Number.isFinite(n) && n > 0) sum += n;
  }
  return Number(sum.toFixed(3));
}

/**
 * Formats individual roll meter entries for compact display without Roll Numbers.
 * Example: [75.5, 100.5, 80] -> "75.50 + 100.50 + 80.00 = 256.00 m"
 */
export function formatRollMetersExpression(rollMeters) {
  const list = Array.isArray(rollMeters) ? rollMeters : [];
  if (list.length === 0) return '0.00 m';
  const values = list.map((item) =>
    Number(typeof item === 'object' && item !== null ? item.meter_qty : item)
  ).filter((n) => Number.isFinite(n) && n > 0);
  if (values.length === 0) return '0.00 m';
  const total = sumRollMeters(values);
  if (values.length === 1) return `${total.toFixed(2)} m`;
  return `${values.map((v) => v.toFixed(2)).join(' + ')} = ${total.toFixed(2)} m`;
}

/**
 * Validates a single fabric receipt line supporting multiple individual roll meters.
 * Accepts `rollMeters` (preferred array) OR legacy single `meterQty`.
 * NO physical roll number field.
 */
export function validateFabricReceiptLine(line = {}) {
  const errors = {};
  const colorNo = typeof line.colorNo === 'string' ? line.colorNo.trim() : '';
  const colorName = typeof line.colorName === 'string' ? line.colorName.trim() : '';
  const fabricType = typeof line.fabricType === 'string' ? line.fabricType.trim() : '';
  const remarks = typeof line.remarks === 'string' ? line.remarks.trim() : '';
  const programId = typeof line.programId === 'string' && line.programId.trim()
    ? line.programId.trim()
    : null;
  const programColorId = programId && typeof line.programColorId === 'string' && line.programColorId.trim()
    ? line.programColorId.trim()
    : null;

  if (!colorName) {
    errors.colorName = 'Color name is required.';
  }
  if (!fabricType) {
    errors.fabricType = 'Fabric type is required.';
  }

  let sanitizedRolls = [];
  let rollMeterErrors = [];

  if (typeof line.rollMetersText === 'string') {
    const parsed = parseRollMetersInput(line.rollMetersText);
    if (!parsed.valid) {
      errors.meterQty = parsed.error;
      errors.rollMetersText = parsed.error;
    } else {
      sanitizedRolls = parsed.meters;
    }
  } else if (Array.isArray(line.rollMeters)) {
    if (line.rollMeters.length === 0) {
      errors.meterQty = 'Add at least one roll meter entry.';
    } else {
      let hasInvalidRoll = false;
      for (const rawVal of line.rollMeters) {
        const parsed = rawVal === '' || rawVal === null || rawVal === undefined
          ? NaN
          : Number(rawVal);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          hasInvalidRoll = true;
          rollMeterErrors.push('Enter meters > 0.');
        } else {
          rollMeterErrors.push('');
          sanitizedRolls.push(Number(parsed.toFixed(3)));
        }
      }
      if (hasInvalidRoll) {
        errors.meterQty = 'Each roll meter entry must be greater than 0.';
        errors.rollMeterErrors = rollMeterErrors;
      }
    }
  } else {
    const rawMeter = line.meterQty === '' || line.meterQty === null || line.meterQty === undefined
      ? NaN
      : Number(line.meterQty);
    if (!Number.isFinite(rawMeter) || rawMeter <= 0) {
      errors.meterQty = 'Enter meters greater than 0.';
    } else {
      sanitizedRolls = [Number(rawMeter.toFixed(3))];
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  const totalMeter = sumRollMeters(sanitizedRolls);

  return {
    valid: true,
    errors: {},
    sanitized: {
      program_id: programId,
      program_color_id: programColorId,
      color_no: colorNo || null,
      color_name: colorName,
      fabric_type: fabricType,
      roll_meters: sanitizedRolls,
      meter_qty: totalMeter,
      remarks: remarks || null,
    },
  };
}

/**
 * Validates a full multi-line fabric bill entry.
 * One bill may contain multiple colors AND multiple Programs (or Pending lines).
 */
export function validateFabricBillInput({
  supplierName,
  billNumber,
  billDate = '',
  receiptDate,
  lines,
} = {}) {
  const headerErrors = {};
  const trimmedSupplier = typeof supplierName === 'string' ? supplierName.trim() : '';
  const trimmedBill = typeof billNumber === 'string' ? billNumber.trim() : '';
  const trimmedBillDate = typeof billDate === 'string' ? billDate.trim() : '';
  const trimmedDate = typeof receiptDate === 'string' ? receiptDate.trim() : '';

  if (!trimmedSupplier) {
    headerErrors.supplierName = 'Supplier name is required.';
  }
  if (!trimmedBill) {
    headerErrors.billNumber = 'Bill number is required.';
  }
  if (trimmedBillDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedBillDate)) {
    headerErrors.billDate = 'Enter a valid bill date (YYYY-MM-DD).';
  }
  if (!trimmedDate || !/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
    headerErrors.receiptDate = 'Receipt date is required.';
  }

  const lineList = Array.isArray(lines) ? lines : [];
  if (lineList.length === 0) {
    headerErrors.lines = 'Add at least one fabric color/meter line.';
  }

  const lineErrors = [];
  const sanitizedLines = [];
  let hasLineErrors = false;

  for (const line of lineList) {
    const res = validateFabricReceiptLine(line);
    if (!res.valid) {
      hasLineErrors = true;
      lineErrors.push(res.errors);
    } else {
      lineErrors.push({});
      sanitizedLines.push(res.sanitized);
    }
  }

  if (Object.keys(headerErrors).length > 0 || hasLineErrors) {
    return {
      valid: false,
      headerErrors,
      lineErrors,
      sanitized: null,
    };
  }

  return {
    valid: true,
    headerErrors: {},
    lineErrors: [],
    sanitized: {
      supplierName: trimmedSupplier,
      billNumber: trimmedBill,
      billDate: trimmedBillDate || trimmedDate,
      receiptDate: trimmedDate,
      lines: sanitizedLines,
    },
  };
}

/**
 * Validates assigning a Pending Stock receipt to a specific Program.
 */
export function validateAssignReceiptInput({
  receiptId,
  programId,
  programColorId = null,
  newColorName = '',
  newColorNo = '',
  reason = '',
} = {}) {
  const errors = {};
  if (!receiptId || typeof receiptId !== 'string' || !receiptId.trim()) {
    errors.receiptId = 'Pending receipt is required.';
  }
  if (!programId || typeof programId !== 'string' || !programId.trim()) {
    errors.programId = 'Select a target Program.';
  }
  const cleanColorId = typeof programColorId === 'string' && programColorId.trim()
    ? programColorId.trim()
    : null;
  const cleanNewName = typeof newColorName === 'string' ? newColorName.trim() : '';
  const cleanNewNo = typeof newColorNo === 'string' ? newColorNo.trim() : '';

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }
  return {
    valid: true,
    errors: {},
    sanitized: {
      receiptId: receiptId.trim(),
      programId: programId.trim(),
      programColorId: cleanColorId,
      newColorName: cleanColorId ? null : (cleanNewName || null),
      newColorNo: cleanColorId ? null : (cleanNewNo || null),
      reason: typeof reason === 'string' && reason.trim() ? reason.trim() : null,
    },
  };
}

/**
 * Normalizes a Supabase fabric_receipts row with nested `programs` relation.
 */
export function normalizeReceiptRow(row) {
  if (!row) return null;
  const program = row.programs || null;
  const programColor = row.program_colors || null;
  const rawMeters = Array.isArray(row.fabric_receipt_meters)
    ? row.fabric_receipt_meters
    : (Array.isArray(row.roll_meters) ? row.roll_meters : []);

  let normalizedMeters = rawMeters
    .map((m, idx) => {
      if (typeof m === 'number' || typeof m === 'string') {
        return { id: null, entry_order: idx + 1, meter_qty: Number(m) };
      }
      return {
        id: m?.id ?? null,
        entry_order: Number(m?.entry_order ?? idx + 1),
        meter_qty: Number(m?.meter_qty ?? 0),
        created_at: m?.created_at ?? null,
      };
    })
    .filter((m) => Number.isFinite(m.meter_qty) && m.meter_qty > 0)
    .sort((a, b) => a.entry_order - b.entry_order);

  // Backward compatibility: preserve original single meter_qty for pre-Task-4 rows
  const fallbackMeter = Number(row.meter_qty ?? 0);
  if (normalizedMeters.length === 0 && Number.isFinite(fallbackMeter) && fallbackMeter > 0) {
    normalizedMeters = [{ id: null, entry_order: 1, meter_qty: fallbackMeter }];
  }

  const calculatedTotal = sumRollMeters(normalizedMeters);

  return {
    id: row.id,
    program_id: row.program_id ?? null,
    program_color_id: row.program_color_id ?? programColor?.id ?? null,
    program_code: program?.program_code ?? row.program_code ?? null,
    base_design_no: program?.base_design_no ?? row.base_design_no ?? null,
    party_name: program?.party_name ?? row.party_name ?? null,
    linked_color_no: programColor?.color_no ?? null,
    linked_color_name: programColor?.color_name ?? null,
    supplier_name: row.supplier_name ?? '',
    bill_number: row.bill_number ?? '',
    bill_date: row.bill_date ?? row.receipt_date ?? '',
    main_fabric_type: programColor?.main_fabric_type ?? row.main_fabric_type ?? null,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    roll_meters: normalizedMeters,
    roll_count: normalizedMeters.length,
    meter_qty: calculatedTotal,
    receipt_date: row.receipt_date ?? '',
    remarks: row.remarks ?? null,
    status: row.status === 'ASSIGNED' ? 'ASSIGNED' : 'PENDING',
    assigned_at: row.assigned_at ?? null,
    assigned_by: row.assigned_by ?? null,
    created_by: row.created_by ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

/**
 * Filters receipts cleanly by exact Program search, supplier, bill number, color, and status.
 * Strictly respects Program separation ('2005' and '2005-2' stay distinct).
 */
export function filterFabricReceipts(
  receipts,
  {
    searchProgram = '',
    exactProgramCode = '',
    supplier = '',
    billNumber = '',
    color = '',
    status = 'ALL',
  } = {}
) {
  const qProgram = searchProgram.trim().toLowerCase();
  const qExact = exactProgramCode.trim().toLowerCase();
  const qSupplier = supplier.trim().toLowerCase();
  const qBill = billNumber.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();

  return (receipts || []).filter((item) => {
    if (status === 'PENDING' && item.status !== 'PENDING') return false;
    if (status === 'ASSIGNED' && item.status !== 'ASSIGNED') return false;

    if (qExact) {
      if ((item.program_code || '').trim().toLowerCase() !== qExact) return false;
    } else if (qProgram) {
      if (!(item.program_code || '').toLowerCase().includes(qProgram)) return false;
    }

    if (qSupplier && !(item.supplier_name || '').toLowerCase().includes(qSupplier)) {
      return false;
    }

    if (qBill && !(item.bill_number || '').toLowerCase().includes(qBill)) {
      return false;
    }

    if (qColor) {
      const colorText = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!colorText.includes(qColor)) return false;
    }

    return true;
  });
}

/**
 * Groups receipts strictly by independent `program_id` (NEVER by base_design_no).
 * Unassigned PENDING receipts sit in their own separate group.
 */
export function groupReceiptsByProgram(receipts) {
  const groups = new Map();
  let pendingGroup = null;

  for (const r of receipts || []) {
    if (r.status === 'PENDING' || !r.program_id) {
      if (!pendingGroup) {
        pendingGroup = {
          key: '__PENDING__',
          isPending: true,
          program_id: null,
          program_code: 'Pending Stock (Unassigned)',
          party_name: null,
          total_meters: 0,
          bills: new Set(),
          receipts: [],
        };
      }
      pendingGroup.receipts.push(r);
      pendingGroup.total_meters += Number(r.meter_qty || 0);
      pendingGroup.bills.add(`${r.supplier_name}||${r.bill_number}`);
      continue;
    }

    const key = r.program_id;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        isPending: false,
        program_id: r.program_id,
        program_code: r.program_code || 'Unknown Program',
        party_name: r.party_name || null,
        total_meters: 0,
        bills: new Set(),
        receipts: [],
      });
    }
    const g = groups.get(key);
    g.receipts.push(r);
    g.total_meters += Number(r.meter_qty || 0);
    g.bills.add(`${r.supplier_name}||${r.bill_number}`);
  }

  const assignedList = [...groups.values()]
    .map((g) => ({ ...g, bill_count: g.bills.size, total_meters: Number(g.total_meters.toFixed(3)) }))
    .sort((a, b) => a.program_code.localeCompare(b.program_code, undefined, { numeric: true }));

  if (pendingGroup) {
    return [
      {
        ...pendingGroup,
        bill_count: pendingGroup.bills.size,
        total_meters: Number(pendingGroup.total_meters.toFixed(3)),
      },
      ...assignedList,
    ];
  }

  return assignedList;
}

/**
 * Groups `fabric_receipts` strictly into bill-level summaries keyed by
 * normalized `(supplier_name, bill_number)`.
 * Produces Design -> Color -> Fabric Type -> Roll hierarchy with Main Fabric
 * badges and current available meters from canonical `godownRows`.
 */
export function groupReceiptsByBill(receipts = [], godownRows = [], programColors = [], programs = []) {
  const round3 = (n) => Number(Number(n || 0).toFixed(3));

  const designMainMap = buildDesignMainFabricMap({ programs, programColors, godownRows });

  const availByBucket = new Map();
  for (const g of godownRows || []) {
    if (!g?.program_id || !g?.program_color_id) continue;
    const fKey = (g.fabric_type_key || g.fabric_type || '').trim().toLowerCase();
    const key = `${g.program_id}::${g.program_color_id}::${fKey}`;
    const total = round3(
      Number(g.general_meters ?? 0) + Number(g.neck_meters ?? 0) + Number(g.dupatta_meters ?? 0)
    );
    availByBucket.set(key, total);
  }

  const billMap = new Map();
  for (const r of receipts || []) {
    if (!r || r.deleted_at) continue;
    const sup = (r.supplier_name || '').trim();
    const billNo = (r.bill_number || '').trim();
    const billKey = `${sup.toLowerCase()}::${billNo.toLowerCase()}`;

    if (!billMap.has(billKey)) {
      billMap.set(billKey, {
        key: billKey,
        bill_number: billNo,
        supplier_name: sup,
        bill_date: r.bill_date || r.receipt_date || '',
        receipt_date: r.receipt_date || '',
        entry_count: 0,
        total_rolls: 0,
        total_meters: 0,
        designIds: new Set(),
        designCodes: new Set(),
        designsMap: new Map(),
      });
    }
    const bill = billMap.get(billKey);
    if (r.bill_date && (!bill.bill_date || r.bill_date < bill.bill_date)) bill.bill_date = r.bill_date;
    if (r.receipt_date && (!bill.receipt_date || r.receipt_date < bill.receipt_date)) bill.receipt_date = r.receipt_date;
    bill.entry_count += 1;
    const rolls = Array.isArray(r.roll_meters) && r.roll_meters.length > 0
      ? r.roll_meters
      : (Number(r.meter_qty) > 0 ? [{ id: null, entry_order: 1, meter_qty: Number(r.meter_qty) }] : []);
    bill.total_rolls += rolls.length;
    bill.total_meters = round3(bill.total_meters + Number(r.meter_qty || 0));

    const dKey = r.program_id || '__PENDING__';
    const dCode = r.program_code || (r.program_id ? 'Unknown Design' : 'Pending Stock');
    if (r.program_id) bill.designIds.add(r.program_id);
    bill.designCodes.add(dCode);

    if (!bill.designsMap.has(dKey)) {
      bill.designsMap.set(dKey, {
        key: dKey,
        program_id: r.program_id || null,
        program_code: dCode,
        party_name: r.party_name || '',
        colorsMap: new Map(),
      });
    }
    const design = bill.designsMap.get(dKey);

    const cKey = r.program_color_id || `raw::${(r.color_no || '').toLowerCase()}::${(r.color_name || '').toLowerCase()}`;
    if (!design.colorsMap.has(cKey)) {
      const designMainFabric = r.program_id ? (designMainMap.get(r.program_id) || null) : null;
      design.colorsMap.set(cKey, {
        key: cKey,
        program_color_id: r.program_color_id || null,
        color_no: r.linked_color_no ?? r.color_no ?? null,
        color_name: r.linked_color_name ?? r.color_name ?? '',
        main_fabric_type: designMainFabric,
        fabricsMap: new Map(),
      });
    }
    const color = design.colorsMap.get(cKey);
    const fLabel = (r.fabric_type || 'Unspecified').trim();
    const fKey = fLabel.toLowerCase();
    if (!color.fabricsMap.has(fKey)) {
      const availKey = r.program_id && r.program_color_id ? `${r.program_id}::${r.program_color_id}::${fKey}` : null;
      color.fabricsMap.set(fKey, {
        fabric_type_key: fKey,
        fabric_type: fLabel,
        is_main_fabric: Boolean(color.main_fabric_type && color.main_fabric_type.toLowerCase() === fKey),
        roll_count: 0,
        total_received_meters: 0,
        available_meters: availKey ? (availByBucket.get(availKey) ?? 0) : 0,
        rolls: [],
        receipts: [],
      });
    }
    const fg = color.fabricsMap.get(fKey);
    fg.receipts.push(r);
    for (const m of rolls) {
      const q = Number(typeof m === 'object' && m !== null ? m.meter_qty : m);
      if (!Number.isFinite(q) || q <= 0) continue;
      fg.roll_count += 1;
      fg.total_received_meters = round3(fg.total_received_meters + q);
      fg.rolls.push({ id: m?.id || null, meter_qty: round3(q) });
    }
  }

  return [...billMap.values()]
    .map((b) => ({
      key: b.key,
      bill_number: b.bill_number,
      supplier_name: b.supplier_name,
      bill_date: b.bill_date,
      receipt_date: b.receipt_date,
      design_count: b.designIds.size > 0 ? b.designIds.size : b.designsMap.size,
      entry_count: b.entry_count,
      total_rolls: b.total_rolls,
      total_meters: b.total_meters,
      design_codes: [...b.designCodes].sort((a, bCode) => a.localeCompare(bCode, undefined, { numeric: true })),
      designs: [...b.designsMap.values()]
        .map((d) => ({
          key: d.key,
          program_id: d.program_id,
          program_code: d.program_code,
          party_name: d.party_name,
          colors: [...d.colorsMap.values()].map((c) => ({
            key: c.key,
            program_color_id: c.program_color_id,
            color_no: c.color_no,
            color_name: c.color_name,
            main_fabric_type: c.main_fabric_type,
            fabrics: [...c.fabricsMap.values()].sort((a, z) => a.fabric_type.localeCompare(z.fabric_type)),
          })),
        }))
        .sort((a, z) => a.program_code.localeCompare(z.program_code, undefined, { numeric: true })),
    }))
    .sort((a, b) =>
      (b.receipt_date || '').localeCompare(a.receipt_date || '') ||
      (b.bill_number || '').localeCompare(a.bill_number || '', undefined, { numeric: true })
    );
}

/**
 * Searches grouped bills by Bill Number, Supplier Name, or Design Number.
 */
export function filterBills(bills = [], query = '') {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return Array.isArray(bills) ? bills : [];
  return (bills || []).filter((b) =>
    `${b.bill_number || ''} ${b.supplier_name || ''} ${(b.design_codes || []).join(' ')}`
      .toLowerCase()
      .includes(q)
  );
}

/**
 * Computes summary counts & total meters for Pending Stock receipts.
 */
export function getPendingStockSummary(receipts) {
  const pending = (receipts || []).filter((r) => r.status === 'PENDING');
  const totalMeters = pending.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0);
  const totalRolls = pending.reduce((sum, r) => sum + Number(r.roll_count || r.roll_meters?.length || 1), 0);
  const bills = new Set(pending.map((r) => `${r.supplier_name}||${r.bill_number}`));
  return {
    count: pending.length,
    rollCount: totalRolls,
    billCount: bills.size,
    totalMeters: Number(totalMeters.toFixed(3)),
  };
}

/**
 * Creates the Supabase-backed Fabric Entry & Pending Stock service.
 * Strictly zero SQLite usage; relies on RLS and Admin-only SECURITY DEFINER RPCs.
 */
/**
 * Pure helper: validates an Edit Fabric Entry form payload.
 */
export function validateEditFabricReceiptInput({
  receiptId,
  supplierName = '',
  billNumber = '',
  billDate = '',
  receiptDate = '',
  programId = '',
  programColorId = '',
  colorName = '',
  fabricType = '',
  rollMeters = [],
} = {}) {
  const errors = {};
  if (!receiptId) errors.form = 'Receipt ID is required.';
  if (!String(supplierName || '').trim()) errors.supplierName = 'Supplier name is required.';
  if (!String(billNumber || '').trim()) errors.billNumber = 'Bill number is required.';
  if (billDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(billDate).trim())) {
    errors.billDate = 'Enter a valid Bill Date (YYYY-MM-DD).';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(receiptDate || '').trim())) {
    errors.receiptDate = 'Enter a valid Received Date (YYYY-MM-DD).';
  }
  if (!String(fabricType || '').trim()) errors.fabricType = 'Fabric type is required.';

  if (programId) {
    if (!programColorId) errors.programColorId = 'Select a Color for the chosen Design.';
  } else if (!String(colorName || '').trim()) {
    errors.colorName = 'Color name is required for Pending Stock.';
  }

  const parsedRolls = [];
  if (!Array.isArray(rollMeters) || rollMeters.length === 0) {
    errors.rollMeters = 'Add at least one roll meter entry.';
  } else {
    for (let i = 0; i < rollMeters.length; i += 1) {
      const raw = String(rollMeters[i] ?? '').trim();
      const num = Number(raw);
      if (!raw || !POSITIVE_DECIMAL_REGEX.test(raw) || !Number.isFinite(num) || num <= 0) {
        errors.rollMeters = `Roll ${i + 1} must be a valid positive number (> 0).`;
        break;
      }
      parsedRolls.push(Number(num.toFixed(3)));
    }
  }

  const totalMeters = Number(parsedRolls.reduce((s, n) => s + n, 0).toFixed(3));
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: Object.keys(errors).length === 0
      ? {
        receiptId,
        supplierName: String(supplierName).trim(),
        billNumber: String(billNumber).trim(),
        billDate: String(billDate || '').trim() || null,
        receiptDate: String(receiptDate).trim(),
        programId: programId || null,
        programColorId: programId ? (programColorId || null) : null,
        colorName: String(colorName || '').trim(),
        fabricType: String(fabricType).trim(),
        rollMeters: parsedRolls,
        totalMeters,
      }
      : null,
  };
}

/**
 * Checks whether a single fabric receipt bucket already has recorded issues.
 */
export function hasIssuedStockForReceipt(receipt, issues = []) {
  if (!receipt || receipt.status !== 'ASSIGNED' || !receipt.program_id || !receipt.program_color_id) {
    return false;
  }
  const fKey = (receipt.fabric_type || '').trim().toLowerCase();
  return (issues || []).some(
    (i) =>
      i &&
      i.program_id === receipt.program_id &&
      i.program_color_id === receipt.program_color_id &&
      (i.fabric_type || '').trim().toLowerCase() === fKey
  );
}

export function createFabricService({ client = null, env = null } = {}) {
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
      return { data: [], error: classifyFabricError(err) };
    }

    try {
      const { data, error } = await supabase
        .from('programs')
        .select(PROGRAM_SELECT)
        .is('deleted_at', null)
        .order('program_code', { ascending: true });

      if (error) {
        return { data: [], error: classifyFabricError(error) };
      }

      return { data: data || [], error: null };
    } catch (err) {
      return { data: [], error: classifyFabricError(err) };
    }
  }

  async function createQuickProgram(input) {
    const validation = validateQuickProgramInput(input);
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
        error: classifyFabricError(err).message,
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
        const classified = classifyFabricError(error);
        return { success: false, fieldErrors: {}, error: classified.message, data: null };
      }

      return { success: true, fieldErrors: {}, error: null, data };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyFabricError(err).message,
        data: null,
      };
    }
  }

  async function listFabricReceipts({ status = 'ALL', programId = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyFabricError(err) };
    }

    try {
      let query = supabase
        .from('fabric_receipts')
        .select(FABRIC_RECEIPT_SELECT_V2)
        .is('deleted_at', null)
        .order('receipt_date', { ascending: false })
        .order('created_at', { ascending: false });

      if (status === 'PENDING' || status === 'ASSIGNED') {
        query = query.eq('status', status);
      }
      if (programId) {
        query = query.eq('program_id', programId);
      }

      let { data, error } = await query;
      if (error && (isMissingBillDateColumn(error) || String(error?.message || '').toLowerCase().includes('deleted_at'))) {
        let fbQuery = supabase
          .from('fabric_receipts')
          .select(FABRIC_RECEIPT_SELECT)
          .order('receipt_date', { ascending: false })
          .order('created_at', { ascending: false });
        if (status === 'PENDING' || status === 'ASSIGNED') {
          fbQuery = fbQuery.eq('status', status);
        }
        if (programId) {
          fbQuery = fbQuery.eq('program_id', programId);
        }
        const fb = await fbQuery;
        data = fb.data;
        error = fb.error;
      }

      if (error) {
        return { data: [], error: classifyFabricError(error) };
      }

      const rawRows = data || [];
      // Resolve program_colors via direct lookup instead of PostgREST embed because
      // `fk_fabric_receipts_program_color_pair` is a composite FK (program_id, program_color_id).
      const colorIds = [...new Set(rawRows.map((r) => r?.program_color_id).filter(Boolean))];
      const colorMap = new Map();
      if (colorIds.length > 0) {
        try {
          const colorQuery = supabase.from('program_colors');
          if (colorQuery && typeof colorQuery.select === 'function') {
            const sel = colorQuery.select('id, program_id, color_no, color_name, main_fabric_type');
            if (sel && typeof sel.in === 'function') {
              let cRes = await sel.in('id', colorIds);
              if (cRes?.error && (cRes.error.code === '42703' || cRes.error.code === 'PGRST204')) {
                const fbSel = supabase.from('program_colors').select('id, program_id, color_no, color_name');
                cRes = await fbSel.in('id', colorIds);
              }
              if (!cRes?.error && Array.isArray(cRes?.data)) {
                for (const c of cRes.data) {
                  if (c?.id) colorMap.set(c.id, c);
                }
              }
            }
          }
        } catch {
          // Graceful fallback: receipt rows still carry color_no / color_name / program_color_id
        }
      }

      const enriched = rawRows.map((r) => ({
        ...r,
        program_colors: r?.program_color_id ? (colorMap.get(r.program_color_id) || r.program_colors || null) : null,
      }));

      return {
        data: enriched.map(normalizeReceiptRow).filter(Boolean),
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyFabricError(err) };
    }
  }

  async function createFabricBillReceipts(input, { idempotencyKey = null } = {}) {
    const validation = validateFabricBillInput(input);
    if (!validation.valid) {
      return {
        success: false,
        headerErrors: validation.headerErrors,
        lineErrors: validation.lineErrors,
        error: 'Please correct the highlighted fields.',
        data: [],
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return {
        success: false,
        headerErrors: {},
        lineErrors: [],
        error: classifyFabricError(err).message,
        data: [],
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_create_fabric_bill_receipts', {
        p_supplier_name: s.supplierName,
        p_bill_number: s.billNumber,
        p_receipt_date: s.receiptDate,
        p_lines: s.lines,
        p_idempotency_key: idempotencyKey || generateIdempotencyKey(),
      });

      if (error) {
        const classified = classifyFabricError(error);
        return {
          success: false,
          headerErrors: {},
          lineErrors: [],
          error: classified.message,
          data: [],
        };
      }

      const rows = Array.isArray(data) ? data.map(normalizeReceiptRow).filter(Boolean) : [];
      return {
        success: true,
        headerErrors: {},
        lineErrors: [],
        error: null,
        data: rows,
      };
    } catch (err) {
      return {
        success: false,
        headerErrors: {},
        lineErrors: [],
        error: classifyFabricError(err).message,
        data: [],
      };
    }
  }

  async function assignPendingFabricReceipt(input) {
    const validation = validateAssignReceiptInput(input);
    if (!validation.valid) {
      return {
        success: false,
        fieldErrors: validation.errors,
        error: 'Please select a target Program.',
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
        error: classifyFabricError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc(
        'rpc_assign_pending_fabric_receipt_with_color',
        {
          p_receipt_id: s.receiptId,
          p_program_id: s.programId,
          p_program_color_id: s.programColorId,
          p_new_color_name: s.newColorName,
          p_new_color_no: s.newColorNo,
          p_reason: s.reason,
        }
      );

      if (error) {
        const classified = classifyFabricError(error);
        return {
          success: false,
          fieldErrors: {},
          error: classified.message,
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeReceiptRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyFabricError(err).message,
        data: null,
      };
    }
  }

  async function editFabricReceipt(input = {}) {
    const validation = validateEditFabricReceiptInput(input);
    if (!validation.valid) {
      return {
        success: false,
        fieldErrors: validation.errors,
        error: validation.errors.form || 'Please correct the highlighted fields.',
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
        error: classifyFabricError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_edit_fabric_receipt', {
        p_receipt_id: s.receiptId,
        p_supplier_name: s.supplierName,
        p_bill_number: s.billNumber,
        p_bill_date: s.billDate,
        p_receipt_date: s.receiptDate,
        p_program_id: s.programId,
        p_program_color_id: s.programColorId,
        p_color_no: input.colorNo ? String(input.colorNo).trim() : null,
        p_color_name: s.colorName,
        p_fabric_type: s.fabricType,
        p_roll_meters: s.rollMeters,
        p_remarks: input.remarks ? String(input.remarks).trim() : null,
        p_reason: input.reason ? String(input.reason).trim() : null,
      });

      if (error) {
        const lower = String(error?.message || '').toLowerCase();
        if (error?.code === 'PGRST202' || lower.includes('rpc_edit_fabric_receipt')) {
          return {
            success: false,
            code: 'MIGRATION_PENDING',
            fieldErrors: {},
            error:
              'Fabric Entry Edit RPC is not yet applied on Supabase. Approve and apply draft migration 20261229224000_phase2_fabric_receipt_edit_delete.sql to enable live edits.',
            data: null,
          };
        }
        return {
          success: false,
          fieldErrors: {},
          error: classifyFabricError(error).message,
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeReceiptRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyFabricError(err).message,
        data: null,
      };
    }
  }

  async function deleteFabricReceipt({ receiptId, reason = '' } = {}) {
    if (!receiptId) {
      return { success: false, error: 'Fabric entry ID is required.', data: null };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyFabricError(err).message, data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_delete_fabric_receipt', {
        p_receipt_id: receiptId,
        p_reason: reason ? String(reason).trim() : null,
      });

      if (error) {
        const lower = String(error?.message || '').toLowerCase();
        if (error?.code === 'PGRST202' || lower.includes('rpc_delete_fabric_receipt')) {
          return {
            success: false,
            code: 'MIGRATION_PENDING',
            error:
              'Fabric Entry Delete RPC is not yet applied on Supabase. Approve and apply draft migration 20261229224000_phase2_fabric_receipt_edit_delete.sql to enable live deletion.',
            data: null,
          };
        }
        return { success: false, error: classifyFabricError(error).message, data: null };
      }

      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyFabricError(err).message, data: null };
    }
  }

  return {
    listPrograms,
    createQuickProgram,
    listFabricReceipts,
    createFabricBillReceipts,
    assignPendingFabricReceipt,
    editFabricReceipt,
    deleteFabricReceipt,
  };
}

const defaultFabricService = createFabricService();

export const listPrograms = defaultFabricService.listPrograms;
export const createQuickProgram = defaultFabricService.createQuickProgram;
export const listFabricReceipts = defaultFabricService.listFabricReceipts;
export const createFabricBillReceipts = defaultFabricService.createFabricBillReceipts;
export const assignPendingFabricReceipt = defaultFabricService.assignPendingFabricReceipt;
export const editFabricReceipt = defaultFabricService.editFabricReceipt;
export const deleteFabricReceipt = defaultFabricService.deleteFabricReceipt;

export default defaultFabricService;
