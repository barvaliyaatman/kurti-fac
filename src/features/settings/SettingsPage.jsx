import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import StraightenOutlinedIcon from '@mui/icons-material/StraightenOutlined';
import TableRowsOutlinedIcon from '@mui/icons-material/TableRowsOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import {
  ERP_TONES,
  EmptyState,
  InfoDatum,
  LoadingState,
  PageHeader,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultSizeCombinationService from '../../services/sizeCombinationService.js';
import defaultUserManagementService, { getRoleLabel } from '../../services/userManagementService.js';
import SizeCombinationDialog from './SizeCombinationDialog.jsx';

const DESIGN_VIEW_PREF_KEY = 'kurti_erp_design_register_view';

export function getSavedDesignRegisterView() {
  try {
    const val = globalThis.localStorage?.getItem(DESIGN_VIEW_PREF_KEY);
    return val === 'table' ? 'table' : 'cards';
  } catch {
    return 'cards';
  }
}

export default function SettingsPage({
  user = null,
  profile = null,
  role = null,
  sizeCombinationService = defaultSizeCombinationService,
  userService = defaultUserManagementService,
  onProfileUpdated = null,
}) {
  const isAdmin = role === 'ADMIN';

  const [tab, setTab] = useState('SIZES'); // 'SIZES' | 'ACCOUNT' | 'APP' | 'PREFS'
  const [combinations, setCombinations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Size Combination Dialogs
  const [comboDialogOpen, setComboDialogOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteErr, setDeleteErr] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState('');

  // Account Profile Update (Admin permitted full_name update)
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [savingName, setSavingName] = useState(false);
  const [nameErr, setNameErr] = useState('');

  // Real Interface Preference (persisted in localStorage)
  const [defaultDesignView, setDefaultDesignView] = useState(getSavedDesignRegisterView);

  useEffect(() => {
    setFullName(profile?.full_name || '');
  }, [profile?.full_name]);

  const loadCombinations = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await sizeCombinationService.listSizeCombinations({ includeInactive: true });
    if (res.error) {
      setCombinations([]);
      setError(res.error.message || 'Unable to load Size Combinations.');
    } else {
      setCombinations(res.data || []);
    }
    setLoading(false);
  }, [sizeCombinationService]);

  useEffect(() => {
    loadCombinations();
  }, [loadCombinations]);

  const handleToggleActive = async (combo) => {
    if (!isAdmin || togglingId) return;
    setTogglingId(combo.id);
    setError('');
    setSuccessMsg('');
    try {
      const nextActive = !combo.is_active;
      const res = await sizeCombinationService.updateSizeCombination(
        combo.id,
        { label: combo.label, sizes: combo.sizes, isActive: nextActive, reason: nextActive ? 'Activated' : 'Deactivated' },
        { existingCombinations: combinations }
      );
      if (!res.success) {
        setError(res.error || 'Unable to update Size Combination status.');
        return;
      }
      setSuccessMsg(`${nextActive ? 'Activated' : 'Deactivated'} Size Combination "${combo.label}".`);
      await loadCombinations();
    } finally {
      setTogglingId('');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!isAdmin || !deleteTarget || deleting) return;
    setDeleteErr('');
    setDeleting(true);
    try {
      const res = await sizeCombinationService.deleteSizeCombination(deleteTarget.id, {
        reason: 'Deleted unused Size Combination from Settings',
      });
      if (!res.success) {
        setDeleteErr(res.error || 'Unable to delete Size Combination.');
        return;
      }
      setSuccessMsg(`Deleted unused Size Combination "${deleteTarget.label}".`);
      setDeleteTarget(null);
      await loadCombinations();
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveProfileName = async (e) => {
    e.preventDefault();
    if (!isAdmin || !profile?.id || savingName) return;
    setNameErr('');
    setSuccessMsg('');
    setSavingName(true);
    try {
      const res = await userService.updateUserName({ userId: profile.id, fullName });
      if (!res.success) {
        setNameErr(res.error || 'Unable to update name.');
        return;
      }
      setSuccessMsg('Updated your account display name.');
      onProfileUpdated?.(res.data);
    } finally {
      setSavingName(false);
    }
  };

  const handleDesignViewChange = (_e, nextView) => {
    if (!nextView) return;
    setDefaultDesignView(nextView);
    try {
      globalThis.localStorage?.setItem(DESIGN_VIEW_PREF_KEY, nextView);
      setSuccessMsg(`Default Design Register layout set to ${nextView === 'table' ? 'Table View' : 'Card Grid'}.`);
    } catch {
      // Ignore storage failures on private browsing
    }
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      <PageHeader
        icon={<SettingsOutlinedIcon fontSize="small" />}
        title="Settings"
        subtitle="Manage reusable Size Combinations, account details, active ERP policies, and display preferences."
        tone="lavender"
        actions={
          tab === 'SIZES' && (
            <>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<RefreshOutlinedIcon fontSize="small" />}
                onClick={loadCombinations}
                disabled={loading}
              >
                Refresh
              </Button>
              {isAdmin && (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<AddOutlinedIcon fontSize="small" />}
                  onClick={() => {
                    setEditingCombo(null);
                    setComboDialogOpen(true);
                  }}
                >
                  Add Combination
                </Button>
              )}
            </>
          )
        }
      />

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2 }}>
          {successMsg}
        </Alert>
      )}
      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.5 }}>
          {friendlyErrorMessage(error, 'Could not load settings. Please refresh and try again.')}
        </Alert>
      )}

      <Card sx={{ mb: 1.5 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ px: 1 }}>
          <Tab value="SIZES" icon={<StraightenOutlinedIcon fontSize="small" />} iconPosition="start" label="Size Combinations" />
          <Tab value="ACCOUNT" icon={<PersonOutlineOutlinedIcon fontSize="small" />} iconPosition="start" label="Account" />
          <Tab value="APP" icon={<SecurityOutlinedIcon fontSize="small" />} iconPosition="start" label="Application Settings" />
          <Tab value="PREFS" icon={<TuneOutlinedIcon fontSize="small" />} iconPosition="start" label="Interface Preferences" />
        </Tabs>
      </Card>

      {/* 1. SIZE COMBINATIONS */}
      {tab === 'SIZES' && (
        <Stack spacing={2}>
          {!isAdmin && (
            <Alert severity="info">
              You have read-only access to Size Combinations. Only an active Admin can add, edit, deactivate, or delete combinations.
            </Alert>
          )}

          {loading ? (
            <LoadingState label="Loading Size Combinations..." />
          ) : combinations.length === 0 ? (
            <EmptyState
              icon={<StraightenOutlinedIcon />}
              title="No Size Combinations"
              description="Create reusable ordered ranges like M-XXL, M-3XL, or L-3XL for use in Designs."
            />
          ) : (
            <Grid container spacing={1.25}>
              {combinations.map((sc) => {
                const inUse = Number(sc.usage_count || 0) > 0;
                return (
                  <Grid key={sc.id} size={{ xs: 12, sm: 6, md: 4 }}>
                    <Card
                      sx={{
                        height: '100%',
                        borderLeft: `4px solid ${sc.is_active ? ERP_TONES.blue.accent : ERP_TONES.neutral.accent}`,
                      }}
                    >
                      <CardContent sx={{ p: 1.35, '&:last-child': { pb: 1.35 }, display: 'flex', flexDirection: 'column', gap: 1, height: '100%' }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                          <Typography variant="body1" sx={{ fontWeight: 800, color: '#172033' }}>
                            {sc.label}
                          </Typography>
                          <StatusPill
                            label={sc.is_active ? 'Active' : 'Inactive'}
                            tone={sc.is_active ? 'green' : 'neutral'}
                          />
                        </Stack>

                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                          {(sc.sizes || []).map((sz) => (
                            <Chip
                              key={sz}
                              size="small"
                              label={sz}
                              sx={{ backgroundColor: ERP_TONES.lavender.bg, color: ERP_TONES.lavender.text, border: `1px solid ${ERP_TONES.lavender.border}`, height: 22 }}
                            />
                          ))}
                        </Stack>

                        <Typography variant="caption" color="text.secondary">
                          {inUse ? `Used in ${sc.usage_count} Design Color(s)` : 'Unused — safe to delete'}
                        </Typography>

                        {isAdmin && (
                          <Stack direction="row" spacing={0.75} sx={{ mt: 'auto', pt: 0.5, alignItems: 'center', justifyContent: 'space-between' }}>
                            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                              <Switch
                                size="small"
                                checked={sc.is_active}
                                disabled={togglingId === sc.id}
                                onChange={() => handleToggleActive(sc)}
                                inputProps={{ 'aria-label': `Toggle ${sc.label} active` }}
                              />
                              <Typography variant="caption" color="text.secondary">
                                {sc.is_active ? 'On' : 'Off'}
                              </Typography>
                            </Stack>

                            <Stack direction="row" spacing={0.75}>
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={() => {
                                  setEditingCombo(sc);
                                  setComboDialogOpen(true);
                                }}
                                sx={{ minHeight: 30, px: 1.25 }}
                              >
                                <EditOutlinedIcon sx={{ fontSize: 15 }} />
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                color="error"
                                disabled={inUse}
                                onClick={() => {
                                  setDeleteTarget(sc);
                                  setDeleteErr('');
                                }}
                                title={inUse ? 'Cannot delete while used by existing Design Colors' : 'Delete unused combination'}
                                sx={{ minHeight: 30, px: 1.25 }}
                              >
                                <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
                              </Button>
                            </Stack>
                          </Stack>
                        )}
                      </CardContent>
                    </Card>
                  </Grid>
                );
              })}
            </Grid>
          )}
        </Stack>
      )}

      {/* 2. ACCOUNT / PROFILE SETTINGS */}
      {tab === 'ACCOUNT' && (
        <SectionCard
          title="Account Information"
          subtitle="Your current factory login profile and role."
          icon={<PersonOutlineOutlinedIcon fontSize="small" />}
          headerTone="blue"
        >
          <Grid container spacing={2} sx={{ mb: isAdmin ? 2.5 : 0 }}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <InfoDatum label="Display Name" value={profile?.full_name || '—'} />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <InfoDatum label="Mobile Number" value={profile?.mobile_number || user?.phone || '—'} />
            </Grid>
            <Grid size={{ xs: 6, sm: 2 }}>
              <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', display: 'block', mb: 0.4 }}>Role</Typography>
              <StatusPill label={getRoleLabel(role)} tone={role === 'ADMIN' ? 'blue' : role === 'OWNER' ? 'amber' : 'lavender'} />
            </Grid>
            <Grid size={{ xs: 6, sm: 2 }}>
              <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', display: 'block', mb: 0.4 }}>Status</Typography>
              <StatusPill label={profile?.is_active !== false ? 'Active' : 'Inactive'} tone={profile?.is_active !== false ? 'green' : 'amber'} />
            </Grid>
          </Grid>

          {isAdmin ? (
            <>
              <Divider sx={{ my: 2 }} />
              <Box component="form" onSubmit={handleSaveProfileName} noValidate>
                <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.25 }}>
                  Update Display Name
                </Typography>
                {nameErr && <Alert severity="error" sx={{ mb: 1.5 }}>{nameErr}</Alert>}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}>
                  <TextField
                    label="Full Name"
                    size="small"
                    fullWidth
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    disabled={savingName}
                    sx={{ maxWidth: 380 }}
                  />
                  <Button type="submit" variant="contained" disabled={savingName} sx={{ minHeight: 38 }}>
                    {savingName ? 'Saving...' : 'Save Name'}
                  </Button>
                </Stack>
              </Box>
            </>
          ) : (
            <Alert severity="info" sx={{ mt: 2 }}>
              Account details and passwords are managed by your factory Admin.
            </Alert>
          )}
        </SectionCard>
      )}

      {/* 3. APPLICATION SETTINGS (Active Verified Rules — Zero Fake Toggles) */}
      {tab === 'APP' && (
        <SectionCard
          title="Active Application Policies"
          subtitle="Read-only summary of confirmed Kurti Factory ERP system rules."
          icon={<SecurityOutlinedIcon fontSize="small" />}
          headerTone="neutral"
        >
          <Stack spacing={1.5} divider={<Divider flexItem />}>
            {[
              { label: 'Authentication Policy', desc: 'Mobile Number + Password only. No OTP, no SMS, no public signup.', badge: 'Active', tone: 'green' },
              { label: 'Password Reset', desc: 'Admin-only via protected server endpoint. Passwords are never stored in plain text.', badge: 'Protected', tone: 'blue' },
              { label: 'Design Isolation', desc: 'Design Numbers like 2005, 2005-2, and 2005-3 remain strictly separate with auto-suffixing.', badge: 'Enforced', tone: 'blue' },
              { label: 'Stock Ledger Safety', desc: 'Append-only immutable ledger with reversal/repost for safe Fabric Entry edits & deletes.', badge: 'Enforced', tone: 'green' },
              { label: 'Neck & Dupatta Routing', desc: 'Direct issue from Godown Main Fabric. Dupatta → Embroidery only; Neck → Embroidery / Khatli.', badge: 'Active', tone: 'lavender' },
            ].map((item) => (
              <Stack
                key={item.label}
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
              >
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>{item.label}</Typography>
                  <Typography variant="caption" color="text.secondary">{item.desc}</Typography>
                </Box>
                <StatusPill label={item.badge} tone={item.tone} />
              </Stack>
            ))}
          </Stack>
        </SectionCard>
      )}

      {/* 4. INTERFACE PREFERENCES */}
      {tab === 'PREFS' && (
        <SectionCard
          title="Interface Preferences"
          subtitle="Saved locally in your browser."
          icon={<TuneOutlinedIcon fontSize="small" />}
          headerTone="white"
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>
                Default Design Register View (Desktop)
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Choose whether Design Register opens as a Card Grid or Table on desktop screens.
              </Typography>
            </Box>

            <ToggleButtonGroup
              exclusive
              size="small"
              value={defaultDesignView}
              onChange={handleDesignViewChange}
              aria-label="Default Design Register view"
            >
              <ToggleButton value="cards" sx={{ px: 2, gap: 0.75, textTransform: 'none' }}>
                <GridViewOutlinedIcon fontSize="small" />
                Cards
              </ToggleButton>
              <ToggleButton value="table" sx={{ px: 2, gap: 0.75, textTransform: 'none' }}>
                <TableRowsOutlinedIcon fontSize="small" />
                Table
              </ToggleButton>
            </ToggleButtonGroup>
          </Stack>
        </SectionCard>
      )}

      {/* Size Combination Add/Edit Dialog */}
      <SizeCombinationDialog
        open={comboDialogOpen}
        onClose={() => {
          setComboDialogOpen(false);
          setEditingCombo(null);
        }}
        editingCombination={editingCombo}
        existingCombinations={combinations}
        service={sizeCombinationService}
        onSaved={async () => {
          setSuccessMsg(editingCombo ? 'Updated Size Combination.' : 'Created new Size Combination.');
          await loadCombinations();
        }}
      />

      {/* Safe Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ backgroundColor: ERP_TONES.red.bg, color: ERP_TONES.red.text, borderBottom: `1px solid ${ERP_TONES.red.border}` }}>
          Delete Size Combination?
        </DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              Permanently remove unused Size Combination <strong>{deleteTarget?.label}</strong>?
            </Typography>
            {deleteErr && <Alert severity="error" role="alert">{deleteErr}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button>
          <Button variant="contained" color="error" onClick={handleDeleteConfirm} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
