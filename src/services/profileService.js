import {
  createSupabaseClient,
  getSupabaseClient,
} from '../lib/supabaseClient.js';

export const ALLOWED_ROLES = Object.freeze([
  'ADMIN',
  'OWNER',
  'CUTTING_MASTER',
]);

export const PROFILE_SELECT_COLUMNS =
  'id, full_name, mobile_number, role, is_active';

export const PROFILE_STATUS = Object.freeze({
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  ACTIVE: 'ACTIVE',
  MISSING_PROFILE: 'MISSING_PROFILE',
  INACTIVE_PROFILE: 'INACTIVE_PROFILE',
  INVALID_ROLE: 'INVALID_ROLE',
  ERROR: 'ERROR',
});

export const PROFILE_ERROR_CODES = Object.freeze({
  CONFIG_ERROR: 'CONFIG_ERROR',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  NETWORK_ERROR: 'NETWORK_ERROR',
  MISSING_PROFILE: 'MISSING_PROFILE',
  INACTIVE_PROFILE: 'INACTIVE_PROFILE',
  INVALID_ROLE: 'INVALID_ROLE',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
});

export function isValidRole(role) {
  return typeof role === 'string' && ALLOWED_ROLES.includes(role);
}

/**
 * Classifies Supabase / fetch / configuration errors without leaking internals.
 */
export function classifyProfileError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const status = typeof err?.status === 'number' ? err.status : null;
  const message = typeof err?.message === 'string' ? err.message : '';
  const lower = message.toLowerCase();

  if (
    lower.includes('missing required supabase environment variable') ||
    lower.includes('invalid vite_supabase_url')
  ) {
    return {
      errorCode: PROFILE_ERROR_CODES.CONFIG_ERROR,
      message: 'Authentication service is not configured yet. Please check Supabase environment variables.',
    };
  }

  if (
    code === '42501' ||
    status === 401 ||
    status === 403 ||
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('not authorized')
  ) {
    return {
      errorCode: PROFILE_ERROR_CODES.PERMISSION_DENIED,
      message: 'You do not have permission to read this account profile.',
    };
  }

  if (
    err?.name === 'TypeError' ||
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound')
  ) {
    return {
      errorCode: PROFILE_ERROR_CODES.NETWORK_ERROR,
      message: 'Unable to load your account profile due to a network error. Please check your internet connection and retry.',
    };
  }

  return {
    errorCode: PROFILE_ERROR_CODES.UNKNOWN_ERROR,
    message: 'Unable to verify your account profile right now. Please retry.',
  };
}

/**
 * Validates a fetched profile record strictly against the authenticated user ID,
 * active flag, and allowed role enum values.
 */
export function evaluateProfileAccess(rawProfile, authenticatedUserId) {
  if (!rawProfile) {
    return {
      status: PROFILE_STATUS.MISSING_PROFILE,
      errorCode: PROFILE_ERROR_CODES.MISSING_PROFILE,
      message: 'Your login does not have an active factory profile yet. Please contact your Admin.',
      profile: null,
      role: null,
    };
  }

  if (!authenticatedUserId || rawProfile.id !== authenticatedUserId) {
    return {
      status: PROFILE_STATUS.ERROR,
      errorCode: PROFILE_ERROR_CODES.PERMISSION_DENIED,
      message: 'Profile ownership mismatch detected. Access denied.',
      profile: null,
      role: null,
    };
  }

  if (rawProfile.is_active !== true) {
    return {
      status: PROFILE_STATUS.INACTIVE_PROFILE,
      errorCode: PROFILE_ERROR_CODES.INACTIVE_PROFILE,
      message: 'Your account is inactive. Please contact your Admin to restore access.',
      profile: null,
      role: null,
    };
  }

  if (!isValidRole(rawProfile.role)) {
    return {
      status: PROFILE_STATUS.INVALID_ROLE,
      errorCode: PROFILE_ERROR_CODES.INVALID_ROLE,
      message: 'Your account role is not recognized. Please contact your Admin.',
      profile: null,
      role: null,
    };
  }

  const profile = {
    id: rawProfile.id,
    full_name: rawProfile.full_name ?? null,
    mobile_number: rawProfile.mobile_number ?? null,
    role: rawProfile.role,
    is_active: true,
  };

  return {
    status: PROFILE_STATUS.ACTIVE,
    errorCode: null,
    message: '',
    profile,
    role: profile.role,
  };
}

/**
 * Pure state resolver used by AuthGate so all access branches stay auditable and testable.
 */
export function resolveAuthGateView({
  configured,
  isSessionLoading,
  session,
  isProfileLoading,
  profileResult,
}) {
  if (!configured) return 'UNAUTHENTICATED';
  if (isSessionLoading) return 'LOADING_SESSION';
  if (!session || !session.user?.id) return 'UNAUTHENTICATED';
  if (isProfileLoading || !profileResult) return 'LOADING_PROFILE';
  return profileResult.status;
}

/**
 * Pure helper determining whether an auth state event should refresh the profile.
 * Avoids unnecessary refetches on silent TOKEN_REFRESHED events for the same user.
 */
export function shouldRefreshProfileOnAuthEvent(event, previousUserId, nextSession) {
  const nextUserId = nextSession?.user?.id ?? null;
  if (!nextUserId) return false;
  if (previousUserId !== nextUserId) return true;
  return event === 'SIGNED_IN' || event === 'USER_UPDATED';
}

/**
 * Builds the profile service bound to the authenticated Supabase client.
 * Never accepts a user-supplied profile ID; always uses the active session user ID.
 * Never uses service_role credentials; relies on Supabase RLS policies.
 */
export function createProfileService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function fetchCurrentUserProfile() {
    let supabase;
    try {
      supabase = resolveClient();
    } catch (err) {
      const classified = classifyProfileError(err);
      return {
        status: PROFILE_STATUS.ERROR,
        ...classified,
        profile: null,
        role: null,
      };
    }

    let sessionData;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        const classified = classifyProfileError(error);
        return {
          status: PROFILE_STATUS.ERROR,
          ...classified,
          profile: null,
          role: null,
        };
      }
      sessionData = data?.session ?? null;
    } catch (err) {
      const classified = classifyProfileError(err);
      return {
        status: PROFILE_STATUS.ERROR,
        ...classified,
        profile: null,
        role: null,
      };
    }

    const authenticatedUserId = sessionData?.user?.id ?? null;
    if (!authenticatedUserId) {
      return {
        status: PROFILE_STATUS.UNAUTHENTICATED,
        errorCode: null,
        message: '',
        profile: null,
        role: null,
      };
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_SELECT_COLUMNS)
        .eq('id', authenticatedUserId)
        .maybeSingle();

      if (error) {
        const classified = classifyProfileError(error);
        return {
          status: PROFILE_STATUS.ERROR,
          ...classified,
          profile: null,
          role: null,
        };
      }

      return evaluateProfileAccess(data, authenticatedUserId);
    } catch (err) {
      const classified = classifyProfileError(err);
      return {
        status: PROFILE_STATUS.ERROR,
        ...classified,
        profile: null,
        role: null,
      };
    }
  }

  return {
    fetchCurrentUserProfile,
  };
}

const defaultProfileService = createProfileService();

export const fetchCurrentUserProfile = defaultProfileService.fetchCurrentUserProfile;

export default defaultProfileService;
