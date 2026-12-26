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
import FactoryOutlinedIcon from '@mui/icons-material/FactoryOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import {
  isAuthConfigured,
  normalizeMobileNumber,
  signInWithMobilePassword,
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

/**
 * Validates login form inputs before calling the auth service.
 * Returns field errors without mutating or logging passwords.
 */
export function validateLoginForm({ mobileNumber, password }) {
  const errors = {};

  if (!mobileNumber || !mobileNumber.trim()) {
    errors.mobileNumber = 'Mobile number is required.';
  } else {
    try {
      normalizeMobileNumber(mobileNumber);
    } catch (err) {
      errors.mobileNumber = err.message;
    }
  }

  if (typeof password !== 'string' || password.length === 0) {
    errors.password = 'Password is required.';
  }

  return errors;
}

/**
 * Maps Supabase / configuration errors to clear, user-friendly messages.
 */
function formatAuthError(err) {
  const message = err?.message || '';
  const lower = message.toLowerCase();

  if (
    lower.includes('missing required supabase environment variable') ||
    lower.includes('invalid vite_supabase_url')
  ) {
    return 'Authentication service is not configured yet. Please check the Supabase environment variables.';
  }

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid credentials')
  ) {
    return 'Invalid mobile number or password. Please try again.';
  }

  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Unable to reach the server. Please check your internet connection and try again.';
  }

  return message || 'Unable to sign in right now. Please try again.';
}

/**
 * Mobile-first MUI Login Screen.
 * Uses signInWithMobilePassword() from authService.js only.
 * No public registration, no role navigation inside login.
 */
export default function LoginScreen({
  onLoginSuccess,
  onForgotPassword,
  signIn = signInWithMobilePassword,
  configured = isAuthConfigured(),
}) {
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [authError, setAuthError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleMobileChange = (event) => {
    setMobileNumber(event.target.value);
    if (fieldErrors.mobileNumber) {
      setFieldErrors((prev) => ({ ...prev, mobileNumber: '' }));
    }
    if (authError) setAuthError('');
  };

  const handlePasswordChange = (event) => {
    setPassword(event.target.value);
    if (fieldErrors.password) {
      setFieldErrors((prev) => ({ ...prev, password: '' }));
    }
    if (authError) setAuthError('');
  };

  const handleTogglePassword = () => {
    setShowPassword((prev) => !prev);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    setAuthError('');

    const errors = validateLoginForm({ mobileNumber, password });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    if (!configured) {
      setAuthError(
        'Authentication service is not configured yet. Please check the Supabase environment variables.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signIn({ mobileNumber, password });
      if (!result?.session || !result?.user) {
        setAuthError('Sign-in did not return an active session. Please try again.');
        return;
      }
      if (typeof onLoginSuccess === 'function') {
        onLoginSuccess(result);
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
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
      <Card
        sx={{
          width: '100%',
          maxWidth: 400,
          borderColor: 'divider',
        }}
      >
        <CardContent sx={{ p: { xs: 5, sm: 7 }, '&:last-child': { pb: { xs: 5, sm: 7 } } }}>
          <Stack spacing={5}>
            <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: 2,
                  backgroundColor: 'primary.main',
                  color: 'primary.contrastText',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FactoryOutlinedIcon fontSize="medium" />
              </Box>
              <Box>
                <Typography variant="h3" component="h1" color="text.primary">
                  Kurti Factory Management
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Sign in with your mobile number and password
                </Typography>
              </Box>
            </Stack>

            {!configured && (
              <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
                Supabase is not configured. Set <code>VITE_SUPABASE_URL</code> and{' '}
                <code>VITE_SUPABASE_ANON_KEY</code> in your environment to enable sign-in.
              </Alert>
            )}

            {authError && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {authError}
              </Alert>
            )}

            <Box component="form" onSubmit={handleSubmit} noValidate>
              <Stack spacing={4}>
                <TextField
                  id="login-mobile-number"
                  name="mobileNumber"
                  label="Mobile Number"
                  type="tel"
                  placeholder="+919876543210"
                  autoComplete="tel"
                  fullWidth
                  required
                  value={mobileNumber}
                  onChange={handleMobileChange}
                  error={Boolean(fieldErrors.mobileNumber)}
                  helperText={
                    fieldErrors.mobileNumber ||
                    'Include country code (e.g., +919876543210)'
                  }
                  disabled={isSubmitting}
                  slotProps={{
                    htmlInput: {
                      inputMode: 'tel',
                      'aria-describedby': 'login-mobile-number-helper-text',
                    },
                  }}
                  sx={FIELD_SX}
                />

                <TextField
                  id="login-password"
                  name="password"
                  label="Password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  fullWidth
                  required
                  value={password}
                  onChange={handlePasswordChange}
                  error={Boolean(fieldErrors.password)}
                  helperText={fieldErrors.password || ''}
                  disabled={isSubmitting}
                  slotProps={{
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            onClick={handleTogglePassword}
                            edge="end"
                            disabled={isSubmitting}
                            sx={{
                              minWidth: 'auto',
                              minHeight: 'auto',
                              padding: '6px',
                            }}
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

                <Button
                  type="submit"
                  variant="contained"
                  color="primary"
                  fullWidth
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                  sx={{
                    minHeight: 44,
                    fontSize: '0.9375rem',
                    fontWeight: 600,
                    mt: 1,
                  }}
                >
                  {isSubmitting ? (
                    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                      <CircularProgress size={18} color="inherit" />
                      <span>Signing in...</span>
                    </Stack>
                  ) : (
                    'Login'
                  )}
                </Button>
                {typeof onForgotPassword === 'function' && (
                  <Button
                    variant="text"
                    size="small"
                    onClick={onForgotPassword}
                    disabled={isSubmitting}
                    sx={{ alignSelf: 'center' }}
                  >
                    Forgot password?
                  </Button>
                )}
              </Stack>
            </Box>

            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', textAlign: 'center' }}
            >
              Accounts are created and managed by your factory Admin.
            </Typography>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
