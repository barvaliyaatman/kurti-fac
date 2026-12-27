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
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService, { formatColorLabel } from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultProductionIssueService, {
  filterProductionIssues,
  getProductionIssueSummary,
  validateCombinedProductionIssueInput,
} from '../../services/productionIssueService.js';
import defaultProgramService from '../../services/programService.js';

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

/**
 * Combined Production Issue to Cutting (Neck PCS + Dupatta PCS Together).
 * - ADMIN: create combined issues from available Godown PCS stock & view history.
 * - OWNER: read-only access to history.
 * - CUTTING_MASTER: read-only view of issued Production records only.
 *
 * Strictly enforces:
 * - No Neck-only or Dupatta-only Production Issue.
 * - Quantities strictly from previously recorded Work returns in Godown PCS.
 * - Zero direct Embroidery/Handwork -> Cutting transfers.
 */
export default function ProductionIssueScreen({
  role,
  productionIssueService = defaultProductionIssueService,
  godownService = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  refreshKey = 0,
  onIssued,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER' || role === 'CUTTING_MASTER';

  const [issues, setIssues] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [colorsForProgram, setColorsForProgram] = useState([]);
  const [loading, setLoading] = useState(canView);
  const [loadError, setLoadError] = useState('');

  // Form state (Admin only)
  const [programId, setProgramId] = useState('');
  const [programColorId, setProgramColorId] = useState('');
  const [neckFabricType, setNeckFabricType] = useState('');
  const [dupattaFabricType, setDupattaFabricType] = useState('');
  const [neckPcs, setNeckPcs] = useState('');
  const [dupattaPcs, setDupattaPcs] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // History filters
  const [filterProgram, setFilterProgram] = useState('');
  const [filterColor, setFilterColor] = useState('');

  const loadAll = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setLoadError('');

    const tasks = [productionIssueService.listProductionIssues()];
    if (isAdmin) {
      tasks.push(godownService.listGodownStock());
      tasks.push(programService.listPrograms());
    }

    const results = await Promise.all(tasks);
    const issueRes = results[0];
    if (issueRes.error) {
      setIssues([]);
      setLoadError(issueRes.error.message || 'Unable to load Production Issues.');
    } else {
      setIssues(issueRes.data || []);
    }

    if (isAdmin) {
      setGodownRows(!results[1]?.error ? (results[1]?.data || []) : []);
      setPrograms(!results[2]?.error ? (results[2]?.data || []) : []);
    }
    setLoading(false);
  }, [canView, isAdmin, productionIssueService, godownService, programService]);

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

  const neckBuckets = useMemo(() => {
    if (!programId || !programColorId) return [];
    return godownRows.filter(
      (r) => r.program_id === programId && r.program_color_id === programColorId && Number(r.neck_pcs ?? 0) > 0
    );
  }, [godownRows, programId, programColorId]);

  const dupattaBuckets = useMemo(() => {
    if (!programId || !programColorId) return [];
    return godownRows.filter(
      (r) => r.program_id === programId && r.program_color_id === programColorId && Number(r.dupatta_pcs ?? 0) > 0
    );
  }, [godownRows, programId, programColorId]);

  const selectedNeckBucket = useMemo(
    () => neckBuckets.find((b) => b.fabric_type === neckFabricType) || null,
    [neckBuckets, neckFabricType]
  );
  const selectedDupattaBucket = useMemo(
    () => dupattaBuckets.find((b) => b.fabric_type === dupattaFabricType) || null,
    [dupattaBuckets, dupattaFabricType]
  );

  const availNeckPcs = selectedNeckBucket ? Number(selectedNeckBucket.neck_pcs ?? 0) : 0;
  const availDupattaPcs = selectedDupattaBucket ? Number(selectedDupattaBucket.dupatta_pcs ?? 0) : 0;

  const remNeck = selectedNeckBucket && neckPcs !== '' && Number.isInteger(Number(neckPcs))
    ? availNeckPcs - Number(neckPcs)
    : availNeckPcs;
  const remDupatta = selectedDupattaBucket && dupattaPcs !== '' && Number.isInteger(Number(dupattaPcs))
    ? availDupattaPcs - Number(dupattaPcs)
    : availDupattaPcs;

  const filteredIssues = useMemo(
    () => filterProductionIssues(issues, { searchProgram: filterProgram, color: filterColor }),
    [issues, filterProgram, filterColor]
  );
  const summary = useMemo(() => getProductionIssueSummary(filteredIssues), [filteredIssues]);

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
                Sign in with an active authorized account to view Production Issues.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const clearErr = (f) => {
    if (fieldErrors[f]) setFieldErrors((p) => ({ ...p, [f]: '' }));
    if (submitError) setSubmitError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || submitting) return;
    setSubmitError('');
    setSuccessMsg('');

    const payload = {
      programId,
      programColorId,
      neckFabricType,
      dupattaFabricType,
      neckPcs,
      dupattaPcs,
      issueDate,
      remarks,
    };

    const validation = validateCombinedProductionIssueInput(payload, {
      availableNeckPcs: availNeckPcs,
      availableDupattaPcs: availDupattaPcs,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await productionIssueService.createProductionIssue(payload, {
        availableNeckPcs: availNeckPcs,
        availableDupattaPcs: availDupattaPcs,
        idempotencyKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to create combined Production Issue.');
        return;
      }
      setSuccessMsg(
        `Issued ${res.data.neck_pcs} Neck PCS + ${res.data.dupatta_pcs} Dupatta PCS together to Cutting for Program ${res.data.program_code}.`
      );
      setNeckPcs('');
      setDupattaPcs('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadAll();
      if (typeof onIssued === 'function') onIssued(res.data);
    } finally {
      setSubmitting(false);
    }
  };

  const bothAvailable = Boolean(programColorId && neckBuckets.length > 0 && dupattaBuckets.length > 0);
  const canSubmit = Boolean(isAdmin && !submitting && selectedNeckBucket && selectedDupattaBucket && availNeckPcs > 0 && availDupattaPcs > 0);

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Production Issue (Neck + Dupatta)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {isAdmin
              ? 'Issue available Godown Neck PCS and Dupatta PCS together to Cutting in one transaction.'
              : 'Read-only view of combined Neck + Dupatta Production Issues sent to Cutting.'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`Issues: ${summary.count}`} variant="outlined" />
          <Chip size="small" label={`Neck: ${summary.totalNeckPcs} PCS`} color="secondary" variant="outlined" />
          <Chip size="small" label={`Dupatta: ${summary.totalDupattaPcs} PCS`} color="warning" variant="outlined" />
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

      {isAdmin && (
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 2.5, sm: 3.5 }, '&:last-child': { pb: { xs: 2.5, sm: 3.5 } } }}>
            <Typography variant="body1" sx={{ fontWeight: 700, mb: 2 }}>
              New Combined Production Issue
            </Typography>

            <Alert severity="info" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              Both <strong>Neck PCS</strong> and <strong>Dupatta PCS</strong> from completed Work
              returns in Godown must be issued <strong>together</strong> in one atomic transaction.
              Neck-only or Dupatta-only Production Issues are not allowed.
            </Alert>

            {successMsg && (
              <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {successMsg}
              </Alert>
            )}
            {submitError && (
              <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Box component="form" onSubmit={handleSubmit} noValidate>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    id="pi-program"
                    label="Design Number"
                    select
                    fullWidth
                    required
                    value={programId}
                    onChange={(e) => {
                      setProgramId(e.target.value);
                      setProgramColorId('');
                      setNeckFabricType('');
                      setDupattaFabricType('');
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

                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    id="pi-color"
                    label="Color"
                    select
                    fullWidth
                    required
                    value={programColorId}
                    onChange={(e) => {
                      setProgramColorId(e.target.value);
                      setNeckFabricType('');
                      setDupattaFabricType('');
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

                {programColorId && !bothAvailable && (
                  <Grid size={{ xs: 12 }}>
                    <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
                      {neckBuckets.length === 0 && dupattaBuckets.length === 0
                        ? 'Neither Neck PCS nor Dupatta PCS is available in Godown for this Program & Color.'
                        : neckBuckets.length === 0
                          ? 'Neck PCS is not available in Godown yet. Combined issue is blocked until both Neck & Dupatta PCS are available.'
                          : 'Dupatta PCS is not available in Godown yet. Record Returned Dupatta PCS from Embroidery first.'}
                    </Alert>
                  </Grid>
                )}

                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField
                    id="pi-neck-bucket"
                    label="Neck PCS Stock Bucket"
                    select
                    fullWidth
                    required
                    value={neckFabricType}
                    onChange={(e) => { setNeckFabricType(e.target.value); clearErr('neckFabricType'); clearErr('neckPcs'); }}
                    error={Boolean(fieldErrors.neckFabricType)}
                    helperText={selectedNeckBucket ? `Available: ${availNeckPcs} PCS` : neckBuckets.length === 0 && programColorId ? '0 Neck PCS in Godown' : ''}
                    disabled={submitting || neckBuckets.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value=""><em>{neckBuckets.length === 0 ? 'No Neck PCS' : 'Select bucket...'}</em></MenuItem>
                    {neckBuckets.map((b) => (
                      <MenuItem key={b.key} value={b.fabric_type}>{b.fabric_type} — {b.neck_pcs} PCS</MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField
                    id="pi-neck-pcs"
                    label="Neck Issued PCS"
                    type="number"
                    fullWidth
                    required
                    value={neckPcs}
                    onChange={(e) => { setNeckPcs(e.target.value); clearErr('neckPcs'); }}
                    error={Boolean(fieldErrors.neckPcs)}
                    helperText={fieldErrors.neckPcs || (selectedNeckBucket ? `Remaining: ${remNeck} PCS` : '')}
                    disabled={submitting || !selectedNeckBucket}
                    slotProps={{ htmlInput: { min: 1, step: 1 } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField
                    id="pi-dupatta-bucket"
                    label="Dupatta PCS Stock Bucket"
                    select
                    fullWidth
                    required
                    value={dupattaFabricType}
                    onChange={(e) => { setDupattaFabricType(e.target.value); clearErr('dupattaFabricType'); clearErr('dupattaPcs'); }}
                    error={Boolean(fieldErrors.dupattaFabricType)}
                    helperText={selectedDupattaBucket ? `Available: ${availDupattaPcs} PCS` : dupattaBuckets.length === 0 && programColorId ? '0 Dupatta PCS in Godown' : ''}
                    disabled={submitting || dupattaBuckets.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value=""><em>{dupattaBuckets.length === 0 ? 'No Dupatta PCS' : 'Select bucket...'}</em></MenuItem>
                    {dupattaBuckets.map((b) => (
                      <MenuItem key={b.key} value={b.fabric_type}>{b.fabric_type} — {b.dupatta_pcs} PCS</MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <TextField
                    id="pi-dupatta-pcs"
                    label="Dupatta Issued PCS"
                    type="number"
                    fullWidth
                    required
                    value={dupattaPcs}
                    onChange={(e) => { setDupattaPcs(e.target.value); clearErr('dupattaPcs'); }}
                    error={Boolean(fieldErrors.dupattaPcs)}
                    helperText={fieldErrors.dupattaPcs || (selectedDupattaBucket ? `Remaining: ${remDupatta} PCS` : '')}
                    disabled={submitting || !selectedDupattaBucket}
                    slotProps={{ htmlInput: { min: 1, step: 1 } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4, md: 3 }}>
                  <TextField
                    id="pi-issue-date"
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

                <Grid size={{ xs: 12, sm: 8, md: 6 }}>
                  <TextField
                    id="pi-remarks"
                    label="Remarks (Optional)"
                    fullWidth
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
                    disabled={!canSubmit}
                    aria-busy={submitting}
                    sx={{ minHeight: 42 }}
                  >
                    {submitting ? 'Issuing...' : 'Issue Both to Cutting'}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>
      )}

      {/* Production Issue History */}
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2 }}>
            <Typography variant="body1" sx={{ fontWeight: 700 }}>
              Production Issue History ({filteredIssues.length})
            </Typography>
            <Stack direction="row" spacing={1.5}>
              <TextField size="small" label="Design No." placeholder="e.g., 2005" value={filterProgram} onChange={(e) => setFilterProgram(e.target.value)} sx={{ ...FIELD_SX, width: 150 }} />
              <TextField size="small" label="Color" placeholder="e.g., Red" value={filterColor} onChange={(e) => setFilterColor(e.target.value)} sx={{ ...FIELD_SX, width: 150 }} />
            </Stack>
          </Stack>

          {loadError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>{loadError}</Alert>
          )}

          {loading ? (
            <Stack spacing={2} sx={{ alignItems: 'center', py: 5 }}>
              <CircularProgress size={26} />
              <Typography variant="body2" color="text.secondary">Loading Production Issues...</Typography>
            </Stack>
          ) : filteredIssues.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 5 }}>
              <Typography variant="body2" color="text.secondary">No combined Production Issues recorded yet.</Typography>
            </Box>
          ) : (
            <>
              <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {filteredIssues.map((row) => (
                  <Card key={row.id} variant="outlined">
                    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {row.program_code} · {formatColorText(row)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                        Issued {row.issue_date} · {row.remarks || 'Combined handoff to Cutting'}
                      </Typography>
                      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                        <Chip size="small" color="secondary" label={`Neck: ${row.neck_pcs} PCS (${row.neck_fabric_type})`} variant="outlined" />
                        <Chip size="small" color="warning" label={`Dupatta: ${row.dupatta_pcs} PCS (${row.dupatta_fabric_type})`} variant="outlined" />
                        <Chip size="small" color="info" label={row.destination_location || 'CUTTING'} variant="outlined" />
                      </Stack>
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
                      <TableCell>Destination</TableCell>
                      <TableCell align="right">Neck Issued PCS</TableCell>
                      <TableCell align="right">Dupatta Issued PCS</TableCell>
                      <TableCell>Remarks</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredIssues.map((row) => (
                      <TableRow key={row.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.issue_date}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                        <TableCell>{formatColorText(row)}</TableCell>
                        <TableCell>
                          <Chip size="small" color="info" label={row.destination_location || 'CUTTING'} variant="outlined" />
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'secondary.main' }}>
                          {row.neck_pcs} PCS ({row.neck_fabric_type})
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'warning.main' }}>
                          {row.dupatta_pcs} PCS ({row.dupatta_fabric_type})
                        </TableCell>
                        <TableCell sx={{ color: 'text.secondary' }}>{row.remarks || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
