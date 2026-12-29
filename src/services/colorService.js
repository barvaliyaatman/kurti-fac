import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const PROGRAM_COLOR_SELECT =
  'id, program_id, color_no, color_name, created_by, created_at, updated_at';

export const PROGRAM_COLOR_SELECT_V2 =
  'id, program_id, color_no, color_name, main_fabric_type, created_by, created_at, updated_at';

function isMissingMainFabricColumn(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const msg = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('main_fabric_type') && (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

/**
 * Pure helper: resolves the SINGLE Design-level Main Fabric per `program_id`.
 * Priority:
 *   1. `programs.main_fabric_type` (canonical once Design-level migration is live)
 *   2. Most recently updated non-null `program_colors.main_fabric_type` for that Design
 *   3. `godownRows` `main_fabric_type` for that Design
 *
 * Guarantees that marking a Fabric Type as Main in any Color treats that exact
 * Fabric Type as Main across ALL Colors of the same Design (including Colors
 * added later), while never promoting a different Fabric Type on Colors that
 * lack it.
 */
export function buildDesignMainFabricMap({
  programs = [],
  programColors = [],
  godownRows = [],
} = {}) {
  const map = new Map();

  for (const p of programs || []) {
    if (!p?.id) continue;
    const raw = typeof p.main_fabric_type === 'string' ? p.main_fabric_type.trim() : '';
    if (raw) map.set(p.id, raw);
  }

  // Fallback for live DB before Design-level migration is applied:
  // pick deterministically (most recently updated non-null value per program_id).
  const candidateByProgram = new Map();
  for (const c of programColors || []) {
    if (!c?.program_id || map.has(c.program_id)) continue;
    const raw = typeof c.main_fabric_type === 'string' ? c.main_fabric_type.trim() : '';
    if (!raw) continue;
    const ts = c.updated_at || c.created_at || '';
    const prev = candidateByProgram.get(c.program_id);
    if (!prev || ts > prev.ts) {
      candidateByProgram.set(c.program_id, { label: raw, ts });
    }
  }
  for (const [pid, cand] of candidateByProgram.entries()) {
    if (!map.has(pid)) map.set(pid, cand.label);
  }

  for (const g of godownRows || []) {
    if (!g?.program_id || map.has(g.program_id)) continue;
    const raw = typeof g.main_fabric_type === 'string' ? g.main_fabric_type.trim() : '';
    if (raw) map.set(g.program_id, raw);
  }

  return map;
}

/**
 * Normalizes a color field value (Color Number or Color Name) for duplicate checks.
 */
export function normalizeColorKey(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/**
 * Formats a concise display label for a Program Color.
 */
export function formatColorLabel(color) {
  if (!color) return '—';
  const no = typeof color.color_no === 'string' && color.color_no.trim()
    ? `#${color.color_no.trim()} `
    : '';
  return `${no}${color.color_name || ''}`.trim() || '—';
}

/**
 * Enforces Rules 5 & 6 within a SINGLE Program's color list:
 *  - Rule 5: When Color Number IS present, match by normalized Color Number.
 *  - Rule 6: When Color Number IS absent, match by normalized Color Name
 *            against other Colors in the same Program that also lack a Color Number.
 */
export function findDuplicateProgramColor(
  existingColors,
  { colorNo = '', colorName = '', excludeColorId = null } = {}
) {
  const noKey = normalizeColorKey(colorNo);
  const nameKey = normalizeColorKey(colorName);

  for (const c of existingColors || []) {
    if (excludeColorId && c.id === excludeColorId) continue;
    const existingNoKey = normalizeColorKey(c.color_no);
    const existingNameKey = normalizeColorKey(c.color_name);

    if (noKey) {
      if (existingNoKey && existingNoKey === noKey) {
        return {
          conflict: c,
          reason: `Color Number "${c.color_no}" already exists in this Program (${c.color_name}).`,
          field: 'colorNo',
        };
      }
    } else if (!existingNoKey && existingNameKey === nameKey && nameKey) {
      return {
        conflict: c,
        reason: `Color "${c.color_name}" (without Color Number) already exists in this Program.`,
        field: 'colorName',
      };
    }
  }

  return null;
}

/**
 * Validates creating or editing a Program Color.
 * Only Color Name is mandatory; Color Number is optional.
 */
export function validateProgramColorInput(
  { programId, colorNo = '', colorName = '' } = {},
  { existingColors = [], excludeColorId = null, requireProgramId = true } = {}
) {
  const errors = {};
  const trimmedProgramId = typeof programId === 'string' ? programId.trim() : '';
  const trimmedNo = typeof colorNo === 'string' ? colorNo.trim() : '';
  const trimmedName = typeof colorName === 'string' ? colorName.trim() : '';

  if (requireProgramId && !trimmedProgramId) {
    errors.programId = 'Select a Program first.';
  }
  if (!trimmedName) {
    errors.colorName = 'Color name is required.';
  } else {
    const dup = findDuplicateProgramColor(existingColors, {
      colorNo: trimmedNo,
      colorName: trimmedName,
      excludeColorId,
    });
    if (dup) {
      errors[dup.field] = dup.reason;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      ...(trimmedProgramId ? { programId: trimmedProgramId } : {}),
      colorNo: trimmedNo || null,
      colorName: trimmedName,
    },
  };
}

/**
 * Computes per-Color receipt counts, bill counts, and total received meters
 * strictly matched by `program_color_id` (and same `program_id`).
 */
export function computeProgramColorStats(colors, receipts) {
  const receiptsByColorId = new Map();
  for (const r of receipts || []) {
    if (!r.program_color_id) continue;
    if (!receiptsByColorId.has(r.program_color_id)) {
      receiptsByColorId.set(r.program_color_id, []);
    }
    receiptsByColorId.get(r.program_color_id).push(r);
  }

  return (colors || []).map((c) => {
    const matched = (receiptsByColorId.get(c.id) || []).filter(
      (r) => !c.program_id || r.program_id === c.program_id
    );
    const totalMeters = matched.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0);
    const billKeys = new Set(matched.map((r) => `${r.supplier_name}||${r.bill_number}`));
    return {
      ...c,
      receipt_count: matched.length,
      bill_count: billKeys.size,
      total_meters: Number(totalMeters.toFixed(3)),
      receipts: matched,
    };
  });
}

/**
 * Maps Supabase / PostgREST / network errors for Program Color operations.
 */
export function classifyColorError(err) {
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
    (lower.includes('does not exist') && lower.includes('program_colors')) ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Program Color tables/functions are not yet applied on Supabase. Apply migration 20261227043500_phase2_program_colors.sql.',
    };
  }

  if (code === '23505' || lower.includes('already exists')) {
    return {
      code: 'DUPLICATE_COLOR',
      message: message || 'This Color already exists in the selected Program.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Only an active Admin can add or edit Program Colors.',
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
    message: message || 'Unable to complete the Color operation right now.',
  };
}

function normalizeColorRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    program_id: row.program_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    main_fabric_type: row.main_fabric_type ?? null,
    main_fabric_type_key: row.main_fabric_type ? row.main_fabric_type.trim().toLowerCase() : null,
    created_by: row.created_by ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

/**
 * Supabase-backed Program Color Master service (zero SQLite).
 */
export function createColorService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listAllProgramColors() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyColorError(err) };
    }

    try {
      let { data, error } = await supabase
        .from('program_colors')
        .select(PROGRAM_COLOR_SELECT_V2)
        .is('deleted_at', null)
        .order('created_at', { ascending: true });

      if (error && isMissingMainFabricColumn(error)) {
        const fb = await supabase
          .from('program_colors')
          .select(PROGRAM_COLOR_SELECT)
          .is('deleted_at', null)
          .order('created_at', { ascending: true });
        data = fb.data;
        error = fb.error;
      }

      if (error) {
        return { data: [], error: classifyColorError(error) };
      }

      return {
        data: (data || []).map(normalizeColorRow).filter(Boolean),
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyColorError(err) };
    }
  }

  async function listProgramColors(programId) {
    if (!programId) {
      return { data: [], error: null };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyColorError(err) };
    }

    try {
      let { data, error } = await supabase
        .from('program_colors')
        .select(PROGRAM_COLOR_SELECT_V2)
        .eq('program_id', programId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true });

      if (error && isMissingMainFabricColumn(error)) {
        const fb = await supabase
          .from('program_colors')
          .select(PROGRAM_COLOR_SELECT)
          .eq('program_id', programId)
          .is('deleted_at', null)
          .order('created_at', { ascending: true });
        data = fb.data;
        error = fb.error;
      }

      if (error) {
        return { data: [], error: classifyColorError(error) };
      }

      return {
        data: (data || []).map(normalizeColorRow).filter(Boolean),
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyColorError(err) };
    }
  }

  async function createProgramColor(input, options = {}) {
    const validation = validateProgramColorInput(input, options);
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
        error: classifyColorError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_create_program_color', {
        p_program_id: s.programId,
        p_color_name: s.colorName,
        p_color_no: s.colorNo,
      });

      if (error) {
        const classified = classifyColorError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_COLOR' ? { colorName: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeColorRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyColorError(err).message,
        data: null,
      };
    }
  }

  async function updateProgramColor(colorId, input, options = {}) {
    if (!colorId) {
      return {
        success: false,
        fieldErrors: {},
        error: 'Color ID is required.',
        data: null,
      };
    }

    const validation = validateProgramColorInput(input, {
      ...options,
      excludeColorId: colorId,
      requireProgramId: false,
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
        error: classifyColorError(err).message,
        data: null,
      };
    }

    try {
      const s = validation.sanitized;
      const { data, error } = await supabase.rpc('rpc_update_program_color', {
        p_color_id: colorId,
        p_color_name: s.colorName,
        p_color_no: s.colorNo,
        p_reason: input?.reason || null,
      });

      if (error) {
        const classified = classifyColorError(error);
        return {
          success: false,
          fieldErrors: classified.code === 'DUPLICATE_COLOR' ? { colorName: classified.message } : {},
          error: classified.message,
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: normalizeColorRow(data),
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyColorError(err).message,
        data: null,
      };
    }
  }

  async function setDesignMainFabric({ programId, mainFabricType, programColorIds = null } = {}) {
    const trimmed = typeof mainFabricType === 'string' ? mainFabricType.trim() : '';
    if (!programId || !trimmed) {
      return { success: false, error: 'Design and Main Fabric Type are required.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyColorError(err).message, data: null };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_set_design_main_fabric', {
        p_program_id: programId,
        p_main_fabric_type: trimmed,
      });
      if (!error) {
        return {
          success: true,
          error: null,
          data: {
            id: data?.id ?? programId,
            program_id: data?.program_id ?? programId,
            main_fabric_type: data?.main_fabric_type ?? trimmed,
            main_fabric_type_key: data?.main_fabric_type_key ?? trimmed.toLowerCase(),
            synced_color_count: Number(data?.synced_color_count ?? 0),
          },
        };
      }

      const lower = String(error?.message || '').toLowerCase();
      const missingDesignRpc = error?.code === 'PGRST202' || lower.includes('rpc_set_design_main_fabric');
      if (!missingDesignRpc) {
        return { success: false, error: classifyColorError(error).message, data: null };
      }

      // Safe fallback while draft migration 20261229222500_phase2_design_main_fabric.sql
      // awaits user approval: sync the chosen Main Fabric to EVERY active Color of this Design
      // via the already-live `rpc_set_color_main_fabric` RPC.
      let targetColorIds = Array.isArray(programColorIds) ? [...new Set(programColorIds.filter(Boolean))] : [];
      if (targetColorIds.length === 0) {
        const listed = await listProgramColors(programId);
        if (listed.error) {
          return { success: false, error: listed.error.message, data: null };
        }
        targetColorIds = (listed.data || []).map((c) => c.id).filter(Boolean);
      }

      if (targetColorIds.length === 0) {
        return {
          success: false,
          code: 'MIGRATION_PENDING',
          error: 'No active Colors found for this Design. Add a Color or apply migration 20261229222500_phase2_design_main_fabric.sql.',
          data: null,
        };
      }

      let lastErr = null;
      let updatedCount = 0;
      for (const cid of targetColorIds) {
        const res = await supabase.rpc('rpc_set_color_main_fabric', {
          p_program_id: programId,
          p_program_color_id: cid,
          p_main_fabric_type: trimmed,
        });
        if (res.error) {
          const eLower = String(res.error?.message || '').toLowerCase();
          if (res.error?.code === 'PGRST202' || eLower.includes('rpc_set_color_main_fabric')) {
            return {
              success: false,
              code: 'MIGRATION_PENDING',
              error: 'Main Fabric migration is awaiting approval to apply on Supabase.',
              data: null,
            };
          }
          lastErr = classifyColorError(res.error);
          break;
        }
        updatedCount += 1;
      }

      if (lastErr) {
        return { success: false, error: lastErr.message, data: null };
      }

      return {
        success: true,
        error: null,
        data: {
          id: programId,
          program_id: programId,
          main_fabric_type: trimmed,
          main_fabric_type_key: trimmed.toLowerCase(),
          synced_color_count: updatedCount,
        },
      };
    } catch (err) {
      return { success: false, error: classifyColorError(err).message, data: null };
    }
  }

  async function setColorMainFabric({ programId, programColorId, mainFabricType } = {}) {
    // Always enforce Design-wide Main Fabric (single Main Fabric shared across all Colors of the Design).
    return setDesignMainFabric({
      programId,
      mainFabricType,
      programColorIds: null,
      _triggerColorId: programColorId || null,
    });
  }

  return {
    listAllProgramColors,
    listProgramColors,
    createProgramColor,
    updateProgramColor,
    setDesignMainFabric,
    setColorMainFabric,
  };
}

const defaultColorService = createColorService();

export const listAllProgramColors = defaultColorService.listAllProgramColors;
export const listProgramColors = defaultColorService.listProgramColors;
export const createProgramColor = defaultColorService.createProgramColor;
export const updateProgramColor = defaultColorService.updateProgramColor;
export const setDesignMainFabric = defaultColorService.setDesignMainFabric;
export const setColorMainFabric = defaultColorService.setColorMainFabric;

export default defaultColorService;
