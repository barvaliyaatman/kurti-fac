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
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService, { formatColorLabel } from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultHandworkService, {
  filterHandworkRows,
  filterPendingHandwork,
  getHandworkStatusLabel,
  getHandworkSummary,
  validateHandworkIssueInput,
} from '../../services/handworkService.js';
import defaultProgramService from '../../services/programService.js';
import HandworkReceiveDialog from './HandworkReceiveDialog.jsx';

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
    padding: '10px 12px',
  },
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatColorText(row) {
  return `${row.color_no ? `#${row.color_no} ` : ''}${row.color_name || '—'}`;
}

function getStatusColor(status) {
  if (status === 'FULLY_RECEIVED') return 'success';
  if (status === 'PARTIALLY_RECEIVED') return 'warning';
  return 'info';
}

/**
 * Phone-first Handwork Management Screen (NECK PCS ONLY).
 * Flow: Godown (Neck PCS) -> Handwork Vendor -> Godown (Neck PCS).
 * Direct Embroidery -> Handwork is NOT allowed. Never touches meters or Dupatta.
 *
 * Views (Tabs):
 *   1. Handwork Issue (Admin form)
 *   2. Pending Handwork (with quick Receive button for Admin)
 *   3. Receive Handwork (pending issues ready for receive)
 *   4. Handwork History (all issues + all receive entries)
 *   5. Neck PCS Godown Stock (separate PCS balance vs meter balance)
 */
export default function HandworkScreen({
  role,
  handworkService = defaultHandworkService,
  godownService = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  refreshKey = 0,
  onChanged,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [tab, setTab] = useState(isAdmin ? 'ISSUE' : 'PENDING');
  const [issues, setIssues] = useState([]);
  const [receives, setReceives] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [colorsForProgram, setColorsForProgram] = useState([]);
  const [loading, setLoading] = useState(canView);
  const [loadError, setLoadError] = useState('');

  // Issue form state
  const [programId, setProgramId] = useState('');
  const [programColorId, setProgramColorId] = useState('');
  const [fabricType, setFabricType] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [issuePcs, setIssuePcs] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Receive dialog
  const [receiveTarget, setReceiveTarget] = useState(null);

  // Filters
  const [filterProgram, setFilterProgram] = useState('');
  const [filterColor, setFilterColor] = useState('');
  const [filterVendor, setFilterVendor] = useState('');

  const loadAll = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setLoadError('');
    const tasks = [
      handworkService.listHandworkIssues(),
      handworkService.listHandworkReceives(),
      godownService.listGodownStock(),
    ];
    if (isAdmin) tasks.push(programService.listPrograms());

    const results = await Promise.all(tasks);
    const [issRes, recRes, godownRes, progRes] = results;

    if (issRes.error) {
      setIssues([]);
      setLoadError(issRes.error.message || 'Unable to load Handwork issues.');
    } else {
      setIssues(issRes.data || []);
    }
    setReceives(!recRes.error ? (recRes.data || []) : []);
    setGodownRows(!godownRes.error ? (godownRes.data || []) : []);
    if (isAdmin) {
      setPrograms(!progRes?.error ? (progRes?.data || []) : []);
    }
    setLoading(false);
  }, [canView, isAdmin, handworkService, godownService, programService]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshKey]);

  useEffect(() => {
    let active = true;
    async function loadColors() {
      if (!isAdmin || !programId) {
        setColorsForProgram([]);
        return;
      }
      const res = await colorService.listProgramColors(programId);
      if (active) setColorsForProgram(!res.error ? (res.data || []) : []);
    }
    loadColors();
    return () => { active = false; };
  }, [isAdmin, programId, colorService]);

  const neckPcsGodownRows = useMemo(
    () => godownRows.filter((r) => Number(r.neck_pcs ?? 0) > 0),
    [godownRows]
  );

  const availableBuckets = useMemo(() => {
    if (!programId || !programColorId) return [];
    return neckPcsGodownRows.filter(
      (r) => r.program_id === programId && r.program_color_id === programColorId
    );
  }, [neckPcsGodownRows, programId, programColorId]);

  const selectedBucket = useMemo(
    () => availableBuckets.find((b) => b.fabric_type === fabricType) || null,
    [availableBuckets, fabricType]
  );
  const availableNeckPcs = selectedBucket ? Number(selectedBucket.neck_pcs ?? 0) : 0;

  const filters = useMemo(
    () => ({ searchProgram: filterProgram, color: filterColor, vendor: filterVendor }),
    [filterProgram, filterColor, filterVendor]
  );

  const summary = useMemo(() => getHandworkSummary(issues), [issues]);
  const pendingIssues = useMemo(() => filterPendingHandwork(issues, filters), [issues, filters]);
  const filteredHistoryIssues = useMemo(() => filterHandworkRows(issues, filters), [issues, filters]);
  const filteredReceives = useMemo(() => filterHandworkRows(receives, filters), [receives, filters]);
  const filteredGodownPcs = useMemo(() => filterHandworkRows(neckPcsGodownRows, filters), [neckPcsGodownRows, filters]);
  const totalGodownNeckPcs = useMemo(
    () => neckPcsGodownRows.reduce((s, r) => s + Number(r.neck_pcs ?? 0), 0),
    [neckPcsGodownRows]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 42, height: 42, borderRadius: '10px', backgroundColor: 'error.light', color: 'error.main', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <BlockOutlinedIcon />
              </Box>
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can access Handwork management.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const clearErr = (field) => {
    if (fieldErrors[field]) setFieldErrors((p) => ({ ...p, [field]: '' }));
    if (submitError) setSubmitError('');
  };

  const handleIssueSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || submitting) return;
    setSubmitError('');
    setSuccessMsg('');

    const payload = {
      programId,
      programColorId,
      fabricType,
      vendorName,
      issueDate,
      expectedReturnDate,
      issuePcs,
      remarks,
    };

    const validation = validateHandworkIssueInput(payload, { availableNeckPcs });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await handworkService.createHandworkIssue(payload, {
        availableNeckPcs,
        idempotencyKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to send Neck PCS to Handwork.');
        return;
      }
      setSuccessMsg(
        `Sent ${res.data.issue_pcs} Neck PCS to Handwork vendor ${res.data.vendor_name}.`
      );
      setIssuePcs('');
      setExpectedReturnDate('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadAll();
      if (typeof onChanged === 'function') onChanged(res.data);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceiveSaved = async (saved) => {
    setReceiveTarget(null);
    setSuccessMsg(
      `Received ${saved.received_pcs} Neck PCS from ${saved.vendor_name} into Godown Neck PCS.`
    );
    await loadAll();
    if (typeof onChanged === 'function') onChanged(saved);
  };

  const renderIssueRows = (rows, showReceiveAction) => (
    rows.length === 0 ? (
      <Box sx={{ textAlign: 'center', py: 5 }}>
        <Typography variant="body2" color="text.secondary">
          No Handwork records found.
        </Typography>
      </Box>
    ) : (
      <>
        <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
          {rows.map((row) => (
            <Card key={row.id} variant="outlined">
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {row.program_code} · {formatColorText(row)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Vendor: {row.vendor_name} · {row.fabric_type} · {row.issue_date}
                    </Typography>
                  </Box>
                  <Chip
                    size="small"
                    label={getHandworkStatusLabel(row.status)}
                    color={getStatusColor(row.status)}
                    variant="outlined"
                  />
                </Stack>
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: showReceiveAction && isAdmin && row.pending_pcs > 0 ? 1 : 0 }}>
                  <Chip size="small" label={`Issued: ${row.issue_pcs} PCS`} variant="outlined" />
                  <Chip size="small" label={`Recv: ${row.total_received_pcs} PCS`} variant="outlined" />
                  <Chip size="small" label={`Pending: ${row.pending_pcs} PCS`} color={row.pending_pcs > 0 ? 'warning' : 'success'} />
                </Stack>
                {showReceiveAction && isAdmin && row.pending_pcs > 0 && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                    onClick={() => setReceiveTarget(row)}
                    sx={{ minHeight: 34 }}
                  >
                    Receive PCS
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </Stack>

        <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Issue Date</TableCell>
                <TableCell>Program</TableCell>
                <TableCell>Color</TableCell>
                <TableCell>Vendor</TableCell>
                <TableCell align="right">Issued PCS</TableCell>
                <TableCell align="right">Received PCS</TableCell>
                <TableCell align="right">Pending PCS</TableCell>
                <TableCell>Status</TableCell>
                {showReceiveAction && isAdmin && <TableCell align="right">Action</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} hover>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.issue_date}</TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                  <TableCell>{formatColorText(row)}</TableCell>
                  <TableCell>{row.vendor_name}</TableCell>
                  <TableCell align="right">{row.issue_pcs}</TableCell>
                  <TableCell align="right">{row.total_received_pcs}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, color: row.pending_pcs > 0 ? 'warning.main' : 'success.main' }}>
                    {row.pending_pcs}
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={getHandworkStatusLabel(row.status)}
                      color={getStatusColor(row.status)}
                      variant="outlined"
                    />
                  </TableCell>
                  {showReceiveAction && isAdmin && (
                    <TableCell align="right">
                      {row.pending_pcs > 0 ? (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                          onClick={() => setReceiveTarget(row)}
                          sx={{ minHeight: 30, whiteSpace: 'nowrap' }}
                        >
                          Receive
                        </Button>
                      ) : (
                        <Typography variant="caption" color="text.secondary">Done</Typography>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </>
    )
  );

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Handwork (Neck PCS)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Godown Neck PCS → Handwork Vendor → Godown Neck PCS (PCS only, never meters).
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`Godown: ${totalGodownNeckPcs} PCS`} color="primary" variant="outlined" />
          <Chip size="small" label={`Pending: ${summary.totalPendingPcs} PCS`} color={summary.totalPendingPcs > 0 ? 'warning' : 'success'} variant="outlined" />
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadAll}
            disabled={loading}
            sx={{ minHeight: 36 }}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      <Alert severity="info" sx={{ mb: 3, fontSize: '0.8125rem' }}>
        <strong>Strict Unit &amp; Flow Rule:</strong> Handwork applies to <strong>NECK PCS</strong>{' '}
        only (no Dupatta, no meters). Stock must first be received into Godown Neck PCS from
        Embroidery before issuing to Handwork.
      </Alert>

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {successMsg}
        </Alert>
      )}
      {loadError && (
        <Alert severity="warning" sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {loadError}
        </Alert>
      )}

      <Card>
        <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: { xs: 1, sm: 3 } }}>
          <Tabs
            value={tab}
            onChange={(_e, next) => setTab(next)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Handwork management views"
          >
            {isAdmin && <Tab value="ISSUE" label="Handwork Issue" sx={{ textTransform: 'none', fontWeight: 600 }} />}
            <Tab value="PENDING" label={`Pending Handwork (${pendingIssues.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
            {isAdmin && <Tab value="RECEIVE" label="Receive Handwork" sx={{ textTransform: 'none', fontWeight: 600 }} />}
            <Tab value="HISTORY" label={`Handwork History (${issues.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
            <Tab value="GODOWN_PCS" label={`Neck PCS Stock (${totalGodownNeckPcs})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
          </Tabs>
        </Box>

        {tab !== 'ISSUE' && (
          <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2 }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 6, sm: 4 }}>
                <TextField size="small" label="Design No." placeholder="e.g., 2005" fullWidth value={filterProgram} onChange={(e) => setFilterProgram(e.target.value)} sx={FIELD_SX} />
              </Grid>
              <Grid size={{ xs: 6, sm: 4 }}>
                <TextField size="small" label="Color" placeholder="e.g., Red" fullWidth value={filterColor} onChange={(e) => setFilterColor(e.target.value)} sx={FIELD_SX} />
              </Grid>
              {tab !== 'GODOWN_PCS' && (
                <Grid size={{ xs: 12, sm: 4 }}>
                  <TextField size="small" label="Vendor" placeholder="Vendor name" fullWidth value={filterVendor} onChange={(e) => setFilterVendor(e.target.value)} sx={FIELD_SX} />
                </Grid>
              )}
            </Grid>
          </Box>
        )}

        <CardContent sx={{ p: { xs: 2.5, sm: 3 }, '&:last-child': { pb: { xs: 2.5, sm: 3 } } }}>
          {tab === 'ISSUE' && isAdmin ? (
            <Box component="form" onSubmit={handleIssueSubmit} noValidate>
              {submitError && (
                <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                  {submitError}
                </Alert>
              )}
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="hw-program"
                    label="Design Number"
                    select
                    fullWidth
                    required
                    value={programId}
                    onChange={(e) => {
                      setProgramId(e.target.value);
                      setProgramColorId('');
                      setFabricType('');
                      clearErr('programId');
                    }}
                    error={Boolean(fieldErrors.programId)}
                    helperText={fieldErrors.programId || ''}
                    disabled={submitting}
                    sx={FIELD_SX}
                  >
                    <MenuItem value=""><em>Select a Design...</em></MenuItem>
                    {programs.map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.program_code}{p.party_name ? ` — ${p.party_name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="hw-color"
                    label="Color"
                    select
                    fullWidth
                    required
                    value={programColorId}
                    onChange={(e) => {
                      setProgramColorId(e.target.value);
                      setFabricType('');
                      clearErr('programColorId');
                    }}
                    error={Boolean(fieldErrors.programColorId)}
                    helperText={fieldErrors.programColorId || ''}
                    disabled={submitting || !programId}
                    sx={FIELD_SX}
                  >
                    <MenuItem value=""><em>{programId ? 'Select a Color...' : 'Select Program first'}</em></MenuItem>
                    {colorsForProgram.map((c) => (
                      <MenuItem key={c.id} value={c.id}>{formatColorLabel(c)}</MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="hw-fabric-pcs"
                    label="Available Neck PCS Stock"
                    select
                    fullWidth
                    required
                    value={fabricType}
                    onChange={(e) => { setFabricType(e.target.value); clearErr('fabricType'); clearErr('issuePcs'); }}
                    error={Boolean(fieldErrors.fabricType)}
                    helperText={
                      fieldErrors.fabricType ||
                      (programId && programColorId && availableBuckets.length === 0
                        ? 'No Neck PCS in Godown. Record Returned Neck PCS first.'
                        : selectedBucket ? `Available: ${availableNeckPcs} PCS` : 'Select stock bucket')
                    }
                    disabled={submitting || !programColorId || availableBuckets.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value=""><em>{availableBuckets.length === 0 ? 'No Neck PCS stock' : 'Select bucket...'}</em></MenuItem>
                    {availableBuckets.map((b) => (
                      <MenuItem key={b.key} value={b.fabric_type}>
                        {b.fabric_type} — {b.neck_pcs} PCS available
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="hw-vendor"
                    label="Handwork Vendor / Person"
                    fullWidth
                    required
                    value={vendorName}
                    onChange={(e) => { setVendorName(e.target.value); clearErr('vendorName'); }}
                    error={Boolean(fieldErrors.vendorName)}
                    helperText={fieldErrors.vendorName || ''}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                  <TextField
                    id="hw-issue-date"
                    label="Issue Date"
                    type="date"
                    fullWidth
                    required
                    value={issueDate}
                    onChange={(e) => { setIssueDate(e.target.value); clearErr('issueDate'); }}
                    error={Boolean(fieldErrors.issueDate)}
                    helperText={fieldErrors.issueDate || ''}
                    disabled={submitting}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                  <TextField
                    id="hw-issue-pcs"
                    label="Issue PCS"
                    type="number"
                    fullWidth
                    required
                    value={issuePcs}
                    onChange={(e) => { setIssuePcs(e.target.value); clearErr('issuePcs'); }}
                    error={Boolean(fieldErrors.issuePcs)}
                    helperText={fieldErrors.issuePcs || (selectedBucket ? `Max: ${availableNeckPcs} PCS` : '')}
                    disabled={submitting || !selectedBucket}
                    slotProps={{ htmlInput: { min: 1, step: 1 } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="hw-expected-date"
                    label="Expected Return Date (Optional)"
                    type="date"
                    fullWidth
                    value={expectedReturnDate}
                    onChange={(e) => { setExpectedReturnDate(e.target.value); clearErr('expectedReturnDate'); }}
                    error={Boolean(fieldErrors.expectedReturnDate)}
                    helperText={fieldErrors.expectedReturnDate || ''}
                    disabled={submitting}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 8, md: 9 }}>
                  <TextField
                    id="hw-remarks"
                    label="Remarks (Optional)"
                    fullWidth
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4, md: 3 }}>
                  <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                    disabled={submitting || !selectedBucket || availableNeckPcs <= 0}
                    aria-busy={submitting}
                    sx={{ minHeight: 42 }}
                  >
                    {submitting ? 'Sending...' : 'Send to Handwork'}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          ) : loading ? (
            <Stack spacing={2} sx={{ alignItems: 'center', py: 6 }}>
              <CircularProgress size={26} />
              <Typography variant="body2" color="text.secondary">Loading Handwork data...</Typography>
            </Stack>
          ) : tab === 'PENDING' || tab === 'RECEIVE' ? (
            renderIssueRows(pendingIssues, true)
          ) : tab === 'HISTORY' ? (
            <Stack spacing={3}>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.5 }}>
                  Issue History ({filteredHistoryIssues.length})
                </Typography>
                {renderIssueRows(filteredHistoryIssues, true)}
              </Box>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.5 }}>
                  Receive History ({filteredReceives.length})
                </Typography>
                {filteredReceives.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">No Handwork receives recorded yet.</Typography>
                ) : (
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Received Date</TableCell>
                          <TableCell>Program</TableCell>
                          <TableCell>Color</TableCell>
                          <TableCell>Vendor</TableCell>
                          <TableCell align="right">Received PCS</TableCell>
                          <TableCell>Remarks</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {filteredReceives.map((r) => (
                          <TableRow key={r.id} hover>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.received_date}</TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>{r.program_code}</TableCell>
                            <TableCell>{formatColorText(r)}</TableCell>
                            <TableCell>{r.vendor_name}</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 700, color: 'success.main' }}>+{r.received_pcs} PCS</TableCell>
                            <TableCell sx={{ color: 'text.secondary' }}>{r.remarks || '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Box>
            </Stack>
          ) : (
            filteredGodownPcs.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 5 }}>
                <Typography variant="body2" color="text.secondary">
                  No Neck PCS stock available in Godown yet.
                </Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Program</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric Type</TableCell>
                      <TableCell align="right">Neck Meters</TableCell>
                      <TableCell align="right">Neck PCS</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredGodownPcs.map((row) => (
                      <TableRow key={row.key} hover>
                        <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                        <TableCell>{formatColorText(row)}</TableCell>
                        <TableCell>{row.fabric_type}</TableCell>
                        <TableCell align="right" sx={{ color: 'text.secondary' }}>
                          {Number(row.neck_meters ?? 0).toFixed(2)} m
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'primary.main' }}>
                          {row.neck_pcs} PCS
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <HandworkReceiveDialog
          open={Boolean(receiveTarget)}
          issue={receiveTarget}
          service={handworkService}
          onClose={() => setReceiveTarget(null)}
          onSaved={handleReceiveSaved}
        />
      )}
    </Box>
  );
}
