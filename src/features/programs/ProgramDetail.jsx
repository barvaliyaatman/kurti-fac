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
  Grid,
  Stack,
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
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
import StraightenOutlinedIcon from '@mui/icons-material/StraightenOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultCuttingService, { getCuttingDispatchLabel } from '../../services/cuttingService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService, { buildDesignDetailColorHierarchy } from '../../services/programService.js';
import { buildDesignColorIssueLogs } from '../../services/workflowSummaryService.js';
import ComponentIssueDialog from '../neck-dupatta/ComponentIssueDialog.jsx';
import DeleteDesignDialog from './DeleteDesignDialog.jsx';
import ProgramColorManager from './ProgramColorManager.jsx';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

// Soft, low-saturation ERP color accents cycled subtly per Color card header.
const COLOR_HEADER_ACCENTS = [
  { bg: '#eff6ff', border: '#bfdbfe', bar: '#2563eb', text: '#1e40af' }, // soft blue
  { bg: '#f5f3ff', border: '#ddd6fe', bar: '#7c3aed', text: '#5b21b6' }, // soft lavender
  { bg: '#f0fdf4', border: '#bbf7d0', bar: '#16a34a', text: '#166534' }, // soft green
  { bg: '#fdf2f8', border: '#fbcfe8', bar: '#db2777', text: '#9d174d' }, // soft rose
  { bg: '#fffbeb', border: '#fde68a', bar: '#d97706', text: '#92400e' }, // soft amber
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

function SummaryInfoTile({ icon, label, value, valueColor = 'text.primary' }) {
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: '10px',
        backgroundColor: '#f8fafc',
        border: '1px solid #e2e8f0',
        height: '100%',
      }}
    >
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary', mb: 0.5 }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 600, lineHeight: 1.15 }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" sx={{ fontWeight: 700, color: valueColor, wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  );
}

/**
 * Full Design Detail Page — Modern Textile ERP Card View:
 *  - Design Summary Card (Design No., Party, Date, Length Type, Total PCS, Total Colors, Cutting Status)
 *  - Color-wise Cards (subtle header accents, Color No., Color Name, Size Combination, PCS)
 *  - Compact Fabric Stock Cards (blue Total Received, green Available, Main/Other badge, Mark as Main)
 *  - Collapsible Roll Details (hidden by default: "View Roll Details (N)")
 *  - Separate Neck & Dupatta Issue-Only Cards (NO returned meters, return dates, or return history)
 *  - Compact Bottom Design Summary (Total Colors, Total Fabric Types, Total Received Fabric Meters)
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

  const mainFabricByColorId = useMemo(() => {
    const map = new Map();
    for (const c of programColors || []) {
      if (c?.id && typeof c.main_fabric_type === 'string' && c.main_fabric_type.trim()) {
        map.set(c.id, c.main_fabric_type.trim());
      }
    }
    for (const g of godownRows || []) {
      if (g?.program_color_id && !map.has(g.program_color_id) && g.main_fabric_type) {
        map.set(g.program_color_id, g.main_fabric_type);
      }
    }
    return map;
  }, [programColors, godownRows]);

  const handleSetMainFabric = async (colorId, fabricType) => {
    if (!canManagePrograms || !program?.id || !fabricType) return;
    setActionError('');
    setFeedback('');
    const res = await colorService.setColorMainFabric({
      programId: program.id,
      programColorId: colorId,
      mainFabricType: fabricType,
    });
    if (!res.success) {
      setActionError(res.error || 'Unable to set Main Fabric.');
      return;
    }
    setFeedback(`Main Fabric set to "${fabricType}". Only "${fabricType}" can be used for Neck / Dupatta issue.`);
    await loadDetail();
    onDataChanged?.();
  };

  const issueLogsByColor = useMemo(
    () => buildDesignColorIssueLogs({ programId, issues }),
    [programId, issues]
  );

  const isSentToCutting = Boolean(cuttingInfo?.is_sent || cuttingInfo?.cutting_status === 'SENT');

  const handleSendToCutting = async () => {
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
      setFeedback(`Design ${program.program_code} marked Sent to Cutting. Neck and Dupatta issue/return remain available.`);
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

  // Bottom Design Summary derived strictly from existing hierarchy (no double-counting).
  const bottomSummary = useMemo(() => {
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

    return {
      totalColors: hierarchy.total_colors,
      totalFabricTypes: distinctFabricKeys.size,
      totalReceivedMeters: Number(totalReceivedMeters.toFixed(3)),
    };
  }, [hierarchy]);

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
              {error || 'Design not found.'}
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

  return (
    <Box
      sx={{
        maxWidth: 1080,
        mx: 'auto',
        pb: { xs: 16, md: 8 },
        overflowX: 'hidden',
      }}
    >
      {/* Top Action Bar */}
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
            borderColor: 'divider',
            backgroundColor: 'background.paper',
            minHeight: 38,
            alignSelf: { xs: 'flex-start', sm: 'auto' },
          }}
        >
          Back to Design Register
        </Button>

        {canManagePrograms && (
          <Stack
            direction="row"
            spacing={1}
            sx={{ flexWrap: 'wrap', rowGap: 1 }}
          >
            <Button
              size="small"
              variant="contained"
              color={isSentToCutting ? 'success' : 'primary'}
              startIcon={
                isSentToCutting
                  ? <CheckCircleOutlineOutlinedIcon fontSize="small" />
                  : <ContentCutOutlinedIcon fontSize="small" />
              }
              disabled={isSentToCutting || sendingCutting}
              onClick={handleSendToCutting}
              sx={{
                minHeight: 38,
                backgroundColor: isSentToCutting ? '#16a34a' : '#7c3aed',
                '&:hover': {
                  backgroundColor: isSentToCutting ? '#15803d' : '#6d28d9',
                },
                '&.Mui-disabled': isSentToCutting
                  ? { backgroundColor: '#dcfce7', color: '#166534' }
                  : undefined,
              }}
            >
              {isSentToCutting ? 'Sent to Cutting' : sendingCutting ? 'Sending...' : 'Send to Cutting'}
            </Button>

            {showCrossPageShortcuts && typeof onAddFabric === 'function' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<Inventory2OutlinedIcon fontSize="small" />}
                onClick={() => onAddFabric(program.id)}
                sx={{ minHeight: 38, backgroundColor: 'background.paper' }}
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
                sx={{ minHeight: 38, backgroundColor: 'background.paper' }}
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
              sx={{ minHeight: 38, backgroundColor: 'background.paper' }}
            >
              Delete
            </Button>
          </Stack>
        )}
      </Stack>

      {feedback && (
        <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 2, borderRadius: '10px' }}>
          {feedback}
        </Alert>
      )}
      {actionError && (
        <Alert severity="error" role="alert" onClose={() => setActionError('')} sx={{ mb: 2, borderRadius: '10px' }}>
          {actionError}
        </Alert>
      )}

      {/* 1. DESIGN SUMMARY CARD */}
      <Card
        sx={{
          mb: 3,
          overflow: 'hidden',
          borderColor: '#dbeafe',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
        }}
      >
        <Box
          sx={{
            px: { xs: 2.5, sm: 3.5 },
            py: 2.5,
            backgroundColor: '#eff6ff',
            borderBottom: '1px solid #dbeafe',
          }}
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.25}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: '10px',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <CheckroomOutlinedIcon fontSize="small" />
              </Box>
              <Box>
                <Typography variant="caption" sx={{ color: '#1e40af', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Design Overview
                </Typography>
                <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.35rem', sm: '1.6rem' }, fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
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
                  backgroundColor: isSentToCutting ? '#dcfce7' : '#ffffff',
                  color: isSentToCutting ? '#166534' : '#475569',
                  border: '1px solid',
                  borderColor: isSentToCutting ? '#86efac' : '#cbd5e1',
                  fontWeight: 700,
                }}
              />
              {program.length_type && (
                <Chip
                  size="small"
                  label={lengthLabel}
                  sx={{
                    backgroundColor: '#f5f3ff',
                    color: '#5b21b6',
                    border: '1px solid #ddd6fe',
                    fontWeight: 700,
                  }}
                />
              )}
            </Stack>
          </Stack>
        </Box>

        <CardContent sx={{ p: { xs: 2.5, sm: 3.5 }, '&:last-child': { pb: { xs: 2.5, sm: 3.5 } } }}>
          <Grid container spacing={2}>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<PersonOutlineOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Party Name"
                value={program.party_name || '—'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<CalendarTodayOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Design Date"
                value={formatDisplayDate(program.program_date)}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<StraightenOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Length Type"
                value={lengthLabel}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<Inventory2OutlinedIcon sx={{ fontSize: 15 }} />}
                label="Total PCS"
                value={displayTotalPcs}
                valueColor="#1d4ed8"
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<ColorLensOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Total Colors"
                value={`${hierarchy.total_colors}`}
                valueColor="#5b21b6"
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <SummaryInfoTile
                icon={<ContentCutOutlinedIcon sx={{ fontSize: 15 }} />}
                label="Cutting Status"
                value={cuttingLabel}
                valueColor={isSentToCutting ? '#15803d' : 'text.primary'}
              />
            </Grid>
          </Grid>

          {program.notes && (
            <Box
              sx={{
                mt: 2,
                px: 2,
                py: 1.5,
                borderRadius: '8px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block' }}>
                Remarks
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.25 }}>
                {program.notes}
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* 2. COLOR-WISE CARD VIEW HEADER */}
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1.5 }}
      >
        <Box>
          <Typography variant="h4" component="h2" sx={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
            Color-wise Fabric Diary ({hierarchy.total_colors})
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Tap &quot;View Roll Details&quot; inside any fabric card to inspect individual roll meters.
          </Typography>
        </Box>

        {canManagePrograms && (
          <Button
            size="small"
            variant={showColorManager ? 'contained' : 'outlined'}
            color={showColorManager ? 'primary' : 'inherit'}
            startIcon={<SettingsOutlinedIcon fontSize="small" />}
            onClick={() => setShowColorManager((p) => !p)}
            sx={{ borderColor: 'divider', backgroundColor: showColorManager ? undefined : 'background.paper', minHeight: 36 }}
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
        <Stack spacing={2.5} sx={{ mb: 3 }}>
          {hierarchy.colors.map((c, idx) => {
            const accent = getColorAccent(c.color_name, idx);
            const mainLabel = mainFabricByColorId.get(c.id) || null;
            const mainKey = mainLabel ? mainLabel.toLowerCase() : null;
            const mainStock = mainKey
              ? godownRows.find(
                  (g) => g.program_color_id === c.id && (g.fabric_type_key || '').toLowerCase() === mainKey
                )
              : null;
            const mainAvailableMeters = mainStock
              ? Number(Number(mainStock.general_meters ?? mainStock.available_meters ?? 0).toFixed(3))
              : 0;
            const canIssueMain = Boolean(mainLabel) && mainAvailableMeters > 0;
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
                  borderColor: accent.border,
                  borderLeft: `4px solid ${accent.bar}`,
                  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
                }}
              >
                {/* Color Card Header */}
                <Box
                  sx={{
                    px: { xs: 2, sm: 3 },
                    py: 1.75,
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
                          width: 12,
                          height: 12,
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

                <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
                  {/* 3. FABRIC STOCK CARDS */}
                  {c.fabric_groups.length === 0 ? (
                    <Box
                      sx={{
                        p: 2.5,
                        borderRadius: '10px',
                        backgroundColor: '#f8fafc',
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
                                borderRadius: '10px',
                                border: '1px solid',
                                borderColor: isMain ? '#93c5fd' : '#e2e8f0',
                                backgroundColor: '#ffffff',
                                height: '100%',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 1.5,
                              }}
                            >
                              {/* Fabric Header + Main Fabric Badge + Action */}
                              <Stack
                                direction="row"
                                spacing={1}
                                sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', rowGap: 1 }}
                              >
                                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
                                  <Typography variant="body1" sx={{ fontWeight: 800, color: '#0f172a' }}>
                                    {fg.fabric_type}
                                  </Typography>
                                  <Chip
                                    size="small"
                                    icon={isMain ? <StarOutlinedIcon sx={{ fontSize: 14 }} /> : undefined}
                                    label={isMain ? 'Main Fabric' : 'Other Fabric'}
                                    sx={
                                      isMain
                                        ? {
                                            backgroundColor: '#dcfce7',
                                            color: '#166534',
                                            border: '1px solid #86efac',
                                            fontWeight: 700,
                                            '& .MuiChip-icon': { color: '#16a34a' },
                                          }
                                        : {
                                            backgroundColor: '#f1f5f9',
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
                                      backgroundColor: '#f8fafc',
                                      color: '#334155',
                                      border: '1px solid #e2e8f0',
                                      fontWeight: 600,
                                    }}
                                  />
                                </Stack>

                                {canManagePrograms && !isMain && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="success"
                                    onClick={() => handleSetMainFabric(c.id, fg.fabric_type)}
                                    sx={{ minHeight: 30, px: 1.5, textTransform: 'none', fontSize: '0.75rem' }}
                                  >
                                    Mark as Main
                                  </Button>
                                )}
                              </Stack>

                              {/* Received (Blue) & Available (Green) Stock Cards */}
                              <Grid container spacing={1.5}>
                                <Grid size={{ xs: 6 }}>
                                  <Box
                                    sx={{
                                      p: 1.5,
                                      borderRadius: '10px',
                                      backgroundColor: '#eff6ff',
                                      border: '1px solid #bfdbfe',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#1e40af', fontWeight: 700, display: 'block' }}>
                                      Total Received
                                    </Typography>
                                    <Typography
                                      variant="h4"
                                      sx={{
                                        fontSize: { xs: '1.05rem', sm: '1.15rem' },
                                        fontWeight: 800,
                                        color: '#1d4ed8',
                                        mt: 0.25,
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
                                      p: 1.5,
                                      borderRadius: '10px',
                                      backgroundColor: availM > 0 ? '#f0fdf4' : '#f8fafc',
                                      border: '1px solid',
                                      borderColor: availM > 0 ? '#bbf7d0' : '#e2e8f0',
                                    }}
                                  >
                                    <Typography
                                      variant="caption"
                                      sx={{ color: availM > 0 ? '#166534' : '#64748b', fontWeight: 700, display: 'block' }}
                                    >
                                      Current Available
                                    </Typography>
                                    <Typography
                                      variant="h4"
                                      sx={{
                                        fontSize: { xs: '1.05rem', sm: '1.15rem' },
                                        fontWeight: 800,
                                        color: availM > 0 ? '#15803d' : '#64748b',
                                        mt: 0.25,
                                        fontVariantNumeric: 'tabular-nums',
                                      }}
                                    >
                                      {formatMeters(availM)}
                                    </Typography>
                                  </Box>
                                </Grid>
                              </Grid>

                              {/* 4. COLLAPSIBLE ROLL DETAILS (Collapsed by default) */}
                              <Box>
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="inherit"
                                  endIcon={rollsOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                                  onClick={() => toggleRolls(rollKey)}
                                  aria-expanded={rollsOpen}
                                  sx={{
                                    borderColor: '#e2e8f0',
                                    backgroundColor: '#f8fafc',
                                    color: '#334155',
                                    minHeight: 34,
                                    width: '100%',
                                    justifyContent: 'space-between',
                                    px: 1.75,
                                  }}
                                >
                                  {rollsOpen
                                    ? `Hide Roll Details (${fg.roll_count})`
                                    : `View Roll Details (${fg.roll_count})`}
                                </Button>

                                <Collapse in={rollsOpen} timeout="auto" unmountOnExit>
                                  <Box
                                    sx={{
                                      mt: 1.25,
                                      p: 1.5,
                                      borderRadius: '8px',
                                      backgroundColor: '#f8fafc',
                                      border: '1px solid #e2e8f0',
                                    }}
                                  >
                                    <Grid container spacing={1}>
                                      {fg.rolls.map((r, ri) => (
                                        <Grid key={r.id || `${rollKey}-${ri}`} size={{ xs: 6, sm: 4 }}>
                                          <Box
                                            sx={{
                                              px: 1.25,
                                              py: 0.75,
                                              borderRadius: '6px',
                                              backgroundColor: '#ffffff',
                                              border: '1px solid #e2e8f0',
                                            }}
                                          >
                                            <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                              Roll {ri + 1}: <strong>{formatMeters(r.meter_qty)}</strong>
                                            </Typography>
                                          </Box>
                                        </Grid>
                                      ))}
                                    </Grid>

                                    {fg.sources.length > 0 && (
                                      <Stack spacing={0.25} sx={{ mt: 1.25, pt: 1, borderTop: '1px solid #e2e8f0' }}>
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

                  {/* 5. NECK & DUPATTA ISSUE-ONLY CARDS (Zero return fields!) */}
                  {canViewGodown && (
                    <Grid container spacing={2}>
                      {/* Neck Card */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 2,
                            borderRadius: '10px',
                            backgroundColor: '#f0f7ff',
                            border: '1px solid #bfdbfe',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 1.25,
                          }}
                        >
                          <Box>
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 1 }}>
                              <Typography variant="body2" sx={{ fontWeight: 800, color: '#1e40af' }}>
                                Neck
                              </Typography>
                              <Chip
                                size="small"
                                label="Embroidery / Khatli"
                                sx={{ backgroundColor: '#ffffff', color: '#1e40af', border: '1px solid #bfdbfe', fontSize: '0.7rem', height: 22 }}
                              />
                            </Stack>

                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums', mb: 0.75 }}>
                              Total Issued: {issueLog.neck_total_issued_m > 0 ? formatMeters(issueLog.neck_total_issued_m) : '0 / No Issue'}
                            </Typography>

                            {issueLog.neck_entries.length === 0 ? (
                              <Typography variant="caption" color="text.secondary">
                                No issue recorded yet.
                              </Typography>
                            ) : (
                              <Stack spacing={0.5}>
                                {issueLog.neck_entries.map((ev) => (
                                  <Box
                                    key={ev.id}
                                    sx={{
                                      px: 1.25,
                                      py: 0.5,
                                      borderRadius: '6px',
                                      backgroundColor: '#ffffff',
                                      border: '1px solid #dbeafe',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                      {formatDisplayDate(ev.issue_date)} — {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Box>
                                ))}
                              </Stack>
                            )}
                          </Box>

                          {canManagePrograms && (
                            <Button
                              size="small"
                              variant="contained"
                              fullWidth
                              startIcon={<OutboundOutlinedIcon fontSize="small" />}
                              disabled={!canIssueMain}
                              onClick={() => setIssueDialog({ color: c, component: 'NECK' })}
                              sx={{
                                minHeight: 38,
                                backgroundColor: '#2563eb',
                                '&:hover': { backgroundColor: '#1d4ed8' },
                              }}
                            >
                              Issue Neck
                            </Button>
                          )}
                        </Box>
                      </Grid>

                      {/* Dupatta Card */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 2,
                            borderRadius: '10px',
                            backgroundColor: '#f5f3ff',
                            border: '1px solid #ddd6fe',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: 1.25,
                          }}
                        >
                          <Box>
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 1 }}>
                              <Typography variant="body2" sx={{ fontWeight: 800, color: '#5b21b6' }}>
                                Dupatta
                              </Typography>
                              <Chip
                                size="small"
                                label="Embroidery Only"
                                sx={{ backgroundColor: '#ffffff', color: '#5b21b6', border: '1px solid #ddd6fe', fontSize: '0.7rem', height: 22 }}
                              />
                            </Stack>

                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums', mb: 0.75 }}>
                              Total Issued: {issueLog.dupatta_total_issued_m > 0 ? formatMeters(issueLog.dupatta_total_issued_m) : '0 / No Issue'}
                            </Typography>

                            {issueLog.dupatta_entries.length === 0 ? (
                              <Typography variant="caption" color="text.secondary">
                                No issue recorded yet.
                              </Typography>
                            ) : (
                              <Stack spacing={0.5}>
                                {issueLog.dupatta_entries.map((ev) => (
                                  <Box
                                    key={ev.id}
                                    sx={{
                                      px: 1.25,
                                      py: 0.5,
                                      borderRadius: '6px',
                                      backgroundColor: '#ffffff',
                                      border: '1px solid #ede9fe',
                                    }}
                                  >
                                    <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                      {formatDisplayDate(ev.issue_date)} — {formatMeters(ev.meter_qty)}
                                    </Typography>
                                  </Box>
                                ))}
                              </Stack>
                            )}
                          </Box>

                          {canManagePrograms && (
                            <Button
                              size="small"
                              variant="contained"
                              fullWidth
                              startIcon={<OutboundOutlinedIcon fontSize="small" />}
                              disabled={!canIssueMain}
                              onClick={() => setIssueDialog({ color: c, component: 'DUPATTA' })}
                              sx={{
                                minHeight: 38,
                                backgroundColor: '#7c3aed',
                                '&:hover': { backgroundColor: '#6d28d9' },
                              }}
                            >
                              Issue Dupatta
                            </Button>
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

      {/* 6. COMPACT BOTTOM DESIGN SUMMARY */}
      <Card
        sx={{
          mb: 3,
          backgroundColor: '#f8fafc',
          borderColor: '#cbd5e1',
        }}
      >
        <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
          <Typography
            variant="caption"
            sx={{ fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', mb: 1.5 }}
          >
            Design Summary
          </Typography>
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 4 }}>
              <Box sx={{ p: 1.5, borderRadius: '10px', backgroundColor: '#f5f3ff', border: '1px solid #ddd6fe', textAlign: 'center' }}>
                <Typography variant="caption" sx={{ color: '#5b21b6', fontWeight: 700, display: 'block' }}>
                  Total Colors
                </Typography>
                <Typography variant="h4" sx={{ fontWeight: 800, color: '#5b21b6', mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                  {bottomSummary.totalColors}
                </Typography>
              </Box>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Box sx={{ p: 1.5, borderRadius: '10px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', textAlign: 'center' }}>
                <Typography variant="caption" sx={{ color: '#166534', fontWeight: 700, display: 'block' }}>
                  Fabric Types
                </Typography>
                <Typography variant="h4" sx={{ fontWeight: 800, color: '#15803d', mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
                  {bottomSummary.totalFabricTypes}
                </Typography>
              </Box>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Box sx={{ p: 1.5, borderRadius: '10px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', textAlign: 'center' }}>
                <Typography variant="caption" sx={{ color: '#1e40af', fontWeight: 700, display: 'block' }}>
                  Total Received
                </Typography>
                <Typography
                  variant="h4"
                  sx={{
                    fontSize: { xs: '0.95rem', sm: '1.125rem' },
                    fontWeight: 800,
                    color: '#1d4ed8',
                    mt: 0.25,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {formatMeters(bottomSummary.totalReceivedMeters)}
                </Typography>
              </Box>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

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

      <ComponentIssueDialog
        open={Boolean(issueDialog)}
        program={program}
        color={issueDialog?.color}
        component={issueDialog?.component}
        mainFabricType={issueDialog?.color ? mainFabricByColorId.get(issueDialog.color.id) : null}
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
