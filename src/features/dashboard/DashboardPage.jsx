import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid,
  Stack,
  Typography,
} from '@mui/material';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultCuttingWorkflowService, { partitionCuttingWorkflow } from '../../services/cuttingWorkflowService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultWorkflowCutoffService, { filterAfterResetCutoff } from '../../services/workflowCutoffService.js';
import { buildPendingIssueRows } from '../neck-dupatta/IssueMaterialPage.jsx';

/**
 * Operational Workflow Dashboard with 4 live clickable metrics:
 *   1. Pending Neck/Dupatta Issue -> navigates to Issue Material
 *   2. Pending Neck/Dupatta Return -> navigates to Return Material
 *   3. Designs Sent to Cutting -> navigates to Cutting Complete (Pending tab)
 *   4. Cutting Complete Designs -> navigates to Cutting Complete (Completed tab)
 */
export default function DashboardPage({
  role,
  onNavigate,
  godownService = defaultGodownService,
  neckDupattaService = defaultNeckDupattaService,
  cuttingWorkflowService = defaultCuttingWorkflowService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
}) {
  const canViewStock = role === 'ADMIN' || role === 'OWNER';
  const canViewCutting = role === 'ADMIN' || role === 'OWNER' || role === 'CUTTING_MASTER';

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [counts, setCounts] = useState({
    pendingIssue: 0,
    pendingReturn: 0,
    sentCutting: 0,
    completedCutting: 0,
  });

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setNotice('');
    const [stockRes, issueRes, cutoffRes, wfRes] = await Promise.all([
      canViewStock ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      canViewStock ? neckDupattaService.listIssues() : Promise.resolve({ data: [], error: null }),
      cutoffService.getOperationalResetCutoff(),
      canViewCutting ? cuttingWorkflowService.listCuttingWorkflow() : Promise.resolve({ data: [], error: null }),
    ]);

    const cutoffIso = cutoffRes?.resetAt || null;
    const pendingIssueRows = stockRes?.error ? [] : buildPendingIssueRows(stockRes?.data || []);
    const activeIssues = issueRes?.error ? [] : filterAfterResetCutoff(issueRes?.data || [], cutoffIso, 'created_at');
    const pendingReturnCount = activeIssues.filter((i) => Number(i.outstanding_meters ?? i.meter_qty ?? 0) > 0).length;

    const { awaitingComplete, completed } = partitionCuttingWorkflow(wfRes?.error ? [] : (wfRes?.data || []));
    if (wfRes?.error?.code === 'MIGRATION_PENDING') {
      setNotice('Apply migration 20261228221000_phase2_cutting_workflow_and_cutoff.sql to enable live Cutting counts & dynamic reset cutoff.');
    }

    setCounts({
      pendingIssue: pendingIssueRows.length,
      pendingReturn: pendingReturnCount,
      sentCutting: awaitingComplete.length,
      completedCutting: completed.length,
    });
    setLoading(false);
  }, [canViewStock, canViewCutting, godownService, neckDupattaService, cutoffService, cuttingWorkflowService]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics, refreshKey]);

  const cards = [
    ...(canViewStock
      ? [
        {
          id: 'issue-material',
          label: 'Pending Neck / Dupatta Issue',
          value: counts.pendingIssue,
          color: 'info.main',
          icon: <OutboundOutlinedIcon fontSize="small" />,
          onClick: () => onNavigate?.('issue-material'),
        },
        {
          id: 'return-material',
          label: 'Pending Neck / Dupatta Return',
          value: counts.pendingReturn,
          color: 'warning.main',
          icon: <AssignmentReturnOutlinedIcon fontSize="small" />,
          onClick: () => onNavigate?.('return-material'),
        },
      ]
      : []),
    ...(canViewCutting
      ? [
        {
          id: 'cutting-sent',
          label: 'Designs Sent to Cutting',
          value: counts.sentCutting,
          color: 'secondary.main',
          icon: <ContentCutOutlinedIcon fontSize="small" />,
          onClick: () => onNavigate?.('cutting-complete', 'PENDING'),
        },
        {
          id: 'cutting-complete',
          label: 'Cutting Complete Designs',
          value: counts.completedCutting,
          color: 'success.main',
          icon: <CheckCircleOutlineOutlinedIcon fontSize="small" />,
          onClick: () => onNavigate?.('cutting-complete', 'COMPLETED'),
        },
      ]
      : []),
  ];

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Dashboard</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Live workflow overview for Neck &amp; Dupatta Issue/Return and Cutting stages.
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<RefreshOutlinedIcon fontSize="small" />}
          onClick={loadMetrics}
          disabled={loading}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Refresh
        </Button>
      </Stack>

      {notice && (
        <Alert severity="info" sx={{ mb: 2.5, fontSize: '0.8125rem' }}>{notice}</Alert>
      )}

      {loading ? (
        <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress size={26} /></Box>
      ) : (
        <Grid container spacing={2}>
          {cards.map((c) => (
            <Grid key={c.id} size={{ xs: 6, md: 3 }}>
              <Card
                role="button"
                tabIndex={0}
                onClick={c.onClick}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && c.onClick()}
                variant="outlined"
                sx={{
                  cursor: 'pointer',
                  height: '100%',
                  borderTop: '3px solid',
                  borderTopColor: c.color,
                  '&:hover': { backgroundColor: 'surfaceMuted' },
                }}
              >
                <CardContent sx={{ p: { xs: 2, sm: 2.5 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: c.color, mb: 1 }}>
                    {c.icon}
                    <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary' }}>
                      {c.label}
                    </Typography>
                  </Stack>
                  <Typography variant="h3" sx={{ fontWeight: 800, color: c.color }}>
                    {c.value}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}
