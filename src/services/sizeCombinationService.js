import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const SUPPORTED_SIZES = Object.freeze(['M', 'L', 'XL', 'XXL', '3XL', '4XL']);

export const DEFAULT_SIZE_COMBINATIONS = Object.freeze([
  Object.freeze({ label: 'M-XXL', sizes: Object.freeze(['M', 'L', 'XL', 'XXL']) }),
  Object.freeze({ label: 'M-3XL', sizes: Object.freeze(['M', 'L', 'XL', 'XXL', '3XL']) }),
  Object.freeze({ label: 'L-3XL', sizes: Object.freeze(['L', 'XL', 'XXL', '3XL']) }),
]);

export function normalizeCombinationKey(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/**
 * Returns the contiguous ordered size slice from startSize..endSize inclusive,
 * or null if either size is unsupported or startSize > endSize.
 */
export function buildSizeRange(startSize, endSize) {
  const s = typeof startSize === 'string' ? startSize.trim().toUpperCase() : '';
  const e = typeof endSize === 'string' ? endSize.trim().toUpperCase() : '';
  const startIdx = SUPPORTED_SIZES.indexOf(s);
  const endIdx = SUPPORTED_SIZES.indexOf(e);
  if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) return null;
  return SUPPORTED_SIZES.slice(startIdx, endIdx + 1);
}

/**
 * Validates and canonicalizes an array of sizes into a contiguous ordered range.
 */
export function normalizeSizeArray(sizes) {
  if (!Array.isArray(sizes) || sizes.length === 0) return null;
  const indices = [];
  const seen = new Set();
  for (const raw of sizes) {
    const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    const idx = SUPPORTED_SIZES.indexOf(code);
    if (idx < 0 || seen.has(idx)) return null;
    seen.add(idx);
    indices.push(idx);
  }
  indices.sort((a, b) => a - b);
  const min = indices[0];
  const max = indices[indices.length - 1];
  if (indices.length !== max - min + 1) return null;
  return SUPPORTED_SIZES.slice(min, max + 1);
}

export function formatCombinationLabel(sizes) {
  const ordered = normalizeSizeArray(sizes);
  if (!ordered || ordered.length === 0) return '';
  if (ordered.length === 1) return ordered[0];
  return `${ordered[0]}-${ordered[ordered.length - 1]}`;
}

export function classifySizeCombinationError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  const details = typeof err?.details === 'string' ? err.details : '';
  const lower = `${message} ${details}`.toLowerCase();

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
      message: 'Only an active Admin can manage Size Combinations.',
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

  if (code === '23503' || lower.includes('already used by existing design colors')) {
    return {
      code: 'IN_USE',
      message: message || 'This Size Combination is already used by existing Design Colors. Deactivate it instead.',
    };
  }

  if (code === '23505' || lower.includes('already exists')) {
    return {
      code: 'DUPLICATE_COMBINATION',
      message: message || 'A Size Combination with this label or size range already exists.',
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    lower.includes('size_combinations') && (lower.includes('does not exist') || lower.includes('could not find')) ||
    lower.includes('rpc_list_size_combinations') ||
    lower.includes('rpc_create_size_combination') ||
    lower.includes('rpc_update_size_combination') ||
    lower.includes('rpc_delete_size_combination')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Size Combinations table/functions are not yet applied on Supabase. Apply draft migration 20261227090000_phase3_size_combinations.sql.',
    };
  }

  return {
    code: code || 'UNKNOWN_ERROR',
    message: message || 'Unable to complete the Size Combination operation right now.',
  };
}

export function validateSizeCombinationInput(
  { label = '', startSize = '', endSize = '', sizes = null } = {},
  { existingCombinations = [], excludeId = null } = {}
) {
  const errors = {};
  const orderedSizes = Array.isArray(sizes)
    ? normalizeSizeArray(sizes)
    : buildSizeRange(startSize, endSize);

  if (!orderedSizes) {
    errors.range = 'Select a valid ordered size range (e.g., M to XXL, L to 3XL).';
  }

  const trimmedLabel = typeof label === 'string' ? label.trim() : '';
  const finalLabel = trimmedLabel || (orderedSizes ? formatCombinationLabel(orderedSizes) : '');
  if (!finalLabel) {
    errors.label = 'Combination label is required.';
  }

  if (orderedSizes && finalLabel) {
    const labelKey = normalizeCombinationKey(finalLabel);
    const rangeKey = orderedSizes.join(',');

    for (const item of existingCombinations || []) {
      if (excludeId && item.id === excludeId) continue;
      if (normalizeCombinationKey(item.label) === labelKey) {
        errors.label = `Size Combination "${item.label}" already exists.`;
        break;
      }
      const existingRange = item.range_key || (Array.isArray(item.sizes) ? item.sizes.join(',') : '');
      if (existingRange && existingRange === rangeKey) {
        errors.range = `Range ${formatCombinationLabel(orderedSizes)} already exists as "${item.label}".`;
        break;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      label: finalLabel,
      sizes: orderedSizes,
      rangeKey: orderedSizes.join(','),
    },
  };
}

function normalizeCombinationRow(row) {
  if (!row) return null;
  const sizes = Array.isArray(row.sizes) ? row.sizes : [];
  return {
    id: row.id,
    label: row.label ?? '',
    sizes,
    range_key: row.range_key ?? sizes.join(','),
    is_active: row.is_active !== false,
    usage_count: Number(row.usage_count || 0),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function createSizeCombinationService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listSizeCombinations({ includeInactive = true } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifySizeCombinationError(err) };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_size_combinations', {
        p_include_inactive: Boolean(includeInactive),
      });
      if (error) {
        return { data: [], error: classifySizeCombinationError(error) };
      }
      return {
        data: (Array.isArray(data) ? data : []).map(normalizeCombinationRow).filter(Boolean),
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifySizeCombinationError(err) };
    }
  }

  async function createSizeCombination(input, options = {}) {
    const validation = validateSizeCombinationInput(input, options);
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
      return { success: false, fieldErrors: {}, error: classifySizeCombinationError(err).message, data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_create_size_combination', {
        p_label: validation.sanitized.label,
        p_sizes: validation.sanitized.sizes,
      });
      if (error) {
        const classified = classifySizeCombinationError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_COMBINATION' ? { label: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }
      return { success: true, fieldErrors: {}, error: null, data: normalizeCombinationRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifySizeCombinationError(err).message, data: null };
    }
  }

  async function updateSizeCombination(id, input, options = {}) {
    if (!id) {
      return { success: false, fieldErrors: {}, error: 'Combination ID is required.', data: null };
    }

    const validation = validateSizeCombinationInput(input, { ...options, excludeId: id });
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
      return { success: false, fieldErrors: {}, error: classifySizeCombinationError(err).message, data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_update_size_combination', {
        p_id: id,
        p_label: validation.sanitized.label,
        p_sizes: validation.sanitized.sizes,
        p_is_active: typeof input?.isActive === 'boolean' ? input.isActive : null,
        p_reason: input?.reason || null,
      });
      if (error) {
        const classified = classifySizeCombinationError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_COMBINATION' ? { label: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }
      return { success: true, fieldErrors: {}, error: null, data: normalizeCombinationRow(data) };
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifySizeCombinationError(err).message, data: null };
    }
  }

  async function deleteSizeCombination(id, { reason = null } = {}) {
    if (!id) {
      return { success: false, error: 'Combination ID is required.' };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifySizeCombinationError(err).message };
    }

    try {
      const { error } = await supabase.rpc('rpc_delete_size_combination', {
        p_id: id,
        p_reason: reason || null,
      });
      if (error) {
        return { success: false, error: classifySizeCombinationError(error).message };
      }
      return { success: true, error: null };
    } catch (err) {
      return { success: false, error: classifySizeCombinationError(err).message };
    }
  }

  return {
    listSizeCombinations,
    createSizeCombination,
    updateSizeCombination,
    deleteSizeCombination,
  };
}

const defaultSizeCombinationService = createSizeCombinationService();

export const listSizeCombinations = defaultSizeCombinationService.listSizeCombinations;
export const createSizeCombination = defaultSizeCombinationService.createSizeCombination;
export const updateSizeCombination = defaultSizeCombinationService.updateSizeCombination;
export const deleteSizeCombination = defaultSizeCombinationService.deleteSizeCombination;

export default defaultSizeCombinationService;
