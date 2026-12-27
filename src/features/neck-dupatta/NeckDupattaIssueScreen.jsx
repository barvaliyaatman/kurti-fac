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
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService, { formatColorLabel } from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService, { getComponentAvailableMeters } from '../../services/godownService.js';
import defaultHandworkService from '../../services/handworkService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';
import defaultNeckDupattaService, {
  filterNeckDupattaIssues,
  filterNeckDupattaReturns,
  filterPendingReturns,
  getAllowedDestinations,
  getIssueHistorySummary,
  getReturnHistorySummary,
  getReturnStatusLabel,
  validateNeckDupattaIssueInput,
} from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import DupattaPcsReceiptDialog from './DupattaPcsReceiptDialog.jsx';
import NeckPcsReceiptDialog from './NeckPcsReceiptDialog.jsx';
import ReturnEntryDialog from './ReturnEntryDialog.jsx';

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

function getStatusChipColor(status) {
  if (status === 'FULLY_RETURNED') return 'success';
  if (status === 'PARTIALLY_RETURNED') return 'warning';
  return 'info';
}

/**
 * Phone-first Neck & Dupatta Issue + Return Management Screen.
 * - ADMIN: issue material from NECK/DUPATTA Godown stock, record partial/full
 *   returns back into NECK/DUPATTA Godown stock, and view all histories.
 * - OWNER: read-only access to Issue, Pending Return, and Return histories.
 * - CUTTING_MASTER / unknown: access denied.
 */
export default function NeckDupattaIssueScreen({
  role,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
  productionIssueService = defaultProductionIssueService,
  godownService = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  refreshKey = 0,
  onIssued,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [issues, setIssues] = useState([]);
  const [returns, setReturns] = useState([]);
  const [pcsReceipts, setPcsReceipts] = useState([]);
  const [dupattaPcsReceipts, setDupattaPcsReceipts] = useState([]);
  const [issuesLoading, setIssuesLoading] = useState(canView);
  const [issuesError, setIssuesError] = useState('');
  const [returnsError, setReturnsError] = useState('');
  const [pcsReceiptsError, setPcsReceiptsError] = useState('');
  const [dupattaPcsError, setDupattaPcsError] = useState('');

  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [colorsForProgram, setColorsForProgram] = useState([]);
  const [stockLoading, setStockLoading] = useState(isAdmin);
  const [stockError, setStockError] = useState('');

  const [programId, setProgramId] = useState('');
  const [programColorId, setProgramColorId] = useState('');
  const [fabricType, setFabricType] = useState('');
  const [materialType, setMaterialType] = useState('NECK');
  const [destination, setDestination] = useState('EMBROIDERY');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [meterQty, setMeterQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Return & PCS receipt dialog states
  const [returnTargetIssue, setReturnTargetIssue] = useState(null);
  const [pcsReceiptTargetIssue, setPcsReceiptTargetIssue] = useState(null);
  const [dupattaPcsTargetIssue, setDupattaPcsTargetIssue] = useState(null);

  // History tabs & filters
  const [historyTab, setHistoryTab] = useState('NECK'); // 'NECK' | 'DUPATTA' | 'PENDING_RETURNS' | 'RETURN_HISTORY' | 'PCS_RECEIPTS' | 'DUPATTA_PCS_RECEIPTS'
  const [filterProgram, setFilterProgram] = useState('');
  const [filterColor, setFilterColor] = useState('');
  const [filterMaterial, setFilterMaterial] = useState('ALL');
  const [filterDestination, setFilterDestination] = useState('ALL');

  const loadAll = useCallback(async () => {
    if (!canView) return;
    setIssuesLoading(true);
    setIssuesError('');
    setReturnsError('');
    if (isAdmin) {
      setStockLoading(true);
      setStockError('');
    }

    const tasks = [
      neckDupattaService.listIssues(),
      neckDupattaService.listReturns(),
      handworkService.listNeckPcsReceipts(),
      productionIssueService.listDupattaPcsReceipts(),
    ];
    if (isAdmin) {
      tasks.push(godownService.listGodownStock());
      tasks.push(programService.listPrograms());
    }

    const results = await Promise.all(tasks);
    const issueRes = results[0];
    const returnRes = results[1];
    const pcsRes = results[2];
    const dupPcsRes = results[3];

    if (issueRes.error) {
      setIssues([]);
      setIssuesError(issueRes.error.message || 'Unable to load Neck & Dupatta issue history.');
    } else {
      setIssues(issueRes.data || []);
    }

    if (returnRes.error) {
      setReturns([]);
      setReturnsError(returnRes.error.message || 'Unable to load return history.');
    } else {
      setReturns(returnRes.data || []);
    }

    if (pcsRes?.error) {
      setPcsReceipts([]);
      setPcsReceiptsError(pcsRes.error.message || 'Unable to load Neck PCS receipts.');
    } else {
      setPcsReceipts(pcsRes?.data || []);
    }

    if (dupPcsRes?.error) {
      setDupattaPcsReceipts([]);
      setDupattaPcsError(dupPcsRes.error.message || 'Unable to load Dupatta PCS receipts.');
    } else {
      setDupattaPcsReceipts(dupPcsRes?.data || []);
    }
    setIssuesLoading(false);

    if (isAdmin) {
      const godownRes = results[4];
      const progRes = results[5];
      if (godownRes.error) {
        setGodownRows([]);
        setStockError(godownRes.error.message || 'Unable to load Godown stock.');
      } else {
        setGodownRows(godownRes.data || []);
      }
      setPrograms(!progRes.error ? (progRes.data || []) : []);
      setStockLoading(false);
    }
  }, [canView, isAdmin, neckDupattaService, handworkService, productionIssueService, godownService, programService]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshKey]);

  useEffect(() => {
    let active = true;
    async function fetchColors() {
      if (!isAdmin || !programId) {
        setColorsForProgram([]);
        return;
      }
      const res = await colorService.listProgramColors(programId);
      if (active) {
        setColorsForProgram(res.error ? [] : (res.data || []));
      }
    }
    fetchColors();
    return () => {
      active = false;
    };
  }, [isAdmin, programId, colorService]);

  // STRICT component-level stock:
  //   - NECK issue    -> reads ONLY neck_meters in GODOWN
  //   - DUPATTA issue -> reads ONLY dupatta_meters in GODOWN
  //   - NEVER falls back to GENERAL stock!
  const availableBuckets = useMemo(() => {
    if (!programId || !programColorId) return [];
    return godownRows.filter((r) => {
      if (r.program_id !== programId || r.program_color_id !== programColorId) return false;
      return getComponentAvailableMeters(r, materialType) > 0;
    });
  }, [godownRows, programId, programColorId, materialType]);

  const selectedBucket = useMemo(
    () => availableBuckets.find((b) => b.fabric_type === fabricType) || null,
    [availableBuckets, fabricType]
  );

  const selectedComponentMeters = selectedBucket
    ? getComponentAvailableMeters(selectedBucket, materialType)
    : 0;

  const allowedDestinations = useMemo(
    () => getAllowedDestinations(materialType),
    [materialType]
  );

  const neckAll = useMemo(
    () => filterNeckDupattaIssues(issues, { materialType: 'NECK' }),
    [issues]
  );
  const dupattaAll = useMemo(
    () => filterNeckDupattaIssues(issues, { materialType: 'DUPATTA' }),
    [issues]
  );
  const neckSummary = useMemo(() => getIssueHistorySummary(neckAll), [neckAll]);
  const dupattaSummary = useMemo(() => getIssueHistorySummary(dupattaAll), [dupattaAll]);
  const pendingAll = useMemo(() => filterPendingReturns(issues), [issues]);
  const returnSummary = useMemo(() => getReturnHistorySummary(returns), [returns]);

  const commonFilter = useMemo(
    () => ({
      searchProgram: filterProgram,
      color: filterColor,
      destination: filterDestination,
    }),
    [filterProgram, filterColor, filterDestination]
  );

  const displayedIssues = useMemo(() => {
    if (historyTab === 'NECK') {
      return filterNeckDupattaIssues(issues, { ...commonFilter, materialType: 'NECK' });
    }
    if (historyTab === 'DUPATTA') {
      return filterNeckDupattaIssues(issues, { ...commonFilter, materialType: 'DUPATTA' });
    }
    if (historyTab === 'PENDING_RETURNS') {
      return filterPendingReturns(issues, { ...commonFilter, materialType: filterMaterial });
    }
    return [];
  }, [historyTab, issues, commonFilter, filterMaterial]);

  const displayedReturns = useMemo(
    () => filterNeckDupattaReturns(returns, { ...commonFilter, materialType: filterMaterial }),
    [returns, commonFilter, filterMaterial]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: 'error.light',
                  color: 'error.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BlockOutlinedIcon />
              </Box>
              <Typography variant="h4" component="h1">
                Access Denied
              </Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Neck &amp; Dupatta issue and return records.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const clearFieldError = (name) => {
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (submitError) setSubmitError('');
  };

  const handleMaterialTypeChange = (nextType) => {
    setMaterialType(nextType);
    setFabricType('');
    // Enforce Dupatta -> Embroidery ONLY immediately
    if (nextType === 'DUPATTA') {
      setDestination('EMBROIDERY');
    }
    clearFieldError('materialType');
    clearFieldError('destination');
    clearFieldError('fabricType');
    clearFieldError('meterQty');
  };

  const handleProgramChange = (nextProgId) => {
    setProgramId(nextProgId);
    setProgramColorId('');
    setFabricType('');
    clearFieldError('programId');
    clearFieldError('programColorId');
    clearFieldError('fabricType');
  };

  const handleColorChange = (nextColorId) => {
    setProgramColorId(nextColorId);
    setFabricType('');
    clearFieldError('programColorId');
    clearFieldError('fabricType');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || submitting) return;

    setSubmitError('');
    setSuccessMsg('');

    const availableMeters = selectedComponentMeters;
    const payload = {
      programId,
      programColorId,
      fabricType,
      materialType,
      destination,
      issueDate,
      meterQty,
      remarks,
    };

    const validation = validateNeckDupattaIssueInput(payload, { availableMeters });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await neckDupattaService.createIssue(payload, {
        availableMeters,
        idempotencyKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to record issue.');
        return;
      }

      const saved = res.data;
      setSuccessMsg(
        `Issued ${Number(saved?.meter_qty ?? meterQty).toFixed(2)} m of ${materialType === 'DUPATTA' ? 'Dupatta' : 'Neck'} ` +
          `(${saved?.fabric_type || fabricType}) to ${destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}.`
      );
      setHistoryTab(materialType);
      setMeterQty('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadAll();
      if (typeof onIssued === 'function') {
        onIssued(saved);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnSaved = async (savedReturn) => {
    setReturnTargetIssue(null);
    setSuccessMsg(
      `Returned ${Number(savedReturn?.meter_qty ?? 0).toFixed(2)} m of ${savedReturn?.material_type || ''} ` +
        `from ${savedReturn?.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} back to Godown ${savedReturn?.material_type || ''}.`
    );
    await loadAll();
    if (typeof onIssued === 'function') {
      onIssued(savedReturn);
    }
  };

  const handlePcsReceiptSaved = async (saved) => {
    setPcsReceiptTargetIssue(null);
    setSuccessMsg(
      `Recorded ${saved?.pcs_qty ?? 0} Returned Neck PCS into Godown Neck PCS stock (separate from meters).`
    );
    setHistoryTab('PCS_RECEIPTS');
    await loadAll();
    if (typeof onIssued === 'function') {
      onIssued(saved);
    }
  };

  const handleDupattaPcsReceiptSaved = async (saved) => {
    setDupattaPcsTargetIssue(null);
    setSuccessMsg(
      `Recorded ${saved?.pcs_qty ?? 0} Returned Dupatta PCS into Godown Dupatta PCS stock (separate from meters).`
    );
    setHistoryTab('DUPATTA_PCS_RECEIPTS');
    await loadAll();
    if (typeof onIssued === 'function') {
      onIssued(saved);
    }
  };

  const canAttemptSubmit = Boolean(
    isAdmin && !submitting && selectedBucket && selectedComponentMeters > 0
  );

  const hasFilters = Boolean(
    filterProgram || filterColor || filterMaterial !== 'ALL' || filterDestination !== 'ALL'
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
            Neck &amp; Dupatta Issue &amp; Return
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {isAdmin
              ? 'Issue Neck/Dupatta from Godown component stock and record partial or full returns.'
              : 'Read-only view of Neck & Dupatta issues, pending returns, and return history.'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip
            size="small"
            label={`Neck: ${neckSummary.totalMeters.toFixed(2)} m`}
            variant="outlined"
          />
          <Chip
            size="small"
            label={`Dupatta: ${dupattaSummary.totalMeters.toFixed(2)} m`}
            variant="outlined"
          />
          <Chip
            size="small"
            label={`Pending Returns: ${pendingAll.length}`}
            color={pendingAll.length > 0 ? 'warning' : 'success'}
            variant="outlined"
          />
          <Button
            size="small"
            variant="outlined"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadAll}
            disabled={issuesLoading || stockLoading}
            sx={{ minHeight: 36 }}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      <Alert severity="info" sx={{ mb: 3, fontSize: '0.8125rem' }}>
        <strong>Component Stock Rule:</strong> Neck issues deduct strictly from{' '}
        <strong>NECK</strong> Godown stock and Dupatta issues deduct strictly from{' '}
        <strong>DUPATTA</strong> Godown stock — never from <strong>GENERAL</strong> stock.
        Returns strictly credit back to their matching <strong>NECK</strong> or{' '}
        <strong>DUPATTA</strong> component inside Godown.
      </Alert>

      {successMsg && (
        <Alert
          severity="success"
          onClose={() => setSuccessMsg('')}
          sx={{ mb: 3, fontSize: '0.8125rem' }}
        >
          {successMsg}
        </Alert>
      )}

      {/* Admin-only Issue Entry Form */}
      {isAdmin && (
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 2.5, sm: 3.5 }, '&:last-child': { pb: { xs: 2.5, sm: 3.5 } } }}>
            <Typography variant="body1" sx={{ fontWeight: 700, mb: 2 }}>
              New Material Issue
            </Typography>

            {stockError && (
              <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {stockError}
              </Alert>
            )}
            {submitError && (
              <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Box component="form" onSubmit={handleSubmit} noValidate>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="nd-program"
                    label="Design Number"
                    select
                    fullWidth
                    required
                    value={programId}
                    onChange={(e) => handleProgramChange(e.target.value)}
                    error={Boolean(fieldErrors.programId)}
                    helperText={fieldErrors.programId || ''}
                    disabled={submitting || stockLoading}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>Select a Design...</em>
                    </MenuItem>
                    {programs.map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.program_code}
                        {p.party_name ? ` — ${p.party_name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="nd-color"
                    label="Color No. / Color Name"
                    select
                    fullWidth
                    required
                    value={programColorId}
                    onChange={(e) => handleColorChange(e.target.value)}
                    error={Boolean(fieldErrors.programColorId)}
                    helperText={fieldErrors.programColorId || ''}
                    disabled={submitting || !programId}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>{programId ? 'Select a Color...' : 'Select Program first'}</em>
                    </MenuItem>
                    {colorsForProgram.map((c) => (
                      <MenuItem key={c.id} value={c.id}>
                        {formatColorLabel(c)}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="nd-fabric-bucket"
                    label="Godown Fabric Stock Bucket"
                    select
                    fullWidth
                    required
                    value={fabricType}
                    onChange={(e) => {
                      setFabricType(e.target.value);
                      clearFieldError('fabricType');
                      clearFieldError('meterQty');
                    }}
                    error={Boolean(fieldErrors.fabricType)}
                    helperText={
                      fieldErrors.fabricType ||
                      (programId && programColorId && availableBuckets.length === 0
                        ? `No ${materialType} stock in Godown. Allocate from GENERAL first.`
                        : selectedBucket
                          ? `Available ${materialType}: ${selectedComponentMeters.toFixed(2)} m`
                          : `Choose fabric with ${materialType} stock`)
                    }
                    disabled={submitting || !programColorId || availableBuckets.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>
                        {!programColorId
                          ? 'Select Color first'
                          : availableBuckets.length === 0
                            ? `No ${materialType} stock`
                            : 'Select Fabric Type...'}
                      </em>
                    </MenuItem>
                    {availableBuckets.map((b) => (
                      <MenuItem key={b.key} value={b.fabric_type}>
                        {b.fabric_type} — {getComponentAvailableMeters(b, materialType).toFixed(2)} m {materialType}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="nd-material-type"
                    label="Material Type"
                    select
                    fullWidth
                    required
                    value={materialType}
                    onChange={(e) => handleMaterialTypeChange(e.target.value)}
                    error={Boolean(fieldErrors.materialType)}
                    helperText={fieldErrors.materialType || 'Tracked separately'}
                    disabled={submitting}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="NECK">Neck</MenuItem>
                    <MenuItem value="DUPATTA">Dupatta</MenuItem>
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="nd-destination"
                    label="Destination"
                    select
                    fullWidth
                    required
                    value={destination}
                    onChange={(e) => {
                      setDestination(e.target.value);
                      clearFieldError('destination');
                    }}
                    error={Boolean(fieldErrors.destination)}
                    helperText={
                      fieldErrors.destination ||
                      (materialType === 'DUPATTA'
                        ? 'Dupatta goes to Embroidery only'
                        : 'Select Embroidery or Khatli')
                    }
                    disabled={submitting || materialType === 'DUPATTA'}
                    sx={FIELD_SX}
                  >
                    {allowedDestinations.map((d) => (
                      <MenuItem key={d} value={d}>
                        {d === 'EMBROIDERY' ? 'Embroidery' : 'Khatli'}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="nd-issue-date"
                    label="Issue Date"
                    type="date"
                    fullWidth
                    required
                    value={issueDate}
                    onChange={(e) => {
                      setIssueDate(e.target.value);
                      clearFieldError('issueDate');
                    }}
                    error={Boolean(fieldErrors.issueDate)}
                    helperText={fieldErrors.issueDate || ''}
                    disabled={submitting}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="nd-meter-qty"
                    label="Meter Quantity"
                    type="number"
                    fullWidth
                    required
                    placeholder="e.g., 25.00"
                    value={meterQty}
                    onChange={(e) => {
                      setMeterQty(e.target.value);
                      clearFieldError('meterQty');
                    }}
                    error={Boolean(fieldErrors.meterQty)}
                    helperText={
                      fieldErrors.meterQty ||
                      (selectedBucket
                        ? `Max ${materialType}: ${selectedComponentMeters.toFixed(2)} m`
                        : 'Select stock first')
                    }
                    disabled={submitting || !selectedBucket}
                    slotProps={{ htmlInput: { min: 0.001, step: 'any' } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 8, md: 9 }}>
                  <TextField
                    id="nd-remarks"
                    label="Remarks (Optional)"
                    fullWidth
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4, md: 3 }} sx={{ display: 'flex', alignItems: 'flex-start' }}>
                  <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                    disabled={!canAttemptSubmit}
                    aria-busy={submitting}
                    sx={{ minHeight: 42 }}
                  >
                    {submitting
                      ? 'Issuing...'
                      : `Issue ${materialType === 'DUPATTA' ? 'Dupatta' : 'Neck'}`}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>
      )}

      {/* Histories & Pending Returns */}
      <Card>
        <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: { xs: 1, sm: 3 } }}>
          <Tabs
            value={historyTab}
            onChange={(_e, next) => setHistoryTab(next)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Neck and Dupatta issue and return tabs"
          >
            <Tab
              value="NECK"
              label={`Neck Issues (${neckSummary.count})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
            <Tab
              value="DUPATTA"
              label={`Dupatta Issues (${dupattaSummary.count})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
            <Tab
              value="PENDING_RETURNS"
              label={`Pending Returns (${pendingAll.length})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
            <Tab
              value="RETURN_HISTORY"
              label={`Return History (${returnSummary.count})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
            <Tab
              value="PCS_RECEIPTS"
              label={`Neck PCS Receipts (${pcsReceipts.length})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
            <Tab
              value="DUPATTA_PCS_RECEIPTS"
              label={`Dupatta PCS Receipts (${dupattaPcsReceipts.length})`}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            />
          </Tabs>
        </Box>

        {/* Compact Filter Bar */}
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2 }}>
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 6, sm: 3 }}>
              <TextField
                size="small"
                label="Design No."
                placeholder="e.g., 2005"
                fullWidth
                value={filterProgram}
                onChange={(e) => setFilterProgram(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3 }}>
              <TextField
                size="small"
                label="Color"
                placeholder="e.g., Red"
                fullWidth
                value={filterColor}
                onChange={(e) => setFilterColor(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            {(historyTab === 'PENDING_RETURNS' || historyTab === 'RETURN_HISTORY') && (
              <Grid size={{ xs: 6, sm: 2.5 }}>
                <TextField
                  size="small"
                  label="Material"
                  select
                  fullWidth
                  value={filterMaterial}
                  onChange={(e) => setFilterMaterial(e.target.value)}
                  sx={FIELD_SX}
                >
                  <MenuItem value="ALL">All</MenuItem>
                  <MenuItem value="NECK">Neck</MenuItem>
                  <MenuItem value="DUPATTA">Dupatta</MenuItem>
                </TextField>
              </Grid>
            )}
            <Grid size={{ xs: 6, sm: historyTab === 'PENDING_RETURNS' || historyTab === 'RETURN_HISTORY' ? 2.5 : 4 }}>
              <TextField
                size="small"
                label="Destination"
                select
                fullWidth
                value={filterDestination}
                onChange={(e) => setFilterDestination(e.target.value)}
                sx={FIELD_SX}
              >
                <MenuItem value="ALL">All</MenuItem>
                <MenuItem value="EMBROIDERY">Embroidery</MenuItem>
                <MenuItem value="KHATLI">Khatli</MenuItem>
              </TextField>
            </Grid>
            {hasFilters && (
              <Grid size={{ xs: 12, sm: 1 }}>
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => {
                    setFilterProgram('');
                    setFilterColor('');
                    setFilterMaterial('ALL');
                    setFilterDestination('ALL');
                  }}
                  sx={{ minHeight: 36, width: '100%' }}
                >
                  Clear
                </Button>
              </Grid>
            )}
          </Grid>
        </Box>

        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          {historyTab !== 'RETURN_HISTORY' && issuesError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {issuesError}
            </Alert>
          )}
          {historyTab === 'RETURN_HISTORY' && returnsError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {returnsError}
            </Alert>
          )}
          {historyTab === 'PCS_RECEIPTS' && pcsReceiptsError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {pcsReceiptsError}
            </Alert>
          )}
          {historyTab === 'DUPATTA_PCS_RECEIPTS' && dupattaPcsError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {dupattaPcsError}
            </Alert>
          )}

          {issuesLoading ? (
            <Stack spacing={2} sx={{ alignItems: 'center', py: 6 }}>
              <CircularProgress size={26} />
              <Typography variant="body2" color="text.secondary">
                Loading records...
              </Typography>
            </Stack>
          ) : historyTab === 'DUPATTA_PCS_RECEIPTS' ? (
            dupattaPcsReceipts.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 5 }}>
                <Typography variant="body2" color="text.secondary">
                  No Returned Dupatta PCS receipts recorded yet.
                </Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Receipt Date</TableCell>
                      <TableCell>Program</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric</TableCell>
                      <TableCell align="right">Dupatta PCS Received</TableCell>
                      <TableCell>Remarks</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {dupattaPcsReceipts.map((r) => (
                      <TableRow key={r.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.receipt_date}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{r.program_code}</TableCell>
                        <TableCell>{formatColorText(r)}</TableCell>
                        <TableCell>{r.fabric_type}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'warning.main' }}>
                          +{r.pcs_qty} PCS
                        </TableCell>
                        <TableCell sx={{ color: 'text.secondary' }}>{r.remarks || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )
          ) : historyTab === 'PCS_RECEIPTS' ? (
            pcsReceipts.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 5 }}>
                <Typography variant="body2" color="text.secondary">
                  No Returned Neck PCS receipts recorded yet.
                </Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Receipt Date</TableCell>
                      <TableCell>Program</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric</TableCell>
                      <TableCell align="right">Neck PCS Received</TableCell>
                      <TableCell>Remarks</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {pcsReceipts.map((r) => (
                      <TableRow key={r.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.receipt_date}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{r.program_code}</TableCell>
                        <TableCell>{formatColorText(r)}</TableCell>
                        <TableCell>{r.fabric_type}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'primary.main' }}>
                          +{r.pcs_qty} PCS
                        </TableCell>
                        <TableCell sx={{ color: 'text.secondary' }}>{r.remarks || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )
          ) : historyTab === 'RETURN_HISTORY' ? (
            displayedReturns.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 5 }}>
                <Typography variant="body2" color="text.secondary">
                  No return records found.
                </Typography>
              </Box>
            ) : (
              <>
                <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
                  {displayedReturns.map((row) => (
                    <Card key={row.id} variant="outlined">
                      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 0.75 }}>
                          <Box>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {row.program_code} · {formatColorText(row)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {row.fabric_type} · {row.material_type} · Returned {row.return_date}
                            </Typography>
                          </Box>
                          <Chip
                            size="small"
                            label={`From ${row.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}`}
                            color={row.source_destination === 'KHATLI' ? 'warning' : 'info'}
                            variant="outlined"
                          />
                        </Stack>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography variant="caption" color="text.secondary">
                            {row.remarks || 'No remarks'}
                          </Typography>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: 'success.main' }}>
                            +{Number(row.meter_qty).toFixed(2)} m
                          </Typography>
                        </Stack>
                      </CardContent>
                    </Card>
                  ))}
                </Stack>

                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Return Date</TableCell>
                        <TableCell>Program</TableCell>
                        <TableCell>Color</TableCell>
                        <TableCell>Fabric</TableCell>
                        <TableCell>Material</TableCell>
                        <TableCell>From</TableCell>
                        <TableCell align="right">Returned</TableCell>
                        <TableCell>Remarks</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {displayedReturns.map((row) => (
                        <TableRow key={row.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.return_date}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                          <TableCell>{formatColorText(row)}</TableCell>
                          <TableCell>{row.fabric_type}</TableCell>
                          <TableCell>{row.material_type}</TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={row.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                              color={row.source_destination === 'KHATLI' ? 'warning' : 'info'}
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color: 'success.main' }}>
                            +{Number(row.meter_qty).toFixed(2)} m
                          </TableCell>
                          <TableCell sx={{ color: 'text.secondary' }}>
                            {row.remarks || '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </>
            )
          ) : displayedIssues.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 5 }}>
              <Typography variant="body2" color="text.secondary">
                {historyTab === 'PENDING_RETURNS'
                  ? 'No pending returns found.'
                  : `No ${historyTab === 'DUPATTA' ? 'Dupatta' : 'Neck'} issue records found.`}
              </Typography>
            </Box>
          ) : (
            <>
              {/* Phone-first compact rows */}
              <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {displayedIssues.map((row) => {
                  const outstanding = Number(row.outstanding_meters ?? row.meter_qty ?? 0);
                  return (
                    <Card key={row.id} variant="outlined">
                      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                          <Box>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {row.program_code} · {formatColorText(row)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {row.fabric_type} · {row.material_type} · {row.issue_date}
                            </Typography>
                          </Box>
                          <Chip
                            size="small"
                            label={row.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                            color={row.destination === 'KHATLI' ? 'warning' : 'info'}
                            variant="outlined"
                          />
                        </Stack>

                        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: 1 }}>
                          <Chip size="small" label={`Issued: ${Number(row.meter_qty).toFixed(2)} m`} variant="outlined" />
                          <Chip size="small" label={`Ret: ${Number(row.total_returned_meters ?? 0).toFixed(2)} m`} variant="outlined" />
                          <Chip size="small" label={`Out: ${outstanding.toFixed(2)} m`} color={outstanding > 0 ? 'warning' : 'success'} />
                        </Stack>

                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <Chip
                            size="small"
                            label={getReturnStatusLabel(row.return_status)}
                            color={getStatusChipColor(row.return_status)}
                            variant="outlined"
                          />
                          {isAdmin && (
                            <Stack direction="row" spacing={1}>
                              {row.material_type === 'NECK' && row.destination === 'EMBROIDERY' && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="secondary"
                                  startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                  onClick={() => setPcsReceiptTargetIssue(row)}
                                  sx={{ minHeight: 34 }}
                                >
                                  Neck PCS
                                </Button>
                              )}
                              {row.material_type === 'DUPATTA' && row.destination === 'EMBROIDERY' && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="warning"
                                  startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                  onClick={() => setDupattaPcsTargetIssue(row)}
                                  sx={{ minHeight: 34 }}
                                >
                                  Dupatta PCS
                                </Button>
                              )}
                              {outstanding > 0 && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                                  onClick={() => setReturnTargetIssue(row)}
                                  sx={{ minHeight: 34 }}
                                >
                                  Return
                                </Button>
                              )}
                            </Stack>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  );
                })}
              </Stack>

              {/* Desktop table */}
              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Program</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric</TableCell>
                      {historyTab === 'PENDING_RETURNS' && <TableCell>Material</TableCell>}
                      <TableCell>Destination</TableCell>
                      <TableCell align="right">Issued</TableCell>
                      <TableCell align="right">Returned</TableCell>
                      <TableCell align="right">Outstanding</TableCell>
                      <TableCell>Status</TableCell>
                      {isAdmin && <TableCell align="right">Action</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {displayedIssues.map((row) => {
                      const outstanding = Number(row.outstanding_meters ?? row.meter_qty ?? 0);
                      return (
                        <TableRow key={row.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.issue_date}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                          <TableCell>{formatColorText(row)}</TableCell>
                          <TableCell>{row.fabric_type}</TableCell>
                          {historyTab === 'PENDING_RETURNS' && <TableCell>{row.material_type}</TableCell>}
                          <TableCell>
                            <Chip
                              size="small"
                              label={row.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                              color={row.destination === 'KHATLI' ? 'warning' : 'info'}
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell align="right">{Number(row.meter_qty).toFixed(2)} m</TableCell>
                          <TableCell align="right">{Number(row.total_returned_meters ?? 0).toFixed(2)} m</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color: outstanding > 0 ? 'warning.main' : 'success.main' }}>
                            {outstanding.toFixed(2)} m
                          </TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={getReturnStatusLabel(row.return_status)}
                              color={getStatusChipColor(row.return_status)}
                              variant="outlined"
                            />
                          </TableCell>
                          {isAdmin && (
                            <TableCell align="right">
                              <Stack direction="row" spacing={0.75} sx={{ justifyContent: 'flex-end' }}>
                                {row.material_type === 'NECK' && row.destination === 'EMBROIDERY' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="secondary"
                                    startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                    onClick={() => setPcsReceiptTargetIssue(row)}
                                    sx={{ minHeight: 30, whiteSpace: 'nowrap' }}
                                  >
                                    + PCS
                                  </Button>
                                )}
                                {row.material_type === 'DUPATTA' && row.destination === 'EMBROIDERY' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="warning"
                                    startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                    onClick={() => setDupattaPcsTargetIssue(row)}
                                    sx={{ minHeight: 30, whiteSpace: 'nowrap' }}
                                  >
                                    + PCS
                                  </Button>
                                )}
                                {outstanding > 0 ? (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                                    onClick={() => setReturnTargetIssue(row)}
                                    sx={{ minHeight: 30, whiteSpace: 'nowrap' }}
                                  >
                                    Return
                                  </Button>
                                ) : (
                                  <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>
                                    Done
                                  </Typography>
                                )}
                              </Stack>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <>
          <ReturnEntryDialog
            open={Boolean(returnTargetIssue)}
            issue={returnTargetIssue}
            service={neckDupattaService}
            onClose={() => setReturnTargetIssue(null)}
            onSaved={handleReturnSaved}
          />
          <NeckPcsReceiptDialog
            open={Boolean(pcsReceiptTargetIssue)}
            issue={pcsReceiptTargetIssue}
            service={handworkService}
            onClose={() => setPcsReceiptTargetIssue(null)}
            onSaved={handlePcsReceiptSaved}
          />
          <DupattaPcsReceiptDialog
            open={Boolean(dupattaPcsTargetIssue)}
            issue={dupattaPcsTargetIssue}
            service={productionIssueService}
            onClose={() => setDupattaPcsTargetIssue(null)}
            onSaved={handleDupattaPcsReceiptSaved}
          />
        </>
      )}
    </Box>
  );
}
