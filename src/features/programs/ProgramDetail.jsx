import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import CheckroomOutlinedIcon from '@mui/icons-material/CheckroomOutlined';
import ColorLensOutlinedIcon from '@mui/icons-material/ColorLensOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
import StraightenOutlinedIcon from '@mui/icons-material/StraightenOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import defaultColorService, { buildDesignMainFabricMap } from '../../services/colorService.js';
import defaultCuttingService, { getCuttingDispatchLabel } from '../../services/cuttingService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService, { buildDesignDetailColorHierarchy } from '../../services/programService.js';
import { buildDesignColorIssueLogs } from '../../services/workflowSummaryService.js';
import ComponentIssueDialog from '../neck-dupatta/ComponentIssueDialog.jsx';
import DeleteDesignDialog from './DeleteDesignDialog.jsx';
import ProgramColorManager from './ProgramColorManager.jsx';
import { NextStepBanner, friendlyErrorMessage } from '../../components/ErpUi.jsx';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

// Low-saturation textile ERP accents cycled subtly per Color card header.
const COLOR_HEADER_ACCENTS = [
  { bg: '#EEF1FB', border: '#C5CEED', bar: '#3346A8', text: '#27378B' }, // soft blue
  { bg: '#EDF8F7', border: '#A5E1DB', bar: '#168C83', text: '#117069' }, // soft lavender
  { bg: '#ECF8F3', border: '#A8E3CD', bar: '#15966A', text: '#0F6E4E' }, // soft green
  { bg: '#fdf2f8', border: '#fbcfe8', bar: '#db2777', text: '#9d174d' }, // soft rose
  { bg: '#FDF6E9', border: '#F0CC88', bar: '#D99024', text: '#9B6512' }, // soft amber
];

function getColorAccent(colorName = '', index = 0) {
  const n = String(colorName || '').trim().toLowerCase();
  if (n.includes('red') || n.includes('rani') || n.includes('pink') || n.includes('maroon') || n.includes('rose')) {
    return COLOR_HEADER_ACCENTS[3];
  }
  if (n.includes('blue') || n.includes('navy') || n.includes('sky') || n.includes('teal')) {
    return COLOR_HEADER_ACCENTS[0];
  }
  if (n.includes('green') || n.includes('olive') || n.includes('mint') || n.includes('pista')) {
    return COLOR_HEADER_ACCENTS[2];
  }
  if (n.includes('purple') || n.includes('lavender') || n.includes('violet') || n.includes('wine')) {
    return COLOR_HEADER_ACCENTS[1];
  }
  if (n.includes('yellow') || n.includes('gold') || n.includes('mustard') || n.includes('cream') || n.includes('badami') || n.includes('pich') || n.includes('peach')) {
    return COLOR_HEADER_ACCENTS[4];
  }
  return COLOR_HEADER_ACCENTS[index % COLOR_HEADER_ACCENTS.length];
}

function HeaderMetaItem({ icon, label, value, valueColor = '#172033' }) {
  return (
    <Box>
      <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', color: '#64748b', mb: 0.35 }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', lineHeight: 1.15 }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" sx={{ fontWeight: 700, color: valueColor, wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  );
}

function SmartMetricCard({ icon, label, value, bg, border, accentColor }) {
  return (
    <Box
      sx={{
        p: { xs: 1.5, sm: 2 },
        borderRadius: '12px',
        backgroundColor: bg,
        border: `1px solid ${border}`,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 0.75,
      }}
    >
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: accentColor }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 700, color: accentColor, lineHeight: 1.2 }}>
          {label}
        </Typography>
      </Stack>
      <Typography
        variant="h4"
        sx={{
          fontSize: { xs: '1.05rem', sm: '1.25rem' },
          fontWeight: 800,
          color: '#172033',
          lineHeight: 1.15,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

/**
 * Premium Design Detail Page — Commercial Textile ERP UI:
 *  1. Design Summary Card (optional real thumbnail only if saved on record)
 *  2. Smart Stock Summary (Received, Available, Issued, Colors, Fabric Types — zero double-counting)
 *  3. Color-wise Cards (subtle header accents, Color No., Name, Size Combo, PCS)
 *  4. Fabric Type Cards (blue Total Received, green Current Available, Main/Other badge, Mark as Main)
 *  5. Collapsible Roll Details ("View Roll Details (N)")
 *  6. Separate Neck & Dupatta Issue-Only Cards (NO return history or returned meters)
 *  7. Confirmation dialog for Send to Cutting + existing Delete confirmation dialog
 */
export default function ProgramDetail({
  role = null,
  canManagePrograms = false,
  programId,
  onBack,
  onEdit,
  onAddFabric,
  onDeleted,
  onDataChanged,
  service = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  godownService = defaultGodownService,
  neckDupattaService = defaultNeckDupattaService,
  cuttingService = defaultCuttingService,
  refreshKey = 0,
  showCrossPageShortcuts = true,
}) {
  const canViewGodown = role === 'ADMIN' || role === 'OWNER' || canManagePrograms;

  const [program, setProgram] = useState(null);
  const [colorsWithSizes, setColorsWithSizes] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cuttingInfo, setCuttingInfo] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmCuttingOpen, setConfirmCuttingOpen] = useState(false);
  const [sendingCutting, setSendingCutting] = useState(false);
  const [expandedRolls, setExpandedRolls] = useState(() => new Set());
  const [showColorManager, setShowColorManager] = useState(false);
  const [colorRefreshKey, setColorRefreshKey] = useState(0);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialog, setIssueDialog] = useState(null); // { color, component }

  const toggleRolls = (key) => {
    setExpandedRolls((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');

    const [res, sizeRes, colRes, rcptRes, stockRes, issueRes, cutRes] = await Promise.all([
      service.getProgramById(programId),
      service.getProgramColorsWithSizes(programId),
      colorService.listProgramColors(programId),
      fabricService.listFabricReceipts({ status: 'ASSIGNED', programId }),
      canViewGodown ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewGodown ? neckDupattaService.listIssues() : Promise.resolve({ data: [], error: null }),
      cuttingService.listCuttingStatuses(),
    ]);

    if (res.error || !res.data) {
      setProgram(null);
      setColorsWithSizes([]);
      setProgramColors([]);
      setReceipts([]);
      setGodownRows([]);
      setIssues([]);
      setCuttingInfo(null);
      setError(res.error?.message || 'Design not found.');
    } else {
      setProgram(res.data);
      setColorsWithSizes(!sizeRes?.error && Array.isArray(sizeRes?.data) ? sizeRes.data : []);
      setProgramColors(!colRes?.error && Array.isArray(colRes?.data) ? colRes.data : []);
      setReceipts(
        !rcptRes?.error && Array.isArray(rcptRes?.data)
          ? rcptRes.data.filter((r) => r.program_id === programId)
          : []
      );
      if (rcptRes?.error) {
        setActionError(rcptRes.error.message || 'Unable to load fabric receipts for this Design.');
      }
      setGodownRows(
        !stockRes?.error && Array.isArray(stockRes?.data)
          ? stockRes.data.filter((g) => g.program_id === programId)
          : []
      );
      setIssues(
        !issueRes?.error && Array.isArray(issueRes?.data)
          ? issueRes.data.filter((i) => i.program_id === programId)
          : []
      );
      const cutMatch = !cutRes?.error && Array.isArray(cutRes?.data)
        ? cutRes.data.find((c) => c.program_id === programId) || null
        : null;
      setCuttingInfo(cutMatch);
    }
    setLoading(false);
  }, [programId, service, colorService, fabricService, godownService, neckDupattaService, cuttingService, canViewGodown]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail, refreshKey, colorRefreshKey]);

  const designMainFabric = useMemo(() => {
    if (!program?.id) return null;
    const map = buildDesignMainFabricMap({
      programs: [program],
      programColors,
      godownRows,
    });
    return map.get(program.id) || null;
  }, [program, programColors, godownRows]);

  const designMainKey = designMainFabric ? designMainFabric.trim().toLowerCase() : null;

  const handleSetMainFabric = async (fabricType) => {
    if (!canManagePrograms || !program?.id || !fabricType) return;
    setActionError('');
    setFeedback('');
    const colorIds = (programColors || []).map((c) => c.id).filter(Boolean);
    const res = typeof colorService.setDesignMainFabric === 'function'
      ? await colorService.setDesignMainFabric({
          programId: program.id,
          mainFabricType: fabricType,
          programColorIds: colorIds,
        })
      : await colorService.setColorMainFabric({
          programId: program.id,
          programColorId: colorIds[0] || null,
          mainFabricType: fabricType,
        });
    if (!res.success) {
      setActionError(res.error || 'Unable to set Design Main Fabric.');
      return;
    }
    setFeedback(
      `Design Main Fabric set to "${fabricType}" for all Colors of Design ${program.program_code}. ` +
      `Colors without "${fabricType}" remain unchanged. Only "${fabricType}" can be used for Neck / Dupatta issue.`
    );
    await loadDetail();
    onDataChanged?.();
  };

  const issueLogsByColor = useMemo(
    () => buildDesignColorIssueLogs({ programId, issues }),
    [programId, issues]
  );

  const isSentToCutting = Boolean(cuttingInfo?.is_sent || cuttingInfo?.cutting_status === 'SENT');

  const handleConfirmSendToCutting = async () => {
    if (!canManagePrograms || !program?.id || isSentToCutting || sendingCutting) return;
    setSendingCutting(true);
    setActionError('');
    setFeedback('');
    try {
      const res = await cuttingService.sendDesignToCutting({ programId: program.id });
      if (!res.success) {
        setActionError(res.error || 'Unable to send Design to Cutting.');
        return;
      }
      setConfirmCuttingOpen(false);
      setFeedback(`Design ${program.program_code} marked Sent to Cutting. Neck and Dupatta issue remains available.`);
      await loadDetail();
      onDataChanged?.();
    } finally {
      setSendingCutting(false);
    }
  };

  const hierarchy = useMemo(
    () =>
      buildDesignDetailColorHierarchy({
        programId,
        colorsWithSizes,
        programColors,
        receipts,
        godownRows,
      }),
    [programId, colorsWithSizes, programColors, receipts, godownRows]
  );

  // Smart Stock Summary computed strictly from canonical data (zero double-counting).
  const smartSummary = useMemo(() => {
    const distinctFabricKeys = new Set();
    let totalReceivedMeters = 0;

    for (const c of hierarchy.colors) {
      for (const fg of c.fabric_groups) {
        if (fg?.fabric_type_key) distinctFabricKeys.add(fg.fabric_type_key);
        totalReceivedMeters += Number(fg.total_meters || 0);
      }
    }
    for (const r of hierarchy.unlinked_receipts || []) {
      const fk = typeof r?.fabric_type === 'string' ? r.fabric_type.trim().toLowerCase() : '';
      if (fk) distinctFabricKeys.add(fk);
      totalReceivedMeters += Number(r?.meter_qty || 0);
    }

    let totalAvailableMeters = 0;
    for (const g of godownRows || []) {
      totalAvailableMeters +=
        Number(g.general_meters ?? 0) +
        Number(g.neck_meters ?? 0) +
        Number(g.dupatta_meters ?? 0);
    }

    let totalIssuedMeters = 0;
    for (const i of issues || []) {
      totalIssuedMeters += Number(i.meter_qty || 0);
    }

    return {
      totalColors: hierarchy.total_colors,
      totalFabricTypes: distinctFabricKeys.size,
      totalReceivedMeters: Number(totalReceivedMeters.toFixed(3)),
      totalAvailableMeters: Number(totalAvailableMeters.toFixed(3)),
      totalIssuedMeters: Number(totalIssuedMeters.toFixed(3)),
    };
  }, [hierarchy, godownRows, issues]);

  if (loading) {
    return (
      <Box role="status" sx={{ py: 12, textAlign: 'center' }}>
        <CircularProgress size={30} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          Loading Design details...
        </Typography>
      </Box>
    );
  }

  if (error || !program) {
    return (
      <Box sx={{ maxWidth: 640, mx: 'auto', py: 6, px: 2 }}>
        <Card>
          <CardContent sx={{ p: 4, textAlign: 'center' }}>
            <Alert severity="error" role="alert" sx={{ mb: 3 }}>
              {friendlyErrorMessage(error, 'Design not found.')}
            </Alert>
            <Button
              variant="outlined"
              color="inherit"
              startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
              onClick={onBack}
              sx={{ borderColor: 'divider' }}
            >
              Back to Design Register
            </Button>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const displayTotalPcs =
    hierarchy.derived_total_pcs !== null
      ? `${hierarchy.derived_total_pcs} PCS`
      : program.total_pcs !== null && program.total_pcs !== undefined
        ? `${program.total_pcs} PCS`
        : '—';

  const lengthLabel = program.length_type
    ? (program.length_type === 'SHORT' ? 'Short' : 'Long')
    : '—';

  const cuttingLabel = getCuttingDispatchLabel(cuttingInfo?.cutting_status);

  // Use an actual saved image ONLY if present on the record (never placeholder images).
  const actualThumbnailUrl =
    typeof program.image_url === 'string' && program.image_url.trim()
      ? program.image_url.trim()
      : typeof program.thumbnail_url === 'string' && program.thumbnail_url.trim()
        ? program.thumbnail_url.trim()
        : null;

  return (
    <Box
      sx={{
        maxWidth: 1120,
        mx: 'auto',
        pb: { xs: 4, md: 6 },
        overflowX: 'clip',
      }}
    >
      {/* Top Navigation & Actions Bar */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{
          justifyContent: 'space-between',
          alignItems: { xs: 'stretch', sm: 'center' },
          mb: 2.5,
        }}
      >
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
          onClick={onBack}
          sx={{
            borderColor: '#cbd5e1',
            backgroundColor: '#ffffff',
            minHeight: 38,
            alignSelf: { xs: 'flex-start', sm: 'auto' },
          }}
        >
          Back to Design Register
        </Button>

        {canManagePrograms && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            <Tooltip title={isSentToCutting ? 'This Design has already been sent to Cutting' : 'Mark this Design as Sent to Cutting'}>
              <span>
                <Button
                  size="small"
                  variant="contained"
                  startIcon={
                    isSentToCutting
                      ? <CheckCircleOutlineOutlinedIcon fontSize="small" />
                      : <ContentCutOutlinedIcon fontSize="small" />
                  }
                  disabled={isSentToCutting || sendingCutting}
                  onClick={() => setConfirmCuttingOpen(true)}
                  sx={{
                    minHeight: 38,
                    backgroundColor: isSentToCutting ? '#15966A' : '#3346A8',
                    '&:hover': { backgroundColor: isSentToCutting ? '#15966A' : '#27378B' },
                    '&.Mui-disabled': isSentToCutting
                      ? { backgroundColor: '#D2F0E4', color: '#0F6E4E' }
                      : undefined,
                  }}
                >
                  {isSentToCutting ? 'Sent to Cutting' : 'Send to Cutting'}
                </Button>
              </span>
            </Tooltip>

            {showCrossPageShortcuts && typeof onAddFabric === 'function' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<Inventory2OutlinedIcon fontSize="small" />}
                onClick={() => onAddFabric(program.id)}
                sx={{ minHeight: 38, backgroundColor: '#ffffff' }}
              >
                Fabric Entry
              </Button>
            )}

            {typeof onEdit === 'function' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<EditOutlinedIcon fontSize="small" />}
                onClick={() => onEdit(program.id)}
                sx={{ minHeight: 38, backgroundColor: '#ffffff', borderColor: '#cbd5e1', color: '#172033' }}
              >
                Edit Design
              </Button>
            )}

            <Button
              size="small"
              variant="outlined"
              color="error"
              startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
              onClick={() => setDeleteDialogOpen(true)}
              sx={{ minHeight: 38, backgroundColor: '#ffffff', borderColor: '#fecaca' }}
            >
              Delete
            </Button>
          </Stack>
        )}
      </Stack>

      {feedback && (
        <NextStepBanner
          title="Done"
          description={feedback}
          onClose={() => setFeedback('')}
          actions={
            canManagePrograms && typeof onAddFabric === 'function'
              ? [{ label: 'Add Fabric', onClick: () => onAddFabric(program.id) }]
              : []
          }
        />
      )}
      {actionError && (
        <Alert severity="error" role="alert" onClose={() => setActionError('')} sx={{ mb: 1.5, borderRadius: '10px' }}>
          {friendlyErrorMessage(actionError, 'Could not complete this action. Please try again.')}
        </Alert>
      )}

      {/* 1. PREMIUM DESIGN SUMMARY CARD */}
      <Card
        sx={{
          mb: 1.5,
          overflow: 'hidden',
          borderColor: '#E4E8F0',
          boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
        }}
      >
        <Box
          sx={{
            px: { xs: 1.5, sm: 2.25 },
            py: { xs: 1.25, sm: 1.5 },
            backgroundColor: '#F8F9FC',
            borderBottom: '1px solid #E4E8F0',
          }}
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.75} sx={{ alignItems: 'center' }}>
              {actualThumbnailUrl ? (
                <Box
                  component="img"
                  src={actualThumbnailUrl}
                  alt={`Design ${program.program_code}`}
                  sx={{
                    width: 48,
                    height: 48,
                    borderRadius: '10px',
                    objectFit: 'cover',
                    border: '1px solid #cbd5e1',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: '12px',
                    backgroundColor: '#3346A8',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    boxShadow: '0 3px 10px rgba(51, 70, 168, 0.22)',
                  }}
                >
                  <CheckroomOutlinedIcon fontSize="small" />
                </Box>
              )}
              <Box>
                <Typography
                  variant="caption"
                  sx={{ color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}
                >
                  Design Summary
                </Typography>
                <Typography
                  variant="h2"
                  component="h1"
                  sx={{ fontSize: { xs: '1.35rem', sm: '1.65rem' }, fontWeight: 800, color: '#172033', lineHeight: 1.2 }}
                >
                  Design {program.program_code}
                </Typography>
              </Box>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
              <Chip
                size="small"
                icon={isSentToCutting ? <CheckCircleOutlineOutlinedIcon /> : <ContentCutOutlinedIcon />}
                label={cuttingLabel}
                sx={{
                  backgroundColor: isSentToCutting ? '#D2F0E4' : '#ffffff',
                  color: isSentToCutting ? '#0F6E4E' : '#475569',
                  border: '1px solid',
                  borderColor: isSentToCutting ? '#72D1AE' : '#cbd5e1',
                  fontWeight: 700,
                }}
              />
              {program.length_type && (
                <Chip
                  size="small"
                  label={lengthLabel}
                  sx={{
                    backgroundColor: '#EDF8F7',
                    color: '#117069',
                    border: '1px solid #A5E1DB',
                    fontWeight: 700,
                  }}
                />
              )}
              {designMainFabric && (
                <Tooltip title="Shared Main Fabric applied across all Colors of this Design">
                  <Chip
                    size="small"
                    icon={<StarOutlinedIcon sx={{ fontSize: 14 }} />}
                    label={`Main Fabric: ${designMainFabric}`}
                    sx={{
                      backgroundColor: '#D2F0E4',
                      color: '#0F6E4E',
                      border: '1px solid #72D1AE',
                      fontWeight: 700,
                      '& .MuiChip-icon': { color: '#15966A' },
                    }}
                  />
                </Tooltip>
              )}
            </Stack>
          </Stack>
        </Box>

        <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
          <Grid container spacing={1.25}>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<PersonOutlineOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Party Name"
                value={program.party_name || '—'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<CalendarTodayOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Design Date"
                value={formatDisplayDate(program.program_date)}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<StraightenOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Length Type"
                value={lengthLabel}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<Inventory2OutlinedIcon sx={{ fontSize: 15 }} />}
                label="Total PCS"
                value={displayTotalPcs}
                valueColor="#27378B"
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<ColorLensOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Total Colors"
                value={`${hierarchy.total_colors}`}
                valueColor="#117069"
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <HeaderMetaItem
                icon={<ContentCutOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Cutting Status"
                value={cuttingLabel}
                valueColor={isSentToCutting ? '#15966A' : '#172033'}
              />
            </Grid>
          </Grid>

          {program.notes && (
            <Box
              sx={{
                mt: 2.25,
                pt: 1.75,
                borderTop: '1px solid #EAEEF5',
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', display: 'block', mb: 0.25 }}>
                Remarks
              </Typography>
              <Typography variant="body2" sx={{ color: '#334155' }}>
                {program.notes}
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* 2. SMART STOCK SUMMARY */}
      {canViewGodown && (
        <Grid container spacing={1} sx={{ mb: 1.75 }}>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SmartMetricCard
              icon={<WarehouseOutlinedIcon sx={{ fontSize: 16 }} />}
              label="Total Received"
              value={formatMeters(smartSummary.totalReceivedMeters)}
              bg="#EEF1FB"
              border="#C5CEED"
              accentColor="#27378B"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SmartMetricCard
              icon={<CheckCircleOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
              label="Current Available"
              value={formatMeters(smartSummary.totalAvailableMeters)}
              bg="#ECF8F3"
              border="#A8E3CD"
              accentColor="#0F6E4E"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SmartMetricCard
              icon={<LocalShippingOutlinedIcon sx={{ fontSize: 16 }} />}
              label="Total Issued"
              value={formatMeters(smartSummary.totalIssuedMeters)}
              bg="#EDF8F7"
              border="#A5E1DB"
              accentColor="#117069"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <SmartMetricCard
              icon={<ColorLensOutlinedIcon sx={{ fontSize: 16 }} />}
              label="Total Colors"
              value={`${smartSummary.totalColors}`}
              bg="#F8F9FC"
              border="#E4E8F0"
              accentColor="#334155"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>
            <SmartMetricCard
              icon={<LayersOutlinedIcon sx={{ fontSize: 16 }} />}
              label="Fabric Types"
              value={`${smartSummary.totalFabricTypes}`}
              bg="#FDF6E9"
              border="#F0CC88"
              accentColor="#9B6512"
            />
          </Grid>
        </Grid>
      )}

      {/* 3. COLOR-WISE CARD VIEW HEADER */}
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1.5 }}
      >
        <Box>
          <Typography variant="h4" component="h2" sx={{ fontSize: '1.05rem', fontWeight: 700, color: '#172033' }}>
            Color-wise Fabric Diary ({hierarchy.total_colors})
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Each color displays its fabric stock, collapsible roll meters, and Neck/Dupatta issue log.
          </Typography>
        </Box>

        {canManagePrograms && (
          <Button
            size="small"
            variant={showColorManager ? 'contained' : 'outlined'}
            color={showColorManager ? 'primary' : 'inherit'}
            startIcon={<SettingsOutlinedIcon fontSize="small" />}
            onClick={() => setShowColorManager((p) => !p)}
            sx={{ borderColor: '#cbd5e1', backgroundColor: showColorManager ? undefined : '#ffffff', minHeight: 36 }}
          >
            {showColorManager ? 'Hide Color Manager' : 'Manage Colors'}
          </Button>
        )}
      </Stack>

      {hierarchy.colors.length === 0 ? (
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <ColorLensOutlinedIcon sx={{ fontSize: 32, color: 'text.secondary', mb: 1 }} />
            <Typography variant="body2" color="text.secondary">
              No Colors added to Design <strong>{program.program_code}</strong> yet.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          {hierarchy.colors.map((c, idx) => {
            const accent = getColorAccent(c.color_name, idx);
            const mainLabel = designMainFabric;
            const mainKey = designMainKey;
            const mainStock = mainKey
              ? godownRows.find(
                  (g) => g.program_color_id === c.id && (g.fabric_type_key || '').toLowerCase() === mainKey
                )
              : null;
            const hasMainFabricInColor = Boolean(
              mainKey && c.fabric_groups.some((fg) => fg.fabric_type_key === mainKey)
            );
            const mainAvailableMeters = mainStock
              ? Number(Number(mainStock.general_meters ?? mainStock.available_meters ?? 0).toFixed(3))
              : 0;
            const canIssueMain = Boolean(mainLabel) && mainAvailableMeters > 0;
            const issueDisabledReason = !mainLabel
              ? 'Mark a Design-wide Main Fabric before issuing'
              : !hasMainFabricInColor && mainAvailableMeters <= 0
                ? `Design Main Fabric (${mainLabel}) is not received for this Color yet`
                : mainAvailableMeters <= 0
                  ? `No available Godown stock for Design Main Fabric ${mainLabel}`
                  : '';
            const issueLog = issueLogsByColor.get(c.id) || {
              neck_total_issued_m: 0,
              neck_entries: [],
              dupatta_total_issued_m: 0,
              dupatta_entries: [],
            };

            return (
              <Card
                key={c.id}
                sx={{
                  overflow: 'hidden',
                  borderColor: '#E4E8F0',
                  borderLeft: `4px solid ${accent.bar}`,
                  boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
                }}
              >
                {/* Color Card Header */}
                <Box
                  sx={{
                    px: { xs: 1.5, sm: 2 },
                    py: 1,
                    backgroundColor: accent.bg,
                    borderBottom: `1px solid ${accent.border}`,
                  }}
                >
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
                  >
                    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <Box
                        sx={{
                          width: 11,
                          height: 11,
                          borderRadius: '50%',
                          backgroundColor: accent.bar,
                          flexShrink: 0,
                        }}
                      />
                      <Typography variant="h4" sx={{ fontSize: '1rem', fontWeight: 800, color: accent.text }}>
                        Color {c.color_no ? `#${c.color_no}` : idx + 1} – {c.color_name || '—'}
                      </Typography>
                    </Stack>

                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
                      {c.size_combination_label && (
                        <Chip
                          size="small"
                          label={`Size: ${c.size_combination_label}`}
                          sx={{
                            backgroundColor: '#ffffff',
                            color: '#334155',
                            border: '1px solid #cbd5e1',
                            fontWeight: 600,
                          }}
                        />
                      )}
                      {c.color_pcs !== null && c.color_pcs !== undefined && (
                        <Chip
                          size="small"
                          label={`${c.color_pcs} PCS`}
                          sx={{
                            backgroundColor: '#ffffff',
                            color: accent.text,
                            border: `1px solid ${accent.border}`,
                            fontWeight: 700,
                          }}
                        />
                      )}
                    </Stack>
                  </Stack>

                  {c.remarks && (
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.75, color: '#475569' }}>
                      Remarks: {c.remarks}
                    </Typography>
                  )}
                </Box>

                <CardContent sx={{ p: { xs: 1.25, sm: 1.75 }, '&:last-child': { pb: { xs: 1.25, sm: 1.75 } } }}>
                  {/* 4. FABRIC TYPE CARDS */}
                  {c.fabric_groups.length === 0 ? (
                    <Box
                      sx={{
                        p: 2.5,
                        borderRadius: '10px',
                        backgroundColor: '#F8F9FC',
                        border: '1px dashed #cbd5e1',
                        textAlign: 'center',
                        mb: canViewGodown ? 2.5 : 0,
                      }}
                    >
                      <Typography variant="body2" color="text.secondary">
                        No fabric receipts recorded for this Color yet.
                      </Typography>
                    </Box>
                  ) : (
                    <Grid container spacing={2} sx={{ mb: canViewGodown ? 2.5 : 0 }}>
                      {c.fabric_groups.map((fg) => {
                        const isMain = Boolean(mainKey && mainKey === fg.fabric_type_key);
                        const matchingStock = godownRows.find(
                          (g) => g.program_color_id === c.id && (g.fabric_type_key || '').toLowerCase() === fg.fabric_type_key
                        );
                        const availM = matchingStock
                          ? Number(matchingStock.general_meters ?? 0) +
                            Number(matchingStock.neck_meters ?? 0) +
                            Number(matchingStock.dupatta_meters ?? 0)
                          : 0;
                        const rollKey = `${c.id}::${fg.fabric_type_key}`;
                        const rollsOpen = expandedRolls.has(rollKey);

                        return (
                          <Grid key={fg.fabric_type_key} size={{ xs: 12, md: c.fabric_groups.length > 1 ? 6 : 12 }}>
                            <Box
                              sx={{
                                p: 2,
                                borderRadius: '12px',
                                border: '1px solid',
                                borderColor: isMain ? '#72D1AE' : '#E4E8F0',
                                backgroundColor: '#ffffff',
                                height: '100%',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 1,
                              }}
                            >
                              {/* Fabric Header + Main Fabric Badge + Action */}
                              <Stack
                                direction="row"
                                spacing={0.75}
                                sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}
                              >
                                <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.4 }}>
                                  <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033' }}>
                                    {fg.fabric_type}
                                  </Typography>
                                  <Chip
                                    size="small"
                                    icon={isMain ? <StarOutlinedIcon sx={{ fontSize: 13 }} /> : undefined}
                                    label={isMain ? 'Main Fabric' : 'Other Fabric'}
                                    sx={
                                      isMain
                                        ? {
                                            height: 21,
                                            fontSize: '0.68rem',
                                            backgroundColor: '#D2F0E4',
                                            color: '#0F6E4E',
                                            border: '1px solid #72D1AE',
                                            fontWeight: 700,
                                            '& .MuiChip-icon': { color: '#15966A' },
                                          }
                                        : {
                                            height: 21,
                                            fontSize: '0.68rem',
                                            backgroundColor: '#EAEEF5',
                                            color: '#475569',
                                            border: '1px solid #cbd5e1',
                                            fontWeight: 600,
                                          }
                                    }
                                  />
                                  <Chip
                                    size="small"
                                    label={`${fg.roll_count} ${fg.roll_count === 1 ? 'Roll' : 'Rolls'}`}
                                    sx={{
                                      height: 21,
                                      fontSize: '0.68rem',
                                      backgroundColor: '#F8F9FC',
                                      color: '#334155',
                                      border: '1px solid #E4E8F0',
                                      fontWeight: 600,
                                    }}
                                  />
                                </Stack>

                                {canManagePrograms && !isMain && (
                                  <Tooltip title={`Applies "${fg.fabric_type}" as the Design-wide Main Fabric across all Colors of Design ${program.program_code}`}>
                                    <Button
                                      size="small"
                                      variant="outlined"
                                      color="success"
                                      onClick={() => handleSetMainFabric(fg.fabric_type)}
                                      sx={{ minHeight: 26, px: 1.1, textTransform: 'none', fontSize: '0.72rem' }}
                                    >
                                      Mark as Main (Design)
                                    </Button>
                                  </Tooltip>
                                )}
                              </Stack>

                              {/* Received (Blue) & Available (Green) Stock Cards */}
                              <Grid container spacing={0.85}>
                                <Grid size={{ xs: 6 }}>
                                  <Box
                                    sx={{
                                      px: 1.1,
                                      py: 0.75,
                                      borderRadius: '8px',
                                      backgroundColor: '#EEF1FB',
                                      border: '1px solid #C5CEED',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#27378B', fontWeight: 700, display: 'block', fontSize: '0.66rem', lineHeight: 1.15 }}>
                                      Total Received
                                    </Typography>
                                    <Typography
                                      variant="body1"
                                      sx={{
                                        fontSize: { xs: '0.94rem', sm: '1rem' },
                                        fontWeight: 800,
                                        color: '#27378B',
                                        mt: 0.15,
                                        lineHeight: 1.2,
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                    >
                                      {formatMeters(fg.total_meters)}
                                    </Typography>
                                  </Box>
                                </Grid>

                                <Grid size={{ xs: 6 }}>
                                  <Box
                                    sx={{
                                      px: 1.1,
                                      py: 0.75,
                                      borderRadius: '8px',
                                      backgroundColor: availM > 0 ? '#ECF8F3' : '#F8F9FC',
                                      border: '1px solid',
                                      borderColor: availM > 0 ? '#A8E3CD' : '#E4E8F0',
                                    }}
                                  >
                                    <Typography
                                      variant="caption"
                                      sx={{ color: availM > 0 ? '#0F6E4E' : '#64748b', fontWeight: 700, display: 'block', fontSize: '0.66rem', lineHeight: 1.15 }}
                                    >
                                      Current Available
                                    </Typography>
                                    <Typography
                                      variant="body1"
                                      sx={{
                                        fontSize: { xs: '0.94rem', sm: '1rem' },
                                        fontWeight: 800,
                                        color: availM > 0 ? '#15966A' : '#64748b',
                                        mt: 0.15,
                                        lineHeight: 1.2,
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                    >
                                      {formatMeters(availM)}
                                    </Typography>
                                  </Box>
                                </Grid>
                              </Grid>

                              {/* 5. COLLAPSIBLE ROLL DETAILS (Collapsed by default) */}
                              <Box>
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="inherit"
                                  endIcon={rollsOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                                  onClick={() => toggleRolls(rollKey)}
                                  aria-expanded={rollsOpen}
                                  sx={{
                                    borderColor: '#E4E8F0',
                                    backgroundColor: '#F8F9FC',
                                    color: '#334155',
                                    minHeight: 30,
                                    width: '100%',
                                    justifyContent: 'space-between',
                                    px: 1.25,
                                    fontSize: '0.76rem',
                                  }}
                                >
                                  {rollsOpen
                                    ? `Hide Roll Details (${fg.roll_count})`
                                    : `View Roll Details (${fg.roll_count})`}
                                </Button>

                                <Collapse in={rollsOpen} timeout="auto" unmountOnExit>
                                  <Box
                                    sx={{
                                      mt: 0.75,
                                      p: 1,
                                      borderRadius: '8px',
                                      backgroundColor: '#F8F9FC',
                                      border: '1px solid #E4E8F0',
                                    }}
                                  >
                                    <Stack spacing={0.35}>
                                      {fg.rolls.map((r, ri) => (
                                        <Stack
                                          key={r.id || `${rollKey}-${ri}`}
                                          direction="row"
                                          sx={{
                                            px: 1,
                                            py: 0.4,
                                            borderRadius: '6px',
                                            backgroundColor: '#ffffff',
                                            border: '1px solid #E4E8F0',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                          }}
                                        >
                                          <Typography variant="caption" sx={{ color: '#475569', fontWeight: 600 }}>
                                            Roll {ri + 1}:
                                          </Typography>
                                          <Typography variant="caption" sx={{ color: '#172033', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                            {formatMeters(r.meter_qty)}
                                          </Typography>
                                        </Stack>
                                      ))}
                                    </Stack>

                                    {fg.sources.length > 0 && (
                                      <Stack spacing={0.2} sx={{ mt: 0.85, pt: 0.7, borderTop: '1px solid #E4E8F0' }}>
                                        {fg.sources.map((src) => (
                                          <Typography key={src.key} variant="caption" color="text.secondary">
                                            Bill {src.bill_number} · {src.supplier_name} · {formatDisplayDate(src.receipt_date)}
                                          </Typography>
                                        ))}
                                      </Stack>
                                    )}
                                  </Box>
                                </Collapse>
                              </Box>
                            </Box>
                          </Grid>
                        );
                      })}
                    </Grid>
                  )}

                  {/* 6. NECK & DUPATTA ISSUE-ONLY CARDS (Zero return fields!) */}
                  {canViewGodown && (
                    <Grid container spacing={1}>
                      {/* Neck Card */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 1.25,
                            borderRadius: '10px',
                            backgroundColor: '#EEF1FB',
                            border: '1px solid #C5CEED',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 0.85,
                          }}
                        >
                          <Box>
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 0.75, mb: 0.5, flexWrap: 'wrap' }}>
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                                <Typography variant="body2" sx={{ fontWeight: 800, color: '#27378B' }}>
                                  Neck
                                </Typography>
                                <Chip
                                  size="small"
                                  label={issueLog.neck_total_issued_m > 0 ? 'Issued' : 'Not Issued'}
                                  sx={{
                                    height: 20,
                                    fontSize: '0.68rem',
                                    backgroundColor: issueLog.neck_total_issued_m > 0 ? '#DFE4F7' : '#ffffff',
                                    color: issueLog.neck_total_issued_m > 0 ? '#27378B' : '#64748b',
                                    border: '1px solid #C5CEED',
                                  }}
                                />
                              </Stack>
                              <Typography variant="caption" sx={{ color: '#27378B', fontWeight: 600 }}>
                                Embroidery / Khatli
                              </Typography>
                            </Stack>

                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontVariantNumeric: 'tabular-nums', mb: 0.75 }}>
                              Total Issued: {issueLog.neck_total_issued_m > 0 ? formatMeters(issueLog.neck_total_issued_m) : '0 / No Issue'}
                            </Typography>

                            {issueLog.neck_entries.length === 0 ? (
                              <Typography variant="caption" color="text.secondary">
                                No issue recorded yet.
                              </Typography>
                            ) : (
                              <Stack spacing={0.5}>
                                {issueLog.neck_entries.map((ev) => (
                                  <Stack
                                    key={ev.id}
                                    direction="row"
                                    sx={{
                                      px: 1.25,
                                      py: 0.55,
                                      borderRadius: '6px',
                                      backgroundColor: '#ffffff',
                                      border: '1px solid #DFE4F7',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#475569', fontWeight: 600 }}>
                                      {formatDisplayDate(ev.issue_date)}
                                    </Typography>
                                    <Typography variant="caption" sx={{ color: '#172033', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                      {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Stack>
                                ))}
                              </Stack>
                            )}
                          </Box>

                          {canManagePrograms && (
                            <Tooltip title={issueDisabledReason}>
                              <span>
                                <Button
                                  size="small"
                                  variant="contained"
                                  fullWidth
                                  startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                  disabled={!canIssueMain}
                                  onClick={() => setIssueDialog({ color: c, component: 'NECK' })}
                                  sx={{
                                    minHeight: 32,
                                    backgroundColor: '#3346A8',
                                    '&:hover': { backgroundColor: '#27378B' },
                                  }}
                                >
                                  Issue Neck
                                </Button>
                              </span>
                            </Tooltip>
                          )}
                        </Box>
                      </Grid>

                      {/* Dupatta Card */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 1.25,
                            borderRadius: '10px',
                            backgroundColor: '#EDF8F7',
                            border: '1px solid #A5E1DB',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 0.85,
                          }}
                        >
                          <Box>
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 0.75, mb: 0.5, flexWrap: 'wrap' }}>
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                                <Typography variant="body2" sx={{ fontWeight: 800, color: '#117069' }}>
                                  Dupatta
                                </Typography>
                                <Chip
                                  size="small"
                                  label={issueLog.dupatta_total_issued_m > 0 ? 'Issued' : 'Not Issued'}
                                  sx={{
                                    height: 20,
                                    fontSize: '0.68rem',
                                    backgroundColor: issueLog.dupatta_total_issued_m > 0 ? '#D2F0ED' : '#ffffff',
                                    color: issueLog.dupatta_total_issued_m > 0 ? '#117069' : '#64748b',
                                    border: '1px solid #A5E1DB',
                                  }}
                                />
                              </Stack>
                              <Typography variant="caption" sx={{ color: '#117069', fontWeight: 600 }}>
                                Embroidery Only
                              </Typography>
                            </Stack>

                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontVariantNumeric: 'tabular-nums', mb: 0.75 }}>
                              Total Issued: {issueLog.dupatta_total_issued_m > 0 ? formatMeters(issueLog.dupatta_total_issued_m) : '0 / No Issue'}
                            </Typography>

                            {issueLog.dupatta_entries.length === 0 ? (
                              <Typography variant="caption" color="text.secondary">
                                No issue recorded yet.
                              </Typography>
                            ) : (
                              <Stack spacing={0.5}>
                                {issueLog.dupatta_entries.map((ev) => (
                                  <Stack
                                    key={ev.id}
                                    direction="row"
                                    sx={{
                                      px: 1.25,
                                      py: 0.55,
                                      borderRadius: '6px',
                                      backgroundColor: '#ffffff',
                                      border: '1px solid #D2F0ED',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#475569', fontWeight: 600 }}>
                                      {formatDisplayDate(ev.issue_date)}
                                    </Typography>
                                    <Typography variant="caption" sx={{ color: '#172033', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                      {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Stack>
                                ))}
                              </Stack>
                            )}
                          </Box>

                          {canManagePrograms && (
                            <Tooltip title={issueDisabledReason}>
                              <span>
                                <Button
                                  size="small"
                                  variant="contained"
                                  fullWidth
                                  startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                  disabled={!canIssueMain}
                                  onClick={() => setIssueDialog({ color: c, component: 'DUPATTA' })}
                                  sx={{
                                    minHeight: 32,
                                    backgroundColor: '#168C83',
                                    '&:hover': { backgroundColor: '#117069' },
                                  }}
                                >
                                  Issue Dupatta
                                </Button>
                              </span>
                            </Tooltip>
                          )}
                        </Box>
                      </Grid>
                    </Grid>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      )}

      {/* Preserve any Assigned receipts missing a Color link */}
      {hierarchy.unlinked_receipts.length > 0 && (
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>
              Other Assigned Fabric Receipts ({hierarchy.unlinked_receipts.length})
            </Typography>
            <Stack spacing={0.75}>
              {hierarchy.unlinked_receipts.map((r) => (
                <Typography key={r.id} variant="caption" color="text.secondary">
                  {r.color_name} · {r.fabric_type} · Bill {r.bill_number} · {r.supplier_name} · {formatDisplayDate(r.receipt_date)} · {formatMeters(r.meter_qty)}
                </Typography>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      {/* Color Manager for Admin */}
      {canManagePrograms && (showColorManager || hierarchy.colors.length === 0) && (
        <Box sx={{ mt: 2 }}>
          <ProgramColorManager
            program={program}
            canManagePrograms={canManagePrograms}
            refreshKey={refreshKey + colorRefreshKey}
            onColorsChanged={() => setColorRefreshKey((n) => n + 1)}
          />
        </Box>
      )}

      {/* Confirmation Dialog: Send to Cutting */}
      <Dialog
        open={confirmCuttingOpen}
        onClose={() => !sendingCutting && setConfirmCuttingOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle sx={{ pb: 1 }}>
          Send Design {program.program_code} to Cutting?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will mark Design <strong>{program.program_code}</strong> as <strong>Sent to Cutting</strong>.
            You can still issue Neck and Dupatta material afterwards.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button color="inherit" onClick={() => setConfirmCuttingOpen(false)} disabled={sendingCutting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            startIcon={<ContentCutOutlinedIcon fontSize="small" />}
            onClick={handleConfirmSendToCutting}
            disabled={sendingCutting}
          >
            {sendingCutting ? 'Sending...' : 'Confirm Send'}
          </Button>
        </DialogActions>
      </Dialog>

      <ComponentIssueDialog
        open={Boolean(issueDialog)}
        program={program}
        color={issueDialog?.color}
        component={issueDialog?.component}
        mainFabricType={designMainFabric}
        godownRows={godownRows}
        onClose={() => setIssueDialog(null)}
        onCompleted={async (msg) => {
          setFeedback(msg);
          await loadDetail();
          onDataChanged?.();
        }}
      />

      <DeleteDesignDialog
        open={deleteDialogOpen}
        program={program}
        service={service}
        onClose={() => setDeleteDialogOpen(false)}
        onDeleted={() => {
          onDeleted?.();
          onBack?.();
        }}
      />
    </Box>
  );
}
