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
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService, {
  buildDirectMainFabricIssueRows,
  buildPendingIssueRows,
  getAllowedDestinations,
  getReturnStatusLabel,
  getUnselectedMainFabricColors,
  validateNeckDupattaIssueInput,
} from '../../services/neckDupattaService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';

export { buildPendingIssueRows };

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
 * Issue Material Page (Direct from Godown Main Fabric — NO intermediate allocation step!):
 *  1. Pending Issue:
 *     - Design Number -> Color -> Main Fabric Type (auto-selected) -> Component (Neck / Dupatta)
 *       -> Destination (Neck: Embroidery/Khatli; Dupatta: Embroidery only) -> Quantity -> Issue Date -> Issue Material
 *     - Ready Neck & Dupatta Stock table shows strictly ONE row per eligible Design + Color + Main Fabric.
 *     - Non-main fabrics never appear as issue options.
 *  2. Given / Issue History:
 *     - Complete record of issued entries with status.
 */
export default function IssueMaterialPage({
  role,
  preselected = null,
  godownService = defaultGodownService,
  colorService = defaultColorService,
  neckDupattaService = defaultNeckDupattaService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onIssued,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'HISTORY'
  const [godownRows, setGodownRows] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [search, setSearch] = useState('');
  const [settingMainKey, setSettingMainKey] = useState('');

  // Direct Issue Entry Form
  const [selectedProgramId, setSelectedProgramId] = useState('');
  const [selectedColorId, setSelectedColorId] = useState('');
  const [selectedComponent, setSelectedComponent] = useState('NECK'); // 'NECK' | 'DUPATTA'
  const [destination, setDestination] = useState('EMBROIDERY');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [meterQty, setMeterQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');

    const [stockRes, colRes, issueRes, cutoffRes] = await Promise.all([
      godownService.listGodownStock(),
      colorService.listAllProgramColors(),
      neckDupattaService.listIssues(),
      cutoffService.getOperationalResetCutoff(),
    ]);

    if (stockRes.error) {
      setGodownRows([]);
      setError(stockRes.error.message || 'Unable to load Godown stock.');
    } else {
      setGodownRows(stockRes.data || []);
    }

    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCutoffIso(cutoffRes?.resetAt || null);
    setLoading(false);
  }, [canView, godownService, colorService, neckDupattaService, cutoffService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  // ONE row per eligible (Design + Color + Main Fabric) with positive Godown stock
  const eligibleRows = useMemo(
    () => buildDirectMainFabricIssueRows(godownRows, programColors),
    [godownRows, programColors]
  );

  // Colors with Godown stock awaiting Main Fabric selection
  const unselectedMainColors = useMemo(
    () => getUnselectedMainFabricColors(godownRows, programColors),
    [godownRows, programColors]
  );

  useEffect(() => {
    if (!preselected?.programId) return;
    setTab('PENDING');
    setSelectedProgramId(preselected.programId);
    if (preselected.programColorId) setSelectedColorId(preselected.programColorId);
    if (preselected.component === 'DUPATTA' || preselected.component === 'NECK') {
      setSelectedComponent(preselected.component);
      if (preselected.component === 'DUPATTA') setDestination('EMBROIDERY');
    }
  }, [preselected]);

  const designOptions = useMemo(() => {
    const map = new Map();
    for (const r of eligibleRows) {
      if (!map.has(r.program_id)) {
        map.set(r.program_id, { id: r.program_id, program_code: r.program_code, party_name: r.party_name || '' });
      }
    }
    return [...map.values()].sort((a, b) =>
      (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    );
  }, [eligibleRows]);

  const colorOptions = useMemo(() => {
    if (!selectedProgramId) return [];
    return eligibleRows
      .filter((r) => r.program_id === selectedProgramId)
      .sort((a, b) => (a.color_name || '').localeCompare(b.color_name || ''));
  }, [eligibleRows, selectedProgramId]);

  const selectedRow = useMemo(
    () =>
      eligibleRows.find(
        (r) => r.program_id === selectedProgramId && r.program_color_id === selectedColorId
      ) || null,
    [eligibleRows, selectedProgramId, selectedColorId]
  );

  const allowedDestinations = useMemo(
    () => getAllowedDestinations(selectedComponent),
    [selectedComponent]
  );

  const filteredEligible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return eligibleRows;
    return eligibleRows.filter((r) =>
      `${r.program_code} ${r.party_name || ''} ${r.color_no || ''} ${r.color_name} ${r.fabric_type}`
        .toLowerCase()
        .includes(q)
    );
  }, [eligibleRows, search]);

  const activeIssues = useMemo(
    () => filterAfterResetCutoff(issues, cutoffIso, 'created_at'),
    [issues, cutoffIso]
  );

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeIssues;
    return activeIssues.filter((i) =>
      `${i.program_code} ${i.party_name || ''} ${i.color_no || ''} ${i.color_name} ${i.fabric_type} ${i.destination}`
        .toLowerCase()
        .includes(q)
    );
  }, [activeIssues, search]);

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
    setSelectedProgramId(row.program_id);
    setSelectedColorId(row.program_color_id);
    setDestination('EMBROIDERY');
    setMeterQty('');
    setFieldErrors({});
    setSubmitError('');
  };

  const handleSetMainFabric = async (entry, fabricType) => {
    if (!isAdmin || settingMainKey) return;
    setSettingMainKey(`${entry.key}::${fabricType}`);
    setError('');
    setSuccessMsg('');
    try {
      const res = await colorService.setColorMainFabric({
        programId: entry.program_id,
        programColorId: entry.program_color_id,
        mainFabricType: fabricType,
      });
      if (!res.success) {
        setError(res.error || 'Unable to set Main Fabric.');
        return;
      }
      setSuccessMsg(`Main Fabric set to "${fabricType}" for Design ${entry.program_code} / ${formatColorText(entry)}.`);
      setSelectedProgramId(entry.program_id);
      setSelectedColorId(entry.program_color_id);
      await loadData();
      onIssued?.();
    } finally {
      setSettingMainKey('');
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
      materialType: selectedComponent,
      destination: selectedComponent === 'DUPATTA' ? 'EMBROIDERY' : destination,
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
        `Issued ${formatMeters(res.data?.meter_qty ?? meterQty)} ${selectedComponent === 'DUPATTA' ? 'Dupatta' : 'Neck'} ` +
        `from Main Fabric ${selectedRow.fabric_type} (Design ${selectedRow.program_code} / ${formatColorText(selectedRow)}) ` +
        `to ${payload.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}.`
      );
      setMeterQty('');
      setRemarks('');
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
        spacing={1.25}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Issue Material</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Issue Neck (Embroidery / Khatli) and Dupatta (Embroidery only) directly from Godown Main Fabric stock.
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<RefreshOutlinedIcon fontSize="small" />}
          onClick={loadData}
          disabled={loading}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Refresh
        </Button>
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

      {/* Search Bar */}
      <Card variant="outlined" sx={{ mb: 2 }}>
        <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
          <TextField
            id="issue-material-search"
            label="Search Design No., Party, Color, or Main Fabric"
            size="small"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={FIELD_SX}
          />
        </CardContent>
      </Card>

      {/* Main 2 Tabs */}
      <Card variant="outlined" sx={{ mb: 2.5 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab value="PENDING" label={`Pending Issue (${eligibleRows.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
          <Tab value="HISTORY" label={`Given / Issue History (${activeIssues.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
        </Tabs>
      </Card>

      {tab === 'PENDING' ? (
        <Stack spacing={2.5}>
          {/* Direct Issue Entry Form: Design -> Color -> Auto Main Fabric -> Neck/Dupatta */}
          {isAdmin && (
            <Card variant="outlined">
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
                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-design-select"
                        label="Design Number"
                        select
                        fullWidth
                        size="small"
                        value={selectedProgramId}
                        onChange={(e) => {
                          setSelectedProgramId(e.target.value);
                          setSelectedColorId('');
                          setFieldErrors({});
                        }}
                        disabled={submitting || designOptions.length === 0}
                        sx={FIELD_SX}
                      >
                        <MenuItem value=""><em>Select Design...</em></MenuItem>
                        {designOptions.map((d) => (
                          <MenuItem key={d.id} value={d.id}>
                            {d.program_code}{d.party_name ? ` — ${d.party_name}` : ''}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>

                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-color-select"
                        label="Color"
                        select
                        fullWidth
                        size="small"
                        value={selectedColorId}
                        onChange={(e) => {
                          setSelectedColorId(e.target.value);
                          setFieldErrors({});
                        }}
                        disabled={submitting || !selectedProgramId || colorOptions.length === 0}
                        sx={FIELD_SX}
                      >
                        <MenuItem value=""><em>Select Color...</em></MenuItem>
                        {colorOptions.map((c) => (
                          <MenuItem key={c.program_color_id} value={c.program_color_id}>
                            {formatColorText(c)}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>

                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-main-fabric"
                        label="Main Fabric Type"
                        fullWidth
                        size="small"
                        value={selectedRow ? `${selectedRow.fabric_type} (${formatMeters(selectedRow.available_meters)})` : ''}
                        placeholder="Auto-selected"
                        slotProps={{ input: { readOnly: true } }}
                        sx={FIELD_SX}
                      />
                    </Grid>

                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-component-select"
                        label="Component"
                        select
                        fullWidth
                        size="small"
                        value={selectedComponent}
                        onChange={(e) => {
                          const next = e.target.value;
                          setSelectedComponent(next);
                          if (next === 'DUPATTA') setDestination('EMBROIDERY');
                          setFieldErrors({});
                        }}
                        disabled={submitting || !selectedRow}
                        sx={FIELD_SX}
                      >
                        <MenuItem value="NECK">Neck</MenuItem>
                        <MenuItem value="DUPATTA">Dupatta</MenuItem>
                      </TextField>
                    </Grid>

                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-entry-dest"
                        label="Destination"
                        select
                        fullWidth
                        size="small"
                        value={selectedComponent === 'DUPATTA' ? 'EMBROIDERY' : destination}
                        onChange={(e) => setDestination(e.target.value)}
                        disabled={submitting || !selectedRow || selectedComponent === 'DUPATTA'}
                        helperText={selectedComponent === 'DUPATTA' ? 'Embroidery only' : ''}
                        sx={FIELD_SX}
                      >
                        {allowedDestinations.map((d) => (
                          <MenuItem key={d} value={d}>{d === 'KHATLI' ? 'Khatli' : 'Embroidery'}</MenuItem>
                        ))}
                      </TextField>
                    </Grid>

                    <Grid size={{ xs: 6, md: 3 }}>
                      <TextField
                        id="issue-entry-qty"
                        label="Issue Quantity (m)"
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

                    <Grid size={{ xs: 6, md: 3 }}>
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

          {/* Main Fabric designation prompt (only if Colors have stock without Main Fabric chosen yet) */}
          {unselectedMainColors.length > 0 && (
            <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                Select Main Fabric for Colors with Godown Stock
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                Only a Color&apos;s designated Main Fabric can be issued for Neck or Dupatta.
              </Typography>
              <Stack spacing={0.75}>
                {unselectedMainColors.map((entry) => (
                  <Stack key={entry.key} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                      Design {entry.program_code} · {formatColorText(entry)}:
                    </Typography>
                    {entry.fabrics.map((f) => (
                      isAdmin ? (
                        <Button
                          key={f.key}
                          size="small"
                          variant="outlined"
                          color="warning"
                          disabled={settingMainKey === `${entry.key}::${f.fabric_type}`}
                          onClick={() => handleSetMainFabric(entry, f.fabric_type)}
                          sx={{ minHeight: 24, py: 0, textTransform: 'none' }}
                        >
                          Set {f.fabric_type} as Main ({formatMeters(f.available_meters)})
                        </Button>
                      ) : (
                        <Chip key={f.key} size="small" variant="outlined" label={`${f.fabric_type} (${formatMeters(f.available_meters)})`} />
                      )
                    ))}
                  </Stack>
                ))}
              </Stack>
            </Alert>
          )}

          {/* Ready Neck & Dupatta Stock — STRICTLY ONE row per eligible Design + Color + Main Fabric */}
          <Card variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="body1" sx={{ fontWeight: 700 }}>
                Ready Neck &amp; Dupatta Stock ({filteredEligible.length})
              </Typography>
              <Typography variant="caption" color="text.secondary">
                One row per Design + Color using its designated Main Fabric only.
              </Typography>
            </Box>
            {loading ? (
              <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>
            ) : filteredEligible.length === 0 ? (
              <Box sx={{ p: 4, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {unselectedMainColors.length > 0
                    ? 'Select a Main Fabric above (or inside Godown / Design Detail) to enable direct issuing.'
                    : 'No positive Main Fabric stock is currently available in Godown.'}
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
                      <TableCell>Main Fabric</TableCell>
                      <TableCell align="right">Available</TableCell>
                      {isAdmin && <TableCell align="right">Action</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredEligible.map((r) => (
                      <TableRow key={r.key} hover selected={selectedRow?.key === r.key}>
                        <TableCell sx={{ fontWeight: 700 }}>{r.program_code}</TableCell>
                        <TableCell>{r.party_name || '—'}</TableCell>
                        <TableCell>{formatColorText(r)}</TableCell>
                        <TableCell>
                          <Chip size="small" color="success" variant="outlined" label={r.fabric_type} />
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMeters(r.available_meters)}</TableCell>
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
        </Stack>
      ) : (
        /* Tab 2: Given / Issue History */
        <Card variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Typography variant="body1" sx={{ fontWeight: 700 }}>
              Given / Issue History ({filteredIssues.length})
            </Typography>
          </Box>
          {loading ? (
            <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>
          ) : filteredIssues.length === 0 ? (
            <Box sx={{ p: 4, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No material issue entries recorded yet.
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Design No.</TableCell>
                    <TableCell>Color</TableCell>
                    <TableCell>Main Fabric</TableCell>
                    <TableCell>Component</TableCell>
                    <TableCell>Destination</TableCell>
                    <TableCell align="right">Issued Qty</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredIssues.map((i) => (
                    <TableRow key={i.id} hover>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(i.issue_date)}</TableCell>
                      <TableCell sx={{ fontWeight: 700 }}>{i.program_code}</TableCell>
                      <TableCell>{formatColorText(i)}</TableCell>
                      <TableCell>{i.fabric_type}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={i.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                          color={i.material_type === 'DUPATTA' ? 'warning' : 'info'}
                          variant="outlined"
                        />
                      </TableCell>
                      <TableCell>{i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMeters(i.meter_qty)}</TableCell>
                      <TableCell>{getReturnStatusLabel(i.return_status)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Card>
      )}
    </Box>
  );
}
