import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import PersonAddOutlinedIcon from '@mui/icons-material/PersonAddOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import defaultUserManagementService, {
  CREATABLE_ROLES,
  validateCreateUserInput,
  validateResetPasswordInput,
} from '../../services/userManagementService.js';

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

function getRoleChipProps(role) {
  if (role === 'ADMIN') return { label: 'ADMIN', color: 'primary' };
  if (role === 'OWNER') return { label: 'OWNER', color: 'warning' };
  if (role === 'CUTTING_MASTER') return { label: 'CUTTING MASTER', color: 'info' };
  return { label: role || 'UNKNOWN', color: 'default' };
}

function getStatusChipProps(isActive) {
  return isActive
    ? { label: 'Active', color: 'success' }
    : { label: 'Inactive', color: 'error' };
}

function createInitialForm() {
  return {
    fullName: '',
    mobileNumber: '',
    password: '',
    role: 'OWNER',
  };
}

/**
 * Admin-only User Management screen.
 * - Reads user profiles via Supabase + RLS (never legacy SQLite APIs).
 * - Creates OWNER / CUTTING_MASTER accounts via the trusted `admin-create-user`
 *   Edge Function (never exposes service_role in frontend, never allows ADMIN creation).
 * - Activation/deactivation and role modification are intentionally not enabled yet.
 */
export default function UsersScreen({
  role,
  service = defaultUserManagementService,
  initialUsers = null,
}) {
  const isAdmin = role === 'ADMIN';

  const [users, setUsers] = useState(initialUsers || []);
  const [loading, setLoading] = useState(initialUsers === null && isAdmin);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(createInitialForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [resetShowPassword, setResetShowPassword] = useState(false);
  const [resetFieldErrors, setResetFieldErrors] = useState({});
  const [resetError, setResetError] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError('');
    const result = await service.listUserProfiles();
    if (result.error) {
      setUsers([]);
      setError(result.error.message || 'Unable to load user profiles.');
    } else {
      setUsers(result.data || []);
    }
    setLoading(false);
  }, [isAdmin, service]);

  useEffect(() => {
    if (!isAdmin || initialUsers !== null) return;
    loadUsers();
  }, [isAdmin, initialUsers, loadUsers]);

  // Defense in depth: never render user management data for non-ADMIN roles.
  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 600, mx: 'auto', py: 6, px: 3 }}>
        <Card sx={{ borderColor: 'divider' }}>
          <CardContent sx={{ p: 6 }}>
            <Stack spacing={3} sx={{ alignItems: 'center', textAlign: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: '10px',
                  backgroundColor: 'error.light',
                  color: 'error.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BlockOutlinedIcon fontSize="medium" />
              </Box>
              <Typography variant="h4" component="h1">
                Access Denied
              </Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only an active Admin can view or manage user accounts.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleOpenCreate = () => {
    setForm(createInitialForm());
    setFieldErrors({});
    setSubmitError('');
    setShowPassword(false);
    setCreateOpen(true);
  };

  const handleCloseCreate = () => {
    if (submitting) return;
    setCreateOpen(false);
  };

  const handleFieldChange = (field) => (event) => {
    const value = event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
    if (submitError) setSubmitError('');
  };

  const handleCreateSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    setSubmitError('');
    setSuccessMessage('');

    const validation = validateCreateUserInput(form);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setSubmitting(true);
    try {
      const result = await service.createUserAccount(validation.sanitized);
      if (!result.success) {
        setFieldErrors(result.fieldErrors || {});
        setSubmitError(result.error || 'Unable to create user account.');
        return;
      }

      setCreateOpen(false);
      setForm(createInitialForm());
      setSuccessMessage(`Created ${result.data.role} account for ${result.data.full_name}.`);
      await loadUsers();
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenReset = (user) => {
    setResetTarget(user);
    setResetPassword('');
    setResetReason('');
    setResetShowPassword(false);
    setResetFieldErrors({});
    setResetError('');
  };

  const handleCloseReset = () => {
    if (resetSubmitting) return;
    setResetTarget(null);
    setResetPassword('');
    setResetReason('');
    setResetFieldErrors({});
    setResetError('');
  };

  const handleResetSubmit = async (event) => {
    event.preventDefault();
    if (resetSubmitting || !resetTarget) return;

    setResetError('');
    setSuccessMessage('');

    const validation = validateResetPasswordInput({
      userId: resetTarget.id,
      newPassword: resetPassword,
      reason: resetReason,
    });
    if (!validation.valid) {
      setResetFieldErrors(validation.errors);
      return;
    }

    setResetSubmitting(true);
    try {
      const result = await service.resetUserPassword(validation.sanitized);
      if (!result.success) {
        setResetFieldErrors(result.fieldErrors || {});
        setResetError(result.error || 'Unable to reset user password.');
        return;
      }

      const targetName = resetTarget.full_name || resetTarget.mobile_number;
      setResetTarget(null);
      setResetPassword('');
      setResetReason('');
      setResetFieldErrors({});
      setSuccessMessage(`Password reset completed for ${targetName}.`);
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1000, mx: 'auto', pb: 16 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={3}
        sx={{
          justifyContent: 'space-between',
          alignItems: { xs: 'stretch', sm: 'center' },
          mb: 4,
        }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Users &amp; Access
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Factory user profiles synced from Supabase. Admin accounts cannot be created here.
          </Typography>
        </Box>

        <Stack direction="row" spacing={2}>
          <Button
            variant="outlined"
            color="inherit"
            size="small"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadUsers}
            disabled={loading}
            sx={{ borderColor: 'divider', minHeight: 38 }}
          >
            Refresh
          </Button>

          <Button
            variant="contained"
            color="primary"
            size="small"
            startIcon={<PersonAddOutlinedIcon fontSize="small" />}
            onClick={handleOpenCreate}
            sx={{ minHeight: 38 }}
          >
            Add User
          </Button>
        </Stack>
      </Stack>

      <Alert severity="info" sx={{ mb: 4, fontSize: '0.8125rem' }}>
        Password resets are Admin-only via the server-side <code>admin-reset-password</code> Edge Function (no OTP). Activation, deactivation, and role updates are not enabled yet.
      </Alert>

      {successMessage && (
        <Alert
          severity="success"
          onClose={() => setSuccessMessage('')}
          sx={{ mb: 4, fontSize: '0.8125rem' }}
        >
          {successMessage}
        </Alert>
      )}

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={
            <Button color="inherit" size="small" onClick={loadUsers} disabled={loading}>
              Retry
            </Button>
          }
          sx={{ mb: 4, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <Box
          role="status"
          sx={{
            py: 12,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 3,
          }}
        >
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary">
            Loading user profiles...
          </Typography>
        </Box>
      ) : !error && users.length === 0 ? (
        <Card sx={{ borderColor: 'divider' }}>
          <CardContent sx={{ py: 10, textAlign: 'center' }}>
            <Typography variant="h4" sx={{ mb: 1 }}>
              No User Profiles Found
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 4 }}>
              No user profiles are visible in Supabase yet.
            </Typography>
            <Button
              variant="contained"
              startIcon={<PersonAddOutlinedIcon fontSize="small" />}
              onClick={handleOpenCreate}
            >
              Add User
            </Button>
          </CardContent>
        </Card>
      ) : users.length > 0 ? (
        <>
          {/* Mobile compact cards */}
          <Stack spacing={2} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {users.map((u) => {
              const roleChip = getRoleChipProps(u.role);
              const statusChip = getStatusChipProps(u.is_active);
              return (
                <Card key={u.id} sx={{ borderColor: 'divider' }}>
                  <CardContent sx={{ p: 3, '&:last-child': { pb: 3 } }}>
                    <Stack spacing={2}>
                      <Stack
                        direction="row"
                        spacing={2}
                        sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
                      >
                        <Box>
                          <Typography variant="body1" sx={{ fontWeight: 700 }}>
                            {u.full_name || '—'}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            {u.mobile_number || '—'}
                          </Typography>
                        </Box>
                        <Chip
                          size="small"
                          label={statusChip.label}
                          color={statusChip.color}
                          variant="outlined"
                        />
                      </Stack>
                      <Stack
                        direction="row"
                        spacing={2}
                        sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                      >
                        <Chip
                          size="small"
                          label={roleChip.label}
                          color={roleChip.color}
                        />
                        <Button
                          size="small"
                          variant="outlined"
                          color="inherit"
                          startIcon={<LockResetOutlinedIcon fontSize="small" />}
                          onClick={() => handleOpenReset(u)}
                          sx={{ borderColor: 'divider' }}
                        >
                          Reset Password
                        </Button>
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>

          {/* Desktop table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, borderColor: 'divider', overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Full Name</TableCell>
                    <TableCell>Mobile Number</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {users.map((u) => {
                    const roleChip = getRoleChipProps(u.role);
                    const statusChip = getStatusChipProps(u.is_active);
                    return (
                      <TableRow key={u.id}>
                        <TableCell sx={{ fontWeight: 600 }}>{u.full_name || '—'}</TableCell>
                        <TableCell>{u.mobile_number || '—'}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={roleChip.label}
                            color={roleChip.color}
                          />
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={statusChip.label}
                            color={statusChip.color}
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="outlined"
                            color="inherit"
                            startIcon={<LockResetOutlinedIcon fontSize="small" />}
                            onClick={() => handleOpenReset(u)}
                            sx={{ borderColor: 'divider' }}
                          >
                            Reset Password
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}

      {/* Create User Dialog (OWNER / CUTTING_MASTER only) */}
      <Dialog open={createOpen} onClose={handleCloseCreate} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleCreateSubmit} noValidate>
          <DialogTitle>Add Factory User</DialogTitle>
          <DialogContent>
            <Stack spacing={4} sx={{ pt: 1 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Accounts are created through the trusted <code>admin-create-user</code> Edge Function. Only <strong>OWNER</strong> and <strong>CUTTING_MASTER</strong> roles are allowed.
              </Alert>

              {submitError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                  {submitError}
                </Alert>
              )}

              <TextField
                id="create-user-full-name"
                label="Full Name"
                fullWidth
                required
                value={form.fullName}
                onChange={handleFieldChange('fullName')}
                error={Boolean(fieldErrors.fullName)}
                helperText={fieldErrors.fullName || ''}
                disabled={submitting}
                sx={FIELD_SX}
              />

              <TextField
                id="create-user-mobile"
                label="Mobile Number"
                type="tel"
                placeholder="+919876543210"
                fullWidth
                required
                value={form.mobileNumber}
                onChange={handleFieldChange('mobileNumber')}
                error={Boolean(fieldErrors.mobileNumber)}
                helperText={fieldErrors.mobileNumber || 'Include country code (e.g., +919876543210)'}
                disabled={submitting}
                sx={FIELD_SX}
              />

              <TextField
                id="create-user-password"
                label="Initial Password"
                type={showPassword ? 'text' : 'password'}
                fullWidth
                required
                value={form.password}
                onChange={handleFieldChange('password')}
                error={Boolean(fieldErrors.password)}
                helperText={fieldErrors.password || 'Minimum 8 characters'}
                disabled={submitting}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword((p) => !p)}
                          edge="end"
                          disabled={submitting}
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
                id="create-user-role"
                label="Role"
                select
                fullWidth
                required
                value={form.role}
                onChange={handleFieldChange('role')}
                error={Boolean(fieldErrors.role)}
                helperText={fieldErrors.role || 'ADMIN accounts cannot be created from the UI.'}
                disabled={submitting}
                sx={FIELD_SX}
              >
                {CREATABLE_ROLES.map((r) => (
                  <MenuItem key={r} value={r}>
                    {r === 'CUTTING_MASTER' ? 'CUTTING_MASTER' : 'OWNER'}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 6, pb: 5 }}>
            <Button onClick={handleCloseCreate} disabled={submitting} color="inherit">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={submitting}
              aria-busy={submitting}
            >
              {submitting ? 'Creating...' : 'Create User'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Admin-only Reset Password Dialog (NO OTP) */}
      <Dialog open={Boolean(resetTarget)} onClose={handleCloseReset} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleResetSubmit} noValidate>
          <DialogTitle>Reset User Password</DialogTitle>
          <DialogContent>
            <Stack spacing={4} sx={{ pt: 1 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Resetting password for <strong>{resetTarget?.full_name || '—'}</strong> ({resetTarget?.mobile_number || '—'}, {resetTarget?.role || '—'}). Passwords are never logged or stored in audit records.
              </Alert>

              {resetError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                  {resetError}
                </Alert>
              )}

              <TextField
                id="reset-user-new-password"
                label="New Password"
                type={resetShowPassword ? 'text' : 'password'}
                fullWidth
                required
                value={resetPassword}
                onChange={(event) => {
                  setResetPassword(event.target.value);
                  if (resetFieldErrors.newPassword) {
                    setResetFieldErrors((prev) => ({ ...prev, newPassword: '' }));
                  }
                  if (resetError) setResetError('');
                }}
                error={Boolean(resetFieldErrors.newPassword)}
                helperText={resetFieldErrors.newPassword || 'Minimum 8 characters'}
                disabled={resetSubmitting}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label={resetShowPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setResetShowPassword((p) => !p)}
                          edge="end"
                          disabled={resetSubmitting}
                          sx={{ minWidth: 'auto', minHeight: 'auto', padding: '6px' }}
                        >
                          {resetShowPassword ? (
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
                id="reset-user-reason"
                label="Reason (Optional)"
                placeholder="e.g., User forgot password"
                fullWidth
                value={resetReason}
                onChange={(event) => {
                  setResetReason(event.target.value);
                  if (resetFieldErrors.reason) {
                    setResetFieldErrors((prev) => ({ ...prev, reason: '' }));
                  }
                  if (resetError) setResetError('');
                }}
                error={Boolean(resetFieldErrors.reason)}
                helperText={resetFieldErrors.reason || 'Do not enter the password here.'}
                disabled={resetSubmitting}
                sx={FIELD_SX}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 6, pb: 5 }}>
            <Button onClick={handleCloseReset} disabled={resetSubmitting} color="inherit">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={resetSubmitting}
              aria-busy={resetSubmitting}
            >
              {resetSubmitting ? 'Resetting...' : 'Reset Password'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
