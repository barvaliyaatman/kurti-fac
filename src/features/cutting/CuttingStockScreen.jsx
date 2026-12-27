import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Grid,
  IconButton,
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
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultCuttingStockService, {
  filterCuttingIssueHistory,
  filterCuttingStockGroups,
  getCuttingStockSummary,
  groupCuttingStockByProgram,
} from '../../services/cuttingStockService.js';
import defaultProductionIssueService from '../../services/productionIssueService.js';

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
  return `${row.color_no ? `#${row.color_no} ` : ''}${row.color_name || '—'}`;
}

/**
 * Strictly READ-ONLY Cutting Stock View (Design-wise Neck + Dupatta PCS).
 * - Displays actual `CUTTING` balances from canonical `public.stock_balances`.
 * - Keeps Neck PCS and Dupatta PCS strictly separate (never combined).
 * - Shows relevant Production Issue history below.
 * - ADMIN, OWNER, and CUTTING_MASTER: Read-only access.
 * - Zero stock mutation, receipt, issue, edit, or delete controls.
 */
export default function CuttingStockScreen({
  role,
  cuttingStockService = defaultCuttingStockService,
  productionIssueService = defaultProductionIssueService,
  refreshKey = 0,
}) {
  const canView = role === 'ADMIN' || role === 'OWNER' || role === 'CUTTING_MASTER';

  const [rows, setRows] = useState([]);
  const [issueHistory, setIssueHistory] = useState([]);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [expandedProgId, setExpandedProgId] = useState(null);

  const [exactProgramCode, setExactProgramCode] = useState('');
  const [color, setColor] = useState('');

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    setHistoryError('');

    const [stockRes, histRes] = await Promise.all([
      cuttingStockService.listCuttingStock(),
      productionIssueService.listProductionIssues(),
    ]);

    if (stockRes.error) {
      setRows([]);
      setError(stockRes.error.message || 'Unable to load Cutting Stock.');
    } else {
      setRows(stockRes.data || []);
    }

    if (histRes.error) {
      setIssueHistory([]);
      setHistoryError(histRes.error.message || 'Unable to load Production Issue history.');
    } else {
      setIssueHistory(histRes.data || []);
    }

    setLoading(false);
  }, [canView, cuttingStockService, productionIssueService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const grouped = useMemo(() => groupCuttingStockByProgram(rows), [rows]);
  const filteredGroups = useMemo(
    () => filterCuttingStockGroups(grouped, { exactProgramCode, color }),
    [grouped, exactProgramCode, color]
  );
  const summary = useMemo(() => getCuttingStockSummary(filteredGroups), [filteredGroups]);
  const filteredHistory = useMemo(
    () => filterCuttingIssueHistory(issueHistory, { exactProgramCode, color }),
    [issueHistory, exactProgramCode, color]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 42, height: 42, borderRadius: '10px', backgroundColor: 'error.light', color: 'error.main', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <BlockOutlinedIcon />
              </Box>
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                You do not have permission to view Cutting Stock.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const toggleExpand = (progId) => {
    setExpandedProgId((prev) => (prev === progId ? null : progId));
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Cutting Stock
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Read-only Design-wise Neck and Dupatta PCS currently available at Cutting.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`Programs: ${summary.programCount}`} variant="outlined" />
          <Chip size="small" label={`Total Neck: ${summary.totalNeckPcs} PCS`} color="secondary" variant="outlined" />
          <Chip size="small" label={`Total Dupatta: ${summary.totalDupattaPcs} PCS`} color="warning" variant="outlined" />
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

      {/* Search / Filter Bar */}
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 5 }}>
              <TextField
                id="cutting-stock-search-program"
                label="Exact Design Number"
                size="small"
                fullWidth
                placeholder="e.g., 2005 (exact match)"
                value={exactProgramCode}
                onChange={(e) => setExactProgramCode(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 8, sm: 5 }}>
              <TextField
                id="cutting-stock-search-color"
                label="Color Name / No."
                size="small"
                fullWidth
                placeholder="e.g., Red or 101"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 4, sm: 2 }}>
              {(exactProgramCode || color) && (
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => { setExactProgramCode(''); setColor(''); }}
                  sx={{ minHeight: 36, width: '100%' }}
                >
                  Clear
                </Button>
              )}
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {error && (
        <Alert
          severity="error"
          role="alert"
          action={<Button color="inherit" size="small" onClick={loadData}>Retry</Button>}
          sx={{ mb: 3, fontSize: '0.8125rem' }}
        >
          {error}
        </Alert>
      )}

      {/* Design-wise Cutting Stock */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="body1" sx={{ fontWeight: 700, mb: 1.5 }}>
          Available Cutting Stock ({filteredGroups.length} design{filteredGroups.length === 1 ? '' : 's'})
        </Typography>

        {loading ? (
          <Box role="status" sx={{ py: 8, textAlign: 'center' }}>
            <CircularProgress size={26} />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              Loading Cutting Stock...
            </Typography>
          </Box>
        ) : filteredGroups.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 6, textAlign: 'center' }}>
              <Typography variant="body1" sx={{ fontWeight: 600, mb: 0.5 }}>
                No Stock at Cutting
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {rows.length === 0
                  ? 'No Neck or Dupatta PCS have been issued to Cutting yet.'
                  : 'No Cutting Stock matches your search filters.'}
              </Typography>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Mobile compact expandable cards */}
            <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
              {filteredGroups.map((g) => {
                const isOpen = expandedProgId === g.program_id;
                return (
                  <Card
                    key={g.program_id}
                    sx={{ borderLeft: '3px solid', borderLeftColor: isOpen ? 'primary.main' : 'info.main', overflow: 'hidden' }}
                  >
                    <CardContent
                      onClick={() => toggleExpand(g.program_id)}
                      sx={{ p: 2, '&:last-child': { pb: 2 }, cursor: 'pointer' }}
                    >
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                        <Box>
                          <Typography variant="body1" sx={{ fontWeight: 700 }}>
                            Design {g.program_code}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {g.party_name || 'No Party'} · {g.color_count} color(s)
                          </Typography>
                        </Box>
                        {isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                      </Stack>
                      <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap' }}>
                        <Chip size="small" color="secondary" variant="outlined" label={`Neck: ${g.total_neck_pcs} PCS`} />
                        <Chip size="small" color="warning" variant="outlined" label={`Dupatta: ${g.total_dupatta_pcs} PCS`} />
                      </Stack>
                    </CardContent>

                    <Collapse in={isOpen} timeout="auto" unmountOnExit>
                      <Box sx={{ px: 2, pb: 2, pt: 1, backgroundColor: 'surfaceMuted', borderTop: '1px solid', borderColor: 'divider' }}>
                        <Stack spacing={1}>
                          {g.colors.map((c) => (
                            <Stack key={c.key} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatColorText(c)}</Typography>
                              <Stack direction="row" spacing={1}>
                                <Chip size="small" label={`N: ${c.neck_pcs}`} color="secondary" variant="outlined" />
                                <Chip size="small" label={`D: ${c.dupatta_pcs}`} color="warning" variant="outlined" />
                              </Stack>
                            </Stack>
                          ))}
                        </Stack>
                      </Box>
                    </Collapse>
                  </Card>
                );
              })}
            </Stack>

            {/* Desktop expandable table */}
            <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 42 }} />
                      <TableCell>Design No.</TableCell>
                      <TableCell>Party Name</TableCell>
                      <TableCell align="right">Colors</TableCell>
                      <TableCell align="right">Total Neck PCS</TableCell>
                      <TableCell align="right">Total Dupatta PCS</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredGroups.map((g) => {
                      const isOpen = expandedProgId === g.program_id;
                      return (
                        <React.Fragment key={g.program_id}>
                          <TableRow hover onClick={() => toggleExpand(g.program_id)} sx={{ cursor: 'pointer' }}>
                            <TableCell>
                              <IconButton size="small" aria-label={isOpen ? 'Collapse colors' : 'Expand colors'} sx={{ minWidth: 28, minHeight: 28 }}>
                                {isOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                              </IconButton>
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700 }}>{g.program_code}</TableCell>
                            <TableCell>{g.party_name || '—'}</TableCell>
                            <TableCell align="right">{g.color_count}</TableCell>
                            <TableCell align="right" sx={{ fontWeight: 700, color: 'secondary.main' }}>
                              {g.total_neck_pcs} PCS
                            </TableCell>
                            <TableCell align="right" sx={{ fontWeight: 700, color: 'warning.main' }}>
                              {g.total_dupatta_pcs} PCS
                            </TableCell>
                          </TableRow>

                          <TableRow>
                            <TableCell colSpan={6} sx={{ p: 0, borderBottom: isOpen ? '1px solid' : 'none', borderColor: 'divider' }}>
                              <Collapse in={isOpen} timeout="auto" unmountOnExit>
                                <Box sx={{ px: 6, py: 2, backgroundColor: 'surfaceMuted' }}>
                                  <Table size="small">
                                    <TableHead>
                                      <TableRow>
                                        <TableCell>Color</TableCell>
                                        <TableCell align="right">Neck Available PCS</TableCell>
                                        <TableCell align="right">Dupatta Available PCS</TableCell>
                                      </TableRow>
                                    </TableHead>
                                    <TableBody>
                                      {g.colors.map((c) => (
                                        <TableRow key={c.key}>
                                          <TableCell sx={{ fontWeight: 600 }}>{formatColorText(c)}</TableCell>
                                          <TableCell align="right" sx={{ fontWeight: 600, color: c.neck_pcs > 0 ? 'secondary.main' : 'text.secondary' }}>
                                            {c.neck_pcs} PCS
                                          </TableCell>
                                          <TableCell align="right" sx={{ fontWeight: 600, color: c.dupatta_pcs > 0 ? 'warning.main' : 'text.secondary' }}>
                                            {c.dupatta_pcs} PCS
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                </Box>
                              </Collapse>
                            </TableCell>
                          </TableRow>
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>
          </>
        )}
      </Box>

      {/* Read-only Production Issue History */}
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          <Typography variant="body1" sx={{ fontWeight: 700, mb: 2 }}>
            Production Issue History ({filteredHistory.length})
          </Typography>

          {historyError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>{historyError}</Alert>
          )}

          {loading ? (
            <Stack spacing={2} sx={{ alignItems: 'center', py: 4 }}>
              <CircularProgress size={22} />
            </Stack>
          ) : filteredHistory.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 4 }}>
              <Typography variant="body2" color="text.secondary">
                No Production Issues found.
              </Typography>
            </Box>
          ) : (
            <>
              <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {filteredHistory.map((h) => (
                  <Card key={h.id} variant="outlined">
                    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {h.program_code} · {formatColorText(h)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                        Issued {h.issue_date}
                      </Typography>
                      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                        <Chip size="small" color="secondary" variant="outlined" label={`Neck: ${h.neck_pcs} PCS`} />
                        <Chip size="small" color="warning" variant="outlined" label={`Dupatta: ${h.dupatta_pcs} PCS`} />
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Stack>

              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Issue Date</TableCell>
                      <TableCell>Design No.</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell align="right">Neck Issued PCS</TableCell>
                      <TableCell align="right">Dupatta Issued PCS</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredHistory.map((h) => (
                      <TableRow key={h.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{h.issue_date}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{h.program_code}</TableCell>
                        <TableCell>{formatColorText(h)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'secondary.main' }}>
                          {h.neck_pcs} PCS
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, color: 'warning.main' }}>
                          {h.dupatta_pcs} PCS
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
