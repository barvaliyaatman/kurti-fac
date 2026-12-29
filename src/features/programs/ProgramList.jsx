import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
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
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import RestoreFromTrashOutlinedIcon from '@mui/icons-material/RestoreFromTrashOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { InputAdornment } from '@mui/material';
import {
  ERP_TONES,
  EmptyState,
  LoadingState,
  PageHeader,
  SectionCard,
  StatusPill,
} from '../../components/ErpUi.jsx';
import defaultColorService from '../../services/colorService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultProgramService, {
  buildDesignListSummaries,
} from '../../services/programService.js';
import {
  buildDesignFabricMetaMap,
  getFabricAvailabilityStatus,
} from '../../services/workflowSummaryService.js';
import DeleteDesignDialog from './DeleteDesignDialog.jsx';

const FIELD_SX = {
  '& .MuiInputLabel-root': {
    textTransform: 'none',
    letterSpacing: 'normal',
    marginBottom: 0,
    fontSize: '0.8125rem',
    fontWeight: 500,
  },
  '& .MuiOutlinedInput-root': { backgroundColor: '#ffffff' },
  '& .MuiOutlinedInput-input, & .MuiOutlinedInput-input:focus': {
    border: 'none',
    boxShadow: 'none',
    backgroundColor: 'transparent',
    padding: '8px 12px',
  },
};

function statusChipProps(status) {
  return status === 'CLOSED'
    ? { label: 'Closed', color: 'default' }
    : { label: 'Active', color: 'success' };
}

/**
 * Supabase-backed Program Master List.
 * - Strictly separates 2005, 2005-2, and 2005-3 (exact Program Number search).
 * - ADMIN: create & edit Programs.
 * - OWNER & CUTTING_MASTER: read-only access.
 */
function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

function formatGodownCompact(gs) {
  if (!gs || !gs.has_stock) return 'No stock';
  const parts = [];
  if (gs.general_meters > 0) parts.push(`Gen ${gs.general_meters.toFixed(0)}m`);
  if (gs.neck_meters > 0) parts.push(`Neck ${gs.neck_meters.toFixed(0)}m`);
  if (gs.dupatta_meters > 0) parts.push(`Dup ${gs.dupatta_meters.toFixed(0)}m`);
  if (gs.neck_pcs > 0) parts.push(`N:${gs.neck_pcs}pcs`);
  if (gs.dupatta_pcs > 0) parts.push(`D:${gs.dupatta_pcs}pcs`);
  return parts.join(' · ') || 'No stock';
}

export default function ProgramList({
  role = null,
  canManagePrograms = false,
  onSelectProgram,
  onNewProgram,
  onEditProgram,
  onProgramsChanged,
  service = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  godownService = defaultGodownService,
  refreshKey = 0,
  showNewButton = true,
  showRecycleBinButton = true,
}) {
  const canViewGodown = role === 'ADMIN' || role === 'OWNER' || canManagePrograms;

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [exactProgramCode, setExactProgramCode] = useState('');
  const [partyName, setPartyName] = useState('');
  const [status, setStatus] = useState('ALL');

  // Admin-only soft-delete & Recycle Bin
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [showRecycleBin, setShowRecycleBin] = useState(false);
  const [deletedPrograms, setDeletedPrograms] = useState([]);
  const [recycleError, setRecycleError] = useState('');
  const [recycleLoading, setRecycleLoading] = useState(false);
  const [restoringId, setRestoringId] = useState('');

  const loadPrograms = useCallback(async () => {
    setLoading(true);
    setError('');
    const [progRes, colRes, stockRes, rcptRes] = await Promise.all([
      service.listPrograms(),
      colorService.listAllProgramColors(),
      canViewGodown ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewGodown ? fabricService.listFabricReceipts({ status: 'ASSIGNED' }) : Promise.resolve({ data: [], error: null }),
    ]);

    if (progRes.error) {
      setPrograms([]);
      setError(progRes.error.message || 'Unable to load Designs.');
    } else {
      setPrograms(progRes.data || []);
    }
    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setReceipts(rcptRes?.error ? [] : (rcptRes?.data || []));
    setLoading(false);
  }, [service, colorService, fabricService, godownService, canViewGodown]);

  const loadRecycleBin = useCallback(async () => {
    if (!canManagePrograms) return;
    setRecycleLoading(true);
    setRecycleError('');
    const res = await service.listDeletedPrograms();
    if (res.error) {
      setDeletedPrograms([]);
      setRecycleError(res.error.message || 'Unable to load Recycle Bin.');
    } else {
      setDeletedPrograms(res.data || []);
    }
    setRecycleLoading(false);
  }, [canManagePrograms, service]);

  useEffect(() => {
    loadPrograms();
  }, [loadPrograms, refreshKey]);

  useEffect(() => {
    if (showRecycleBin && canManagePrograms) {
      loadRecycleBin();
    }
  }, [showRecycleBin, canManagePrograms, loadRecycleBin, refreshKey]);

  const handleRestore = async (prog) => {
    if (restoringId) return;
    setRestoringId(prog.id);
    setRecycleError('');
    setFeedback('');
    try {
      const res = await service.restoreProgram(prog.id);
      if (!res.success) {
        setRecycleError(res.error || 'Unable to restore Design.');
        return;
      }
      setFeedback(`Restored Design "${prog.program_code}" from Recycle Bin.`);
      await Promise.all([loadPrograms(), loadRecycleBin()]);
      onProgramsChanged?.();
    } finally {
      setRestoringId('');
    }
  };

  const summarizedPrograms = useMemo(
    () => buildDesignListSummaries({ programs, programColors, godownRows }),
    [programs, programColors, godownRows]
  );

  const fabricTypesByProgram = useMemo(
    () => buildDesignFabricMetaMap(godownRows, receipts),
    [godownRows, receipts]
  );

  const filtered = useMemo(() => {
    const qCode = exactProgramCode.trim().toLowerCase();
    const qParty = partyName.trim().toLowerCase();
    return summarizedPrograms.filter((p) => {
      if (status !== 'ALL' && p.status !== status) return false;
      if (qCode && !(p.program_code || '').toLowerCase().includes(qCode)) return false;
      if (qParty && !(p.party_name || '').toLowerCase().includes(qParty)) return false;
      return true;
    });
  }, [summarizedPrograms, exactProgramCode, partyName, status]);

function availabilityTone(color) {
  if (color === 'success') return 'green';
  if (color === 'warning') return 'amber';
  if (color === 'info') return 'blue';
  return 'neutral';
}

  const hasFilters = Boolean(exactProgramCode.trim() || partyName.trim() || status !== 'ALL');

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<ListAltOutlinedIcon fontSize="small" />}
        title="Design Register"
        subtitle="Browse, search, and open complete Fabric Diary details for every Design."
        tone="blue"
        badges={<StatusPill label={`${filtered.length} design(s)`} tone="neutral" />}
        actions={
          <>
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<RefreshOutlinedIcon fontSize="small" />}
              onClick={loadPrograms}
              disabled={loading}
            >
              Refresh
            </Button>
            {showRecycleBinButton && canManagePrograms && (
              <Button
                size="small"
                variant={showRecycleBin ? 'contained' : 'outlined'}
                color={showRecycleBin ? 'warning' : 'inherit'}
                startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                onClick={() => setShowRecycleBin((prev) => !prev)}
              >
                Recycle Bin
              </Button>
            )}
            {showNewButton && canManagePrograms && typeof onNewProgram === 'function' && (
              <Button
                size="small"
                variant="contained"
                startIcon={<AddOutlinedIcon fontSize="small" />}
                onClick={onNewProgram}
              >
                New Design
              </Button>
            )}
          </>
        }
      />

      {feedback && (
        <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
          {feedback}
        </Alert>
      )}

      {showRecycleBin && canManagePrograms && (
        <Card variant="outlined" sx={{ mb: 3, borderLeft: '3px solid', borderLeftColor: 'warning.main' }}>
          <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
              <Typography variant="body1" sx={{ fontWeight: 700 }}>
                Recycle Bin — Soft-Deleted Designs
              </Typography>
              <Button size="small" color="inherit" onClick={() => setShowRecycleBin(false)}>
                Close
              </Button>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
              Permanent deletion is disabled here. Restore a Design to make it active again.
            </Typography>
            {recycleError && (
              <Alert severity="error" sx={{ mb: 1.5, fontSize: '0.8125rem' }}>
                {recycleError}
              </Alert>
            )}
            {recycleLoading ? (
              <Box sx={{ py: 3, textAlign: 'center' }}><CircularProgress size={20} /></Box>
            ) : deletedPrograms.length === 0 ? (
              <Typography variant="body2" color="text.secondary">Recycle Bin is empty.</Typography>
            ) : (
              <Stack spacing={1}>
                {deletedPrograms.map((dp) => (
                  <Stack
                    key={dp.id}
                    direction={{ xs: 'column', sm: 'row' }}
                    sx={{
                      p: 1.5,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: '8px',
                      justifyContent: 'space-between',
                      alignItems: { xs: 'flex-start', sm: 'center' },
                      gap: 1,
                    }}
                  >
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        Design {dp.program_code} · {dp.party_name || 'No Party'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Reason: {dp.delete_reason || '—'}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="outlined"
                      color="success"
                      startIcon={<RestoreFromTrashOutlinedIcon fontSize="small" />}
                      onClick={() => handleRestore(dp)}
                      disabled={restoringId === dp.id}
                    >
                      {restoringId === dp.id ? 'Restoring...' : 'Restore'}
                    </Button>
                  </Stack>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>
      )}

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadPrograms}>Retry</Button>}
          sx={{ mb: 3, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}

      {/* Search & Filter Bar */}
      <SectionCard sx={{ mb: 2.5 }} contentSx={{ p: { xs: 1.75, sm: 2 }, '&:last-child': { pb: { xs: 1.75, sm: 2 } } }}>
        <Grid container spacing={1.5} sx={{ alignItems: 'center' }}>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField
              id="program-search-exact"
              label="Search Design No."
              size="small"
              fullWidth
              placeholder="e.g., 2005"
              value={exactProgramCode}
              onChange={(e) => setExactProgramCode(e.target.value)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchOutlinedIcon sx={{ fontSize: 18, color: '#64748b' }} />
                    </InputAdornment>
                  ),
                },
              }}
              sx={FIELD_SX}
            />
          </Grid>

          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField
              id="program-filter-party"
              label="Party Name"
              size="small"
              fullWidth
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              sx={FIELD_SX}
            />
          </Grid>

          <Grid size={{ xs: hasFilters ? 8 : 12, sm: hasFilters ? 3 : 4 }}>
            <TextField
              id="program-filter-status"
              label="Status"
              select
              size="small"
              fullWidth
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              sx={FIELD_SX}
            >
              <MenuItem value="ALL">All</MenuItem>
              <MenuItem value="ACTIVE">Active</MenuItem>
              <MenuItem value="CLOSED">Closed</MenuItem>
            </TextField>
          </Grid>

          {hasFilters && (
            <Grid size={{ xs: 4, sm: 1 }}>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                onClick={() => {
                  setExactProgramCode('');
                  setPartyName('');
                  setStatus('ALL');
                }}
                sx={{ minHeight: 36, width: '100%' }}
              >
                Clear
              </Button>
            </Grid>
          )}
        </Grid>
      </SectionCard>

      {loading ? (
        <LoadingState label="Loading Designs..." />
      ) : !error && filtered.length === 0 ? (
        <EmptyState
          icon={<ListAltOutlinedIcon />}
          title="No Designs Found"
          description={
            programs.length === 0
              ? 'No Designs have been created yet.'
              : 'No Design matches your search or filter criteria.'
          }
          action={
            canManagePrograms && programs.length === 0 && typeof onNewProgram === 'function' ? (
              <Button
                variant="contained"
                startIcon={<AddOutlinedIcon fontSize="small" />}
                onClick={onNewProgram}
              >
                New Design
              </Button>
            ) : null
          }
        />
      ) : filtered.length > 0 ? (
        <>
          {/* Mobile compact cards */}
          <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {filtered.map((p) => {
              const avail = getFabricAvailabilityStatus(p);
              const tone = availabilityTone(avail.color);
              const fts = fabricTypesByProgram.get(p.id) || [];
              return (
                <Card
                  key={p.id}
                  onClick={() => onSelectProgram?.(p.id)}
                  sx={{
                    cursor: 'pointer',
                    borderLeft: `4px solid ${ERP_TONES[tone].accent}`,
                    '&:hover': { borderColor: '#cbd5e1' },
                  }}
                >
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body1" sx={{ fontWeight: 800, color: '#0f172a' }}>
                          Design {p.program_code}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {p.party_name || 'No Party'} · {p.program_date || '—'}
                          {p.length_type ? ` · ${p.length_type === 'SHORT' ? 'Short' : 'Long'}` : ''}
                        </Typography>
                      </Box>
                      <StatusPill label={avail.label} tone={tone} />
                    </Stack>

                    <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, flexWrap: 'wrap', rowGap: 0.5 }}>
                      <StatusPill label={`${p.total_colors} Colors`} tone="lavender" variant="outlined" />
                      {p.total_pcs !== null && p.total_pcs !== undefined && (
                        <StatusPill label={`${p.total_pcs} PCS`} tone="blue" variant="outlined" />
                      )}
                      {fts.map((ft) => (
                        <Chip key={ft} size="small" label={ft} sx={{ height: 22, backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }} />
                      ))}
                    </Stack>

                    <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        startIcon={<VisibilityOutlinedIcon fontSize="small" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectProgram?.(p.id);
                        }}
                        sx={{ flex: 1, minHeight: 34 }}
                      >
                        Details
                      </Button>
                      {canManagePrograms && typeof onEditProgram === 'function' && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<EditOutlinedIcon fontSize="small" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditProgram(p.id);
                          }}
                          sx={{ minHeight: 34 }}
                        >
                          Edit
                        </Button>
                      )}
                      {canManagePrograms && (
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(p);
                          }}
                          sx={{ minHeight: 34 }}
                        >
                          Delete
                        </Button>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>

          {/* Desktop professional table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Design No.</TableCell>
                    <TableCell>Party Name</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Length</TableCell>
                    <TableCell align="center">Colors</TableCell>
                    <TableCell align="right">Total PCS</TableCell>
                    <TableCell>Fabric Types</TableCell>
                    <TableCell>Fabric Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filtered.map((p) => {
                    const avail = getFabricAvailabilityStatus(p);
                    const tone = availabilityTone(avail.color);
                    const fts = fabricTypesByProgram.get(p.id) || [];
                    return (
                      <TableRow
                        key={p.id}
                        hover
                        onClick={() => onSelectProgram?.(p.id)}
                        sx={{ cursor: 'pointer', '&:hover': { backgroundColor: '#f8fafc' } }}
                      >
                        <TableCell sx={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>
                          {p.program_code}
                        </TableCell>
                        <TableCell>{p.party_name || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569' }}>{p.program_date || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          {p.length_type ? (
                            <StatusPill label={p.length_type === 'SHORT' ? 'Short' : 'Long'} tone="lavender" />
                          ) : '—'}
                        </TableCell>
                        <TableCell align="center" sx={{ fontWeight: 700, color: '#5b21b6' }}>{p.total_colors}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: '#1d4ed8', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          {p.total_pcs !== null && p.total_pcs !== undefined ? `${p.total_pcs}` : '—'}
                        </TableCell>
                        <TableCell>
                          {fts.length > 0 ? (
                            <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                              {fts.map((ft) => (
                                <Chip key={ft} size="small" label={ft} sx={{ height: 22, backgroundColor: '#eff6ff', color: '#1e40af', border: '1px solid #bfdbfe' }} />
                              ))}
                            </Stack>
                          ) : '—'}
                        </TableCell>
                        <TableCell>
                          <StatusPill label={avail.label} tone={tone} />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={0.75} sx={{ justifyContent: 'flex-end' }}>
                            <Button
                              size="small"
                              variant="outlined"
                              color="inherit"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectProgram?.(p.id);
                              }}
                              sx={{ minHeight: 30 }}
                            >
                              View
                            </Button>
                            {canManagePrograms && typeof onEditProgram === 'function' && (
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditProgram(p.id);
                                }}
                                sx={{ minHeight: 30 }}
                              >
                                Edit
                              </Button>
                            )}
                            {canManagePrograms && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="error"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDeleteTarget(p);
                                }}
                                sx={{ minHeight: 30 }}
                              >
                                Delete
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
          </Card>
        </>
      ) : null}

      <DeleteDesignDialog
        open={Boolean(deleteTarget)}
        program={deleteTarget}
        service={service}
        onClose={() => setDeleteTarget(null)}
        onDeleted={async (deleted) => {
          setFeedback(`Design "${deleted?.program_code || ''}" moved to Recycle Bin.`);
          await loadPrograms();
          if (showRecycleBin) await loadRecycleBin();
          onProgramsChanged?.();
        }}
      />
    </Box>
  );
}
