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
import { formatDisplayDate } from '../../services/godownService.js';
import defaultHandworkService from '../../services/handworkService.js';
import defaultNeckDupattaService, {
  getReturnStatusLabel,
} from '../../services/neckDupattaService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';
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
    padding: '8px 12px',
  },
};

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * Standalone `Return Material` Page (Neck & Dupatta).
 * - Displays active post-reset issued records with outstanding returns.
 * - Supports partial returns capped at remaining pending meters via canonical ReturnEntryDialog.
 * - Also integrates Neck PCS & Dupatta PCS Embroidery return receipts.
 * - Neck and Dupatta return statuses stay strictly independent.
 * - Pre-reset records filtered out via dynamic STOCK_RESET_ADJUSTMENT cutoff.
 */
export default function ReturnMaterialPage({
  role,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
  productionIssueService = defaultProductionIssueService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onReturned,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [issues, setIssues] = useState([]);
  const [returns, setReturns] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'HISTORY'
  const [search, setSearch] = useState('');
  const [componentFilter, setComponentFilter] = useState('ALL');
  const [destFilter, setDestFilter] = useState('ALL');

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
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Return Material</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Record partial or full Neck and Dupatta returns from Embroidery and Khatli back to Godown.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" color={pendingReturns.length > 0 ? 'warning' : 'success'} label={`Pending Returns: ${pendingReturns.length}`} />
          <Chip size="small" variant="outlined" label={`Completed Returns: ${activeReturns.length}`} />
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

      {/* Search & Filters */}
      <Card sx={{ mb: 2.5 }}>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Grid container spacing={1.5} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                id="return-material-search"
                label="Search Design No., Party, Color, or Fabric"
                size="small"
                fullWidth
                value={search}
                onChange={(e) => setSearch(e.target.value)}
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
                    color={destFilter === opt ? 'info' : 'default'}
                    variant={destFilter === opt ? 'filled' : 'outlined'}
                    clickable
                    onClick={() => setDestFilter(opt)}
                  />
                ))}
              </Stack>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      <Card variant="outlined" sx={{ overflow: 'hidden' }}>
        <Box sx={{ borderBottom: '1px solid', borderColor: 'divider', px: 1 }}>
          <Tabs value={tab} onChange={(_e, v) => setTab(v)}>
            <Tab value="PENDING" label={`Pending Returns (${pendingReturns.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
            <Tab value="HISTORY" label={`Return History (${filteredReturns.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
          </Tabs>
        </Box>

        {loading ? (
          <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={24} /></Box>
        ) : tab === 'PENDING' ? (
          pendingReturns.length === 0 ? (
            <Box sx={{ p: 4, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No outstanding Neck or Dupatta returns pending.
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Design No.</TableCell>
                    <TableCell>Party</TableCell>
                    <TableCell>Color</TableCell>
                    <TableCell>Component</TableCell>
                    <TableCell>Stage</TableCell>
                    <TableCell align="right">Issued</TableCell>
                    <TableCell align="right">Returned</TableCell>
                    <TableCell align="right">Pending</TableCell>
                    <TableCell>Status</TableCell>
                    {isAdmin && <TableCell align="right">Action</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pendingReturns.map((issue) => (
                    <TableRow key={issue.id} hover>
                      <TableCell sx={{ fontWeight: 700 }}>{issue.program_code}</TableCell>
                      <TableCell>{issue.party_name || '—'}</TableCell>
                      <TableCell>{formatColorText(issue)}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={issue.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                          color={issue.material_type === 'DUPATTA' ? 'warning' : 'info'}
                          variant="outlined"
                        />
                      </TableCell>
                      <TableCell>{issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                      <TableCell align="right">{formatMeters(issue.meter_qty)}</TableCell>
                      <TableCell align="right">{formatMeters(issue.total_returned_meters)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700, color: 'warning.main' }}>
                        {formatMeters(issue.outstanding_meters)}
                      </TableCell>
                      <TableCell>{getReturnStatusLabel(issue.return_status)}</TableCell>
                      {isAdmin && (
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                              onClick={() => setReturnTarget(issue)}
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
          )
        ) : filteredReturns.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No returns recorded since the last operational reset.
            </Typography>
          </Box>
        ) : (
          <TableContainer>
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
                {filteredReturns.map((r) => (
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
        )}
      </Card>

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
