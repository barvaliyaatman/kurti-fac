import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  Grid,
  InputAdornment,
  LinearProgress,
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
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import {
  CompactPagination,
  EmptyState,
  GroupedSheet,
  LoadingState,
  NextStepBanner,
  PageHeader,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import { formatDisplayDate } from '../../services/godownService.js';
import defaultHandworkService from '../../services/handworkService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';
import { partitionReturnDesigns } from '../../services/workflowSummaryService.js';
import DupattaPcsReceiptDialog from './DupattaPcsReceiptDialog.jsx';
import NeckPcsReceiptDialog from './NeckPcsReceiptDialog.jsx';
import ReturnEntryDialog from './ReturnEntryDialog.jsx';

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

function SummaryCard({ label, value, sublabel, icon, bg, border, accent, textColor, active, onClick }) {
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick?.()}
      sx={{
        p: { xs: 1.2, sm: 1.6 },
        borderRadius: '16px',
        backgroundColor: bg,
        border: '1.5px solid',
        borderColor: active ? accent : border,
        boxShadow: active ? `0 4px 12px ${border}` : '0 2px 6px rgba(23, 32, 51, 0.03)',
        height: '100%',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 0.4,
        transition: 'transform 100ms ease, border-color 140ms ease',
        '&:active': { transform: 'scale(0.98)' },
      }}
    >
      <Stack direction="row" spacing={0.55} sx={{ alignItems: 'center', color: accent }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 700, color: textColor, fontSize: { xs: '0.68rem', sm: '0.74rem' }, lineHeight: 1.15 }}>
          {label}
        </Typography>
      </Stack>
      <Box>
        <Typography
          sx={{
            fontSize: { xs: '1.35rem', sm: '1.55rem' },
            fontWeight: 800,
            color: textColor,
            lineHeight: 1.1,
            letterSpacing: '-0.025em',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {value}
        </Typography>
        <Typography variant="caption" sx={{ color: textColor, opacity: 0.8, fontSize: '0.66rem', display: { xs: 'none', sm: 'block' } }}>
          {sublabel}
        </Typography>
      </Box>
    </Box>
  );
}

function FilterPill({ label, active, color = '#3346A8', onClick }) {
  return (
    <Button
      size="small"
      onClick={onClick}
      variant={active ? 'contained' : 'outlined'}
      sx={{
        minHeight: 34,
        px: 1.4,
        borderRadius: '9999px',
        fontSize: '0.75rem',
        fontWeight: active ? 700 : 600,
        whiteSpace: 'nowrap',
        flexShrink: 0,
        backgroundColor: active ? color : '#FFFFFF',
        borderColor: active ? color : '#CDD4E2',
        color: active ? '#FFFFFF' : '#334155',
        boxShadow: active ? '0 2px 6px rgba(23, 32, 51, 0.14)' : 'none',
        '&:hover': {
          backgroundColor: active ? color : '#F8F9FC',
          borderColor: active ? color : '#94A3B8',
          filter: active ? 'brightness(0.94)' : 'none',
        },
      }}
    >
      {label}
    </Button>
  );
}

function ReturnIssueItem({ issue, isAdmin, onReturn, onNeckPcs, onDupattaPcs, showDesign = false, divider = false }) {
  const isDup = issue.material_type === 'DUPATTA';
  const issued = Number(issue.meter_qty ?? 0);
  const returned = Number(issue.total_returned_meters ?? 0);
  const remaining = Number(issue.outstanding_meters ?? Math.max(issued - returned, 0));
  const isPartial = returned > 0 && remaining > 0;
  const pct = issued > 0 ? Math.min(Math.round((returned / issued) * 100), 100) : 0;
  const accentColor = isPartial ? '#3346A8' : '#D99024';
  const accentBg = isPartial ? '#EEF1FB' : '#FDF6E9';
  const accentText = isPartial ? '#27378B' : '#9B6512';

  return (
    <Box
      sx={{
        px: { xs: 1.4, sm: 1.75 },
        py: 1.4,
        borderBottom: divider ? '1px solid #EAEEF5' : 'none',
        backgroundColor: '#FFFFFF',
      }}
    >
      {/* Top Identity Row */}
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.35 }}>
            <Typography variant="body1" sx={{ fontWeight: 700, color: '#172033', fontSize: '0.88rem', lineHeight: 1.25 }}>
              {showDesign ? `Design ${issue.program_code} · ${formatColorText(issue)}` : formatColorText(issue)}
            </Typography>
            <StatusPill
              label={isPartial ? 'Open · Partial' : 'Pending'}
              tone={isPartial ? 'blue' : 'amber'}
            />
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, fontSize: '0.73rem' }}>
            {showDesign && `${isDup ? 'Dupatta' : 'Neck'} · `}
            {issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · {issue.fabric_type} · Issued {formatDisplayDate(issue.issue_date)}
          </Typography>
        </Box>
      </Stack>

      {/* Clear 3-column Metric Readout (Remaining visually prominent) */}
      <Grid container spacing={1} sx={{ mb: isPartial ? 1 : 1.15 }}>
        <Grid size={{ xs: 4 }}>
          <Box sx={{ px: 1, py: 0.7, borderRadius: '10px', backgroundColor: '#F8F9FC' }}>
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600, display: 'block', fontSize: '0.67rem' }}>
              Issued
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontVariantNumeric: 'tabular-nums', fontSize: '0.82rem' }}>
              {formatMeters(issued)}
            </Typography>
          </Box>
        </Grid>

        <Grid size={{ xs: 4 }}>
          <Box sx={{ px: 1, py: 0.7, borderRadius: '10px', backgroundColor: '#ECF8F3' }}>
            <Typography variant="caption" sx={{ color: '#0F6E4E', fontWeight: 600, display: 'block', fontSize: '0.67rem' }}>
              Returned
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#15966A', fontVariantNumeric: 'tabular-nums', fontSize: '0.82rem' }}>
              {formatMeters(returned)}
            </Typography>
          </Box>
        </Grid>

        <Grid size={{ xs: 4 }}>
          <Box sx={{ px: 1, py: 0.7, borderRadius: '10px', backgroundColor: accentBg, border: `1px solid ${isPartial ? '#C5CEED' : '#F0CC88'}` }}>
            <Typography variant="caption" sx={{ color: accentText, fontWeight: 700, display: 'block', fontSize: '0.67rem' }}>
              Remaining
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 800, color: accentText, fontVariantNumeric: 'tabular-nums', fontSize: '0.86rem' }}>
              {formatMeters(remaining)}
            </Typography>
          </Box>
        </Grid>
      </Grid>

      {isPartial && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.15 }}>
          <LinearProgress
            variant="determinate"
            value={pct}
            sx={{
              flex: 1,
              height: 6,
              borderRadius: '9999px',
              backgroundColor: '#E4E8F0',
              '& .MuiLinearProgress-bar': {
                borderRadius: '9999px',
                backgroundColor: '#15966A',
              },
            }}
          />
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F6E4E', fontSize: '0.69rem', fontVariantNumeric: 'tabular-nums' }}>
            {pct}% back
          </Typography>
        </Stack>
      )}

      {/* Primary Action Row */}
      {isAdmin && (
        <Stack direction="row" spacing={0.85} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          <Button
            size="small"
            variant="contained"
            startIcon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 16 }} />}
            onClick={() => onReturn(issue)}
            sx={{
              flex: { xs: 1, sm: 'initial' },
              minHeight: 38,
              px: 2,
              backgroundColor: accentColor,
              '&:hover': { backgroundColor: isPartial ? '#27378B' : '#B97818' },
            }}
          >
            Receive Return
          </Button>
          {issue.destination === 'EMBROIDERY' && issue.material_type === 'NECK' && (
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              startIcon={<InventoryOutlinedIcon sx={{ fontSize: 15 }} />}
              onClick={() => onNeckPcs(issue)}
              sx={{ minHeight: 38 }}
            >
              Neck PCS
            </Button>
          )}
          {issue.destination === 'EMBROIDERY' && issue.material_type === 'DUPATTA' && (
            <Button
              size="small"
              variant="outlined"
              color="secondary"
              startIcon={<InventoryOutlinedIcon sx={{ fontSize: 15 }} />}
              onClick={() => onDupattaPcs(issue)}
              sx={{ minHeight: 38 }}
            >
              Dupatta PCS
            </Button>
          )}
        </Stack>
      )}
    </Box>
  );
}

/**
 * Return Material Page — Clean, Premium, Mobile-First Redesign.
 *  - 3 distinct summary cards: Pending (soft amber), Open (soft blue), Completed (soft green).
 *  - Touch-friendly Material & Stage filters.
 *  - Pending tab groups entries by Design with separate Neck & Dupatta sections.
 *  - Open tab highlights partially returned entries with progress bars.
 *  - Completed tab keeps finished Designs & return history visually calm and readable.
 *  - Preserves all existing RPCs, partial-return logic, PCS receipts, and cutoff filtering.
 */
export default function ReturnMaterialPage({
  role,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
  productionIssueService = defaultProductionIssueService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onReturned,
  onNavigate,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [issues, setIssues] = useState([]);
  const [returns, setReturns] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'OPEN' | 'COMPLETED'
  const [search, setSearch] = useState('');
  const [componentFilter, setComponentFilter] = useState('ALL');
  const [destFilter, setDestFilter] = useState('ALL');
  const [pendingPage, setPendingPage] = useState(1);
  const [openPage, setOpenPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [completedPage, setCompletedPage] = useState(1);
  const PAGE_SIZE = 15;

  const [returnTarget, setReturnTarget] = useState(null);
  const [neckPcsTarget, setNeckPcsTarget] = useState(null);
  const [dupattaPcsTarget, setDupattaPcsTarget] = useState(null);

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');

    const [issueRes, retRes, cutoffRes] = await Promise.all([
      neckDupattaService.listIssues(),
      neckDupattaService.listReturns(),
      cutoffService.getOperationalResetCutoff(),
    ]);

    if (issueRes.error) {
      setIssues([]);
      setError(issueRes.error.message || 'Unable to load issued records.');
    } else {
      setIssues(issueRes.data || []);
    }
    setReturns(retRes?.error ? [] : (retRes?.data || []));
    setCutoffIso(cutoffRes?.resetAt || null);
    setLoading(false);
  }, [canView, neckDupattaService, cutoffService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const activeIssues = useMemo(
    () => filterAfterResetCutoff(issues, cutoffIso, 'created_at'),
    [issues, cutoffIso]
  );

  const activeReturns = useMemo(
    () => filterAfterResetCutoff(returns, cutoffIso, 'created_at'),
    [returns, cutoffIso]
  );

  const { pendingDesigns, completedDesigns } = useMemo(
    () => partitionReturnDesigns(activeIssues),
    [activeIssues]
  );

  const pendingReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeIssues.filter((i) => {
      if (Number(i.outstanding_meters ?? i.meter_qty ?? 0) <= 0) return false;
      if (componentFilter !== 'ALL' && i.material_type !== componentFilter) return false;
      if (destFilter !== 'ALL' && i.destination !== destFilter) return false;
      if (!q) return true;
      return `${i.program_code} ${i.party_name || ''} ${i.color_no || ''} ${i.color_name} ${i.fabric_type} ${i.destination}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeIssues, search, componentFilter, destFilter]);

  // Open (partially returned) entries
  const openPartialReturns = useMemo(
    () =>
      pendingReturns.filter(
        (i) => Number(i.total_returned_meters ?? 0) > 0 && Number(i.outstanding_meters ?? 0) > 0
      ),
    [pendingReturns]
  );

  // Group pending returns cleanly by Design, splitting Neck and Dupatta inside each Design
  const groupedPendingDesigns = useMemo(() => {
    const map = new Map();
    for (const iss of pendingReturns) {
      if (!map.has(iss.program_id)) {
        map.set(iss.program_id, {
          program_id: iss.program_id,
          program_code: iss.program_code,
          party_name: iss.party_name || '',
          neckItems: [],
          dupattaItems: [],
          totalRemaining: 0,
        });
      }
      const g = map.get(iss.program_id);
      if (iss.material_type === 'DUPATTA') g.dupattaItems.push(iss);
      else g.neckItems.push(iss);
      g.totalRemaining = Number((g.totalRemaining + Number(iss.outstanding_meters ?? iss.meter_qty ?? 0)).toFixed(3));
    }
    return [...map.values()].sort((a, b) =>
      (a.program_code || '').localeCompare(b.program_code || '', undefined, { numeric: true })
    );
  }, [pendingReturns]);

  const filteredCompletedDesigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return completedDesigns;
    return completedDesigns.filter((d) =>
      `${d.program_code} ${d.party_name || ''}`.toLowerCase().includes(q)
    );
  }, [completedDesigns, search]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeReturns.filter((r) => {
      if (componentFilter !== 'ALL' && r.material_type !== componentFilter) return false;
      if (destFilter !== 'ALL' && r.source_destination !== destFilter) return false;
      if (!q) return true;
      return `${r.program_code} ${r.party_name || ''} ${r.color_no || ''} ${r.color_name} ${r.fabric_type} ${r.source_destination}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeReturns, search, componentFilter, destFilter]);

  useEffect(() => {
    setPendingPage(1);
    setOpenPage(1);
    setHistoryPage(1);
    setCompletedPage(1);
  }, [search, componentFilter, destFilter]);

  const pagedDesignGroups = useMemo(
    () => groupedPendingDesigns.slice((pendingPage - 1) * PAGE_SIZE, pendingPage * PAGE_SIZE),
    [groupedPendingDesigns, pendingPage]
  );

  const pagedOpenReturns = useMemo(
    () => openPartialReturns.slice((openPage - 1) * PAGE_SIZE, openPage * PAGE_SIZE),
    [openPartialReturns, openPage]
  );

  const pagedCompletedDesigns = useMemo(
    () => filteredCompletedDesigns.slice((completedPage - 1) * PAGE_SIZE, completedPage * PAGE_SIZE),
    [filteredCompletedDesigns, completedPage]
  );

  const pagedReturns = useMemo(
    () => filteredReturns.slice((historyPage - 1) * PAGE_SIZE, historyPage * PAGE_SIZE),
    [filteredReturns, historyPage]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Return Material.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      <PageHeader
        icon={<AssignmentReturnOutlinedIcon fontSize="small" />}
        title="Return Material"
        subtitle="Track and receive Neck & Dupatta returns back into Godown."
        tone="amber"
        actions={
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadData}
            disabled={loading}
          >
            Refresh
          </Button>
        }
      />

      {successMsg && (
        <NextStepBanner
          title="Return Recorded"
          description={successMsg}
          onClose={() => setSuccessMsg('')}
          actions={[
            { label: 'View Completed', onClick: () => setTab('COMPLETED') },
            ...(typeof onNavigate === 'function'
              ? [
                { label: 'Check Godown', onClick: () => onNavigate('godown') },
                { label: 'Issue Material', onClick: () => onNavigate('issue-material') },
              ]
              : []),
          ]}
        />
      )}

      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.75 }}>
          {friendlyErrorMessage(error, 'Could not load return records. Please refresh and try again.')}
        </Alert>
      )}

      {/* 1. Three Distinct Summary Cards: Pending (Amber), Open (Blue), Completed (Green) */}
      <Grid container spacing={1.1} sx={{ mb: 2 }}>
        <Grid size={{ xs: 4 }}>
          <SummaryCard
            label="Pending"
            value={pendingDesigns.length}
            sublabel="Designs waiting"
            icon={<HourglassTopOutlinedIcon sx={{ fontSize: 16 }} />}
            bg="#FDF6E9"
            border="#F0CC88"
            accent="#D99024"
            textColor="#9B6512"
            active={tab === 'PENDING'}
            onClick={() => setTab('PENDING')}
          />
        </Grid>
        <Grid size={{ xs: 4 }}>
          <SummaryCard
            label="Open"
            value={openPartialReturns.length}
            sublabel="Partially back"
            icon={<AssignmentReturnOutlinedIcon sx={{ fontSize: 16 }} />}
            bg="#EEF1FB"
            border="#C5CEED"
            accent="#3346A8"
            textColor="#27378B"
            active={tab === 'OPEN'}
            onClick={() => setTab('OPEN')}
          />
        </Grid>
        <Grid size={{ xs: 4 }}>
          <SummaryCard
            label="Completed"
            value={completedDesigns.length}
            sublabel="All returned"
            icon={<CheckCircleOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
            bg="#ECF8F3"
            border="#A8E3CD"
            accent="#15966A"
            textColor="#0F6E4E"
            active={tab === 'COMPLETED'}
            onClick={() => setTab('COMPLETED')}
          />
        </Grid>
      </Grid>

      {/* 2. Search & Comfortable Touch-Friendly Filters */}
      <Card sx={{ mb: 1.75, p: { xs: 1.25, sm: 1.5 } }}>
        <Stack spacing={1.25}>
          <TextField
            id="return-material-search"
            placeholder="Search Design No., Party, Color, or Fabric..."
            size="small"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlinedIcon sx={{ fontSize: 18, color: '#64748B' }} />
                  </InputAdornment>
                ),
              },
            }}
          />

          <Stack spacing={0.85}>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
              {[
                { id: 'ALL', label: 'All Components' },
                { id: 'NECK', label: 'Neck' },
                { id: 'DUPATTA', label: 'Dupatta' },
              ].map((opt) => (
                <FilterPill
                  key={opt.id}
                  label={opt.label}
                  active={componentFilter === opt.id}
                  color="#3346A8"
                  onClick={() => setComponentFilter(opt.id)}
                />
              ))}
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
              {[
                { id: 'ALL', label: 'All Stages' },
                { id: 'EMBROIDERY', label: 'Embroidery' },
                { id: 'KHATLI', label: 'Khatli' },
              ].map((opt) => (
                <FilterPill
                  key={opt.id}
                  label={opt.label}
                  active={destFilter === opt.id}
                  color="#168C83"
                  onClick={() => setDestFilter(opt.id)}
                />
              ))}
            </Stack>
          </Stack>
        </Stack>
      </Card>

      {/* Tabs */}
      <Card sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} variant="fullWidth">
          <Tab value="PENDING" label={`Pending (${groupedPendingDesigns.length})`} />
          <Tab value="OPEN" label={`Open (${openPartialReturns.length})`} />
          <Tab value="COMPLETED" label={`Completed (${completedDesigns.length})`} />
        </Tabs>
      </Card>

      {loading ? (
        <LoadingState label="Loading returns..." />
      ) : tab === 'PENDING' ? (
        /* 3. PENDING RETURNS — Grouped cleanly by Design with separate Neck & Dupatta sections */
        groupedPendingDesigns.length === 0 ? (
          <Card>
            <EmptyState
              icon={<CheckCircleOutlineOutlinedIcon />}
              title="All Returns Clear"
              description="No pending Neck or Dupatta returns match your filter right now."
            />
          </Card>
        ) : (
          <Stack spacing={2}>
            {pagedDesignGroups.map((group) => (
              <Card key={group.program_id} sx={{ overflow: 'clip' }}>
                {/* Clean Design Section Header */}
                <Box
                  sx={{
                    px: { xs: 1.4, sm: 1.75 },
                    py: 1.25,
                    backgroundColor: '#F8F9FC',
                    borderBottom: '1px solid #E4E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                  }}
                >
                  <Stack direction="row" spacing={1.15} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Box
                      sx={{
                        minWidth: 46,
                        height: 38,
                        px: 0.75,
                        borderRadius: '10px',
                        backgroundColor: '#FDF6E9',
                        border: '1px solid #F0CC88',
                        color: '#9B6512',
                        fontWeight: 800,
                        fontSize: '0.8rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {group.program_code}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body1" sx={{ fontWeight: 800, color: '#172033', lineHeight: 1.2 }}>
                        {group.party_name || `Design ${group.program_code}`}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Design {group.program_code}
                        {group.neckItems.length > 0 ? ` · ${group.neckItems.length} Neck` : ''}
                        {group.dupattaItems.length > 0 ? ` · ${group.dupattaItems.length} Dupatta` : ''}
                      </Typography>
                    </Box>
                  </Stack>

                  <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                    <Typography variant="caption" sx={{ color: '#9B6512', fontWeight: 600, display: 'block', fontSize: '0.66rem' }}>
                      Remaining
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 800, color: '#B97818', fontVariantNumeric: 'tabular-nums' }}>
                      {formatMeters(group.totalRemaining)}
                    </Typography>
                  </Box>
                </Box>

                {/* Separate NECK Group */}
                {group.neckItems.length > 0 && (
                  <Box>
                    <Box
                      sx={{
                        px: { xs: 1.4, sm: 1.75 },
                        py: 0.65,
                        backgroundColor: '#EEF1FB',
                        borderBottom: '1px solid #C5CEED',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 800, color: '#27378B', letterSpacing: '0.03em', textTransform: 'uppercase', fontSize: '0.69rem' }}>
                        Neck ({group.neckItems.length})
                      </Typography>
                    </Box>
                    {group.neckItems.map((issue, idx) => (
                      <ReturnIssueItem
                        key={issue.id}
                        issue={issue}
                        isAdmin={isAdmin}
                        onReturn={setReturnTarget}
                        onNeckPcs={setNeckPcsTarget}
                        onDupattaPcs={setDupattaPcsTarget}
                        divider={idx < group.neckItems.length - 1}
                      />
                    ))}
                  </Box>
                )}

                {group.neckItems.length > 0 && group.dupattaItems.length > 0 && <Divider />}

                {/* Separate DUPATTA Group */}
                {group.dupattaItems.length > 0 && (
                  <Box>
                    <Box
                      sx={{
                        px: { xs: 1.4, sm: 1.75 },
                        py: 0.65,
                        backgroundColor: '#EDF8F7',
                        borderBottom: '1px solid #A5E1DB',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 800, color: '#117069', letterSpacing: '0.03em', textTransform: 'uppercase', fontSize: '0.69rem' }}>
                        Dupatta ({group.dupattaItems.length})
                      </Typography>
                    </Box>
                    {group.dupattaItems.map((issue, idx) => (
                      <ReturnIssueItem
                        key={issue.id}
                        issue={issue}
                        isAdmin={isAdmin}
                        onReturn={setReturnTarget}
                        onNeckPcs={setNeckPcsTarget}
                        onDupattaPcs={setDupattaPcsTarget}
                        divider={idx < group.dupattaItems.length - 1}
                      />
                    ))}
                  </Box>
                )}
              </Card>
            ))}

            {groupedPendingDesigns.length > PAGE_SIZE && (
              <Card sx={{ overflow: 'clip' }}>
                <CompactPagination
                  totalItems={groupedPendingDesigns.length}
                  page={pendingPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPendingPage}
                />
              </Card>
            )}
          </Stack>
        )
      ) : tab === 'OPEN' ? (
        /* 4. OPEN RETURNS — Partially returned entries clearly highlighted */
        openPartialReturns.length === 0 ? (
          <Card>
            <EmptyState
              icon={<AssignmentReturnOutlinedIcon />}
              title="No Partial Returns Open"
              description="Entries that have been partially returned will appear here until complete."
            />
          </Card>
        ) : (
          <GroupedSheet>
            {pagedOpenReturns.map((issue, idx) => (
              <ReturnIssueItem
                key={issue.id}
                issue={issue}
                isAdmin={isAdmin}
                showDesign
                onReturn={setReturnTarget}
                onNeckPcs={setNeckPcsTarget}
                onDupattaPcs={setDupattaPcsTarget}
                divider={idx < pagedOpenReturns.length - 1}
              />
            ))}
            <CompactPagination
              totalItems={openPartialReturns.length}
              page={openPage}
              pageSize={PAGE_SIZE}
              onPageChange={setOpenPage}
            />
          </GroupedSheet>
        )
      ) : (
        /* 5. COMPLETED RETURNS — Visually quieter, soft green status & readable history */
        <Stack spacing={2}>
          <Card sx={{ overflow: 'clip' }}>
            <Box sx={{ px: { xs: 1.4, sm: 1.75 }, py: 1.15, backgroundColor: '#ECF8F3', borderBottom: '1px solid #A8E3CD' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F6E4E' }}>
                Completed Designs ({filteredCompletedDesigns.length})
              </Typography>
              <Typography variant="caption" sx={{ color: '#15966A' }}>
                All issued Neck and Dupatta meters have been returned.
              </Typography>
            </Box>

            {filteredCompletedDesigns.length === 0 ? (
              <Box sx={{ p: 3.5, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No Designs have completed all returns yet.
                </Typography>
              </Box>
            ) : (
              <>
                {/* Mobile Completed Rows */}
                <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                  {pagedCompletedDesigns.map((d, idx) => (
                    <Box
                      key={d.program_id}
                      sx={{
                        px: 1.4,
                        py: 1.25,
                        borderBottom: idx < pagedCompletedDesigns.length - 1 ? '1px solid #EAEEF5' : 'none',
                      }}
                    >
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.4 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>
                          Design {d.program_code}
                          {d.party_name ? (
                            <Box component="span" sx={{ fontWeight: 500, color: '#64748B', ml: 0.65 }}>
                              {d.party_name}
                            </Box>
                          ) : null}
                        </Typography>
                        <StatusPill label="Completed" tone="green" />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        Neck back: <strong>{formatMeters(d.neck_returned_m)}</strong> · Dupatta back: <strong>{formatMeters(d.dupatta_returned_m)}</strong>
                      </Typography>
                    </Box>
                  ))}
                </Box>

                {/* Desktop Table */}
                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Design No.</TableCell>
                        <TableCell>Party</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell align="right">Neck Returned</TableCell>
                        <TableCell align="right">Dupatta Returned</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedCompletedDesigns.map((d) => (
                        <TableRow key={d.program_id} hover>
                          <TableCell sx={{ fontWeight: 700 }}>{d.program_code}</TableCell>
                          <TableCell>{d.party_name || '—'}</TableCell>
                          <TableCell><StatusPill label="Completed" tone="green" /></TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatMeters(d.neck_returned_m)}</TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatMeters(d.dupatta_returned_m)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <CompactPagination
                  totalItems={filteredCompletedDesigns.length}
                  page={completedPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCompletedPage}
                />
              </>
            )}
          </Card>

          <Card sx={{ overflow: 'clip' }}>
            <Box sx={{ px: { xs: 1.4, sm: 1.75 }, py: 1.15, backgroundColor: '#F8F9FC', borderBottom: '1px solid #E4E8F0' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>
                Return History ({filteredReturns.length})
              </Typography>
            </Box>

            {filteredReturns.length === 0 ? (
              <Box sx={{ p: 3.5, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No return records recorded yet.
                </Typography>
              </Box>
            ) : (
              <>
                {/* Mobile Return History Rows */}
                <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                  {pagedReturns.map((r, idx) => {
                    const isDup = r.material_type === 'DUPATTA';
                    return (
                      <Box
                        key={r.id}
                        sx={{
                          px: 1.4,
                          py: 1.2,
                          borderBottom: idx < pagedReturns.length - 1 ? '1px solid #EAEEF5' : 'none',
                        }}
                      >
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>
                            Design {r.program_code} · {formatColorText(r)}
                          </Typography>
                          <Typography variant="body2" sx={{ fontWeight: 800, color: '#15966A', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {formatMeters(r.meter_qty)}
                          </Typography>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2 }}>
                          {isDup ? 'Dupatta' : 'Neck'} · From {r.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · {formatDisplayDate(r.return_date)}
                        </Typography>
                        {r.remarks && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.15 }}>
                            Note: {r.remarks}
                          </Typography>
                        )}
                      </Box>
                    );
                  })}
                </Box>

                {/* Desktop Table */}
                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Return Date</TableCell>
                        <TableCell>Design / Color</TableCell>
                        <TableCell>Component</TableCell>
                        <TableCell>From</TableCell>
                        <TableCell align="right">Returned</TableCell>
                        <TableCell>Remarks</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedReturns.map((r) => (
                        <TableRow key={r.id} hover>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(r.return_date)}</TableCell>
                          <TableCell><strong>{r.program_code}</strong> · {formatColorText(r)}</TableCell>
                          <TableCell>
                            <StatusPill
                              label={r.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                              tone={r.material_type === 'DUPATTA' ? 'lavender' : 'blue'}
                            />
                          </TableCell>
                          <TableCell>{r.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color: '#15966A', fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(r.meter_qty)}
                          </TableCell>
                          <TableCell>{r.remarks || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <CompactPagination
                  totalItems={filteredReturns.length}
                  page={historyPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setHistoryPage}
                />
              </>
            )}
          </Card>
        </Stack>
      )}

      {isAdmin && (
        <>
          <ReturnEntryDialog
            open={Boolean(returnTarget)}
            issue={returnTarget}
            service={neckDupattaService}
            onClose={() => setReturnTarget(null)}
            onSaved={async (saved) => {
              setReturnTarget(null);
              setSuccessMsg(`Returned ${formatMeters(saved?.meter_qty)} back to Godown ${saved?.material_type || ''}.`);
              await loadData();
              onReturned?.(saved);
            }}
          />
          <NeckPcsReceiptDialog
            open={Boolean(neckPcsTarget)}
            issue={neckPcsTarget}
            service={handworkService}
            onClose={() => setNeckPcsTarget(null)}
            onSaved={async (saved) => {
              setNeckPcsTarget(null);
              setSuccessMsg(`Recorded ${saved?.pcs_qty || 0} Returned Neck PCS into Godown.`);
              await loadData();
              onReturned?.(saved);
            }}
          />
          <DupattaPcsReceiptDialog
            open={Boolean(dupattaPcsTarget)}
            issue={dupattaPcsTarget}
            service={productionIssueService}
            onClose={() => setDupattaPcsTarget(null)}
            onSaved={async (saved) => {
              setDupattaPcsTarget(null);
              setSuccessMsg(`Recorded ${saved?.pcs_qty || 0} Returned Dupatta PCS into Godown.`);
              await loadData();
              onReturned?.(saved);
            }}
          />
        </>
      )}
    </Box>
  );
}
