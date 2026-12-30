import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const FABRIC_PENDING_NOTE_STATUS = Object.freeze({
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
});

/**
 * Classifies Supabase / PostgREST / network errors for Fabric Pending Notes.
 */
export function classifyPendingNoteError(err) {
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
    lower.includes('fabric_pending_notes') && lower.includes('could not find')
  ) {
    return {
      code: 'MIGRATION_PENDING',
      message: 'Fabric Pending Notes database migration is not applied on Supabase yet.',
    };
  }

  if (
    code === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('only an active admin')
  ) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    };
  }

  if (code === 'P0002' || lower.includes('does not exist')) {
    return {
      code: 'NOT_FOUND',
      message: message || 'The selected note or Design could not be found.',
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
    message: message || 'Unable to process Fabric Pending Notes right now.',
  };
}

/**
 * Validates input before creating or updating a Fabric Pending Note.
 */
export function validatePendingNoteInput({
  programId = '',
  fabricType = '',
  pendingDetails = '',
  programColorId = null,
} = {}, { requireProgramId = true } = {}) {
  const errors = {};
  const cleanProgramId = typeof programId === 'string' ? programId.trim() : '';
  const cleanFabricType = typeof fabricType === 'string' ? fabricType.trim() : '';
  const cleanDetails = typeof pendingDetails === 'string' ? pendingDetails.trim() : '';
  const cleanColorId =
    typeof programColorId === 'string' && programColorId.trim()
      ? programColorId.trim()
      : null;

  if (requireProgramId && !cleanProgramId) {
    errors.programId = 'Design ID is required.';
  }
  if (!cleanFabricType) {
    errors.fabricType = 'Fabric Type is required.';
  }
  if (!cleanDetails) {
    errors.pendingDetails = 'Enter pending details or quantity.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      programId: cleanProgramId || null,
      fabricType: cleanFabricType,
      pendingDetails: cleanDetails,
      programColorId: cleanColorId,
    },
  };
}

/**
 * Splits notes cleanly into active (`PENDING`) and history (`COMPLETED`).
 */
export function partitionPendingNotes(notes = []) {
  const list = Array.isArray(notes) ? notes : [];
  const active = [];
  const completed = [];
  for (const n of list) {
    if (!n) continue;
    if (n.status === FABRIC_PENDING_NOTE_STATUS.COMPLETED) {
      completed.push(n);
    } else {
      active.push(n);
    }
  }
  return {
    active,
    completed,
    activeCount: active.length,
    completedCount: completed.length,
  };
}

/**
 * Builds a clean, deduplicated Fabric Type suggestion list for a Design.
 */
export function buildFabricTypeSuggestions(fabricGroups = [], existingNotes = []) {
  const seen = new Set();
  const list = [];
  const push = (raw) => {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(clean);
  };
  for (const g of fabricGroups || []) push(g?.fabric_type ?? g);
  for (const n of existingNotes || []) push(n?.fabric_type);
  return list.sort((a, b) => a.localeCompare(b));
}

function normalizeNoteRow(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: row.id,
    program_id: row.program_id,
    program_code: row.program_code ?? '',
    party_name: row.party_name ?? '',
    program_color_id: row.program_color_id ?? null,
    color_no: row.color_no ?? null,
    color_name: row.color_name ?? null,
    fabric_type: row.fabric_type ?? '',
    pending_details: row.pending_details ?? '',
    status: row.status === FABRIC_PENDING_NOTE_STATUS.COMPLETED
      ? FABRIC_PENDING_NOTE_STATUS.COMPLETED
      : FABRIC_PENDING_NOTE_STATUS.PENDING,
    completed_at: row.completed_at ?? null,
    completed_by: row.completed_by ?? null,
    completed_by_name: row.completed_by_name ?? null,
    created_by: row.created_by ?? null,
    created_by_name: row.created_by_name ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  };
}

export function createFabricPendingNoteService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listNotes({ programId = null, status = null } = {}) {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyPendingNoteError(err), migrationPending: false };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_list_fabric_pending_notes', {
        p_program_id: programId || null,
        p_status: status || null,
      });
      if (error) {
        const classified = classifyPendingNoteError(error);
        return {
          data: [],
          error: classified,
          migrationPending: classified.code === 'MIGRATION_PENDING',
        };
      }
      const rows = Array.isArray(data)
        ? data.map(normalizeNoteRow).filter(Boolean)
        : [];
      return { data: rows, error: null, migrationPending: false };
    } catch (err) {
      const classified = classifyPendingNoteError(err);
      return {
        data: [],
        error: classified,
        migrationPending: classified.code === 'MIGRATION_PENDING',
      };
    }
  }

  async function createNote({ programId, fabricType, pendingDetails, programColorId = null } = {}) {
    const check = validatePendingNoteInput(
      { programId, fabricType, pendingDetails, programColorId },
      { requireProgramId: true }
    );
    if (!check.valid) {
      return {
        success: false,
        data: null,
        error: Object.values(check.errors)[0],
        fieldErrors: check.errors,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, data: null, error: classifyPendingNoteError(err).message };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_create_fabric_pending_note', {
        p_program_id: check.sanitized.programId,
        p_fabric_type: check.sanitized.fabricType,
        p_pending_details: check.sanitized.pendingDetails,
        p_program_color_id: check.sanitized.programColorId,
      });
      if (error) {
        const classified = classifyPendingNoteError(error);
        return { success: false, data: null, code: classified.code, error: classified.message };
      }
      return { success: true, data: normalizeNoteRow(data), error: null };
    } catch (err) {
      const classified = classifyPendingNoteError(err);
      return { success: false, data: null, code: classified.code, error: classified.message };
    }
  }

  async function updateNote(noteId, { fabricType, pendingDetails, programColorId = null } = {}) {
    if (!noteId) {
      return { success: false, data: null, error: 'Note ID is required.' };
    }
    const check = validatePendingNoteInput(
      { fabricType, pendingDetails, programColorId },
      { requireProgramId: false }
    );
    if (!check.valid) {
      return {
        success: false,
        data: null,
        error: Object.values(check.errors)[0],
        fieldErrors: check.errors,
      };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, data: null, error: classifyPendingNoteError(err).message };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_update_fabric_pending_note', {
        p_note_id: noteId,
        p_fabric_type: check.sanitized.fabricType,
        p_pending_details: check.sanitized.pendingDetails,
        p_program_color_id: check.sanitized.programColorId,
      });
      if (error) {
        const classified = classifyPendingNoteError(error);
        return { success: false, data: null, code: classified.code, error: classified.message };
      }
      return { success: true, data: normalizeNoteRow(data), error: null };
    } catch (err) {
      const classified = classifyPendingNoteError(err);
      return { success: false, data: null, code: classified.code, error: classified.message };
    }
  }

  async function setNoteStatus(noteId, status) {
    if (!noteId) {
      return { success: false, data: null, error: 'Note ID is required.' };
    }
    const nextStatus = status === FABRIC_PENDING_NOTE_STATUS.COMPLETED
      ? FABRIC_PENDING_NOTE_STATUS.COMPLETED
      : status === FABRIC_PENDING_NOTE_STATUS.PENDING
        ? FABRIC_PENDING_NOTE_STATUS.PENDING
        : '';
    if (!nextStatus) {
      return { success: false, data: null, error: 'Status must be PENDING or COMPLETED.' };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, data: null, error: classifyPendingNoteError(err).message };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_set_fabric_pending_note_status', {
        p_note_id: noteId,
        p_status: nextStatus,
      });
      if (error) {
        const classified = classifyPendingNoteError(error);
        return { success: false, data: null, code: classified.code, error: classified.message };
      }
      return { success: true, data, error: null };
    } catch (err) {
      const classified = classifyPendingNoteError(err);
      return { success: false, data: null, code: classified.code, error: classified.message };
    }
  }

  async function deleteNote(noteId) {
    if (!noteId) {
      return { success: false, data: null, error: 'Note ID is required.' };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, data: null, error: classifyPendingNoteError(err).message };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_delete_fabric_pending_note', {
        p_note_id: noteId,
      });
      if (error) {
        const classified = classifyPendingNoteError(error);
        return { success: false, data: null, code: classified.code, error: classified.message };
      }
      return { success: true, data, error: null };
    } catch (err) {
      const classified = classifyPendingNoteError(err);
      return { success: false, data: null, code: classified.code, error: classified.message };
    }
  }

  return {
    listNotes,
    createNote,
    updateNote,
    setNoteStatus,
    deleteNote,
  };
}

const defaultFabricPendingNoteService = createFabricPendingNoteService();
export default defaultFabricPendingNoteService;
