// Supabase Edge Function entrypoint (NOT deployed yet — awaiting user approval).
// Pure JavaScript (Deno natively executes .js).
//
// Required server-side Edge Function secrets:
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SUPABASE_SERVICE_ROLE_KEY   (SERVER-SIDE ONLY — never expose in frontend VITE_*)
//   - ALLOWED_ORIGINS             (comma-separated exact origins, NO wildcard '*')
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAdminResetPasswordHandler, parseAllowedOrigins } from './handler.js';

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const allowedOrigins = parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS') || '');

const authClient = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const handleRequest = createAdminResetPasswordHandler({
  authClient,
  adminClient,
  allowedOrigins,
});

Deno.serve(handleRequest);
