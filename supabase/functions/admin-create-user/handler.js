// Pure JavaScript request handler for the `admin-create-user` Supabase Edge Function.
// Kept dependency-injected so validation, authorization, CORS allowlist, atomic
// RPC delegation, and orphan-cleanup compensation can be unit-tested in Node.js.
//
// SECURITY GUARANTEES:
// - Strict env-configured CORS allowlist (NO wildcard '*'; rejects unknown origins).
// - Verifies caller JWT via Supabase Auth (never trusts client-supplied user IDs).
// - Queries LIVE public.profiles (`role = 'ADMIN' AND is_active = true`).
// - Strictly allows ONLY `OWNER` and `CUTTING_MASTER` creation (blocks `ADMIN`).
// - Creates profile + immutable audit log ATOMICALLY via server-only PostgreSQL
//   RPC `rpc_admin_create_profile_with_audit` (callable only by service_role).
// - Never returns success if profile or audit creation fails.
// - Compensates (deletes newly created Auth user) if the DB RPC fails.
// - Never logs or returns passwords.

const CREATABLE_ROLES = Object.freeze(['OWNER', 'CUTTING_MASTER']);
const E164_MOBILE_REGEX = /^\+[1-9][0-9]{7,14}$/;
const MIN_FULL_NAME_LENGTH = 2;
const MAX_FULL_NAME_LENGTH = 120;
const MIN_PASSWORD_LENGTH = 8;

const BASE_HEADERS = {
  'Content-Type': 'application/json',
  'Vary': 'Origin',
};

const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';
const CORS_ALLOW_METHODS = 'POST, OPTIONS';

/**
 * Parses comma-separated ALLOWED_ORIGINS env value into normalized origin strings.
 * Intentionally ignores wildcard '*' and empty entries (fail closed).
 */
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

  // Non-browser / server-to-server request without Origin header: no CORS header echoed.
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

  // Unknown origin: fail closed with NO Access-Control-Allow-Origin header.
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

export function validateCreateUserPayload(payload) {
  const errors = {};
  const rawName = typeof payload?.fullName === 'string' ? payload.fullName.trim() : '';
  const rawMobile = typeof payload?.mobileNumber === 'string'
    ? payload.mobileNumber.replace(/[\s\-()]/g, '')
    : '';
  const rawPassword = typeof payload?.password === 'string' ? payload.password : '';
  const rawRole = typeof payload?.role === 'string' ? payload.role : '';

  if (!rawName) {
    errors.fullName = 'Full name is required.';
  } else if (rawName.length < MIN_FULL_NAME_LENGTH || rawName.length > MAX_FULL_NAME_LENGTH) {
    errors.fullName = `Full name must be between ${MIN_FULL_NAME_LENGTH} and ${MAX_FULL_NAME_LENGTH} characters.`;
  }

  if (!E164_MOBILE_REGEX.test(rawMobile)) {
    errors.mobileNumber = 'Mobile number must be in E.164 format (e.g., +919876543210).';
  }

  if (rawPassword.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (!CREATABLE_ROLES.includes(rawRole)) {
    errors.role = 'Role must be OWNER or CUTTING_MASTER. ADMIN creation is not allowed.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors, sanitized: null };
  }

  return {
    valid: true,
    errors: {},
    sanitized: {
      fullName: rawName,
      mobileNumber: rawMobile,
      password: rawPassword,
      role: rawRole,
    },
  };
}

function extractBearerToken(request) {
  const header = request.headers.get('Authorization') || request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function isDuplicateError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '23505' ||
    msg.includes('already exists') ||
    msg.includes('already registered') ||
    msg.includes('duplicate')
  );
}

/**
 * Creates the HTTP handler bound to server-side Supabase clients.
 * `adminClient` uses SUPABASE_SERVICE_ROLE_KEY strictly inside the Edge Function.
 * `authClient` uses the public anon key to verify the caller's Bearer JWT.
 * `allowedOrigins` MUST come from Edge Function env (`ALLOWED_ORIGINS`) — never '*'.
 */
export function createAdminCreateUserHandler({
  authClient,
  adminClient,
  allowedOrigins = [],
  logger = console,
}) {
  const normalizedAllowlist = parseAllowedOrigins(allowedOrigins);

  return async function handleRequest(request) {
    // 0. Strict CORS allowlist enforcement (runs before OPTIONS and POST)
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
            error: 'Only an active ADMIN can create user accounts.',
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

    // 3. Parse and validate request body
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

    const validation = validateCreateUserPayload(body);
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

    const { fullName, mobileNumber, password, role } = validation.sanitized;

    // 4. Pre-check duplicate mobile number in public.profiles
    try {
      const { data: existingProfile, error: lookupErr } = await adminClient
        .from('profiles')
        .select('id')
        .eq('mobile_number', mobileNumber)
        .maybeSingle();

      if (lookupErr) {
        logger.error('Duplicate mobile lookup failed.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to validate mobile number uniqueness.',
          },
          cors.headers
        );
      }

      if (existingProfile) {
        return jsonResponse(
          409,
          {
            success: false,
            error: 'A user profile with this mobile number already exists.',
          },
          cors.headers
        );
      }
    } catch {
      logger.error('Unexpected error during duplicate mobile lookup.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to validate mobile number uniqueness.',
        },
        cors.headers
      );
    }

    // 5. Create Auth user via Supabase Auth Admin API (server-side only)
    let createdUserId = null;
    try {
      const { data: authData, error: createAuthErr } = await adminClient.auth.admin.createUser({
        phone: mobileNumber,
        password,
        phone_confirm: true,
        user_metadata: { full_name: fullName },
      });

      if (createAuthErr) {
        if (isDuplicateError(createAuthErr)) {
          return jsonResponse(
            409,
            {
              success: false,
              error: 'An account with this mobile number already exists.',
            },
            cors.headers
          );
        }
        logger.error('Auth Admin createUser failed.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to create authentication account.',
          },
          cors.headers
        );
      }

      createdUserId = authData?.user?.id ?? null;
      if (!createdUserId) {
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Authentication account creation returned no user ID.',
          },
          cors.headers
        );
      }
    } catch {
      logger.error('Unexpected error creating Auth user.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to create authentication account.',
        },
        cors.headers
      );
    }

    // 6. Atomically insert public.profiles + public.audit_logs via server-only RPC.
    //    If EITHER insert fails, PostgreSQL rolls back BOTH, and we compensate
    //    by deleting the newly created Auth user. Never return success otherwise.
    try {
      const { data: createdProfile, error: rpcErr } = await adminClient.rpc(
        'rpc_admin_create_profile_with_audit',
        {
          p_user_id: createdUserId,
          p_mobile_number: mobileNumber,
          p_full_name: fullName,
          p_role: role,
          p_created_by: callerUser.id,
        }
      );

      if (rpcErr || !createdProfile?.id) {
        await safeDeleteAuthUser(adminClient, createdUserId, logger);
        if (isDuplicateError(rpcErr)) {
          return jsonResponse(
            409,
            {
              success: false,
              error: 'A profile with this mobile number already exists.',
            },
            cors.headers
          );
        }
        logger.error('Atomic profile+audit RPC failed; Auth user rolled back.');
        return jsonResponse(
          500,
          {
            success: false,
            error: 'Unable to create user profile and audit record.',
          },
          cors.headers
        );
      }

      return jsonResponse(
        201,
        {
          success: true,
          data: createdProfile,
        },
        cors.headers
      );
    } catch {
      await safeDeleteAuthUser(adminClient, createdUserId, logger);
      logger.error('Unexpected RPC failure; Auth user rolled back.');
      return jsonResponse(
        500,
        {
          success: false,
          error: 'Unable to create user profile and audit record.',
        },
        cors.headers
      );
    }
  };
}

async function safeDeleteAuthUser(adminClient, userId, logger) {
  try {
    await adminClient.auth.admin.deleteUser(userId);
  } catch {
    logger.error('Compensation deleteUser failed — manual cleanup may be required.');
  }
}
