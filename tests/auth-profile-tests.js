import assert from 'node:assert';
import {
  PROFILE_ERROR_CODES,
  PROFILE_STATUS,
  createProfileService,
  evaluateProfileAccess,
  resolveAuthGateView,
  shouldRefreshProfileOnAuthEvent,
} from '../src/services/profileService.js';

function createMockSupabase({ session = null, sessionError = null, profileData = null, profileError = null, throwOnQuery = null } = {}) {
  const queryLog = [];
  return {
    queryLog,
    client: {
      auth: {
        getSession: async () => ({
          data: { session },
          error: sessionError,
        }),
      },
      from: (table) => {
        queryLog.push({ op: 'from', table });
        return {
          select: (cols) => {
            queryLog.push({ op: 'select', cols });
            return {
              eq: (col, val) => {
                queryLog.push({ op: 'eq', col, val });
                return {
                  maybeSingle: async () => {
                    if (throwOnQuery) throw throwOnQuery;
                    return { data: profileData, error: profileError };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
}

console.log('Running Task 7A Profile & Role-Based Access tests...\n');

// 1. No session -> UNAUTHENTICATED (does not query profiles table)
{
  const { client, queryLog } = createMockSupabase({ session: null });
  const svc = createProfileService({ client });
  const res = await svc.fetchCurrentUserProfile();
  assert.strictEqual(res.status, PROFILE_STATUS.UNAUTHENTICATED);
  assert.strictEqual(res.profile, null);
  assert.strictEqual(res.role, null);
  assert.strictEqual(queryLog.length, 0, 'Must not query profiles when unauthenticated');
  assert.strictEqual(
    resolveAuthGateView({ configured: true, isSessionLoading: false, session: null, isProfileLoading: false, profileResult: null }),
    'UNAUTHENTICATED'
  );
  console.log('PASS 1: No session -> UNAUTHENTICATED');
}

// 2. Active ADMIN, OWNER, CUTTING_MASTER profiles -> ACTIVE
for (const role of ['ADMIN', 'OWNER', 'CUTTING_MASTER']) {
  const userId = `user-${role.toLowerCase()}`;
  const { client, queryLog } = createMockSupabase({
    session: { user: { id: userId } },
    profileData: {
      id: userId,
      full_name: `Test ${role}`,
      mobile_number: '+919876543210',
      role,
      is_active: true,
    },
  });
  const svc = createProfileService({ client });
  const res = await svc.fetchCurrentUserProfile();
  assert.strictEqual(res.status, PROFILE_STATUS.ACTIVE);
  assert.strictEqual(res.role, role);
  assert.strictEqual(res.profile.id, userId);
  assert.strictEqual(res.profile.is_active, true);
  assert.deepStrictEqual(queryLog, [
    { op: 'from', table: 'profiles' },
    { op: 'select', cols: 'id, full_name, mobile_number, role, is_active' },
    { op: 'eq', col: 'id', val: userId },
  ]);
  assert.strictEqual(
    resolveAuthGateView({
      configured: true,
      isSessionLoading: false,
      session: { user: { id: userId } },
      isProfileLoading: false,
      profileResult: res,
    }),
    PROFILE_STATUS.ACTIVE
  );
  console.log(`PASS 2 (${role}): Active ${role} profile -> ACTIVE (scoped to session user ID)`);
}

// 3. Ownership mismatch (cannot accept profile belonging to another user)
{
  const { client } = createMockSupabase({
    session: { user: { id: 'user-a' } },
    profileData: {
      id: 'user-b',
      full_name: 'Other User',
      mobile_number: '+919876543211',
      role: 'ADMIN',
      is_active: true,
    },
  });
  const svc = createProfileService({ client });
  const res = await svc.fetchCurrentUserProfile();
  assert.strictEqual(res.status, PROFILE_STATUS.ERROR);
  assert.strictEqual(res.errorCode, PROFILE_ERROR_CODES.PERMISSION_DENIED);
  assert.strictEqual(res.profile, null);
  assert.strictEqual(res.role, null);
  console.log('PASS 3: Ownership mismatch -> PERMISSION_DENIED');
}

// 4. Missing profile -> MISSING_PROFILE
{
  const { client } = createMockSupabase({
    session: { user: { id: 'user-missing' } },
    profileData: null,
  });
  const svc = createProfileService({ client });
  const res = await svc.fetchCurrentUserProfile();
  assert.strictEqual(res.status, PROFILE_STATUS.MISSING_PROFILE);
  assert.strictEqual(res.errorCode, PROFILE_ERROR_CODES.MISSING_PROFILE);
  assert.strictEqual(res.profile, null);
  assert.strictEqual(res.role, null);
  console.log('PASS 4: Missing profile -> MISSING_PROFILE');
}

// 5. Inactive profile -> INACTIVE_PROFILE
{
  const { client } = createMockSupabase({
    session: { user: { id: 'user-inactive' } },
    profileData: {
      id: 'user-inactive',
      full_name: 'Inactive User',
      mobile_number: '+919876543212',
      role: 'ADMIN',
      is_active: false,
    },
  });
  const svc = createProfileService({ client });
  const res = await svc.fetchCurrentUserProfile();
  assert.strictEqual(res.status, PROFILE_STATUS.INACTIVE_PROFILE);
  assert.strictEqual(res.errorCode, PROFILE_ERROR_CODES.INACTIVE_PROFILE);
  assert.strictEqual(res.profile, null);
  assert.strictEqual(res.role, null);
  console.log('PASS 5: Inactive profile -> INACTIVE_PROFILE');
}

// 6. Unknown / legacy role -> INVALID_ROLE
for (const badRole of ['MANAGER', 'PRODUCTION_STAFF', '', null, undefined]) {
  const res = evaluateProfileAccess(
    { id: 'user-bad', full_name: 'Bad Role', mobile_number: '+919876543213', role: badRole, is_active: true },
    'user-bad'
  );
  assert.strictEqual(res.status, PROFILE_STATUS.INVALID_ROLE);
  assert.strictEqual(res.errorCode, PROFILE_ERROR_CODES.INVALID_ROLE);
  assert.strictEqual(res.profile, null);
  assert.strictEqual(res.role, null);
}
console.log('PASS 6: Unknown/legacy/null roles -> INVALID_ROLE');

// 7. Profile fetch network error, permission error & missing config
{
  const net = createMockSupabase({
    session: { user: { id: 'user-net' } },
    throwOnQuery: new TypeError('Failed to fetch'),
  });
  const netRes = await createProfileService({ client: net.client }).fetchCurrentUserProfile();
  assert.strictEqual(netRes.status, PROFILE_STATUS.ERROR);
  assert.strictEqual(netRes.errorCode, PROFILE_ERROR_CODES.NETWORK_ERROR);

  const perm = createMockSupabase({
    session: { user: { id: 'user-perm' } },
    profileError: { code: '42501', message: 'permission denied for table profiles' },
  });
  const permRes = await createProfileService({ client: perm.client }).fetchCurrentUserProfile();
  assert.strictEqual(permRes.status, PROFILE_STATUS.ERROR);
  assert.strictEqual(permRes.errorCode, PROFILE_ERROR_CODES.PERMISSION_DENIED);

  const cfgRes = await createProfileService({ env: {} }).fetchCurrentUserProfile();
  assert.strictEqual(cfgRes.status, PROFILE_STATUS.ERROR);
  assert.strictEqual(cfgRes.errorCode, PROFILE_ERROR_CODES.CONFIG_ERROR);
  console.log('PASS 7: Network, permission/RLS, and missing-config errors classified cleanly');
}

// 8. Auth state change & profile refresh logic
{
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('SIGNED_OUT', 'u1', null), false);
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('SIGNED_IN', null, { user: { id: 'u1' } }), true);
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('SIGNED_IN', 'u1', { user: { id: 'u1' } }), true);
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('USER_UPDATED', 'u1', { user: { id: 'u1' } }), true);
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('TOKEN_REFRESHED', 'u1', { user: { id: 'u2' } }), true);
  assert.strictEqual(shouldRefreshProfileOnAuthEvent('TOKEN_REFRESHED', 'u1', { user: { id: 'u1' } }), false);
  console.log('PASS 8: Auth state change & profile refresh rules verified');
}

console.log('\nALL TASK 7A PROFILE & ROLE TESTS PASSED!\n');
