import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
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
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import { buildDashboardOverview } from '../../services/workflowSummaryService.js';

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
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
  const first = rawName.split(/\s+/)[0];
  return `${prefix}, ${first}`;
}

const ACTION_STYLES = {
  indigo: {
    iconBg: '#3346A8',
    softBg: '#EEF1FB',
    border: '#C5CEED',
    shadow: '0 3px 10px rgba(51, 70, 168, 0.22)',
    text: '#27378B',
  },
  teal: {
    iconBg: '#168C83',
    softBg: '#EDF8F7',
    border: '#A5E1DB',
    shadow: '0 3px 10px rgba(22, 140, 131, 0.22)',
    text: '#117069',
  },
  royal: {
    iconBg: '#27378B',
    softBg: '#EEF1FB',
    border: '#C5CEED',
    shadow: '0 3px 10px rgba(39, 55, 139, 0.22)',
    text: '#27378B',
  },
  amber: {
    iconBg: '#D99024',
    softBg: '#FDF6E9',
    border: '#F0CC88',
    shadow: '0 3px 10px rgba(217, 144, 36, 0.22)',
    text: '#9B6512',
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
        p: { xs: 1.35, sm: 1.5 },
        borderRadius: '16px',
        backgroundColor: '#ffffff',
        border: '1px solid #e6e8ec',
        boxShadow: '0 3px 12px rgba(15, 23, 42, 0.045)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 1,
        cursor: 'pointer',
        height: '100%',
        transition: 'transform 110ms ease, box-shadow 140ms ease, border-color 140ms ease',
        '&:hover': {
          borderColor: s.border,
          boxShadow: '0 6px 16px rgba(15, 23, 42, 0.075)',
        },
        '&:active': {
          transform: 'scale(0.975)',
        },
      }}
    >
      <Box
        sx={{
          width: 40,
          height: 40,
          borderRadius: '12px',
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
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1, px: 0.25 }}>
      <Stack direction="row" spacing={0.85} sx={{ alignItems: 'center' }}>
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
              backgroundColor: '#DFE4F7',
              color: '#27378B',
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

/**
 * Premium Mobile-First Android Factory Dashboard:
 *  - Rich Indigo -> Teal Hero Welcome & Live Factory Snapshot with stock readiness bar
 *  - Distinct color-coded Quick Action tiles (2x2 on phone, 4-across on tablet/desktop)
 *  - Standout Needs Attention action cards with bold icon badges & filled pill CTAs
 *  - Attractive compact Design cards & visual Recent Issues timeline
 *  - NO cross-design meter totals; NO Cutting Completed count.
 */
export default function DashboardPage({
  role,
  profile = null,
  onNavigate,
  onSelectDesign,
  programService = defaultProgramService,
  colorService = defaultColorService,
  godownService = defaultGodownService,
  neckDupattaService = defaultNeckDupattaService,
  cuttingService = defaultCuttingService,
  pendingNoteService = defaultFabricPendingNoteService,
  refreshKey = 0,
}) {
  const isAdmin = role === 'ADMIN';
  const canViewStock = role === 'ADMIN' || role === 'OWNER';

  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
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
    const [progRes, colRes, stockRes, issueRes, cutRes, noteRes] = await Promise.all([
      programService.listPrograms(),
      colorService.listAllProgramColors(),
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
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCuttingStatuses(cutRes?.error ? [] : (cutRes?.data || []));
    setNotesMigrationPending(Boolean(noteRes?.migrationPending));
    setPendingNotes(noteRes?.error ? [] : (noteRes?.data || []));
    setLoading(false);
  }, [canViewStock, programService, colorService, godownService, neckDupattaService, cuttingService, pendingNoteService]);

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

  const readinessPct = summary.totalDesigns > 0
    ? Math.round((designsWithStockCount / summary.totalDesigns) * 100)
    : 0;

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
        variant: 'amber',
        title: `${designsPendingFabricCount} ${designsPendingFabricCount === 1 ? 'Design needs' : 'Designs need'} fabric`,
        subtitle: isAdmin ? 'Record incoming rolls & bill details' : 'Waiting for fabric entry',
        actionLabel: isAdmin ? 'Add Fabric' : 'View',
        target: isAdmin ? 'fabric-entry' : 'godown',
        icon: <Inventory2OutlinedIcon sx={{ fontSize: 19 }} />,
        bg: '#FDF6E9',
        border: '#F0CC88',
        accent: '#D99024',
        btnBg: '#D99024',
      });
    }
    if (canViewStock && (summary.pendingNeckIssue > 0 || summary.pendingDupattaIssue > 0)) {
      tasks.push({
        id: 'issue-material',
        variant: 'indigo',
        title: `${summary.pendingNeckIssue} Neck · ${summary.pendingDupattaIssue} Dupatta to issue`,
        subtitle: 'Ready to send for Embroidery or Khatli',
        actionLabel: isAdmin ? 'Issue' : 'View',
        target: 'issue-material',
        icon: <OutboundOutlinedIcon sx={{ fontSize: 19 }} />,
        bg: '#EEF1FB',
        border: '#C5CEED',
        accent: '#3346A8',
        btnBg: '#3346A8',
      });
    }
    if (canViewStock && (summary.pendingNeckReturn > 0 || summary.pendingDupattaReturn > 0)) {
      tasks.push({
        id: 'return-material',
        variant: 'teal',
        title: `${summary.pendingNeckReturn} Neck · ${summary.pendingDupattaReturn} Dupatta to return`,
        subtitle: 'Record meters received back at Godown',
        actionLabel: isAdmin ? 'Receive' : 'View',
        target: 'return-material',
        icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 19 }} />,
        bg: '#EDF8F7',
        border: '#A5E1DB',
        accent: '#168C83',
        btnBg: '#168C83',
      });
    }
    return tasks;
  }, [canViewStock, isAdmin, designsPendingFabricCount, summary.pendingNeckIssue, summary.pendingDupattaIssue, summary.pendingNeckReturn, summary.pendingDupattaReturn]);

  const greeting = getGreeting(profile);
  const todayLabel = getTodayLabel();

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      <Stack spacing={2.25}>
        {/* 1. HERO WELCOME & LIVE FACTORY SNAPSHOT CARD */}
        <Box
          sx={{
            position: 'relative',
            overflow: 'clip',
            borderRadius: '20px',
            p: { xs: 2, sm: 2.5 },
            color: '#FFFFFF',
            background: 'linear-gradient(135deg, #3448B5 0%, #5B43B8 58%, #0F8B82 100%)',
            boxShadow: '0 10px 26px rgba(51, 70, 168, 0.2)',
          }}
        >
          {/* Subtle decorative ambient glow */}
          <Box
            aria-hidden="true"
            sx={{
              position: 'absolute',
              top: -40,
              right: -30,
              width: 150,
              height: 150,
              borderRadius: '9999px',
              background: 'radial-gradient(circle, rgba(94, 234, 212, 0.28) 0%, rgba(94, 234, 212, 0) 70%)',
              pointerEvents: 'none',
            }}
          />

          <Stack spacing={1.75} sx={{ position: 'relative' }}>
            {/* Greeting + Date + Refresh */}
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography
                  sx={{
                    fontSize: { xs: '1.18rem', sm: '1.35rem' },
                    fontWeight: 800,
                    lineHeight: 1.2,
                    letterSpacing: '-0.02em',
                    color: '#ffffff',
                  }}
                >
                  {greeting}
                </Typography>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 0.4, flexWrap: 'wrap' }}>
                  <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.82)', fontWeight: 500 }}>
                    {isAdmin
                      ? 'Factory snapshot & pending work'
                      : role === 'OWNER'
                        ? 'Live production & stock overview'
                        : 'Your Designs & details'}
                  </Typography>
                  {todayLabel && (
                    <Box
                      sx={{
                        px: 0.85,
                        py: 0.15,
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(255,255,255,0.16)',
                        color: '#ffffff',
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
                  color: '#ffffff',
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  width: 36,
                  height: 36,
                  '&:hover': { backgroundColor: 'rgba(255,255,255,0.24)' },
                }}
              >
                <RefreshOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Stack>

            {/* Primary Hero Snapshot + Readiness Progress */}
            {!loading && (
              <>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 1.5 }}>
                  <Box>
                    <Typography sx={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.75)', fontWeight: 600, letterSpacing: '0.03em', textTransform: 'uppercase' }}>
                      Active Designs
                    </Typography>
                    <Typography sx={{ fontSize: { xs: '2rem', sm: '2.35rem' }, fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {summary.totalDesigns}
                    </Typography>
                  </Box>

                  {canViewStock && summary.totalDesigns > 0 && (
                    <Box sx={{ flex: 1, maxWidth: 190, textAlign: 'right' }}>
                      <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#ccfbf1', mb: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                        {readinessPct}% fabric ready
                      </Typography>
                      <LinearProgress
                        variant="determinate"
                        value={readinessPct}
                        sx={{
                          height: 7,
                          borderRadius: '9999px',
                          backgroundColor: 'rgba(255,255,255,0.2)',
                          '& .MuiLinearProgress-bar': {
                            borderRadius: '9999px',
                            background: 'linear-gradient(90deg, #5eead4 0%, #34d399 100%)',
                          },
                        }}
                      />
                    </Box>
                  )}
                </Stack>

                {/* 4 Frosted Metric Pills */}
                <Grid container spacing={0.85}>
                  {[
                    { label: 'Colors', value: summary.totalColors, onClick: () => onNavigate?.('list') },
                    {
                      label: 'In Stock',
                      value: canViewStock ? designsWithStockCount : '—',
                      onClick: canViewStock ? () => onNavigate?.('godown') : undefined,
                    },
                    {
                      label: 'Need Fabric',
                      value: canViewStock ? designsPendingFabricCount : '—',
                      onClick: canViewStock ? () => onNavigate?.('godown') : undefined,
                    },
                    { label: 'Sent Cutting', value: summary.sentToCutting, onClick: () => onNavigate?.('list') },
                  ].map((m) => (
                    <Grid key={m.label} size={{ xs: 3 }}>
                      <Box
                        role={m.onClick ? 'button' : undefined}
                        tabIndex={m.onClick ? 0 : undefined}
                        onClick={m.onClick}
                        onKeyDown={m.onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && m.onClick() : undefined}
                        sx={{
                          px: { xs: 0.75, sm: 1.25 },
                          py: { xs: 0.85, sm: 1 },
                          borderRadius: '12px',
                          backgroundColor: 'rgba(255,255,255,0.13)',
                          border: '1px solid rgba(255,255,255,0.16)',
                          textAlign: 'center',
                          cursor: m.onClick ? 'pointer' : 'default',
                          transition: 'background-color 120ms ease',
                          '&:hover': m.onClick ? { backgroundColor: 'rgba(255,255,255,0.22)' } : undefined,
                        }}
                      >
                        <Typography sx={{ fontSize: { xs: '1.08rem', sm: '1.22rem' }, fontWeight: 800, color: '#ffffff', lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>
                          {m.value}
                        </Typography>
                        <Typography sx={{ fontSize: '0.62rem', color: 'rgba(255,255,255,0.82)', fontWeight: 600, mt: 0.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {m.label}
                        </Typography>
                      </Box>
                    </Grid>
                  ))}
                </Grid>
              </>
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
          <LoadingState label="Loading factory overview..." />
        ) : (
          <>
            {/* 2. QUICK ACTIONS — Distinct Color-Coded Icon Tiles */}
            {isAdmin ? (
              <Box>
                <DashboardSectionLabel title="Quick Actions" />
                <Grid container spacing={1.1}>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<AddBoxOutlinedIcon sx={{ fontSize: 21 }} />}
                      label="New Design"
                      subtitle="Job card & colors"
                      variant="indigo"
                      onClick={() => onNavigate?.('new')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<Inventory2OutlinedIcon sx={{ fontSize: 21 }} />}
                      label="Add Fabric"
                      subtitle="Bill & roll meters"
                      variant="teal"
                      onClick={() => onNavigate?.('fabric-entry')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<OutboundOutlinedIcon sx={{ fontSize: 21 }} />}
                      label="Issue Material"
                      subtitle="Neck & Dupatta"
                      variant="royal"
                      onClick={() => onNavigate?.('issue-material')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard
                      icon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 21 }} />}
                      label="Receive Return"
                      subtitle="Back to Godown"
                      variant="amber"
                      onClick={() => onNavigate?.('return-material')}
                    />
                  </Grid>
                </Grid>
              </Box>
            ) : canViewStock ? (
              <Box>
                <DashboardSectionLabel title="Quick Access" />
                <Grid container spacing={1.1}>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard icon={<ListAltOutlinedIcon sx={{ fontSize: 21 }} />} label="Designs" subtitle="View register" variant="indigo" onClick={() => onNavigate?.('list')} />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard icon={<WarehouseOutlinedIcon sx={{ fontSize: 21 }} />} label="Godown" subtitle="Stock & rolls" variant="teal" onClick={() => onNavigate?.('godown')} />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard icon={<OutboundOutlinedIcon sx={{ fontSize: 21 }} />} label="Issues" subtitle="Given material" variant="royal" onClick={() => onNavigate?.('issue-material')} />
                  </Grid>
                  <Grid size={{ xs: 6, sm: 3 }}>
                    <QuickActionCard icon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 21 }} />} label="Returns" subtitle="Pending items" variant="amber" onClick={() => onNavigate?.('return-material')} />
                  </Grid>
                </Grid>
              </Box>
            ) : null}

            {/* 3. NEEDS ATTENTION — Standout Tinted Action Cards */}
            {canViewStock && (
              <Box>
                <DashboardSectionLabel title="Needs Attention" count={pendingTasks.length} />
                {pendingTasks.length === 0 ? (
                  <Box
                    sx={{
                      p: 1.65,
                      borderRadius: '16px',
                      backgroundColor: '#ECF8F3',
                      border: '1px solid #A8E3CD',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25,
                    }}
                  >
                    <Box
                      sx={{
                        width: 38,
                        height: 38,
                        borderRadius: '12px',
                        backgroundColor: '#15966A',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 20 }} />
                    </Box>
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 700, color: '#065f46' }}>
                        All caught up!
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#047857' }}>
                        No pending fabric entries, issues, or returns right now.
                      </Typography>
                    </Box>
                  </Box>
                ) : (
                  <Stack spacing={1.05}>
                    {pendingTasks.map((t) => (
                      <Box
                        key={t.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onNavigate?.(t.target)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onNavigate?.(t.target)}
                        sx={{
                          p: { xs: 1.35, sm: 1.6 },
                          borderRadius: '16px',
                          backgroundColor: t.bg,
                          border: `1px solid ${t.border}`,
                          borderLeft: `4px solid ${t.accent}`,
                          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.25,
                          cursor: 'pointer',
                          transition: 'transform 100ms ease',
                          '&:active': { transform: 'scale(0.99)' },
                        }}
                      >
                        <Box
                          sx={{
                            width: 38,
                            height: 38,
                            borderRadius: '12px',
                            backgroundColor: t.btnBg,
                            color: '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {t.icon}
                        </Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033', lineHeight: 1.25, fontSize: '0.84rem' }}>
                            {t.title}
                          </Typography>
                          <Typography variant="caption" sx={{ color: '#475569', display: 'block', lineHeight: 1.28, mt: 0.2 }}>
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
                            minHeight: 32,
                            px: 1.4,
                            borderRadius: '9999px',
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            background: t.btnBg,
                            boxShadow: 'none',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                            '&:hover': { background: t.btnBg, filter: 'brightness(0.92)' },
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

            {/* 3B. FABRIC PENDING NOTES — Active Reminders Across Designs (ADMIN / OWNER only) */}
            {canViewStock && (notesMigrationPending || pendingNotes.length > 0) && (
              <Box>
                <DashboardSectionLabel
                  title="Fabric Pending Notes"
                  count={pendingNotes.length}
                />
                {notesMigrationPending ? (
                  <Box
                    sx={{
                      p: 1.5,
                      borderRadius: '14px',
                      backgroundColor: '#FEF9EE',
                      border: '1px solid #EBD09B',
                    }}
                  >
                    <Typography variant="caption" sx={{ color: '#8C5E0F', fontWeight: 700, display: 'block', fontSize: '0.78rem' }}>
                      Migration pending approval
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.72rem' }}>
                      Apply the draft Fabric Pending Notes migration on Supabase to enable reminders here.
                    </Typography>
                  </Box>
                ) : (
                  <Stack spacing={0.9}>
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
                            p: { xs: 1.3, sm: 1.5 },
                            borderRadius: '14px',
                            backgroundColor: '#FFFDF8',
                            border: '1px solid #EBD09B',
                            borderLeft: '4px solid #D99A28',
                            boxShadow: '0 2px 8px rgba(217, 154, 40, 0.08)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.2,
                            cursor: 'pointer',
                            transition: 'transform 100ms ease, box-shadow 130ms ease',
                            '&:hover': { boxShadow: '0 5px 14px rgba(217, 154, 40, 0.14)' },
                            '&:active': { transform: 'scale(0.99)' },
                          }}
                        >
                          <Box
                            sx={{
                              minWidth: 50,
                              height: 44,
                              px: 0.85,
                              borderRadius: '11px',
                              backgroundColor: '#F9EBD0',
                              color: '#8C5E0F',
                              fontWeight: 800,
                              fontSize: '0.82rem',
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
                            <Stack direction="row" spacing={0.65} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
                              <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033', fontSize: '0.86rem', lineHeight: 1.2 }}>
                                {note.fabric_type}
                              </Typography>
                              {colorLabel && (
                                <Box
                                  component="span"
                                  sx={{
                                    px: 0.75,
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
                            <Typography
                              variant="caption"
                              sx={{
                                color: '#475569',
                                display: 'block',
                                mt: 0.28,
                                fontSize: '0.75rem',
                                lineHeight: 1.3,
                                wordBreak: 'break-word',
                              }}
                            >
                              {note.pending_details}
                            </Typography>
                          </Box>

                          <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center', flexShrink: 0 }}>
                            <StatusPill label="Pending" tone="amber" />
                            <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8' }} />
                          </Stack>
                        </Box>
                      );
                    })}
                  </Stack>
                )}
              </Box>
            )}

            {/* 4. RECENT DESIGNS & RECENT ISSUES */}
            <Grid container spacing={2.25}>
              <Grid size={{ xs: 12, lg: canViewStock ? 7 : 12 }}>
                <DashboardSectionLabel
                  title="Recent Designs"
                  count={designStockOverview.length}
                  action={
                    <Button
                      size="small"
                      endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                      onClick={() => onNavigate?.('list')}
                      sx={{ minHeight: 26, py: 0, px: 0.75, fontSize: '0.75rem', fontWeight: 700 }}
                    >
                      View all
                    </Button>
                  }
                />

                {designStockOverview.length === 0 ? (
                  <Box sx={{ borderRadius: '16px', backgroundColor: '#ffffff', border: '1px solid #e6e8ec' }}>
                    <EmptyState
                      icon={<StyleOutlinedIcon />}
                      title="No Designs Yet"
                      description="Create a Design to track colors and fabric stock."
                    />
                  </Box>
                ) : (
                  <Stack spacing={1}>
                    {designStockOverview.map((d) => (
                      <Box
                        key={d.program_id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectDesign?.(d.program_id)}
                        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(d.program_id)}
                        sx={{
                          p: { xs: 1.25, sm: 1.4 },
                          borderRadius: '14px',
                          backgroundColor: '#ffffff',
                          border: '1px solid #e6e8ec',
                          borderLeft: `3.5px solid ${d.has_stock ? '#168C83' : '#D99024'}`,
                          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.038)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.25,
                          cursor: 'pointer',
                          transition: 'transform 100ms ease, box-shadow 130ms ease',
                          '&:hover': { boxShadow: '0 5px 14px rgba(15, 23, 42, 0.07)' },
                          '&:active': { transform: 'scale(0.99)' },
                        }}
                      >
                        <Box
                          sx={{
                            minWidth: 50,
                            height: 44,
                            px: 0.85,
                            borderRadius: '12px',
                            backgroundColor: d.has_stock ? '#EDF8F7' : '#EEF1FB',
                            color: d.has_stock ? '#117069' : '#27378B',
                            fontWeight: 800,
                            fontSize: '0.82rem',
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
                          <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', lineHeight: 1.25, fontSize: '0.86rem' }}>
                            {d.party_name || `Design ${d.program_code}`}
                          </Typography>
                          <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.35, mt: 0.35 }}>
                            <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', fontSize: '0.7rem' }}>
                              {d.color_count} {d.color_count === 1 ? 'Color' : 'Colors'}
                            </Typography>
                            {d.fabric_types.slice(0, 2).map((ft) => (
                              <Box
                                key={ft}
                                sx={{
                                  px: 0.75,
                                  py: 0.1,
                                  borderRadius: '6px',
                                  backgroundColor: '#EAEEF5',
                                  color: '#334155',
                                  fontSize: '0.66rem',
                                  fontWeight: 600,
                                }}
                              >
                                {ft}
                              </Box>
                            ))}
                            {d.fabric_types.length > 2 && (
                              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.66rem' }}>
                                +{d.fabric_types.length - 2}
                              </Typography>
                            )}
                            {d.fabric_types.length === 0 && (
                              <Typography variant="caption" sx={{ color: '#b45309', fontSize: '0.68rem', fontWeight: 600 }}>
                                No fabric yet
                              </Typography>
                            )}
                          </Stack>
                        </Box>

                        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
                          <StatusPill
                            label={d.has_stock ? 'Ready' : 'Need Fabric'}
                            tone={d.has_stock ? 'green' : 'amber'}
                          />
                          <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94a3b8' }} />
                        </Stack>
                      </Box>
                    ))}
                  </Stack>
                )}
              </Grid>

              {canViewStock && (
                <Grid size={{ xs: 12, lg: 5 }}>
                  <DashboardSectionLabel
                    title="Recent Issues"
                    action={
                      <Button
                        size="small"
                        endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 14 }} />}
                        onClick={() => onNavigate?.('issue-material')}
                        sx={{ minHeight: 26, py: 0, px: 0.75, fontSize: '0.75rem', fontWeight: 700 }}
                      >
                        View all
                      </Button>
                    }
                  />

                  <Box
                    sx={{
                      borderRadius: '16px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #e6e8ec',
                      boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                      overflow: 'clip',
                    }}
                  >
                    {recentActivities.length === 0 ? (
                      <Box sx={{ py: 4, px: 2, textAlign: 'center' }}>
                        <Typography variant="caption" color="text.secondary">
                          No recent material issues yet.
                        </Typography>
                      </Box>
                    ) : (
                      recentActivities.map((item, idx) => {
                        const isDup = item.material_type === 'DUPATTA';
                        return (
                          <Stack
                            key={item.id}
                            direction="row"
                            spacing={1.15}
                            sx={{
                              px: 1.4,
                              py: 1.15,
                              alignItems: 'center',
                              borderBottom: idx < recentActivities.length - 1 ? '1px solid #EAEEF5' : 'none',
                            }}
                          >
                            <Box
                              sx={{
                                width: 34,
                                height: 34,
                                borderRadius: '11px',
                                backgroundColor: isDup ? '#168C83' : '#3346A8',
                                color: '#FFFFFF',
                                fontWeight: 800,
                                fontSize: '0.74rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {isDup ? 'D' : 'N'}
                            </Box>
                            <Box sx={{ minWidth: 0, flex: 1 }}>
                              <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', lineHeight: 1.25, fontSize: '0.82rem' }}>
                                {item.program_code} · {item.color_name || '—'}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.69rem' }}>
                                {isDup ? 'Dupatta' : 'Neck'} → {item.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · {formatDisplayDate(item.issue_date)}
                              </Typography>
                            </Box>
                            <Box
                              sx={{
                                px: 0.9,
                                py: 0.35,
                                borderRadius: '8px',
                                backgroundColor: isDup ? '#EDF8F7' : '#EEF1FB',
                                color: isDup ? '#117069' : '#27378B',
                                fontWeight: 800,
                                fontSize: '0.76rem',
                                fontVariantNumeric: 'tabular-nums',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {formatMeters(item.meter_qty)}
                            </Box>
                          </Stack>
                        );
                      })
                    )}
                  </Box>
                </Grid>
              )}
            </Grid>
          </>
        )}
      </Stack>
    </Box>
  );
}
