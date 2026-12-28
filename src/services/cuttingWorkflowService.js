import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { generateIdempotencyKey } from './fabricService.js';

export const CUTTING_STATUSES = Object.freeze(['NOT_SENT', 'SENT', 'COMPLETED']);

export function getCuttingStatusLabel(status) {
  if (status === 'COMPLETED') return 'Cutting Complete';
  if (status === 'SENT') return 'Sent to Cutting';
  return 'Not Sent';
}

export function classifyCuttingWorkflowError(err) {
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
    lower.includes('design_cutting_events') ||
    lower.includes('rpc_list_cutting_workflow') ||
    lower.includes('rpc_send_design_to_cutting') ||
    lower.includes('rpc_complete_design_cutting')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message:
        'Cutting workflow table/RPCs are not yet applied on Supabase. Apply migration 20261228221000_phase2_cutting_workflow_and_cutoff.sql to enable live Cutting tracking.',
    };
  }

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Only an active Admin can perform this Cutting action.',
    };
  }

  if (code === '23505' || lower.includes('already sent') || lower.includes('already marked complete')) {
    return {
      code: 'DUPLICATE_ACTION',
      message: message || 'This Cutting action has already been recorded.',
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
    message: message || 'Unable to complete the Cutting operation right now.',
  };
}

/**
 * Pure helper: partitions Designs by independent Cutting workflow status.
 * NEVER mixes Neck/Dupatta return statuses into Cutting eligibility.
 */
export function partitionCuttingWorkflow(rows = []) {
  const notSent = [];
  const awaitingComplete = [];
  const completed = [];

  for (const r of rows || []) {
    if (!r) continue;
    if (r.cutting_status === 'SENT') awaitingComplete.push(r);
    else if (r.cutting_status === 'COMPLETED') completed.push(r);
    else notSent.push(r);
  }

  return { notSent, awaitingComplete, completed };
}

/**
 * Pure helper: computes independent Neck & Dupatta status per Design from active
 * post-reset issues (never requires completion before Cutting!).
 */
export function buildDesignComponentStatusMap({
  godownRows = [],
  neckDupattaIssues = [],
} = {}) {
  const map = new Map();
  const ensure = (pid) => {
    if (!map.has(pid)) {
      map.set(pid, {
        neck_godown_m: 0,
        neck_pending_m: 0,
        neck_issued_m: 0,
        dupatta_godown_m: 0,
        dupatta_pending_m: 0,
        dupatta_issued_m: 0,
      });
    }
    return map.get(pid);
  };

  for (const g of godownRows || []) {
    if (!g?.program_id) continue;
    const entry = ensure(g.program_id);
    entry.neck_godown_m = Number((entry.neck_godown_m + Number(g.neck_meters || 0)).toFixed(3));
    entry.dupatta_godown_m = Number((entry.dupatta_godown_m + Number(g.dupatta_meters || 0)).toFixed(3));
  }

  for (const i of neckDupattaIssues || []) {
    if (!i?.program_id) continue;
    const entry = ensure(i.program_id);
    const issued = Number(i.meter_qty || 0);
    const pending = Math.max(Number(i.outstanding_meters ?? (issued - Number(i.total_returned_meters || 0))), 0);
    if (i.material_type === 'DUPATTA') {
      entry.dupatta_issued_m = Number((entry.dupatta_issued_m + issued).toFixed(3));
      entry.dupatta_pending_m = Number((entry.dupatta_pending_m + pending).toFixed(3));
    } else {
      entry.neck_issued_m = Number((entry.neck_issued_m + issued).toFixed(3));
      entry.neck_pending_m = Number((entry.neck_pending_m + pending).toFixed(3));
    }
  }

  return map;
}

export function formatComponentStatusLabel(entry, component) {
  if (!entry) return 'None';
  const isDup = component === 'DUPATTA';
  const issued = isDup ? entry.dupatta_issued_m : entry.neck_issued_m;
  const pending = isDup ? entry.dupatta_pending_m : entry.neck_pending_m;
  const godown = isDup ? entry.dupatta_godown_m : entry.neck_godown_m;

  if (pending > 0) return `Pending ${pending.toFixed(1)} m`;
  if (issued > 0) return 'Returned';
  if (godown > 0) return `In Godown ${godown.toFixed(1)} m`;
  return 'Not Issued';
}

export function createCuttingWorkflowService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listCuttingWorkflow() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyCuttingWorkflowError(err) };
    }
    try {
      const { data, error } = await supabase.rpc('rpc_list_cutting_workflow');
      if (error) return { data: [], error: classifyCuttingWorkflowError(error) };
      return { data: Array.isArray(data) ? data : [], error: null };
    } catch (err) {
      return { data: [], error: classifyCuttingWorkflowError(err) };
    }
  }

  async function sendDesignToCutting({ programId, remarks = '', idempotencyKey = null } = {}) {
    if (!programId) {
      return { success: false, error: 'Select a Design to send to Cutting.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyCuttingWorkflowError(err).message, data: null };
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
      if (error) return { success: false, error: classifyCuttingWorkflowError(error).message, data: null };
      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyCuttingWorkflowError(err).message, data: null };
    }
  }

  async function completeDesignCutting({ sendEventId, remarks = '', idempotencyKey = null } = {}) {
    if (!sendEventId) {
      return { success: false, error: 'Original Cutting send reference is required.', data: null };
    }
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyCuttingWorkflowError(err).message, data: null };
    }
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : generateIdempotencyKey();

    try {
      const { data, error } = await supabase.rpc('rpc_complete_design_cutting', {
        p_send_event_id: sendEventId,
        p_remarks: typeof remarks === 'string' && remarks.trim() ? remarks.trim() : null,
        p_idempotency_key: key,
      });
      if (error) return { success: false, error: classifyCuttingWorkflowError(error).message, data: null };
      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyCuttingWorkflowError(err).message, data: null };
    }
  }

  return {
    listCuttingWorkflow,
    sendDesignToCutting,
    completeDesignCutting,
  };
}

const defaultCuttingWorkflowService = createCuttingWorkflowService();
export default defaultCuttingWorkflowService;
