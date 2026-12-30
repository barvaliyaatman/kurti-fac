import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Grid,
  Stack,
  Typography,
} from '@mui/material';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ColorLensOutlinedIcon from '@mui/icons-material/ColorLensOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import HourglassEmptyOutlinedIcon from '@mui/icons-material/HourglassEmptyOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import {
  ERP_TONES,
  EmptyState,
  LoadingState,
  MetricTile,
  PageHeader,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultColorService from '../../services/colorService.js';
import defaultCuttingService from '../../services/cuttingService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import { buildDashboardOverview } from '../../services/workflowSummaryService.js';

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * ERP Dashboard:
 *  - Modern textile ERP summary tiles derived strictly from live Supabase data.
 *  - NO cross-design meter totals on Dashboard; NO completed-cutting count.
 *  - Recent Activities derived strictly from real issue records when available.
 *  - Role-aware Quick Access shortcuts.
 */
export default function DashboardPage({
  role,
  onNavigate,
  onSelectDesign,
  programService = defaultProgramService,
  colorService = defaultColorService,
  godownService = defaultGodownService,
  neckDupattaService = defaultNeckDupattaService,
  cuttingService = defaultCuttingService,
  refreshKey = 0,
}) {
  const isAdmin = role === 'ADMIN';
  const canViewStock = role === 'ADMIN' || role === 'OWNER';

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cuttingStatuses, setCuttingStatuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    const [progRes, colRes, stockRes, issueRes, cutRes] = await Promise.all([
      programService.listPrograms(),
      colorService.listAllProgramColors(),
      canViewStock ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewStock ? neckDupattaService.listIssues() : Promise.resolve({ data: [], error: null }),
      cuttingService.listCuttingStatuses(),
    ]);

    if (progRes.error) {
      setError(friendlyErrorMessage(progRes.error, 'Unable to load Designs right now. Please tap Retry.'));
      setPrograms([]);
    } else {
      setPrograms(progRes.data || []);
    }

    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCuttingStatuses(cutRes?.error ? [] : (cutRes?.data || []));
    setLoading(false);
  }, [canViewStock, programService, colorService, godownService, neckDupattaService, cuttingService]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshKey]);

  const { summary, designStockOverview } = useMemo(
    () =>
      buildDashboardOverview({
        programs,
        programColors,
        godownRows,
        issues,
        cuttingStatuses,
      }),
    [programs, programColors, godownRows, issues, cuttingStatuses]
  );

  const designsWithStockCount = useMemo(
    () => designStockOverview.filter((d) => d.has_stock).length,
    [designStockOverview]
  );
  const designsPendingFabricCount = useMemo(
    () => Math.max(designStockOverview.length - designsWithStockCount, 0),
    [designStockOverview.length, designsWithStockCount]
  );

  const recentActivities = useMemo(() => {
    if (!canViewStock || !Array.isArray(issues) || issues.length === 0) return [];
    return [...issues]
      .sort((a, b) =>
        (b.created_at || b.issue_date || '').localeCompare(a.created_at || a.issue_date || '')
      )
      .slice(0, 5);
  }, [canViewStock, issues]);

  const pendingTasks = useMemo(() => {
    const tasks = [];
    if (canViewStock && designsPendingFabricCount > 0) {
      tasks.push({
        id: 'need-fabric',
        tone: 'amber',
        title: `${designsPendingFabricCount} ${designsPendingFabricCount === 1 ? 'Design needs' : 'Designs need'} fabric`,
        subtitle: isAdmin ? 'Record incoming rolls and bill details.' : 'Waiting for fabric entry.',
        actionLabel: isAdmin ? 'Add Fabric' : 'View Godown',
        target: isAdmin ? 'fabric-entry' : 'godown',
        icon: <Inventory2OutlinedIcon sx={{ fontSize: 16 }} />,
      });
    }
    if (canViewStock && (summary.pendingNeckIssue > 0 || summary.pendingDupattaIssue > 0)) {
      tasks.push({
        id: 'issue-material',
        tone: 'blue',
        title: `${summary.pendingNeckIssue} Neck · ${summary.pendingDupattaIssue} Dupatta to issue`,
        subtitle: 'Ready to send for Embroidery or Khatli work.',
        actionLabel: isAdmin ? 'Issue Material' : 'View Pending',
        target: 'issue-material',
        icon: <OutboundOutlinedIcon sx={{ fontSize: 16 }} />,
      });
    }
    if (canViewStock && (summary.pendingNeckReturn > 0 || summary.pendingDupattaReturn > 0)) {
      tasks.push({
        id: 'return-material',
        tone: 'lavender',
        title: `${summary.pendingNeckReturn} Neck · ${summary.pendingDupattaReturn} Dupatta pending return`,
        subtitle: 'Record material received back at Godown.',
        actionLabel: isAdmin ? 'Receive Material' : 'View Returns',
        target: 'return-material',
        icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 16 }} />,
      });
    }
    return tasks;
  }, [canViewStock, isAdmin, designsPendingFabricCount, summary.pendingNeckIssue, summary.pendingDupattaIssue, summary.pendingNeckReturn, summary.pendingDupattaReturn]);

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<DashboardOutlinedIcon fontSize="small" />}
        title="Dashboard"
        subtitle={
          isAdmin
            ? 'See what work is pending and jump straight into the next step.'
            : role === 'OWNER'
              ? 'Live factory overview of Designs, stock availability, and pending work.'
              : 'View your Designs and open details with one tap.'
        }
        tone="blue"
        actions={
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadDashboard}
            disabled={loading}
          >
            Refresh
          </Button>
        }
      />

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadDashboard}>Retry</Button>}
          sx={{ mb: 2.5 }}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <LoadingState label="Loading Dashboard..." />
      ) : (
        <Stack spacing={1.5}>
          {/* 1. Core Summary Metric Cards — compact, uniform height */}
          <Grid container spacing={1}>
            <Grid size={{ xs: 4, sm: 4, md: 2.4 }}>
              <MetricTile
                label="Designs"
                value={summary.totalDesigns}
                tone="blue"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 4, sm: 4, md: 2.4 }}>
              <MetricTile
                label="Colors"
                value={summary.totalColors}
                tone="lavender"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 4, sm: 4, md: 2.4 }}>
              <MetricTile
                label="In Stock"
                value={canViewStock ? `${designsWithStockCount}` : '—'}
                tone="green"
                onClick={canViewStock ? () => onNavigate?.('godown') : undefined}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
              <MetricTile
                label="Pending Fabric"
                value={canViewStock ? `${designsPendingFabricCount}` : '—'}
                tone="amber"
                onClick={canViewStock ? () => onNavigate?.('godown') : undefined}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
              <MetricTile
                label="Sent to Cutting"
                value={summary.sentToCutting}
                tone="neutral"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
          </Grid>

          {/* 2. Task-Based Next Steps — tells users immediately what to do next */}
          {canViewStock && (
            <SectionCard
              title={pendingTasks.length > 0 ? `What Needs Attention (${pendingTasks.length})` : 'Pending Work'}
              subtitle={pendingTasks.length > 0 ? 'Tap an action to go straight to that task.' : ''}
              icon={pendingTasks.length > 0 ? <HourglassEmptyOutlinedIcon sx={{ fontSize: 16 }} /> : <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
              headerTone={pendingTasks.length > 0 ? 'amber' : 'green'}
              contentSx={{ p: { xs: 1, sm: 1.25 }, '&:last-child': { pb: { xs: 1, sm: 1.25 } } }}
            >
              {pendingTasks.length === 0 ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.4 }}>
                  <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 18, color: ERP_TONES.green.accent }} />
                  <Typography variant="body2" sx={{ fontWeight: 600, color: ERP_TONES.green.text }}>
                    All clear! No pending fabric entries, issues, or returns right now.
                  </Typography>
                </Stack>
              ) : (
                <Stack spacing={0.75}>
                  {pendingTasks.map((t) => {
                    const p = ERP_TONES[t.tone] || ERP_TONES.blue;
                    return (
                      <Stack
                        key={t.id}
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={0.85}
                        sx={{
                          px: 1.25,
                          py: 0.9,
                          borderRadius: '8px',
                          backgroundColor: p.bg,
                          border: `1px solid ${p.border}`,
                          borderLeft: `3px solid ${p.accent}`,
                          justifyContent: 'space-between',
                          alignItems: { xs: 'stretch', sm: 'center' },
                        }}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: p.text, lineHeight: 1.2 }}>
                            {t.title}
                          </Typography>
                          <Typography variant="caption" sx={{ color: '#475569', display: 'block', lineHeight: 1.2, mt: 0.2 }}>
                            {t.subtitle}
                          </Typography>
                        </Box>
                        <Button
                          size="small"
                          variant={isAdmin ? 'contained' : 'outlined'}
                          startIcon={t.icon}
                          onClick={() => onNavigate?.(t.target)}
                          sx={{
                            minHeight: 32,
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            alignSelf: { xs: 'flex-start', sm: 'center' },
                            backgroundColor: isAdmin ? undefined : '#ffffff',
                          }}
                        >
                          {t.actionLabel}
                        </Button>
                      </Stack>
                    );
                  })}
                </Stack>
              )}
            </SectionCard>
          )}

          {/* 3. Quick Access — single tight row */}
          <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
            {isAdmin && (
              <>
                <Button size="small" variant="contained" startIcon={<AddBoxOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('new')}>
                  New Design
                </Button>
                <Button size="small" variant="outlined" color="inherit" startIcon={<Inventory2OutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('fabric-entry')}>
                  Add Fabric
                </Button>
              </>
            )}
            <Button size="small" variant="outlined" color="inherit" startIcon={<ListAltOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('list')}>
              View Designs
            </Button>
            {canViewStock && (
              <>
                <Button size="small" variant="outlined" color="inherit" startIcon={<WarehouseOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('godown')}>
                  Godown
                </Button>
                <Button size="small" variant="outlined" color="inherit" startIcon={<OutboundOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('issue-material')}>
                  Issue Material
                </Button>
                <Button size="small" variant="outlined" color="inherit" startIcon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => onNavigate?.('return-material')}>
                  Receive Material
                </Button>
              </>
            )}
          </Stack>

          {/* 4. Compact Design-wise Overview & Recent Issues */}
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 12, lg: canViewStock ? 7 : 12 }}>
              <SectionCard
                title={`Design Overview (${designStockOverview.length})`}
                headerTone="white"
                contentSx={{ p: { xs: 1, sm: 1.25 }, '&:last-child': { pb: { xs: 1, sm: 1.25 } } }}
                headerRight={
                  <Button
                    size="small"
                    endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                    onClick={() => onNavigate?.('list')}
                    sx={{ minHeight: 26, py: 0 }}
                  >
                    All
                  </Button>
                }
              >
                {designStockOverview.length === 0 ? (
                  <EmptyState
                    icon={<StyleOutlinedIcon />}
                    title="No Designs Yet"
                    description="Create a Design to track colors and fabric stock."
                  />
                ) : (
                  <Stack spacing={0.75}>
                    {designStockOverview.map((d) => (
                      <Box
                        key={d.program_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectDesign?.(d.program_id)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(d.program_id)}
                        sx={{
                          px: 1.25,
                          py: 0.9,
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          borderLeft: `3px solid ${d.has_stock ? ERP_TONES.green.accent : ERP_TONES.amber.accent}`,
                          backgroundColor: '#ffffff',
                          cursor: 'pointer',
                          '&:hover': { backgroundColor: '#f8fafc' },
                        }}
                      >
                        <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
                              {d.program_code}
                              {d.party_name ? (
                                <Box component="span" sx={{ fontWeight: 500, color: '#64748b', ml: 0.75 }}>
                                  {d.party_name}
                                </Box>
                              ) : null}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2, mt: 0.2 }}>
                              {d.color_count}C{d.color_names.length > 0 ? ` (${d.color_names.join(', ')})` : ''}
                              {' · '}
                              <Box component="span" sx={{ color: d.fabric_types.length > 0 ? ERP_TONES.blue.text : '#92400e', fontWeight: 600 }}>
                                {d.fabric_types.length > 0 ? d.fabric_types.join(', ') : 'No Fabric'}
                              </Box>
                            </Typography>
                          </Box>
                          <StatusPill
                            label={d.has_stock ? 'Ready' : 'Need Fabric'}
                            tone={d.has_stock ? 'green' : 'amber'}
                          />
                        </Stack>
                      </Box>
                    ))}
                  </Stack>
                )}
              </SectionCard>
            </Grid>

            {canViewStock && (
              <Grid size={{ xs: 12, lg: 5 }}>
                <SectionCard
                  title="Recent Issues"
                  icon={<HistoryOutlinedIcon sx={{ fontSize: 16 }} />}
                  headerTone="white"
                  contentSx={{ p: { xs: 1, sm: 1.25 }, '&:last-child': { pb: { xs: 1, sm: 1.25 } } }}
                  headerRight={
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                      onClick={() => onNavigate?.('issue-material')}
                      sx={{ minHeight: 26, py: 0 }}
                    >
                      All
                    </Button>
                  }
                >
                  {recentActivities.length === 0 ? (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', py: 2.5, textAlign: 'center' }}>
                      No recent material issues yet.
                    </Typography>
                  ) : (
                    <Stack spacing={0.65}>
                      {recentActivities.map((item) => {
                        const isDup = item.material_type === 'DUPATTA';
                        return (
                          <Stack
                            key={item.id}
                            direction="row"
                            spacing={1}
                            sx={{
                              px: 1.15,
                              py: 0.75,
                              borderRadius: '8px',
                              border: '1px solid',
                              backgroundColor: isDup ? ERP_TONES.lavender.bg : ERP_TONES.blue.bg,
                              borderColor: isDup ? ERP_TONES.lavender.border : ERP_TONES.blue.border,
                              justifyContent: 'space-between',
                              alignItems: 'center',
                            }}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a', display: 'block', lineHeight: 1.2 }}>
                                {item.program_code} · {item.color_name || '—'}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.67rem' }}>
                                {isDup ? 'Dupatta' : 'Neck'} → {item.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · {formatDisplayDate(item.issue_date)}
                              </Typography>
                            </Box>
                            <Typography
                              variant="caption"
                              sx={{
                                fontWeight: 800,
                                color: isDup ? ERP_TONES.lavender.text : ERP_TONES.blue.text,
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatMeters(item.meter_qty)}
                            </Typography>
                          </Stack>
                        );
                      })}
                    </Stack>
                  )}
                </SectionCard>
              </Grid>
            )}
          </Grid>
        </Stack>
      )}
    </Box>
  );
}
