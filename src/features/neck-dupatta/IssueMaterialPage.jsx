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
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
import { InputAdornment } from '@mui/material';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  ListRow,
  LoadingState,
  NextStepBanner,
  PageHeader,
  SectionCard,
  StatBand,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultProgramService from '../../services/programService.js';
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
  programService = defaultProgramService,
  colorService = defaultColorService,
  neckDupattaService = defaultNeckDupattaService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onIssued,
  onNavigate,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'HISTORY'
  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [search, setSearch] = useState('');
  const [eligiblePage, setEligiblePage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 15;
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

    const [stockRes, progRes, colRes, issueRes, cutoffRes] = await Promise.all([
      godownService.listGodownStock(),
      typeof programService?.listPrograms === 'function'
        ? programService.listPrograms()
        : Promise.resolve({ data: [], error: null }),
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

    setPrograms(progRes?.error ? [] : (progRes?.data || []));
    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCutoffIso(cutoffRes?.resetAt || null);
    setLoading(false);
  }, [canView, godownService, programService, colorService, neckDupattaService, cutoffService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  // ONE row per eligible (Design + Color + Design's Main Fabric) with positive Godown stock
  const eligibleRows = useMemo(
    () => buildDirectMainFabricIssueRows(godownRows, programColors, programs),
    [godownRows, programColors, programs]
  );

  // Designs with Godown stock awaiting a Design-wide Main Fabric selection
  const unselectedMainColors = useMemo(
    () => getUnselectedMainFabricColors(godownRows, programColors, programs),
    [godownRows, programColors, programs]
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

  useEffect(() => {
    setEligiblePage(1);
    setHistoryPage(1);
  }, [search]);

  const pagedEligible = useMemo(
    () => filteredEligible.slice((eligiblePage - 1) * PAGE_SIZE, eligiblePage * PAGE_SIZE),
    [filteredEligible, eligiblePage]
  );

  const pagedIssues = useMemo(
    () => filteredIssues.slice((historyPage - 1) * PAGE_SIZE, historyPage * PAGE_SIZE),
    [filteredIssues, historyPage]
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
      const colorIds = (programColors || [])
        .filter((c) => c.program_id === entry.program_id)
        .map((c) => c.id)
        .filter(Boolean);
      const res = typeof colorService.setDesignMainFabric === 'function'
        ? await colorService.setDesignMainFabric({
            programId: entry.program_id,
            mainFabricType: fabricType,
            programColorIds: colorIds,
          })
        : await colorService.setColorMainFabric({
            programId: entry.program_id,
            programColorId: entry.program_color_id,
            mainFabricType: fabricType,
          });
      if (!res.success) {
        setError(res.error || 'Unable to set Design Main Fabric.');
        return;
      }
      setSuccessMsg(
        `Design Main Fabric set to "${fabricType}" for all Colors of Design ${entry.program_code}. ` +
        `Colors without "${fabricType}" remain unchanged.`
      );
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
        setSubmitError(friendlyErrorMessage(res.error, 'Could not issue material. Please check the quantity and try again.'));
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
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<OutboundOutlinedIcon fontSize="small" />}
        title="Issue Material"
        subtitle="1. Pick a Design & Color  →  2. Choose Neck or Dupatta  →  3. Enter meters & tap Issue Material."
        tone="lavender"
        actions={
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadData}
            disabled={loading}
          >
            Refresh
          </Button>
        }
      />

      {successMsg && (
        <NextStepBanner
          title="Material Issued"
          description={successMsg}
          onClose={() => setSuccessMsg('')}
          actions={[
            {
              label: 'View Issue History',
              onClick: () => setTab('HISTORY'),
            },
            ...(typeof onNavigate === 'function'
              ? [
                {
                  label: 'Receive Returns',
                  onClick: () => onNavigate('return-material'),
                },
                {
                  label: 'Check Godown',
                  onClick: () => onNavigate('godown'),
                },
              ]
              : []),
          ]}
        />
      )}
      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.5 }}>
          {friendlyErrorMessage(error, 'Could not load stock for issuing. Please refresh and try again.')}
        </Alert>
      )}

      {/* Unified Flat StatBand */}
      <StatBand
        sx={{ mb: 1.75 }}
        items={[
          {
            label: 'Ready to Issue',
            value: eligibleRows.length,
            tone: eligibleRows.length > 0 ? 'green' : 'neutral',
            active: tab === 'PENDING',
            onClick: () => setTab('PENDING'),
          },
          {
            label: 'Issue History',
            value: activeIssues.length,
            tone: 'blue',
            active: tab === 'HISTORY',
            onClick: () => setTab('HISTORY'),
          },
          {
            label: 'Need Main',
            value: unselectedMainColors.length,
            tone: unselectedMainColors.length > 0 ? 'amber' : 'neutral',
          },
        ]}
      />

      {/* Search Bar */}
      <SectionCard sx={{ mb: 2 }} contentSx={{ p: { xs: 1.5, sm: 1.75 }, '&:last-child': { pb: { xs: 1.5, sm: 1.75 } } }}>
        <TextField
          id="issue-material-search"
          label="Search Design No., Party, Color, or Main Fabric"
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
          sx={FIELD_SX}
        />
      </SectionCard>

      {/* Main 2 Tabs */}
      <Card sx={{ mb: 2.5 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab value="PENDING" label={`Pending Issue (${eligibleRows.length})`} />
          <Tab value="HISTORY" label={`Given / Issue History (${activeIssues.length})`} />
        </Tabs>
      </Card>

      {tab === 'PENDING' ? (
        <Stack spacing={2.5}>
          {/* Direct Issue Entry Form: Design -> Color -> Auto Main Fabric -> Neck/Dupatta */}
          {isAdmin && (
            <SectionCard
              title="Issue Entry"
              subtitle="Pick a ready row below (or choose Design & Color). Main Fabric Type fills in automatically."
              icon={<OutboundOutlinedIcon fontSize="small" />}
              headerTone="blue"
            >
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
                        slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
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
                        sx={{ minHeight: { xs: 42, md: 38 } }}
                      >
                        {submitting ? 'Issuing...' : 'Issue Material'}
                      </Button>
                    </Grid>
                  </Grid>
                </Box>
            </SectionCard>
          )}

          {/* Design-level Main Fabric designation prompt (only if Designs have stock without Main Fabric chosen yet) */}
          {unselectedMainColors.length > 0 && (
            <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                Select Main Fabric for Designs with Godown Stock
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                Main Fabric is shared across all Colors of a Design. Only the Design&apos;s Main Fabric can be issued for Neck or Dupatta.
              </Typography>
              <Stack spacing={0.75}>
                {unselectedMainColors.map((entry) => (
                  <Stack key={entry.key} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                      Design {entry.program_code}:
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
                          Set {f.fabric_type} as Main for Design ({formatMeters(f.available_meters)})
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
          <SectionCard
            title={`Ready Neck & Dupatta Stock (${filteredEligible.length})`}
            subtitle="One row per Design + Color using the Design's shared Main Fabric only."
            headerTone="white"
            contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
          >
            {loading ? (
              <LoadingState label="Loading ready stock..." />
            ) : filteredEligible.length === 0 ? (
              <Box sx={{ p: 3 }}>
                <EmptyState
                  icon={<OutboundOutlinedIcon />}
                  title="No Ready Main Fabric Stock"
                  description={
                    unselectedMainColors.length > 0
                      ? 'Select a Main Fabric above (or inside Godown / Design Detail) to enable direct issuing.'
                      : 'No positive Main Fabric stock is currently available in Godown.'
                  }
                />
              </Box>
            ) : (
              <>
                {/* Mobile Hairline Rows (zero nested cards) */}
                <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                  {pagedEligible.map((r, idx) => {
                    const isSelected = selectedRow?.key === r.key;
                    return (
                      <ListRow
                        key={r.key}
                        divider={idx < pagedEligible.length - 1}
                        onClick={isAdmin ? () => handleSelectRow(r) : null}
                        sx={{ backgroundColor: isSelected ? ERP_TONES.blue.bg : '#ffffff' }}
                        leading={
                          <Box
                            sx={{
                              minWidth: 42,
                              height: 36,
                              px: 0.75,
                              borderRadius: '10px',
                              backgroundColor: isSelected ? '#e0e7ff' : ERP_TONES.green.bg,
                              color: isSelected ? ERP_TONES.blue.text : ERP_TONES.green.text,
                              fontWeight: 800,
                              fontSize: '0.73rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {r.program_code}
                          </Box>
                        }
                        title={formatColorText(r)}
                        subtitle={`${r.party_name || 'No Party'} · ${r.fabric_type}`}
                        meta={
                          <StatusPill icon={<StarOutlinedIcon sx={{ fontSize: 12 }} />} label={r.fabric_type} tone="green" />
                        }
                        trailing={
                          <Stack spacing={0.4} sx={{ alignItems: 'flex-end' }}>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(r.available_meters)}
                            </Typography>
                            {isAdmin && (
                              <StatusPill
                                label={isSelected ? 'Selected' : 'Select'}
                                tone={isSelected ? 'blue' : 'neutral'}
                                variant={isSelected ? 'soft' : 'outlined'}
                              />
                            )}
                          </Stack>
                        }
                      />
                    );
                  })}
                </Box>

                {/* Desktop Table */}
                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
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
                      {filteredEligible && pagedEligible.map((r) => (
                        <TableRow key={r.key} hover selected={selectedRow?.key === r.key}>
                          <TableCell sx={{ fontWeight: 800 }}>{r.program_code}</TableCell>
                          <TableCell>{r.party_name || '—'}</TableCell>
                          <TableCell>{formatColorText(r)}</TableCell>
                          <TableCell>
                            <StatusPill icon={<StarOutlinedIcon sx={{ fontSize: 13 }} />} label={r.fabric_type} tone="green" />
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 800, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(r.available_meters)}
                          </TableCell>
                          {isAdmin && (
                            <TableCell align="right">
                              <Button size="small" variant={selectedRow?.key === r.key ? 'contained' : 'outlined'} onClick={() => handleSelectRow(r)}>
                                {selectedRow?.key === r.key ? 'Selected' : 'Select'}
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <CompactPagination
                  totalItems={filteredEligible.length}
                  page={eligiblePage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setEligiblePage}
                />
              </>
            )}
          </SectionCard>
        </Stack>
      ) : (
        /* Tab 2: Given / Issue History */
        <SectionCard
          title={`Given / Issue History (${filteredIssues.length})`}
          subtitle="All issued Neck and Dupatta entries."
          headerTone="white"
          contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
        >
          {loading ? (
            <LoadingState label="Loading issue history..." />
          ) : filteredIssues.length === 0 ? (
            <Box sx={{ p: 3 }}>
              <EmptyState
                icon={<OutboundOutlinedIcon />}
                title="No Issue Entries Yet"
                description="Issued Neck and Dupatta entries will appear here."
              />
            </Box>
          ) : (
            <>
              <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                {pagedIssues.map((i, idx) => {
                  const isDup = i.material_type === 'DUPATTA';
                  return (
                    <ListRow
                      key={i.id}
                      divider={idx < pagedIssues.length - 1}
                      leading={
                        <Box
                          sx={{
                            width: 32,
                            height: 32,
                            borderRadius: '9999px',
                            backgroundColor: isDup ? ERP_TONES.lavender.bg : ERP_TONES.blue.bg,
                            color: isDup ? ERP_TONES.lavender.accent : ERP_TONES.blue.accent,
                            fontWeight: 800,
                            fontSize: '0.7rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isDup ? 'D' : 'N'}
                        </Box>
                      }
                      title={`${i.program_code} · ${formatColorText(i)}`}
                      subtitle={`${formatDisplayDate(i.issue_date)} · ${i.fabric_type} · ${i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}`}
                      meta={
                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap' }}>
                          <StatusPill label={isDup ? 'Dupatta' : 'Neck'} tone={isDup ? 'lavender' : 'blue'} />
                          <StatusPill label={getReturnStatusLabel(i.return_status)} tone="neutral" variant="outlined" />
                        </Stack>
                      }
                      trailing={
                        <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                          {formatMeters(i.meter_qty)}
                        </Typography>
                      }
                    />
                  );
                })}
              </Box>

              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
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
                    {pagedIssues.map((i) => (
                      <TableRow key={i.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569' }}>{formatDisplayDate(i.issue_date)}</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>{i.program_code}</TableCell>
                        <TableCell>{formatColorText(i)}</TableCell>
                        <TableCell>{i.fabric_type}</TableCell>
                        <TableCell>
                          <StatusPill
                            label={i.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                            tone={i.material_type === 'DUPATTA' ? 'lavender' : 'blue'}
                          />
                        </TableCell>
                        <TableCell>{i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                          {formatMeters(i.meter_qty)}
                        </TableCell>
                        <TableCell>
                          <StatusPill label={getReturnStatusLabel(i.return_status)} tone="neutral" variant="outlined" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <CompactPagination
                totalItems={filteredIssues.length}
                page={historyPage}
                pageSize={PAGE_SIZE}
                onPageChange={setHistoryPage}
              />
            </>
          )}
        </SectionCard>
      )}
    </Box>
  );
}
