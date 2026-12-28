import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultCuttingWorkflowService, {
  buildDesignComponentStatusMap,
  formatComponentStatusLabel,
  partitionCuttingWorkflow,
} from '../../services/cuttingWorkflowService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultWorkflowCutoffService, { filterAfterResetCutoff } from '../../services/workflowCutoffService.js';

function formatDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString();
}

/**
 * Standalone `Cutting Complete` Page.
 * - Shows Designs SENT to Cutting and awaiting completion.
 * - Admin marks a Design as Cutting Complete (NO PCS quantity field).
 * - Preserves pending Neck/Dupatta return statuses independently — NEVER auto-completes them.
 * - Completed tab preserves full Send + Complete transaction history.
 */
export default function CuttingCompletePage({
  role,
  initialTab = 'PENDING',
  cuttingWorkflowService = defaultCuttingWorkflowService,
  neckDupattaService = defaultNeckDupattaService,
  godownService = defaultGodownService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onChanged,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER' || role === 'CUTTING_MASTER';
  const canReadGodown = role === 'ADMIN' || role === 'OWNER';

  const [rows, setRows] = useState([]);
  const [ndIssues, setNdIssues] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [tab, setTab] = useState(initialTab === 'COMPLETED' ? 'COMPLETED' : 'PENDING');
  const [search, setSearch] = useState('');

  const [completeTarget, setCompleteTarget] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (initialTab === 'COMPLETED' || initialTab === 'PENDING') {
      setTab(initialTab);
    }
  }, [initialTab]);

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');

    const [wfRes, cutoffRes, ndRes, stockRes] = await Promise.all([
      cuttingWorkflowService.listCuttingWorkflow(),
      cutoffService.getOperationalResetCutoff(),
      canReadGodown ? neckDupattaService.listIssues() : Promise.resolve({ data: [], error: null }),
      canReadGodown ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
    ]);

    if (wfRes.error) {
      setRows([]);
      setError(wfRes.error.message || 'Unable to load Cutting Complete list.');
    } else {
      setRows(wfRes.data || []);
    }

    const cutoffIso = cutoffRes?.resetAt || null;
    setNdIssues(ndRes?.error ? [] : filterAfterResetCutoff(ndRes?.data || [], cutoffIso, 'created_at'));
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setLoading(false);
  }, [canView, canReadGodown, cuttingWorkflowService, cutoffService, neckDupattaService, godownService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const { awaitingComplete, completed } = useMemo(() => partitionCuttingWorkflow(rows), [rows]);

  const compStatusMap = useMemo(
    () => buildDesignComponentStatusMap({ godownRows, neckDupattaIssues: ndIssues }),
    [godownRows, ndIssues]
  );

  const filterList = (list) => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((d) => `${d.program_code || ''} ${d.party_name || ''}`.toLowerCase().includes(q));
  };

  const visiblePending = useMemo(() => filterList(awaitingComplete), [awaitingComplete, search]);
  const visibleCompleted = useMemo(() => filterList(completed), [completed, search]);

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                You do not have permission to view Cutting Complete.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleConfirmComplete = async (event) => {
    event.preventDefault();
    if (!isAdmin || !completeTarget?.active_send_event_id || submitting) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await cuttingWorkflowService.completeDesignCutting({
        sendEventId: completeTarget.active_send_event_id,
        remarks,
      });
      if (!res.success) {
        setSubmitError(res.error || 'Unable to mark Cutting Complete.');
        return;
      }
      setSuccessMsg(`Design ${completeTarget.program_code} marked Cutting Complete (Neck/Dupatta returns remain independent).`);
      setCompleteTarget(null);
      setRemarks('');
      await loadData();
      onChanged?.(res.data);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Cutting Complete</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Mark Designs sent to Cutting as complete. Neck and Dupatta return statuses remain strictly independent.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" color="warning" label={`Pending Cutting: ${awaitingComplete.length}`} />
          <Chip size="small" color="success" variant="outlined" label={`Completed: ${completed.length}`} />
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadData}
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
        <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {error}
        </Alert>
      )}

      <Card sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <TextField
            id="cutting-complete-search"
            label="Search Design Number or Party Name"
            size="small"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </CardContent>
      </Card>

      <Card variant="outlined" sx={{ overflow: 'hidden' }}>
        <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: 1 }}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
            <Tab value="PENDING" label={`Awaiting Completion (${visiblePending.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
            <Tab value="COMPLETED" label={`Completed Designs (${visibleCompleted.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
          </Tabs>
        </Box>

        {loading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress size={26} /></Box>
        ) : tab === 'PENDING' ? (
          visiblePending.length === 0 ? (
            <Box sx={{ p: 5, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No Designs are currently awaiting Cutting completion.
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Design No.</TableCell>
                    <TableCell>Party</TableCell>
                    <TableCell>Sent Date/Time</TableCell>
                    <TableCell>Sent By</TableCell>
                    {canReadGodown && <TableCell>Neck</TableCell>}
                    {canReadGodown && <TableCell>Dupatta</TableCell>}
                    {isAdmin && <TableCell align="right">Action</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visiblePending.map((d) => {
                    const cs = compStatusMap.get(d.program_id);
                    return (
                      <TableRow key={d.program_id} hover>
                        <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{d.program_code}</TableCell>
                        <TableCell>{d.party_name || '—'}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(d.sent_at)}</TableCell>
                        <TableCell>{d.sent_by_name || '—'}</TableCell>
                        {canReadGodown && (
                          <TableCell>
                            <Typography variant="caption" color={cs?.neck_pending_m > 0 ? 'warning.main' : 'text.secondary'}>
                              {formatComponentStatusLabel(cs, 'NECK')}
                            </Typography>
                          </TableCell>
                        )}
                        {canReadGodown && (
                          <TableCell>
                            <Typography variant="caption" color={cs?.dupatta_pending_m > 0 ? 'warning.main' : 'text.secondary'}>
                              {formatComponentStatusLabel(cs, 'DUPATTA')}
                            </Typography>
                          </TableCell>
                        )}
                        {isAdmin && (
                          <TableCell align="right">
                            <Button
                              size="small"
                              variant="contained"
                              color="success"
                              startIcon={<CheckCircleOutlineOutlinedIcon fontSize="small" />}
                              onClick={() => {
                                setCompleteTarget(d);
                                setRemarks('');
                                setSubmitError('');
                              }}
                            >
                              Mark Complete
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )
        ) : visibleCompleted.length === 0 ? (
          <Box sx={{ p: 5, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No completed Cutting Designs yet.
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Design No.</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell>Sent</TableCell>
                  <TableCell>Completed</TableCell>
                  <TableCell>Completed By</TableCell>
                  {canReadGodown && <TableCell>Pending Neck</TableCell>}
                  {canReadGodown && <TableCell>Pending Dupatta</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {visibleCompleted.map((d) => {
                  const cs = compStatusMap.get(d.program_id);
                  return (
                    <TableRow key={d.program_id} hover>
                      <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{d.program_code}</TableCell>
                      <TableCell>{d.party_name || '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(d.sent_at)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(d.completed_at)}</TableCell>
                      <TableCell>{d.completed_by_name || '—'}</TableCell>
                      {canReadGodown && (
                        <TableCell>
                          <Typography variant="caption" color={cs?.neck_pending_m > 0 ? 'warning.main' : 'text.secondary'}>
                            {cs?.neck_pending_m > 0 ? `${cs.neck_pending_m.toFixed(1)} m pending` : '—'}
                          </Typography>
                        </TableCell>
                      )}
                      {canReadGodown && (
                        <TableCell>
                          <Typography variant="caption" color={cs?.dupatta_pending_m > 0 ? 'warning.main' : 'text.secondary'}>
                            {cs?.dupatta_pending_m > 0 ? `${cs.dupatta_pending_m.toFixed(1)} m pending` : '—'}
                          </Typography>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {/* Confirm Cutting Complete (NO PCS entry; never auto-completes Neck/Dupatta returns!) */}
      <Dialog open={Boolean(completeTarget)} onClose={() => !submitting && setCompleteTarget(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleConfirmComplete} noValidate>
          <DialogTitle sx={{ pb: 1 }}>Mark Cutting Complete — {completeTarget?.program_code}</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                This records Cutting completion only (no PCS quantity). Any pending Neck or Dupatta returns remain open and independent.
              </Alert>
              {submitError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>{submitError}</Alert>
              )}
              <TextField
                label="Remarks (Optional)"
                size="small"
                fullWidth
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                disabled={submitting}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button color="inherit" onClick={() => setCompleteTarget(null)} disabled={submitting}>Cancel</Button>
            <Button type="submit" variant="contained" color="success" disabled={submitting}>
              {submitting ? 'Saving...' : 'Confirm Complete'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
