import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createAuthService,
  normalizeMobileNumber,
} from '../src/services/authService.js';
import {
  ADMIN_RESET_PASSWORD_FUNCTION,
  createUserManagementService,
  validateResetPasswordInput,
} from '../src/services/userManagementService.js';
import {
  createAdminResetPasswordHandler,
  validateResetPasswordPayload,
} from '../supabase/functions/admin-reset-password/handler.js';

console.log('Running No-OTP Auth & Admin-Controlled Password Reset tests...\n');

// 1. Mobile + password login works & validates E.164 (no OTP / no signup methods)
{
  let received = null;
  const mockClient = {
    auth: {
      signInWithPassword: async (args) => {
        received = args;
        return { data: { session: { access_token: 'tok' }, user: { id: 'u1' } }, error: null };
      },
    },
  };
  const svc = createAuthService({ client: mockClient });
  const res = await svc.signInWithMobilePassword({
    mobileNumber: '+91 98765-43210',
    password: 'StrongPassword123',
  });
  assert.equal(res.user.id, 'u1');
  assert.deepEqual(received, {
    phone: '+919876543210',
    password: 'StrongPassword123',
  });
  assert.equal(normalizeMobileNumber('+91 (98765) 43210'), '+919876543210');

  // Verify NO OTP or public signup methods exist on authService
  assert.equal('requestPasswordResetOtp' in svc, false);
  assert.equal('verifyPasswordResetOtp' in svc, false);
  assert.equal('updatePassword' in svc, false);
  assert.equal('signUp' in svc, false);

  // Missing config handled safely
  const unconfigured = createAuthService({ env: {} });
  let threw = false;
  try {
    await unconfigured.signInWithMobilePassword({
      mobileNumber: '+919876543210',
      password: 'StrongPassword123',
    });
  } catch (e) {
    threw = e.message.includes('VITE_SUPABASE_URL');
  }
  assert.equal(threw, true);
  console.log('PASS 1: Mobile + password signInWithPassword works; zero OTP/signup methods exposed');
}

// 2. UI/source check: ForgotPasswordScreen removed & LoginScreen shows Gujarati Admin message
{
  assert.equal(fs.existsSync('src/features/auth/ForgotPasswordScreen.jsx'), false);
  const loginSrc = fs.readFileSync('src/features/auth/LoginScreen.jsx', 'utf8');
  assert.ok(loginSrc.includes('Password reset માટે Admin નો સંપર્ક કરો.'));
  assert.ok(!/ForgotPassword|signInWithOtp|verifyOtp|\bOTP\b/i.test(loginSrc));

  const authGateSrc = fs.readFileSync('src/features/auth/AuthGate.jsx', 'utf8');
  assert.ok(!/ForgotPassword|\bOTP\b/i.test(authGateSrc));

  const authSvcSrc = fs.readFileSync('src/services/authService.js', 'utf8');
  assert.ok(!/signInWithOtp|verifyOtp|signUp\s*\(/i.test(authSvcSrc));
  console.log('PASS 2: UI/source completely free of OTP/passwordless flows; LoginScreen message verified');
}

// 3. Frontend validation & service invocation for Admin password reset
{
  const targetId = '22222222-2222-4222-8222-222222222222';
  assert.equal(validateResetPasswordInput({ userId: 'not-a-uuid', newPassword: 'StrongPassword123' }).valid, false);
  assert.equal(validateResetPasswordInput({ userId: targetId, newPassword: 'short' }).valid, false);
  assert.equal(
    validateResetPasswordInput({
      userId: targetId,
      newPassword: 'StrongPassword123',
      reason: 'Set to StrongPassword123',
    }).valid,
    false,
    'Must reject password accidentally pasted inside audit reason'
  );

  let invokedName = '';
  let invokedBody = null;
  const svc = createUserManagementService({
    client: {
      functions: {
        invoke: async (name, opts) => {
          invokedName = name;
          invokedBody = opts.body;
          return {
            data: { success: true, data: { id: targetId, full_name: 'Owner', role: 'OWNER', password_reset: true } },
            error: null,
          };
        },
      },
    },
  });

  const ok = await svc.resetUserPassword({
    userId: targetId,
    newPassword: 'NewStrongPassword1',
    reason: 'Requested by owner',
  });
  assert.equal(ok.success, true);
  assert.equal(invokedName, ADMIN_RESET_PASSWORD_FUNCTION);
  assert.deepEqual(invokedBody, {
    userId: targetId,
    newPassword: 'NewStrongPassword1',
    reason: 'Requested by owner',
  });
  console.log('PASS 3: resetUserPassword validates input and invokes admin-reset-password');
}

// 4. Edge Function handler: CORS, JWT, OWNER/CUTTING_MASTER denial, updateUserById, password-free audit
{
  const adminId = '11111111-1111-4111-8111-111111111111';
  const ownerId = '22222222-2222-4222-8222-222222222222';
  const cmId = '33333333-3333-4333-8333-333333333333';
  const missingId = '44444444-4444-4444-8444-444444444444';

  assert.equal(validateResetPasswordPayload({ userId: ownerId, newPassword: '123' }).valid, false);

  function makeBackend({
    callerUserId = adminId,
    profiles = [
      { id: adminId, full_name: 'Root Admin', mobile_number: '+919000000001', role: 'ADMIN', is_active: true },
      { id: ownerId, full_name: 'Owner User', mobile_number: '+919000000002', role: 'OWNER', is_active: true },
      { id: cmId, full_name: 'Cutting Master', mobile_number: '+919000000003', role: 'CUTTING_MASTER', is_active: true },
    ],
    failAudit = false,
    failUpdate = false,
    allowedOrigins = ['http://localhost:5173'],
  } = {}) {
    const authUpdates = [];
    const auditLogs = [];
    const logLines = [];

    const authClient = {
      auth: {
        getUser: async (token) => {
          if (token === 'valid-token' && callerUserId) {
            return { data: { user: { id: callerUserId } }, error: null };
          }
          return { data: { user: null }, error: { message: 'invalid token' } };
        },
      },
    };

    const adminClient = {
      auth: {
        admin: {
          updateUserById: async (id, attrs) => {
            if (failUpdate) return { data: null, error: { message: 'auth error' } };
            authUpdates.push({ id, attrs });
            return { data: { user: { id } }, error: null };
          },
        },
      },
      from: (table) => {
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: (col, val) => ({
                maybeSingle: async () => ({
                  data: profiles.find((p) => p[col] === val) ?? null,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'audit_logs') {
          return {
            insert: async (row) => {
              if (failAudit) return { error: { message: 'audit failed' } };
              auditLogs.push(row);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const logger = {
      error: (msg) => logLines.push(String(msg)),
    };

    return {
      handler: createAdminResetPasswordHandler({
        authClient,
        adminClient,
        allowedOrigins,
        logger,
      }),
      authUpdates,
      auditLogs,
      logLines,
    };
  }

  const makeReq = (body, { method = 'POST', token = 'valid-token', origin = 'http://localhost:5173' } = {}) =>
    new Request('https://example.supabase.co/functions/v1/admin-reset-password', {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });

  // Unapproved origin rejected
  const badOrigin = await makeBackend().handler(makeReq({}, { method: 'OPTIONS', origin: 'https://evil.example' }));
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.headers.get('Access-Control-Allow-Origin'), null);

  // Missing / invalid JWT rejected
  assert.equal((await makeBackend().handler(makeReq({}, { token: '' }))).status, 401);
  assert.equal((await makeBackend().handler(makeReq({}, { token: 'invalid' }))).status, 401);

  // OWNER and CUTTING_MASTER strictly denied (403)
  for (const deniedId of [ownerId, cmId]) {
    const b = makeBackend({ callerUserId: deniedId });
    const res = await b.handler(makeReq({ userId: ownerId, newPassword: 'HackedPassword99' }));
    assert.equal(res.status, 403);
    assert.equal(b.authUpdates.length, 0);
    assert.equal(b.auditLogs.length, 0);
  }

  // Inactive ADMIN strictly denied (403)
  {
    const b = makeBackend({
      profiles: [
        { id: adminId, role: 'ADMIN', is_active: false },
        { id: ownerId, role: 'OWNER', is_active: true },
      ],
    });
    const res = await b.handler(makeReq({ userId: ownerId, newPassword: 'HackedPassword99' }));
    assert.equal(res.status, 403);
    assert.equal(b.authUpdates.length, 0);
  }

  // Unknown target user returns 404
  assert.equal((await makeBackend().handler(makeReq({ userId: missingId, newPassword: 'NewStrongPassword1' }))).status, 404);

  // Successful reset by active ADMIN -> updateUserById + password-free audit + no password leak
  {
    const secretPw = 'UltraSecretPass#2026';
    const b = makeBackend();
    const res = await b.handler(
      makeReq({ userId: ownerId, newPassword: secretPw, reason: 'Owner requested reset' })
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
    const json = await res.json();
    assert.equal(json.success, true);
    assert.equal(json.data.password_reset, true);
    assert.equal(JSON.stringify(json).includes(secretPw), false, 'Response must never leak password');
    assert.equal(b.authUpdates.length, 1);
    assert.deepEqual(b.authUpdates[0], { id: ownerId, attrs: { password: secretPw } });
    assert.equal(b.auditLogs.length, 1);
    assert.equal(b.auditLogs[0].entity_type, 'profiles');
    assert.equal(b.auditLogs[0].entity_id, ownerId);
    assert.equal(b.auditLogs[0].action, 'UPDATE');
    assert.equal(b.auditLogs[0].user_id, adminId);
    assert.equal(JSON.stringify(b.auditLogs[0]).includes(secretPw), false, 'Audit log must never leak password');
    assert.equal(b.logLines.join(' ').includes(secretPw), false, 'Logs must never leak password');
  }

  // Audit failure returns 500 and never leaks password
  {
    const secretPw = 'AuditFailSecret#99';
    const b = makeBackend({ failAudit: true });
    const res = await b.handler(makeReq({ userId: ownerId, newPassword: secretPw }));
    assert.equal(res.status, 500);
    assert.equal(b.logLines.join(' ').includes(secretPw), false);
  }

  // updateUserById failure returns 500 and writes no fake audit entry
  {
    const secretPw = 'UpdateFailSecret#99';
    const b = makeBackend({ failUpdate: true });
    const res = await b.handler(makeReq({ userId: ownerId, newPassword: secretPw }));
    assert.equal(res.status, 500);
    assert.equal(b.auditLogs.length, 0);
    assert.equal(b.logLines.join(' ').includes(secretPw), false);
  }

  console.log('PASS 4: Edge Function enforces CORS, JWT, active ADMIN, updateUserById, and password-free audit');
}

console.log('\nALL NO-OTP AUTH & ADMIN PASSWORD RESET TESTS PASSED!\n');
