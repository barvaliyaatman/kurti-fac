import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Grid,
  IconButton,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import {
  EmptyState,
  LoadingState,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultColorService from '../../services/colorService.js';
import defaultCuttingService from '../../services/cuttingService.js';
import defaultFabricPendingNoteService from '../../services/fabricPendingNoteService.js';
import defaultFabricService from '../../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import { buildSmartDashboardMetrics } from '../../services/globalSearchService.js';
import { buildDashboardOverview } from '../../services/workflowSummaryService.js';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

function getTodayLabel() {
  try {
    return new Date().toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

function getGreeting(profile) {
  const hour = new Date().getHours();
  const prefix = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const rawName = (profile?.full_name || '').trim();
  if (!rawName) return prefix;
  return `${prefix}, ${rawName.split(/\s+/)[0]}`;
}

const ACTION_STYLES = {
  indigo: {
    iconBg: '#3448B5',
    border: '#C9D3F2',
    shadow: '0 3px 10px rgba(52, 72, 181, 0.22)',
  },
  violet: {
    iconBg: '#6244C0',
    border: '#D1C3F0',
    shadow: '0 3px 10px rgba(98, 68, 192, 0.22)',
  },
  teal: {
    iconBg: '#087F78',
    border: '#A8DDD9',
    shadow: '0 3px 10px rgba(8, 127, 120, 0.22)',
  },
  amber: {
    iconBg: '#D99A28',
    border: '#EBD09B',
    shadow: '0 3px 10px rgba(217, 154, 40, 0.22)',
  },
};

function QuickActionCard({ icon, label, subtitle = '', variant = 'indigo', onClick }) {
  const s = ACTION_STYLES[variant] || ACTION_STYLES.indigo;
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick?.()}
      sx={{
        p: { xs: 1.25, sm: 1.45 },
        borderRadius: '14px',
        backgroundColor: '#FFFFFF',
        border: '1px solid #E4E8F0',
        boxShadow: '0 2px 10px rgba(23, 32, 51, 0.04)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 0.85,
        cursor: 'pointer',
        height: '100%',
        transition: 'transform 110ms ease, box-shadow 140ms ease, border-color 140ms ease',
        '&:hover': {
          borderColor: s.border,
          boxShadow: '0 5px 14px rgba(23, 32, 51, 0.075)',
        },
        '&:active': {
          transform: 'scale(0.975)',
        },
      }}
    >
      <Box
        sx={{
          width: 38,
          height: 38,
          borderRadius: '11px',
          backgroundColor: s.iconBg,
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: s.shadow,
        }}
      >
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', lineHeight: 1.2, fontSize: '0.82rem' }}>
          {label}
        </Typography>
        {subtitle && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.25, mt: 0.2, fontSize: '0.68rem' }}>
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function DashboardSectionLabel({ title, count = null, action = null }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.9, px: 0.25 }}>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <Typography variant="h4" component="h2" sx={{ fontSize: '0.94rem', fontWeight: 800, color: '#172033', letterSpacing: '-0.015em' }}>
          {title}
        </Typography>
        {count !== null && count !== undefined && (
          <Box
            sx={{
              minWidth: 22,
              height: 20,
              px: 0.75,
              borderRadius: '9999px',
              backgroundColor: '#E6EBFA',
              color: '#24358F',
              fontSize: '0.69rem',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {count}
          </Box>
        )}
      </Stack>
      {action}
    </Stack>
  );
}

function CompactMetricCell({ label, value, subtitle = '', accent = '#3448B5', tint = '#F6F8FE', onClick = null }) {
  const clickable = typeof onClick === 'function';
  return (
    <Box
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
      sx={{
        p: { xs: 1.25, sm: 1.45 },
        borderRadius: '13px',
        backgroundColor: tint,
        borderTop: `3px solid ${accent}`,
        borderRight: '1px solid #E4E8F0',
        borderBottom: '1px solid #E4E8F0',
        borderLeft: '1px solid #E4E8F0',
        height: '100%',
        cursor: clickable ? 'pointer' : 'default',
        transition: 'transform 110ms ease',
        '&:active': clickable ? { transform: 'scale(0.985)' } : undefined,
      }}
    >
      <Typography variant="caption" sx={{ display: 'block', color: '#475569', fontWeight: 700, fontSize: '0.68rem', lineHeight: 1.2 }}>
        {label}
      </Typography>
      <Typography
        sx={{
          mt: 0.35,
          fontSize: { xs: '1.05rem', sm: '1.22rem' },
          fontWeight: 800,
          color: accent,
          lineHeight: 1.15,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Typography>
      {subtitle && (
        <Typography variant="caption" sx={{ display: 'block', mt: 0.25, color: '#64748B', fontSize: '0.66rem', lineHeight: 1.2 }}>
          {subtitle}
        </Typography>
      )}
    </Box>
  );
}

const ACTIVITY_TONES = {
  indigo: { bg: '#E6EBFA', color: '#24358F' },
  violet: { bg: '#EAE3FA', color: '#5A3BA3' },
  teal: { bg: '#DAF2F0', color: '#065F5A' },
  amber: { bg: '#F9EBD0', color: '#8C5E0F' },
};

/**
 * Smart Mobile-First Dashboard for Fabric Management:
 *  - A. Overview: Total Designs, Total Colors, Fabric Received, Fabric Pending Notes, Available Godown Stock
 *  - B. Pending Work: Active Fabric Pending Notes + Pending fabric/issue/return tasks
 *  - C. Quick Actions: Role-aware (ADMIN, OWNER, CUTTING_MASTER)
 *  - D. Recent Activity: Created/Updated Designs, Fabric Entries, Pending Notes & Material Issues
 *  - E. Design Overview: Compact Recently Updated Designs list
 */
export default function DashboardPage({
  role,
  profile = null,
  onNavigate,
  onSelectDesign,
  programService = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  godownService = defaultGodownService,
  neckDupattaService = defaultNeckDupattaService,
  cuttingService = defaultCuttingService,
  pendingNoteService = defaultFabricPendingNoteService,
  refreshKey = 0,
}) {
  const isAdmin = role === 'ADMIN';
  const canViewStock = role === 'ADMIN' || role === 'OWNER';
  const pendingSectionRef = useRef(null);

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [fabricReceipts, setFabricReceipts] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cuttingStatuses, setCuttingStatuses] = useState([]);
  const [pendingNotes, setPendingNotes] = useState([]);
  const [notesMigrationPending, setNotesMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    const [progRes, colRes, rcptRes, stockRes, issueRes, cutRes, noteRes] = await Promise.all([
      programService.listPrograms(),
      colorService.listAllProgramColors(),
      canViewStock ? fabricService.listFabricReceipts({ status: 'ALL' }) : Promise.resolve({ data: [], error: null }),
      canViewStock ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewStock ? neckDupattaService.listIssues() : Promise.resolve({ data: [], error: null }),
      cuttingService.listCuttingStatuses(),
      canViewStock ? pendingNoteService.listNotes({ status: 'PENDING' }) : Promise.resolve({ data: [], error: null, migrationPending: false }),
    ]);

    if (progRes.error) {
      setError(friendlyErrorMessage(progRes.error, 'Unable to load Designs right now. Please tap Retry.'));
      setPrograms([]);
    } else {
      setPrograms(progRes.data || []);
    }

    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setFabricReceipts(rcptRes?.error ? [] : (rcptRes?.data || []));
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCuttingStatuses(cutRes?.error ? [] : (cutRes?.data || []));
    setNotesMigrationPending(Boolean(noteRes?.migrationPending));
    setPendingNotes(noteRes?.error ? [] : (noteRes?.data || []));
    setLoading(false);
  }, [canViewStock, programService, colorService, fabricService, godownService, neckDupattaService, cuttingService, pendingNoteService]);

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

  const smart = useMemo(
    () =>
      buildSmartDashboardMetrics({
        programs,
        programColors,
        fabricReceipts,
        godownRows,
        pendingNotes,
        issues,
        canViewFabric: canViewStock,
      }),
    [programs, programColors, fabricReceipts, godownRows, pendingNotes, issues, canViewStock]
  );

  const designsWithStockCount = useMemo(
    () => designStockOverview.filter((d) => d.has_stock).length,
    [designStockOverview]
  );
  const designsPendingFabricCount = useMemo(
    () => Math.max(designStockOverview.length - designsWithStockCount, 0),
    [designStockOverview.length, designsWithStockCount]
  );
  const readinessPct = summary.totalDesigns > 0
    ? Math.round((designsWithStockCount / summary.totalDesigns) * 100)
    : 0;

  const pendingTasks = useMemo(() => {
    const tasks = [];
    if (canViewStock && designsPendingFabricCount > 0) {
      tasks.push({
        id: 'need-fabric',
        title: `${designsPendingFabricCount} ${designsPendingFabricCount === 1 ? 'Design needs' : 'Designs need'} fabric`,
        subtitle: isAdmin ? 'Record incoming rolls & bill details' : 'Waiting for fabric entry',
        actionLabel: isAdmin ? 'Add Fabric' : 'View',
        target: isAdmin ? 'fabric-entry' : 'godown',
        icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />,
        bg: '#FEF9EE',
        border: '#EBD09B',
        accent: '#D99A28',
      });
    }
    if (canViewStock && smart.pendingFabricReceiptCount > 0) {
      tasks.push({
        id: 'unassigned-fabric',
        title: `${smart.pendingFabricReceiptCount} pending fabric ${smart.pendingFabricReceiptCount === 1 ? 'receipt' : 'receipts'}`,
        subtitle: 'Unassigned stock waiting for a Design',
        actionLabel: isAdmin ? 'Assign' : 'View',
        target: isAdmin ? 'fabric-entry' : 'godown',
        icon: <LayersOutlinedIcon sx={{ fontSize: 18 }} />,
        bg: '#F7F4FD',
        border: '#D1C3F0',
        accent: '#6244C0',
      });
    }
    if (canViewStock && (summary.pendingNeckIssue > 0 || summary.pendingDupattaIssue > 0)) {
      tasks.push({
        id: 'issue-material',
        title: `${summary.pendingNeckIssue} Neck · ${summary.pendingDupattaIssue} Dupatta ready to issue`,
        subtitle: 'Send from Godown Main Fabric to Embroidery / Khatli',
        actionLabel: isAdmin ? 'Issue' : 'View',
        target: 'issue-material',
        icon: <OutboundOutlinedIcon sx={{ fontSize: 18 }} />,
        bg: '#F4F6FD',
        border: '#C9D3F2',
        accent: '#3448B5',
      });
    }
    if (canViewStock && (summary.pendingNeckReturn > 0 || summary.pendingDupattaReturn > 0)) {
      tasks.push({
        id: 'return-material',
        title: `${summary.pendingNeckReturn} Neck · ${summary.pendingDupattaReturn} Dupatta pending return`,
        subtitle: 'Record meters received back at Godown',
        actionLabel: isAdmin ? 'Receive' : 'View',
        target: 'return-material',
        icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />,
        bg: '#F0F9F8',
        border: '#A8DDD9',
        accent: '#087F78',
      });
    }
    return tasks;
  }, [canViewStock, isAdmin, designsPendingFabricCount, smart.pendingFabricReceiptCount, summary.pendingNeckIssue, summary.pendingDupattaIssue, summary.pendingNeckReturn, summary.pendingDupattaReturn]);

  const scrollToPendingWork = () => {
    pendingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const greeting = getGreeting(profile);
  const todayLabel = getTodayLabel();
  const isWorkspaceEmpty = !loading && smart.totalDesigns === 0 && smart.fabricReceiptCount === 0;

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: { xs: 2, md: 4 } }}>
      <Stack spacing={2}>
        {/* HERO WELCOME BANNER */}
        <Box
          sx={{
            position: 'relative',
            overflow: 'clip',
            borderRadius: '18px',
            p: { xs: 1.85, sm: 2.35 },
            color: '#FFFFFF',
            background: 'linear-gradient(135deg, #3448B5 0%, #5B43B8 58%, #0F8B82 100%)',
            boxShadow: '0 8px 22px rgba(52, 72, 181, 0.2)',
          }}
        >
          <Box
            aria-hidden="true"
            sx={{
              position: 'absolute',
              top: -42,
              right: -32,
              width: 150,
              height: 150,
              borderRadius: '9999px',
              background: 'radial-gradient(circle, rgba(94, 234, 212, 0.26) 0%, rgba(94, 234, 212, 0) 70%)',
              pointerEvents: 'none',
            }}
          />

          <Stack spacing={1.35} sx={{ position: 'relative' }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: { xs: '1.15rem', sm: '1.3rem' }, fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em', color: '#FFFFFF' }}>
                  {greeting}
                </Typography>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 0.35, flexWrap: 'wrap' }}>
                  <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.84)', fontWeight: 500 }}>
                    {isAdmin
                      ? 'Today’s fabric overview & pending work'
                      : role === 'OWNER'
                        ? 'Live production & stock summary'
                        : 'Assigned Designs & details'}
                  </Typography>
                  {todayLabel && (
                    <Box
                      sx={{
                        px: 0.8,
                        py: 0.12,
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(255,255,255,0.18)',
                        color: '#FFFFFF',
                        fontSize: '0.66rem',
                        fontWeight: 700,
                      }}
                    >
                      {todayLabel}
                    </Box>
                  )}
                </Stack>
              </Box>

              <IconButton
                size="small"
                aria-label="Refresh dashboard"
                onClick={loadDashboard}
                disabled={loading}
                sx={{
                  color: '#FFFFFF',
                  backgroundColor: 'rgba(255,255,255,0.16)',
                  border: '1px solid rgba(255,255,255,0.22)',
                  width: 36,
                  height: 36,
                  '&:hover': { backgroundColor: 'rgba(255,255,255,0.26)' },
                }}
              >
                <RefreshOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Stack>

            {!loading && canViewStock && smart.totalDesigns > 0 && (
              <Box>
                <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.45 }}>
                  <Typography sx={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>
                    Fabric Readiness
                  </Typography>
                  <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, color: '#CCFBF1', fontVariantNumeric: 'tabular-nums' }}>
                    {designsWithStockCount}/{smart.totalDesigns} Designs ({readinessPct}%)
                  </Typography>
                </Stack>
                <LinearProgress
                  variant="determinate"
                  value={readinessPct}
                  sx={{
                    height: 6,
                    borderRadius: '9999px',
                    backgroundColor: 'rgba(255,255,255,0.22)',
                    '& .MuiLinearProgress-bar': {
                      borderRadius: '9999px',
                      background: 'linear-gradient(90deg, #5EEAD4 0%, #34D399 100%)',
                    },
                  }}
                />
              </Box>
            )}
          </Stack>
        </Box>

        {error && (
          <Alert
            severity="error"
            role="alert"
            action={<Button color="inherit" size="small" onClick={loadDashboard}>Retry</Button>}
          >
            {error}
          </Alert>
        )}

        {loading ? (
          <LoadingState label="Loading Fabric Management..." />
        ) : (
          <>
            {/* A. OVERVIEW — Compact Live Database Metrics */}
            <Box>
              <DashboardSectionLabel title="Overview" />
              {canViewStock ? (
                <Grid container spacing={1}>
                  <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                    <CompactMetricCell
                      label="Total Designs"
                      value={smart.totalDesigns}
                      subtitle={smart.totalDesigns === 0 ? 'No designs yet' : `${summary.sentToCutting} sent to cutting`}
                      accent="#3448B5"
                      tint="#F6F8FE"
                      onClick={() => onNavigate?.('list')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                    <CompactMetricCell
                      label="Total Colors"
                      value={smart.totalColors}
                      subtitle={smart.totalColors === 0 ? 'No colors yet' : 'Across active designs'}
                      accent="#6244C0"
                      tint="#F7F4FD"
                      onClick={() => onNavigate?.('list')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                    <CompactMetricCell
                      label="Fabric Received"
                      value={smart.fabricReceiptCount === 0 ? '0 m' : formatMeters(smart.totalFabricReceivedMeters)}
                      subtitle={smart.fabricReceiptCount === 0 ? 'No receipts yet' : `${smart.fabricReceiptCount} ${smart.fabricReceiptCount === 1 ? 'entry' : 'entries'}`}
                      accent="#087F78"
                      tint="#F0F9F8"
                      onClick={() => onNavigate?.(isAdmin ? 'fabric-entry' : 'godown')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
                    <CompactMetricCell
                      label="Fabric Pending Notes"
                      value={smart.activePendingNotesCount}
                      subtitle={notesMigrationPending ? 'Migration pending' : smart.activePendingNotesCount === 0 ? 'All clear' : 'Active reminders'}
                      accent="#D99A28"
                      tint="#FEF9EE"
                      onClick={scrollToPendingWork}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>
                    <CompactMetricCell
                      label="Available Godown Stock"
                      value={smart.availableGodownMeters === 0 ? '0 m' : formatMeters(smart.availableGodownMeters)}
                      subtitle={smart.availableGodownMeters === 0 ? 'Godown empty' : `${designsWithStockCount} ${designsWithStockCount === 1 ? 'design' : 'designs'} stocked`}
                      accent="#16845B"
                      tint="#F2FAF6"
                      onClick={() => onNavigate?.('godown')}
                    />
                  </Grid>
                </Grid>
              ) : (
                <Grid container spacing={1}>
                  <Grid size={{ xs: 4 }}>
                    <CompactMetricCell label="Total Designs" value={smart.totalDesigns} accent="#3448B5" tint="#F6F8FE" onClick={() => onNavigate?.('list')} />
                  </Grid>
                  <Grid size={{ xs: 4 }}>
                    <CompactMetricCell label="Total Colors" value={smart.totalColors} accent="#6244C0" tint="#F7F4FD" onClick={() => onNavigate?.('list')} />
                  </Grid>
                  <Grid size={{ xs: 4 }}>
                    <CompactMetricCell label="Sent Cutting" value={summary.sentToCutting} accent="#16845B" tint="#F2FAF6" onClick={() => onNavigate?.('list')} />
                  </Grid>
                </Grid>
              )}
            </Box>

            {/* B. QUICK ACTIONS — Role-Aware */}
            <Box>
              <DashboardSectionLabel title="Quick Actions" />
              {isAdmin ? (
                <Grid container spacing={1}>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<AddBoxOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="Create Design"
                      subtitle="Job card & colors"
                      variant="indigo"
                      onClick={() => onNavigate?.('new')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<Inventory2OutlinedIcon sx={{ fontSize: 20 }} />}
                      label="Fabric Entry"
                      subtitle="Bills & roll meters"
                      variant="teal"
                      onClick={() => onNavigate?.('fabric-entry')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<LayersOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="Ready Neck & Dupatta"
                      subtitle="Available Main Fabric"
                      variant="violet"
                      onClick={() => onNavigate?.('issue-material')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<OutboundOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="Issue Material"
                      subtitle="Embroidery / Khatli"
                      variant="amber"
                      onClick={() => onNavigate?.('issue-material')}
                    />
                  </Grid>
                </Grid>
              ) : canViewStock ? (
                <Grid container spacing={1}>
                  <Grid size={{ xs: 4 }}>
                    <QuickActionCard
                      icon={<ListAltOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="View Designs"
                      subtitle="Design register"
                      variant="indigo"
                      onClick={() => onNavigate?.('list')}
                    />
                  </Grid>
                  <Grid size={{ xs: 4 }}>
                    <QuickActionCard
                      icon={<WarehouseOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="View Stock"
                      subtitle="Godown balances"
                      variant="teal"
                      onClick={() => onNavigate?.('godown')}
                    />
                  </Grid>
                  <Grid size={{ xs: 4 }}>
                    <QuickActionCard
                      icon={<PendingActionsOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="Pending Work"
                      subtitle={`${pendingTasks.length + smart.activePendingNotesCount} open`}
                      variant="amber"
                      onClick={scrollToPendingWork}
                    />
                  </Grid>
                </Grid>
              ) : (
                <Grid container spacing={1}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <QuickActionCard
                      icon={<ListAltOutlinedIcon sx={{ fontSize: 20 }} />}
                      label="View Designs"
                      subtitle="Browse Design Register"
                      variant="indigo"
                      onClick={() => onNavigate?.('list')}
                    />
                  </Grid>
                </Grid>
              )}
            </Box>

            {/* C. PENDING WORK (Fabric Pending Notes + Incomplete Fabric/Issue/Return Work) */}
            {canViewStock && (
              <Box ref={pendingSectionRef} sx={{ scrollMarginTop: 72 }}>
                <DashboardSectionLabel
                  title="Pending Work"
                  count={pendingNotes.length + pendingTasks.length}
                />

                {notesMigrationPending && (
                  <Box
                    sx={{
                      p: 1.35,
                      mb: 1,
                      borderRadius: '13px',
                      backgroundColor: '#FEF9EE',
                      border: '1px solid #EBD09B',
                    }}
                  >
                    <Typography variant="caption" sx={{ color: '#8C5E0F', fontWeight: 700, display: 'block' }}>
                      Fabric Pending Notes migration pending approval
                    </Typography>
                  </Box>
                )}

                {pendingNotes.length === 0 && pendingTasks.length === 0 ? (
                  <Box
                    sx={{
                      p: 1.5,
                      borderRadius: '14px',
                      backgroundColor: '#F2FAF6',
                      border: '1px solid #AEDAC7',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25,
                    }}
                  >
                    <Box
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: '10px',
                        backgroundColor: '#16845B',
                        color: '#FFFFFF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 20 }} />
                    </Box>
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F6344' }}>
                        {isWorkspaceEmpty ? 'Workspace is clean & ready' : 'All caught up!'}
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#475569' }}>
                        {isWorkspaceEmpty
                          ? 'No pending fabric notes or tasks yet. Create your first Design to begin.'
                          : 'No active Fabric Pending Notes, issues, or returns right now.'}
                      </Typography>
                    </Box>
                  </Box>
                ) : (
                  <Stack spacing={0.9}>
                    {/* Active Fabric Pending Notes */}
                    {pendingNotes.map((note) => {
                      const colorLabel = note.color_name
                        ? `${note.color_no ? `#${note.color_no} · ` : ''}${note.color_name}`
                        : '';
                      return (
                        <Box
                          key={note.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectDesign?.(note.program_id)}
                          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(note.program_id)}
                          sx={{
                            p: { xs: 1.25, sm: 1.45 },
                            borderRadius: '13px',
                            backgroundColor: '#FFFDF8',
                            border: '1px solid #EBD09B',
                            borderLeft: '4px solid #D99A28',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.15,
                            cursor: 'pointer',
                            '&:active': { transform: 'scale(0.99)' },
                          }}
                        >
                          <Box
                            sx={{
                              minWidth: 48,
                              height: 40,
                              px: 0.8,
                              borderRadius: '10px',
                              backgroundColor: '#F9EBD0',
                              color: '#8C5E0F',
                              fontWeight: 800,
                              fontSize: '0.8rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontVariantNumeric: 'tabular-nums',
                              flexShrink: 0,
                            }}
                          >
                            {note.program_code || '—'}
                          </Box>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Stack direction="row" spacing={0.65} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.2 }}>
                              <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033', fontSize: '0.85rem' }}>
                                {note.fabric_type}
                              </Typography>
                              {colorLabel && (
                                <Box
                                  component="span"
                                  sx={{
                                    px: 0.7,
                                    py: 0.1,
                                    borderRadius: '6px',
                                    backgroundColor: '#EAE3FA',
                                    color: '#5A3BA3',
                                    fontSize: '0.67rem',
                                    fontWeight: 700,
                                  }}
                                >
                                  {colorLabel}
                                </Box>
                              )}
                            </Stack>
                            <Typography variant="caption" sx={{ color: '#475569', display: 'block', mt: 0.2, fontSize: '0.74rem', wordBreak: 'break-word' }}>
                              {note.pending_details}
                            </Typography>
                          </Box>
                          <Stack direction="row" spacing={0.35} sx={{ alignItems: 'center', flexShrink: 0 }}>
                            <StatusPill label="Pending" tone="amber" />
                            <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8' }} />
                          </Stack>
                        </Box>
                      );
                    })}

                    {/* Other Pending Fabric / Issue / Return Work */}
                    {pendingTasks.map((t) => (
                      <Box
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onNavigate?.(t.target)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onNavigate?.(t.target)}
                        sx={{
                          p: { xs: 1.25, sm: 1.45 },
                          borderRadius: '13px',
                          backgroundColor: t.bg,
                          border: `1px solid ${t.border}`,
                          borderLeft: `4px solid ${t.accent}`,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.15,
                          cursor: 'pointer',
                          '&:active': { transform: 'scale(0.99)' },
                        }}
                      >
                        <Box
                          sx={{
                            width: 36,
                            height: 36,
                            borderRadius: '10px',
                            backgroundColor: t.accent,
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {t.icon}
                        </Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontSize: '0.83rem', lineHeight: 1.22 }}>
                            {t.title}
                          </Typography>
                          <Typography variant="caption" sx={{ color: '#475569', display: 'block', mt: 0.18, fontSize: '0.72rem' }}>
                            {t.subtitle}
                          </Typography>
                        </Box>
                        <Button
                          size="small"
                          variant="contained"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate?.(t.target);
                          }}
                          sx={{
                            minHeight: 30,
                            px: 1.3,
                            borderRadius: '9999px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            backgroundColor: t.accent,
                            boxShadow: 'none',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            '&:hover': { backgroundColor: t.accent, filter: 'brightness(0.92)' },
                          }}
                        >
                          {t.actionLabel}
                        </Button>
                      </Box>
                    ))}
                  </Stack>
                )}
              </Box>
            )}

            {/* D. DESIGN OVERVIEW & E. RECENT ACTIVITY */}
            <Grid container spacing={2}>
              {/* Design Overview (Recently Updated Designs) */}
              <Grid size={{ xs: 12, lg: 6 }}>
                <DashboardSectionLabel
                  title="Design Overview"
                  count={smart.recentlyUpdatedDesigns.length}
                  action={
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                      onClick={() => onNavigate?.('list')}
                      sx={{ minHeight: 26, py: 0, px: 0.75, fontSize: '0.74rem', fontWeight: 700 }}
                    >
                      View all
                    </Button>
                  }
                />

                <Box
                  sx={{
                    borderRadius: '14px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E4E8F0',
                    boxShadow: '0 2px 8px rgba(23, 32, 51, 0.035)',
                    overflow: 'clip',
                  }}
                >
                  {smart.recentlyUpdatedDesigns.length === 0 ? (
                    <EmptyState
                      icon={<StyleOutlinedIcon />}
                      title="No Designs Yet"
                      description={isAdmin ? 'Tap Create Design to add your first Job Card.' : 'Designs will appear here once created.'}
                    />
                  ) : (
                    smart.recentlyUpdatedDesigns.slice(0, 8).map((d, idx, arr) => (
                      <Box
                        key={d.program_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectDesign?.(d.program_id)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(d.program_id)}
                        sx={{
                          px: 1.4,
                          py: 1.15,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.15,
                          cursor: 'pointer',
                          borderBottom: idx < arr.length - 1 ? '1px solid #EAEEF5' : 'none',
                          '&:hover': { backgroundColor: '#F6F8FE' },
                        }}
                      >
                        <Box
                          sx={{
                            minWidth: 48,
                            height: 38,
                            px: 0.75,
                            borderRadius: '10px',
                            backgroundColor: d.has_stock ? '#DAF2F0' : '#E6EBFA',
                            color: d.has_stock ? '#065F5A' : '#24358F',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontVariantNumeric: 'tabular-nums',
                            flexShrink: 0,
                          }}
                        >
                          {d.program_code}
                        </Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontSize: '0.85rem', lineHeight: 1.2 }}>
                            {d.party_name || `Design ${d.program_code}`}
                          </Typography>
                          <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.72rem' }}>
                            {d.color_count} {d.color_count === 1 ? 'Color' : 'Colors'}
                            {d.updated_at ? ` · ${formatDisplayDate(String(d.updated_at).slice(0, 10))}` : ''}
                          </Typography>
                        </Box>
                        <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8' }} />
                      </Box>
                    ))
                  )}
                </Box>
              </Grid>

              {/* Recent Activity */}
              <Grid size={{ xs: 12, lg: 6 }}>
                <DashboardSectionLabel
                  title="Recent Activity"
                  count={smart.recentActivities.length > 0 ? smart.recentActivities.length : null}
                />

                <Box
                  sx={{
                    borderRadius: '14px',
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E4E8F0',
                    boxShadow: '0 2px 8px rgba(23, 32, 51, 0.035)',
                    overflow: 'clip',
                  }}
                >
                  {smart.recentActivities.length === 0 ? (
                    <Box sx={{ py: 4, px: 2, textAlign: 'center' }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, color: '#475569' }}>
                        No recent activity yet
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.35 }}>
                        New Designs, fabric receipts, notes, and transactions will appear here automatically.
                      </Typography>
                    </Box>
                  ) : (
                    smart.recentActivities.map((act, idx) => {
                      const t = ACTIVITY_TONES[act.tone] || ACTIVITY_TONES.indigo;
                      const clickable = Boolean(act.program_id);
                      return (
                        <Box
                          key={act.id}
                          role={clickable ? 'button' : undefined}
                          tabIndex={clickable ? 0 : undefined}
                          onClick={clickable ? () => onSelectDesign?.(act.program_id) : undefined}
                          onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(act.program_id) : undefined}
                          sx={{
                            px: 1.4,
                            py: 1.15,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.1,
                            cursor: clickable ? 'pointer' : 'default',
                            borderBottom: idx < smart.recentActivities.length - 1 ? '1px solid #EAEEF5' : 'none',
                            '&:hover': clickable ? { backgroundColor: '#F6F8FE' } : undefined,
                          }}
                        >
                          <Box
                            component="span"
                            sx={{
                              px: 0.85,
                              py: 0.25,
                              borderRadius: '7px',
                              backgroundColor: t.bg,
                              color: t.color,
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {act.badge}
                          </Box>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontSize: '0.82rem', lineHeight: 1.25 }}>
                              {act.title}
                            </Typography>
                            <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.7rem', display: 'block', mt: 0.15 }}>
                              {act.subtitle ? `${act.subtitle} · ` : ''}
                              {act.date ? formatDisplayDate(String(act.date).slice(0, 10)) : '—'}
                              {act.userName ? ` · ${act.userName}` : ''}
                            </Typography>
                          </Box>
                          {act.value && (
                            <Typography
                              variant="caption"
                              sx={{ fontWeight: 800, color: t.color, fontSize: '0.76rem', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                            >
                              {act.value}
                            </Typography>
                          )}
                        </Box>
                      );
                    })
                  )}
                </Box>
              </Grid>
            </Grid>
          </>
        )}
      </Stack>
    </Box>
  );
}
