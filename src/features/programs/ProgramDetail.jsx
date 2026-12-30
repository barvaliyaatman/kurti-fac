import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ColorLensOutlinedIcon from '@mui/icons-material/ColorLensOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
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

function formatDestinationLabel(dest) {
  const raw = String(dest || '').trim().toUpperCase();
  if (raw === 'EMBROIDERY') return 'Embroidery';
  if (raw === 'KHATLI') return 'Khatli';
  if (!raw) return '';
  return raw.charAt(0) + raw.slice(1).toLowerCase();
}

function formatDistinctDestinations(entries = [], fallback = '') {
  const seen = new Set();
  const labels = [];
  for (const ev of entries) {
    const label = formatDestinationLabel(ev?.destination);
    if (label && !seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.length > 0 ? labels.join(', ') : fallback;
}

const SWATCH_FALLBACKS = ['#3346A8', '#168C83', '#15966A', '#BE4B76', '#D99024', '#64748B'];

function getColorSwatch(colorName = '', index = 0) {
  const n = String(colorName || '').trim().toLowerCase();
  if (n.includes('red') || n.includes('maroon') || n.includes('crimson')) return '#C93B3B';
  if (n.includes('rani') || n.includes('pink') || n.includes('rose') || n.includes('magenta')) return '#C94B7F';
  if (n.includes('navy') || n.includes('royal')) return '#27378B';
  if (n.includes('blue') || n.includes('sky') || n.includes('rama') || n.includes('firozi')) return '#2563A8';
  if (n.includes('teal') || n.includes('peacock') || n.includes('morpich')) return '#168C83';
  if (n.includes('green') || n.includes('olive') || n.includes('mint') || n.includes('pista') || n.includes('mehendi')) return '#15966A';
  if (n.includes('purple') || n.includes('lavender') || n.includes('violet') || n.includes('wine') || n.includes('jamuni')) return '#6B4C9A';
  if (n.includes('yellow') || n.includes('gold') || n.includes('mustard') || n.includes('haldi')) return '#D99024';
  if (n.includes('orange') || n.includes('rust') || n.includes('peach') || n.includes('pich') || n.includes('badami')) return '#C97A40';
  if (n.includes('cream') || n.includes('off white') || n.includes('ivory') || n.includes('beige') || n.includes('chiku')) return '#C7B299';
  if (n.includes('white')) return '#E2E8F0';
  if (n.includes('black')) return '#1E293B';
  if (n.includes('grey') || n.includes('gray') || n.includes('silver')) return '#64748B';
  return SWATCH_FALLBACKS[index % SWATCH_FALLBACKS.length];
}

function InfoField({ label, value, valueColor = '#172033', prominent = false }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
          color: '#64748B',
          fontWeight: 600,
          fontSize: '0.7rem',
          lineHeight: 1.2,
          mb: 0.35,
        }}
      >
        {label}
      </Typography>
      <Typography
        variant="body2"
        sx={{
          fontWeight: prominent ? 800 : 700,
          fontSize: prominent ? { xs: '0.96rem', sm: '1.02rem' } : { xs: '0.88rem', sm: '0.92rem' },
          color: valueColor,
          lineHeight: 1.25,
          wordBreak: 'break-word',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

function StatusPill({ label, tone = 'neutral', dotColor = null }) {
  const styles = {
    green: { bg: '#ECF8F3', color: '#0F6E4E', dot: '#15966A' },
    blue: { bg: '#EEF1FB', color: '#27378B', dot: '#3346A8' },
    teal: { bg: '#EDF8F7', color: '#117069', dot: '#168C83' },
    amber: { bg: '#FDF6E9', color: '#9B6512', dot: '#D99024' },
    neutral: { bg: '#F1F5F9', color: '#475569', dot: '#94A3B8' },
  };
  const t = styles[tone] || styles.neutral;
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.6,
        px: 1.05,
        py: 0.32,
        borderRadius: '9999px',
        backgroundColor: t.bg,
        color: t.color,
        fontSize: '0.72rem',
        fontWeight: 700,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      <Box
        component="span"
        sx={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          backgroundColor: dotColor || t.dot,
          flexShrink: 0,
        }}
      />
      {label}
    </Box>
  );
}

/**
 * Clean, mobile-first Design Details page:
 *  1. Compact Design Header + Action Bar (Back, Send to Cutting, Fabric Entry, Edit, Delete)
 *  2. Unified Design Information grid (no card-per-field clutter)
 *  3. Single 3-metric Stock Summary band (Total Received, Current Available, Total Issued)
 *  4. Calm Color-wise Fabric Diary sheets with hairline-divided fabric rows & collapsible rolls
 *  5. Clearly separated Neck & Dupatta issue-only sections with destination & disabled hints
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

  // Stock Summary derived strictly from canonical data (zero double-counting).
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
        <CircularProgress size={30} sx={{ color: '#3346A8' }} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          Loading Design details...
        </Typography>
      </Box>
    );
  }

  if (error || !program) {
    return (
      <Box sx={{ maxWidth: 520, mx: 'auto', py: 6, px: 2 }}>
        <Box
          sx={{
            p: 3.5,
            textAlign: 'center',
            backgroundColor: '#FFFFFF',
            borderRadius: '16px',
            border: '1px solid #E4E8F0',
          }}
        >
          <Alert severity="error" role="alert" sx={{ mb: 2.5, textAlign: 'left', borderRadius: '10px' }}>
            {friendlyErrorMessage(error, 'Design not found.')}
          </Alert>
          <Button
            variant="outlined"
            color="inherit"
            startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
            onClick={onBack}
            sx={{ borderColor: '#CBD5E1', minHeight: 40 }}
          >
            Back to Design Register
          </Button>
        </Box>
      </Box>
    );
  }

  const displayTotalPcs =
    hierarchy.derived_total_pcs !== null
      ? `${hierarchy.derived_total_pcs}`
      : program.total_pcs !== null && program.total_pcs !== undefined
        ? `${program.total_pcs}`
        : '—';

  const lengthLabel = program.length_type
    ? (program.length_type === 'SHORT' ? 'Short' : 'Long')
    : '—';

  const cuttingLabel = getCuttingDispatchLabel(cuttingInfo?.cutting_status);

  const actualThumbnailUrl =
    typeof program.image_url === 'string' && program.image_url.trim()
      ? program.image_url.trim()
      : typeof program.thumbnail_url === 'string' && program.thumbnail_url.trim()
        ? program.thumbnail_url.trim()
        : null;

  const surfaceSx = {
    backgroundColor: '#FFFFFF',
    borderRadius: '16px',
    border: '1px solid #E4E8F0',
    boxShadow: '0 1px 4px rgba(23, 32, 51, 0.04)',
    overflow: 'clip',
  };

  return (
    <Box
      sx={{
        maxWidth: 1040,
        mx: 'auto',
        pb: { xs: 10, md: 6 },
        overflowX: 'clip',
      }}
    >
      {/* Top Navigation Row */}
      <Stack
        direction="row"
        sx={{
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          mb: 1.25,
        }}
      >
        <Button
          size="small"
          color="inherit"
          startIcon={<ArrowBackOutlinedIcon sx={{ fontSize: 18 }} />}
          onClick={onBack}
          sx={{
            color: '#334155',
            fontWeight: 700,
            fontSize: '0.84rem',
            px: 1,
            ml: -0.5,
            minHeight: 38,
            textTransform: 'none',
            borderRadius: '10px',
            '&:hover': { backgroundColor: '#EAEEF5' },
          }}
        >
          Back to Design Register
        </Button>

        {canManagePrograms && (
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
            {typeof onEdit === 'function' && (
              <>
                <Tooltip title="Edit Design">
                  <IconButton
                    size="small"
                    aria-label="Edit Design"
                    onClick={() => onEdit(program.id)}
                    sx={{
                      display: { xs: 'inline-flex', sm: 'none' },
                      width: 38,
                      height: 38,
                      borderRadius: '10px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E4E8F0',
                      color: '#3346A8',
                    }}
                  >
                    <EditOutlinedIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<EditOutlinedIcon sx={{ fontSize: 16 }} />}
                  onClick={() => onEdit(program.id)}
                  sx={{
                    display: { xs: 'none', sm: 'inline-flex' },
                    minHeight: 36,
                    px: 1.5,
                    borderRadius: '10px',
                    borderColor: '#CBD5E1',
                    backgroundColor: '#FFFFFF',
                    color: '#172033',
                    fontWeight: 600,
                    textTransform: 'none',
                  }}
                >
                  Edit
                </Button>
              </>
            )}

            <Tooltip title="Delete Design">
              <IconButton
                size="small"
                aria-label="Delete Design"
                onClick={() => setDeleteDialogOpen(true)}
                sx={{
                  display: { xs: 'inline-flex', sm: 'none' },
                  width: 38,
                  height: 38,
                  borderRadius: '10px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #F0D0D0',
                  color: '#DC5353',
                }}
              >
                <DeleteOutlineOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            <Button
              size="small"
              variant="outlined"
              color="error"
              startIcon={<DeleteOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
              onClick={() => setDeleteDialogOpen(true)}
              sx={{
                display: { xs: 'none', sm: 'inline-flex' },
                minHeight: 36,
                px: 1.5,
                borderRadius: '10px',
                borderColor: '#F0B0B0',
                backgroundColor: '#FFFFFF',
                color: '#DC5353',
                fontWeight: 600,
                textTransform: 'none',
                '&:hover': { backgroundColor: '#FDF0F0', borderColor: '#DC5353' },
              }}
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
        <Alert severity="error" role="alert" onClose={() => setActionError('')} sx={{ mb: 1.5, borderRadius: '12px' }}>
          {friendlyErrorMessage(actionError, 'Could not complete this action. Please try again.')}
        </Alert>
      )}

      {/* 1. DESIGN HEADER + 2. UNIFIED DESIGN INFORMATION */}
      <Box sx={{ ...surfaceSx, mb: 1.5 }}>
        <Box sx={{ height: 3, backgroundColor: isSentToCutting ? '#15966A' : '#3346A8' }} />

        <Box sx={{ p: { xs: 1.75, sm: 2.25 } }}>
          {/* Identity Row */}
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
          >
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
              {actualThumbnailUrl && (
                <Box
                  component="img"
                  src={actualThumbnailUrl}
                  alt={`Design ${program.program_code}`}
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: '10px',
                    objectFit: 'cover',
                    border: '1px solid #E4E8F0',
                    flexShrink: 0,
                  }}
                />
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  variant="h2"
                  component="h1"
                  sx={{
                    fontSize: { xs: '1.38rem', sm: '1.62rem' },
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                    color: '#172033',
                    lineHeight: 1.15,
                    wordBreak: 'break-word',
                  }}
                >
                  Design {program.program_code}
                </Typography>

                <Stack
                  direction="row"
                  spacing={0.6}
                  sx={{ alignItems: 'center', mt: 0.45, flexWrap: 'wrap', rowGap: 0.25 }}
                >
                  {designMainFabric ? (
                    <>
                      <StarOutlinedIcon sx={{ fontSize: 14, color: '#168C83' }} />
                      <Typography variant="caption" sx={{ fontWeight: 700, color: '#117069', fontSize: '0.78rem' }}>
                        Main Fabric: {designMainFabric}
                      </Typography>
                    </>
                  ) : (
                    <Typography variant="caption" sx={{ fontWeight: 500, color: '#64748B', fontSize: '0.76rem' }}>
                      Main Fabric not set
                    </Typography>
                  )}
                </Stack>
              </Box>
            </Stack>

            <StatusPill
              label={cuttingLabel}
              tone={isSentToCutting ? 'green' : 'amber'}
            />
          </Stack>

          {/* Primary Actions for Admin */}
          {canManagePrograms && (
            <Stack
              direction="row"
              spacing={1}
              sx={{ mt: 1.75, alignItems: 'stretch' }}
            >
              <Tooltip title={isSentToCutting ? 'This Design has already been sent to Cutting' : 'Mark this Design as Sent to Cutting'}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Button
                    fullWidth
                    size="small"
                    variant="contained"
                    startIcon={
                      isSentToCutting
                        ? <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 17 }} />
                        : <ContentCutOutlinedIcon sx={{ fontSize: 17 }} />
                    }
                    disabled={isSentToCutting || sendingCutting}
                    onClick={() => setConfirmCuttingOpen(true)}
                    sx={{
                      minHeight: 40,
                      borderRadius: '10px',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      textTransform: 'none',
                      boxShadow: 'none',
                      backgroundColor: isSentToCutting ? '#15966A' : '#3346A8',
                      '&:hover': {
                        boxShadow: 'none',
                        backgroundColor: isSentToCutting ? '#15966A' : '#27378B',
                      },
                      '&.Mui-disabled': isSentToCutting
                        ? { backgroundColor: '#ECF8F3', color: '#0F6E4E' }
                        : undefined,
                    }}
                  >
                    {isSentToCutting ? 'Sent to Cutting' : 'Send to Cutting'}
                  </Button>
                </Box>
              </Tooltip>

              {showCrossPageShortcuts && typeof onAddFabric === 'function' && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<Inventory2OutlinedIcon sx={{ fontSize: 17 }} />}
                  onClick={() => onAddFabric(program.id)}
                  sx={{
                    minHeight: 40,
                    px: { xs: 1.5, sm: 2.25 },
                    borderRadius: '10px',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    textTransform: 'none',
                    borderColor: '#C5CEED',
                    backgroundColor: '#EEF1FB',
                    color: '#27378B',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    '&:hover': { backgroundColor: '#DFE4F7', borderColor: '#9AA8E0' },
                  }}
                >
                  Add Fabric
                </Button>
              )}
            </Stack>
          )}
        </Box>

        {/* Clean Information Grid (no nested cards) */}
        <Box
          sx={{
            px: { xs: 1.75, sm: 2.25 },
            py: { xs: 1.5, sm: 1.75 },
            borderTop: '1px solid #EAEEF5',
            backgroundColor: '#FAFBFE',
            display: 'grid',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              sm: 'repeat(5, minmax(0, 1fr))',
            },
            gap: { xs: 1.5, sm: 2 },
          }}
        >
          <Box sx={{ gridColumn: { xs: 'span 2', sm: 'span 1' } }}>
            <InfoField label="Party Name" value={program.party_name || '—'} />
          </Box>
          <InfoField label="Design Date" value={formatDisplayDate(program.program_date)} />
          <InfoField label="Length Type" value={lengthLabel} />
          <InfoField label="Total PCS" value={displayTotalPcs} valueColor="#3346A8" prominent />
          <InfoField label="Total Colors" value={`${hierarchy.total_colors}`} valueColor="#168C83" prominent />
        </Box>

        {program.notes && (
          <Box
            sx={{
              px: { xs: 1.75, sm: 2.25 },
              py: 1.25,
              borderTop: '1px solid #EAEEF5',
            }}
          >
            <Typography
              variant="caption"
              sx={{ fontWeight: 700, color: '#64748B', fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}
            >
              Remarks
            </Typography>
            <Typography variant="body2" sx={{ color: '#334155', mt: 0.25, fontSize: '0.85rem', lineHeight: 1.45 }}>
              {program.notes}
            </Typography>
          </Box>
        )}
      </Box>

      {/* 3. COMPACT STOCK SUMMARY BAND */}
      {canViewGodown && (
        <Box sx={{ ...surfaceSx, mb: 2.5 }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            }}
          >
            <Box
              sx={{
                px: { xs: 1.25, sm: 2.25 },
                py: { xs: 1.4, sm: 1.75 },
                borderRight: '1px solid #EAEEF5',
              }}
            >
              <Typography
                variant="caption"
                sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: { xs: '0.68rem', sm: '0.74rem' }, lineHeight: 1.2 }}
              >
                Total Received
              </Typography>
              <Typography
                sx={{
                  mt: 0.35,
                  fontSize: { xs: '1.05rem', sm: '1.3rem' },
                  fontWeight: 800,
                  color: '#3346A8',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.15,
                }}
              >
                {formatMeters(smartSummary.totalReceivedMeters)}
              </Typography>
            </Box>

            <Box
              sx={{
                px: { xs: 1.25, sm: 2.25 },
                py: { xs: 1.4, sm: 1.75 },
                borderRight: '1px solid #EAEEF5',
              }}
            >
              <Typography
                variant="caption"
                sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: { xs: '0.68rem', sm: '0.74rem' }, lineHeight: 1.2 }}
              >
                Available
              </Typography>
              <Typography
                sx={{
                  mt: 0.35,
                  fontSize: { xs: '1.05rem', sm: '1.3rem' },
                  fontWeight: 800,
                  color: smartSummary.totalAvailableMeters > 0 ? '#15966A' : '#64748B',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.15,
                }}
              >
                {formatMeters(smartSummary.totalAvailableMeters)}
              </Typography>
            </Box>

            <Box sx={{ px: { xs: 1.25, sm: 2.25 }, py: { xs: 1.4, sm: 1.75 } }}>
              <Typography
                variant="caption"
                sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: { xs: '0.68rem', sm: '0.74rem' }, lineHeight: 1.2 }}
              >
                Total Issued
              </Typography>
              <Typography
                sx={{
                  mt: 0.35,
                  fontSize: { xs: '1.05rem', sm: '1.3rem' },
                  fontWeight: 800,
                  color: '#168C83',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.15,
                }}
              >
                {formatMeters(smartSummary.totalIssuedMeters)}
              </Typography>
            </Box>
          </Box>

          <Box
            sx={{
              px: { xs: 1.5, sm: 2.25 },
              py: 0.8,
              borderTop: '1px solid #EAEEF5',
              backgroundColor: '#FAFBFE',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600, fontSize: '0.72rem' }}>
              {smartSummary.totalColors} {smartSummary.totalColors === 1 ? 'Color' : 'Colors'}
              {' · '}
              {smartSummary.totalFabricTypes} {smartSummary.totalFabricTypes === 1 ? 'Fabric Type' : 'Fabric Types'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#94A3B8', fontWeight: 600, fontSize: '0.7rem' }}>
              Live Godown totals
            </Typography>
          </Box>
        </Box>
      )}

      {/* 4. COLOR-WISE FABRIC DIARY */}
      <Stack
        direction="row"
        sx={{
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          mb: 1.25,
          px: 0.25,
        }}
      >
        <Typography
          variant="h4"
          component="h2"
          sx={{
            fontSize: { xs: '0.96rem', sm: '1.05rem' },
            fontWeight: 800,
            color: '#172033',
          }}
        >
          Color-wise Fabric Diary ({hierarchy.total_colors})
        </Typography>

        {canManagePrograms && (
          <Button
            size="small"
            variant={showColorManager ? 'contained' : 'text'}
            startIcon={<SettingsOutlinedIcon sx={{ fontSize: 16 }} />}
            onClick={() => setShowColorManager((p) => !p)}
            sx={{
              minHeight: 34,
              px: 1.25,
              borderRadius: '10px',
              fontSize: '0.78rem',
              fontWeight: 700,
              textTransform: 'none',
              boxShadow: 'none',
              color: showColorManager ? '#FFFFFF' : '#3346A8',
              backgroundColor: showColorManager ? '#3346A8' : 'transparent',
              '&:hover': {
                boxShadow: 'none',
                backgroundColor: showColorManager ? '#27378B' : '#EEF1FB',
              },
            }}
          >
            {showColorManager ? 'Hide Manager' : 'Manage Colors'}
          </Button>
        )}
      </Stack>

      {hierarchy.colors.length === 0 ? (
        <Box sx={{ ...surfaceSx, py: 5, px: 3, textAlign: 'center', mb: 2 }}>
          <ColorLensOutlinedIcon sx={{ fontSize: 32, color: '#94A3B8', mb: 1 }} />
          <Typography variant="body2" color="text.secondary">
            No Colors added to Design <strong>{program.program_code}</strong> yet.
          </Typography>
        </Box>
      ) : (
        <Stack spacing={1.75} sx={{ mb: 2 }}>
          {hierarchy.colors.map((c, idx) => {
            const swatch = getColorSwatch(c.color_name, idx);
            const isLightSwatch = swatch === '#E2E8F0';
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
              ? 'Mark a Main Fabric on this Design to enable issuing.'
              : !hasMainFabricInColor && mainAvailableMeters <= 0
                ? `${mainLabel} (Main Fabric) is not received for this Color yet.`
                : mainAvailableMeters <= 0
                  ? `No available Godown stock left for ${mainLabel}.`
                  : '';

            const issueLog = issueLogsByColor.get(c.id) || {
              neck_total_issued_m: 0,
              neck_entries: [],
              dupatta_total_issued_m: 0,
              dupatta_entries: [],
            };

            const metaParts = [];
            if (c.size_combination_label) metaParts.push(`Size: ${c.size_combination_label}`);
            if (c.color_pcs !== null && c.color_pcs !== undefined) metaParts.push(`${c.color_pcs} PCS`);

            const neckDestSummary = formatDistinctDestinations(issueLog.neck_entries, 'Embroidery / Khatli');
            const dupattaDestSummary = formatDistinctDestinations(issueLog.dupatta_entries, 'Embroidery only');

            return (
              <Box key={c.id} sx={surfaceSx}>
                {/* Clean Color Header */}
                <Box
                  sx={{
                    px: { xs: 1.75, sm: 2.25 },
                    py: { xs: 1.35, sm: 1.5 },
                    borderBottom: '1px solid #EAEEF5',
                    backgroundColor: '#FAFBFE',
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1.25}
                    sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}
                  >
                    <Stack direction="row" spacing={1.1} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <Box
                        sx={{
                          width: 14,
                          height: 14,
                          borderRadius: '50%',
                          backgroundColor: swatch,
                          border: isLightSwatch ? '1px solid #94A3B8' : '2px solid #FFFFFF',
                          boxShadow: '0 0 0 1px rgba(23,32,51,0.12)',
                          flexShrink: 0,
                        }}
                      />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography
                          variant="h4"
                          sx={{
                            fontSize: { xs: '0.98rem', sm: '1.05rem' },
                            fontWeight: 800,
                            color: '#172033',
                            lineHeight: 1.2,
                            wordBreak: 'break-word',
                          }}
                        >
                          {c.color_no ? `#${c.color_no} · ` : ''}
                          {c.color_name || '—'}
                        </Typography>
                        {metaParts.length > 0 && (
                          <Typography
                            variant="caption"
                            sx={{ color: '#64748B', fontWeight: 600, fontSize: '0.76rem', display: 'block', mt: 0.2 }}
                          >
                            {metaParts.join(' · ')}
                          </Typography>
                        )}
                      </Box>
                    </Stack>

                    <Typography
                      variant="caption"
                      sx={{
                        color: '#64748B',
                        fontWeight: 700,
                        fontSize: '0.72rem',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      {c.fabric_groups.length} {c.fabric_groups.length === 1 ? 'Fabric' : 'Fabrics'}
                    </Typography>
                  </Stack>

                  {c.remarks && (
                    <Typography variant="caption" sx={{ display: 'block', mt: 0.65, color: '#475569' }}>
                      Remarks: {c.remarks}
                    </Typography>
                  )}
                </Box>

                {/* Fabric Types List — Flat Hairline Sections (Zero Nested Boxes) */}
                {c.fabric_groups.length === 0 ? (
                  <Box sx={{ px: { xs: 1.75, sm: 2.25 }, py: 2.5, textAlign: 'center' }}>
                    <Typography variant="body2" sx={{ color: '#64748B', fontSize: '0.84rem' }}>
                      No fabric receipts recorded for this Color yet.
                    </Typography>
                  </Box>
                ) : (
                  <Box>
                    {c.fabric_groups.map((fg, fIdx) => {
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
                        <Box
                          key={fg.fabric_type_key}
                          sx={{
                            px: { xs: 1.75, sm: 2.25 },
                            py: 1.6,
                            borderTop: fIdx > 0 ? '1px solid #EAEEF5' : 'none',
                          }}
                        >
                          {/* Fabric Name + Main/Other + Set Main Action */}
                          <Stack
                            direction="row"
                            spacing={1}
                            sx={{
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              rowGap: 0.6,
                              mb: 1.1,
                            }}
                          >
                            <Stack direction="row" spacing={0.85} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.4 }}>
                              <Typography sx={{ fontWeight: 800, fontSize: '0.94rem', color: '#172033' }}>
                                {fg.fabric_type}
                              </Typography>
                              <StatusPill
                                label={isMain ? 'Main Fabric' : 'Other'}
                                tone={isMain ? 'green' : 'neutral'}
                              />
                            </Stack>

                            {canManagePrograms && !isMain && (
                              <Tooltip title={`Sets "${fg.fabric_type}" as the shared Main Fabric for all Colors of Design ${program.program_code}`}>
                                <Button
                                  size="small"
                                  variant="text"
                                  onClick={() => handleSetMainFabric(fg.fabric_type)}
                                  sx={{
                                    minHeight: 30,
                                    px: 1,
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    color: '#168C83',
                                    textTransform: 'none',
                                    borderRadius: '8px',
                                    '&:hover': { backgroundColor: '#EDF8F7' },
                                  }}
                                >
                                  Set as Main
                                </Button>
                              </Tooltip>
                            )}
                          </Stack>

                          {/* Prominent Roll Count / Total Received / Available Row */}
                          <Box
                            sx={{
                              display: 'grid',
                              gridTemplateColumns: '0.7fr 1.15fr 1.15fr',
                              gap: 1.25,
                              mb: 1.25,
                            }}
                          >
                            <Box>
                              <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: '0.7rem' }}>
                                Rolls
                              </Typography>
                              <Typography sx={{ fontSize: { xs: '0.98rem', sm: '1.06rem' }, fontWeight: 800, color: '#172033', fontVariantNumeric: 'tabular-nums' }}>
                                {fg.roll_count}
                              </Typography>
                            </Box>
                            <Box>
                              <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: '0.7rem' }}>
                                Total Received
                              </Typography>
                              <Typography sx={{ fontSize: { xs: '0.98rem', sm: '1.06rem' }, fontWeight: 800, color: '#3346A8', fontVariantNumeric: 'tabular-nums' }}>
                                {formatMeters(fg.total_meters)}
                              </Typography>
                            </Box>
                            <Box>
                              <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontWeight: 600, fontSize: '0.7rem' }}>
                                Available
                              </Typography>
                              <Typography
                                sx={{
                                  fontSize: { xs: '0.98rem', sm: '1.06rem' },
                                  fontWeight: 800,
                                  color: availM > 0 ? '#15966A' : '#64748B',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {formatMeters(availM)}
                              </Typography>
                            </Box>
                          </Box>

                          {/* Collapsible Roll Details */}
                          <Box
                            component="button"
                            type="button"
                            onClick={() => toggleRolls(rollKey)}
                            aria-expanded={rollsOpen}
                            sx={{
                              width: '100%',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              px: 1.35,
                              py: 0.9,
                              minHeight: 40,
                              borderRadius: '10px',
                              border: 'none',
                              backgroundColor: rollsOpen ? '#EEF1FB' : '#F5F7FB',
                              color: rollsOpen ? '#27378B' : '#334155',
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              transition: 'background-color 140ms ease',
                              '&:hover': { backgroundColor: '#EEF1FB' },
                            }}
                          >
                            <span>
                              {rollsOpen
                                ? `Hide Roll Details (${fg.roll_count})`
                                : `View Roll Details (${fg.roll_count})`}
                            </span>
                            <ExpandMoreOutlinedIcon
                              sx={{
                                fontSize: 19,
                                transition: 'transform 180ms ease',
                                transform: rollsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                              }}
                            />
                          </Box>

                          <Collapse in={rollsOpen} timeout="auto" unmountOnExit>
                            <Box sx={{ mt: 0.85, px: 0.5 }}>
                              {fg.rolls.map((r, ri) => (
                                <Stack
                                  key={r.id || `${rollKey}-${ri}`}
                                  direction="row"
                                  sx={{
                                    py: 0.75,
                                    px: 1,
                                    borderBottom: ri < fg.rolls.length - 1 ? '1px solid #EAEEF5' : 'none',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Typography variant="body2" sx={{ color: '#475569', fontWeight: 600, fontSize: '0.82rem' }}>
                                    Roll {ri + 1}:
                                  </Typography>
                                  <Typography
                                    variant="body2"
                                    sx={{ color: '#172033', fontWeight: 800, fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    {formatMeters(r.meter_qty)}
                                  </Typography>
                                </Stack>
                              ))}

                              {fg.sources.length > 0 && (
                                <Stack spacing={0.35} sx={{ mt: 0.85, pt: 0.85, px: 1, borderTop: '1px dashed #CBD5E1' }}>
                                  {fg.sources.map((src) => (
                                    <Typography key={src.key} variant="caption" sx={{ color: '#64748B', fontSize: '0.73rem' }}>
                                      Bill {src.bill_number} · {src.supplier_name} · {formatDisplayDate(src.receipt_date)}
                                    </Typography>
                                  ))}
                                </Stack>
                              )}
                            </Box>
                          </Collapse>
                        </Box>
                      );
                    })}
                  </Box>
                )}

                {/* 5. NECK & DUPATTA — Two Clearly Separated Issue Sections */}
                {canViewGodown && (
                  <Box sx={{ borderTop: '1px solid #E4E8F0', backgroundColor: '#FAFBFE' }}>
                    <Box
                      sx={{
                        px: { xs: 1.75, sm: 2.25 },
                        py: 0.8,
                        borderBottom: '1px solid #EAEEF5',
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 700,
                          fontSize: '0.68rem',
                          letterSpacing: '0.05em',
                          textTransform: 'uppercase',
                          color: '#64748B',
                        }}
                      >
                        Neck &amp; Dupatta Issues
                      </Typography>
                    </Box>

                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
                      }}
                    >
                      {/* NECK SECTION */}
                      <Box
                        sx={{
                          p: { xs: 1.75, sm: 2 },
                          borderRight: { xs: 'none', sm: '1px solid #EAEEF5' },
                          borderBottom: { xs: '1px solid #EAEEF5', sm: 'none' },
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 1.25,
                        }}
                      >
                        <Box>
                          <Stack
                            direction="row"
                            sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.4 }}
                          >
                            <Stack direction="row" spacing={0.85} sx={{ alignItems: 'center' }}>
                              <Box sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: '#3346A8' }} />
                              <Typography sx={{ fontWeight: 800, fontSize: '0.94rem', color: '#172033' }}>
                                Neck
                              </Typography>
                            </Stack>
                            <StatusPill
                              label={issueLog.neck_total_issued_m > 0 ? 'Issued' : 'Not Issued'}
                              tone={issueLog.neck_total_issued_m > 0 ? 'blue' : 'neutral'}
                            />
                          </Stack>

                          <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mb: 1.1, fontSize: '0.74rem' }}>
                            Destination: <strong style={{ color: '#334155' }}>{neckDestSummary}</strong>
                          </Typography>

                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.9 }}>
                            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600, fontSize: '0.74rem' }}>
                              Total Issued
                            </Typography>
                            <Typography
                              sx={{
                                fontSize: '1.08rem',
                                fontWeight: 800,
                                color: issueLog.neck_total_issued_m > 0 ? '#3346A8' : '#64748B',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {issueLog.neck_total_issued_m > 0 ? formatMeters(issueLog.neck_total_issued_m) : '0 / No Issue'}
                            </Typography>
                          </Stack>

                          {issueLog.neck_entries.length === 0 ? (
                            <Typography variant="caption" sx={{ color: '#94A3B8', display: 'block', fontSize: '0.75rem' }}>
                              No issue history yet.
                            </Typography>
                          ) : (
                            <Box sx={{ borderTop: '1px solid #EAEEF5', pt: 0.5 }}>
                              {issueLog.neck_entries.map((ev, ei) => {
                                const dest = formatDestinationLabel(ev.destination);
                                return (
                                  <Stack
                                    key={ev.id}
                                    direction="row"
                                    sx={{
                                      py: 0.65,
                                      borderBottom: ei < issueLog.neck_entries.length - 1 ? '1px solid #EAEEF5' : 'none',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 1,
                                    }}
                                  >
                                    <Box sx={{ minWidth: 0 }}>
                                      <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.76rem' }}>
                                        {formatDisplayDate(ev.issue_date)}
                                      </Typography>
                                      {dest && (
                                        <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.72rem', ml: 0.75 }}>
                                          · {dest}
                                        </Typography>
                                      )}
                                    </Box>
                                    <Typography
                                      variant="caption"
                                      sx={{ color: '#172033', fontWeight: 800, fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                                    >
                                      {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Stack>
                                );
                              })}
                            </Box>
                          )}
                        </Box>

                        {canManagePrograms && (
                          <Box>
                            <Button
                              size="small"
                              variant="contained"
                              fullWidth
                              startIcon={<OutboundOutlinedIcon sx={{ fontSize: 17 }} />}
                              disabled={!canIssueMain}
                              onClick={() => setIssueDialog({ color: c, component: 'NECK' })}
                              sx={{
                                minHeight: 40,
                                borderRadius: '10px',
                                fontWeight: 700,
                                textTransform: 'none',
                                boxShadow: 'none',
                                backgroundColor: '#3346A8',
                                '&:hover': { boxShadow: 'none', backgroundColor: '#27378B' },
                                '&.Mui-disabled': { backgroundColor: '#E8ECF4', color: '#8C97AB' },
                              }}
                            >
                              Issue Neck
                            </Button>
                            {!canIssueMain && issueDisabledReason && (
                              <Stack direction="row" spacing={0.5} sx={{ mt: 0.65, alignItems: 'flex-start' }}>
                                <InfoOutlinedIcon sx={{ fontSize: 14, color: '#94A3B8', mt: 0.15, flexShrink: 0 }} />
                                <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.71rem', lineHeight: 1.3 }}>
                                  {issueDisabledReason}
                                </Typography>
                              </Stack>
                            )}
                          </Box>
                        )}
                      </Box>

                      {/* DUPATTA SECTION */}
                      <Box
                        sx={{
                          p: { xs: 1.75, sm: 2 },
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 1.25,
                        }}
                      >
                        <Box>
                          <Stack
                            direction="row"
                            sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.4 }}
                          >
                            <Stack direction="row" spacing={0.85} sx={{ alignItems: 'center' }}>
                              <Box sx={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: '#168C83' }} />
                              <Typography sx={{ fontWeight: 800, fontSize: '0.94rem', color: '#172033' }}>
                                Dupatta
                              </Typography>
                            </Stack>
                            <StatusPill
                              label={issueLog.dupatta_total_issued_m > 0 ? 'Issued' : 'Not Issued'}
                              tone={issueLog.dupatta_total_issued_m > 0 ? 'teal' : 'neutral'}
                            />
                          </Stack>

                          <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mb: 1.1, fontSize: '0.74rem' }}>
                            Destination: <strong style={{ color: '#334155' }}>{dupattaDestSummary}</strong>
                          </Typography>

                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.9 }}>
                            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600, fontSize: '0.74rem' }}>
                              Total Issued
                            </Typography>
                            <Typography
                              sx={{
                                fontSize: '1.08rem',
                                fontWeight: 800,
                                color: issueLog.dupatta_total_issued_m > 0 ? '#168C83' : '#64748B',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {issueLog.dupatta_total_issued_m > 0 ? formatMeters(issueLog.dupatta_total_issued_m) : '0 / No Issue'}
                            </Typography>
                          </Stack>

                          {issueLog.dupatta_entries.length === 0 ? (
                            <Typography variant="caption" sx={{ color: '#94A3B8', display: 'block', fontSize: '0.75rem' }}>
                              No issue history yet.
                            </Typography>
                          ) : (
                            <Box sx={{ borderTop: '1px solid #EAEEF5', pt: 0.5 }}>
                              {issueLog.dupatta_entries.map((ev, ei) => {
                                const dest = formatDestinationLabel(ev.destination);
                                return (
                                  <Stack
                                    key={ev.id}
                                    direction="row"
                                    sx={{
                                      py: 0.65,
                                      borderBottom: ei < issueLog.dupatta_entries.length - 1 ? '1px solid #EAEEF5' : 'none',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      gap: 1,
                                    }}
                                  >
                                    <Box sx={{ minWidth: 0 }}>
                                      <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.76rem' }}>
                                        {formatDisplayDate(ev.issue_date)}
                                      </Typography>
                                      {dest && (
                                        <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.72rem', ml: 0.75 }}>
                                          · {dest}
                                        </Typography>
                                      )}
                                    </Box>
                                    <Typography
                                      variant="caption"
                                      sx={{ color: '#172033', fontWeight: 800, fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                                    >
                                      {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Stack>
                                );
                              })}
                            </Box>
                          )}
                        </Box>

                        {canManagePrograms && (
                          <Box>
                            <Button
                              size="small"
                              variant="contained"
                              fullWidth
                              startIcon={<OutboundOutlinedIcon sx={{ fontSize: 17 }} />}
                              disabled={!canIssueMain}
                              onClick={() => setIssueDialog({ color: c, component: 'DUPATTA' })}
                              sx={{
                                minHeight: 40,
                                borderRadius: '10px',
                                fontWeight: 700,
                                textTransform: 'none',
                                boxShadow: 'none',
                                backgroundColor: '#168C83',
                                '&:hover': { boxShadow: 'none', backgroundColor: '#117069' },
                                '&.Mui-disabled': { backgroundColor: '#E8ECF4', color: '#8C97AB' },
                              }}
                            >
                              Issue Dupatta
                            </Button>
                            {!canIssueMain && issueDisabledReason && (
                              <Stack direction="row" spacing={0.5} sx={{ mt: 0.65, alignItems: 'flex-start' }}>
                                <InfoOutlinedIcon sx={{ fontSize: 14, color: '#94A3B8', mt: 0.15, flexShrink: 0 }} />
                                <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.71rem', lineHeight: 1.3 }}>
                                  {issueDisabledReason}
                                </Typography>
                              </Stack>
                            )}
                          </Box>
                        )}
                      </Box>
                    </Box>
                  </Box>
                )}
              </Box>
            );
          })}
        </Stack>
      )}

      {/* Preserve any Assigned receipts missing a Color link */}
      {hierarchy.unlinked_receipts.length > 0 && (
        <Box sx={{ ...surfaceSx, mb: 2, p: { xs: 1.75, sm: 2 } }}>
          <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', mb: 1 }}>
            Other Assigned Fabric Receipts ({hierarchy.unlinked_receipts.length})
          </Typography>
          <Stack divider={<Box sx={{ borderBottom: '1px solid #EAEEF5' }} />}>
            {hierarchy.unlinked_receipts.map((r) => (
              <Stack
                key={r.id}
                direction="row"
                sx={{ py: 0.75, justifyContent: 'space-between', alignItems: 'center', gap: 1 }}
              >
                <Typography variant="caption" sx={{ color: '#475569', fontSize: '0.76rem' }}>
                  {r.color_name} · {r.fabric_type} · Bill {r.bill_number} · {r.supplier_name} · {formatDisplayDate(r.receipt_date)}
                </Typography>
                <Typography variant="caption" sx={{ color: '#172033', fontWeight: 700, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                  {formatMeters(r.meter_qty)}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Box>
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
        <DialogTitle sx={{ pb: 1, fontWeight: 800, color: '#172033' }}>
          Send Design {program.program_code} to Cutting?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will mark Design <strong>{program.program_code}</strong> as <strong>Sent to Cutting</strong>.
            You can still issue Neck and Dupatta material afterwards.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button color="inherit" onClick={() => setConfirmCuttingOpen(false)} disabled={sendingCutting} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            startIcon={<ContentCutOutlinedIcon fontSize="small" />}
            onClick={handleConfirmSendToCutting}
            disabled={sendingCutting}
            sx={{
              textTransform: 'none',
              fontWeight: 700,
              boxShadow: 'none',
              backgroundColor: '#3346A8',
              '&:hover': { boxShadow: 'none', backgroundColor: '#27378B' },
            }}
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
