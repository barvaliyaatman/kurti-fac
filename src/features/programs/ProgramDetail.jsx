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
  Divider,
  Grid,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultCuttingService, { getCuttingDispatchLabel } from '../../services/cuttingService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService, { buildDesignDetailColorHierarchy } from '../../services/programService.js';
import { buildDesignColorComponentStats } from '../../services/workflowSummaryService.js';
import ComponentIssueDialog from '../neck-dupatta/ComponentIssueDialog.jsx';
import DeleteDesignDialog from './DeleteDesignDialog.jsx';
import ProgramColorManager from './ProgramColorManager.jsx';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

function formatColorHeading(c) {
  const no = c?.color_no ? `#${c.color_no} ` : '';
  return `${no}${c?.color_name || '—'}`;
}

function MetaItem({ label, value, tone = 'text.primary' }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 700, color: tone, mt: 0.25 }}>
        {value}
      </Typography>
    </Box>
  );
}

/**
 * Dedicated Design Detail Page:
 *   Design List -> Design Detail -> Color (expandable) -> Fabric Type -> Compact Rolls
 *
 * - Displays saved `color_pcs` directly (never derived from size combinations).
 * - Total PCS sums entered Color PCS only (never invents missing PCS).
 * - Groups fabric receipts by Fabric Type, keeping Bills & Suppliers traceable
 *   without physical Roll Numbers.
 * - Preserves ADMIN / OWNER / CUTTING_MASTER permissions and existing Color/Edit/Delete workflows.
 */
export default function ProgramDetail({
  role = null,
  canManagePrograms = false,
  programId,
  onBack,
  onEdit,
  onAddFabric,
  onOpenIssueMaterial,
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
  const [expandedColors, setExpandedColors] = useState(() => new Set());
  const [showColorManager, setShowColorManager] = useState(false);
  const [colorRefreshKey, setColorRefreshKey] = useState(0);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [issueDialog, setIssueDialog] = useState(null); // { color, component }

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

  const componentStatsByColor = useMemo(
    () => buildDesignColorComponentStats({ programId, godownRows, issues }),
    [programId, godownRows, issues]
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

  // Expand the first Color automatically on load for fast scanning (without crowding all colors).
  useEffect(() => {
    if (hierarchy.colors.length > 0 && expandedColors.size === 0) {
      setExpandedColors(new Set([hierarchy.colors[0].id]));
    }
  }, [hierarchy.colors.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleColor = (colorId) => {
    setExpandedColors((prev) => {
      const next = new Set(prev);
      if (next.has(colorId)) next.delete(colorId);
      else next.add(colorId);
      return next;
    });
  };

  if (loading) {
    return (
      <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
        <CircularProgress size={28} />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          Loading Design details...
        </Typography>
      </Box>
    );
  }

  if (error || !program) {
    return (
      <Box sx={{ maxWidth: 640, mx: 'auto', py: 4 }}>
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
              Back to Designs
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

  const sizeComboText =
    hierarchy.size_combinations.length > 0 ? hierarchy.size_combinations.join(', ') : '—';

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto', pb: 12 }}>
      {/* Top Action Bar */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
          onClick={onBack}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Back to Designs
        </Button>

        {canManagePrograms && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            <Button
              size="small"
              variant="contained"
              color={isSentToCutting ? 'success' : 'secondary'}
              startIcon={<ContentCutOutlinedIcon fontSize="small" />}
              disabled={isSentToCutting || sendingCutting}
              onClick={handleSendToCutting}
              sx={{ minHeight: 36 }}
            >
              {isSentToCutting ? 'Sent to Cutting' : sendingCutting ? 'Sending...' : 'Send to Cutting'}
            </Button>
            {showCrossPageShortcuts && typeof onAddFabric === 'function' && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<Inventory2OutlinedIcon fontSize="small" />}
                onClick={() => onAddFabric(program.id)}
                sx={{ minHeight: 36 }}
              >
                Fabric Entry
              </Button>
            )}
            {typeof onEdit === 'function' && (
              <Button
                size="small"
                variant="contained"
                startIcon={<EditOutlinedIcon fontSize="small" />}
                onClick={() => onEdit(program.id)}
                sx={{ minHeight: 36 }}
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
              sx={{ minHeight: 36 }}
            >
              Delete
            </Button>
          </Stack>
        )}
      </Stack>

      {/* Design Header Summary Card */}
      {feedback && (
        <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {feedback}
        </Alert>
      )}
      {actionError && (
        <Alert severity="error" role="alert" onClose={() => setActionError('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {actionError}
        </Alert>
      )}
      <Card variant="outlined" sx={{ mb: 3 }}>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
            <Typography variant="h3" component="h1">
              Design {program.program_code}
            </Typography>
            <Chip
              size="small"
              label={getCuttingDispatchLabel(cuttingInfo?.cutting_status)}
              color={isSentToCutting ? 'secondary' : 'default'}
              variant={isSentToCutting ? 'filled' : 'outlined'}
            />
            {program.length_type && (
              <Chip
                size="small"
                label={program.length_type === 'SHORT' ? 'Short' : 'Long'}
                color="info"
                variant="outlined"
              />
            )}
          </Stack>

          <Grid container spacing={2}>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Party Name" value={program.party_name || '—'} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Design Date" value={formatDisplayDate(program.program_date)} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem
                label="Length Type"
                value={program.length_type ? (program.length_type === 'SHORT' ? 'Short' : 'Long') : '—'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Total Colors" value={`${hierarchy.total_colors}`} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Total PCS" value={displayTotalPcs} tone="primary.main" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Size Combos" value={sizeComboText} />
            </Grid>
            {program.notes && (
              <Grid size={{ xs: 12 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  Remarks
                </Typography>
                <Typography variant="body2">{program.notes}</Typography>
              </Grid>
            )}
          </Grid>
        </CardContent>
      </Card>

      {/* Color-wise Expandable Sections: Color -> Fabric Type -> Compact Rolls */}
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}
      >
        <Typography variant="h4" component="h2" sx={{ fontSize: '1.05rem', fontWeight: 700 }}>
          Colors &amp; Fabric Details ({hierarchy.total_colors})
        </Typography>

        {canManagePrograms && (
          <Button
            size="small"
            variant={showColorManager ? 'contained' : 'outlined'}
            color={showColorManager ? 'primary' : 'inherit'}
            startIcon={<SettingsOutlinedIcon fontSize="small" />}
            onClick={() => setShowColorManager((p) => !p)}
            sx={{ borderColor: 'divider', minHeight: 32 }}
          >
            {showColorManager ? 'Hide Color Manager' : 'Manage Colors'}
          </Button>
        )}
      </Stack>

      {hierarchy.colors.length === 0 ? (
        <Card variant="outlined" sx={{ mb: 3 }}>
          <CardContent sx={{ py: 5, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No Colors added to Design <strong>{program.program_code}</strong> yet.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          {hierarchy.colors.map((c) => {
            const isOpen = expandedColors.has(c.id);
            const g = c.godown;

            return (
              <Card
                key={c.id}
                variant="outlined"
                sx={{
                  overflow: 'hidden',
                  borderLeft: '3px solid',
                  borderLeftColor: c.has_godown_stock ? 'success.main' : 'divider',
                }}
              >
                <CardContent
                  onClick={() => toggleColor(c.id)}
                  sx={{ p: { xs: 1.75, sm: 2.25 }, '&:last-child': { pb: { xs: 1.75, sm: 2.25 } }, cursor: 'pointer' }}
                >
                  <Stack
                    direction={{ xs: 'column', md: 'row' }}
                    spacing={1.25}
                    sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', md: 'center' } }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
                      <IconButton
                        size="small"
                        aria-label={isOpen ? 'Collapse Color details' : 'Expand Color details'}
                        sx={{ p: 0.25, mt: 0.125 }}
                      >
                        {isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                      </IconButton>
                      <Box sx={{ minWidth: 0 }}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                          <Typography variant="body1" sx={{ fontWeight: 700 }}>
                            {formatColorHeading(c)}
                          </Typography>
                          {c.color_pcs !== null && (
                            <Typography variant="body2" sx={{ fontWeight: 700, color: 'primary.main' }}>
                              — {c.color_pcs} PCS
                            </Typography>
                          )}
                          {c.size_combination_label && (
                            <Chip
                              size="small"
                              variant="outlined"
                              color="info"
                              label={c.size_combination_label}
                            />
                          )}
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                          {c.total_fabric_types} Fabric Type(s) · {c.total_rolls} Roll(s) · {formatMeters(c.total_meters)} received
                        </Typography>
                      </Box>
                    </Stack>

                    {canViewGodown && (
                      <Stack
                        direction="row"
                        spacing={2}
                        sx={{ flexWrap: 'wrap', rowGap: 0.5, pl: { xs: 4, md: 0 } }}
                      >
                        <Box>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.1 }}>
                            General
                          </Typography>
                          <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(g.general_meters)}
                          </Typography>
                        </Box>
                        {g.neck_meters > 0 && (
                          <Box>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.1 }}>
                              Neck
                            </Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'info.main', fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(g.neck_meters)}
                            </Typography>
                          </Box>
                        )}
                        {g.dupatta_meters > 0 && (
                          <Box>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.1 }}>
                              Dupatta
                            </Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'warning.main', fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(g.dupatta_meters)}
                            </Typography>
                          </Box>
                        )}
                        {g.neck_pcs > 0 && (
                          <Box>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.1 }}>
                              Neck PCS
                            </Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'secondary.main' }}>
                              {g.neck_pcs} PCS
                            </Typography>
                          </Box>
                        )}
                        {g.dupatta_pcs > 0 && (
                          <Box>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.1 }}>
                              Dup PCS
                            </Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: 'warning.main' }}>
                              {g.dupatta_pcs} PCS
                            </Typography>
                          </Box>
                        )}
                        {showCrossPageShortcuts &&
                          canManagePrograms &&
                          typeof onOpenIssueMaterial === 'function' &&
                          (g.neck_meters > 0 || g.dupatta_meters > 0) && (
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<OutboundOutlinedIcon fontSize="small" />}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenIssueMaterial({
                                  programId: program.id,
                                  programColorId: c.id,
                                  component: g.neck_meters > 0 ? 'NECK' : 'DUPATTA',
                                });
                              }}
                              sx={{ minHeight: 28, textTransform: 'none', alignSelf: 'center' }}
                            >
                              Issue Material
                            </Button>
                          )}
                      </Stack>
                    )}
                  </Stack>
                </CardContent>

                <Collapse in={isOpen} timeout="auto" unmountOnExit>
                  <Box
                    sx={{
                      px: { xs: 1.75, sm: 2.5 },
                      py: 2,
                      backgroundColor: 'surfaceMuted',
                      borderTop: '1px solid',
                      borderColor: 'divider',
                    }}
                  >
                    {c.remarks && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
                        Remarks: {c.remarks}
                      </Typography>
                    )}

                    {/* Legacy read-only size quantities (only for older Designs that stored them) */}
                    {Array.isArray(c.legacy_sizes) && c.legacy_sizes.length > 0 && (
                      <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.5, mb: 1.5 }}>
                        {c.legacy_sizes.map((s) => (
                          <Chip
                            key={s.size_code}
                            size="small"
                            variant="outlined"
                            label={s.pcs_qty !== null && s.pcs_qty !== undefined ? `${s.size_code}: ${s.pcs_qty}` : s.size_code}
                          />
                        ))}
                      </Stack>
                    )}

                    {c.fabric_groups.length === 0 ? (
                      <Typography variant="body2" color="text.secondary" sx={{ mb: canViewGodown ? 2 : 0 }}>
                        No fabric receipts recorded for this Color yet.
                      </Typography>
                    ) : (
                      <Stack spacing={1.5} divider={<Divider flexItem />} sx={{ mb: canViewGodown ? 2 : 0 }}>
                        {c.fabric_groups.map((fg) => {
                          const mainLabel = mainFabricByColorId.get(c.id) || null;
                          const isMain = mainLabel && mainLabel.toLowerCase() === fg.fabric_type_key;
                          const matchingStock = godownRows.find(
                            (g) => g.program_color_id === c.id && (g.fabric_type_key || '').toLowerCase() === fg.fabric_type_key
                          );
                          const availM = matchingStock
                            ? Number(matchingStock.general_meters ?? 0) + Number(matchingStock.neck_meters ?? 0) + Number(matchingStock.dupatta_meters ?? 0)
                            : 0;
                          return (
                            <Box key={fg.fabric_type_key}>
                              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                    {fg.fabric_type} — {fg.roll_count} {fg.roll_count === 1 ? 'Roll' : 'Rolls'} — Received {formatMeters(fg.total_meters)} · Available {formatMeters(availM)}
                                  </Typography>
                                  <Chip
                                    size="small"
                                    color={isMain ? 'success' : 'default'}
                                    variant={isMain ? 'filled' : 'outlined'}
                                    label={isMain ? 'Main Fabric' : 'Other Fabric'}
                                  />
                                </Stack>
                                {canManagePrograms && !isMain && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="success"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSetMainFabric(c.id, fg.fabric_type);
                                    }}
                                    sx={{ minHeight: 26, textTransform: 'none' }}
                                  >
                                    Mark as Main
                                  </Button>
                                )}
                              </Stack>
                              <Typography
                                variant="body2"
                                color="text.primary"
                                sx={{ mt: 0.25, fontVariantNumeric: 'tabular-nums' }}
                              >
                                Rolls: {fg.rolls.map((r) => formatMeters(r.meter_qty)).join(' · ')}
                              </Typography>
                              <Stack spacing={0.25} sx={{ mt: 0.5 }}>
                                {fg.sources.map((src) => (
                                  <Typography key={src.key} variant="caption" color="text.secondary">
                                    Bill {src.bill_number} · {src.supplier_name} · {formatDisplayDate(src.receipt_date)} ({src.roll_count} {src.roll_count === 1 ? 'roll' : 'rolls'} · {formatMeters(src.total_meters)})
                                  </Typography>
                                ))}
                              </Stack>
                            </Box>
                          );
                        })}
                      </Stack>
                    )}

                    {/* C. Neck Details & D. Dupatta Details + Direct Admin Actions */}
                    {canViewGodown && (() => {
                      const cs = componentStatsByColor.get(c.id) || {
                        neck_available_m: 0,
                        neck_issued_m: 0,
                        neck_returned_m: 0,
                        neck_pending_m: 0,
                        dupatta_available_m: 0,
                        dupatta_issued_m: 0,
                        dupatta_returned_m: 0,
                        dupatta_pending_m: 0,
                        general_available_m: 0,
                      };
                      const canIssueFromColor = cs.neck_available_m > 0 || cs.dupatta_available_m > 0 || cs.general_available_m > 0;
                      return (
                        <Grid container spacing={1.5} sx={{ pt: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                          <Grid size={{ xs: 12, sm: 6 }}>
                            <Box sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '8px', backgroundColor: 'background.paper' }}>
                              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                <Typography variant="body2" sx={{ fontWeight: 700, color: 'info.main' }}>Neck Details</Typography>
                                {canManagePrograms && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="info"
                                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                    disabled={!canIssueFromColor}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setIssueDialog({ color: c, component: 'NECK' });
                                    }}
                                    sx={{ minHeight: 28, textTransform: 'none' }}
                                  >
                                    Issue Neck
                                  </Button>
                                )}
                              </Stack>
                              <Grid container spacing={1}>
                                <Grid size={{ xs: 6 }}><MetaItem label="Available" value={formatMeters(cs.neck_available_m)} /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Issued" value={formatMeters(cs.neck_issued_m)} /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Returned" value={formatMeters(cs.neck_returned_m)} tone="success.main" /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Pending Return" value={formatMeters(cs.neck_pending_m)} tone={cs.neck_pending_m > 0 ? 'warning.main' : 'text.primary'} /></Grid>
                              </Grid>
                            </Box>
                          </Grid>

                          <Grid size={{ xs: 12, sm: 6 }}>
                            <Box sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: '8px', backgroundColor: 'background.paper' }}>
                              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                <Typography variant="body2" sx={{ fontWeight: 700, color: 'warning.main' }}>Dupatta Details</Typography>
                                {canManagePrograms && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="warning"
                                    startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                    disabled={!canIssueFromColor}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setIssueDialog({ color: c, component: 'DUPATTA' });
                                    }}
                                    sx={{ minHeight: 28, textTransform: 'none' }}
                                  >
                                    Issue Dupatta
                                  </Button>
                                )}
                              </Stack>
                              <Grid container spacing={1}>
                                <Grid size={{ xs: 6 }}><MetaItem label="Available" value={formatMeters(cs.dupatta_available_m)} /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Issued" value={formatMeters(cs.dupatta_issued_m)} /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Returned" value={formatMeters(cs.dupatta_returned_m)} tone="success.main" /></Grid>
                                <Grid size={{ xs: 6 }}><MetaItem label="Pending Return" value={formatMeters(cs.dupatta_pending_m)} tone={cs.dupatta_pending_m > 0 ? 'warning.main' : 'text.primary'} /></Grid>
                              </Grid>
                            </Box>
                          </Grid>
                        </Grid>
                      );
                    })()}
                  </Box>
                </Collapse>
              </Card>
            );
          })}
        </Stack>
      )}

      {/* Preserve any rare Assigned receipts missing a Color link so zero history is lost */}
      {hierarchy.unlinked_receipts.length > 0 && (
        <Card variant="outlined" sx={{ mb: 3 }}>
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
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

      {/* Existing Color Manager preserved for Admin Add/Edit Color actions */}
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
