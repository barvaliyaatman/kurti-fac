import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import defaultAuthService, {
  isAuthConfigured,
  normalizeMobileNumber,
  normalizeOtpCode,
} from '../../services/authService.js';

const FIELD_SX = {
  '& .MuiInputLabel-root': {
    textTransform: 'none',
    letterSpacing: 'normal',
    marginBottom: 0,
    fontSize: '0.875rem',
    fontWeight: 500,
  },
  '& .MuiOutlinedInput-root': {
    backgroundColor: '#ffffff',
  },
  '& .MuiOutlinedInput-input, & .MuiOutlinedInput-input:focus': {
    border: 'none',
    boxShadow: 'none',
    backgroundColor: 'transparent',
    padding: '12px 14px',
  },
};

function formatResetError(err) {
  const msg = err?.message || '';
  const lower = msg.toLowerCase();
  if (lower.includes('missing required supabase') || lower.includes('invalid vite_supabase_url')) {
    return 'Authentication service is not configured yet. Please check Supabase environment variables.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Unable to reach the server. Please check your internet connection.';
  }
  if (lower.includes('sms') || lower.includes('phone provider') || lower.includes('unsupported phone')) {
    return 'Mobile OTP delivery is not configured on Supabase yet. Please contact your Admin.';
  }
  return msg || 'Unable to complete password reset. Please try again.';
}

/**
 * 3-step Mobile OTP Password Reset flow (NO public signup — uses shouldCreateUser: false).
 * Requires Supabase SMS/OTP provider configured on the project before live delivery works.
 */
export default function ForgotPasswordScreen({
  onBackToLogin,
  onResetComplete,
  authService = defaultAuthService,
  configured = isAuthConfigured(),
}) {
  const [step, setStep] = useState('MOBILE'); // 'MOBILE' | 'OTP' | 'NEW_PASSWORD' | 'DONE'
  const [mobileNumber, setMobileNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSendOtp = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');

    let phone;
    try {
      phone = normalizeMobileNumber(mobileNumber);
    } catch (err) {
      setError(err.message);
      return;
    }

    if (!configured) {
      setError('Supabase is not configured. OTP reset is unavailable.');
      return;
    }

    setBusy(true);
    try {
      await authService.requestPasswordResetOtp({ mobileNumber: phone });
      setMobileNumber(phone);
      setStep('OTP');
    } catch (err) {
      setError(formatResetError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');

    let code;
    try {
      code = normalizeOtpCode(otpCode);
    } catch (err) {
      setError(err.message);
      return;
    }

    setBusy(true);
    try {
      await authService.verifyPasswordResetOtp({ mobileNumber, otpCode: code });
      setStep('NEW_PASSWORD');
    } catch (err) {
      setError(formatResetError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePassword = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await authService.updatePassword({ newPassword });
      // End recovery session so user signs in cleanly with the new password.
      try {
        await authService.signOut();
      } catch {
        // Proceed to done screen even if sign-out cleanup fails silently.
      }
      setStep('DONE');
    } catch (err) {
      setError(formatResetError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (step === 'NEW_PASSWORD') {
      try {
        await authService.signOut();
      } catch {
        // Safe fallback back to login screen.
      }
    }
    onBackToLogin?.();
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        backgroundColor: 'background.default',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        px: { xs: 4, sm: 6 },
        py: { xs: 6, sm: 8 },
      }}
    >
      <Card sx={{ width: '100%', maxWidth: 400, borderColor: 'divider' }}>
        <CardContent sx={{ p: { xs: 5, sm: 7 }, '&:last-child': { pb: { xs: 5, sm: 7 } } }}>
          <Stack spacing={4}>
            <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: '10px',
                  backgroundColor: 'primary.main',
                  color: 'primary.contrastText',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <LockResetOutlinedIcon fontSize="medium" />
              </Box>
              <Box>
                <Typography variant="h3" component="h1" color="text.primary">
                  Reset Password
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Verify your registered mobile number with OTP
                </Typography>
              </Box>
            </Stack>

            {!configured && (
              <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
                Supabase is not configured. Configure environment variables before resetting passwords.
              </Alert>
            )}

            {step === 'MOBILE' && configured && (
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Requires SMS/OTP provider configured in Supabase Auth. Unknown numbers cannot create accounts.
              </Alert>
            )}

            {error && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {error}
              </Alert>
            )}

            {step === 'MOBILE' && (
              <Box component="form" onSubmit={handleSendOtp} noValidate>
                <Stack spacing={4}>
                  <TextField
                    id="reset-mobile-number"
                    label="Registered Mobile Number"
                    type="tel"
                    placeholder="+919876543210"
                    fullWidth
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    helperText="Include country code (e.g., +919876543210)"
                    disabled={busy}
                    sx={FIELD_SX}
                  />
                  <Button type="submit" variant="contained" fullWidth disabled={busy} sx={{ minHeight: 44 }}>
                    {busy ? (
                      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                        <CircularProgress size={18} color="inherit" />
                        <span>Sending OTP...</span>
                      </Stack>
                    ) : (
                      'Send OTP'
                    )}
                  </Button>
                </Stack>
              </Box>
            )}

            {step === 'OTP' && (
              <Box component="form" onSubmit={handleVerifyOtp} noValidate>
                <Stack spacing={4}>
                  <Typography variant="body2" color="text.secondary">
                    Enter the OTP sent to <strong>{mobileNumber}</strong>.
                  </Typography>
                  <TextField
                    id="reset-otp-code"
                    label="OTP Code"
                    type="text"
                    placeholder="123456"
                    fullWidth
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    disabled={busy}
                    slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code' } }}
                    sx={FIELD_SX}
                  />
                  <Button type="submit" variant="contained" fullWidth disabled={busy} sx={{ minHeight: 44 }}>
                    {busy ? 'Verifying...' : 'Verify OTP'}
                  </Button>
                </Stack>
              </Box>
            )}

            {step === 'NEW_PASSWORD' && (
              <Box component="form" onSubmit={handleUpdatePassword} noValidate>
                <Stack spacing={4}>
                  <TextField
                    id="reset-new-password"
                    label="New Password"
                    type={showPassword ? 'text' : 'password'}
                    fullWidth
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    helperText="Minimum 8 characters"
                    disabled={busy}
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="end">
                            <IconButton
                              aria-label={showPassword ? 'Hide password' : 'Show password'}
                              onClick={() => setShowPassword((p) => !p)}
                              edge="end"
                              sx={{ minWidth: 'auto', minHeight: 'auto', padding: '6px' }}
                            >
                              {showPassword ? (
                                <VisibilityOffOutlinedIcon fontSize="small" />
                              ) : (
                                <VisibilityOutlinedIcon fontSize="small" />
                              )}
                            </IconButton>
                          </InputAdornment>
                        ),
                      },
                    }}
                    sx={FIELD_SX}
                  />
                  <TextField
                    id="reset-confirm-password"
                    label="Confirm Password"
                    type={showPassword ? 'text' : 'password'}
                    fullWidth
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                    sx={FIELD_SX}
                  />
                  <Button type="submit" variant="contained" fullWidth disabled={busy} sx={{ minHeight: 44 }}>
                    {busy ? 'Updating...' : 'Update Password'}
                  </Button>
                </Stack>
              </Box>
            )}

            {step === 'DONE' && (
              <Stack spacing={3}>
                <Alert severity="success">
                  Password updated. Sign in with your mobile number and new password.
                </Alert>
                <Button
                  variant="contained"
                  fullWidth
                  onClick={() => (onResetComplete || onBackToLogin)?.()}
                  sx={{ minHeight: 44 }}
                >
                  Back to Login
                </Button>
              </Stack>
            )}

            {step !== 'DONE' && (
              <Button variant="text" color="inherit" onClick={handleCancel} disabled={busy}>
                Back to Login
              </Button>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
