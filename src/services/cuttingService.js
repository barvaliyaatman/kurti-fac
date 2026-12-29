import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

/**
 * Classifies Supabase / PostgREST / network errors for Design Cutting dispatch.
 */
export function classifyCuttingError(err) {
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

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Only an active Admin can send a Design to Cutting.',
    };
  }

  if (code === '23505' || lower.includes('already sent')) {
    return {
      code: 'ALREADY_SENT',
      message: message || 'This Design has already been sent to Cutting.',
    };
  }

  if (
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    lower.includes('rpc_list_cutting_workflow') ||
    lower.includes('rpc_send_design_to_cutting')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message: 'Cutting RPCs are not available on Supabase.',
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
    message: message || 'Unable to process Cutting status right now.',
  };
}

/**
 * Normalizes a Design's Cutting status to strictly `NOT_SENT` or `SENT`
 * (independent of Neck/Dupatta workflow and ignoring Cutting Completed count).
 */
export function normalizeCuttingStatus(rawStatus) {
  if (rawStatus === 'SENT' || rawStatus === 'COMPLETED') return 'SENT';
  return 'NOT_SENT';
}

export function getCuttingDispatchLabel(rawStatus) {
  return normalizeCuttingStatus(rawStatus) === 'SENT' ? 'Sent to Cutting' : 'Not Sent';
}

/**
 * Minimal Supabase service reusing existing `public.rpc_list_cutting_workflow`
 * and `public.rpc_send_design_to_cutting` (no schema change, no PCS quantity).
 */
export function createCuttingService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listCuttingStatuses() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyCuttingError(err) };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_cutting_workflow');
      if (error) return { data: [], error: classifyCuttingError(error) };
      const rows = Array.isArray(data)
        ? data.map((row) => ({
          program_id: row.program_id,
          program_code: row.program_code ?? '',
          is_sent: row.cutting_status === 'SENT' || row.cutting_status === 'COMPLETED',
          cutting_status: normalizeCuttingStatus(row.cutting_status),
          sent_at: row.sent_at ?? null,
          sent_by_name: row.sent_by_name ?? null,
          sent_remarks: row.sent_remarks ?? null,
        }))
        : [];
      return { data: rows, error: null };
    } catch (err) {
      return { data: [], error: classifyCuttingError(err) };
    }
  }

  async function sendDesignToCutting({ programId, remarks = '', idempotencyKey = null } = {}) {
    if (!programId) {
      return { success: false, error: 'Design ID is required.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyCuttingError(err).message, data: null };
    }

    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();

    try {
      const { data, error } = await supabase.rpc('rpc_send_design_to_cutting', {
        p_program_id: programId,
        p_remarks: typeof remarks === 'string' && remarks.trim() ? remarks.trim() : null,
        p_idempotency_key: key,
      });
      if (error) {
        return { success: false, error: classifyCuttingError(error).message, data: null };
      }
      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyCuttingError(err).message, data: null };
    }
  }

  return {
    listCuttingStatuses,
    sendDesignToCutting,
  };
}

const defaultCuttingService = createCuttingService();
export const listCuttingStatuses = defaultCuttingService.listCuttingStatuses;
export const sendDesignToCutting = defaultCuttingService.sendDesignToCutting;
export default defaultCuttingService;
