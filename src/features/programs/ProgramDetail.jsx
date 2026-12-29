import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  Stack,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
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
 * Full Design Detail Page (Fabric Diary Layout):
 *  - Header: Design No., Party, Date, Length Type, Total PCS, Total Colors, Remarks, Cutting Status
 *  - Every Color shown separately with Color No., Color Name, PCS, Size Combination
 *  - Under each Color, every Fabric Type shown separately with Main/Other badge,
 *    Roll Count, sequential individual Roll Meter entries (Roll 1, Roll 2, ...),
 *    Total Received Meters, and Current Available Meters
 *  - Separate Neck & Dupatta ISSUE-ONLY sections (total issued meters + separate issue dates/quantities;
 *    strictly NO returned meters, return dates, or return history on this page)
 *  - Admin actions: Issue Neck, Issue Dupatta (Main Fabric direct-issue), Send to Cutting (independent)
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

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto', pb: 12 }}>
      {/* Top Action Bar */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.25}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2 }}
      >
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
          onClick={onBack}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Back to Design Register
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

      {/* Design Header */}
      <Card variant="outlined" sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1.75 }}>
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

          <Grid container spacing={1.75}>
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
              <MetaItem label="Total PCS" value={displayTotalPcs} tone="primary.main" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Total Colors" value={`${hierarchy.total_colors}`} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <MetaItem label="Cutting Status" value={getCuttingDispatchLabel(cuttingInfo?.cutting_status)} />
            </Grid>
            {program.notes && (
              <Grid size={{ xs: 12 }}>
                <MetaItem label="Remarks" value={program.notes} />
              </Grid>
            )}
          </Grid>
        </CardContent>
      </Card>

      {/* Color-wise Fabric Diary Section Header */}
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}
      >
        <Typography variant="h4" component="h2" sx={{ fontSize: '1.05rem', fontWeight: 700 }}>
          Color-wise Fabric Diary ({hierarchy.total_colors})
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
        <Stack spacing={2} sx={{ mb: 3 }}>
          {hierarchy.colors.map((c, idx) => {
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
                variant="outlined"
                sx={{
                  overflow: 'hidden',
                  borderLeft: '3px solid',
                  borderLeftColor: mainLabel ? 'primary.main' : 'divider',
                }}
              >
                {/* Color Diary Heading */}
                <Box
                  sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.5,
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                    backgroundColor: 'surfaceMuted',
                  }}
                >
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={0.75}
                    sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
                  >
                    <Typography variant="body1" sx={{ fontWeight: 800 }}>
                      Color {c.color_no ? `#${c.color_no}` : idx + 1} – {c.color_name || '—'}
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      {c.color_pcs !== null && c.color_pcs !== undefined && (
                        <Chip size="small" variant="outlined" color="primary" label={`${c.color_pcs} PCS`} />
                      )}
                      {c.size_combination_label && (
                        <Chip size="small" variant="outlined" color="info" label={`Size: ${c.size_combination_label}`} />
                      )}
                    </Stack>
                  </Stack>
                  {c.remarks && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                      Remarks: {c.remarks}
                    </Typography>
                  )}
                </Box>

                <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
                  {/* Fabric Types & Individual Roll Meter Entries */}
                  {c.fabric_groups.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: canViewGodown ? 2 : 0 }}>
                      No fabric receipts recorded for this Color yet.
                    </Typography>
                  ) : (
                    <Stack spacing={1.75} divider={<Divider flexItem />} sx={{ mb: canViewGodown ? 2 : 0 }}>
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

                        return (
                          <Box key={fg.fabric_type_key}>
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', mb: 0.75 }}
                            >
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                  Fabric Type: {fg.fabric_type}
                                </Typography>
                                <Chip
                                  size="small"
                                  color={isMain ? 'success' : 'default'}
                                  variant={isMain ? 'filled' : 'outlined'}
                                  label={isMain ? 'Main Fabric' : 'Other Fabric'}
                                />
                                <Typography variant="caption" color="text.secondary">
                                  ({fg.roll_count} {fg.roll_count === 1 ? 'Roll' : 'Rolls'})
                                </Typography>
                              </Stack>
                              {canManagePrograms && !isMain && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="success"
                                  onClick={() => handleSetMainFabric(c.id, fg.fabric_type)}
                                  sx={{ minHeight: 26, textTransform: 'none' }}
                                >
                                  Mark as Main
                                </Button>
                              )}
                            </Stack>

                            {/* Diary-style Roll List: Roll 1, Roll 2, ... */}
                            <Stack spacing={0.25} sx={{ pl: 1, mb: 0.75 }}>
                              {fg.rolls.map((r, ri) => (
                                <Typography
                                  key={r.id || `${fg.fabric_type_key}-${ri}`}
                                  variant="body2"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  Roll {ri + 1}: <strong>{formatMeters(r.meter_qty)}</strong>
                                </Typography>
                              ))}
                            </Stack>

                            <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 0.25, pl: 1 }}>
                              <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                Total Received: {formatMeters(fg.total_meters)}
                              </Typography>
                              <Typography
                                variant="body2"
                                sx={{ fontWeight: 700, color: availM > 0 ? 'primary.main' : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
                              >
                                Current Available: {formatMeters(availM)}
                              </Typography>
                            </Stack>

                            {fg.sources.length > 0 && (
                              <Stack spacing={0.2} sx={{ mt: 0.5, pl: 1 }}>
                                {fg.sources.map((src) => (
                                  <Typography key={src.key} variant="caption" color="text.secondary">
                                    Bill {src.bill_number} · {src.supplier_name} · {formatDisplayDate(src.receipt_date)}
                                  </Typography>
                                ))}
                              </Stack>
                            )}
                          </Box>
                        );
                      })}
                    </Stack>
                  )}

                  {/* Neck & Dupatta ISSUE-ONLY Details (Strictly NO returned meters / return dates / return history) */}
                  {canViewGodown && (
                    <Grid container spacing={1.5} sx={{ pt: 1.75, borderTop: '1px solid', borderColor: 'divider' }}>
                      {/* Neck Section */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 1.5,
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: '8px',
                            backgroundColor: 'surfaceMuted',
                            height: '100%',
                          }}
                        >
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: 'info.main' }}>
                              Neck
                            </Typography>
                            {canManagePrograms && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="info"
                                startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                disabled={!canIssueMain}
                                onClick={() => setIssueDialog({ color: c, component: 'NECK' })}
                                sx={{ minHeight: 28, textTransform: 'none' }}
                              >
                                Issue Neck
                              </Button>
                            )}
                          </Stack>
                          <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', mb: 0.5 }}>
                            Total Issued: {issueLog.neck_total_issued_m > 0 ? formatMeters(issueLog.neck_total_issued_m) : '0 / No Issue'}
                          </Typography>
                          {issueLog.neck_entries.length === 0 ? (
                            <Typography variant="caption" color="text.secondary">
                              No Issue
                            </Typography>
                          ) : (
                            <Stack spacing={0.25}>
                              {issueLog.neck_entries.map((ev) => (
                                <Typography key={ev.id} variant="caption" color="text.primary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                  {formatDisplayDate(ev.issue_date)} — {formatMeters(ev.meter_qty)}
                                </Typography>
                              ))}
                            </Stack>
                          )}
                        </Box>
                      </Grid>

                      {/* Dupatta Section */}
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Box
                          sx={{
                            p: 1.5,
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: '8px',
                            backgroundColor: 'surfaceMuted',
                            height: '100%',
                          }}
                        >
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: 'warning.main' }}>
                              Dupatta
                            </Typography>
                            {canManagePrograms && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="warning"
                                startIcon={<OutboundOutlinedIcon fontSize="small" />}
                                disabled={!canIssueMain}
                                onClick={() => setIssueDialog({ color: c, component: 'DUPATTA' })}
                                sx={{ minHeight: 28, textTransform: 'none' }}
                              >
                                Issue Dupatta
                              </Button>
                            )}
                          </Stack>
                          <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', mb: 0.5 }}>
                            Total Issued: {issueLog.dupatta_total_issued_m > 0 ? formatMeters(issueLog.dupatta_total_issued_m) : '0 / No Issue'}
                          </Typography>
                          {issueLog.dupatta_entries.length === 0 ? (
                            <Typography variant="caption" color="text.secondary">
                              No Issue
                            </Typography>
                          ) : (
                            <Stack spacing={0.25}>
                              {issueLog.dupatta_entries.map((ev) => (
                                <Typography key={ev.id} variant="caption" color="text.primary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                  {formatDisplayDate(ev.issue_date)} — {formatMeters(ev.meter_qty)}
                                </Typography>
                              ))}
                            </Stack>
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
