import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

export const ALLOCATION_TARGETS = Object.freeze(['NECK', 'DUPATTA']);

/**
 * Classifies Supabase / PostgREST / network errors for Material Allocation.
 */
export function classifyAllocationError(err) {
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
    (lower.includes('godown_material_allocations') && lower.includes('does not exist'))
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Material Allocation tables are not yet applied on Supabase. Apply the Phase 3 Task 2 migration (20261227053000_phase3_component_stock_allocation.sql) to enable live saving.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform or view Material Allocation.',
    };
  }

  if (code === '23505' || lower.includes('duplicate')) {
    return {
      code: 'DUPLICATE_ALLOCATION',
      message: message || 'This allocation transaction was already submitted.',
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
    message: message || 'Unable to complete the material allocation right now.',
  };
}

/**
 * Calculates remaining GENERAL Godown meters after an allocation quantity.
 * Returns null if inputs are not valid positive allocation values.
 */
export function calculateRemainingGeneral(availableGeneralMeters, meterQty) {
  const avail = Number(availableGeneralMeters);
  if (!Number.isFinite(avail) || avail < 0) return null;
  if (meterQty === '' || meterQty === null || meterQty === undefined) return Number(avail.toFixed(3));
  const qty = Number(meterQty);
  if (!Number.isFinite(qty) || qty < 0) return null;
  return Number((avail - qty).toFixed(3));
}

/**
 * Validates allocating Godown stock strictly from GENERAL into NECK or DUPATTA.
 */
export function validateAllocationInput(input = {}, { availableGeneralMeters = null } = {}) {
  const errors = {};
  const programId = typeof input.programId === 'string' ? input.programId.trim() : '';
  const programColorId = typeof input.programColorId === 'string' ? input.programColorId.trim() : '';
  const fabricType = typeof input.fabricType === 'string' ? input.fabricType.trim() : '';
  const targetComponent = typeof input.targetComponent === 'string'
    ? input.targetComponent.trim().toUpperCase()
    : '';
  const allocationDate = typeof input.allocationDate === 'string' ? input.allocationDate.trim() : '';
  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';

  if (!programId) {
    errors.programId = 'Select a Program.';
  }
  if (!programColorId) {
    errors.programColorId = 'Select a Color for this Program.';
  }
  if (!fabricType) {
    errors.fabricType = 'Select a Fabric Type with GENERAL stock in Godown.';
  }
  if (!ALLOCATION_TARGETS.includes(targetComponent)) {
    errors.targetComponent = 'Allocate To must be NECK or DUPATTA.';
  }
  if (!allocationDate || !/^\d{4}-\d{2}-\d{2}$/.test(allocationDate)) {
    errors.allocationDate = 'Enter a valid allocation date (YYYY-MM-DD).';
  }

  const rawMeter = input.meterQty === '' || input.meterQty === null || input.meterQty === undefined
    ? NaN
    : Number(input.meterQty);
  if (!Number.isFinite(rawMeter) || rawMeter <= 0) {
    errors.meterQty = 'Enter meter quantity greater than 0.';
  } else if (availableGeneralMeters !== null && availableGeneralMeters !== undefined) {
    const avail = Number(availableGeneralMeters);
    if (!Number.isFinite(avail) || avail <= 0) {
      errors.meterQty = 'No GENERAL Godown stock is available for this Program, Color, and Fabric Type.';
    } else if (rawMeter > avail) {
      errors.meterQty = `Insufficient GENERAL Godown stock. Available: ${avail.toFixed(2)} m.`;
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
      sourceComponent: 'GENERAL',
      targetComponent,
      allocationDate,
      meterQty: Number(rawMeter.toFixed(3)),
      remarks: remarks || null,
    },
  };
}

/**
 * Normalizes a curated allocation row from `rpc_list_godown_material_allocations()`.
 */
export function normalizeAllocationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    fabric_type: row.fabric_type ?? '',
    source_component: 'GENERAL',
    target_component: row.target_component === 'DUPATTA' ? 'DUPATTA' : 'NECK',
    allocation_date: row.allocation_date ?? '',
    meter_qty: Number(row.meter_qty ?? 0),
    remarks: row.remarks ?? null,
    created_at: row.created_at ?? null,
    deduplicated: Boolean(row.deduplicated),
  };
}

/**
 * Supabase-backed Material Allocation service (zero SQLite, canonical ledger RPCs).
 */
export function createMaterialAllocationService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listAllocations() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyAllocationError(err) };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_godown_material_allocations');
      if (error) {
        return { data: [], error: classifyAllocationError(error) };
      }
      const rows = Array.isArray(data)
        ? data.map(normalizeAllocationRow).filter(Boolean)
        : [];
      return { data: rows, error: null };
    } catch (err) {
      return { data: [], error: classifyAllocationError(err) };
    }
  }

  async function allocateMaterial(input, { availableGeneralMeters = null, idempotencyKey = null } = {}) {
    const validation = validateAllocationInput(input, { availableGeneralMeters });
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
        error: classifyAllocationError(err).message,
        data: null,
      };
    }

    const s = validation.sanitized;
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();

    try {
      const { data, error } = await supabase.rpc('rpc_allocate_godown_material', {
        p_program_id: s.programId,
        p_program_color_id: s.programColorId,
        p_fabric_type: s.fabricType,
        p_target_component: s.targetComponent,
        p_allocation_date: s.allocationDate,
        p_meter_qty: s.meterQty,
        p_remarks: s.remarks,
        p_idempotency_key: key,
      });
      if (error) {
        return {
          success: false,
          fieldErrors: {},
          error: classifyAllocationError(error).message,
          data: null,
        };
      }
      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeAllocationRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyAllocationError(err).message,
        data: null,
      };
    }
  }

  return {
    listAllocations,
    allocateMaterial,
  };
}

const defaultMaterialAllocationService = createMaterialAllocationService();

export const listGodownMaterialAllocations = defaultMaterialAllocationService.listAllocations;
export const allocateGodownMaterial = defaultMaterialAllocationService.allocateMaterial;

export default defaultMaterialAllocationService;
