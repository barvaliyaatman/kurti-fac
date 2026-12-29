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
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, {
  buildColorIssueSummary,
  buildDesignComponentFlow,
  buildGodownDesignDashboard,
  filterGodownDesigns,
  formatDisplayDate,
  getGodownDashboardMetrics,
} from '../../services/godownService.js';
import defaultHandworkService, { getHandworkStatusLabel } from '../../services/handworkService.js';
import defaultMaterialAllocationService from '../../services/materialAllocationService.js';
import defaultNeckDupattaService, { getReturnStatusLabel } from '../../services/neckDupattaService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';
import defaultProgramService from '../../services/programService.js';
import defaultWorkflowCutoffService, { filterAfterResetCutoff } from '../../services/workflowCutoffService.js';
import HandworkReceiveDialog from '../handwork/HandworkReceiveDialog.jsx';
import DupattaPcsReceiptDialog from '../neck-dupatta/DupattaPcsReceiptDialog.jsx';
import NeckPcsReceiptDialog from '../neck-dupatta/NeckPcsReceiptDialog.jsx';
import ReturnEntryDialog from '../neck-dupatta/ReturnEntryDialog.jsx';
import IssueMaterialDialog from './IssueMaterialDialog.jsx';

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

function formatColorText(item) {
  return `${item?.color_no ? `#${item.color_no} ` : ''}${item?.color_name || '—'}`;
}

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

function designStatusMeta(status) {
  if (status === 'RECEIVED') return { label: 'Received', color: 'success' };
  if (status === 'PARTIAL') return { label: 'Partially Received', color: 'warning' };
  return { label: 'No Godown Stock', color: 'default' };
}

function StatPair({ label, value, tone = 'text.primary' }) {
  return (
    <Box sx={{ minWidth: { xs: 72, sm: 84 } }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.15 }}>
        {label}
      </Typography>
      <Typography
        variant="body2"
        sx={{ fontWeight: 700, color: tone, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
      >
        {value}
      </Typography>
    </Box>
  );
}

function ComponentFlowPanel({ flow }) {
  if (!flow?.has_any_flow) return null;
  const { neck, dupatta } = flow;

  return (
    <Box
      sx={{
        mb: 2,
        p: { xs: 1.5, sm: 2 },
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '8px',
        backgroundColor: 'background.paper',
      }}
    >
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', mb: 1.25 }}
      >
        Work Issue &amp; Stock Flow
      </Typography>

      <Stack spacing={1.25} divider={<Divider flexItem />}>
        {neck.has_activity && (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5, color: 'info.main' }}>
              Neck
            </Typography>
            <Grid container spacing={1.25}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <StatPair label="Godown (m)" value={formatMeters(neck.godown_meters)} tone="primary.main" />
              </Grid>
              {neck.godown_pcs > 0 && (
                <Grid size={{ xs: 6, sm: 3 }}>
                  <StatPair label="Godown PCS" value={`${neck.godown_pcs} PCS`} tone="secondary.main" />
                </Grid>
              )}
              {neck.embroidery_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Embroidery</Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    Issued {formatMeters(neck.embroidery_issued_meters)} · Returned {formatMeters(neck.embroidery_returned_meters)} ·{' '}
                    <Box component="span" sx={{ color: neck.embroidery_pending_meters > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {formatMeters(neck.embroidery_pending_meters)}
                    </Box>
                  </Typography>
                </Grid>
              )}
              {neck.khatli_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Khatli</Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    Issued {formatMeters(neck.khatli_issued_meters)} · Returned {formatMeters(neck.khatli_returned_meters)} ·{' '}
                    <Box component="span" sx={{ color: neck.khatli_pending_meters > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {formatMeters(neck.khatli_pending_meters)}
                    </Box>
                  </Typography>
                </Grid>
              )}
              {neck.handwork_issued_pcs > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Handwork (via Godown)</Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    Issued {neck.handwork_issued_pcs} PCS · Returned {neck.handwork_received_pcs} PCS ·{' '}
                    <Box component="span" sx={{ color: neck.handwork_pending_pcs > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {neck.handwork_pending_pcs} PCS
                    </Box>
                  </Typography>
                </Grid>
              )}
            </Grid>
          </Box>
        )}

        {dupatta.has_activity && (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5, color: 'warning.main' }}>
              Dupatta
            </Typography>
            <Grid container spacing={1.25}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <StatPair label="Godown (m)" value={formatMeters(dupatta.godown_meters)} tone="primary.main" />
              </Grid>
              {dupatta.godown_pcs > 0 && (
                <Grid size={{ xs: 6, sm: 3 }}>
                  <StatPair label="Godown PCS" value={`${dupatta.godown_pcs} PCS`} tone="warning.main" />
                </Grid>
              )}
              {dupatta.embroidery_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Embroidery</Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    Issued {formatMeters(dupatta.embroidery_issued_meters)} · Returned {formatMeters(dupatta.embroidery_returned_meters)} ·{' '}
                    <Box component="span" sx={{ color: dupatta.embroidery_pending_meters > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {formatMeters(dupatta.embroidery_pending_meters)}
                    </Box>
                  </Typography>
                </Grid>
              )}
            </Grid>
          </Box>
        )}
      </Stack>
    </Box>
  );
}

function ColorDetailsCard({
  design,
  color,
  issueSummary,
  isAdmin,
  expanded,
  onToggle,
  onIssueMaterial,
  showIssueButton = false,
  onSetMainFabric,
  mainFabricByColorId = null,
}) {
  const fabricGroups = Array.isArray(color.fabric_type_groups) ? color.fabric_type_groups : [];
  const mainFabricLabel = mainFabricByColorId?.get(color.program_color_id) || null;
  const mainFabricKey = mainFabricLabel ? mainFabricLabel.trim().toLowerCase() : null;
  const hasRelevantNeck = color.neck_meters > 0 || color.neck_pcs > 0;
  const hasRelevantDupatta = color.dupatta_meters > 0 || color.dupatta_pcs > 0;

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '8px',
        backgroundColor: 'background.paper',
        overflow: 'hidden',
      }}
    >
      <Box
        onClick={onToggle}
        sx={{
          px: 1.5,
          py: 1.25,
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
        }}
      >
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', md: 'center' } }}
        >
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
            <IconButton
              size="small"
              aria-label={expanded ? 'Collapse Color fabric details' : 'Expand Color fabric details'}
              sx={{ p: 0.25, mt: 0.125 }}
            >
              {expanded ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
            </IconButton>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {formatColorText(color)}
                </Typography>
                {color.color_pcs !== null && color.color_pcs !== undefined && (
                  <Typography variant="caption" sx={{ fontWeight: 700, color: 'primary.main' }}>
                    — {color.color_pcs} PCS
                  </Typography>
                )}
                {color.size_combination_label && (
                  <Chip size="small" variant="outlined" color="info" label={color.size_combination_label} />
                )}
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 600, color: color.has_stock ? 'success.main' : 'warning.main' }}
                >
                  {color.has_stock ? 'Received' : 'Pending'}
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                {mainFabricLabel ? `Main Fabric: ${mainFabricLabel}` : 'Main Fabric: Not Set'}
                {' · '}{color.received_roll_count || color.roll_count} {(color.received_roll_count || color.roll_count) === 1 ? 'Roll' : 'Rolls'}
                {' · '}Received: {formatMeters(color.received_total_meters > 0 ? color.received_total_meters : (color.general_meters + color.neck_meters + color.dupatta_meters))}
              </Typography>
            </Box>
          </Stack>

          <Stack
            direction="row"
            spacing={1.5}
            sx={{ flexWrap: 'wrap', rowGap: 0.75, alignItems: 'center', pl: { xs: 4, md: 0 } }}
          >
            <StatPair label="Available" value={formatMeters(color.general_meters + color.neck_meters + color.dupatta_meters)} tone="primary.main" />
            {hasRelevantNeck && (
              <StatPair label="Neck" value={formatMeters(color.neck_meters)} tone="info.main" />
            )}
            {hasRelevantDupatta && (
              <StatPair label="Dupatta" value={formatMeters(color.dupatta_meters)} tone="warning.main" />
            )}
            {color.neck_pcs > 0 && <StatPair label="Neck PCS" value={`${color.neck_pcs} PCS`} tone="secondary.main" />}
            {color.dupatta_pcs > 0 && <StatPair label="Dupatta PCS" value={`${color.dupatta_pcs} PCS`} tone="warning.main" />}

            {showIssueButton && isAdmin && color.fabrics?.length > 0 && (
              <Button
                size="small"
                variant="contained"
                startIcon={<OutboundOutlinedIcon fontSize="small" />}
                onClick={(e) => {
                  e.stopPropagation();
                  onIssueMaterial(design, color);
                }}
                sx={{ minHeight: 32, whiteSpace: 'nowrap' }}
              >
                Issue Material
              </Button>
            )}
          </Stack>
        </Stack>

        {issueSummary?.hasActivity && (
          <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 0.25, pl: 4 }}>
            {issueSummary.neckEmb.issued > 0 && (
              <Typography variant="caption" color="text.secondary">
                Neck Emb: {formatMeters(issueSummary.neckEmb.issued)} issued · {formatMeters(issueSummary.neckEmb.returned)} ret · {formatMeters(issueSummary.neckEmb.pending)} pend
              </Typography>
            )}
            {issueSummary.neckKhatli.issued > 0 && (
              <Typography variant="caption" color="text.secondary">
                Neck Khatli: {formatMeters(issueSummary.neckKhatli.issued)} issued · {formatMeters(issueSummary.neckKhatli.returned)} ret · {formatMeters(issueSummary.neckKhatli.pending)} pend
              </Typography>
            )}
            {issueSummary.dupEmb.issued > 0 && (
              <Typography variant="caption" color="text.secondary">
                Dupatta Emb: {formatMeters(issueSummary.dupEmb.issued)} issued · {formatMeters(issueSummary.dupEmb.returned)} ret · {formatMeters(issueSummary.dupEmb.pending)} pend
              </Typography>
            )}
            {issueSummary.handwork.issued > 0 && (
              <Typography variant="caption" color="text.secondary">
                Handwork: {issueSummary.handwork.issued} issued · {issueSummary.handwork.returned} ret · {issueSummary.handwork.pending} pend PCS
              </Typography>
            )}
          </Stack>
        )}
      </Box>

      <Collapse in={expanded} timeout="auto" unmountOnExit>
        <Box sx={{ px: 2, py: 1.5, backgroundColor: 'surfaceMuted', borderTop: '1px solid', borderColor: 'divider' }}>
          {fabricGroups.length === 0 ? (
            <Typography variant="caption" color="text.secondary">
              {color.has_stock
                ? 'Godown balance exists without linked receipt roll entries.'
                : 'No positive Godown stock recorded for this Color yet.'}
            </Typography>
          ) : (
            <Stack spacing={1.25} divider={<Divider flexItem />}>
              {fabricGroups.map((fg) => {
                const isMain = mainFabricKey && fg.fabric_type_key === mainFabricKey;
                const matchingBucket = (color.fabrics || []).find(
                  (fb) => (fb.fabric_type_key || (fb.fabric_type || '').trim().toLowerCase()) === fg.fabric_type_key
                );
                const availM = matchingBucket
                  ? Number(matchingBucket.general_meters ?? 0) + Number(matchingBucket.neck_meters ?? 0) + Number(matchingBucket.dupatta_meters ?? 0)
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
                    {isAdmin && !isMain && typeof onSetMainFabric === 'function' && (
                      <Button
                        size="small"
                        variant="outlined"
                        color="success"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetMainFabric(design.program_id, color.program_color_id, fg.fabric_type);
                        }}
                        sx={{ minHeight: 26, textTransform: 'none' }}
                      >
                        Set as Main
                      </Button>
                    )}
                  </Stack>
                  <Typography variant="body2" sx={{ mt: 0.25, fontVariantNumeric: 'tabular-nums' }}>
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
        </Box>
      </Collapse>
    </Box>
  );
}

/**
 * Unified Design-wise Godown Management Page.
 * - Houses Design-wise Godown list, full Design Detail, Fabric Type-wise Rolls,
 *   unified Issue Material dialog (General / Neck / Neck PCS / Dupatta),
 *   separate Pending Colors & Pending Stock views, and complete Return/Issue history.
 * - Zero duplicate Material Allocation / Neck & Dupatta Issue workflows.
 * - ADMIN: full stock operations. OWNER: read-only. CUTTING_MASTER: denied.
 */
export default function GodownScreen({
  role,
  service = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
  allocationService = defaultMaterialAllocationService,
  productionIssueService = defaultProductionIssueService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onStockChanged,
  onOpenIssueMaterial,
  onSelectDesign,
  showLegacyGodownUi = false,
}) {
  const isAdmin = role === 'ADMIN';
  const canViewGodown = role === 'ADMIN' || role === 'OWNER';

  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [colorMetaById, setColorMetaById] = useState(() => new Map());
  const [assignedReceipts, setAssignedReceipts] = useState([]);
  const [pendingReceipts, setPendingReceipts] = useState([]);
  const [ndIssues, setNdIssues] = useState([]);
  const [ndReturns, setNdReturns] = useState([]);
  const [hwIssues, setHwIssues] = useState([]);
  const [allocations, setAllocations] = useState([]);

  const [loading, setLoading] = useState(canViewGodown);
  const [error, setError] = useState('');
  const [partialNotice, setPartialNotice] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [activeView, setActiveView] = useState('designs'); // 'designs' | 'colors' | 'pending-colors' | 'pending-stock' | 'history'
  const [historyTab, setHistoryTab] = useState('ISSUES'); // 'ISSUES' | 'RETURNS' | 'HANDWORK' | 'ALLOCATIONS'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedDesigns, setExpandedDesigns] = useState(() => new Set());
  const [expandedColors, setExpandedColors] = useState(() => new Set());

  // Unified Action Dialogs
  const [issueTarget, setIssueTarget] = useState(null); // { design, color }
  const [returnTargetIssue, setReturnTargetIssue] = useState(null);
  const [neckPcsTargetIssue, setNeckPcsTargetIssue] = useState(null);
  const [dupattaPcsTargetIssue, setDupattaPcsTargetIssue] = useState(null);
  const [hwReceiveTargetIssue, setHwReceiveTargetIssue] = useState(null);

  const loadAll = useCallback(async () => {
    if (!canViewGodown) return;
    setLoading(true);
    setError('');
    setPartialNotice('');

    const [
      stockRes,
      progRes,
      colorRes,
      assignedRes,
      pendingRes,
      ndIssueRes,
      ndRetRes,
      hwIssueRes,
      allocRes,
      cutoffRes,
    ] = await Promise.all([
      service.listGodownStock(),
      programService.listPrograms(),
      colorService.listAllProgramColors(),
      fabricService.listFabricReceipts({ status: 'ASSIGNED' }),
      fabricService.listFabricReceipts({ status: 'PENDING' }),
      neckDupattaService.listIssues(),
      neckDupattaService.listReturns(),
      handworkService.listHandworkIssues(),
      allocationService.listAllocations(),
      cutoffService.getOperationalResetCutoff(),
    ]);

    const notices = [];
    if (stockRes.error) {
      setGodownRows([]);
      setError(stockRes.error.message || 'Unable to load Godown stock.');
    } else {
      setGodownRows(stockRes.data || []);
    }

    const activePrograms = progRes.error ? [] : (progRes.data || []);
    setPrograms(activePrograms);
    if (progRes.error) notices.push('Designs could not be loaded completely.');

    setProgramColors(colorRes.error ? [] : (colorRes.data || []));
    if (colorRes.error) notices.push('Program Colors could not be loaded completely.');

    const cutoffIso = cutoffRes?.resetAt || null;
    setAssignedReceipts(assignedRes.error ? [] : (assignedRes.data || []));
    setPendingReceipts(pendingRes.error ? [] : (pendingRes.data || []));
    // Filter active workflow history strictly after latest STOCK_RESET_ADJUSTMENT.
    // Immutable historical rows remain preserved in Supabase ledger/audit tables.
    setNdIssues(ndIssueRes?.error ? [] : filterAfterResetCutoff(ndIssueRes?.data || [], cutoffIso, 'created_at'));
    setNdReturns(ndRetRes?.error ? [] : filterAfterResetCutoff(ndRetRes?.data || [], cutoffIso, 'created_at'));
    setHwIssues(hwIssueRes?.error ? [] : filterAfterResetCutoff(hwIssueRes?.data || [], cutoffIso, 'created_at'));
    setAllocations(allocRes?.error ? [] : filterAfterResetCutoff(allocRes?.data || [], cutoffIso, 'created_at'));

    // Fetch saved Color PCS & Size Combination metadata for active Designs cleanly.
    const metaMap = new Map();
    if (activePrograms.length > 0 && typeof programService.getProgramColorsWithSizes === 'function') {
      const metaResults = await Promise.all(
        activePrograms.map((p) => programService.getProgramColorsWithSizes(p.id))
      );
      for (const mr of metaResults) {
        if (!mr?.error && Array.isArray(mr?.data)) {
          for (const mc of mr.data) {
            if (mc?.id) metaMap.set(mc.id, mc);
          }
        }
      }
    }
    setColorMetaById(metaMap);

    if (notices.length > 0 && !stockRes.error) {
      setPartialNotice(notices.join(' '));
    }
    setLoading(false);
  }, [
    canViewGodown,
    service,
    programService,
    colorService,
    fabricService,
    neckDupattaService,
    handworkService,
    allocationService,
    cutoffService,
  ]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshKey]);

  const allDesigns = useMemo(
    () =>
      buildGodownDesignDashboard({
        programs,
        programColors,
        godownRows,
        colorMetaById,
        receipts: assignedReceipts,
      }),
    [programs, programColors, godownRows, colorMetaById, assignedReceipts]
  );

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

  const handleSetMainFabric = async (programId, programColorId, fabricType) => {
    if (!isAdmin || typeof colorService.setColorMainFabric !== 'function') return;
    setError('');
    setSuccessMsg('');
    const res = await colorService.setColorMainFabric({
      programId,
      programColorId,
      mainFabricType: fabricType,
    });
    if (!res.success) {
      setError(res.error || 'Unable to set Main Fabric.');
      return;
    }
    setSuccessMsg(`Main Fabric set to "${fabricType}". Only "${fabricType}" will be available for Neck/Dupatta issue.`);
    await loadAll();
    onStockChanged?.();
  };

  const flowByDesignId = useMemo(() => {
    const map = new Map();
    for (const d of allDesigns) {
      map.set(
        d.program_id,
        buildDesignComponentFlow({
          design: d,
          neckDupattaIssues: ndIssues,
          handworkIssues: hwIssues,
        })
      );
    }
    return map;
  }, [allDesigns, ndIssues, hwIssues]);

  const filteredDesigns = useMemo(
    () => filterGodownDesigns(allDesigns, { search, statusFilter }),
    [allDesigns, search, statusFilter]
  );

  const metrics = useMemo(() => getGodownDashboardMetrics(filteredDesigns), [filteredDesigns]);

  const pendingStockTotalMeters = useMemo(
    () => Number(pendingReceipts.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0).toFixed(3)),
    [pendingReceipts]
  );

  const filteredPendingReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pendingReceipts;
    return pendingReceipts.filter((r) =>
      `${r.supplier_name || ''} ${r.bill_number || ''} ${r.color_no || ''} ${r.color_name || ''} ${r.fabric_type || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [pendingReceipts, search]);

  const pendingReturnsCount = useMemo(
    () => ndIssues.filter((i) => Number(i.outstanding_meters ?? i.meter_qty ?? 0) > 0).length +
      hwIssues.filter((h) => Number(h.pending_pcs ?? 0) > 0).length,
    [ndIssues, hwIssues]
  );

  if (!canViewGodown) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Godown stock.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const toggleKey = (setter, key) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleActionComplete = async (msg) => {
    if (msg) setSuccessMsg(msg);
    await loadAll();
    onStockChanged?.();
  };

  const metricCardSx = (selected, accent = 'primary.main') => ({
    cursor: 'pointer',
    border: '1.5px solid',
    borderColor: selected ? accent : 'divider',
    backgroundColor: selected ? 'surfaceMuted' : 'background.paper',
  });

  const qHist = search.trim().toLowerCase();
  const visibleIssues = qHist
    ? ndIssues.filter((i) => `${i.program_code} ${i.color_no || ''} ${i.color_name} ${i.fabric_type} ${i.destination}`.toLowerCase().includes(qHist))
    : ndIssues;
  const visibleReturns = qHist
    ? ndReturns.filter((r) => `${r.program_code} ${r.color_no || ''} ${r.color_name} ${r.fabric_type} ${r.source_destination}`.toLowerCase().includes(qHist))
    : ndReturns;
  const visibleHw = qHist
    ? hwIssues.filter((h) => `${h.program_code} ${h.color_no || ''} ${h.color_name} ${h.vendor_name}`.toLowerCase().includes(qHist))
    : hwIssues;
  const visibleAlloc = qHist
    ? allocations.filter((a) => `${a.program_code} ${a.color_no || ''} ${a.color_name} ${a.fabric_type} ${a.target_component}`.toLowerCase().includes(qHist))
    : allocations;

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Godown
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Design-wise Godown stock and Color fabric roll visibility.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignSelf: { xs: 'flex-start', sm: 'auto' } }}>
          {showLegacyGodownUi && isAdmin && typeof onOpenIssueMaterial === 'function' && (
            <Button
              size="small"
              variant="contained"
              startIcon={<OutboundOutlinedIcon fontSize="small" />}
              onClick={() => onOpenIssueMaterial(null)}
              sx={{ minHeight: 36 }}
            >
              Issue Material
            </Button>
          )}
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadAll}
            disabled={loading}
            sx={{ borderColor: 'divider', minHeight: 36 }}
          >
            Refresh
          </Button>
        </Stack>
      </Stack>

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {successMsg}
        </Alert>
      )}
      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadAll}>Retry</Button>}
          sx={{ mb: 2, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}
      {partialNotice && (
        <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {partialNotice}
        </Alert>
      )}

      {/* 3 Clickable Summary Metrics */}
      <Grid container spacing={1.5} sx={{ mb: 2 }}>
        <Grid size={{ xs: 4 }}>
          <Card
            role="button"
            tabIndex={0}
            aria-pressed={activeView === 'designs'}
            onClick={() => setActiveView('designs')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActiveView('designs')}
            sx={metricCardSx(activeView === 'designs', 'primary.main')}
          >
            <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
                Designs
              </Typography>
              <Typography variant="h4" sx={{ fontWeight: 800, color: 'primary.main', mt: 0.25 }}>
                {metrics.designCount}
              </Typography>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 4 }}>
          <Card
            role="button"
            tabIndex={0}
            aria-pressed={activeView === 'colors'}
            onClick={() => setActiveView('colors')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActiveView('colors')}
            sx={metricCardSx(activeView === 'colors', 'info.main')}
          >
            <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
                Total Colors
              </Typography>
              <Typography variant="h4" sx={{ fontWeight: 800, color: 'info.main', mt: 0.25 }}>
                {metrics.totalColors}
              </Typography>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 4 }}>
          <Card
            role="button"
            tabIndex={0}
            aria-pressed={activeView === 'pending-colors'}
            onClick={() => setActiveView('pending-colors')}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setActiveView('pending-colors')}
            sx={metricCardSx(activeView === 'pending-colors', 'warning.main')}
          >
            <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block' }}>
                Pending Colors
              </Typography>
              <Typography
                variant="h4"
                sx={{ fontWeight: 800, color: metrics.pendingColors > 0 ? 'warning.main' : 'success.main', mt: 0.25 }}
              >
                {metrics.pendingColors}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Search, Filters, Pending Stock & Unified History */}
      <Card sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField
                id="godown-search-all"
                label="Search Design No., Party, Color, Fabric, or Vendor"
                size="small"
                fullWidth
                placeholder="e.g., 2005-2, Blue, Coral"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={FIELD_SX}
              />
              {(search || statusFilter !== 'ALL') && (
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('ALL');
                  }}
                  sx={{ minHeight: 36, flexShrink: 0 }}
                >
                  Clear
                </Button>
              )}
            </Stack>

            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75, justifyContent: 'space-between', alignItems: 'center' }}>
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {[
                  { id: 'ALL', label: 'All Designs' },
                  { id: 'RECEIVED', label: 'Received' },
                  { id: 'PARTIAL', label: 'Partially Received' },
                  { id: 'NO_STOCK', label: 'No Godown Stock' },
                ].map((opt) => (
                  <Chip
                    key={opt.id}
                    size="small"
                    label={opt.label}
                    color={statusFilter === opt.id ? 'primary' : 'default'}
                    variant={statusFilter === opt.id ? 'filled' : 'outlined'}
                    clickable
                    onClick={() => {
                      setStatusFilter(opt.id);
                      if (activeView === 'pending-stock' || activeView === 'history') {
                        setActiveView('designs');
                      }
                    }}
                  />
                ))}
              </Stack>

              {showLegacyGodownUi && (
                <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                  <Button
                    size="small"
                    variant={activeView === 'pending-stock' ? 'contained' : 'outlined'}
                    color="warning"
                    startIcon={<HourglassTopOutlinedIcon fontSize="small" />}
                    onClick={() => setActiveView((p) => (p === 'pending-stock' ? 'designs' : 'pending-stock'))}
                    sx={{ minHeight: 30, textTransform: 'none' }}
                  >
                    Pending Stock ({pendingReceipts.length})
                  </Button>
                  <Button
                    size="small"
                    variant={activeView === 'history' ? 'contained' : 'outlined'}
                    color="primary"
                    startIcon={<HistoryOutlinedIcon fontSize="small" />}
                    onClick={() => setActiveView((p) => (p === 'history' ? 'designs' : 'history'))}
                    sx={{ minHeight: 30, textTransform: 'none' }}
                  >
                    Issue &amp; Return ({pendingReturnsCount} pend)
                  </Button>
                </Stack>
              )}
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Godown...
          </Typography>
        </Box>
      ) : activeView === 'history' ? (
        /* UNIFIED ISSUE & RETURN HISTORY */
        <Card variant="outlined">
          <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: 1 }}>
            <Tabs value={historyTab} onChange={(_e, v) => setHistoryTab(v)} variant="scrollable" scrollButtons="auto">
              <Tab value="ISSUES" label={`Neck & Dupatta Issues (${visibleIssues.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
              <Tab value="RETURNS" label={`Return History (${visibleReturns.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
              <Tab value="HANDWORK" label={`Handwork PCS (${visibleHw.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
              <Tab value="ALLOCATIONS" label={`General Allocations (${visibleAlloc.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
            </Tabs>
          </Box>

          <CardContent sx={{ p: { xs: 1.5, sm: 2 } }}>
            {historyTab === 'ISSUES' && (
              visibleIssues.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                  No Neck or Dupatta issues recorded yet.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Date</TableCell>
                        <TableCell>Design / Color</TableCell>
                        <TableCell>Material → Dest</TableCell>
                        <TableCell align="right">Issued</TableCell>
                        <TableCell align="right">Returned</TableCell>
                        <TableCell align="right">Pending</TableCell>
                        <TableCell>Status</TableCell>
                        {isAdmin && <TableCell align="right">Actions</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {visibleIssues.map((issue) => (
                        <TableRow key={issue.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(issue.issue_date)}</TableCell>
                          <TableCell>
                            <strong>{issue.program_code}</strong> · {formatColorText(issue)}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            {issue.material_type} → {issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                          </TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatMeters(issue.meter_qty)}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatMeters(issue.total_returned_meters)}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color: issue.outstanding_meters > 0 ? 'warning.main' : 'success.main', whiteSpace: 'nowrap' }}>
                            {formatMeters(issue.outstanding_meters)}
                          </TableCell>
                          <TableCell>{getReturnStatusLabel(issue.return_status)}</TableCell>
                          {isAdmin && (
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                                {issue.outstanding_meters > 0 && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                                    onClick={() => setReturnTargetIssue(issue)}
                                  >
                                    Return
                                  </Button>
                                )}
                                {issue.destination === 'EMBROIDERY' && issue.material_type === 'NECK' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="secondary"
                                    startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                    onClick={() => setNeckPcsTargetIssue(issue)}
                                  >
                                    Neck PCS
                                  </Button>
                                )}
                                {issue.destination === 'EMBROIDERY' && issue.material_type === 'DUPATTA' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="warning"
                                    startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                    onClick={() => setDupattaPcsTargetIssue(issue)}
                                  >
                                    Dup PCS
                                  </Button>
                                )}
                              </Stack>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )
            )}

            {historyTab === 'RETURNS' && (
              visibleReturns.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                  No material returns recorded yet.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Return Date</TableCell>
                        <TableCell>Issue Date</TableCell>
                        <TableCell>Design / Color</TableCell>
                        <TableCell>Material</TableCell>
                        <TableCell>From</TableCell>
                        <TableCell align="right">Returned</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {visibleReturns.map((r) => (
                        <TableRow key={r.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(r.return_date)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(r.issue_date)}</TableCell>
                          <TableCell><strong>{r.program_code}</strong> · {formatColorText(r)}</TableCell>
                          <TableCell>{r.material_type}</TableCell>
                          <TableCell>{r.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMeters(r.meter_qty)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )
            )}

            {historyTab === 'HANDWORK' && (
              visibleHw.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                  No Handwork Neck PCS issues recorded yet.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Issue Date</TableCell>
                        <TableCell>Design / Color</TableCell>
                        <TableCell>Vendor</TableCell>
                        <TableCell align="right">Issued PCS</TableCell>
                        <TableCell align="right">Returned PCS</TableCell>
                        <TableCell align="right">Pending PCS</TableCell>
                        <TableCell>Status</TableCell>
                        {isAdmin && <TableCell align="right">Action</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {visibleHw.map((hw) => (
                        <TableRow key={hw.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(hw.issue_date)}</TableCell>
                          <TableCell><strong>{hw.program_code}</strong> · {formatColorText(hw)}</TableCell>
                          <TableCell>{hw.vendor_name}</TableCell>
                          <TableCell align="right">{hw.issue_pcs}</TableCell>
                          <TableCell align="right">{hw.total_received_pcs}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color: hw.pending_pcs > 0 ? 'warning.main' : 'success.main' }}>
                            {hw.pending_pcs}
                          </TableCell>
                          <TableCell>{getHandworkStatusLabel(hw.status)}</TableCell>
                          {isAdmin && (
                            <TableCell align="right">
                              {hw.pending_pcs > 0 && (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                                  onClick={() => setHwReceiveTargetIssue(hw)}
                                >
                                  Receive
                                </Button>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )
            )}

            {historyTab === 'ALLOCATIONS' && (
              visibleAlloc.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                  No General → Neck/Dupatta allocations recorded yet.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Date</TableCell>
                        <TableCell>Design / Color</TableCell>
                        <TableCell>Fabric</TableCell>
                        <TableCell>Transfer</TableCell>
                        <TableCell align="right">Meters</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {visibleAlloc.map((a) => (
                        <TableRow key={a.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(a.allocation_date)}</TableCell>
                          <TableCell><strong>{a.program_code}</strong> · {formatColorText(a)}</TableCell>
                          <TableCell>{a.fabric_type}</TableCell>
                          <TableCell>GENERAL → {a.target_component}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMeters(a.meter_qty)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )
            )}
          </CardContent>
        </Card>
      ) : activeView === 'pending-stock' ? (
        /* UNASSIGNED PENDING STOCK RECEIPTS */
        <Box>
          <Alert severity="info" sx={{ mb: 2, fontSize: '0.8125rem' }}>
            <strong>Pending Stock</strong> ({formatMeters(pendingStockTotalMeters)}) is physically received fabric not yet assigned to a Design — separate from Pending Colors.
          </Alert>
          {filteredPendingReceipts.length === 0 ? (
            <Card variant="outlined">
              <CardContent sx={{ py: 6, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No unassigned Pending Stock receipts found.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={1.25}>
              {filteredPendingReceipts.map((r) => (
                <Card key={r.id} variant="outlined" sx={{ borderLeft: '3px solid', borderLeftColor: 'warning.main' }}>
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', gap: 1 }}>
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {formatColorText(r)} · {r.fabric_type}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Bill {r.bill_number} · {r.supplier_name} · {formatDisplayDate(r.receipt_date)}
                        </Typography>
                      </Box>
                      <Typography variant="body2" sx={{ fontWeight: 700, color: 'warning.main' }}>
                        {formatMeters(r.meter_qty)} ({r.roll_count || 1} rolls)
                      </Typography>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          )}
        </Box>
      ) : activeView === 'pending-colors' ? (
        /* PENDING COLORS TABLE */
        <Box>
          <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
            Program Colors with <strong>no positive Godown stock</strong> in any category. No Required Meter is assumed.
          </Alert>
          {metrics.pendingColorList.length === 0 ? (
            <Card variant="outlined">
              <CardContent sx={{ py: 6, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No Pending Colors for the active filters.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Card variant="outlined" sx={{ overflow: 'hidden' }}>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Design No.</TableCell>
                      <TableCell>Party</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell align="right">Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {metrics.pendingColorList.map((c) => (
                      <TableRow key={c.key} hover>
                        <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{c.program_code}</TableCell>
                        <TableCell>{c.party_name || '—'}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{formatColorText(c)}</TableCell>
                        <TableCell align="right">
                          <Typography variant="caption" sx={{ fontWeight: 600, color: 'warning.main' }}>
                            Pending
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>
          )}
        </Box>
      ) : activeView === 'colors' ? (
        /* ALL COLORS GROUPED BY DESIGN */
        filteredDesigns.length === 0 ? (
          <Card variant="outlined">
            <CardContent sx={{ py: 6, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">No Colors match active filters.</Typography>
            </CardContent>
          </Card>
        ) : (
          <Stack spacing={2}>
            {filteredDesigns.map((d) => (
              <Card key={d.program_id} variant="outlined">
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                  <Typography variant="body1" sx={{ fontWeight: 700, mb: 1.25 }}>
                    Design {d.program_code}
                    <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                      {d.party_name || 'No Party'} · {d.total_colors} color(s)
                    </Typography>
                  </Typography>
                  <Stack spacing={1}>
                    {d.colors.map((c) => (
                      <ColorDetailsCard
                        key={c.key}
                        design={d}
                        color={c}
                        issueSummary={buildColorIssueSummary({
                          programId: d.program_id,
                          programColorId: c.program_color_id,
                          neckDupattaIssues: ndIssues,
                          handworkIssues: hwIssues,
                        })}
                        isAdmin={isAdmin}
                        expanded={expandedColors.has(c.key)}
                        onToggle={() => toggleKey(setExpandedColors, c.key)}
                        onIssueMaterial={(des, col) => setIssueTarget({ design: des, color: col })}
                        showIssueButton={showLegacyGodownUi}
                        onSetMainFabric={handleSetMainFabric}
                        mainFabricByColorId={mainFabricByColorId}
                      />
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )
      ) : /* DEFAULT: DESIGN-WISE EXPANDABLE LIST */
        filteredDesigns.length === 0 ? (
          <Card variant="outlined">
            <CardContent sx={{ py: 8, textAlign: 'center' }}>
              <Typography variant="h4" sx={{ mb: 1 }}>No Designs Found</Typography>
              <Typography variant="body2" color="text.secondary">
                No active Designs match your search or filter.
              </Typography>
            </CardContent>
          </Card>
        ) : (
          <Stack spacing={1.75}>
            {filteredDesigns.map((d) => {
              const isOpen = expandedDesigns.has(d.program_id);
              const badge = designStatusMeta(d.status);
              const flow = flowByDesignId.get(d.program_id);
              const pendingWorkCount = (flow?.neck?.embroidery_pending_meters > 0 ? 1 : 0) +
                (flow?.neck?.khatli_pending_meters > 0 ? 1 : 0) +
                (flow?.dupatta?.embroidery_pending_meters > 0 ? 1 : 0) +
                (flow?.neck?.handwork_pending_pcs > 0 ? 1 : 0);

              return (
                <Card
                  key={d.program_id}
                  variant="outlined"
                  sx={{
                    overflow: 'hidden',
                    borderLeft: '3px solid',
                    borderLeftColor:
                      d.status === 'RECEIVED' ? 'success.main' : d.status === 'PARTIAL' ? 'warning.main' : 'divider',
                  }}
                >
                  <CardContent
                    onClick={() => {
                      if (typeof onSelectDesign === 'function') onSelectDesign(d.program_id);
                      else toggleKey(setExpandedDesigns, d.program_id);
                    }}
                    sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } }, cursor: 'pointer' }}
                  >
                    <Stack
                      direction={{ xs: 'column', md: 'row' }}
                      spacing={1.25}
                      sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', md: 'center' } }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
                        <IconButton
                          size="small"
                          aria-label={isOpen ? 'Collapse Design' : 'Expand Design'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleKey(setExpandedDesigns, d.program_id);
                          }}
                          sx={{ p: 0.25, mt: 0.25 }}
                        >
                          {isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                        </IconButton>
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="body1" sx={{ fontWeight: 700 }}>
                              Design {d.program_code}
                            </Typography>
                            <Chip size="small" label={badge.label} color={badge.color} variant="outlined" />
                            {showLegacyGodownUi && pendingWorkCount > 0 && (
                              <Chip size="small" label={`${pendingWorkCount} work pending`} color="info" variant="outlined" />
                            )}
                          </Stack>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                            {d.party_name || 'No Party'} · Colors: {d.received_colors}/{d.total_colors} received
                            {d.pending_colors > 0 ? ` · ${d.pending_colors} pending` : ''}
                            {(() => {
                              const rolls = d.colors.reduce((s, c) => s + Number(c.received_roll_count || c.roll_count || 0), 0);
                              const fts = [...new Set(d.colors.flatMap((c) => (c.fabric_type_groups || []).map((fg) => fg.fabric_type)))];
                              const parts = [];
                              if (fts.length > 0) parts.push(`Fabric: ${fts.join(', ')}`);
                              if (rolls > 0) parts.push(`${rolls} ${rolls === 1 ? 'Roll' : 'Rolls'}`);
                              return parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
                            })()}
                          </Typography>
                        </Box>
                      </Stack>

                      <Stack direction="row" spacing={{ xs: 1.75, sm: 2.5 }} sx={{ flexWrap: 'wrap', rowGap: 0.75, pl: { xs: 4, md: 0 }, alignItems: 'center' }}>
                        <StatPair label="Available" value={formatMeters(d.general_meters + d.neck_meters + d.dupatta_meters)} tone="primary.main" />
                        {d.neck_meters > 0 && <StatPair label="Neck" value={formatMeters(d.neck_meters)} tone="info.main" />}
                        {d.dupatta_meters > 0 && <StatPair label="Dupatta" value={formatMeters(d.dupatta_meters)} tone="warning.main" />}
                        {d.neck_pcs > 0 && <StatPair label="Neck PCS" value={`${d.neck_pcs} PCS`} tone="secondary.main" />}
                        {d.dupatta_pcs > 0 && <StatPair label="Dupatta PCS" value={`${d.dupatta_pcs} PCS`} tone="warning.main" />}
                        {typeof onSelectDesign === 'function' && (
                          <Button
                            size="small"
                            variant="outlined"
                            color="inherit"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDesign(d.program_id);
                            }}
                            sx={{ borderColor: 'divider', minHeight: 30, textTransform: 'none' }}
                          >
                            View Details
                          </Button>
                        )}
                      </Stack>
                    </Stack>
                  </CardContent>

                  <Collapse in={isOpen} timeout="auto" unmountOnExit>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 }, backgroundColor: 'surfaceMuted', borderTop: '1px solid', borderColor: 'divider' }}>
                      {/* Design Detail Metadata Inside Godown */}
                      <Grid container spacing={1.5} sx={{ mb: 2, p: 1.5, borderRadius: '8px', backgroundColor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Design Date" value={formatDisplayDate(d.program_date)} />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Length" value={d.length_type ? (d.length_type === 'SHORT' ? 'Short' : 'Long') : '—'} />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Total PCS" value={d.total_pcs !== null && d.total_pcs !== undefined ? `${d.total_pcs} PCS` : '—'} tone="primary.main" />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Total Colors" value={`${d.total_colors}`} />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Received" value={`${d.received_colors}`} tone="success.main" />
                        </Grid>
                        <Grid size={{ xs: 6, sm: 3, md: 2 }}>
                          <StatPair label="Pending" value={`${d.pending_colors}`} tone={d.pending_colors > 0 ? 'warning.main' : 'text.secondary'} />
                        </Grid>
                      </Grid>

                      {showLegacyGodownUi && <ComponentFlowPanel flow={flow} />}

                      {d.colors.length === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          No Program Colors added to Design {d.program_code} yet.
                        </Typography>
                      ) : (
                        <Stack spacing={1}>
                          {d.colors.map((c) => (
                            <ColorDetailsCard
                              key={c.key}
                              design={d}
                              color={c}
                              issueSummary={showLegacyGodownUi ? buildColorIssueSummary({
                                programId: d.program_id,
                                programColorId: c.program_color_id,
                                neckDupattaIssues: ndIssues,
                                handworkIssues: hwIssues,
                              }) : null}
                              isAdmin={isAdmin}
                              expanded={expandedColors.has(c.key)}
                              onToggle={() => toggleKey(setExpandedColors, c.key)}
                              onIssueMaterial={(des, col) => setIssueTarget({ design: des, color: col })}
                              showIssueButton={showLegacyGodownUi}
                              onSetMainFabric={handleSetMainFabric}
                              mainFabricByColorId={mainFabricByColorId}
                            />
                          ))}
                        </Stack>
                      )}
                    </Box>
                  </Collapse>
                </Card>
              );
            })}
          </Stack>
        )}

      {/* Unified Admin-Only Action Dialogs */}
      {isAdmin && (
        <>
          <IssueMaterialDialog
            open={Boolean(issueTarget)}
            design={issueTarget?.design}
            color={issueTarget?.color}
            allocationService={allocationService}
            neckDupattaService={neckDupattaService}
            handworkService={handworkService}
            onClose={() => setIssueTarget(null)}
            onSaved={(msg) => handleActionComplete(msg)}
          />
          <ReturnEntryDialog
            open={Boolean(returnTargetIssue)}
            issue={returnTargetIssue}
            service={neckDupattaService}
            onClose={() => setReturnTargetIssue(null)}
            onSaved={(r) => {
              setReturnTargetIssue(null);
              handleActionComplete(`Returned ${formatMeters(r?.meter_qty)} to Godown ${r?.material_type || ''}.`);
            }}
          />
          <NeckPcsReceiptDialog
            open={Boolean(neckPcsTargetIssue)}
            issue={neckPcsTargetIssue}
            service={handworkService}
            onClose={() => setNeckPcsTargetIssue(null)}
            onSaved={(r) => {
              setNeckPcsTargetIssue(null);
              handleActionComplete(`Recorded ${r?.pcs_qty || 0} Returned Neck PCS into Godown.`);
            }}
          />
          <DupattaPcsReceiptDialog
            open={Boolean(dupattaPcsTargetIssue)}
            issue={dupattaPcsTargetIssue}
            service={productionIssueService}
            onClose={() => setDupattaPcsTargetIssue(null)}
            onSaved={(r) => {
              setDupattaPcsTargetIssue(null);
              handleActionComplete(`Recorded ${r?.pcs_qty || 0} Returned Dupatta PCS into Godown.`);
            }}
          />
          <HandworkReceiveDialog
            open={Boolean(hwReceiveTargetIssue)}
            issue={hwReceiveTargetIssue}
            service={handworkService}
            onClose={() => setHwReceiveTargetIssue(null)}
            onSaved={(r) => {
              setHwReceiveTargetIssue(null);
              handleActionComplete(`Received ${r?.received_pcs || 0} Neck PCS back from Handwork.`);
            }}
          />
        </>
      )}
    </Box>
  );
}
