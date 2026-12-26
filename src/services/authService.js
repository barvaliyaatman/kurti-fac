import {
  createSupabaseClient,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../lib/supabaseClient.js';

const E164_MOBILE_REGEX = /^\+[1-9][0-9]{7,14}$/;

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
 * Checks whether the public Supabase env variables required for Auth are configured.
 */
export function isAuthConfigured(env) {
  return isSupabaseConfigured(env);
}

/**
 * Builds a reusable Supabase authentication service.
 * Pass `client` (or `env`) in tests; defaults to the shared browser client.
 *
 * Authentication policy (FINAL — NO OTP EVER):
 * - Sign-in: mobile number + password ONLY via signInWithPassword({ phone, password }).
 * - Public registration / sign-up is strictly disabled.
 * - Password reset is ADMIN-only via protected server-side Edge Function.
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
    signOut,
    getCurrentSession,
    onAuthStateChange,
  };
}

const defaultAuthService = createAuthService();

export const signInWithMobilePassword = defaultAuthService.signInWithMobilePassword;
export const signOut = defaultAuthService.signOut;
export const getCurrentSession = defaultAuthService.getCurrentSession;
export const onAuthStateChange = defaultAuthService.onAuthStateChange;

export default defaultAuthService;
