import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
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
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import PersonAddOutlinedIcon from '@mui/icons-material/PersonAddOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  LoadingState,
  MetricTile,
  PageHeader,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultUserManagementService, {
  CREATABLE_ROLES,
  MANAGEABLE_ROLES,
  filterUsers,
  getRoleLabel,
  validateCreateUserInput,
  validateResetPasswordInput,
} from '../../services/userManagementService.js';

function getRoleHelpText(role) {
  if (role === 'ADMIN') return 'Full factory access — manage Designs, stock, issues, returns & users.';
  if (role === 'OWNER') return 'Read-only access to Designs, Godown stock, issues & returns.';
  if (role === 'CUTTING_MASTER') return 'Can view Designs and details only.';
  return '';
}

function roleTone(role) {
  if (role === 'ADMIN') return 'blue';
  if (role === 'OWNER') return 'amber';
  if (role === 'CUTTING_MASTER') return 'lavender';
  return 'neutral';
}

function getInitials(name, mobile) {
  const raw = (name || mobile || 'U').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase();
}

/**
 * Admin-only User Management page.
 * - Uses Supabase Auth Edge Functions (`admin-create-user`, `admin-reset-password`)
 *   and RLS-protected `public.profiles`.
 * - Mobile + Password login only (NO OTP, NO SMS, NO public signup).
 * - Never exposes or stores plain-text passwords.
 */
export default function UserManagementPage({
  role,
  currentUserId = null,
  service = defaultUserManagementService,
}) {
  const isAdmin = role === 'ADMIN';

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(isAdmin);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;

  // Create User dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ fullName: '', mobileNumber: '', password: '', role: 'OWNER' });
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [createErrors, setCreateErrors] = useState({});
  const [createSubmitErr, setCreateSubmitErr] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit User dialog
  const [editTarget, setEditTarget] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('OWNER');
  const [editErr, setEditErr] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset Password dialog
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [resetErr, setResetErr] = useState('');
  const [resetFieldErrs, setResetFieldErrs] = useState({});
  const [resetting, setResetting] = useState(false);

  // Activate / Deactivate confirm dialog
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggleErr, setToggleErr] = useState('');
  const [toggling, setToggling] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError('');
    const res = await service.listUsers();
    if (res.error) {
      setUsers([]);
      setError(res.error);
    } else {
      setUsers(res.data || []);
    }
    setLoading(false);
  }, [isAdmin, service]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const stats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let admins = 0;
    for (const u of users) {
      if (u.is_active) active += 1;
      else inactive += 1;
      if (u.role === 'ADMIN') admins += 1;
    }
    return { total: users.length, active, inactive, admins };
  }, [users]);

  const filtered = useMemo(
    () => filterUsers(users, { search, role: roleFilter, status: statusFilter }),
    [users, search, roleFilter, statusFilter]
  );

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter, statusFilter]);

  const pagedUsers = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6 }}>
        <Card>
          <CardContent sx={{ p: 4, textAlign: 'center' }}>
            <Stack spacing={2} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" fontSize="large" />
              <Typography variant="h4">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only an active Admin can view or manage factory user accounts.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleOpenCreate = () => {
    setCreateForm({ fullName: '', mobileNumber: '+91', password: '', role: 'OWNER' });
    setCreateErrors({});
    setCreateSubmitErr('');
    setShowCreatePwd(false);
    setCreateOpen(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (creating) return;
    setCreateSubmitErr('');
    const validation = validateCreateUserInput(createForm);
    if (!validation.valid) {
      setCreateErrors(validation.errors);
      return;
    }
    setCreateErrors({});
    setCreating(true);
    try {
      const res = await service.createUser(createForm);
      if (!res.success) {
        setCreateErrors(res.fieldErrors || {});
        setCreateSubmitErr(res.error || 'Unable to create user.');
        return;
      }
      setCreateOpen(false);
      setSuccessMsg(`Created ${getRoleLabel(res.data?.role || createForm.role)} account for "${createForm.fullName.trim()}".`);
      await loadUsers();
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEdit = (u) => {
    setEditTarget(u);
    setEditName(u.full_name || '');
    setEditRole(u.role || 'OWNER');
    setEditErr('');
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editTarget || savingEdit) return;
    setEditErr('');
    setSavingEdit(true);
    try {
      const nameChanged = editName.trim() !== (editTarget.full_name || '').trim();
      const roleChanged = editRole !== editTarget.role;

      if (nameChanged) {
        const res = await service.updateUserName({ userId: editTarget.id, fullName: editName });
        if (!res.success) {
          setEditErr(res.error || 'Unable to update user name.');
          return;
        }
      }

      if (roleChanged) {
        const rRes = await service.updateUserAccess({
          userId: editTarget.id,
          role: editRole,
          isActive: null,
          reason: `Role updated to ${editRole}`,
        });
        if (!rRes.success) {
          setEditErr(rRes.error || 'Unable to change user role.');
          await loadUsers();
          return;
        }
      }

      setEditTarget(null);
      setSuccessMsg(`Updated user "${editName.trim()}".`);
      await loadUsers();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (!resetTarget || resetting) return;
    setResetErr('');
    const validation = validateResetPasswordInput({
      userId: resetTarget.id,
      newPassword,
      reason: resetReason,
    });
    if (!validation.valid) {
      setResetFieldErrs(validation.errors);
      return;
    }
    setResetFieldErrs({});
    setResetting(true);
    try {
      const res = await service.resetUserPassword({
        userId: resetTarget.id,
        newPassword,
        reason: resetReason,
      });
      if (!res.success) {
        setResetFieldErrs(res.fieldErrors || {});
        setResetErr(res.error || 'Unable to reset password.');
        return;
      }
      setResetTarget(null);
      setNewPassword('');
      setResetReason('');
      setSuccessMsg(`Password reset successfully for "${resetTarget.full_name || resetTarget.mobile_number}".`);
    } finally {
      setResetting(false);
    }
  };

  const handleToggleConfirm = async () => {
    if (!toggleTarget || toggling) return;
    setToggleErr('');
    setToggling(true);
    try {
      const nextActive = !toggleTarget.is_active;
      const res = await service.updateUserAccess({
        userId: toggleTarget.id,
        isActive: nextActive,
        reason: nextActive ? 'Admin reactivated user' : 'Admin deactivated user',
      });
      if (!res.success) {
        setToggleErr(res.error || 'Unable to update user status.');
        return;
      }
      setToggleTarget(null);
      setSuccessMsg(`${nextActive ? 'Activated' : 'Deactivated'} user "${toggleTarget.full_name || toggleTarget.mobile_number}".`);
      await loadUsers();
    } finally {
      setToggling(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<ManageAccountsOutlinedIcon fontSize="small" />}
        title="User Management"
        subtitle="Manage Admin, Owner, and Cutting Master accounts. Mobile + Password login (no OTP / no public signup)."
        tone="blue"
        actions={
          <>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<RefreshOutlinedIcon fontSize="small" />}
              onClick={loadUsers}
              disabled={loading}
            >
              Refresh
            </Button>
            <Button
              size="small"
              variant="contained"
              startIcon={<PersonAddOutlinedIcon fontSize="small" />}
              onClick={handleOpenCreate}
            >
              Create User
            </Button>
          </>
        }
      />

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2 }}>
          {successMsg}
        </Alert>
      )}
      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.5 }}>
          {friendlyErrorMessage(error, 'Could not load users. Please refresh and try again.')}
        </Alert>
      )}

      {/* KPI Strip */}
      <Grid container spacing={1.5} sx={{ mb: 2.25 }}>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Total Users" value={stats.total} tone="blue" />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Active" value={stats.active} tone="green" />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Inactive" value={stats.inactive} tone={stats.inactive > 0 ? 'amber' : 'neutral'} />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Admins" value={stats.admins} tone="lavender" />
        </Grid>
      </Grid>

      {/* Search & Filters */}
      <SectionCard sx={{ mb: 2.25 }} contentSx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
        <Grid container spacing={1.5} sx={{ alignItems: 'center' }}>
          <Grid size={{ xs: 12, md: 5 }}>
            <TextField
              label="Search by name, mobile number, or role"
              size="small"
              fullWidth
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchOutlinedIcon sx={{ fontSize: 18, color: '#64748b' }} />
                    </InputAdornment>
                  ),
                },
              }}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 7 }}>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {['ALL', ...MANAGEABLE_ROLES].map((r) => (
                <Chip
                  key={r}
                  size="small"
                  label={r === 'ALL' ? 'All Roles' : getRoleLabel(r)}
                  color={roleFilter === r ? 'primary' : 'default'}
                  variant={roleFilter === r ? 'filled' : 'outlined'}
                  clickable
                  onClick={() => setRoleFilter(r)}
                />
              ))}
              {['ALL', 'ACTIVE', 'INACTIVE'].map((st) => (
                <Chip
                  key={st}
                  size="small"
                  label={st === 'ALL' ? 'All Status' : st === 'ACTIVE' ? 'Active' : 'Inactive'}
                  color={statusFilter === st ? 'secondary' : 'default'}
                  variant={statusFilter === st ? 'filled' : 'outlined'}
                  clickable
                  onClick={() => setStatusFilter(st)}
                />
              ))}
            </Stack>
          </Grid>
        </Grid>
      </SectionCard>

      {loading ? (
        <LoadingState label="Loading users..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ManageAccountsOutlinedIcon />}
          title="No Matching Users"
          description="Try clearing your filters or create a new Owner / Cutting Master user."
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <Stack spacing={0.8} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {pagedUsers.map((u) => {
              const isSelf = currentUserId && u.id === currentUserId;
              return (
                <Card key={u.id} sx={{ borderLeft: `4px solid ${u.is_active ? ERP_TONES.green.accent : ERP_TONES.amber.accent}` }}>
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
                        <Avatar sx={{ width: 38, height: 38, fontSize: '0.82rem', fontWeight: 700, backgroundColor: ERP_TONES[roleTone(u.role)].chipBg, color: ERP_TONES[roleTone(u.role)].text }}>
                          {getInitials(u.full_name, u.mobile_number)}
                        </Avatar>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a' }}>
                            {u.full_name || '—'}{isSelf ? ' (You)' : ''}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {u.mobile_number || '—'}
                          </Typography>
                        </Box>
                      </Stack>
                      <StatusPill
                        label={u.is_active ? 'Active' : 'Inactive'}
                        tone={u.is_active ? 'green' : 'amber'}
                      />
                    </Stack>

                    <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                      <StatusPill label={getRoleLabel(u.role)} tone={roleTone(u.role)} variant="outlined" />
                      <Stack direction="row" spacing={0.75}>
                        <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon fontSize="small" />} onClick={() => handleOpenEdit(u)}>
                          Edit
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          color="secondary"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                            setResetReason('');
                            setResetErr('');
                            setResetFieldErrs({});
                            setShowResetPwd(false);
                          }}
                        >
                          <LockResetOutlinedIcon fontSize="small" />
                        </Button>
                        {!isSelf && (
                          <Button
                            size="small"
                            variant="outlined"
                            color={u.is_active ? 'error' : 'success'}
                            onClick={() => {
                              setToggleTarget(u);
                              setToggleErr('');
                            }}
                          >
                            {u.is_active ? 'Deactivate' : 'Activate'}
                          </Button>
                        )}
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
            <CompactPagination
              totalItems={filtered.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Stack>

          {/* Desktop Table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>User Name</TableCell>
                    <TableCell>Mobile Number</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedUsers.map((u) => {
                    const isSelf = currentUserId && u.id === currentUserId;
                    return (
                      <TableRow key={u.id} hover>
                        <TableCell>
                          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                            <Avatar sx={{ width: 32, height: 32, fontSize: '0.75rem', fontWeight: 700, backgroundColor: ERP_TONES[roleTone(u.role)].chipBg, color: ERP_TONES[roleTone(u.role)].text }}>
                              {getInitials(u.full_name, u.mobile_number)}
                            </Avatar>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {u.full_name || '—'}{isSelf ? ' (You)' : ''}
                            </Typography>
                          </Stack>
                        </TableCell>
                        <TableCell sx={{ fontVariantNumeric: 'tabular-nums', color: '#334155' }}>
                          {u.mobile_number || '—'}
                        </TableCell>
                        <TableCell>
                          <StatusPill label={getRoleLabel(u.role)} tone={roleTone(u.role)} />
                        </TableCell>
                        <TableCell>
                          <StatusPill
                            icon={u.is_active ? <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 13 }} /> : <BlockOutlinedIcon sx={{ fontSize: 13 }} />}
                            label={u.is_active ? 'Active' : 'Inactive'}
                            tone={u.is_active ? 'green' : 'amber'}
                          />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={0.75} sx={{ justifyContent: 'flex-end' }}>
                            <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon fontSize="small" />} onClick={() => handleOpenEdit(u)} sx={{ minHeight: 30 }}>
                              Edit
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="secondary"
                              startIcon={<LockResetOutlinedIcon fontSize="small" />}
                              onClick={() => {
                                setResetTarget(u);
                                setNewPassword('');
                                setResetReason('');
                                setResetErr('');
                                setResetFieldErrs({});
                                setShowResetPwd(false);
                              }}
                              sx={{ minHeight: 30 }}
                            >
                              Reset Password
                            </Button>
                            {!isSelf && (
                              <Button
                                size="small"
                                variant="outlined"
                                color={u.is_active ? 'error' : 'success'}
                                onClick={() => {
                                  setToggleTarget(u);
                                  setToggleErr('');
                                }}
                                sx={{ minHeight: 30 }}
                              >
                                {u.is_active ? 'Deactivate' : 'Activate'}
                              </Button>
                            )}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <CompactPagination
              totalItems={filtered.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Card>
        </>
      )}

      {/* Create User Dialog */}
      <Dialog open={createOpen} onClose={() => !creating && setCreateOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleCreateSubmit} noValidate>
          <DialogTitle sx={{ backgroundColor: ERP_TONES.blue.bg, color: ERP_TONES.blue.text, borderBottom: `1px solid ${ERP_TONES.blue.border}` }}>
            Create New User
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Alert severity="info">
                Creates a login with <strong>Mobile Number + Password</strong> directly. No OTP, no SMS, no public signup.
              </Alert>
              {createSubmitErr && <Alert severity="error" role="alert">{createSubmitErr}</Alert>}

              <TextField
                label="Full Name"
                size="small"
                fullWidth
                required
                value={createForm.fullName}
                onChange={(e) => setCreateForm((p) => ({ ...p, fullName: e.target.value }))}
                error={Boolean(createErrors.fullName)}
                helperText={createErrors.fullName || ''}
                disabled={creating}
              />
              <TextField
                label="Mobile Number (E.164)"
                size="small"
                fullWidth
                required
                placeholder="+919876543210"
                value={createForm.mobileNumber}
                onChange={(e) => setCreateForm((p) => ({ ...p, mobileNumber: e.target.value }))}
                error={Boolean(createErrors.mobileNumber)}
                helperText={createErrors.mobileNumber || 'Include country code (e.g., +919876543210)'}
                disabled={creating}
              />
              <TextField
                label="Role"
                select
                size="small"
                fullWidth
                value={createForm.role}
                onChange={(e) => setCreateForm((p) => ({ ...p, role: e.target.value }))}
                error={Boolean(createErrors.role)}
                helperText={createErrors.role || getRoleHelpText(createForm.role) || 'Admin accounts can only be created server-side.'}
                disabled={creating}
              >
                {CREATABLE_ROLES.map((r) => (
                  <MenuItem key={r} value={r}>{getRoleLabel(r)}</MenuItem>
                ))}
              </TextField>
              <TextField
                label="Initial Password"
                type={showCreatePwd ? 'text' : 'password'}
                size="small"
                fullWidth
                required
                value={createForm.password}
                onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                error={Boolean(createErrors.password)}
                helperText={createErrors.password || 'Minimum 8 characters. Never stored in plain text.'}
                disabled={creating}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton size="small" onClick={() => setShowCreatePwd((p) => !p)}>
                          {showCreatePwd ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button color="inherit" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating}>
              {creating ? 'Creating...' : 'Create User'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog open={Boolean(editTarget)} onClose={() => !savingEdit && setEditTarget(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleEditSubmit} noValidate>
          <DialogTitle sx={{ backgroundColor: ERP_TONES.blue.bg, color: ERP_TONES.blue.text, borderBottom: `1px solid ${ERP_TONES.blue.border}` }}>
            Edit User Details
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {editErr && <Alert severity="error" role="alert">{editErr}</Alert>}
              <TextField
                label="Mobile Number"
                size="small"
                fullWidth
                value={editTarget?.mobile_number || ''}
                slotProps={{ input: { readOnly: true } }}
                helperText="Protected login identifier"
              />
              <TextField
                label="Full Name"
                size="small"
                fullWidth
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={savingEdit}
              />
              <TextField
                label="Role"
                select
                size="small"
                fullWidth
                value={editRole}
                onChange={(e) => setEditRole(e.target.value)}
                disabled={savingEdit}
                helperText={getRoleHelpText(editRole) || 'Changing a role updates what this user can access.'}
              >
                {MANAGEABLE_ROLES.map((r) => (
                  <MenuItem key={r} value={r}>{getRoleLabel(r)}</MenuItem>
                ))}
              </TextField>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button color="inherit" onClick={() => setEditTarget(null)} disabled={savingEdit}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={savingEdit}>
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog open={Boolean(resetTarget)} onClose={() => !resetting && setResetTarget(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleResetSubmit} noValidate>
          <DialogTitle sx={{ backgroundColor: ERP_TONES.lavender.bg, color: ERP_TONES.lavender.text, borderBottom: `1px solid ${ERP_TONES.lavender.border}` }}>
            Reset Password — {resetTarget?.full_name || resetTarget?.mobile_number}
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Alert severity="info">
                Updates password securely via Supabase Auth server function. Audit log records the reset without the password.
              </Alert>
              {resetErr && <Alert severity="error" role="alert">{resetErr}</Alert>}
              <TextField
                label="New Password"
                type={showResetPwd ? 'text' : 'password'}
                size="small"
                fullWidth
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                error={Boolean(resetFieldErrs.newPassword)}
                helperText={resetFieldErrs.newPassword || 'Minimum 8 characters'}
                disabled={resetting}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton size="small" onClick={() => setShowResetPwd((p) => !p)}>
                          {showResetPwd ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <TextField
                label="Reason (Optional)"
                size="small"
                fullWidth
                placeholder="e.g., User forgot password"
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                error={Boolean(resetFieldErrs.reason)}
                helperText={resetFieldErrs.reason || ''}
                disabled={resetting}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button color="inherit" onClick={() => setResetTarget(null)} disabled={resetting}>Cancel</Button>
            <Button type="submit" variant="contained" color="secondary" disabled={resetting}>
              {resetting ? 'Resetting...' : 'Reset Password'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Activate / Deactivate Confirmation Dialog */}
      <Dialog open={Boolean(toggleTarget)} onClose={() => !toggling && setToggleTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle
          sx={{
            backgroundColor: toggleTarget?.is_active ? ERP_TONES.red.bg : ERP_TONES.green.bg,
            color: toggleTarget?.is_active ? ERP_TONES.red.text : ERP_TONES.green.text,
            borderBottom: `1px solid ${toggleTarget?.is_active ? ERP_TONES.red.border : ERP_TONES.green.border}`,
          }}
        >
          {toggleTarget?.is_active ? 'Deactivate User Account?' : 'Activate User Account?'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {toggleTarget?.is_active
                ? `Deactivating "${toggleTarget?.full_name || toggleTarget?.mobile_number}" will block their login and API access until reactivated.`
                : `Activating "${toggleTarget?.full_name || toggleTarget?.mobile_number}" will restore their factory app access.`}
            </Typography>
            {toggleErr && <Alert severity="error" role="alert">{toggleErr}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setToggleTarget(null)} disabled={toggling}>Cancel</Button>
          <Button
            variant="contained"
            color={toggleTarget?.is_active ? 'error' : 'success'}
            onClick={handleToggleConfirm}
            disabled={toggling}
          >
            {toggling ? 'Updating...' : toggleTarget?.is_active ? 'Deactivate' : 'Activate'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
