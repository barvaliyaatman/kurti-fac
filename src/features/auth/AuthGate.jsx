import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CloudOffOutlinedIcon from '@mui/icons-material/CloudOffOutlined';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import defaultAuthService, { isAuthConfigured } from '../../services/authService.js';
import defaultProfileService, {
  PROFILE_STATUS,
  resolveAuthGateView,
  shouldRefreshProfileOnAuthEvent,
} from '../../services/profileService.js';
import LoginScreen from './LoginScreen.jsx';
import ForgotPasswordScreen from './ForgotPasswordScreen.jsx';

function AccessStateCard({
  icon,
  title,
  message,
  severity = 'error',
  onRetry,
  onSignOut,
  isSigningOut = false,
  isRetrying = false,
}) {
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
      <Card sx={{ width: '100%', maxWidth: 420, borderColor: 'divider' }}>
        <CardContent sx={{ p: { xs: 5, sm: 7 }, '&:last-child': { pb: { xs: 5, sm: 7 } } }}>
          <Stack spacing={4}>
            <Stack spacing={2} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: '10px',
                  backgroundColor: severity === 'warning' ? 'warning.light' : 'error.light',
                  color: severity === 'warning' ? 'warning.main' : 'error.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {icon}
              </Box>
              <Typography variant="h4" component="h1" color="text.primary">
                {title}
              </Typography>
            </Stack>

            <Alert severity={severity} role="alert" sx={{ fontSize: '0.8125rem' }}>
              {message}
            </Alert>

            <Stack spacing={2}>
              {typeof onRetry === 'function' && (
                <Button
                  variant="contained"
                  color="primary"
                  fullWidth
                  onClick={onRetry}
                  disabled={isRetrying || isSigningOut}
                  aria-busy={isRetrying}
                  sx={{ minHeight: 42 }}
                >
                  {isRetrying ? 'Retrying...' : 'Retry'}
                </Button>
              )}

              <Button
                variant="outlined"
                color="inherit"
                fullWidth
                onClick={onSignOut}
                disabled={isSigningOut || isRetrying}
                aria-busy={isSigningOut}
                sx={{ minHeight: 42, borderColor: 'divider' }}
              >
                {isSigningOut ? 'Signing out...' : 'Sign Out'}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

/**
 * Role-aware authentication gate.
 *
 * Requires ALL of:
 *   1. Valid Supabase session
 *   2. Existing public.profiles row matching session.user.id
 *   3. profile.is_active === true
 *   4. profile.role in ('ADMIN', 'OWNER', 'CUTTING_MASTER')
 *
 * IMPORTANT:
 * - Never trusts roles from forms, URLs, or local storage.
 * - Database RLS remains the authoritative security boundary.
 * - On profile network/fetch errors, offers Retry WITHOUT signing the user out.
 */
export default function AuthGate({
  children,
  authService = defaultAuthService,
  profileService = defaultProfileService,
  configured = isAuthConfigured(),
  initialState = null,
}) {
  const [isSessionLoading, setIsSessionLoading] = useState(
    initialState?.isSessionLoading ?? Boolean(configured)
  );
  const [session, setSession] = useState(initialState?.session ?? null);
  const [isProfileLoading, setIsProfileLoading] = useState(
    initialState?.isProfileLoading ?? false
  );
  const [profileResult, setProfileResult] = useState(initialState?.profileResult ?? null);
  const [profileRefreshTick, setProfileRefreshTick] = useState(0);
  const [authError, setAuthError] = useState('');
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);

  const sessionUserIdRef = useRef(session?.user?.id ?? null);
  const profileRequestIdRef = useRef(0);
  const passwordResetActiveRef = useRef(false);

  useEffect(() => {
    passwordResetActiveRef.current = isForgotPasswordOpen;
  }, [isForgotPasswordOpen]);

  useEffect(() => {
    sessionUserIdRef.current = session?.user?.id ?? null;
  }, [session]);

  useEffect(() => {
    if (!configured) {
      setSession(null);
      setProfileResult(null);
      setIsSessionLoading(false);
      setIsProfileLoading(false);
      return undefined;
    }

    let isMounted = true;
    let unsubscribe = null;

    try {
      unsubscribe = authService.onAuthStateChange((event, nextSession) => {
        if (!isMounted) return;
        // Do not redirect into the app mid-OTP password reset recovery session.
        if (passwordResetActiveRef.current) {
          return;
        }
        const previousUserId = sessionUserIdRef.current;
        const validNext = nextSession ?? null;

        setSession(validNext);
        setAuthError('');
        setIsSessionLoading(false);

        if (!validNext?.user?.id) {
          profileRequestIdRef.current += 1;
          setProfileResult(null);
          setIsProfileLoading(false);
          return;
        }

        if (shouldRefreshProfileOnAuthEvent(event, previousUserId, validNext)) {
          setProfileRefreshTick((n) => n + 1);
        }
      });
    } catch (err) {
      if (isMounted) {
        setAuthError(err?.message || 'Unable to listen for authentication updates.');
        setSession(null);
        setProfileResult(null);
        setIsSessionLoading(false);
        setIsProfileLoading(false);
      }
      return undefined;
    }

    authService
      .getCurrentSession()
      .then((result) => {
        if (!isMounted) return;
        const currentSession = result?.session ?? null;
        setSession(currentSession);
        setAuthError('');
        if (!currentSession?.user?.id) {
          setProfileResult(null);
          setIsProfileLoading(false);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setSession(null);
        setProfileResult(null);
        setAuthError(err?.message || 'Unable to verify the current session.');
      })
      .finally(() => {
        if (isMounted) {
          setIsSessionLoading(false);
        }
      });

    return () => {
      isMounted = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [authService, configured]);

  const currentUserId = session?.user?.id ?? null;

  useEffect(() => {
    if (!configured || !currentUserId) {
      return undefined;
    }

    const requestId = profileRequestIdRef.current + 1;
    profileRequestIdRef.current = requestId;
    let isMounted = true;

    setIsProfileLoading(true);

    profileService
      .fetchCurrentUserProfile()
      .then((result) => {
        if (!isMounted || profileRequestIdRef.current !== requestId) return;
        if (result?.status === PROFILE_STATUS.UNAUTHENTICATED) {
          setSession(null);
          setProfileResult(null);
          return;
        }
        setProfileResult(result);
      })
      .catch(() => {
        if (!isMounted || profileRequestIdRef.current !== requestId) return;
        setProfileResult({
          status: PROFILE_STATUS.ERROR,
          errorCode: 'UNKNOWN_ERROR',
          message: 'Unable to load your account profile right now. Please retry.',
          profile: null,
          role: null,
        });
      })
      .finally(() => {
        if (isMounted && profileRequestIdRef.current === requestId) {
          setIsProfileLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [configured, currentUserId, profileRefreshTick, profileService]);

  const handleLoginSuccess = useCallback((result) => {
    if (result?.session?.user?.id) {
      setAuthError('');
      setProfileResult(null);
      setIsProfileLoading(true);
      setSession(result.session);
      setProfileRefreshTick((n) => n + 1);
    }
  }, []);

  const handleRetryProfile = useCallback(() => {
    if (!currentUserId || isProfileLoading) return;
    setProfileRefreshTick((n) => n + 1);
  }, [currentUserId, isProfileLoading]);

  const handleSignOut = useCallback(async () => {
    if (isSigningOut) return;
    setAuthError('');
    setIsSigningOut(true);
    try {
      await authService.signOut();
      profileRequestIdRef.current += 1;
      setSession(null);
      setProfileResult(null);
      setIsProfileLoading(false);
    } catch (err) {
      setAuthError(err?.message || 'Unable to sign out. Please try again.');
      throw err;
    } finally {
      setIsSigningOut(false);
    }
  }, [authService, isSigningOut]);

  const viewState = resolveAuthGateView({
    configured,
    isSessionLoading,
    session,
    isProfileLoading,
    profileResult,
  });

  if (viewState === 'LOADING_SESSION' || viewState === 'LOADING_PROFILE') {
    const label =
      viewState === 'LOADING_SESSION'
        ? 'Checking session...'
        : 'Loading account profile...';
    return (
      <Box
        role="status"
        aria-live="polite"
        sx={{
          minHeight: '100vh',
          backgroundColor: 'background.default',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 4,
        }}
      >
        <Stack spacing={3} sx={{ alignItems: 'center' }}>
          <CircularProgress size={32} color="primary" />
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
        </Stack>
      </Box>
    );
  }

  if (viewState === 'UNAUTHENTICATED') {
    if (isForgotPasswordOpen) {
      return (
        <ForgotPasswordScreen
          authService={authService}
          configured={configured}
          onBackToLogin={() => {
            passwordResetActiveRef.current = false;
            setIsForgotPasswordOpen(false);
          }}
          onResetComplete={() => {
            passwordResetActiveRef.current = false;
            setIsForgotPasswordOpen(false);
            setSession(null);
            setProfileResult(null);
          }}
        />
      );
    }

    return (
      <>
        {authError && (
          <Alert
            severity="error"
            role="alert"
            sx={{ borderRadius: 0, justifyContent: 'center' }}
          >
            {authError}
          </Alert>
        )}
        <LoginScreen
          configured={configured}
          signIn={authService.signInWithMobilePassword}
          onLoginSuccess={handleLoginSuccess}
          onForgotPassword={() => {
            passwordResetActiveRef.current = true;
            setIsForgotPasswordOpen(true);
          }}
        />
      </>
    );
  }

  if (viewState === PROFILE_STATUS.MISSING_PROFILE) {
    return (
      <AccessStateCard
        icon={<PersonOffOutlinedIcon fontSize="medium" />}
        title="Profile Not Found"
        message={
          profileResult?.message ||
          'Your account does not have a factory profile yet. Please contact your Admin.'
        }
        severity="error"
        onSignOut={handleSignOut}
        isSigningOut={isSigningOut}
      />
    );
  }

  if (viewState === PROFILE_STATUS.INACTIVE_PROFILE) {
    return (
      <AccessStateCard
        icon={<BlockOutlinedIcon fontSize="medium" />}
        title="Account Inactive"
        message={
          profileResult?.message ||
          'Your account is inactive. Please contact your Admin to restore access.'
        }
        severity="error"
        onSignOut={handleSignOut}
        isSigningOut={isSigningOut}
      />
    );
  }

  if (viewState === PROFILE_STATUS.INVALID_ROLE) {
    return (
      <AccessStateCard
        icon={<BlockOutlinedIcon fontSize="medium" />}
        title="Access Denied"
        message={
          profileResult?.message ||
          'Your account role is not recognized. Please contact your Admin.'
        }
        severity="error"
        onSignOut={handleSignOut}
        isSigningOut={isSigningOut}
      />
    );
  }

  if (viewState === PROFILE_STATUS.ERROR) {
    return (
      <AccessStateCard
        icon={<CloudOffOutlinedIcon fontSize="medium" />}
        title="Unable to Verify Access"
        message={
          profileResult?.message ||
          'Unable to load your account profile. Please retry without signing out.'
        }
        severity="warning"
        onRetry={handleRetryProfile}
        onSignOut={handleSignOut}
        isRetrying={isProfileLoading}
        isSigningOut={isSigningOut}
      />
    );
  }

  const contextValue = {
    session,
    user: session.user,
    profile: profileResult.profile,
    role: profileResult.role,
    onSignOut: handleSignOut,
  };

  return (
    <>
      {authError && (
        <Alert
          severity="error"
          role="alert"
          onClose={() => setAuthError('')}
          sx={{ borderRadius: 0, justifyContent: 'center' }}
        >
          {authError}
        </Alert>
      )}
      {typeof children === 'function' ? children(contextValue) : children}
    </>
  );
}
