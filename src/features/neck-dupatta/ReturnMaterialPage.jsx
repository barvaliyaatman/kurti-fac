import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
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
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import { InputAdornment } from '@mui/material';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  LoadingState,
  MetricTile,
  NextStepBanner,
  PageHeader,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import { formatDisplayDate } from '../../services/godownService.js';
import defaultHandworkService from '../../services/handworkService.js';
import defaultNeckDupattaService, {
  getReturnStatusLabel,
} from '../../services/neckDupattaService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';
import { partitionReturnDesigns } from '../../services/workflowSummaryService.js';
import DupattaPcsReceiptDialog from './DupattaPcsReceiptDialog.jsx';
import NeckPcsReceiptDialog from './NeckPcsReceiptDialog.jsx';
import ReturnEntryDialog from './ReturnEntryDialog.jsx';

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
    padding: '6px 10px',
  },
};

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

function ComponentStatusChip({ label, status }) {
  if (status === 'NONE') return <Chip size="small" variant="outlined" label={`${label}: Not Issued`} />;
  if (status === 'COMPLETED') return <Chip size="small" color="success" variant="outlined" label={`${label}: Completed`} />;
  return <Chip size="small" color="warning" variant="outlined" label={`${label}: Pending`} />;
}

/**
 * Return Material Page (2 main tabs):
 *  1. Pending Return: Designs/entries with outstanding Neck OR Dupatta returns.
 *     Supports multiple partial returns capped at pending quantity.
 *  2. Completed: Designs where ALL issued Neck AND Dupatta quantities have been
 *     fully returned (keeps full completed return history viewable).
 *
 * Cutting status NEVER affects return operations.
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

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'COMPLETED'
  const [search, setSearch] = useState('');
  const [componentFilter, setComponentFilter] = useState('ALL');
  const [destFilter, setDestFilter] = useState('ALL');
  const [pendingPage, setPendingPage] = useState(1);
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
    setHistoryPage(1);
    setCompletedPage(1);
  }, [search, componentFilter, destFilter]);

  const pagedPendingReturns = useMemo(
    () => pendingReturns.slice((pendingPage - 1) * PAGE_SIZE, pendingPage * PAGE_SIZE),
    [pendingReturns, pendingPage]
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
    <Box sx={{ maxWidth: 1120, mx: 'auto' }}>
      <PageHeader
        icon={<AssignmentReturnOutlinedIcon fontSize="small" />}
        title="Return Material"
        subtitle="Tap Return on any pending item to record partial or full material received back at Godown."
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
            {
              label: 'View Completed',
              onClick: () => setTab('COMPLETED'),
            },
            ...(typeof onNavigate === 'function'
              ? [
                {
                  label: 'Check Godown',
                  onClick: () => onNavigate('godown'),
                },
                {
                  label: 'Issue Material',
                  onClick: () => onNavigate('issue-material'),
                },
              ]
              : []),
          ]}
        />
      )}
      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.5 }}>
          {friendlyErrorMessage(error, 'Could not load return records. Please refresh and try again.')}
        </Alert>
      )}

      {/* KPI Strip */}
      <Grid container spacing={1} sx={{ mb: 1.5 }}>
        <Grid size={{ xs: 6, sm: 4 }}>
          <MetricTile
            label="Pending Designs"
            value={pendingDesigns.length}
            sublabel="With pending returns"
            tone={pendingDesigns.length > 0 ? 'amber' : 'neutral'}
            onClick={() => setTab('PENDING')}
          />
        </Grid>
        <Grid size={{ xs: 6, sm: 4 }}>
          <MetricTile
            label="Pending Entries"
            value={pendingReturns.length}
            sublabel="Open issue lines"
            tone="blue"
            onClick={() => setTab('PENDING')}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <MetricTile
            label="Completed Designs"
            value={completedDesigns.length}
            sublabel="All returns finished"
            tone="green"
            onClick={() => setTab('COMPLETED')}
          />
        </Grid>
      </Grid>

      {/* Search & Filters */}
      <SectionCard sx={{ mb: 1.5 }} contentSx={{ p: { xs: 1.15, sm: 1.35 }, '&:last-child': { pb: { xs: 1.15, sm: 1.35 } } }}>
        <Grid container spacing={1} sx={{ alignItems: 'center' }}>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              id="return-material-search"
              label="Search Design No., Party, Color, or Fabric"
              size="small"
              fullWidth
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchOutlinedIcon sx={{ fontSize: 18, color: '#64748b' }} />
                    </InputAdornment>
                  ),
                },
              }}
              sx={FIELD_SX}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {['ALL', 'NECK', 'DUPATTA'].map((opt) => (
                <Chip
                  key={opt}
                  size="small"
                  label={opt === 'ALL' ? 'All Components' : opt === 'NECK' ? 'Neck' : 'Dupatta'}
                  color={componentFilter === opt ? 'primary' : 'default'}
                  variant={componentFilter === opt ? 'filled' : 'outlined'}
                  clickable
                  onClick={() => setComponentFilter(opt)}
                />
              ))}
              {['ALL', 'EMBROIDERY', 'KHATLI'].map((opt) => (
                <Chip
                  key={opt}
                  size="small"
                  label={opt === 'ALL' ? 'All Stages' : opt === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                  color={destFilter === opt ? 'secondary' : 'default'}
                  variant={destFilter === opt ? 'filled' : 'outlined'}
                  clickable
                  onClick={() => setDestFilter(opt)}
                />
              ))}
            </Stack>
          </Grid>
        </Grid>
      </SectionCard>

      {/* Main 2 Tabs: Pending Return | Completed */}
      <Card sx={{ mb: 1.5 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab value="PENDING" label={`Pending Return (${pendingDesigns.length})`} />
          <Tab value="COMPLETED" label={`Completed (${completedDesigns.length})`} />
        </Tabs>
      </Card>

      {loading ? (
        <LoadingState label="Loading returns..." />
      ) : tab === 'PENDING' ? (
        <Stack spacing={2}>
          {/* Design-level independent component status summary for pending designs */}
          {pendingDesigns.length > 0 && (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              {pendingDesigns.map((d) => (
                <Card key={d.program_id} sx={{ px: 1.5, py: 1, backgroundColor: '#ffffff' }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="caption" sx={{ fontWeight: 800, color: '#0f172a' }}>Design {d.program_code}</Typography>
                    <ComponentStatusChip label="Neck" status={d.neck_status} />
                    <ComponentStatusChip label="Dupatta" status={d.dupatta_status} />
                  </Stack>
                </Card>
              ))}
            </Stack>
          )}

          <SectionCard
            title={`Pending Return Entries (${pendingReturns.length})`}
            subtitle="Record partial or full returns against each open issue."
            headerTone="white"
            contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
          >
            {pendingReturns.length === 0 ? (
              <Box sx={{ p: 3 }}>
                <EmptyState
                  icon={<AssignmentReturnOutlinedIcon />}
                  title="All Returns Clear"
                  description="No outstanding Neck or Dupatta returns pending right now."
                />
              </Box>
            ) : (
              <>
                {/* Mobile Return Cards */}
                <Stack spacing={0.75} sx={{ display: { xs: 'flex', md: 'none' }, p: 1 }}>
                  {pagedPendingReturns.map((issue) => {
                    const isDup = issue.material_type === 'DUPATTA';
                    return (
                      <Box
                        key={issue.id}
                        sx={{
                          p: 1.1,
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          borderLeft: `3px solid ${isDup ? ERP_TONES.lavender.accent : ERP_TONES.blue.accent}`,
                        }}
                      >
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                          <Box>
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>
                              Design {issue.program_code} · {formatColorText(issue)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {issue.fabric_type} · {issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}
                            </Typography>
                          </Box>
                          <StatusPill label={isDup ? 'Dupatta' : 'Neck'} tone={isDup ? 'lavender' : 'blue'} />
                        </Stack>

                        <Grid container spacing={1} sx={{ mt: 1 }}>
                          <Grid size={{ xs: 4 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Issued</Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(issue.meter_qty)}
                            </Typography>
                          </Grid>
                          <Grid size={{ xs: 4 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Returned</Typography>
                            <Typography variant="caption" sx={{ fontWeight: 700, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(issue.total_returned_meters)}
                            </Typography>
                          </Grid>
                          <Grid size={{ xs: 4 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Remaining</Typography>
                            <Typography variant="caption" sx={{ fontWeight: 800, color: ERP_TONES.amber.value, fontVariantNumeric: 'tabular-nums' }}>
                              {formatMeters(issue.outstanding_meters)}
                            </Typography>
                          </Grid>
                        </Grid>

                        {isAdmin && (
                          <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, flexWrap: 'wrap' }}>
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                              onClick={() => setReturnTarget(issue)}
                              sx={{ flex: 1, minHeight: 34 }}
                            >
                              Return
                            </Button>
                            {issue.destination === 'EMBROIDERY' && issue.material_type === 'NECK' && (
                              <Button
                                size="small"
                                variant="outlined"
                                color="secondary"
                                startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                onClick={() => setNeckPcsTarget(issue)}
                                sx={{ minHeight: 34 }}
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
                                onClick={() => setDupattaPcsTarget(issue)}
                                sx={{ minHeight: 34 }}
                              >
                                Dup PCS
                              </Button>
                            )}
                          </Stack>
                        )}
                      </Box>
                    );
                  })}
                </Stack>

                {/* Desktop Table */}
                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Design No.</TableCell>
                        <TableCell>Color</TableCell>
                        <TableCell>Fabric Type</TableCell>
                        <TableCell>Component</TableCell>
                        <TableCell>Destination</TableCell>
                        <TableCell align="right">Issued</TableCell>
                        <TableCell align="right">Returned</TableCell>
                        <TableCell align="right">Remaining</TableCell>
                        <TableCell>Status</TableCell>
                        {isAdmin && <TableCell align="right">Action</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedPendingReturns.map((issue) => (
                        <TableRow key={issue.id} hover>
                          <TableCell sx={{ fontWeight: 800 }}>{issue.program_code}</TableCell>
                          <TableCell>{formatColorText(issue)}</TableCell>
                          <TableCell>{issue.fabric_type}</TableCell>
                          <TableCell>
                            <StatusPill
                              label={issue.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                              tone={issue.material_type === 'DUPATTA' ? 'lavender' : 'blue'}
                            />
                          </TableCell>
                          <TableCell>{issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatMeters(issue.meter_qty)}</TableCell>
                          <TableCell align="right" sx={{ color: ERP_TONES.green.value, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(issue.total_returned_meters)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 800, color: ERP_TONES.amber.value, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(issue.outstanding_meters)}
                          </TableCell>
                          <TableCell>
                            <StatusPill label={getReturnStatusLabel(issue.return_status)} tone="amber" variant="outlined" />
                          </TableCell>
                          {isAdmin && (
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                                <Button
                                  size="small"
                                  variant="contained"
                                  startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                                  onClick={() => setReturnTarget(issue)}
                                  sx={{ minHeight: 30 }}
                                >
                                  Return
                                </Button>
                                {issue.destination === 'EMBROIDERY' && issue.material_type === 'NECK' && (
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color="secondary"
                                    startIcon={<InventoryOutlinedIcon fontSize="small" />}
                                    onClick={() => setNeckPcsTarget(issue)}
                                    sx={{ minHeight: 30 }}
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
                                    onClick={() => setDupattaPcsTarget(issue)}
                                    sx={{ minHeight: 30 }}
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
                <CompactPagination
                  totalItems={pendingReturns.length}
                  page={pendingPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setPendingPage}
                />
              </>
            )}
          </SectionCard>
        </Stack>
      ) : (
        /* Tab 2: Completed Designs (ONLY designs where ALL Neck & Dupatta returns are complete) + History */
        <Stack spacing={1.5}>
          <Card variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Fully Completed Designs ({filteredCompletedDesigns.length})
              </Typography>
              <Typography variant="caption" color="text.secondary">
                A Design appears here only when all issued Neck and Dupatta returns are fully completed.
              </Typography>
            </Box>
            {filteredCompletedDesigns.length === 0 ? (
              <Box sx={{ p: 3, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No Designs have completed all Neck and Dupatta returns yet.
                </Typography>
              </Box>
            ) : (
              <>
                {/* Mobile Completed Design Rows (no horizontal scroll) */}
                <Stack spacing={0.75} sx={{ display: { xs: 'flex', md: 'none' }, p: 1 }}>
                  {pagedCompletedDesigns.map((d) => (
                    <Box
                      key={d.program_id}
                      sx={{
                        p: 1.1,
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        borderLeft: `3px solid ${ERP_TONES.green.accent}`,
                      }}
                    >
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800 }}>
                          Design {d.program_code}
                          {d.party_name ? (
                            <Box component="span" sx={{ fontWeight: 500, color: '#64748b', ml: 0.65 }}>
                              {d.party_name}
                            </Box>
                          ) : null}
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={0.6} sx={{ flexWrap: 'wrap', rowGap: 0.4, mb: 0.5 }}>
                        <ComponentStatusChip label="Neck" status={d.neck_status} />
                        <ComponentStatusChip label="Dupatta" status={d.dupatta_status} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        Neck Returned: <strong>{formatMeters(d.neck_returned_m)}</strong> · Dupatta Returned: <strong>{formatMeters(d.dupatta_returned_m)}</strong>
                      </Typography>
                    </Box>
                  ))}
                </Stack>

                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Design No.</TableCell>
                        <TableCell>Party</TableCell>
                        <TableCell>Neck Status</TableCell>
                        <TableCell>Dupatta Status</TableCell>
                        <TableCell align="right">Neck Returned</TableCell>
                        <TableCell align="right">Dupatta Returned</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {pagedCompletedDesigns.map((d) => (
                        <TableRow key={d.program_id} hover>
                          <TableCell sx={{ fontWeight: 700 }}>{d.program_code}</TableCell>
                          <TableCell>{d.party_name || '—'}</TableCell>
                          <TableCell><ComponentStatusChip label="Neck" status={d.neck_status} /></TableCell>
                          <TableCell><ComponentStatusChip label="Dupatta" status={d.dupatta_status} /></TableCell>
                          <TableCell align="right">{formatMeters(d.neck_returned_m)}</TableCell>
                          <TableCell align="right">{formatMeters(d.dupatta_returned_m)}</TableCell>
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

          <Card variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Return Records History ({filteredReturns.length})
              </Typography>
            </Box>
            {filteredReturns.length === 0 ? (
              <Box sx={{ p: 3, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  No return records recorded yet.
                </Typography>
              </Box>
            ) : (
              <>
                {/* Mobile Return History Rows (no horizontal scroll) */}
                <Stack spacing={0.75} sx={{ display: { xs: 'flex', md: 'none' }, p: 1 }}>
                  {pagedReturns.map((r) => {
                    const isDup = r.material_type === 'DUPATTA';
                    return (
                      <Box
                        key={r.id}
                        sx={{
                          p: 1.1,
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          borderLeft: `3px solid ${isDup ? ERP_TONES.lavender.accent : ERP_TONES.blue.accent}`,
                        }}
                      >
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                          <Typography variant="body2" sx={{ fontWeight: 800 }}>
                            Design {r.program_code} · {formatColorText(r)}
                          </Typography>
                          <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(r.meter_qty)}
                          </Typography>
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2 }}>
                          {isDup ? 'Dupatta' : 'Neck'} · From {r.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'} · Ret: {formatDisplayDate(r.return_date)} · Iss: {formatDisplayDate(r.issue_date)}
                        </Typography>
                        {r.remarks && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.15 }}>
                            Note: {r.remarks}
                          </Typography>
                        )}
                      </Box>
                    );
                  })}
                </Stack>

                <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Return Date</TableCell>
                        <TableCell>Issue Date</TableCell>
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
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(r.issue_date)}</TableCell>
                          <TableCell><strong>{r.program_code}</strong> · {formatColorText(r)}</TableCell>
                          <TableCell>{r.material_type}</TableCell>
                          <TableCell>{r.source_destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700 }}>{formatMeters(r.meter_qty)}</TableCell>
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
