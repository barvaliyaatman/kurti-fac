import assert from 'node:assert';
import {
  createAuthService,
  normalizeOtpCode,
} from '../src/services/authService.js';

console.log('Running Mobile OTP Password Reset tests...\n');

// 1. OTP code validation
{
  assert.strictEqual(normalizeOtpCode(' 123 456 '), '123456');
  assert.strictEqual(normalizeOtpCode('1234'), '1234');
  for (const bad of ['', 'abc', '12', '123456789']) {
    let threw = false;
    try {
      normalizeOtpCode(bad);
    } catch {
      threw = true;
    }
    assert.strictEqual(threw, true, `Should reject OTP "${bad}"`);
  }
  console.log('PASS 1: OTP normalization and validation');
}

// 2. requestPasswordResetOtp enforces shouldCreateUser: false (no public signup!)
{
  let received = null;
  const mockClient = {
    auth: {
      signInWithOtp: async (args) => {
        received = args;
        return { data: {}, error: null };
      },
    },
  };
  const svc = createAuthService({ client: mockClient });
  const res = await svc.requestPasswordResetOtp({ mobileNumber: '+91 98765-43210' });
  assert.strictEqual(res.phone, '+919876543210');
  assert.deepStrictEqual(received, {
    phone: '+919876543210',
    options: { shouldCreateUser: false },
  });

  // Rejects missing country code
  let threwPhone = false;
  try {
    await svc.requestPasswordResetOtp({ mobileNumber: '9876543210' });
  } catch {
    threwPhone = true;
  }
  assert.strictEqual(threwPhone, true);

  // Handles provider error
  const errSvc = createAuthService({
    client: {
      auth: { signInWithOtp: async () => ({ error: { message: 'Unsupported phone provider' } }) },
    },
  });
  let threwErr = false;
  try {
    await errSvc.requestPasswordResetOtp({ mobileNumber: '+919876543210' });
  } catch (e) {
    threwErr = e.message.includes('Unsupported phone provider');
  }
  assert.strictEqual(threwErr, true);
  console.log('PASS 2: requestPasswordResetOtp sets shouldCreateUser: false and handles errors');
}

// 3. verifyPasswordResetOtp verifies SMS OTP and requires session
{
  let received = null;
  const mockClient = {
    auth: {
      verifyOtp: async (args) => {
        received = args;
        return { data: { session: { access_token: 'tok' }, user: { id: 'u1' } }, error: null };
      },
    },
  };
  const svc = createAuthService({ client: mockClient });
  const res = await svc.verifyPasswordResetOtp({
    mobileNumber: '+919876543210',
    otpCode: '123456',
  });
  assert.strictEqual(res.user.id, 'u1');
  assert.deepStrictEqual(received, {
    phone: '+919876543210',
    token: '123456',
    type: 'sms',
  });

  // Rejects missing session response
  const noSessionSvc = createAuthService({
    client: { auth: { verifyOtp: async () => ({ data: { session: null }, error: null }) } },
  });
  let threwNoSession = false;
  try {
    await noSessionSvc.verifyPasswordResetOtp({ mobileNumber: '+919876543210', otpCode: '123456' });
  } catch {
    threwNoSession = true;
  }
  assert.strictEqual(threwNoSession, true);
  console.log('PASS 3: verifyPasswordResetOtp uses type sms and requires session');
}

// 4. updatePassword validates length >= 8 and handles Supabase errors
{
  let received = null;
  const svc = createAuthService({
    client: {
      auth: {
        updateUser: async (args) => {
          received = args;
          return { data: { user: { id: 'u1' } }, error: null };
        },
      },
    },
  });

  let threwShort = false;
  try {
    await svc.updatePassword({ newPassword: 'short' });
  } catch {
    threwShort = true;
  }
  assert.strictEqual(threwShort, true);

  const ok = await svc.updatePassword({ newPassword: 'NewStrongPassword1' });
  assert.strictEqual(ok.user.id, 'u1');
  assert.deepStrictEqual(received, { password: 'NewStrongPassword1' });
  console.log('PASS 4: updatePassword enforces min length and calls updateUser');
}

// 5. Missing config throws clear error on all reset methods
{
  const unconfigured = createAuthService({ env: {} });
  for (const fn of [
    () => unconfigured.requestPasswordResetOtp({ mobileNumber: '+919876543210' }),
    () => unconfigured.verifyPasswordResetOtp({ mobileNumber: '+919876543210', otpCode: '123456' }),
    () => unconfigured.updatePassword({ newPassword: 'StrongPassword123' }),
  ]) {
    let threw = false;
    try {
      await fn();
    } catch (e) {
      threw = e.message.includes('VITE_SUPABASE_URL');
    }
    assert.strictEqual(threw, true);
  }
  console.log('PASS 5: Missing config handled safely on all reset methods');
}

console.log('\nALL PASSWORD RESET TESTS PASSED!\n');
