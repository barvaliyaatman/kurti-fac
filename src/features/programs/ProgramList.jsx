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
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined';
import TableRowsOutlinedIcon from '@mui/icons-material/TableRowsOutlined';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';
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
import defaultCuttingService from '../../services/cuttingService.js';
import { getSavedDesignRegisterView } from '../settings/SettingsPage.jsx';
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
  cuttingService = defaultCuttingService,
  refreshKey = 0,
  showNewButton = true,
  showRecycleBinButton = true,
}) {
  const canViewGodown = role === 'ADMIN' || role === 'OWNER' || canManagePrograms;

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [cuttingStatuses, setCuttingStatuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [exactProgramCode, setExactProgramCode] = useState('');
  const [partyName, setPartyName] = useState('');
  const [status, setStatus] = useState('ALL');
  const [cuttingFilter, setCuttingFilter] = useState('ALL'); // 'ALL' | 'SENT' | 'NOT_SENT'
  const [viewMode, setViewMode] = useState(() => getSavedDesignRegisterView()); // 'cards' | 'table'
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;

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
    const [progRes, colRes, stockRes, rcptRes, cutRes] = await Promise.all([
      service.listPrograms(),
      colorService.listAllProgramColors(),
      canViewGodown ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewGodown ? fabricService.listFabricReceipts({ status: 'ASSIGNED' }) : Promise.resolve({ data: [], error: null }),
      typeof cuttingService?.listCuttingStatuses === 'function'
        ? cuttingService.listCuttingStatuses()
        : Promise.resolve({ data: [], error: null }),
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
    setCuttingStatuses(cutRes?.error ? [] : (cutRes?.data || []));
    setLoading(false);
  }, [service, colorService, fabricService, godownService, cuttingService, canViewGodown]);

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

  const cuttingByProgramId = useMemo(() => {
    const map = new Map();
    for (const cs of cuttingStatuses || []) {
      if (cs?.program_id) {
        map.set(cs.program_id, Boolean(cs.is_sent || cs.cutting_status === 'SENT'));
      }
    }
    return map;
  }, [cuttingStatuses]);

  const registerStats = useMemo(() => {
    let totalColors = 0;
    let fabricReady = 0;
    let sentCutting = 0;
    for (const p of summarizedPrograms) {
      totalColors += Number(p.total_colors || 0);
      if (Number(p.received_colors || 0) > 0) fabricReady += 1;
      if (cuttingByProgramId.get(p.id)) sentCutting += 1;
    }
    return {
      totalDesigns: summarizedPrograms.length,
      totalColors,
      fabricReady,
      sentCutting,
    };
  }, [summarizedPrograms, cuttingByProgramId]);

  const filtered = useMemo(() => {
    const qCode = exactProgramCode.trim().toLowerCase();
    const qParty = partyName.trim().toLowerCase();
    return summarizedPrograms.filter((p) => {
      if (status !== 'ALL' && p.status !== status) return false;
      const isSent = Boolean(cuttingByProgramId.get(p.id));
      if (cuttingFilter === 'SENT' && !isSent) return false;
      if (cuttingFilter === 'NOT_SENT' && isSent) return false;
      if (qCode && !(p.program_code || '').toLowerCase().includes(qCode)) return false;
      if (qParty && !(p.party_name || '').toLowerCase().includes(qParty)) return false;
      return true;
    });
  }, [summarizedPrograms, exactProgramCode, partyName, status, cuttingFilter, cuttingByProgramId]);

function availabilityTone(color) {
  if (color === 'success') return 'green';
  if (color === 'warning') return 'amber';
  if (color === 'info') return 'blue';
  return 'neutral';
}

  const hasFilters = Boolean(exactProgramCode.trim() || partyName.trim() || status !== 'ALL' || cuttingFilter !== 'ALL');

  useEffect(() => {
    setPage(1);
  }, [exactProgramCode, partyName, status, cuttingFilter]);

  const pagedDesigns = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<ListAltOutlinedIcon fontSize="small" />}
        title="Design Register"
        subtitle="Tap any Design to open its Fabric Diary, roll meters, and issue details."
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
          sx={{ mb: 1.5, fontSize: '0.8125rem' }}
        >
          {friendlyErrorMessage(error, 'Could not load Designs. Please tap Retry.')}
        </Alert>
      )}

      {/* Compact Summary Strip */}
      <Grid container spacing={1} sx={{ mb: 1.5 }}>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Total Designs" value={registerStats.totalDesigns} tone="blue" />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Total Colors" value={registerStats.totalColors} tone="lavender" />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile label="Fabric Received" value={registerStats.fabricReady} tone="green" />
        </Grid>
        <Grid size={{ xs: 6, sm: 3 }}>
          <MetricTile
            label="Sent to Cutting"
            value={registerStats.sentCutting}
            tone="amber"
            onClick={() => setCuttingFilter((prev) => (prev === 'SENT' ? 'ALL' : 'SENT'))}
          />
        </Grid>
      </Grid>

      {/* Search & Filter Bar */}
      <SectionCard sx={{ mb: 1.5 }} contentSx={{ p: { xs: 1.15, sm: 1.35 }, '&:last-child': { pb: { xs: 1.15, sm: 1.35 } } }}>
        <Grid container spacing={1} sx={{ alignItems: 'center' }}>
          <Grid size={{ xs: 6, sm: 3 }}>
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

          <Grid size={{ xs: 6, sm: 3 }}>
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

          <Grid size={{ xs: 6, sm: 2 }}>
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

          <Grid size={{ xs: 6, sm: 2 }}>
            <TextField
              id="program-filter-cutting"
              label="Cutting"
              select
              size="small"
              fullWidth
              value={cuttingFilter}
              onChange={(e) => setCuttingFilter(e.target.value)}
              sx={FIELD_SX}
            >
              <MenuItem value="ALL">All</MenuItem>
              <MenuItem value="SENT">Sent to Cutting</MenuItem>
              <MenuItem value="NOT_SENT">Not Sent</MenuItem>
            </TextField>
          </Grid>

          <Grid size={{ xs: 12, sm: 2 }}>
            <Stack direction="row" spacing={1} sx={{ justifyContent: { xs: 'space-between', sm: 'flex-end' }, alignItems: 'center' }}>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={viewMode}
                onChange={(_e, next) => next && setViewMode(next)}
                aria-label="View layout"
                sx={{ display: { xs: 'none', md: 'inline-flex' } }}
              >
                <ToggleButton value="cards" aria-label="Card grid view" sx={{ px: 1 }}>
                  <GridViewOutlinedIcon fontSize="small" />
                </ToggleButton>
                <ToggleButton value="table" aria-label="Table view" sx={{ px: 1 }}>
                  <TableRowsOutlinedIcon fontSize="small" />
                </ToggleButton>
              </ToggleButtonGroup>
              {hasFilters && (
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => {
                    setExactProgramCode('');
                    setPartyName('');
                    setStatus('ALL');
                    setCuttingFilter('ALL');
                  }}
                  sx={{ minHeight: 34 }}
                >
                  Clear
                </Button>
              )}
            </Stack>
          </Grid>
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
          {/* Compact Mobile Design Rows (xs only — fits 5–6 Designs per screen) */}
          <Stack spacing={0.75} sx={{ display: { xs: 'flex', sm: 'none' } }}>
            {pagedDesigns.map((p) => {
              const avail = getFabricAvailabilityStatus(p);
              const tone = availabilityTone(avail.color);
              const isSent = Boolean(cuttingByProgramId.get(p.id));
              const fts = fabricTypesByProgram.get(p.id) || [];
              return (
                <Card
                  key={p.id}
                  onClick={() => onSelectProgram?.(p.id)}
                  sx={{
                    cursor: 'pointer',
                    borderLeft: `3px solid ${ERP_TONES[tone].accent}`,
                  }}
                >
                  <CardContent sx={{ px: 1.2, py: 0.9, '&:last-child': { pb: 0.9 } }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 0.75 }}>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
                          {p.program_code}
                          <Box component="span" sx={{ fontWeight: 500, color: '#64748b', ml: 0.65, fontSize: '0.78rem' }}>
                            {p.party_name || 'No Party'}
                          </Box>
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.25, mt: 0.2 }}>
                          {p.program_date || '—'} · {p.total_colors}C ·{' '}
                          <Box component="span" sx={{ fontWeight: 700, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                            {p.total_pcs !== null && p.total_pcs !== undefined ? `${p.total_pcs} PCS` : '—'}
                          </Box>
                          {p.length_type ? ` · ${p.length_type === 'SHORT' ? 'Short' : 'Long'}` : ''}
                          {fts.length > 0 ? ` · ${fts.slice(0, 2).join(', ')}${fts.length > 2 ? ` +${fts.length - 2}` : ''}` : ''}
                        </Typography>
                      </Box>
                      <Stack spacing={0.35} sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                        <StatusPill label={avail.label} tone={tone} />
                      </Stack>
                    </Stack>

                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 0.65, gap: 0.5 }}>
                      <StatusPill
                        icon={<ContentCutOutlinedIcon sx={{ fontSize: 12 }} />}
                        label={isSent ? 'Sent' : 'Not Sent'}
                        tone={isSent ? 'green' : 'neutral'}
                        variant={isSent ? 'soft' : 'outlined'}
                      />
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                        <Button
                          size="small"
                          variant="text"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProgram?.(p.id);
                          }}
                          sx={{ minHeight: 28, px: 0.9, fontSize: '0.75rem', fontWeight: 700 }}
                        >
                          Details
                        </Button>
                        {canManagePrograms && typeof onEditProgram === 'function' && (
                          <Button
                            size="small"
                            variant="outlined"
                            aria-label={`Edit Design ${p.program_code}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditProgram(p.id);
                            }}
                            sx={{ minWidth: 30, minHeight: 28, px: 0.6 }}
                          >
                            <EditOutlinedIcon sx={{ fontSize: 15 }} />
                          </Button>
                        )}
                        {canManagePrograms && (
                          <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            aria-label={`Delete Design ${p.program_code}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(p);
                            }}
                            sx={{ minWidth: 30, minHeight: 28, px: 0.6 }}
                          >
                            <DeleteOutlineOutlinedIcon sx={{ fontSize: 15 }} />
                          </Button>
                        )}
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>

          {/* Tablet/Desktop Card Grid (sm+; hidden on desktop table view) */}
          <Grid
            container
            spacing={1.25}
            sx={{ display: { xs: 'none', sm: 'flex', md: viewMode === 'cards' ? 'flex' : 'none' } }}
          >
            {pagedDesigns.map((p) => {
              const avail = getFabricAvailabilityStatus(p);
              const tone = availabilityTone(avail.color);
              const isSent = Boolean(cuttingByProgramId.get(p.id));
              const fts = fabricTypesByProgram.get(p.id) || [];
              return (
                <Grid key={p.id} size={{ xs: 12, sm: 6, lg: 4 }}>
                  <Card
                    onClick={() => onSelectProgram?.(p.id)}
                    sx={{
                      height: '100%',
                      cursor: 'pointer',
                      borderLeft: `4px solid ${ERP_TONES[tone].accent}`,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      transition: 'border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease',
                      '&:hover': {
                        borderColor: '#cbd5e1',
                        boxShadow: '0 6px 18px rgba(15, 23, 42, 0.06)',
                        transform: 'translateY(-1px)',
                      },
                    }}
                  >
                    <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 }, display: 'flex', flexDirection: 'column', gap: 1, flex: 1 }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body1" sx={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem', lineHeight: 1.2 }}>
                            Design {p.program_code}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {p.party_name || 'No Party'} · {p.program_date || '—'}
                          </Typography>
                        </Box>
                        <StatusPill label={avail.label} tone={tone} />
                      </Stack>

                      <Grid container spacing={0.75}>
                        <Grid size={{ xs: 4 }}>
                          <Box sx={{ p: 0.7, borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', textAlign: 'center' }}>
                            <Typography variant="caption" sx={{ display: 'block', color: '#1e40af', fontWeight: 600, fontSize: '0.65rem' }}>Total PCS</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: '#1d4ed8', fontVariantNumeric: 'tabular-nums' }}>
                              {p.total_pcs !== null && p.total_pcs !== undefined ? p.total_pcs : '—'}
                            </Typography>
                          </Box>
                        </Grid>
                        <Grid size={{ xs: 4 }}>
                          <Box sx={{ p: 0.7, borderRadius: '8px', backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', textAlign: 'center' }}>
                            <Typography variant="caption" sx={{ display: 'block', color: '#5b21b6', fontWeight: 600, fontSize: '0.65rem' }}>Colors</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: '#6d28d9' }}>
                              {p.total_colors}
                            </Typography>
                          </Box>
                        </Grid>
                        <Grid size={{ xs: 4 }}>
                          <Box sx={{ p: 0.7, borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                            <Typography variant="caption" sx={{ display: 'block', color: '#475569', fontWeight: 600, fontSize: '0.65rem' }}>Length</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#334155' }}>
                              {p.length_type ? (p.length_type === 'SHORT' ? 'Short' : 'Long') : '—'}
                            </Typography>
                          </Box>
                        </Grid>
                      </Grid>

                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.4, alignItems: 'center' }}>
                        <StatusPill
                          icon={<ContentCutOutlinedIcon sx={{ fontSize: 12 }} />}
                          label={isSent ? 'Sent to Cutting' : 'Not Sent'}
                          tone={isSent ? 'green' : 'neutral'}
                          variant={isSent ? 'soft' : 'outlined'}
                        />
                        {fts.map((ft) => (
                          <Chip
                            key={ft}
                            size="small"
                            label={ft}
                            sx={{ height: 20, fontSize: '0.68rem', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155' }}
                          />
                        ))}
                      </Stack>

                      <Stack direction="row" spacing={0.6} sx={{ mt: 'auto', pt: 0.25 }}>
                        <Button
                          size="small"
                          variant="contained"
                          startIcon={<VisibilityOutlinedIcon fontSize="small" />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProgram?.(p.id);
                          }}
                          sx={{ flex: 1, minHeight: 30 }}
                        >
                          Design Details
                        </Button>
                        {canManagePrograms && typeof onEditProgram === 'function' && (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditProgram(p.id);
                            }}
                            sx={{ minHeight: 30, px: 1 }}
                          >
                            <EditOutlinedIcon fontSize="small" />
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
                            sx={{ minHeight: 30, px: 1 }}
                          >
                            <DeleteOutlineOutlinedIcon fontSize="small" />
                          </Button>
                        )}
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>
              );
            })}
          </Grid>

          {/* Desktop professional table (when toggled to table view) */}
          <Card sx={{ display: { xs: 'none', md: viewMode === 'table' ? 'block' : 'none' }, overflow: 'hidden' }}>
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
                    <TableCell>Cutting Status</TableCell>
                    <TableCell>Fabric Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedDesigns.map((p) => {
                    const avail = getFabricAvailabilityStatus(p);
                    const tone = availabilityTone(avail.color);
                    const isSent = Boolean(cuttingByProgramId.get(p.id));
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
                          <StatusPill
                            label={isSent ? 'Sent to Cutting' : 'Not Sent'}
                            tone={isSent ? 'green' : 'neutral'}
                            variant={isSent ? 'soft' : 'outlined'}
                          />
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
            <CompactPagination
              totalItems={filtered.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Card>
          {viewMode === 'cards' && filtered.length > PAGE_SIZE && (
            <Card sx={{ mt: 1.5, overflow: 'hidden' }}>
              <CompactPagination
                totalItems={filtered.length}
                page={page}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
            </Card>
          )}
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
