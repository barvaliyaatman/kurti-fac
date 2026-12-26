import {
  createSupabaseClient,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../lib/supabaseClient.js';

const E164_MOBILE_REGEX = /^\+[1-9][0-9]{7,14}$/;
const OTP_CODE_REGEX = /^[0-9]{4,8}$/;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Strips formatting characters from a mobile number and validates E.164 format.
 * Does not invent a default country code.
 */
export function normalizeMobileNumber(rawMobile) {
  if (typeof rawMobile !== 'string') {
    throw new Error('Mobile number is required in E.164 format (e.g., +919876543210).');
  }

  const cleaned = rawMobile.replace(/[\s\-()]/g, '');
  if (!E164_MOBILE_REGEX.test(cleaned)) {
    throw new Error('Enter a valid mobile number in E.164 format including country code (e.g., +919876543210).');
  }

  return cleaned;
}

/**
 * Validates a numeric SMS OTP code.
 */
export function normalizeOtpCode(rawOtp) {
  const cleaned = typeof rawOtp === 'string' ? rawOtp.replace(/\s+/g, '') : '';
  if (!OTP_CODE_REGEX.test(cleaned)) {
    throw new Error('Enter a valid numeric OTP code (4 to 8 digits).');
  }
  return cleaned;
}

/**
 * Checks whether the public Supabase env variables required for Auth are configured.
 */
export function isAuthConfigured(env) {
  return isSupabaseConfigured(env);
}

/**
 * Builds a reusable Supabase authentication service.
 * Pass `client` (or `env`) in tests; defaults to the shared browser client.
 *
 * Scope:
 * - Normal sign-in: mobile number + password only.
 * - Password reset: mobile OTP verification (with shouldCreateUser: false).
 * - Public registration/sign-up is intentionally NOT implemented.
 * - Never stores passwords manually and never uses service_role credentials.
 */
export function createAuthService({ client = null, env = null } = {}) {
  function resolveClient() {
    if (client) return client;
    if (env) return createSupabaseClient(env);
    return getSupabaseClient();
  }

  async function signInWithMobilePassword({ mobileNumber, password } = {}) {
    const phone = normalizeMobileNumber(mobileNumber);

    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('Password is required.');
    }

    const supabase = resolveClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      phone,
      password,
    });

    if (error) {
      throw new Error(error.message || 'Unable to sign in with mobile number and password.');
    }

    return {
      session: data?.session ?? null,
      user: data?.user ?? null,
    };
  }

  /**
   * Sends a password-reset OTP via SMS.
   * CRITICAL: `shouldCreateUser: false` guarantees unknown numbers can never
   * self-register an account during password reset.
   */
  async function requestPasswordResetOtp({ mobileNumber } = {}) {
    const phone = normalizeMobileNumber(mobileNumber);
    const supabase = resolveClient();

    const { error } = await supabase.auth.signInWithOtp({
      phone,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) {
      throw new Error(
        error.message || 'Unable to send OTP. Ensure SMS/OTP provider is configured.'
      );
    }

    return { phone };
  }

  /**
   * Verifies the SMS OTP code with Supabase Auth (establishes a recovery session).
   */
  async function verifyPasswordResetOtp({ mobileNumber, otpCode } = {}) {
    const phone = normalizeMobileNumber(mobileNumber);
    const token = normalizeOtpCode(otpCode);
    const supabase = resolveClient();

    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token,
      type: 'sms',
    });

    if (error) {
      throw new Error(error.message || 'Invalid or expired OTP code.');
    }

    if (!data?.session) {
      throw new Error('OTP verification did not return a valid session.');
    }

    return {
      session: data.session,
      user: data.user ?? null,
    };
  }

  /**
   * Updates the currently verified user's password in Supabase Auth.
   */
  async function updatePassword({ newPassword } = {}) {
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    }

    const supabase = resolveClient();
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      throw new Error(error.message || 'Unable to update password.');
    }

    return {
      user: data?.user ?? null,
    };
  }

  async function signOut() {
    const supabase = resolveClient();
    const { error } = await supabase.auth.signOut();

    if (error) {
      throw new Error(error.message || 'Unable to sign out.');
    }
  }

  async function getCurrentSession() {
    const supabase = resolveClient();
    const { data, error } = await supabase.auth.getSession();

    if (error) {
      throw new Error(error.message || 'Unable to retrieve the current session.');
    }

    const session = data?.session ?? null;
    return {
      session,
      user: session?.user ?? null,
    };
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== 'function') {
      throw new Error('Auth state change listener requires a callback function.');
    }

    const supabase = resolveClient();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      callback(event, session ?? null);
    });

    const subscription = data?.subscription;
    return () => {
      if (subscription && typeof subscription.unsubscribe === 'function') {
        subscription.unsubscribe();
      }
    };
  }

  return {
    signInWithMobilePassword,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    updatePassword,
    signOut,
    getCurrentSession,
    onAuthStateChange,
  };
}

const defaultAuthService = createAuthService();

export const signInWithMobilePassword = defaultAuthService.signInWithMobilePassword;
export const requestPasswordResetOtp = defaultAuthService.requestPasswordResetOtp;
export const verifyPasswordResetOtp = defaultAuthService.verifyPasswordResetOtp;
export const updatePassword = defaultAuthService.updatePassword;
export const signOut = defaultAuthService.signOut;
export const getCurrentSession = defaultAuthService.getCurrentSession;
export const onAuthStateChange = defaultAuthService.onAuthStateChange;

export default defaultAuthService;
