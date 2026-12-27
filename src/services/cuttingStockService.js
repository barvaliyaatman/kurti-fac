import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

/**
 * Classifies Supabase / PostgREST / network errors for read-only Cutting Stock.
 */
export function classifyCuttingStockError(err) {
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
    lower.includes('rpc_list_cutting_stock') && lower.includes('does not exist')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Cutting Stock RPC is not yet applied on Supabase. Apply the Phase 3 Task 7 local draft migration (20261227070000_phase3_cutting_stock_view.sql).',
    };
  }

  if (code === '42501' || lower.includes('permission denied')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to view Cutting Stock.',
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
    message: message || 'Unable to load Cutting Stock right now.',
  };
}

/**
 * Normalizes a Cutting Stock row returned from `rpc_list_cutting_stock()`.
 * Keeps Neck PCS and Dupatta PCS strictly separate (never combined).
 */
export function normalizeCuttingStockRow(row) {
  if (!row) return null;
  return {
    key: `${row.program_id}::${row.program_color_id}`,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? null,
    program_color_id: row.program_color_id,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? '',
    neck_pcs: Number(row.neck_pcs ?? 0),
    dupatta_pcs: Number(row.dupatta_pcs ?? 0),
    last_movement_at: row.last_movement_at ?? null,
  };
}

/**
 * Groups CUTTING stock rows strictly by independent `program_id`.
 * Never merges separate Programs such as `2005` and `2005-2`.
 * Always keeps Total Neck PCS and Total Dupatta PCS separate.
 */
export function groupCuttingStockByProgram(rows) {
  const map = new Map();
  for (const row of rows || []) {
    if (!row || !row.program_id) continue;
    if (!map.has(row.program_id)) {
      map.set(row.program_id, {
        program_id: row.program_id,
        program_code: row.program_code || '',
        party_name: row.party_name || null,
        total_neck_pcs: 0,
        total_dupatta_pcs: 0,
        colors: [],
      });
    }
    const g = map.get(row.program_id);
    g.total_neck_pcs += Number(row.neck_pcs || 0);
    g.total_dupatta_pcs += Number(row.dupatta_pcs || 0);
    g.colors.push(row);
  }

  return [...map.values()]
    .map((g) => ({
      ...g,
      color_count: g.colors.length,
      colors: g.colors.sort((a, b) =>
        (a.color_name || '').localeCompare(b.color_name || '', undefined, { numeric: true })
      ),
    }))
    .sort((a, b) =>
      (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    );
}

/**
 * Filters grouped CUTTING stock by EXACT Program/Design number and Color substring.
 * Exact Program match keeps `2005` strictly separate from `2005-2`.
 */
export function filterCuttingStockGroups(
  groups,
  { exactProgramCode = '', color = '' } = {}
) {
  const qExact = exactProgramCode.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();

  const result = [];
  for (const g of groups || []) {
    if (qExact && (g.program_code || '').trim().toLowerCase() !== qExact) {
      continue;
    }

    const matchingColors = qColor
      ? (g.colors || []).filter((c) => {
        const text = `${c.color_no || ''} ${c.color_name || ''}`.toLowerCase();
        return text.includes(qColor);
      })
      : (g.colors || []);

    if (matchingColors.length === 0) continue;

    result.push({
      ...g,
      colors: matchingColors,
      color_count: matchingColors.length,
      total_neck_pcs: matchingColors.reduce((s, c) => s + Number(c.neck_pcs || 0), 0),
      total_dupatta_pcs: matchingColors.reduce((s, c) => s + Number(c.dupatta_pcs || 0), 0),
    });
  }
  return result;
}

/**
 * Filters Production Issue history by exact Program/Design number and Color substring.
 */
export function filterCuttingIssueHistory(
  issues,
  { exactProgramCode = '', color = '' } = {}
) {
  const qExact = exactProgramCode.trim().toLowerCase();
  const qColor = color.trim().toLowerCase();
  return (issues || []).filter((item) => {
    if (qExact && (item.program_code || '').trim().toLowerCase() !== qExact) return false;
    if (qColor) {
      const text = `${item.color_no || ''} ${item.color_name || ''}`.toLowerCase();
      if (!text.includes(qColor)) return false;
    }
    return true;
  });
}

/**
 * Computes separate Neck PCS and Dupatta PCS summary totals across displayed groups.
 */
export function getCuttingStockSummary(groups) {
  const list = groups || [];
  return {
    programCount: list.length,
    colorRowCount: list.reduce((s, g) => s + Number(g.color_count || g.colors?.length || 0), 0),
    totalNeckPcs: list.reduce((s, g) => s + Number(g.total_neck_pcs || 0), 0),
    totalDupattaPcs: list.reduce((s, g) => s + Number(g.total_dupatta_pcs || 0), 0),
  };
}

/**
 * Strictly read-only Cutting Stock service (ZERO mutation methods).
 */
export function createCuttingStockService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listCuttingStock() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyCuttingStockError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_cutting_stock');
      if (error) return { data: [], error: classifyCuttingStockError(error) };
      return {
        data: Array.isArray(data) ? data.map(normalizeCuttingStockRow).filter(Boolean) : [],
        error: null,
      };
    } catch (err) {
      return { data: [], error: classifyCuttingStockError(err) };
    }
  }

  return { listCuttingStock };
}

const defaultCuttingStockService = createCuttingStockService();
export const listCuttingStock = defaultCuttingStockService.listCuttingStock;
export default defaultCuttingStockService;
