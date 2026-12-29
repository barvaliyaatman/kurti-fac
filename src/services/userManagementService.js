import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const ADMIN_CREATE_USER_FUNCTION = 'admin-create-user';
export const ADMIN_RESET_PASSWORD_FUNCTION = 'admin-reset-password';
export const MANAGEABLE_ROLES = Object.freeze(['ADMIN', 'OWNER', 'CUTTING_MASTER']);
export const CREATABLE_ROLES = Object.freeze(['OWNER', 'CUTTING_MASTER']);
const E164_MOBILE_REGEX = /^\+[1-9][0-9]{7,14}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_PASSWORD_LENGTH = 8;

export function getRoleLabel(role) {
  if (role === 'ADMIN') return 'Admin';
  if (role === 'OWNER') return 'Owner';
  if (role === 'CUTTING_MASTER') return 'Cutting Master';
  return role || 'Unknown';
}

export function validateCreateUserInput({
  fullName = '',
  mobileNumber = '',
  password = '',
  role = 'OWNER',
} = {}) {
  const errors = {};
  const name = String(fullName || '').trim();
  const mobile = String(mobileNumber || '').replace(/[\s\-()]/g, '');
  const pass = String(password || '');

  if (!name || name.length < 2) errors.fullName = 'Full name must be at least 2 characters.';
  else if (name.length > 120) errors.fullName = 'Full name must be 120 characters or fewer.';

  if (!E164_MOBILE_REGEX.test(mobile)) {
    errors.mobileNumber = 'Enter mobile number in E.164 format (e.g., +919876543210).';
  }
  if (pass.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (!CREATABLE_ROLES.includes(role)) {
    errors.role = 'Only Owner or Cutting Master accounts can be created here.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: Object.keys(errors).length === 0
      ? { fullName: name, mobileNumber: mobile, password: pass, role }
      : null,
  };
}

export function validateResetPasswordInput({ userId = '', newPassword = '', reason = '' } = {}) {
  const errors = {};
  const pass = String(newPassword || '');
  const trimmedReason = String(reason || '').trim();

  if (!UUID_REGEX.test(String(userId || '').trim())) errors.userId = 'A valid user ID is required.';
  if (pass.length < MIN_PASSWORD_LENGTH) {
    errors.newPassword = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (trimmedReason.length > 200) {
    errors.reason = 'Reason must be 200 characters or fewer.';
  }
  if (pass.length >= MIN_PASSWORD_LENGTH && trimmedReason.includes(pass)) {
    errors.reason = 'Reason must not contain the password.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: Object.keys(errors).length === 0
      ? { userId, newPassword: pass, reason: trimmedReason || 'Admin reset user password' }
      : null,
  };
}

export function filterUsers(users = [], { search = '', role = 'ALL', status = 'ALL' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return (users || []).filter((u) => {
    if (!u) return false;
    if (role !== 'ALL' && u.role !== role) return false;
    if (status === 'ACTIVE' && u.is_active !== true) return false;
    if (status === 'INACTIVE' && u.is_active !== false) return false;
    if (!q) return true;
    return `${u.full_name || ''} ${u.mobile_number || ''} ${getRoleLabel(u.role)}`.toLowerCase().includes(q);
  });
}

function classifyUserError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = typeof err?.message === 'string' ? err.message : '';
  const lower = message.toLowerCase();

  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return 'Only an active Admin can manage users.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Unable to reach Supabase right now. Check your internet connection and retry.';
  }
  return message || 'Unable to complete the user management operation right now.';
}

async function parseFunctionResponse(result, fallbackMessage) {
  if (result?.error) {
    let message = result.error.message || fallbackMessage;
    let fieldErrors = {};
    try {
      const ctx = result.error.context;
      if (ctx && typeof ctx.json === 'function') {
        const body = await ctx.json();
        if (body?.error) message = body.error;
        if (body?.fieldErrors) fieldErrors = body.fieldErrors;
      }
    } catch {
      // Keep original error message
    }
    return { success: false, error: message, fieldErrors, data: null };
  }

  const payload = result?.data;
  if (payload && payload.success === false) {
    return {
      success: false,
      error: payload.error || fallbackMessage,
      fieldErrors: payload.fieldErrors || {},
      data: null,
    };
  }

  return {
    success: true,
    error: null,
    fieldErrors: {},
    data: payload?.data ?? payload ?? null,
  };
}

export function createUserManagementService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listUsers() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: classifyUserError(err) };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, mobile_number, role, is_active, created_at, updated_at')
        .order('created_at', { ascending: true });

      if (error) return { data: [], error: classifyUserError(error) };
      return { data: Array.isArray(data) ? data : [], error: null };
    } catch (err) {
      return { data: [], error: classifyUserError(err) };
    }
  }

  async function createUser(input = {}) {
    const validation = validateCreateUserInput(input);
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
      return { success: false, fieldErrors: {}, error: classifyUserError(err), data: null };
    }

    try {
      const result = await supabase.functions.invoke(ADMIN_CREATE_USER_FUNCTION, {
        body: validation.sanitized,
      });
      return parseFunctionResponse(result, 'Unable to create user account.');
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyUserError(err), data: null };
    }
  }

  async function updateUserName({ userId, fullName } = {}) {
    const name = String(fullName || '').trim();
    if (!userId) return { success: false, error: 'User ID is required.', data: null };
    if (name.length < 2 || name.length > 120) {
      return { success: false, error: 'Full name must be between 2 and 120 characters.', data: null };
    }

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyUserError(err), data: null };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({ full_name: name })
        .eq('id', userId)
        .select('id, full_name, mobile_number, role, is_active, created_at, updated_at')
        .maybeSingle();

      if (error) return { success: false, error: classifyUserError(error), data: null };
      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyUserError(err), data: null };
    }
  }

  async function updateUserAccess({ userId, role = null, isActive = null, reason = '' } = {}) {
    if (!userId) return { success: false, error: 'User ID is required.', data: null };

    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { success: false, error: classifyUserError(err), data: null };
    }

    try {
      const { data, error } = await supabase.rpc('rpc_admin_update_profile_access', {
        p_user_id: userId,
        p_role: role,
        p_is_active: isActive,
        p_reason: reason ? String(reason).trim() : null,
      });

      if (error) {
        const lower = String(error?.message || '').toLowerCase();
        if (error?.code === 'PGRST202' || lower.includes('rpc_admin_update_profile_access')) {
          return {
            success: false,
            code: 'SERVER_ENDPOINT_REQUIRED',
            error:
              'Changing role or active status is protected by the database trigger (trg_profiles_guard_sensitive) and requires a dedicated Admin server endpoint or RPC migration. Full name updates and password resets work directly.',
            data: null,
          };
        }
        return { success: false, error: classifyUserError(error), data: null };
      }

      return { success: true, error: null, data };
    } catch (err) {
      return { success: false, error: classifyUserError(err), data: null };
    }
  }

  async function resetUserPassword(input = {}) {
    const validation = validateResetPasswordInput(input);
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
      return { success: false, fieldErrors: {}, error: classifyUserError(err), data: null };
    }

    try {
      const result = await supabase.functions.invoke(ADMIN_RESET_PASSWORD_FUNCTION, {
        body: validation.sanitized,
      });
      return parseFunctionResponse(result, 'Unable to reset user password.');
    } catch (err) {
      return { success: false, fieldErrors: {}, error: classifyUserError(err), data: null };
    }
  }

function classifyUserErrorCode(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const lower = String(err?.message || '').toLowerCase();
  if (lower.includes('missing required supabase environment variable') || lower.includes('invalid vite_supabase_url')) {
    return 'CONFIG_ERROR';
  }
  if (code === '42501' || lower.includes('permission denied') || lower.includes('only an active admin')) {
    return 'PERMISSION_DENIED';
  }
  if (err?.name === 'TypeError' || lower.includes('failed to fetch') || lower.includes('network')) {
    return 'NETWORK_ERROR';
  }
  return code || 'UNKNOWN_ERROR';
}

  async function listUserProfiles() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return { data: [], error: { errorCode: classifyUserErrorCode(err), message: classifyUserError(err) } };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, mobile_number, role, is_active, created_at, updated_at')
        .order('created_at', { ascending: true });

      if (error) {
        return { data: [], error: { errorCode: classifyUserErrorCode(error), message: classifyUserError(error) } };
      }
      return { data: Array.isArray(data) ? data : [], error: null };
    } catch (err) {
      return { data: [], error: { errorCode: classifyUserErrorCode(err), message: classifyUserError(err) } };
    }
  }

  return {
    listUsers,
    listUserProfiles,
    createUser,
    createUserAccount: createUser,
    updateUserName,
    updateUserAccess,
    resetUserPassword,
  };
}

const defaultUserManagementService = createUserManagementService();

export const listUsers = defaultUserManagementService.listUsers;
export const createUser = defaultUserManagementService.createUser;
export const updateUserName = defaultUserManagementService.updateUserName;
export const updateUserAccess = defaultUserManagementService.updateUserAccess;
export const resetUserPassword = defaultUserManagementService.resetUserPassword;

export default defaultUserManagementService;
