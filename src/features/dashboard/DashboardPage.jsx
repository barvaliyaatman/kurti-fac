import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Grid,
  Stack,
  Typography,
} from '@mui/material';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultColorService from '../../services/colorService.js';
import defaultCuttingService from '../../services/cuttingService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import { buildDashboardOverview } from '../../services/workflowSummaryService.js';

function SummaryMetricCard({ label, value, color = 'text.primary', onClick }) {
  const clickable = typeof onClick === 'function';
  return (
    <Card
      variant="outlined"
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
      sx={{
        height: '100%',
        borderTop: '3px solid',
        borderTopColor: color,
        cursor: clickable ? 'pointer' : 'default',
        '&:hover': clickable ? { backgroundColor: 'surfaceMuted' } : undefined,
      }}
    >
      <CardContent sx={{ p: { xs: 1.5, sm: 2 }, '&:last-child': { pb: { xs: 1.5, sm: 2 } } }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', lineHeight: 1.25 }}>
          {label}
        </Typography>
        <Typography variant="h4" sx={{ fontWeight: 800, color, mt: 0.5, fontVariantNumeric: 'tabular-nums' }}>
          {value}
        </Typography>
      </CardContent>
    </Card>
  );
}

/**
 * ERP Dashboard:
 *  - Summary counts from live Supabase data: Total Designs, Total Colors,
 *    Pending Neck Issue, Pending Dupatta Issue, Pending Neck Return,
 *    Pending Dupatta Return, Sent to Cutting (NO Cutting Completed count).
 *  - Design-wise Stock Overview: Design No., available Fabric Types, Color count & names.
 *    Strictly NO General / Neck / Dupatta meter totals on Dashboard and NO cross-design sums.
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

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      {/* Header */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.25}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 2.5 }}
      >
        <Box>
          <Typography variant="h3" component="h1">Dashboard</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Live overview of Designs, Colors, pending Neck/Dupatta work, and Cutting dispatch.
          </Typography>
        </Box>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<RefreshOutlinedIcon fontSize="small" />}
          onClick={loadDashboard}
          disabled={loading}
          sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
        >
          Refresh
        </Button>
      </Stack>

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadDashboard}>Retry</Button>}
          sx={{ mb: 2.5, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}

      {loading ? (
        <Box role="status" sx={{ py: 8, textAlign: 'center' }}>
          <CircularProgress size={26} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
            Loading Dashboard...
          </Typography>
        </Box>
      ) : (
        <Stack spacing={2.5}>
          {/* 1. Core Summary */}
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 6, sm: 4, md: 3 }}>
              <SummaryMetricCard
                label="Total Designs"
                value={summary.totalDesigns}
                color="primary.main"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 3 }}>
              <SummaryMetricCard
                label="Total Colors"
                value={summary.totalColors}
                color="info.main"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 3 }}>
              <SummaryMetricCard
                label="Sent to Cutting"
                value={summary.sentToCutting}
                color="secondary.main"
                onClick={() => onNavigate?.('list')}
              />
            </Grid>
          </Grid>

          {/* 2. Pending Work (Neck & Dupatta strictly separate) */}
          {canViewStock && (
            <Card variant="outlined">
              <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5 }}>
                  <OutboundOutlinedIcon fontSize="small" color="primary" />
                  <Typography variant="body1" sx={{ fontWeight: 700 }}>Pending Work</Typography>
                </Stack>
                <Grid container spacing={1.5}>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <SummaryMetricCard
                      label="Pending Neck Issue"
                      value={summary.pendingNeckIssue}
                      color="info.main"
                      onClick={() => onNavigate?.('issue-material')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <SummaryMetricCard
                      label="Pending Dupatta Issue"
                      value={summary.pendingDupattaIssue}
                      color="warning.main"
                      onClick={() => onNavigate?.('issue-material')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <SummaryMetricCard
                      label="Pending Neck Return"
                      value={summary.pendingNeckReturn}
                      color="info.main"
                      onClick={() => onNavigate?.('return-material')}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <SummaryMetricCard
                      label="Pending Dupatta Return"
                      value={summary.pendingDupattaReturn}
                      color="warning.main"
                      onClick={() => onNavigate?.('return-material')}
                    />
                  </Grid>
                </Grid>
              </CardContent>
            </Card>
          )}

          {/* 3. Cutting (Strictly Sent to Cutting count ONLY — NO Completed count) */}
          <Card variant="outlined">
            <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}
              >
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <ContentCutOutlinedIcon fontSize="small" color="secondary" />
                  <Box>
                    <Typography variant="body1" sx={{ fontWeight: 700 }}>Cutting</Typography>
                    <Typography variant="caption" color="text.secondary">
                      Designs marked Sent to Cutting
                    </Typography>
                  </Box>
                </Stack>
                <Typography variant="h3" sx={{ fontWeight: 800, color: 'secondary.main', fontVariantNumeric: 'tabular-nums' }}>
                  {summary.sentToCutting}
                </Typography>
              </Stack>
            </CardContent>
          </Card>

          {/* 4. Design-wise Stock Overview (NO meter totals displayed or summed!) */}
          <Card variant="outlined">
            <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}
              >
                <Typography variant="body1" sx={{ fontWeight: 700 }}>
                  Design-wise Stock Overview
                </Typography>
                <Button
                  size="small"
                  color="primary"
                  onClick={() => onNavigate?.('list')}
                  sx={{ textTransform: 'none', minHeight: 28 }}
                >
                  Open Design Register →
                </Button>
              </Stack>

              {designStockOverview.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                  No Designs created yet.
                </Typography>
              ) : (
                <Stack divider={<Divider flexItem />} spacing={1.25}>
                  {designStockOverview.map((d) => (
                    <Box
                      key={d.program_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectDesign?.(d.program_id)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelectDesign?.(d.program_id)}
                      sx={{
                        p: 1.25,
                        borderRadius: '8px',
                        cursor: 'pointer',
                        '&:hover': { backgroundColor: 'surfaceMuted' },
                      }}
                    >
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={0.75}
                        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
                      >
                        <Typography variant="body1" sx={{ fontWeight: 700 }}>
                          Design {d.program_code}
                        </Typography>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={d.has_stock ? 'success' : 'warning'}
                          label={d.has_stock ? 'Stock Available' : 'Fabric Pending'}
                        />
                      </Stack>
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                        {d.fabric_types.length > 1 ? 'Fabric Types' : 'Fabric Type'}:{' '}
                        <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>
                          {d.fabric_types.length > 0 ? d.fabric_types.join(', ') : 'Pending'}
                        </Box>
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.125 }}>
                        Colors: <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>{d.color_count}</Box>
                        {d.color_names.length > 0 ? ` — ${d.color_names.join(', ')}` : ''}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>

          {canViewStock && (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<OutboundOutlinedIcon fontSize="small" />}
                onClick={() => onNavigate?.('issue-material')}
              >
                Go to Issue Material
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
                onClick={() => onNavigate?.('return-material')}
              >
                Go to Return Material
              </Button>
            </Stack>
          )}
        </Stack>
      )}
    </Box>
  );
}
