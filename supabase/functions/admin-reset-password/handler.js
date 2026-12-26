// Pure JavaScript request handler for the `admin-reset-password` Supabase Edge Function.
// Kept dependency-injected so validation, authorization, CORS allowlist, password
// update, and password-free audit logging can be unit-tested in Node.js.
//
// SECURITY GUARANTEES:
// - Strict env-configured CORS allowlist (NO wildcard '*'; rejects unknown origins).
// - Verifies caller JWT via Supabase Auth (never trusts client-supplied user IDs).
// - Queries LIVE public.profiles (`role = 'ADMIN' AND is_active = true`).
// - OWNER and CUTTING_MASTER are strictly denied (403).
// - Updates password strictly server-side via auth.admin.updateUserById().
// - Never logs, returns, or stores plaintext passwords in audit_logs.
// - Writes immutable audit record to public.audit_logs on every reset.

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_PASSWORD_LENGTH = 8;
const MAX_REASON_LENGTH = 200;

const BASE_HEADERS = {
  'Content-Type': 'application/json',
  'Vary': 'Origin',
};

const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
const CORS_ALLOW_METHODS = 'POST, OPTIONS';

export function parseAllowedOrigins(rawValue) {
  if (Array.isArray(rawValue)) {
    return rawValue
      .map((item) => (typeof item === 'string' ? item.trim().replace(/\/+$/, '') : ''))
      .filter((origin) => origin && origin !== '*');
  }
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return [];
  }
  return rawValue
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((origin) => origin && origin !== '*');
}

function resolveCorsHeaders(request, allowedOrigins) {
  const rawOrigin = request.headers.get('Origin') || request.headers.get('origin') || '';
  const origin = rawOrigin.trim().replace(/\/+$/, '');

  if (!origin) {
    return { allowed: true, headers: {} };
  }

  if (allowedOrigins.includes(origin)) {
    return {
      allowed: true,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
        'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
        'Vary': 'Origin',
      },
    };
  }

  return { allowed: false, headers: {} };
}

function jsonResponse(status, body, corsHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...BASE_HEADERS,
      ...corsHeaders,
    },
  });
}

function extractBearerToken(request) {
  const header = request.headers.get('Authorization') || request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function validateResetPasswordPayload(payload) {
  const errors = {};
  const rawUserId = typeof payload?.userId === 'string' ? payload.userId.trim() : '';
  const rawPassword = typeof payload?.newPassword === 'string' ? payload.newPassword : '';
  const rawReason = typeof payload?.reason === 'string' ? payload.reason.trim() : '';

  if (!UUID_REGEX.test(rawUserId)) {
    errors.userId = 'A valid user ID is required.';
  }

  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    errors.newPassword = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  let sanitizedReason = rawReason || 'Admin reset user password';
  if (sanitizedReason.length > MAX_REASON_LENGTH) {
    errors.reason = `Reason must be ${MAX_REASON_LENGTH} characters or fewer.`;
  }

  // Never allow accidentally pasting the password inside the audit reason field.
  if (rawPassword.length >= MIN_PASSWORD_LENGTH && sanitizedReason.includes(rawPassword)) {
    errors.reason = 'Reason must not contain the password.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      userId: rawUserId,
      newPassword: rawPassword,
      reason: sanitizedReason,
    },
  };
}

/**
 * Creates the HTTP handler bound to server-side Supabase clients.
 * `adminClient` uses SUPABASE_SERVICE_ROLE_KEY strictly inside the Edge Function.
 * `authClient` uses the public anon key to verify the caller's Bearer JWT.
 * `allowedOrigins` MUST come from Edge Function env (`ALLOWED_ORIGINS`) — never '*'.
 */
export function createAdminResetPasswordHandler({
  authClient,
  adminClient,
  allowedOrigins = [],
  logger = console,
}) {
  const normalizedAllowlist = parseAllowedOrigins(allowedOrigins);

  return async function handleRequest(request) {
    // 0. Strict CORS allowlist enforcement
    const cors = resolveCorsHeaders(request, normalizedAllowlist);
    if (!cors.allowed) {
      return jsonResponse(403, {
        success: false,
        error: 'Origin not allowed.',
      });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: cors.headers,
      });
    }

    if (request.method !== 'POST') {
      return jsonResponse(
        405,
        {
          success: false,
          error: 'Method not allowed. Use POST.',
        },
        cors.headers
      );
    }

    // 1. Verify caller Bearer token via Supabase Auth
    const token = extractBearerToken(request);
    if (!token) {
      return jsonResponse(
        401,
        {
          success: false,
          error: 'Authentication required.',
        },
        cors.headers
      );
    }

    let callerUser = null;
    try {
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data?.user?.id) {
        return jsonResponse(
          401,
          {
            success: false,
            error: 'Invalid or expired authentication session.',
          },
          cors.headers
        );
      }
      callerUser = data.user;
    } catch {
      return jsonResponse(
        401,
        {
          success: false,
          error: 'Unable to verify authentication session.',
        },
        cors.headers
      );
    }

    // 2. Verify LIVE active ADMIN profile (never trust JWT claims alone)
    try {
      const { data: callerProfile, error: profileErr } = await adminClient
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', callerUser.id)
        .maybeSingle();

      if (profileErr) {
        logger.error('Failed to verify caller profile role.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to verify permissions.',
          },
          cors.headers
        );
      }

      if (!callerProfile || callerProfile.is_active !== true || callerProfile.role !== 'ADMIN') {
        return jsonResponse(
          403,
          {
            success: false,
            error: 'Only an active ADMIN can reset user passwords.',
          },
          cors.headers
        );
      }
    } catch {
      logger.error('Unexpected error checking caller profile.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to verify permissions.',
        },
        cors.headers
      );
    }

    // 3. Parse and validate body
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        400,
        {
          success: false,
          error: 'Invalid JSON request body.',
        },
        cors.headers
      );
    }

    const validation = validateResetPasswordPayload(body);
    if (!validation.valid) {
      return jsonResponse(
        400,
        {
          success: false,
          error: 'Validation failed.',
          fieldErrors: validation.errors,
        },
        cors.headers
      );
    }

    const { userId, newPassword, reason } = validation.sanitized;

    // 4. Verify target user profile exists
    let targetProfile = null;
    try {
      const { data, error } = await adminClient
        .from('profiles')
        .select('id, full_name, mobile_number, role, is_active')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        logger.error('Target profile lookup failed.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to verify target user profile.',
          },
          cors.headers
        );
      }

      if (!data) {
        return jsonResponse(
          404,
          {
            success: false,
            error: 'Target user profile not found.',
          },
          cors.headers
        );
      }

      targetProfile = data;
    } catch {
      logger.error('Unexpected error during target profile lookup.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to verify target user profile.',
        },
        cors.headers
      );
    }

    // 5. Reset password strictly server-side via Supabase Auth Admin API
    try {
      const { error: updateErr } = await adminClient.auth.admin.updateUserById(
        targetProfile.id,
        { password: newPassword }
      );

      if (updateErr) {
        logger.error('Auth Admin updateUserById failed.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to reset user password.',
          },
          cors.headers
        );
      }
    } catch {
      logger.error('Unexpected error resetting Auth user password.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to reset user password.',
        },
        cors.headers
      );
    }

    // 6. Write immutable, password-free audit record
    try {
      const { error: auditErr } = await adminClient
        .from('audit_logs')
        .insert({
          entity_type: 'profiles',
          entity_id: targetProfile.id,
          action: 'UPDATE',
          old_value: null,
          new_value: {
            password_reset: true,
            target_role: targetProfile.role,
          },
          reason,
          user_id: callerUser.id,
        });

      if (auditErr) {
        logger.error('Password reset audit log insert failed.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Password was updated, but audit logging failed. Please review security logs.',
          },
          cors.headers
        );
      }
    } catch {
      logger.error('Unexpected error writing password reset audit log.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Password was updated, but audit logging failed. Please review security logs.',
        },
        cors.headers
      );
    }

    return jsonResponse(
      200,
      {
        success: true,
        data: {
          id: targetProfile.id,
          full_name: targetProfile.full_name,
          role: targetProfile.role,
          password_reset: true,
        },
      },
      cors.headers
    );
  };
}
