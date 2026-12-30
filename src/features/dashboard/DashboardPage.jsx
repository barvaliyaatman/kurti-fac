import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Grid,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import {
  ERP_TONES,
  EmptyState,
  GroupedSheet,
  ListRow,
  LoadingState,
  SectionHeading,
  StatBand,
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

function QuickActionTile({ icon, label, tone = 'blue', onClick }) {
  const p = ERP_TONES[tone] || ERP_TONES.blue;
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick?.()}
      sx={{
        p: { xs: 1.1, sm: 1.35 },
        borderRadius: '14px',
        backgroundColor: '#ffffff',
        border: '1px solid #e6e8ec',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0.75,
        cursor: 'pointer',
        textAlign: 'center',
        minHeight: 74,
        transition: 'background-color 120ms ease, border-color 120ms ease, transform 90ms ease',
        '&:hover': { backgroundColor: '#f8f9fb', borderColor: '#d2d6dc' },
        '&:active': { transform: 'scale(0.98)' },
      }}
    >
      <Box
        sx={{
          width: 34,
          height: 34,
          borderRadius: '10px',
          backgroundColor: p.bg,
          color: p.accent,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {icon}
      </Box>
      <Typography
        variant="caption"
        sx={{
          fontWeight: 700,
          color: '#0f172a',
          fontSize: '0.72rem',
          lineHeight: 1.15,
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}

/**
 * Native Android-style Factory Hub Dashboard:
 *  - Clean unified StatBand (zero rainbow boxes, zero cross-design meter totals)
 *  - Thumb-friendly 4-tile Quick Actions row
 *  - Single GroupedSheet task queue telling staff immediately what needs attention
 *  - Single GroupedSheet Design Overview & Recent Issues timelines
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
      .slice(0, 6);
  }, [canViewStock, issues]);

  const pendingTasks = useMemo(() => {
    const tasks = [];
    if (canViewStock && designsPendingFabricCount > 0) {
      tasks.push({
        id: 'need-fabric',
        tone: 'amber',
        title: `${designsPendingFabricCount} ${designsPendingFabricCount === 1 ? 'Design needs' : 'Designs need'} fabric`,
        subtitle: isAdmin ? 'Add incoming rolls & bill details' : 'Waiting for fabric entry',
        actionLabel: isAdmin ? 'Add Fabric' : 'View',
        target: isAdmin ? 'fabric-entry' : 'godown',
        icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />,
      });
    }
    if (canViewStock && (summary.pendingNeckIssue > 0 || summary.pendingDupattaIssue > 0)) {
      tasks.push({
        id: 'issue-material',
        tone: 'blue',
        title: `${summary.pendingNeckIssue} Neck · ${summary.pendingDupattaIssue} Dupatta ready to issue`,
        subtitle: 'Send to Embroidery or Khatli work',
        actionLabel: isAdmin ? 'Issue' : 'View',
        target: 'issue-material',
        icon: <OutboundOutlinedIcon sx={{ fontSize: 18 }} />,
      });
    }
    if (canViewStock && (summary.pendingNeckReturn > 0 || summary.pendingDupattaReturn > 0)) {
      tasks.push({
        id: 'return-material',
        tone: 'lavender',
        title: `${summary.pendingNeckReturn} Neck · ${summary.pendingDupattaReturn} Dupatta pending return`,
        subtitle: 'Record meters received back at Godown',
        actionLabel: isAdmin ? 'Receive' : 'View',
        target: 'return-material',
        icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />,
      });
    }
    return tasks;
  }, [canViewStock, isAdmin, designsPendingFabricCount, summary.pendingNeckIssue, summary.pendingDupattaIssue, summary.pendingNeckReturn, summary.pendingDupattaReturn]);

  const statItems = useMemo(
    () => [
      { label: 'Designs', value: summary.totalDesigns, onClick: () => onNavigate?.('list') },
      { label: 'Colors', value: summary.totalColors, onClick: () => onNavigate?.('list') },
      {
        label: 'In Stock',
        value: canViewStock ? designsWithStockCount : '—',
        tone: canViewStock && designsWithStockCount > 0 ? 'green' : 'neutral',
        onClick: canViewStock ? () => onNavigate?.('godown') : undefined,
      },
      {
        label: 'Need Fabric',
        value: canViewStock ? designsPendingFabricCount : '—',
        tone: canViewStock && designsPendingFabricCount > 0 ? 'amber' : 'neutral',
        onClick: canViewStock ? () => onNavigate?.('godown') : undefined,
      },
      { label: 'Cutting', value: summary.sentToCutting, onClick: () => onNavigate?.('list') },
    ],
    [summary, canViewStock, designsWithStockCount, designsPendingFabricCount, onNavigate]
  );

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      {/* Clean native header */}
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.75 }}>
        <Box>
          <Typography variant="h1" component="h1" sx={{ fontSize: { xs: '1.28rem', sm: '1.4rem' } }}>
            Overview
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isAdmin
              ? 'Today’s factory status & pending actions'
              : role === 'OWNER'
                ? 'Live summary of stock & pending work'
                : 'Your assigned Designs'}
          </Typography>
        </Box>
        <Tooltip title="Refresh">
          <IconButton
            size="small"
            aria-label="Refresh dashboard"
            onClick={loadDashboard}
            disabled={loading}
            sx={{
              border: '1px solid #e6e8ec',
              backgroundColor: '#ffffff',
              width: 36,
              height: 36,
            }}
          >
            <RefreshOutlinedIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
      </Stack>

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadDashboard}>Retry</Button>}
          sx={{ mb: 1.75 }}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <LoadingState label="Loading overview..." />
      ) : (
        <Stack spacing={2.25}>
          {/* 1. Unified flat StatBand (no rainbow boxes) */}
          <StatBand items={statItems} />

          {/* 2. Quick Actions Grid (Android business-app style) */}
          {isAdmin ? (
            <Grid container spacing={1}>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile
                  icon={<AddBoxOutlinedIcon sx={{ fontSize: 19 }} />}
                  label="New Design"
                  tone="blue"
                  onClick={() => onNavigate?.('new')}
                />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile
                  icon={<Inventory2OutlinedIcon sx={{ fontSize: 19 }} />}
                  label="Add Fabric"
                  tone="lavender"
                  onClick={() => onNavigate?.('fabric-entry')}
                />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile
                  icon={<OutboundOutlinedIcon sx={{ fontSize: 19 }} />}
                  label="Issue"
                  tone="blue"
                  onClick={() => onNavigate?.('issue-material')}
                />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile
                  icon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 19 }} />}
                  label="Receive"
                  tone="amber"
                  onClick={() => onNavigate?.('return-material')}
                />
              </Grid>
            </Grid>
          ) : canViewStock ? (
            <Grid container spacing={1}>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile icon={<ListAltOutlinedIcon sx={{ fontSize: 19 }} />} label="Designs" tone="blue" onClick={() => onNavigate?.('list')} />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile icon={<WarehouseOutlinedIcon sx={{ fontSize: 19 }} />} label="Godown" tone="lavender" onClick={() => onNavigate?.('godown')} />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile icon={<OutboundOutlinedIcon sx={{ fontSize: 19 }} />} label="Issues" tone="blue" onClick={() => onNavigate?.('issue-material')} />
              </Grid>
              <Grid size={{ xs: 3 }}>
                <QuickActionTile icon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 19 }} />} label="Returns" tone="amber" onClick={() => onNavigate?.('return-material')} />
              </Grid>
            </Grid>
          ) : null}

          {/* 3. Task Queue — grouped hairline list */}
          {canViewStock && (
            <Box>
              <SectionHeading title="Needs Attention" count={pendingTasks.length} />
              <GroupedSheet>
                {pendingTasks.length === 0 ? (
                  <ListRow
                    divider={false}
                    leading={
                      <Box sx={{ width: 34, height: 34, borderRadius: '10px', backgroundColor: ERP_TONES.green.bg, color: ERP_TONES.green.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 19 }} />
                      </Box>
                    }
                    title="All caught up"
                    subtitle="No pending fabric entries, issues, or returns right now."
                  />
                ) : (
                  pendingTasks.map((t, idx) => {
                    const p = ERP_TONES[t.tone] || ERP_TONES.blue;
                    return (
                      <ListRow
                        key={t.id}
                        divider={idx < pendingTasks.length - 1}
                        onClick={() => onNavigate?.(t.target)}
                        leading={
                          <Box
                            sx={{
                              width: 36,
                              height: 36,
                              borderRadius: '10px',
                              backgroundColor: p.bg,
                              color: p.accent,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {t.icon}
                          </Box>
                        }
                        title={t.title}
                        subtitle={t.subtitle}
                        trailing={<StatusPill label={t.actionLabel} tone={t.tone} />}
                        showChevron
                      />
                    );
                  })
                )}
              </GroupedSheet>
            </Box>
          )}

          {/* 4. Designs & Recent Activity side-by-side on desktop, stacked cleanly on mobile */}
          <Grid container spacing={2.25}>
            <Grid size={{ xs: 12, lg: canViewStock ? 7 : 12 }}>
              <SectionHeading
                title="Designs"
                count={designStockOverview.length}
                action={
                  <Button
                    size="small"
                    endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                    onClick={() => onNavigate?.('list')}
                    sx={{ minHeight: 24, py: 0, px: 0.75, fontSize: '0.73rem' }}
                  >
                    View all
                  </Button>
                }
              />
              <GroupedSheet>
                {designStockOverview.length === 0 ? (
                  <EmptyState
                    icon={<StyleOutlinedIcon />}
                    title="No Designs Yet"
                    description="Create a Design to track colors and fabric stock."
                  />
                ) : (
                  designStockOverview.map((d, idx) => (
                    <ListRow
                      key={d.program_id}
                      divider={idx < designStockOverview.length - 1}
                      onClick={() => onSelectDesign?.(d.program_id)}
                      leading={
                        <Box
                          sx={{
                            minWidth: 44,
                            height: 36,
                            px: 0.75,
                            borderRadius: '10px',
                            backgroundColor: d.has_stock ? '#f0fdfa' : '#f1f5f9',
                            color: d.has_stock ? '#0f766e' : '#334155',
                            fontWeight: 800,
                            fontSize: '0.75rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {d.program_code}
                        </Box>
                      }
                      title={d.party_name || `Design ${d.program_code}`}
                      subtitle={`${d.color_count} ${d.color_count === 1 ? 'Color' : 'Colors'}${d.fabric_types.length > 0 ? ` · ${d.fabric_types.join(', ')}` : ' · No Fabric'}`}
                      trailing={
                        <StatusPill
                          label={d.has_stock ? 'Ready' : 'Need Fabric'}
                          tone={d.has_stock ? 'green' : 'amber'}
                        />
                      }
                      showChevron
                    />
                  ))
                )}
              </GroupedSheet>
            </Grid>

            {canViewStock && (
              <Grid size={{ xs: 12, lg: 5 }}>
                <SectionHeading
                  title="Recent Issues"
                  action={
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                      onClick={() => onNavigate?.('issue-material')}
                      sx={{ minHeight: 24, py: 0, px: 0.75, fontSize: '0.73rem' }}
                    >
                      View all
                    </Button>
                  }
                />
                <GroupedSheet>
                  {recentActivities.length === 0 ? (
                    <Box sx={{ py: 3.5, px: 2, textAlign: 'center' }}>
                      <Typography variant="caption" color="text.secondary">
                        No recent material issues yet.
                      </Typography>
                    </Box>
                  ) : (
                    recentActivities.map((item, idx) => {
                      const isDup = item.material_type === 'DUPATTA';
                      return (
                        <ListRow
                          key={item.id}
                          divider={idx < recentActivities.length - 1}
                          leading={
                            <Box
                              sx={{
                                width: 32,
                                height: 32,
                                borderRadius: '9999px',
                                backgroundColor: isDup ? ERP_TONES.lavender.bg : ERP_TONES.blue.bg,
                                color: isDup ? ERP_TONES.lavender.accent : ERP_TONES.blue.accent,
                                fontWeight: 800,
                                fontSize: '0.68rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {isDup ? 'D' : 'N'}
                            </Box>
                          }
                          title={`${item.program_code} · ${item.color_name || '—'}`}
                          subtitle={`${isDup ? 'Dupatta' : 'Neck'} → ${item.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · ${formatDisplayDate(item.issue_date)}`}
                          trailing={
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: 700,
                                color: '#0f172a',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatMeters(item.meter_qty)}
                            </Typography>
                          }
                        />
                      );
                    })
                  )}
                </GroupedSheet>
              </Grid>
            )}
          </Grid>
        </Stack>
      )}
    </Box>
  );
}
