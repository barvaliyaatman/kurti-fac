import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultMaterialAllocationService, {
  validateAllocationInput,
} from '../../services/materialAllocationService.js';
import defaultNeckDupattaService, {
  buildGodownGeneralRows,
  buildPendingIssueRows,
  getAllowedDestinations,
  getReturnStatusLabel,
  validateNeckDupattaIssueInput,
} from '../../services/neckDupattaService.js';

export { buildPendingIssueRows };
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';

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

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * Standalone `Issue Material` Page (Neck & Dupatta).
 * - Shows ONLY Design + Color + Component rows with positive Godown component stock.
 * - Neck & Dupatta checked independently (zero-stock components never issueable).
 * - Neck -> Embroidery | Khatli. Dupatta -> Embroidery ONLY.
 * - Never mixes General, Neck, and Dupatta stock. Never allows direct Embroidery -> Handwork.
 * - History filtered strictly after the committed STOCK_RESET_ADJUSTMENT cutoff.
 */
export default function IssueMaterialPage({
  role,
  preselected = null, // { programId, programColorId, component? }
  godownService = defaultGodownService,
  allocationService = defaultMaterialAllocationService,
  neckDupattaService = defaultNeckDupattaService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onIssued,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [godownRows, setGodownRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Search / filters
  const [search, setSearch] = useState('');
  const [componentFilter, setComponentFilter] = useState('ALL'); // 'ALL' | 'NECK' | 'DUPATTA'

  // Issue Entry Form
  const [selectedRowKey, setSelectedRowKey] = useState('');
  const [destination, setDestination] = useState('EMBROIDERY');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [meterQty, setMeterQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Allocate GENERAL -> NECK / DUPATTA dialog (canonical rpc_allocate_godown_material)
  const [allocTarget, setAllocTarget] = useState(null);
  const [allocComponent, setAllocComponent] = useState('NECK');
  const [allocQty, setAllocQty] = useState('');
  const [allocDate, setAllocDate] = useState(todayIso);
  const [allocRemarks, setAllocRemarks] = useState('');
  const [allocIdemKey, setAllocIdemKey] = useState(generateIdempotencyKey);
  const [allocFieldErrors, setAllocFieldErrors] = useState({});
  const [allocError, setAllocError] = useState('');
  const [allocSubmitting, setAllocSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');

    const [stockRes, issueRes, cutoffRes] = await Promise.all([
      godownService.listGodownStock(),
      neckDupattaService.listIssues(),
      cutoffService.getOperationalResetCutoff(),
    ]);

    if (stockRes.error) {
      setGodownRows([]);
      setError(stockRes.error.message || 'Unable to load Godown stock.');
    } else {
      setGodownRows(stockRes.data || []);
    }

    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCutoffIso(cutoffRes?.resetAt || null);
    setLoading(false);
  }, [canView, godownService, neckDupattaService, cutoffService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const pendingRows = useMemo(() => buildPendingIssueRows(godownRows), [godownRows]);
  const generalRows = useMemo(() => buildGodownGeneralRows(godownRows), [godownRows]);

  const filteredGeneral = useMemo(() => {
    const q = search.trim().toLowerCase();
    return generalRows.filter((r) => {
      if (!q) return true;
      return `${r.program_code} ${r.party_name || ''} ${r.color_no || ''} ${r.color_name} ${r.fabric_type}`
        .toLowerCase()
        .includes(q);
    });
  }, [generalRows, search]);

  // Honor preselected Design + Color when launched from Godown or Design Detail.
  useEffect(() => {
    if (!preselected?.programId || pendingRows.length === 0) return;
    const match = pendingRows.find((r) => {
      if (r.program_id !== preselected.programId) return false;
      if (preselected.programColorId && r.program_color_id !== preselected.programColorId) return false;
      if (preselected.component && r.component !== preselected.component) return false;
      return true;
    });
    if (match) {
      setSelectedRowKey(match.key);
      if (match.component === 'DUPATTA') setDestination('EMBROIDERY');
    }
  }, [preselected, pendingRows]);

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingRows.filter((r) => {
      if (componentFilter !== 'ALL' && r.component !== componentFilter) return false;
      if (!q) return true;
      return `${r.program_code} ${r.party_name || ''} ${r.color_no || ''} ${r.color_name} ${r.fabric_type} ${r.component}`
        .toLowerCase()
        .includes(q);
    });
  }, [pendingRows, search, componentFilter]);

  const activeIssues = useMemo(
    () => filterAfterResetCutoff(issues, cutoffIso, 'created_at'),
    [issues, cutoffIso]
  );

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeIssues.filter((i) => {
      if (componentFilter !== 'ALL' && i.material_type !== componentFilter) return false;
      if (!q) return true;
      return `${i.program_code} ${i.party_name || ''} ${i.color_no || ''} ${i.color_name} ${i.fabric_type} ${i.destination}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeIssues, search, componentFilter]);

  const selectedRow = useMemo(
    () => pendingRows.find((r) => r.key === selectedRowKey) || null,
    [pendingRows, selectedRowKey]
  );

  const allowedDestinations = useMemo(
    () => (selectedRow ? getAllowedDestinations(selectedRow.component) : ['EMBROIDERY', 'KHATLI']),
    [selectedRow]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Issue Material.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleSelectRow = (row) => {
    setSelectedRowKey(row.key);
    setDestination('EMBROIDERY');
    setMeterQty('');
    setFieldErrors({});
    setSubmitError('');
  };

  const openAllocateDialog = (row, comp = 'NECK') => {
    setAllocTarget(row);
    setAllocComponent(comp === 'DUPATTA' ? 'DUPATTA' : 'NECK');
    setAllocQty('');
    setAllocDate(todayIso());
    setAllocRemarks('');
    setAllocFieldErrors({});
    setAllocError('');
    setAllocIdemKey(generateIdempotencyKey());
  };

  const handleAllocateSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || allocSubmitting || !allocTarget) return;
    setAllocError('');
    setSuccessMsg('');

    const payload = {
      programId: allocTarget.program_id,
      programColorId: allocTarget.program_color_id,
      fabricType: allocTarget.fabric_type,
      targetComponent: allocComponent,
      allocationDate: allocDate,
      meterQty: allocQty,
      remarks: allocRemarks,
    };

    const validation = validateAllocationInput(payload, {
      availableGeneralMeters: allocTarget.available_general_meters,
    });
    if (!validation.valid) {
      setAllocFieldErrors(validation.errors);
      return;
    }

    setAllocFieldErrors({});
    setAllocSubmitting(true);
    try {
      const res = await allocationService.allocateMaterial(payload, {
        availableGeneralMeters: allocTarget.available_general_meters,
        idempotencyKey: allocIdemKey,
      });
      if (!res.success) {
        setAllocFieldErrors(res.fieldErrors || {});
        setAllocError(res.error || 'Unable to allocate General stock.');
        return;
      }

      setSuccessMsg(
        `Allocated ${formatMeters(res.data?.meter_qty ?? allocQty)} from General to ${allocComponent === 'DUPATTA' ? 'Dupatta' : 'Neck'} ` +
        `for Design ${allocTarget.program_code} (${formatColorText(allocTarget)}). You can now issue it to Embroidery${allocComponent === 'NECK' ? ' or Khatli' : ''}.`
      );
      setAllocTarget(null);
      await loadData();
      onIssued?.(res.data);
    } finally {
      setAllocSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || submitting || !selectedRow) return;
    setSubmitError('');
    setSuccessMsg('');

    const payload = {
      programId: selectedRow.program_id,
      programColorId: selectedRow.program_color_id,
      fabricType: selectedRow.fabric_type,
      materialType: selectedRow.component,
      destination: selectedRow.component === 'DUPATTA' ? 'EMBROIDERY' : destination,
      issueDate,
      meterQty,
      remarks,
    };

    const validation = validateNeckDupattaIssueInput(payload, {
      availableMeters: selectedRow.available_meters,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await neckDupattaService.createIssue(payload, {
        availableMeters: selectedRow.available_meters,
        idempotencyKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to issue material.');
        return;
      }

      setSuccessMsg(
        `Issued ${formatMeters(res.data?.meter_qty ?? meterQty)} of ${selectedRow.component === 'DUPATTA' ? 'Dupatta' : 'Neck'} ` +
        `for Design ${selectedRow.program_code} (${formatColorText(selectedRow)}) to ${payload.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}.`
      );
      setMeterQty('');
      setRemarks('');
      setSelectedRowKey('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadData();
      onIssued?.(res.data);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Issue Material</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Issue Neck (Embroidery / Khatli) and Dupatta (Embroidery only) from independent Godown stock.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" color="primary" label={`Pending Issue: ${pendingRows.length}`} />
          <Chip size="small" variant="outlined" label={`Active Issues: ${activeIssues.length}`} />
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadData}
            disabled={loading}
            sx={{ borderColor: 'divider', minHeight: 36 }}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {successMsg}
        </Alert>
      )}
      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {error}
        </Alert>
      )}

      {/* Search & Component Filters */}
      <Card sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Grid container spacing={1.5} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 12, sm: 7 }}>
              <TextField
                id="issue-material-search"
                label="Search Design No., Party, Color, or Fabric"
                size="small"
                fullWidth
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 5 }}>
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {['ALL', 'NECK', 'DUPATTA'].map((opt) => (
                  <Chip
                    key={opt}
                    size="small"
                    label={opt === 'ALL' ? 'All' : opt === 'NECK' ? 'Neck' : 'Dupatta'}
                    color={componentFilter === opt ? 'primary' : 'default'}
                    variant={componentFilter === opt ? 'filled' : 'outlined'}
                    clickable
                    onClick={() => setComponentFilter(opt)}
                  />
                ))}
              </Stack>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Admin-only Issue Entry Form */}
      {isAdmin && (
        <Card variant="outlined" sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
            <Typography variant="body1" sx={{ fontWeight: 700, mb: 1.5 }}>
              Issue Entry
            </Typography>
            {submitError && (
              <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}
            <Box component="form" onSubmit={handleSubmit} noValidate>
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12, md: 5 }}>
                  <TextField
                    id="issue-entry-select"
                    label="Design · Color · Component (Available Stock)"
                    select
                    fullWidth
                    size="small"
                    required
                    value={selectedRowKey}
                    onChange={(e) => {
                      const found = pendingRows.find((r) => r.key === e.target.value);
                      if (found) handleSelectRow(found);
                      else setSelectedRowKey('');
                    }}
                    disabled={submitting || pendingRows.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>{pendingRows.length === 0 ? 'No issueable stock in Godown' : 'Select available component...'}</em>
                    </MenuItem>
                    {pendingRows.map((r) => (
                      <MenuItem key={r.key} value={r.key}>
                        {r.program_code} · {formatColorText(r)} · {r.component} ({r.fabric_type}) — {formatMeters(r.available_meters)}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, md: 2 }}>
                  <TextField
                    id="issue-entry-dest"
                    label="Destination"
                    select
                    fullWidth
                    size="small"
                    required
                    value={selectedRow?.component === 'DUPATTA' ? 'EMBROIDERY' : destination}
                    onChange={(e) => setDestination(e.target.value)}
                    disabled={submitting || !selectedRow || selectedRow?.component === 'DUPATTA'}
                    helperText={selectedRow?.component === 'DUPATTA' ? 'Embroidery only' : ''}
                    sx={FIELD_SX}
                  >
                    {allowedDestinations.map((d) => (
                      <MenuItem key={d} value={d}>{d === 'KHATLI' ? 'Khatli' : 'Embroidery'}</MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, md: 2 }}>
                  <TextField
                    id="issue-entry-qty"
                    label="Issue Meters"
                    type="number"
                    fullWidth
                    size="small"
                    required
                    value={meterQty}
                    onChange={(e) => {
                      setMeterQty(e.target.value);
                      if (fieldErrors.meterQty) setFieldErrors((p) => ({ ...p, meterQty: '' }));
                    }}
                    error={Boolean(fieldErrors.meterQty)}
                    helperText={fieldErrors.meterQty || (selectedRow ? `Max: ${formatMeters(selectedRow.available_meters)}` : '')}
                    disabled={submitting || !selectedRow}
                    slotProps={{ htmlInput: { min: 0.001, step: 'any' } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, md: 3 }}>
                  <TextField
                    id="issue-entry-date"
                    label="Issue Date"
                    type="date"
                    fullWidth
                    size="small"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    slotProps={{ inputLabel: { shrink: true } }}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 9 }}>
                  <TextField
                    id="issue-entry-remarks"
                    label="Remarks (Optional)"
                    fullWidth
                    size="small"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, md: 3 }}>
                  <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                    disabled={submitting || !selectedRow}
                    sx={{ minHeight: 38 }}
                  >
                    {submitting ? 'Issuing...' : 'Issue Material'}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>
      )}

      {/* Pending Issue Table (Zero-stock components excluded) */}
      <Card variant="outlined" sx={{ mb: 3, overflow: 'hidden' }}>
        <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body1" sx={{ fontWeight: 700 }}>
            Pending Issue — Ready Neck &amp; Dupatta Stock ({filteredPending.length})
          </Typography>
        </Box>
        {loading ? (
          <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>
        ) : filteredPending.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {filteredGeneral.length > 0
                ? 'No fabric has been allocated to Neck or Dupatta yet. Allocate from Available General Stock below to issue.'
                : 'No positive Neck, Dupatta, or General stock is currently available in Godown.'}
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Design No.</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell>Color</TableCell>
                  <TableCell>Fabric</TableCell>
                  <TableCell>Component</TableCell>
                  <TableCell align="right">Available</TableCell>
                  <TableCell>Status</TableCell>
                  {isAdmin && <TableCell align="right">Action</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredPending.map((r) => (
                  <TableRow key={r.key} hover selected={selectedRowKey === r.key}>
                    <TableCell sx={{ fontWeight: 700 }}>{r.program_code}</TableCell>
                    <TableCell>{r.party_name || '—'}</TableCell>
                    <TableCell>{formatColorText(r)}</TableCell>
                    <TableCell>{r.fabric_type}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        label={r.component === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                        color={r.component === 'DUPATTA' ? 'warning' : 'info'}
                        variant="outlined"
                      />
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMeters(r.available_meters)}</TableCell>
                    <TableCell>Ready to Issue</TableCell>
                    {isAdmin && (
                      <TableCell align="right">
                        <Button size="small" variant="outlined" onClick={() => handleSelectRow(r)}>
                          Select
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {/* Available Godown General Stock — Allocate to Neck / Dupatta */}
      {filteredGeneral.length > 0 && (
        <Card variant="outlined" sx={{ mb: 3, overflow: 'hidden' }}>
          <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Typography variant="body1" sx={{ fontWeight: 700 }}>
              Available General Stock in Godown ({filteredGeneral.length})
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Allocate fabric from General into separate Neck or Dupatta balances before issuing to Embroidery or Khatli.
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Design No.</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell>Color</TableCell>
                  <TableCell>Fabric</TableCell>
                  <TableCell align="right">General Available</TableCell>
                  <TableCell align="right">Neck</TableCell>
                  <TableCell align="right">Dupatta</TableCell>
                  {isAdmin && <TableCell align="right">Allocate</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredGeneral.map((r) => (
                  <TableRow key={r.key} hover>
                    <TableCell sx={{ fontWeight: 700 }}>{r.program_code}</TableCell>
                    <TableCell>{r.party_name || '—'}</TableCell>
                    <TableCell>{formatColorText(r)}</TableCell>
                    <TableCell>{r.fabric_type}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMeters(r.available_general_meters)}</TableCell>
                    <TableCell align="right">{formatMeters(r.neck_meters)}</TableCell>
                    <TableCell align="right">{formatMeters(r.dupatta_meters)}</TableCell>
                    {isAdmin && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                          <Button size="small" variant="outlined" color="info" onClick={() => openAllocateDialog(r, 'NECK')}>
                            To Neck
                          </Button>
                          <Button size="small" variant="outlined" color="warning" onClick={() => openAllocateDialog(r, 'DUPATTA')}>
                            To Dupatta
                          </Button>
                        </Stack>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      )}

      {/* Active Post-Reset Issue History */}
      <Card variant="outlined" sx={{ overflow: 'hidden' }}>
        <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body1" sx={{ fontWeight: 700 }}>
            Issue History ({filteredIssues.length})
          </Typography>
        </Box>
        {filteredIssues.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No active material issues since the last operational reset.
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Design / Color</TableCell>
                  <TableCell>Component → Dest</TableCell>
                  <TableCell align="right">Issued</TableCell>
                  <TableCell align="right">Returned</TableCell>
                  <TableCell align="right">Pending</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredIssues.map((i) => (
                  <TableRow key={i.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(i.issue_date)}</TableCell>
                    <TableCell><strong>{i.program_code}</strong> · {formatColorText(i)}</TableCell>
                    <TableCell>{i.material_type} → {i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                    <TableCell align="right">{formatMeters(i.meter_qty)}</TableCell>
                    <TableCell align="right">{formatMeters(i.total_returned_meters)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700, color: i.outstanding_meters > 0 ? 'warning.main' : 'success.main' }}>
                      {formatMeters(i.outstanding_meters)}
                    </TableCell>
                    <TableCell>{getReturnStatusLabel(i.return_status)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      {/* Allocate General -> Neck / Dupatta Dialog */}
      <Dialog
        open={Boolean(allocTarget)}
        onClose={() => !allocSubmitting && setAllocTarget(null)}
        fullWidth
        maxWidth="xs"
      >
        <Box component="form" onSubmit={handleAllocateSubmit} noValidate>
          <DialogTitle sx={{ pb: 1 }}>
            Allocate to {allocComponent === 'DUPATTA' ? 'Dupatta' : 'Neck'}
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Typography variant="body2" color="text.secondary">
                Design <strong>{allocTarget?.program_code}</strong> · {formatColorText(allocTarget)} ({allocTarget?.fabric_type})
                <br />
                General Available: <strong>{formatMeters(allocTarget?.available_general_meters)}</strong>
              </Typography>
              {allocError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>{allocError}</Alert>
              )}
              <TextField
                label="Allocate To"
                select
                size="small"
                fullWidth
                value={allocComponent}
                onChange={(e) => setAllocComponent(e.target.value)}
                disabled={allocSubmitting}
                sx={FIELD_SX}
              >
                <MenuItem value="NECK">Neck (Embroidery or Khatli)</MenuItem>
                <MenuItem value="DUPATTA">Dupatta (Embroidery only)</MenuItem>
              </TextField>
              <TextField
                label="Meters to Allocate"
                type="number"
                size="small"
                fullWidth
                required
                value={allocQty}
                onChange={(e) => {
                  setAllocQty(e.target.value);
                  if (allocFieldErrors.meterQty) setAllocFieldErrors((p) => ({ ...p, meterQty: '' }));
                }}
                error={Boolean(allocFieldErrors.meterQty)}
                helperText={allocFieldErrors.meterQty || `Max: ${formatMeters(allocTarget?.available_general_meters)}`}
                slotProps={{ htmlInput: { min: 0.001, step: 'any' } }}
                disabled={allocSubmitting}
                sx={FIELD_SX}
              />
              <TextField
                label="Allocation Date"
                type="date"
                size="small"
                fullWidth
                required
                value={allocDate}
                onChange={(e) => setAllocDate(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                disabled={allocSubmitting}
                sx={FIELD_SX}
              />
              <TextField
                label="Remarks (Optional)"
                size="small"
                fullWidth
                value={allocRemarks}
                onChange={(e) => setAllocRemarks(e.target.value)}
                disabled={allocSubmitting}
                sx={FIELD_SX}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button color="inherit" onClick={() => setAllocTarget(null)} disabled={allocSubmitting}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={allocSubmitting}>
              {allocSubmitting ? 'Allocating...' : 'Confirm Allocation'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
