import { createClient } from '@supabase/supabase-js';

let cachedClient = null;

function normalizeEnvValue(raw) {
  if (typeof raw !== 'string') return '';
  let val = raw.trim();
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

/**
 * Uses direct static references to import.meta.env.VITE_* so Vite always
 * inlines Vercel/production environment variables at build time.
 */
function readEnv(env) {
  if (env) return env;
  return {
    VITE_SUPABASE_URL:
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_SUPABASE_URL
        : undefined,
    VITE_SUPABASE_ANON_KEY:
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_SUPABASE_ANON_KEY
        : undefined,
  };
}

/**
 * Validates required public Supabase client environment variables.
 * Throws a clear error without logging or exposing credential values.
 */
export function validateSupabaseConfig(env) {
  const source = readEnv(env);
  const rawUrl = normalizeEnvValue(source.VITE_SUPABASE_URL);
  const rawAnonKey = normalizeEnvValue(source.VITE_SUPABASE_ANON_KEY);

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
 * Throws a descriptive configuration error if env variables are not configured yet.
 */
export function getSupabaseClient() {
  if (!cachedClient) {
    cachedClient = createSupabaseClient();
  }
  return cachedClient;
}
