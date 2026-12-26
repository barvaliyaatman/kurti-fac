import assert from 'node:assert';
import fs from 'node:fs';
import {
  ADMIN_CREATE_USER_FUNCTION,
  CREATABLE_ROLES,
  createUserManagementService,
  validateCreateUserInput,
} from '../src/services/userManagementService.js';
import {
  createAdminCreateUserHandler,
  parseAllowedOrigins,
  validateCreateUserPayload,
} from '../supabase/functions/admin-create-user/handler.js';

console.log('Running Task 7C / Task 8 User Management & Security Remediation tests...\n');

// 1. Frontend & handler validation (strictly OWNER / CUTTING_MASTER only)
{
  assert.deepStrictEqual(CREATABLE_ROLES, ['OWNER', 'CUTTING_MASTER']);
  const okOwner = validateCreateUserInput({
    fullName: '  Ramesh Patel  ',
    mobileNumber: '+91 98765-43210',
    password: 'StrongPassword123',
    role: 'OWNER',
  });
  assert.strictEqual(okOwner.valid, true);
  assert.strictEqual(okOwner.sanitized.fullName, 'Ramesh Patel');
  assert.strictEqual(okOwner.sanitized.mobileNumber, '+919876543210');

  const rejectAdmin = validateCreateUserInput({
    fullName: 'Bad Admin',
    mobileNumber: '+919876543212',
    password: 'StrongPassword123',
    role: 'ADMIN',
  });
  assert.strictEqual(rejectAdmin.valid, false);
  assert.ok(rejectAdmin.errors.role);

  assert.strictEqual(
    validateCreateUserPayload({
      fullName: 'Bad Admin',
      mobileNumber: '+919876543212',
      password: 'StrongPassword123',
      role: 'ADMIN',
    }).valid,
    false
  );
  console.log('PASS 1: Validation allows OWNER/CUTTING_MASTER and blocks ADMIN/invalid inputs');
}

// 2. Profile listing with mocked Supabase responses
{
  const rows = [
    { id: 'u1', full_name: 'Admin User', mobile_number: '+919000000001', role: 'ADMIN', is_active: true, created_at: '2026-12-26T00:00:00Z' },
    { id: 'u2', full_name: 'Owner User', mobile_number: '+919000000002', role: 'OWNER', is_active: false, created_at: '2026-12-26T01:00:00Z' },
  ];
  const makeListClient = (res, shouldThrow = null) => ({
    from: () => ({
      select: () => ({
        order: async () => {
          if (shouldThrow) throw shouldThrow;
          return res;
        },
      }),
    }),
  });

  const ok = await createUserManagementService({ client: makeListClient({ data: rows, error: null }) }).listUserProfiles();
  assert.strictEqual(ok.error, null);
  assert.strictEqual(ok.data.length, 2);

  const empty = await createUserManagementService({ client: makeListClient({ data: [], error: null }) }).listUserProfiles();
  assert.strictEqual(empty.error, null);
  assert.strictEqual(empty.data.length, 0);

  const perm = await createUserManagementService({
    client: makeListClient({ data: null, error: { code: '42501', message: 'permission denied' } }),
  }).listUserProfiles();
  assert.strictEqual(perm.error.errorCode, 'PERMISSION_DENIED');

  const net = await createUserManagementService({
    client: makeListClient(null, new TypeError('Failed to fetch')),
  }).listUserProfiles();
  assert.strictEqual(net.error.errorCode, 'NETWORK_ERROR');

  const cfg = await createUserManagementService({ env: {} }).listUserProfiles();
  assert.strictEqual(cfg.error.errorCode, 'CONFIG_ERROR');

  console.log('PASS 2: Profile listing handles rows, empty, RLS, network, and missing config');
}

// 3. Frontend createUserAccount invokes Edge Function with sanitized payload
{
  let invokedName = '';
  let invokedBody = null;
  const mockClient = {
    functions: {
      invoke: async (name, opts) => {
        invokedName = name;
        invokedBody = opts.body;
        return {
          data: {
            success: true,
            data: { id: 'u-new', full_name: 'New Owner', mobile_number: '+919876543299', role: 'OWNER', is_active: true },
          },
          error: null,
        };
      },
    },
  };
  const svc = createUserManagementService({ client: mockClient });
  const blockedAdmin = await svc.createUserAccount({
    fullName: 'Try Admin',
    mobileNumber: '+919876543299',
    password: 'StrongPassword123',
    role: 'ADMIN',
  });
  assert.strictEqual(blockedAdmin.success, false);
  assert.strictEqual(invokedName, '');

  const created = await svc.createUserAccount({
    fullName: '  New Owner  ',
    mobileNumber: '+91 98765 43299',
    password: 'StrongPassword123',
    role: 'OWNER',
    extraIgnored: 'hack',
  });
  assert.strictEqual(created.success, true);
  assert.strictEqual(invokedName, ADMIN_CREATE_USER_FUNCTION);
  assert.deepStrictEqual(invokedBody, {
    fullName: 'New Owner',
    mobileNumber: '+919876543299',
    password: 'StrongPassword123',
    role: 'OWNER',
  });
  console.log('PASS 3: createUserAccount blocks ADMIN client-side and sends sanitized payload');
}

// 4. CORS allowlist parsing & strict rejection/acceptance
{
  assert.deepStrictEqual(
    parseAllowedOrigins('http://localhost:5173/, * , https://app.example.test , '),
    ['http://localhost:5173', 'https://app.example.test'],
    'Wildcard * and trailing slashes must be stripped/rejected'
  );
  assert.deepStrictEqual(parseAllowedOrigins('*'), []);
  assert.deepStrictEqual(parseAllowedOrigins(''), []);
  console.log('PASS 4: parseAllowedOrigins strips wildcards and trailing slashes');
}

// 5. Edge Function handler: CORS, auth, atomic RPC, audit failure rollback
{
  function makeBackend({
    callerTokenUser = { id: 'admin-1' },
    profiles = [{ id: 'admin-1', full_name: 'Root Admin', mobile_number: '+919000000001', role: 'ADMIN', is_active: true }],
    failAuditInRpc = false,
    failProfileInsertInRpc = false,
    allowedOrigins = ['http://localhost:5173', 'https://factory.example.test'],
  } = {}) {
    const authUsers = new Map();
    const deletedAuthUsers = [];
    const auditLogs = [];
    const rpcCalls = [];
    let counter = 1;

    const authClient = {
      auth: {
        getUser: async (token) => {
          if (token === 'valid-token' && callerTokenUser) {
            return { data: { user: callerTokenUser }, error: null };
          }
          return { data: { user: null }, error: { message: 'invalid token' } };
        },
      },
    };

    const adminClient = {
      auth: {
        admin: {
          createUser: async ({ phone, password, phone_confirm, user_metadata }) => {
            if ([...authUsers.values()].some((u) => u.phone === phone)) {
              return { data: null, error: { message: 'User already registered' } };
            }
            const id = `new-user-${counter++}`;
            authUsers.set(id, { id, phone, password, phone_confirm, user_metadata });
            return { data: { user: { id, phone } }, error: null };
          },
          deleteUser: async (id) => {
            deletedAuthUsers.push(id);
            authUsers.delete(id);
            return { data: {}, error: null };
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
        throw new Error(`Unexpected direct table write: ${table}`);
      },
      // Simulates atomic PostgreSQL transaction inside rpc_admin_create_profile_with_audit
      rpc: async (name, params) => {
        rpcCalls.push({ name, params });
        if (name !== 'rpc_admin_create_profile_with_audit') {
          return { data: null, error: { message: 'unknown rpc' } };
        }
        if (failProfileInsertInRpc) {
          return { data: null, error: { message: 'profile insert failed' } };
        }
        if (failAuditInRpc) {
          // Transaction rolls back: neither profile nor audit log commits!
          return { data: null, error: { message: 'audit_logs insert failed' } };
        }
        const stored = {
          id: params.p_user_id,
          full_name: params.p_full_name,
          mobile_number: params.p_mobile_number,
          role: params.p_role,
          is_active: true,
          created_by: params.p_created_by,
          created_at: '2026-12-26T12:00:00Z',
        };
        profiles.push(stored);
        auditLogs.push({
          entity_type: 'profiles',
          entity_id: stored.id,
          action: 'CREATE',
          old_value: null,
          new_value: {
            id: stored.id,
            full_name: stored.full_name,
            mobile_number: stored.mobile_number,
            role: stored.role,
            is_active: stored.is_active,
            created_by: stored.created_by,
          },
          reason: 'Admin created user account',
          user_id: params.p_created_by,
        });
        return { data: stored, error: null };
      },
    };

    const silentLogger = { error: () => {} };
    return {
      handler: createAdminCreateUserHandler({
        authClient,
        adminClient,
        allowedOrigins,
        logger: silentLogger,
      }),
      authUsers,
      deletedAuthUsers,
      profiles,
      auditLogs,
      rpcCalls,
    };
  }

  const makeReq = (body, { method = 'POST', token = 'valid-token', origin = 'http://localhost:5173' } = {}) =>
    new Request('https://example.supabase.co/functions/v1/admin-create-user', {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });

  // Unapproved origin rejected on both OPTIONS and POST (no ACAO header!)
  {
    const b = makeBackend();
    const preflightBad = await b.handler(makeReq(null, { method: 'OPTIONS', origin: 'https://evil.example' }));
    assert.strictEqual(preflightBad.status, 403);
    assert.strictEqual(preflightBad.headers.get('Access-Control-Allow-Origin'), null);

    const postBad = await b.handler(
      makeReq(
        { fullName: 'Blocked', mobileNumber: '+919444444444', password: 'StrongPassword123', role: 'OWNER' },
        { origin: 'https://evil.example' }
      )
    );
    assert.strictEqual(postBad.status, 403);
    assert.strictEqual(postBad.headers.get('Access-Control-Allow-Origin'), null);
    assert.strictEqual(b.authUsers.size, 0);
  }

  // Empty allowlist fails closed for browser origins
  {
    const b = makeBackend({ allowedOrigins: [] });
    const res = await b.handler(makeReq(null, { method: 'OPTIONS', origin: 'http://localhost:5173' }));
    assert.strictEqual(res.status, 403);
  }

  // Approved origin accepted on OPTIONS and POST (echoes exact origin, never '*')
  {
    const b = makeBackend();
    const preflightOk = await b.handler(makeReq(null, { method: 'OPTIONS', origin: 'https://factory.example.test' }));
    assert.strictEqual(preflightOk.status, 204);
    assert.strictEqual(preflightOk.headers.get('Access-Control-Allow-Origin'), 'https://factory.example.test');
    assert.strictEqual(preflightOk.headers.get('Vary'), 'Origin');
  }

  // Method, auth, role, validation, duplicate checks
  assert.strictEqual((await makeBackend().handler(makeReq(null, { method: 'GET' }))).status, 405);
  assert.strictEqual((await makeBackend().handler(makeReq({}, { token: '' }))).status, 401);
  assert.strictEqual((await makeBackend().handler(makeReq({}, { token: 'bad' }))).status, 401);
  assert.strictEqual(
    (await makeBackend({ profiles: [] }).handler(makeReq({ fullName: 'X', mobileNumber: '+919111111111', password: 'StrongPassword123', role: 'OWNER' }))).status,
    403
  );
  assert.strictEqual(
    (await makeBackend({ profiles: [{ id: 'admin-1', role: 'ADMIN', is_active: false }] }).handler(makeReq({ fullName: 'X', mobileNumber: '+919111111111', password: 'StrongPassword123', role: 'OWNER' }))).status,
    403
  );
  for (const r of ['OWNER', 'CUTTING_MASTER']) {
    assert.strictEqual(
      (await makeBackend({ profiles: [{ id: 'admin-1', role: r, is_active: true }] }).handler(makeReq({ fullName: 'X', mobileNumber: '+919111111111', password: 'StrongPassword123', role: 'OWNER' }))).status,
      403
    );
  }
  assert.strictEqual(
    (await makeBackend().handler(makeReq({ fullName: 'Bad Admin', mobileNumber: '+919111111111', password: 'StrongPassword123', role: 'ADMIN' }))).status,
    400
  );
  assert.strictEqual(
    (await makeBackend().handler(makeReq({ fullName: 'Dup User', mobileNumber: '+919000000001', password: 'StrongPassword123', role: 'OWNER' }))).status,
    409
  );

  // RPC profile failure -> compensates by deleting Auth user (zero orphans)
  {
    const b = makeBackend({ failProfileInsertInRpc: true });
    const res = await b.handler(makeReq({ fullName: 'Rollback User', mobileNumber: '+919222222222', password: 'StrongPassword123', role: 'OWNER' }));
    assert.strictEqual(res.status, 500);
    assert.strictEqual(b.deletedAuthUsers.length, 1);
    assert.strictEqual(b.authUsers.size, 0);
    assert.strictEqual(b.auditLogs.length, 0);
  }

  // Audit failure inside RPC -> NEVER returns success, rolls back profile & deletes Auth user!
  {
    const b = makeBackend({ failAuditInRpc: true });
    const res = await b.handler(makeReq({ fullName: 'Audit Fail', mobileNumber: '+919555555555', password: 'StrongPassword123', role: 'OWNER' }));
    assert.strictEqual(res.status, 500);
    const json = await res.json();
    assert.strictEqual(json.success, false);
    assert.strictEqual(b.deletedAuthUsers.length, 1, 'Must delete orphan Auth user when audit fails');
    assert.strictEqual(b.authUsers.size, 0);
    assert.strictEqual(b.profiles.length, 1, 'Only initial Admin profile may remain');
    assert.strictEqual(b.auditLogs.length, 0);
  }

  // Successful atomic creation via RPC -> 201 + exact origin + profile + password-free audit entry
  {
    const b = makeBackend();
    const res = await b.handler(
      makeReq(
        { fullName: 'Kavita Shah', mobileNumber: '+919333333333', password: 'SecretPassword99', role: 'CUTTING_MASTER' },
        { origin: 'https://factory.example.test' }
      )
    );
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://factory.example.test');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.role, 'CUTTING_MASTER');
    assert.strictEqual('password' in json.data, false);
    assert.strictEqual(b.rpcCalls.length, 1);
    assert.strictEqual(b.rpcCalls[0].name, 'rpc_admin_create_profile_with_audit');
    assert.strictEqual(JSON.stringify(b.rpcCalls[0].params).includes('SecretPassword99'), false);
    assert.strictEqual(b.auditLogs.length, 1);
    assert.strictEqual(b.auditLogs[0].action, 'CREATE');
    assert.strictEqual(b.auditLogs[0].entity_type, 'profiles');
    assert.strictEqual(b.auditLogs[0].user_id, 'admin-1');
    assert.strictEqual(JSON.stringify(b.auditLogs[0]).includes('SecretPassword99'), false);
  }

  console.log('PASS 5: Edge Function enforces allowlist CORS, atomic RPC, audit-failure rollback, and password-free audit');
}

// 6. Static check of Task 8 migration SQL (RPC grants, service_role check, full_name audit trigger)
{
  const sql = fs.readFileSync('supabase/migrations/20261226130344_phase1_security_remediation.sql', 'utf8');
  assert(sql.includes('rpc_admin_create_profile_with_audit'), 'Missing atomic RPC');
  assert(sql.includes("<> 'service_role'"), 'Missing service_role guard in RPC');
  assert(sql.includes('FROM PUBLIC, anon, authenticated;'), 'Missing REVOKE from PUBLIC/anon/authenticated');
  assert(sql.includes('TO service_role;'), 'Missing GRANT EXECUTE to service_role');
  assert(sql.includes("SET search_path = ''"), 'Missing safe search_path');
  assert(sql.includes('audit_profile_full_name_update'), 'Missing full_name audit trigger function');
  assert(sql.includes('WHEN (NEW.full_name IS DISTINCT FROM OLD.full_name)'), 'Trigger must fire only when full_name changes');
  assert(sql.includes("pg_catalog.jsonb_build_object('full_name', OLD.full_name)"), 'Missing old full_name audit payload');
  assert(sql.includes("pg_catalog.jsonb_build_object('full_name', NEW.full_name)"), 'Missing new full_name audit payload');
  console.log('PASS 6: Remediation migration defines service_role-only RPC and full_name audit trigger cleanly');
}

console.log('\nALL TASK 7C & TASK 8 SECURITY REMEDIATION TESTS PASSED!\n');
