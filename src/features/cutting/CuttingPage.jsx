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
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultCuttingWorkflowService, {
  buildDesignComponentStatusMap,
  formatComponentStatusLabel,
  getCuttingStatusLabel,
  partitionCuttingWorkflow,
} from '../../services/cuttingWorkflowService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultWorkflowCutoffService, { filterAfterResetCutoff } from '../../services/workflowCutoffService.js';

/**
 * Standalone `Cutting` Page.
 * - Lists Designs NOT yet sent to Cutting.
 * - Shows Design No., Party, Design Date, Total PCS (info only), independent
 *   Neck status & Dupatta status, and Cutting status.
 * - Admin records ONLY that the Design was sent to Cutting (NO PCS quantity field).
 * - Pending Neck/Dupatta work does NOT block sending a Design to Cutting.
 * - OWNER & CUTTING_MASTER: read-only visibility.
 */
export default function CuttingPage({
  role,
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
  const [search, setSearch] = useState('');

  const [sendTarget, setSendTarget] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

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
      setError(wfRes.error.message || 'Unable to load Cutting queue.');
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

  const { notSent, awaitingComplete } = useMemo(() => partitionCuttingWorkflow(rows), [rows]);

  const compStatusMap = useMemo(
    () => buildDesignComponentStatusMap({ godownRows, neckDupattaIssues: ndIssues }),
    [godownRows, ndIssues]
  );

  const filteredNotSent = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notSent;
    return notSent.filter((d) =>
      `${d.program_code || ''} ${d.party_name || ''}`.toLowerCase().includes(q)
    );
  }, [notSent, search]);

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                You do not have permission to view Cutting.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleSendConfirm = async (event) => {
    event.preventDefault();
    if (!isAdmin || !sendTarget || submitting) return;
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await cuttingWorkflowService.sendDesignToCutting({
        programId: sendTarget.program_id,
        remarks,
      });
      if (!res.success) {
        setSubmitError(res.error || 'Unable to send Design to Cutting.');
        return;
      }
      setSuccessMsg(`Design ${sendTarget.program_code} marked as Sent to Cutting.`);
      setSendTarget(null);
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
          <Typography variant="h3" component="h1">Cutting</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Designs not yet sent to Cutting. Neck and Dupatta return status does not block sending to Cutting.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" color="primary" label={`Ready to Send: ${notSent.length}`} />
          <Chip size="small" color="warning" variant="outlined" label={`Currently Sent: ${awaitingComplete.length}`} />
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
            id="cutting-search"
            label="Search Design Number or Party Name"
            size="small"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </CardContent>
      </Card>

      <Card variant="outlined" sx={{ overflow: 'hidden' }}>
        {loading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress size={26} /></Box>
        ) : filteredNotSent.length === 0 ? (
          <Box sx={{ p: 5, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {notSent.length === 0
                ? 'All active Designs have already been sent to Cutting.'
                : 'No Designs match your search.'}
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Design No.</TableCell>
                  <TableCell>Party Name</TableCell>
                  <TableCell>Design Date</TableCell>
                  <TableCell align="right">Total PCS</TableCell>
                  {canReadGodown && <TableCell>Neck Status</TableCell>}
                  {canReadGodown && <TableCell>Dupatta Status</TableCell>}
                  <TableCell>Cutting Status</TableCell>
                  {isAdmin && <TableCell align="right">Action</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredNotSent.map((d) => {
                  const cs = compStatusMap.get(d.program_id);
                  return (
                    <TableRow key={d.program_id} hover>
                      <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{d.program_code}</TableCell>
                      <TableCell>{d.party_name || '—'}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(d.program_date)}</TableCell>
                      <TableCell align="right">{d.total_pcs !== null && d.total_pcs !== undefined ? `${d.total_pcs}` : '—'}</TableCell>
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
                      <TableCell>
                        <Chip size="small" variant="outlined" label={getCuttingStatusLabel(d.cutting_status)} />
                      </TableCell>
                      {isAdmin && (
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="contained"
                            startIcon={<ContentCutOutlinedIcon fontSize="small" />}
                            onClick={() => {
                              setSendTarget(d);
                              setRemarks('');
                              setSubmitError('');
                            }}
                          >
                            Send to Cutting
                          </Button>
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

      {/* Confirm Send to Cutting (NO PCS quantity input!) */}
      <Dialog open={Boolean(sendTarget)} onClose={() => !submitting && setSendTarget(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleSendConfirm} noValidate>
          <DialogTitle sx={{ pb: 1 }}>Send Design {sendTarget?.program_code} to Cutting</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Typography variant="body2" color="text.secondary">
                Records that Design <strong>{sendTarget?.program_code}</strong> ({sendTarget?.party_name || 'No Party'}) has been sent to Cutting.
                No PCS or Cutting quantity is entered here.
              </Typography>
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
            <Button color="inherit" onClick={() => setSendTarget(null)} disabled={submitting}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Sending...' : 'Confirm Send'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
