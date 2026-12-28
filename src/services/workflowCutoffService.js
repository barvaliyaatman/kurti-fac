import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

/**
 * Pure helper: returns true when `timestamp` is strictly after `cutoffIso`.
 * If no cutoff boundary exists (`null`/`undefined`/empty), keeps all records.
 */
export function isAfterResetCutoff(timestamp, cutoffIso) {
  if (!cutoffIso) return true;
  if (!timestamp) return false;
  const t = new Date(timestamp).getTime();
  const c = new Date(cutoffIso).getTime();
  if (Number.isNaN(c)) return true;
  if (Number.isNaN(t)) return false;
  return t > c;
}

/**
 * Filters operational records strictly after the committed STOCK_RESET_ADJUSTMENT
 * timestamp so pre-reset history stays preserved in audit/ledger tables without
 * showing up as active current-workflow records.
 */
export function filterAfterResetCutoff(rows, cutoffIso, timestampField = 'created_at') {
  if (!cutoffIso) return Array.isArray(rows) ? rows : [];
  return (rows || []).filter((row) => isAfterResetCutoff(row?.[timestampField], cutoffIso));
}

export function createWorkflowCutoffService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  /**
   * Fetches the dynamic reset boundary from `public.rpc_get_operational_reset_cutoff()`.
   * Never uses hardcoded dates. Returns `{ resetAt: null }` safely if RPC is not yet applied.
   */
  async function getOperationalResetCutoff() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch {
      return { transactionId: null, resetAt: null, reason: null, unavailable: true };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_get_operational_reset_cutoff');
      if (error || !data) {
        return {
          transactionId: null,
          resetAt: null,
          reason: null,
          unavailable: Boolean(error),
        };
      }
      return {
        transactionId: data.transaction_id || null,
        resetAt: data.reset_at || null,
        reason: data.reason || null,
        unavailable: false,
      };
    } catch {
      return { transactionId: null, resetAt: null, reason: null, unavailable: true };
    }
  }

  return { getOperationalResetCutoff };
}

const defaultWorkflowCutoffService = createWorkflowCutoffService();
export const getOperationalResetCutoff = defaultWorkflowCutoffService.getOperationalResetCutoff;
export default defaultWorkflowCutoffService;
