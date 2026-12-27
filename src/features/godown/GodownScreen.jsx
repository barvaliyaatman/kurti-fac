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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, {
  buildDesignComponentFlow,
  buildGodownDesignDashboard,
  filterGodownDesigns,
  formatDisplayDate,
  getGodownDashboardMetrics,
  groupFabricRollsBySource,
} from '../../services/godownService.js';
import defaultHandworkService from '../../services/handworkService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';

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
  return `${Number(val || 0).toFixed(2)} m`;
}

function designStatusMeta(status) {
  if (status === 'RECEIVED') return { label: 'Received', color: 'success' };
  if (status === 'PARTIAL') return { label: 'Partially Received', color: 'warning' };
  return { label: 'No Godown Stock', color: 'default' };
}

function StatPair({ label, value, tone = 'text.primary' }) {
  return (
    <Box sx={{ minWidth: { xs: 78, sm: 90 } }}>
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

/**
 * Displays real ledger-backed Neck & Dupatta stock flow separately.
 * Enforces workflow visibility: Embroidery -> Godown -> Handwork -> Godown.
 * Never confuses issued quantities with available Godown stock.
 */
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
        Neck &amp; Dupatta Stock Flow
      </Typography>

      <Stack spacing={1.25} divider={<Divider flexItem />}>
        {neck.has_activity && (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.75, color: 'info.main' }}>
              Neck
            </Typography>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <StatPair label="Available in Godown" value={formatMeters(neck.godown_meters)} tone="primary.main" />
              </Grid>
              {neck.godown_pcs > 0 && (
                <Grid size={{ xs: 6, sm: 3 }}>
                  <StatPair label="Godown PCS" value={`${neck.godown_pcs} PCS`} tone="secondary.main" />
                </Grid>
              )}
              {neck.embroidery_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.15 }}>
                    Embroidery (Meters)
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    Issued {formatMeters(neck.embroidery_issued_meters)} · Returned {formatMeters(neck.embroidery_returned_meters)} ·{' '}
                    <Box component="span" sx={{ color: neck.embroidery_pending_meters > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {formatMeters(neck.embroidery_pending_meters)}
                    </Box>
                  </Typography>
                </Grid>
              )}
              {neck.khatli_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.15 }}>
                    Khatli (Meters)
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    Issued {formatMeters(neck.khatli_issued_meters)} · Returned {formatMeters(neck.khatli_returned_meters)} ·{' '}
                    <Box component="span" sx={{ color: neck.khatli_pending_meters > 0 ? 'warning.main' : 'success.main' }}>
                      Pending {formatMeters(neck.khatli_pending_meters)}
                    </Box>
                  </Typography>
                </Grid>
              )}
              {neck.handwork_issued_pcs > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.15 }}>
                    Handwork (PCS — via Godown)
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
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
            <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.75, color: 'warning.main' }}>
              Dupatta
            </Typography>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <StatPair label="Available in Godown" value={formatMeters(dupatta.godown_meters)} tone="primary.main" />
              </Grid>
              {dupatta.godown_pcs > 0 && (
                <Grid size={{ xs: 6, sm: 3 }}>
                  <StatPair label="Godown PCS" value={`${dupatta.godown_pcs} PCS`} tone="warning.main" />
                </Grid>
              )}
              {dupatta.embroidery_issued_meters > 0 && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.15 }}>
                    Embroidery (Meters)
                  </Typography>
                  <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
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

/**
 * Grouped Fabric Source History (Bill · Supplier · Date · Fabric Type · Rolls · Total).
 * Individual roll meter quantities stay hidden until the user expands a source row.
 */
function ColorFabricSources({ color, expandedSources, onToggleSource }) {
  const sourceEntries = useMemo(() => {
    const out = [];
    for (const fab of color.fabrics || []) {
      const groups = groupFabricRollsBySource(fab.rolls, fab.fabric_type);
      if (groups.length > 0) {
        for (const g of groups) {
          out.push({
            ...g,
            fullKey: `${color.key}::${fab.fabric_type_key}::${g.key}`,
            has_movement_diff: fab.has_movement_diff,
            available_meters: fab.available_meters,
          });
        }
      } else {
        out.push({
          fullKey: `${color.key}::${fab.fabric_type_key}::empty`,
          bill_number: 'Ledger Balance',
          supplier_name: '',
          receipt_date: '',
          fabric_type: fab.fabric_type,
          roll_count: 0,
          total_meters: fab.available_meters,
          rolls: [],
        });
      }
    }
    return out;
  }, [color]);

  if (sourceEntries.length === 0) {
    return (
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', py: 0.75 }}>
        No positive Godown stock recorded for this Color yet.
      </Typography>
    );
  }

  return (
    <Stack spacing={1}>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}
      >
        Fabric Source History
      </Typography>

      {sourceEntries.map((src) => {
        const isOpen = expandedSources.has(src.fullKey);
        const parts = [
          src.bill_number ? `Bill ${src.bill_number}` : null,
          src.supplier_name || null,
          src.receipt_date && src.receipt_date !== '—' ? formatDisplayDate(src.receipt_date) : null,
          src.fabric_type || null,
          src.roll_count > 0 ? `${src.roll_count} ${src.roll_count === 1 ? 'Roll' : 'Rolls'}` : null,
          `Total ${formatMeters(src.total_meters)}`,
        ].filter(Boolean);

        return (
          <Box
            key={src.fullKey}
            sx={{
              px: 1.5,
              py: 1,
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: '6px',
              backgroundColor: 'background.paper',
            }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, gap: 0.75 }}
            >
              <Typography variant="caption" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                {parts.join(' · ')}
              </Typography>

              {src.rolls.length > 0 && (
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => onToggleSource(src.fullKey)}
                  endIcon={isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                  sx={{ minHeight: 26, py: 0, px: 1, fontSize: '0.75rem', flexShrink: 0 }}
                >
                  {isOpen ? 'Hide rolls' : 'Show rolls'}
                </Button>
              )}
            </Stack>

            <Collapse in={isOpen} timeout="auto" unmountOnExit>
              <Box sx={{ mt: 1, pt: 1, borderTop: '1px dashed', borderColor: 'divider' }}>
                <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                  {src.rolls.map((roll) => (
                    <Typography
                      key={roll.id || `${src.fullKey}-${roll.roll_seq}`}
                      variant="caption"
                      sx={{
                        px: 1,
                        py: 0.25,
                        borderRadius: '4px',
                        backgroundColor: 'surfaceMuted',
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      Roll {roll.roll_seq}: {formatMeters(roll.meter_qty)}
                    </Typography>
                  ))}
                </Stack>
              </Box>
            </Collapse>
          </Box>
        );
      })}
    </Stack>
  );
}

function CompactColorRow({ color, expanded, onToggle, expandedSources, onToggleSource }) {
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
          flexDirection: { xs: 'column', sm: 'row' },
          justifyContent: 'space-between',
          alignItems: { xs: 'stretch', sm: 'center' },
          gap: 1,
        }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
          <IconButton
            size="small"
            aria-label={expanded ? 'Collapse fabric sources' : 'Expand fabric sources'}
            sx={{ p: 0.25 }}
          >
            {expanded ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {formatColorText(color)}
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  fontWeight: 600,
                  color: color.has_stock ? 'success.main' : 'warning.main',
                }}
              >
                {color.has_stock ? 'Received' : 'No Godown Stock'}
              </Typography>
            </Stack>
          </Box>
        </Stack>

        <Stack
          direction="row"
          spacing={2}
          sx={{ flexWrap: 'wrap', rowGap: 0.75, pl: { xs: 4, sm: 0 }, alignItems: 'center' }}
        >
          <StatPair label="General" value={formatMeters(color.general_meters)} />
          <StatPair label="Neck" value={formatMeters(color.neck_meters)} tone={color.neck_meters > 0 ? 'info.main' : 'text.secondary'} />
          <StatPair label="Dupatta" value={formatMeters(color.dupatta_meters)} tone={color.dupatta_meters > 0 ? 'warning.main' : 'text.secondary'} />
          {color.neck_pcs > 0 && <StatPair label="Neck PCS" value={`${color.neck_pcs} PCS`} tone="secondary.main" />}
          {color.dupatta_pcs > 0 && <StatPair label="Dupatta PCS" value={`${color.dupatta_pcs} PCS`} tone="warning.main" />}
        </Stack>
      </Box>

      <Collapse in={expanded} timeout="auto" unmountOnExit>
        <Box sx={{ px: 1.5, pb: 1.5, pt: 1.25, backgroundColor: 'surfaceMuted', borderTop: '1px solid', borderColor: 'divider' }}>
          <ColorFabricSources
            color={color}
            expandedSources={expandedSources}
            onToggleSource={onToggleSource}
          />
        </Box>
      </Collapse>
    </Box>
  );
}

/**
 * Design-wise Godown Stock Dashboard (Hierarchy: Design -> Color -> Fabric Source -> optional Rolls).
 * - Uses canonical ledger balances (`rpc_list_godown_stock()`) + real Neck/Dupatta & Handwork issue logs.
 * - Zero Required Meter or expected quantities. Zero chip clutter.
 * - ADMIN: full visibility. OWNER: read-only visibility. CUTTING_MASTER: denied.
 */
export default function GodownScreen({
  role,
  service = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
  refreshKey = 0,
}) {
  const canViewGodown = role === 'ADMIN' || role === 'OWNER';

  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [pendingReceipts, setPendingReceipts] = useState([]);
  const [ndIssues, setNdIssues] = useState([]);
  const [hwIssues, setHwIssues] = useState([]);
  const [loading, setLoading] = useState(canViewGodown);
  const [error, setError] = useState('');
  const [partialNotice, setPartialNotice] = useState('');

  const [activeView, setActiveView] = useState('designs'); // 'designs' | 'colors' | 'pending-colors' | 'pending-stock'
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [expandedDesigns, setExpandedDesigns] = useState(() => new Set());
  const [expandedColors, setExpandedColors] = useState(() => new Set());
  const [expandedSources, setExpandedSources] = useState(() => new Set());

  const loadStock = useCallback(async () => {
    if (!canViewGodown) return;
    setLoading(true);
    setError('');
    setPartialNotice('');

    const [stockRes, progRes, colorRes, pendingRes, ndRes, hwRes] = await Promise.all([
      service.listGodownStock(),
      programService.listPrograms(),
      colorService.listAllProgramColors(),
      fabricService.listFabricReceipts({ status: 'PENDING' }),
      neckDupattaService.listIssues(),
      handworkService.listHandworkIssues(),
    ]);

    const notices = [];
    if (stockRes.error) {
      setGodownRows([]);
      setError(stockRes.error.message || 'Unable to load Godown stock.');
    } else {
      setGodownRows(stockRes.data || []);
    }

    if (progRes.error) {
      setPrograms([]);
      notices.push('Designs could not be loaded completely.');
    } else {
      setPrograms(progRes.data || []);
    }

    if (colorRes.error) {
      setProgramColors([]);
      notices.push('Program Colors could not be loaded completely.');
    } else {
      setProgramColors(colorRes.data || []);
    }

    if (pendingRes.error) {
      setPendingReceipts([]);
      notices.push('Pending Stock receipts could not be loaded.');
    } else {
      setPendingReceipts(pendingRes.data || []);
    }

    setNdIssues(ndRes?.error ? [] : (ndRes?.data || []));
    setHwIssues(hwRes?.error ? [] : (hwRes?.data || []));

    if (notices.length > 0 && !stockRes.error) {
      setPartialNotice(notices.join(' '));
    }

    setLoading(false);
  }, [canViewGodown, service, programService, colorService, fabricService, neckDupattaService, handworkService]);

  useEffect(() => {
    loadStock();
  }, [loadStock, refreshKey]);

  const allDesigns = useMemo(
    () => buildGodownDesignDashboard({ programs, programColors, godownRows }),
    [programs, programColors, godownRows]
  );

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

  const filteredPendingReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pendingReceipts;
    return pendingReceipts.filter((r) => {
      const text = `${r.supplier_name || ''} ${r.bill_number || ''} ${r.color_no || ''} ${r.color_name || ''} ${r.fabric_type || ''}`.toLowerCase();
      return text.includes(q);
    });
  }, [pendingReceipts, search]);

  const pendingStockTotalMeters = useMemo(
    () => Number(pendingReceipts.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0).toFixed(3)),
    [pendingReceipts]
  );

  if (!canViewGodown) {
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
                Only Admin and Owner can view Godown stock.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const toggleSetKey = (setter, key) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const metricCardSx = (selected, accent = 'primary.main') => ({
    cursor: 'pointer',
    border: '1.5px solid',
    borderColor: selected ? accent : 'divider',
    backgroundColor: selected ? 'surfaceMuted' : 'background.paper',
    transition: 'border-color 0.15s ease',
  });

  return (
    <Box sx={{ maxWidth: 1040, mx: 'auto', pb: 12 }}>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Godown Stock
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Design → Color → Fabric Source, from the canonical stock ledger.
          </Typography>
        </Box>

        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<RefreshOutlinedIcon fontSize="small" />}
          onClick={loadStock}
          disabled={loading}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Refresh
        </Button>
      </Stack>

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadStock}>Retry</Button>}
          sx={{ mb: 2.5, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}

      {partialNotice && (
        <Alert severity="warning" sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
          {partialNotice}
        </Alert>
      )}

      {/* 3 Clickable Summary Metrics */}
      <Grid container spacing={1.5} sx={{ mb: 2.5 }}>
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

      {/* Search + Status Filters + Unassigned Pending Stock */}
      <Card sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField
                id="godown-search-all"
                label="Search Design No., Party, Color, or Fabric Type"
                size="small"
                fullWidth
                placeholder="e.g., 2005-2, Red, Roman"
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

            <Stack
              direction="row"
              spacing={0.75}
              sx={{ flexWrap: 'wrap', gap: 0.75, alignItems: 'center', justifyContent: 'space-between' }}
            >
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
                      if (activeView === 'pending-stock') setActiveView('designs');
                    }}
                  />
                ))}
              </Stack>

              <Button
                size="small"
                variant={activeView === 'pending-stock' ? 'contained' : 'outlined'}
                color="warning"
                startIcon={<HourglassTopOutlinedIcon fontSize="small" />}
                onClick={() =>
                  setActiveView((prev) => (prev === 'pending-stock' ? 'designs' : 'pending-stock'))
                }
                sx={{ minHeight: 30, textTransform: 'none' }}
              >
                Pending Stock ({pendingReceipts.length} · {formatMeters(pendingStockTotalMeters)})
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Godown dashboard...
          </Typography>
        </Box>
      ) : activeView === 'pending-stock' ? (
        /* SECTION: Unassigned Pending Stock Receipts */
        <Box>
          <Alert severity="info" sx={{ mb: 2, fontSize: '0.8125rem' }}>
            <strong>Pending Stock</strong> means physically received fabric not yet assigned to a Design. It is separate from Pending Colors.
          </Alert>

          {filteredPendingReceipts.length === 0 ? (
            <Card>
              <CardContent sx={{ py: 6, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {pendingReceipts.length === 0
                    ? 'No unassigned Pending Stock receipts right now.'
                    : 'No Pending Stock receipts match your search.'}
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={1.25}>
              {filteredPendingReceipts.map((r) => {
                const srcKey = `pending::${r.id}`;
                const isOpen = expandedSources.has(srcKey);
                const rolls = Array.isArray(r.roll_meters) ? r.roll_meters : [];
                return (
                  <Card key={r.id} variant="outlined" sx={{ borderLeft: '3px solid', borderLeftColor: 'warning.main' }}>
                    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, gap: 1 }}
                      >
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 700 }}>
                            {formatColorText(r)} · {r.fabric_type}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            Bill {r.bill_number} · {r.supplier_name} · {formatDisplayDate(r.receipt_date)} · {rolls.length || 1} Roll(s)
                          </Typography>
                        </Box>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: 'warning.main' }}>
                            {formatMeters(r.meter_qty)}
                          </Typography>
                          {rolls.length > 0 && (
                            <Button
                              size="small"
                              color="inherit"
                              onClick={() => toggleSetKey(setExpandedSources, srcKey)}
                              sx={{ minHeight: 26, fontSize: '0.75rem' }}
                            >
                              {isOpen ? 'Hide rolls' : 'Show rolls'}
                            </Button>
                          )}
                        </Stack>
                      </Stack>
                      <Collapse in={isOpen} timeout="auto" unmountOnExit>
                        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.5, mt: 1.25, pt: 1, borderTop: '1px dashed', borderColor: 'divider' }}>
                          {rolls.map((m, idx) => (
                            <Typography
                              key={m.id || `${r.id}-roll-${idx}`}
                              variant="caption"
                              sx={{ px: 1, py: 0.25, borderRadius: '4px', backgroundColor: 'surfaceMuted', fontWeight: 600 }}
                            >
                              Roll {idx + 1}: {formatMeters(m.meter_qty)}
                            </Typography>
                          ))}
                        </Stack>
                      </Collapse>
                    </CardContent>
                  </Card>
                );
              })}
            </Stack>
          )}
        </Box>
      ) : activeView === 'pending-colors' ? (
        /* SECTION: Pending Colors */
        <Box>
          <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
            Program Colors with <strong>no positive Godown stock</strong> in any category. No Required Meter is assumed.
          </Alert>

          {metrics.pendingColorList.length === 0 ? (
            <Card>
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
                            No Godown Stock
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
        /* SECTION: Total Colors Grouped by Design */
        filteredDesigns.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 6, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No Colors match the active filters.
              </Typography>
            </CardContent>
          </Card>
        ) : (
          <Stack spacing={2}>
            {filteredDesigns.map((d) => (
              <Card key={d.program_id} variant="outlined">
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 1.25 }}>
                    <Typography variant="body1" sx={{ fontWeight: 700 }}>
                      Design {d.program_code}
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        {d.party_name || 'No Party'}
                      </Typography>
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {d.total_colors} color(s)
                    </Typography>
                  </Stack>

                  {d.colors.length === 0 ? (
                    <Typography variant="caption" color="text.secondary">
                      No Program Colors added yet.
                    </Typography>
                  ) : (
                    <Stack spacing={1}>
                      {d.colors.map((c) => (
                        <CompactColorRow
                          key={c.key}
                          color={c}
                          expanded={expandedColors.has(c.key)}
                          onToggle={() => toggleSetKey(setExpandedColors, c.key)}
                          expandedSources={expandedSources}
                          onToggleSource={(k) => toggleSetKey(setExpandedSources, k)}
                        />
                      ))}
                    </Stack>
                  )}
                </CardContent>
              </Card>
            ))}
          </Stack>
        )
      ) : /* DEFAULT: Clean Expandable Design-Wise List */
        filteredDesigns.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 8, textAlign: 'center' }}>
              <Typography variant="h4" sx={{ mb: 1 }}>
                No Designs Found
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {allDesigns.length === 0
                  ? 'No active Designs or Godown stock found yet.'
                  : 'No Designs match your search or status filter.'}
              </Typography>
            </CardContent>
          </Card>
        ) : (
          <Stack spacing={1.75}>
            {filteredDesigns.map((d) => {
              const isOpen = expandedDesigns.has(d.program_id);
              const badge = designStatusMeta(d.status);
              const flow = flowByDesignId.get(d.program_id);

              return (
                <Card
                  key={d.program_id}
                  variant="outlined"
                  sx={{
                    overflow: 'hidden',
                    borderLeft: '3px solid',
                    borderLeftColor:
                      d.status === 'RECEIVED'
                        ? 'success.main'
                        : d.status === 'PARTIAL'
                          ? 'warning.main'
                          : 'divider',
                  }}
                >
                  <CardContent
                    onClick={() => toggleSetKey(setExpandedDesigns, d.program_id)}
                    sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } }, cursor: 'pointer' }}
                  >
                    <Stack
                      direction={{ xs: 'column', md: 'row' }}
                      spacing={1.5}
                      sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', md: 'center' } }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', minWidth: 0 }}>
                        <IconButton
                          size="small"
                          aria-label={isOpen ? 'Collapse Design details' : 'Expand Design details'}
                          sx={{ p: 0.25, mt: 0.25 }}
                        >
                          {isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                        </IconButton>
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="body1" sx={{ fontWeight: 700 }}>
                              Design {d.program_code}
                            </Typography>
                            <Chip size="small" label={badge.label} color={badge.color} variant="outlined" />
                          </Stack>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                            {d.party_name || 'No Party'} · {d.received_colors}/{d.total_colors} colors received
                          </Typography>
                        </Box>
                      </Stack>

                      <Stack
                        direction="row"
                        spacing={{ xs: 2, sm: 3 }}
                        sx={{ flexWrap: 'wrap', rowGap: 1, pl: { xs: 4, md: 0 } }}
                      >
                        <StatPair label="General" value={formatMeters(d.general_meters)} />
                        <StatPair label="Neck" value={formatMeters(d.neck_meters)} tone={d.neck_meters > 0 ? 'info.main' : 'text.secondary'} />
                        <StatPair label="Dupatta" value={formatMeters(d.dupatta_meters)} tone={d.dupatta_meters > 0 ? 'warning.main' : 'text.secondary'} />
                        {d.neck_pcs > 0 && <StatPair label="Neck PCS" value={`${d.neck_pcs} PCS`} tone="secondary.main" />}
                        {d.dupatta_pcs > 0 && <StatPair label="Dupatta PCS" value={`${d.dupatta_pcs} PCS`} tone="warning.main" />}
                      </Stack>
                    </Stack>
                  </CardContent>

                  <Collapse in={isOpen} timeout="auto" unmountOnExit>
                    <Box sx={{ p: { xs: 1.5, sm: 2.5 }, backgroundColor: 'surfaceMuted', borderTop: '1px solid', borderColor: 'divider' }}>
                      <ComponentFlowPanel flow={flow} />

                      {d.colors.length === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          No Program Colors added to Design {d.program_code} yet.
                        </Typography>
                      ) : (
                        <Stack spacing={1}>
                          {d.colors.map((c) => (
                            <CompactColorRow
                              key={c.key}
                              color={c}
                              expanded={expandedColors.has(c.key)}
                              onToggle={() => toggleSetKey(setExpandedColors, c.key)}
                              expandedSources={expandedSources}
                              onToggleSource={(k) => toggleSetKey(setExpandedSources, k)}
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
    </Box>
  );
}
