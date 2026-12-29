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
      setError(progRes.error.message || 'Unable to load Designs for Dashboard.');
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

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<DashboardOutlinedIcon fontSize="small" />}
        title="Dashboard"
        subtitle="Live overview of Designs, Colors, Godown availability, Neck/Dupatta work, and Cutting status."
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
        <Stack spacing={2.5}>
          {/* 1. Core Summary Metric Cards */}
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
              <MetricTile
                icon={<StyleOutlinedIcon sx={{ fontSize: 16 }} />}
                label="Total Designs"
                value={summary.totalDesigns}
                sublabel="Active designs"
                tone="blue"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
              <MetricTile
                icon={<ColorLensOutlinedIcon sx={{ fontSize: 16 }} />}
                label="Total Colors"
                value={summary.totalColors}
                sublabel="Across all designs"
                tone="lavender"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
              <MetricTile
                icon={<WarehouseOutlinedIcon sx={{ fontSize: 16 }} />}
                label="Godown Stock"
                value={canViewStock ? `${designsWithStockCount}` : '—'}
                sublabel={canViewStock ? 'Designs with stock' : 'Restricted'}
                tone="green"
                onClick={canViewStock ? () => onNavigate?.('godown') : undefined}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
              <MetricTile
                icon={<HourglassEmptyOutlinedIcon sx={{ fontSize: 16 }} />}
                label="Pending Fabric"
                value={canViewStock ? `${designsPendingFabricCount}` : '—'}
                sublabel={canViewStock ? 'Designs awaiting fabric' : 'Restricted'}
                tone="amber"
                onClick={canViewStock ? () => onNavigate?.('godown') : undefined}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>
              <MetricTile
                icon={<ContentCutOutlinedIcon sx={{ fontSize: 16 }} />}
                label="Cutting Status"
                value={summary.sentToCutting}
                sublabel="Sent to Cutting"
                tone="neutral"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
          </Grid>

          {/* 2. Pending Work (Neck & Dupatta strictly separate) */}
          {canViewStock && (
            <SectionCard
              title="Pending Neck & Dupatta Work"
              subtitle="Click any metric to jump straight to Issue or Return Material."
              icon={<OutboundOutlinedIcon fontSize="small" />}
              headerTone="white"
            >
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 6, md: 3 }}>
                  <MetricTile
                    label="Pending Neck Issue"
                    value={summary.pendingNeckIssue}
                    sublabel="Ready in Godown"
                    tone="blue"
                    onClick={() => onNavigate?.('issue-material')}
                  />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <MetricTile
                    label="Pending Dupatta Issue"
                    value={summary.pendingDupattaIssue}
                    sublabel="Ready in Godown"
                    tone="lavender"
                    onClick={() => onNavigate?.('issue-material')}
                  />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <MetricTile
                    label="Pending Neck Return"
                    value={summary.pendingNeckReturn}
                    sublabel="At Embroidery / Khatli"
                    tone="amber"
                    onClick={() => onNavigate?.('return-material')}
                  />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <MetricTile
                    label="Pending Dupatta Return"
                    value={summary.pendingDupattaReturn}
                    sublabel="At Embroidery"
                    tone="amber"
                    onClick={() => onNavigate?.('return-material')}
                  />
                </Grid>
              </Grid>
            </SectionCard>
          )}

          {/* 3. Quick Access Shortcuts */}
          <SectionCard
            title="Quick Access"
            subtitle="Jump directly to everyday factory workflows."
            headerTone="white"
          >
            <Grid container spacing={1.25}>
              {isAdmin && (
                <>
                  <Grid size={{ xs: 6, sm: 4, md: 2 }}>
                    <Button
                      fullWidth
                      variant="contained"
                      startIcon={<AddBoxOutlinedIcon fontSize="small" />}
                      onClick={() => onNavigate?.('new')}
                      sx={{ minHeight: 42 }}
                    >
                      New Design
                    </Button>
                  </Grid>
                  <Grid size={{ xs: 6, sm: 4, md: 2 }}>
                    <Button
                      fullWidth
                      variant="outlined"
                      color="inherit"
                      startIcon={<Inventory2OutlinedIcon fontSize="small" />}
                      onClick={() => onNavigate?.('fabric-entry')}
                      sx={{ minHeight: 42 }}
                    >
                      Fabric Entry
                    </Button>
                  </Grid>
                </>
              )}
              <Grid size={{ xs: 6, sm: 4, md: isAdmin ? 2 : 3 }}>
                <Button
                  fullWidth
                  variant="outlined"
                  color="inherit"
                  startIcon={<ListAltOutlinedIcon fontSize="small" />}
                  onClick={() => onNavigate?.('list')}
                  sx={{ minHeight: 42 }}
                >
                  Designs
                </Button>
              </Grid>
              {canViewStock && (
                <>
                  <Grid size={{ xs: 6, sm: 4, md: isAdmin ? 2 : 3 }}>
                    <Button
                      fullWidth
                      variant="outlined"
                      color="inherit"
                      startIcon={<WarehouseOutlinedIcon fontSize="small" />}
                      onClick={() => onNavigate?.('godown')}
                      sx={{ minHeight: 42 }}
                    >
                      Godown
                    </Button>
                  </Grid>
                  <Grid size={{ xs: 6, sm: 4, md: isAdmin ? 2 : 3 }}>
                    <Button
                      fullWidth
                      variant="outlined"
                      color="inherit"
                      startIcon={<OutboundOutlinedIcon fontSize="small" />}
                      onClick={() => onNavigate?.('issue-material')}
                      sx={{ minHeight: 42 }}
                    >
                      Issue
                    </Button>
                  </Grid>
                  <Grid size={{ xs: 6, sm: 4, md: isAdmin ? 2 : 3 }}>
                    <Button
                      fullWidth
                      variant="outlined"
                      color="inherit"
                      startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                      onClick={() => onNavigate?.('return-material')}
                      sx={{ minHeight: 42 }}
                    >
                      Return
                    </Button>
                  </Grid>
                </>
              )}
            </Grid>
          </SectionCard>

          {/* 4. Design-wise Stock Overview & Recent Activities */}
          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, lg: canViewStock ? 7 : 12 }}>
              <SectionCard
                title="Design-wise Stock Overview"
                subtitle="Available fabric types and color counts per Design."
                headerTone="white"
                headerRight={
                  <Button
                    size="small"
                    endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 15 }} />}
                    onClick={() => onNavigate?.('list')}
                  >
                    Design Register
                  </Button>
                }
              >
                {designStockOverview.length === 0 ? (
                  <EmptyState
                    icon={<StyleOutlinedIcon />}
                    title="No Designs Yet"
                    description="Create your first Design to track colors, fabric receipts, and production status."
                  />
                ) : (
                  <Stack spacing={1.25}>
                    {designStockOverview.map((d) => (
                      <Box
                        key={d.program_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectDesign?.(d.program_id)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(d.program_id)}
                        sx={{
                          p: 1.5,
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          borderLeft: `3px solid ${d.has_stock ? ERP_TONES.green.accent : ERP_TONES.amber.accent}`,
                          backgroundColor: '#ffffff',
                          cursor: 'pointer',
                          transition: 'background-color 140ms ease, border-color 140ms ease',
                          '&:hover': {
                            backgroundColor: '#f8fafc',
                            borderColor: '#cbd5e1',
                          },
                        }}
                      >
                        <Stack
                          direction={{ xs: 'column', sm: 'row' }}
                          spacing={0.75}
                          sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
                        >
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="body1" sx={{ fontWeight: 800, color: '#0f172a' }}>
                              Design {d.program_code}
                            </Typography>
                            {d.party_name && (
                              <Typography variant="caption" color="text.secondary">
                                · {d.party_name}
                              </Typography>
                            )}
                          </Stack>
                          <StatusPill
                            label={d.has_stock ? 'Stock Available' : 'Fabric Pending'}
                            tone={d.has_stock ? 'green' : 'amber'}
                            icon={
                              d.has_stock
                                ? <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 14 }} />
                                : <HourglassEmptyOutlinedIcon sx={{ fontSize: 14 }} />
                            }
                          />
                        </Stack>

                        <Stack direction="row" spacing={0.75} sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.5, alignItems: 'center' }}>
                          {d.fabric_types.length > 0 ? (
                            d.fabric_types.map((ft) => (
                              <Chip
                                key={ft}
                                size="small"
                                label={ft}
                                sx={{
                                  backgroundColor: ERP_TONES.blue.bg,
                                  color: ERP_TONES.blue.text,
                                  border: `1px solid ${ERP_TONES.blue.border}`,
                                  fontWeight: 600,
                                  height: 22,
                                }}
                              />
                            ))
                          ) : (
                            <Typography variant="caption" color="text.secondary">
                              No fabric received yet
                            </Typography>
                          )}
                        </Stack>

                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                          Colors: <Box component="span" sx={{ fontWeight: 700, color: '#334155' }}>{d.color_count}</Box>
                          {d.color_names.length > 0 ? ` — ${d.color_names.join(', ')}` : ''}
                        </Typography>
                      </Box>
                    ))}
                  </Stack>
                )}
              </SectionCard>
            </Grid>

            {canViewStock && (
              <Grid size={{ xs: 12, lg: 5 }}>
                <SectionCard
                  title="Recent Material Issues"
                  subtitle="Latest Neck & Dupatta issue activity."
                  icon={<HistoryOutlinedIcon fontSize="small" />}
                  headerTone="white"
                  headerRight={
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 15 }} />}
                      onClick={() => onNavigate?.('issue-material')}
                    >
                      View All
                    </Button>
                  }
                >
                  {recentActivities.length === 0 ? (
                    <Box
                      sx={{
                        py: 4,
                        px: 2,
                        textAlign: 'center',
                        borderRadius: '10px',
                        backgroundColor: '#f8fafc',
                        border: '1px dashed #cbd5e1',
                      }}
                    >
                      <Typography variant="body2" color="text.secondary">
                        No recent material issues recorded yet.
                      </Typography>
                    </Box>
                  ) : (
                    <Stack spacing={1}>
                      {recentActivities.map((item) => {
                        const isDup = item.material_type === 'DUPATTA';
                        return (
                          <Box
                            key={item.id}
                            sx={{
                              p: 1.25,
                              borderRadius: '10px',
                              border: '1px solid #e2e8f0',
                              backgroundColor: isDup ? ERP_TONES.lavender.bg : ERP_TONES.blue.bg,
                              borderColor: isDup ? ERP_TONES.lavender.border : ERP_TONES.blue.border,
                            }}
                          >
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                              <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>
                                Design {item.program_code} · {item.color_name || '—'}
                              </Typography>
                              <Typography
                                variant="body2"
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
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                              {isDup ? 'Dupatta' : 'Neck'} → {item.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · {formatDisplayDate(item.issue_date)}
                            </Typography>
                          </Box>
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
