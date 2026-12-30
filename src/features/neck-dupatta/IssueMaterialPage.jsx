import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  InputAdornment,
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
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CheckBoxOutlinedIcon from '@mui/icons-material/CheckBoxOutlined';
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  GroupedSheet,
  ListRow,
  LoadingState,
  NextStepBanner,
  PageHeader,
  SectionCard,
  StatBand,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultColorService from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService, {
  buildDirectMainFabricIssueRows,
  buildPendingIssueRows,
  getAllowedDestinations,
  getReturnStatusLabel,
  getUnselectedMainFabricColors,
  groupEligibleStockByDesign,
  validateBatchIssueSelection,
} from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';

export { buildPendingIssueRows };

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
 * Issue Material Page — Design-Wise Grouped Multi-Color Issue Selection.
 *  - Groups Ready Neck & Dupatta Stock strictly by Design Number.
 *  - Expanding a Design reveals every Color of that Design with clear
 *    Available / Unavailable status and separate already-issued Neck & Dupatta totals.
 *  - Supports single or multiple Color selection (with Select All Available),
 *    same meter quantity applied separately to every selected Color OR custom meters per Color.
 *  - Shows a mandatory Review & Confirm dialog before submitting individual RPC calls
 *    per Color (zero DB/RPC changes; per-Color idempotency keys).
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
  const [batchWarning, setBatchWarning] = useState('');

  const [search, setSearch] = useState('');
  const [designPage, setDesignPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 15;
  const [settingMainKey, setSettingMainKey] = useState('');

  // Design-wise expansion & multi-color selection state (strictly one Design at a time)
  const [expandedProgramId, setExpandedProgramId] = useState('');
  const [selectedColorIds, setSelectedColorIds] = useState([]);
  const [quantityMode, setQuantityMode] = useState('COMMON'); // 'COMMON' | 'INDIVIDUAL'
  const [commonMeterQty, setCommonMeterQty] = useState('');
  const [individualMeters, setIndividualMeters] = useState({});
  const [materialType, setMaterialType] = useState('NECK'); // 'NECK' | 'DUPATTA'
  const [destination, setDestination] = useState('EMBROIDERY');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [remarks, setRemarks] = useState('');

  const [formErrors, setFormErrors] = useState({});
  const [colorErrors, setColorErrors] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Per-color idempotency keys kept stable for retries until a Color succeeds
  const idempotencyKeysRef = useRef(new Map());

  const getKeyForColor = (designId, colorId, component, dest) => {
    const mapKey = `${designId}::${colorId}::${component}::${dest}`;
    if (!idempotencyKeysRef.current.has(mapKey)) {
      idempotencyKeysRef.current.set(mapKey, generateIdempotencyKey());
    }
    return { mapKey, key: idempotencyKeysRef.current.get(mapKey) };
  };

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

  // Designs awaiting a Design-wide Main Fabric selection
  const unselectedMainColors = useMemo(
    () => getUnselectedMainFabricColors(godownRows, programColors, programs),
    [godownRows, programColors, programs]
  );

  const activeIssues = useMemo(
    () => filterAfterResetCutoff(issues, cutoffIso, 'created_at'),
    [issues, cutoffIso]
  );

  // Strictly Design-wise grouped ready stock (only Designs with ≥1 issueable Color)
  const groupedDesigns = useMemo(
    () => groupEligibleStockByDesign(eligibleRows, programColors, activeIssues),
    [eligibleRows, programColors, activeIssues]
  );

  // Preselect from Godown / Design Detail shortcuts
  useEffect(() => {
    if (!preselected?.programId) return;
    setTab('PENDING');
    setExpandedProgramId(preselected.programId);
    if (preselected.programColorId) {
      setSelectedColorIds([preselected.programColorId]);
    } else {
      setSelectedColorIds([]);
    }
    if (preselected.component === 'DUPATTA' || preselected.component === 'NECK') {
      setMaterialType(preselected.component);
      if (preselected.component === 'DUPATTA') setDestination('EMBROIDERY');
    }
    setFormErrors({});
    setColorErrors({});
  }, [preselected]);

  const activeDesign = useMemo(
    () => groupedDesigns.find((d) => d.program_id === expandedProgramId) || null,
    [groupedDesigns, expandedProgramId]
  );

  const allowedDestinations = useMemo(
    () => getAllowedDestinations(materialType),
    [materialType]
  );

  // Live validation & summary preview for sticky bar and confirmation modal
  const liveValidation = useMemo(() => {
    if (!activeDesign || selectedColorIds.length === 0) {
      return { valid: false, formErrors: {}, colorErrors: {}, items: [], totalMeters: 0 };
    }
    return validateBatchIssueSelection({
      design: activeDesign,
      selectedColorIds,
      quantityMode,
      commonMeterQty,
      individualMeters,
      materialType,
      destination,
      issueDate,
      remarks,
    });
  }, [activeDesign, selectedColorIds, quantityMode, commonMeterQty, individualMeters, materialType, destination, issueDate, remarks]);

  const filteredDesigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groupedDesigns;
    return groupedDesigns.filter((d) => {
      const colorText = d.colors.map((c) => `${c.color_no || ''} ${c.color_name || ''}`).join(' ');
      return `${d.program_code} ${d.party_name || ''} ${d.main_fabric_type || ''} ${colorText}`
        .toLowerCase()
        .includes(q);
    });
  }, [groupedDesigns, search]);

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
    setDesignPage(1);
    setHistoryPage(1);
  }, [search]);

  const pagedDesigns = useMemo(
    () => filteredDesigns.slice((designPage - 1) * PAGE_SIZE, designPage * PAGE_SIZE),
    [filteredDesigns, designPage]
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

  const clearErrors = () => {
    setFormErrors({});
    setColorErrors({});
    setConfirmError('');
    setBatchWarning('');
  };

  const handleToggleDesign = (programId) => {
    if (expandedProgramId === programId) {
      setExpandedProgramId('');
      setSelectedColorIds([]);
      setCommonMeterQty('');
      setIndividualMeters({});
      clearErrors();
      return;
    }
    // Switching Designs strictly clears previous Color selection so stock is never mixed
    setExpandedProgramId(programId);
    setSelectedColorIds([]);
    setCommonMeterQty('');
    setIndividualMeters({});
    setDestination('EMBROIDERY');
    clearErrors();
  };

  const handleToggleColor = (color) => {
    if (!isAdmin || !color.available) return;
    setSelectedColorIds((prev) =>
      prev.includes(color.program_color_id)
        ? prev.filter((id) => id !== color.program_color_id)
        : [...prev, color.program_color_id]
    );
    clearErrors();
  };

  const handleSelectAllAvailable = (design) => {
    if (!isAdmin || !design) return;
    const availIds = design.colors.filter((c) => c.available).map((c) => c.program_color_id);
    const allSelected = availIds.length > 0 && availIds.every((id) => selectedColorIds.includes(id));
    setSelectedColorIds(allSelected ? [] : availIds);
    clearErrors();
  };

  const handleOpenReview = () => {
    if (!isAdmin || !activeDesign) return;
    setConfirmError('');
    const result = validateBatchIssueSelection({
      design: activeDesign,
      selectedColorIds,
      quantityMode,
      commonMeterQty,
      individualMeters,
      materialType,
      destination,
      issueDate,
      remarks,
    });
    if (!result.valid) {
      setFormErrors(result.formErrors);
      setColorErrors(result.colorErrors);
      return;
    }
    setFormErrors({});
    setColorErrors({});
    setConfirmOpen(true);
  };

  const handleConfirmIssue = async () => {
    if (!isAdmin || submitting || !activeDesign) return;
    const result = validateBatchIssueSelection({
      design: activeDesign,
      selectedColorIds,
      quantityMode,
      commonMeterQty,
      individualMeters,
      materialType,
      destination,
      issueDate,
      remarks,
    });
    if (!result.valid) {
      setFormErrors(result.formErrors);
      setColorErrors(result.colorErrors);
      setConfirmOpen(false);
      return;
    }

    setSubmitting(true);
    setConfirmError('');
    setSuccessMsg('');
    setBatchWarning('');

    const succeeded = [];
    const failed = [];

    try {
      for (const item of result.items) {
        const { mapKey, key } = getKeyForColor(
          activeDesign.program_id,
          item.color.program_color_id,
          item.payload.materialType,
          item.payload.destination
        );
        const res = await neckDupattaService.createIssue(item.payload, {
          availableMeters: item.color.available_meters,
          idempotencyKey: key,
        });
        if (res.success) {
          succeeded.push({ color: item.color, qty: item.payload.meterQty, data: res.data });
          idempotencyKeysRef.current.delete(mapKey);
        } else {
          failed.push({
            color: item.color,
            error: friendlyErrorMessage(res.error, 'Could not issue this Color.'),
          });
        }
      }

      const compLabel = materialType === 'DUPATTA' ? 'Dupatta' : 'Neck';
      const destLabel = (materialType === 'DUPATTA' ? 'EMBROIDERY' : destination) === 'KHATLI' ? 'Khatli' : 'Embroidery';

      if (succeeded.length > 0 && failed.length === 0) {
        const totalIssued = succeeded.reduce((sum, s) => sum + s.qty, 0);
        const breakdown = succeeded.map((s) => `${s.color.color_name} (${formatMeters(s.qty)})`).join(', ');
        setSuccessMsg(
          `Issued ${compLabel} from Design ${activeDesign.program_code} (${activeDesign.main_fabric_type}) to ${destLabel}: ${breakdown}. Total: ${formatMeters(totalIssued)}.`
        );
        setConfirmOpen(false);
        setSelectedColorIds([]);
        setCommonMeterQty('');
        setIndividualMeters({});
        setRemarks('');
        await loadData();
        onIssued?.(succeeded[succeeded.length - 1]?.data);
      } else if (succeeded.length > 0 && failed.length > 0) {
        const totalOk = succeeded.reduce((sum, s) => sum + s.qty, 0);
        setSuccessMsg(
          `Issued ${succeeded.length} ${succeeded.length === 1 ? 'Color' : 'Colors'} (${formatMeters(totalOk)}) for Design ${activeDesign.program_code}.`
        );
        setBatchWarning(
          `Could not issue ${failed.length} ${failed.length === 1 ? 'Color' : 'Colors'}: ${failed.map((f) => `${f.color.color_name} (${f.error})`).join('; ')}. Keep them selected to retry.`
        );
        setSelectedColorIds(failed.map((f) => f.color.program_color_id));
        setConfirmOpen(false);
        await loadData();
        onIssued?.();
      } else {
        setConfirmError(
          failed.map((f) => `${f.color.color_name}: ${f.error}`).join(' · ') || 'Unable to issue material.'
        );
      }
    } finally {
      setSubmitting(false);
    }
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
        `Design Main Fabric set to "${fabricType}" for all Colors of Design ${entry.program_code}.`
      );
      setExpandedProgramId(entry.program_id);
      await loadData();
      onIssued?.();
    } finally {
      setSettingMainKey('');
    }
  };

  const effectiveDestLabel = (materialType === 'DUPATTA' ? 'EMBROIDERY' : destination) === 'KHATLI' ? 'Khatli' : 'Embroidery';
  const showStickyBar = isAdmin && tab === 'PENDING' && Boolean(activeDesign) && selectedColorIds.length > 0;

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: showStickyBar ? { xs: 10, md: 2 } : 0 }}>
      <PageHeader
        icon={<OutboundOutlinedIcon fontSize="small" />}
        title="Issue Material"
        subtitle="Expand a Design, pick one or multiple Colors, enter meters, and confirm."
        tone="blue"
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
            { label: 'View Issue History', onClick: () => setTab('HISTORY') },
            ...(typeof onNavigate === 'function'
              ? [
                { label: 'Receive Returns', onClick: () => onNavigate('return-material') },
                { label: 'Check Godown', onClick: () => onNavigate('godown') },
              ]
              : []),
          ]}
        />
      )}

      {batchWarning && (
        <Alert severity="warning" onClose={() => setBatchWarning('')} sx={{ mb: 1.5 }}>
          {batchWarning}
        </Alert>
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
            label: 'Designs Ready',
            value: groupedDesigns.length,
            tone: groupedDesigns.length > 0 ? 'green' : 'neutral',
            active: tab === 'PENDING',
            onClick: () => setTab('PENDING'),
          },
          { label: 'Colors Ready', value: eligibleRows.length, tone: 'neutral' },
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
      <Box sx={{ mb: 1.5 }}>
        <TextField
          id="issue-material-search"
          placeholder="Search Design No., Party, Color, or Main Fabric..."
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
        />
      </Box>

      {/* Main 2 Tabs */}
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab value="PENDING" label={`Pending Issue (${groupedDesigns.length})`} />
          <Tab value="HISTORY" label={`Given / Issue History (${activeIssues.length})`} />
        </Tabs>
      </Card>

      {tab === 'PENDING' ? (
        <Stack spacing={1.75}>
          {/* Design-level Main Fabric designation prompt (only when needed) */}
          {unselectedMainColors.length > 0 && (
            <Alert severity="warning">
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.4 }}>
                Select Main Fabric Type for Designs with Stock
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.85 }}>
                Main Fabric Type is shared across all Colors of a Design and used for Neck &amp; Dupatta issues.
              </Typography>
              <Stack spacing={0.75}>
                {unselectedMainColors.map((entry) => (
                  <Stack key={entry.key} direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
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
                          sx={{ minHeight: 28, py: 0 }}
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

          {/* DESIGN-WISE GROUPED READY NECK & DUPATTA STOCK */}
          <SectionCard
            title={`Ready Neck & Dupatta Stock (${filteredDesigns.length} ${filteredDesigns.length === 1 ? 'Design' : 'Designs'})`}
            subtitle="Tap a Design to expand its Colors, select one or more, and issue Neck or Dupatta."
            headerTone="white"
            contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
          >
            {loading ? (
              <LoadingState label="Loading ready stock..." />
            ) : filteredDesigns.length === 0 ? (
              <EmptyState
                icon={<OutboundOutlinedIcon />}
                title="No Ready Designs"
                description={
                  unselectedMainColors.length > 0
                    ? 'Select a Main Fabric Type above (or inside Godown / Design Detail) to enable issuing.'
                    : 'No Design currently has positive Main Fabric stock in Godown.'
                }
              />
            ) : (
              <>
                <Box>
                  {pagedDesigns.map((design, dIdx) => {
                    const isExpanded = expandedProgramId === design.program_id;
                    const availColorIds = design.colors.filter((c) => c.available).map((c) => c.program_color_id);
                    const allSelected = isExpanded && availColorIds.length > 0 && availColorIds.every((id) => selectedColorIds.includes(id));

                    return (
                      <Box
                        key={design.program_id}
                        sx={{
                          borderBottom: dIdx < pagedDesigns.length - 1 ? '1px solid #eceef2' : 'none',
                        }}
                      >
                        {/* Compact Expandable Design Row */}
                        <Box
                          role="button"
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          onClick={() => handleToggleDesign(design.program_id)}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleToggleDesign(design.program_id)}
                          sx={{
                            px: { xs: 1.4, sm: 1.75 },
                            py: 1.25,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.25,
                            cursor: 'pointer',
                            backgroundColor: isExpanded ? '#f8f9ff' : '#ffffff',
                            transition: 'background-color 120ms ease',
                            '&:hover': { backgroundColor: isExpanded ? '#f8f9ff' : '#f8f9fb' },
                          }}
                        >
                          <Box
                            sx={{
                              minWidth: 50,
                              height: 40,
                              px: 0.75,
                              borderRadius: '10px',
                              backgroundColor: isExpanded ? '#e0e7ff' : ERP_TONES.green.bg,
                              color: isExpanded ? ERP_TONES.blue.text : ERP_TONES.green.text,
                              fontWeight: 800,
                              fontSize: '0.78rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontVariantNumeric: 'tabular-nums',
                              flexShrink: 0,
                            }}
                          >
                            {design.program_code}
                          </Box>

                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.25 }}>
                              {design.party_name || `Design ${design.program_code}`}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3, mt: 0.15 }}>
                              Main Fabric Type: <strong>{design.main_fabric_type}</strong>
                              {' · '}
                              {design.available_color_count}/{design.total_color_count} {design.total_color_count === 1 ? 'color' : 'colors'} ready
                            </Typography>
                            {(design.total_neck_issued_meters > 0 || design.total_dupatta_issued_meters > 0) && (
                              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.67rem', mt: 0.15, fontVariantNumeric: 'tabular-nums' }}>
                                Already issued: Neck {formatMeters(design.total_neck_issued_meters)} · Dupatta {formatMeters(design.total_dupatta_issued_meters)}
                              </Typography>
                            )}
                          </Box>

                          <Stack spacing={0.2} sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(design.total_available_meters)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.64rem' }}>
                              Available
                            </Typography>
                          </Stack>

                          <Box sx={{ color: isExpanded ? ERP_TONES.blue.accent : '#64748b', display: 'flex', flexShrink: 0 }}>
                            {isExpanded ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />}
                          </Box>
                        </Box>

                        {/* Expanded Color Selection & Batch Issue Controls */}
                        <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                          <Box
                            sx={{
                              px: { xs: 1.25, sm: 1.75 },
                              pb: 1.75,
                              pt: 1,
                              backgroundColor: '#f8f9fb',
                              borderTop: '1px solid #eceef2',
                            }}
                          >
                            {/* Select All Available Header */}
                            <Stack
                              direction="row"
                              sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1, flexWrap: 'wrap', gap: 0.75 }}
                            >
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                                <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', fontSize: '0.68rem' }}>
                                  Colors ({design.colors.length})
                                </Typography>
                                {isAdmin && selectedColorIds.length > 0 && (
                                  <StatusPill label={`${selectedColorIds.length} selected`} tone="blue" />
                                )}
                              </Stack>

                              {isAdmin && availColorIds.length > 0 && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="primary"
                                  startIcon={<CheckBoxOutlinedIcon sx={{ fontSize: 15 }} />}
                                  onClick={() => handleSelectAllAvailable(design)}
                                  sx={{ minHeight: 30, backgroundColor: '#ffffff' }}
                                >
                                  {allSelected ? 'Clear Selection' : `Select All Available (${availColorIds.length})`}
                                </Button>
                              )}
                            </Stack>

                            {/* Color Checklist inside GroupedSheet */}
                            <GroupedSheet>
                              {design.colors.map((c, cIdx) => {
                                const isChecked = selectedColorIds.includes(c.program_color_id);
                                const rowError = colorErrors[c.program_color_id] || liveValidation.colorErrors[c.program_color_id] || '';
                                const indivVal = individualMeters[c.program_color_id] ?? '';

                                return (
                                  <Box
                                    key={c.program_color_id}
                                    sx={{
                                      borderBottom: cIdx < design.colors.length - 1 ? '1px solid #eceef2' : 'none',
                                      backgroundColor: isChecked ? '#eef2ff' : c.available ? '#ffffff' : '#fafbfc',
                                      opacity: c.available ? 1 : 0.65,
                                    }}
                                  >
                                    <Box
                                      onClick={() => isAdmin && c.available && handleToggleColor(c)}
                                      sx={{
                                        px: { xs: 1, sm: 1.5 },
                                        py: 1,
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.75,
                                        cursor: isAdmin && c.available ? 'pointer' : 'default',
                                      }}
                                    >
                                      {isAdmin && (
                                        <Checkbox
                                          size="medium"
                                          checked={isChecked}
                                          disabled={!c.available}
                                          onChange={(e) => {
                                            e.stopPropagation();
                                            handleToggleColor(c);
                                          }}
                                          onClick={(e) => e.stopPropagation()}
                                          slotProps={{
                                            input: { 'aria-label': `Select ${formatColorText(c)}` },
                                          }}
                                          sx={{ p: 0.6 }}
                                        />
                                      )}

                                      <Box sx={{ minWidth: 0, flex: 1 }}>
                                        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
                                          <Typography variant="body2" sx={{ fontWeight: 700, color: c.available ? '#0f172a' : '#64748b' }}>
                                            {formatColorText(c)}
                                          </Typography>
                                          <StatusPill
                                            label={c.available ? 'Available' : 'Unavailable'}
                                            tone={c.available ? 'green' : 'neutral'}
                                            variant={c.available ? 'soft' : 'outlined'}
                                          />
                                        </Stack>
                                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2, fontVariantNumeric: 'tabular-nums', fontSize: '0.69rem' }}>
                                          Neck issued: {formatMeters(c.neck_issued_meters)} · Dupatta issued: {formatMeters(c.dupatta_issued_meters)}
                                        </Typography>
                                      </Box>

                                      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                                        <Typography
                                          variant="body2"
                                          sx={{
                                            fontWeight: 800,
                                            color: c.available ? ERP_TONES.green.value : '#94a3b8',
                                            fontVariantNumeric: 'tabular-nums',
                                          }}
                                        >
                                          {formatMeters(c.available_meters)}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.64rem' }}>
                                          {c.available ? 'In Godown' : 'No Stock'}
                                        </Typography>
                                      </Box>
                                    </Box>

                                    {/* Per-color individual meter input (shown only when selected in INDIVIDUAL mode) */}
                                    {isAdmin && isChecked && quantityMode === 'INDIVIDUAL' && (
                                      <Box
                                        sx={{ px: { xs: 1.5, sm: 2 }, pb: 1.15, pt: 0.25 }}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <TextField
                                          label={`Meters for ${c.color_name}`}
                                          type="number"
                                          size="small"
                                          fullWidth
                                          placeholder={`Max ${c.available_meters.toFixed(2)} m`}
                                          value={indivVal}
                                          onChange={(e) => {
                                            setIndividualMeters((prev) => ({
                                              ...prev,
                                              [c.program_color_id]: e.target.value,
                                            }));
                                            setColorErrors((prev) => ({ ...prev, [c.program_color_id]: '' }));
                                          }}
                                          error={Boolean(rowError)}
                                          helperText={rowError || `Available: ${formatMeters(c.available_meters)}`}
                                          slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                                        />
                                      </Box>
                                    )}

                                    {/* Inline stock warning in COMMON mode when this Color lacks enough meters */}
                                    {isAdmin && isChecked && quantityMode === 'COMMON' && rowError && commonMeterQty !== '' && (
                                      <Box sx={{ px: { xs: 1.5, sm: 2 }, pb: 0.85 }}>
                                        <Typography variant="caption" color="error.main" sx={{ fontWeight: 600 }}>
                                          {rowError}
                                        </Typography>
                                      </Box>
                                    )}
                                  </Box>
                                );
                              })}
                            </GroupedSheet>

                            {/* Batch Issue Configuration Panel (shown cleanly when ≥1 Color is selected) */}
                            {isAdmin && selectedColorIds.length > 0 && (
                              <Box
                                sx={{
                                  mt: 1.5,
                                  p: { xs: 1.35, sm: 1.75 },
                                  borderRadius: '14px',
                                  backgroundColor: '#ffffff',
                                  border: '1px solid #c7d2fe',
                                }}
                              >
                                <Stack
                                  direction={{ xs: 'column', sm: 'row' }}
                                  spacing={1}
                                  sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 1.25 }}
                                >
                                  <Box>
                                    <Typography variant="body2" sx={{ fontWeight: 700, color: '#1e3a8a' }}>
                                      Issue Details — {selectedColorIds.length} {selectedColorIds.length === 1 ? 'Color' : 'Colors'} Selected
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary">
                                      Each Color is recorded separately against its own available balance.
                                    </Typography>
                                  </Box>

                                  {selectedColorIds.length > 1 && (
                                    <ToggleButtonGroup
                                      exclusive
                                      size="small"
                                      value={quantityMode}
                                      onChange={(_e, next) => {
                                        if (!next) return;
                                        setQuantityMode(next);
                                        clearErrors();
                                      }}
                                      aria-label="Quantity entry mode"
                                    >
                                      <ToggleButton value="COMMON" sx={{ px: 1.25, py: 0.4, textTransform: 'none', fontSize: '0.73rem', fontWeight: 600 }}>
                                        Same meters
                                      </ToggleButton>
                                      <ToggleButton value="INDIVIDUAL" sx={{ px: 1.25, py: 0.4, textTransform: 'none', fontSize: '0.73rem', fontWeight: 600 }}>
                                        Per color
                                      </ToggleButton>
                                    </ToggleButtonGroup>
                                  )}
                                </Stack>

                                {(formErrors.selection || formErrors.design) && (
                                  <Alert severity="error" sx={{ mb: 1.25 }}>
                                    {formErrors.selection || formErrors.design}
                                  </Alert>
                                )}

                                <Grid container spacing={1.25}>
                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <TextField
                                      id="batch-issue-component"
                                      label="Component"
                                      select
                                      fullWidth
                                      size="small"
                                      value={materialType}
                                      onChange={(e) => {
                                        const next = e.target.value;
                                        setMaterialType(next);
                                        if (next === 'DUPATTA') setDestination('EMBROIDERY');
                                        clearErrors();
                                      }}
                                    >
                                      <MenuItem value="NECK">Neck</MenuItem>
                                      <MenuItem value="DUPATTA">Dupatta</MenuItem>
                                    </TextField>
                                  </Grid>

                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <TextField
                                      id="batch-issue-dest"
                                      label="Destination"
                                      select
                                      fullWidth
                                      size="small"
                                      value={materialType === 'DUPATTA' ? 'EMBROIDERY' : destination}
                                      onChange={(e) => {
                                        setDestination(e.target.value);
                                        clearErrors();
                                      }}
                                      disabled={materialType === 'DUPATTA'}
                                      helperText={materialType === 'DUPATTA' ? 'Embroidery only' : ''}
                                    >
                                      {allowedDestinations.map((d) => (
                                        <MenuItem key={d} value={d}>{d === 'KHATLI' ? 'Khatli' : 'Embroidery'}</MenuItem>
                                      ))}
                                    </TextField>
                                  </Grid>

                                  {quantityMode === 'COMMON' && (
                                    <Grid size={{ xs: 6, sm: 3 }}>
                                      <TextField
                                        id="batch-common-meters"
                                        label={selectedColorIds.length > 1 ? 'Meters per Color' : 'Issue Meters'}
                                        type="number"
                                        fullWidth
                                        size="small"
                                        required
                                        placeholder="e.g., 20"
                                        value={commonMeterQty}
                                        onChange={(e) => {
                                          setCommonMeterQty(e.target.value);
                                          clearErrors();
                                        }}
                                        error={Boolean(formErrors.commonMeterQty)}
                                        helperText={
                                          formErrors.commonMeterQty ||
                                          (selectedColorIds.length > 1 && Number(commonMeterQty) > 0
                                            ? `Total: ${formatMeters(Number(commonMeterQty) * selectedColorIds.length)}`
                                            : 'Applied to each selected color')
                                        }
                                        slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                                      />
                                    </Grid>
                                  )}

                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <TextField
                                      id="batch-issue-date"
                                      label="Issue Date"
                                      type="date"
                                      fullWidth
                                      size="small"
                                      required
                                      value={issueDate}
                                      onChange={(e) => setIssueDate(e.target.value)}
                                      error={Boolean(formErrors.issueDate)}
                                      helperText={formErrors.issueDate || ''}
                                      slotProps={{ inputLabel: { shrink: true } }}
                                    />
                                  </Grid>

                                  <Grid size={{ xs: 12 }}>
                                    <TextField
                                      id="batch-issue-remarks"
                                      label="Remarks (Optional)"
                                      fullWidth
                                      size="small"
                                      value={remarks}
                                      onChange={(e) => setRemarks(e.target.value)}
                                    />
                                  </Grid>
                                </Grid>

                                <Stack
                                  direction="row"
                                  spacing={1}
                                  sx={{ justifyContent: 'flex-end', alignItems: 'center', mt: 1.5 }}
                                >
                                  <Button
                                    size="small"
                                    color="inherit"
                                    onClick={() => {
                                      setSelectedColorIds([]);
                                      clearErrors();
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    size="small"
                                    variant="contained"
                                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                    onClick={handleOpenReview}
                                    disabled={submitting}
                                    sx={{ minHeight: 38, px: 2 }}
                                  >
                                    Review &amp; Issue
                                  </Button>
                                </Stack>
                              </Box>
                            )}
                          </Box>
                        </Collapse>
                      </Box>
                    );
                  })}
                </Box>
                <CompactPagination
                  totalItems={filteredDesigns.length}
                  page={designPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setDesignPage}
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
            <EmptyState
              icon={<OutboundOutlinedIcon />}
              title="No Issue Entries Yet"
              description="Issued Neck and Dupatta entries will appear here."
            />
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

      {/* Sticky Bottom Summary Bar on Mobile (never covers content thanks to pb clearance) */}
      {showStickyBar && (
        <Box
          sx={{
            position: 'fixed',
            left: { xs: 0, md: 216 },
            right: 0,
            bottom: { xs: 'calc(62px + env(safe-area-inset-bottom, 0px))', md: 0 },
            zIndex: 20,
            px: { xs: 1.5, sm: 2.5 },
            py: 1,
            backgroundColor: 'rgba(255, 255, 255, 0.98)',
            backdropFilter: 'blur(12px)',
            borderTop: '1px solid #c7d2fe',
            boxShadow: '0 -4px 16px rgba(15, 23, 42, 0.08)',
          }}
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ maxWidth: 1080, mx: 'auto', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
                Design {activeDesign.program_code} · {selectedColorIds.length} {selectedColorIds.length === 1 ? 'Color' : 'Colors'}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {liveValidation.valid
                  ? `${materialType === 'DUPATTA' ? 'Dupatta' : 'Neck'} → ${effectiveDestLabel} · Total ${formatMeters(liveValidation.totalMeters)}`
                  : 'Enter valid meters to review'}
              </Typography>
            </Box>
            <Button
              variant="contained"
              size="small"
              startIcon={<OutboundOutlinedIcon fontSize="small" />}
              onClick={handleOpenReview}
              disabled={submitting}
              sx={{ minHeight: 40, px: 2, whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              Review &amp; Issue
            </Button>
          </Stack>
        </Box>
      )}

      {/* Confirmation Review Dialog (mandatory before issuing) */}
      <Dialog
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Confirm Material Issue</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            {confirmError && (
              <Alert severity="error" role="alert">
                {confirmError}
              </Alert>
            )}

            <Box
              sx={{
                p: 1.25,
                borderRadius: '12px',
                backgroundColor: '#f8f9fb',
                border: '1px solid #e6e8ec',
              }}
            >
              <Grid container spacing={1}>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Design Number</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 800 }}>{activeDesign?.program_code || '—'}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Main Fabric Type</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{activeDesign?.main_fabric_type || '—'}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Component</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{materialType === 'DUPATTA' ? 'Dupatta' : 'Neck'}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Destination</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{effectiveDestLabel}</Typography>
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="caption" color="text.secondary">Issue Date</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatDisplayDate(issueDate)}</Typography>
                </Grid>
              </Grid>
            </Box>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', mb: 0.6 }}>
                Selected Colors ({liveValidation.items.length})
              </Typography>
              <GroupedSheet>
                {liveValidation.items.map((item, idx) => {
                  const after = Math.max(Number(item.color.available_meters) - Number(item.payload.meterQty), 0);
                  return (
                    <Stack
                      key={item.color.program_color_id}
                      direction="row"
                      sx={{
                        px: 1.25,
                        py: 0.9,
                        borderBottom: idx < liveValidation.items.length - 1 ? '1px solid #eceef2' : 'none',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {formatColorText(item.color)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {formatMeters(item.color.available_meters)} → {formatMeters(after)} left
                        </Typography>
                      </Box>
                      <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.blue.value, fontVariantNumeric: 'tabular-nums' }}>
                        {formatMeters(item.payload.meterQty)}
                      </Typography>
                    </Stack>
                  );
                })}
              </GroupedSheet>
            </Box>

            <Divider />

            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#334155' }}>
                Total Issue Quantity
              </Typography>
              <Typography variant="h3" sx={{ fontWeight: 800, color: '#1e40af', fontVariantNumeric: 'tabular-nums' }}>
                {formatMeters(liveValidation.totalMeters)}
              </Typography>
            </Stack>

            {remarks.trim() && (
              <Typography variant="caption" color="text.secondary">
                Remarks: {remarks.trim()}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            Back
          </Button>
          <Button
            variant="contained"
            onClick={handleConfirmIssue}
            disabled={submitting || liveValidation.items.length === 0}
            startIcon={<OutboundOutlinedIcon fontSize="small" />}
          >
            {submitting ? 'Issuing...' : `Confirm & Issue (${liveValidation.items.length})`}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
