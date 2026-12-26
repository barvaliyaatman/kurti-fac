import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';
import { normalizeMobileNumber } from './authService.js';
import { classifyProfileError } from './profileService.js';

// Client-creatable roles ONLY. ADMIN creation is strictly disallowed.
export const CREATABLE_ROLES = Object.freeze(['OWNER', 'CUTTING_MASTER']);

export const USER_LIST_SELECT_COLUMNS =
  'id, full_name, mobile_number, role, is_active, created_at';

export const ADMIN_CREATE_USER_FUNCTION = 'admin-create-user';
export const ADMIN_RESET_PASSWORD_FUNCTION = 'admin-reset-password';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_FULL_NAME_LENGTH = 2;
const MAX_FULL_NAME_LENGTH = 120;
const MIN_PASSWORD_LENGTH = 8;
const MAX_REASON_LENGTH = 200;

/**
 * Validates Admin password reset input before calling the protected Edge Function.
 * Never logs or persists passwords.
 */
export function validateResetPasswordInput({
  userId,
  newPassword,
  reason = '',
} = {}) {
  const errors = {};
  const trimmedId = typeof userId === 'string' ? userId.trim() : '';
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

  if (!UUID_REGEX.test(trimmedId)) {
    errors.userId = 'A valid user must be selected.';
  }

  if (typeof newPassword !== 'string' || newPassword.length === 0) {
    errors.newPassword = 'New password is required.';
  } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
    errors.newPassword = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (trimmedReason.length > MAX_REASON_LENGTH) {
    errors.reason = `Reason must be ${MAX_REASON_LENGTH} characters or fewer.`;
  } else if (
    typeof newPassword === 'string' &&
    newPassword.length >= MIN_PASSWORD_LENGTH &&
    trimmedReason.includes(newPassword)
  ) {
    errors.reason = 'Reason must not contain the password.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      userId: trimmedId,
      newPassword,
      ...(trimmedReason ? { reason: trimmedReason } : {}),
    },
  };
}

/**
 * Validates Admin user creation input before calling the trusted Edge Function.
 * Never logs or persists passwords. Strictly blocks ADMIN role creation.
 */
export function validateCreateUserInput({
  fullName,
  mobileNumber,
  password,
  role,
} = {}) {
  const errors = {};
  const trimmedName = typeof fullName === 'string' ? fullName.trim() : '';

  if (!trimmedName) {
    errors.fullName = 'Full name is required.';
  } else if (trimmedName.length < MIN_FULL_NAME_LENGTH) {
    errors.fullName = `Full name must be at least ${MIN_FULL_NAME_LENGTH} characters.`;
  } else if (trimmedName.length > MAX_FULL_NAME_LENGTH) {
    errors.fullName = `Full name must be ${MAX_FULL_NAME_LENGTH} characters or fewer.`;
  }

  let normalizedPhone = '';
  if (!mobileNumber || typeof mobileNumber !== 'string' || !mobileNumber.trim()) {
    errors.mobileNumber = 'Mobile number is required.';
  } else {
    try {
      normalizedPhone = normalizeMobileNumber(mobileNumber);
    } catch (err) {
      errors.mobileNumber = err.message;
    }
  }

  if (typeof password !== 'string' || password.length === 0) {
    errors.password = 'Password is required.';
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (typeof role !== 'string' || !CREATABLE_ROLES.includes(role)) {
    errors.role = 'Role must be OWNER or CUTTING_MASTER. ADMIN accounts cannot be created here.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      fullName: trimmedName,
      mobileNumber: normalizedPhone,
      password,
      role,
    },
  };
}

/**
 * Builds the frontend user management service.
 * - Uses only the authenticated anon-key Supabase client (NEVER service_role).
 * - Profile listing relies strictly on Supabase RLS (`ADMIN` sees all rows).
 * - Account creation delegates to the trusted `admin-create-user` Edge Function.
 * - Activation/deactivation and role updates are intentionally not implemented yet.
 */
export function createUserManagementService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function listUserProfiles() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      return {
        data: [],
        error: classifyProfileError(err),
      };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(USER_LIST_SELECT_COLUMNS)
        .order('created_at', { ascending: true });

      if (error) {
        return {
          data: [],
          error: classifyProfileError(error),
        };
      }

      const profiles = (data || []).map((row) => ({
        id: row.id,
        full_name: row.full_name ?? '',
        mobile_number: row.mobile_number ?? '',
        role: row.role,
        is_active: row.is_active === true,
        created_at: row.created_at ?? null,
      }));

      return { data: profiles, error: null };
    } catch (err) {
      return {
        data: [],
        error: classifyProfileError(err),
      };
    }
  }

  async function createUserAccount(input) {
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
      return {
        success: false,
        fieldErrors: {},
        error: classifyProfileError(err).message,
        data: null,
      };
    }

    try {
      const { data, error } = await supabase.functions.invoke(
        ADMIN_CREATE_USER_FUNCTION,
        {
          body: validation.sanitized,
        }
      );

      if (error) {
        return {
          success: false,
          fieldErrors: {},
          error:
            error.message ||
            'Unable to create user account. Confirm the admin-create-user Edge Function is deployed.',
          data: null,
        };
      }

      if (!data?.success || !data?.data) {
        return {
          success: false,
          fieldErrors: data?.fieldErrors || {},
          error: data?.error || 'Unable to create user account.',
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: data.data,
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProfileError(err).message,
        data: null,
      };
    }
  }

  async function resetUserPassword(input) {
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
      return {
        success: false,
        fieldErrors: {},
        error: classifyProfileError(err).message,
        data: null,
      };
    }

    try {
      const { data, error } = await supabase.functions.invoke(
        ADMIN_RESET_PASSWORD_FUNCTION,
        {
          body: validation.sanitized,
        }
      );

      if (error) {
        return {
          success: false,
          fieldErrors: {},
          error:
            error.message ||
            'Unable to reset password. Confirm the admin-reset-password Edge Function is deployed.',
          data: null,
        };
      }

      if (!data?.success || !data?.data) {
        return {
          success: false,
          fieldErrors: data?.fieldErrors || {},
          error: data?.error || 'Unable to reset user password.',
          data: null,
        };
      }

      return {
        success: true,
        fieldErrors: {},
        error: null,
        data: data.data,
      };
    } catch (err) {
      return {
        success: false,
        fieldErrors: {},
        error: classifyProfileError(err).message,
        data: null,
      };
    }
  }

  return {
    listUserProfiles,
    createUserAccount,
    resetUserPassword,
  };
}

const defaultUserManagementService = createUserManagementService();

export const listUserProfiles = defaultUserManagementService.listUserProfiles;
export const createUserAccount = defaultUserManagementService.createUserAccount;
export const resetUserPassword = defaultUserManagementService.resetUserPassword;

export default defaultUserManagementService;
