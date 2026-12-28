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
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultProgramService, {
  buildDesignListSummaries,
  filterPrograms,
} from '../../services/programService.js';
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
  godownService = defaultGodownService,
  refreshKey = 0,
  showNewButton = true,
  showRecycleBinButton = true,
}) {
  const canViewGodown = role === 'ADMIN' || role === 'OWNER' || canManagePrograms;

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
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
    const [progRes, colRes, stockRes] = await Promise.all([
      service.listPrograms(),
      colorService.listAllProgramColors(),
      canViewGodown ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
    ]);

    if (progRes.error) {
      setPrograms([]);
      setError(progRes.error.message || 'Unable to load Designs.');
    } else {
      setPrograms(progRes.data || []);
    }
    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setLoading(false);
  }, [service, colorService, godownService, canViewGodown]);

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

  const filtered = useMemo(
    () => filterPrograms(summarizedPrograms, { exactProgramCode, partyName, status }),
    [summarizedPrograms, exactProgramCode, partyName, status]
  );

  const hasFilters = Boolean(exactProgramCode.trim() || partyName.trim() || status !== 'ALL');

  return (
    <Box sx={{ maxWidth: 1000, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Designs
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Each Design Number (e.g., 2005, 2005-2, 2005-3) is managed separately in Supabase.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`${filtered.length} design(s)`} variant="outlined" />
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadPrograms}
            disabled={loading}
            sx={{ borderColor: 'divider', minHeight: 36 }}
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
              sx={{ borderColor: 'divider', minHeight: 36 }}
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
              sx={{ minHeight: 36 }}
            >
              New Design
            </Button>
          )}
        </Stack>
      </Stack>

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

      {/* Search & Filter Bar (Exact Program Number Match) */}
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
          <Grid container spacing={2} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 6, sm: 4 }}>
              <TextField
                id="program-search-exact"
                label="Exact Design No."
                size="small"
                fullWidth
                placeholder="e.g., 2005-2"
                value={exactProgramCode}
                onChange={(e) => setExactProgramCode(e.target.value)}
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

            <Grid size={{ xs: 8, sm: 3 }}>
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

            <Grid size={{ xs: 4, sm: 1 }}>
              {hasFilters && (
                <Button
                  size="small"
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
              )}
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Programs...
          </Typography>
        </Box>
      ) : !error && filtered.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 8, textAlign: 'center' }}>
            <Typography variant="h4" sx={{ mb: 1 }}>
              No Designs Found
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: canManagePrograms ? 3 : 0 }}>
              {programs.length === 0
                ? 'No Designs have been created in Supabase yet.'
                : 'No Design matches the exact Design Number / filter criteria.'}
            </Typography>
            {canManagePrograms && programs.length === 0 && typeof onNewProgram === 'function' && (
              <Button
                variant="contained"
                startIcon={<AddOutlinedIcon fontSize="small" />}
                onClick={onNewProgram}
              >
                New Design
              </Button>
            )}
          </CardContent>
        </Card>
      ) : filtered.length > 0 ? (
        <>
          {/* Mobile compact rows */}
          <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {filtered.map((p) => {
              const chip = statusChipProps(p.status);
              return (
                <Card
                  key={p.id}
                  onClick={() => onSelectProgram?.(p.id)}
                  sx={{ cursor: 'pointer' }}
                >
                  <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box>
                        <Typography variant="body1" sx={{ fontWeight: 700 }}>
                          Design {p.program_code}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {p.party_name || 'No Party'} · {p.program_date || '—'}
                          {p.length_type ? ` · ${p.length_type === 'SHORT' ? 'Short' : 'Long'}` : ''}
                        </Typography>
                        <Typography variant="caption" color="text.primary" sx={{ display: 'block', mt: 0.5, fontWeight: 600 }}>
                          Colors: {p.total_colors}
                          {canViewGodown ? ` (${p.received_colors} rec / ${p.pending_colors} pend)` : ''}
                          {p.total_pcs !== null && p.total_pcs !== undefined ? ` · Total: ${p.total_pcs} PCS` : ''}
                        </Typography>
                        {canViewGodown && (
                          <Typography variant="caption" color={p.godown_summary?.has_stock ? 'primary.main' : 'text.secondary'} sx={{ display: 'block' }}>
                            Godown: {formatGodownCompact(p.godown_summary)}
                          </Typography>
                        )}
                        {p.notes && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                            {p.notes}
                          </Typography>
                        )}
                      </Box>
                      <Chip size="small" label={chip.label} color={chip.color} variant="outlined" />
                    </Stack>

                    <Stack direction="row" spacing={1.5} sx={{ mt: 2 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        startIcon={<VisibilityOutlinedIcon fontSize="small" />}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectProgram?.(p.id);
                        }}
                        sx={{ borderColor: 'divider', flex: 1, minHeight: 36 }}
                      >
                        View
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
                          sx={{ flex: 1, minHeight: 36 }}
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
                          sx={{ minHeight: 36 }}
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

          {/* Desktop compact table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Design No.</TableCell>
                    <TableCell>Party Name</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell align="center">Colors</TableCell>
                    {canViewGodown && <TableCell>Rec / Pend</TableCell>}
                    <TableCell align="right">Total PCS</TableCell>
                    {canViewGodown && <TableCell>Godown Stock</TableCell>}
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filtered.map((p) => {
                    const chip = statusChipProps(p.status);
                    return (
                      <TableRow
                        key={p.id}
                        hover
                        onClick={() => onSelectProgram?.(p.id)}
                        sx={{ cursor: 'pointer' }}
                      >
                        <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {p.program_code}
                        </TableCell>
                        <TableCell>{p.party_name || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{p.program_date || '—'}</TableCell>
                        <TableCell align="center" sx={{ fontWeight: 600 }}>{p.total_colors}</TableCell>
                        {canViewGodown && (
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <Typography variant="caption" sx={{ fontWeight: 600, color: 'success.main' }}>
                              {p.received_colors}
                            </Typography>
                            <Typography variant="caption" color="text.secondary"> / </Typography>
                            <Typography variant="caption" sx={{ fontWeight: 600, color: p.pending_colors > 0 ? 'warning.main' : 'text.secondary' }}>
                              {p.pending_colors}
                            </Typography>
                          </TableCell>
                        )}
                        <TableCell align="right" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                          {p.total_pcs !== null && p.total_pcs !== undefined ? `${p.total_pcs} PCS` : '—'}
                        </TableCell>
                        {canViewGodown && (
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <Typography
                              variant="caption"
                              sx={{
                                fontWeight: p.godown_summary?.has_stock ? 600 : 400,
                                color: p.godown_summary?.has_stock ? 'primary.main' : 'text.secondary',
                              }}
                              title={p.godown_summary?.has_stock ? formatMeters(p.godown_summary.total_meters) : ''}
                            >
                              {formatGodownCompact(p.godown_summary)}
                            </Typography>
                          </TableCell>
                        )}
                        <TableCell>
                          <Chip size="small" label={chip.label} color={chip.color} variant="outlined" />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                            <Button
                              size="small"
                              variant="outlined"
                              color="inherit"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectProgram?.(p.id);
                              }}
                              sx={{ borderColor: 'divider', minHeight: 32 }}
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
                                sx={{ minHeight: 32 }}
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
                                sx={{ minHeight: 32 }}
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
