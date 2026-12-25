import { createClient } from '@supabase/supabase-js';

let cachedClient = null;

function readEnv(env) {
  if (env) return env;
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return import.meta.env;
  }
  return {};
}

/**
 * Validates required public Supabase client environment variables.
 * Throws a clear error without logging or exposing credential values.
 */
export function validateSupabaseConfig(env) {
  const source = readEnv(env);
  const rawUrl = typeof source.VITE_SUPABASE_URL === 'string' ? source.VITE_SUPABASE_URL.trim() : '';
  const rawAnonKey = typeof source.VITE_SUPABASE_ANON_KEY === 'string' ? source.VITE_SUPABASE_ANON_KEY.trim() : '';

  const missing = [];
  if (!rawUrl) missing.push('VITE_SUPABASE_URL');
  if (!rawAnonKey) missing.push('VITE_SUPABASE_ANON_KEY');

  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase environment variable(s): ${missing.join(', ')}. ` +
      'Copy .env.example to .env and configure your project values.'
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(
      'Invalid VITE_SUPABASE_URL format. Expected a valid http:// or https:// Supabase project URL.'
    );
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error(
      'Invalid VITE_SUPABASE_URL protocol. Expected http:// or https://.'
    );
  }

  return {
    url: rawUrl,
    anonKey: rawAnonKey,
  };
}

/**
 * Returns true when both required Supabase public env variables are present and valid.
 */
export function isSupabaseConfigured(env) {
  try {
    validateSupabaseConfig(env);
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a Supabase client after validating the provided (or Vite) env config.
 * Uses only the public anon key; never use service_role credentials in frontend code.
 */
export function createSupabaseClient(env) {
  const { url, anonKey } = validateSupabaseConfig(env);
  return createClient(url, anonKey);
}

/**
 * Lazily returns the shared browser Supabase client instance.
 * Throws a descriptive configuration error if .env is not configured yet.
 */
export function getSupabaseClient() {
  if (!cachedClient) {
    cachedClient = createSupabaseClient();
  }
  return cachedClient;
}
