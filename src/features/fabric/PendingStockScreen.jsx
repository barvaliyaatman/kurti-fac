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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AssignmentTurnedInOutlinedIcon from '@mui/icons-material/AssignmentTurnedInOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultFabricService, {
  filterFabricReceipts,
  formatRollMetersExpression,
  getPendingStockSummary,
} from '../../services/fabricService.js';
import AssignProgramDialog from './AssignProgramDialog.jsx';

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

/**
 * Pending Stock screen — shows unassigned fabric receipts (`status = 'PENDING'`).
 * Admin can assign each receipt independently to a Program without creating duplicates.
 * Owner has read-only visibility.
 */
export default function PendingStockScreen({
  role,
  service = defaultFabricService,
  programsVersion = 0,
  onAssigned,
}) {
  const isAdmin = role === 'ADMIN';

  const [receipts, setReceipts] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [supplier, setSupplier] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [color, setColor] = useState('');

  const [assignTarget, setAssignTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    const [rcptRes, progRes] = await Promise.all([
      service.listFabricReceipts({ status: 'PENDING' }),
      service.listPrograms(),
    ]);
    if (rcptRes.error) {
      setReceipts([]);
      setError(rcptRes.error.message);
    } else {
      setReceipts(rcptRes.data || []);
    }
    if (!progRes.error) {
      setPrograms(progRes.data || []);
    }
    setLoading(false);
  }, [service]);

  useEffect(() => {
    loadData();
  }, [loadData, programsVersion]);

  const filtered = useMemo(
    () =>
      filterFabricReceipts(receipts, {
        status: 'PENDING',
        supplier,
        billNumber,
        color,
      }),
    [receipts, supplier, billNumber, color]
  );

  const summary = useMemo(() => getPendingStockSummary(filtered), [filtered]);

  const handleAssignedSuccess = async () => {
    setSuccessMsg('Pending receipt assigned and transferred to Godown (removed from Pending Stock).');
    await loadData();
    if (typeof onAssigned === 'function') {
      onAssigned();
    }
  };

  return (
    <Box sx={{ maxWidth: 1000, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Pending Stock
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Unassigned incoming fabric waiting to be linked to a Program.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`${summary.count} line(s) · ${summary.rollCount} roll(s)`} color="warning" />
          <Chip size="small" label={`${summary.totalMeters.toFixed(2)} m`} variant="outlined" />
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
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {successMsg}
        </Alert>
      )}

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

      {/* Compact Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField
                label="Supplier"
                size="small"
                fullWidth
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4 }}>
              <TextField
                label="Bill Number"
                size="small"
                fullWidth
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4 }}>
              <TextField
                label="Color Name / No."
                size="small"
                fullWidth
                value={color}
                onChange={(e) => setColor(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Pending Stock...
          </Typography>
        </Box>
      ) : !error && filtered.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 8, textAlign: 'center' }}>
            <Typography variant="h4" sx={{ mb: 1 }}>
              No Pending Stock Receipts
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {receipts.length === 0
                ? 'All received fabric entries are currently assigned to Programs.'
                : 'No pending entries match your current filters.'}
            </Typography>
          </CardContent>
        </Card>
      ) : filtered.length > 0 ? (
        <>
          {/* Mobile compact list */}
          <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {filtered.map((r) => (
              <Card key={r.id} sx={{ borderLeft: '3px solid', borderLeftColor: 'warning.main' }}>
                <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
                  <Stack spacing={1.5}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box>
                        <Typography variant="body1" sx={{ fontWeight: 700 }}>
                          {r.color_no ? `#${r.color_no} ` : ''}
                          {r.color_name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {r.fabric_type} · {r.receipt_date}
                        </Typography>
                      </Box>
                      <Typography variant="body1" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {r.meter_qty.toFixed(2)} m
                      </Typography>
                    </Stack>

                    <Typography variant="caption" color="text.primary" sx={{ fontWeight: 500 }}>
                      Rolls: {formatRollMetersExpression(r.roll_meters || [r.meter_qty])}
                    </Typography>

                    <Typography variant="caption" color="text.secondary">
                      {r.supplier_name} · Bill {r.bill_number}
                      {r.remarks ? ` · ${r.remarks}` : ''}
                    </Typography>

                    {isAdmin && (
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<AssignmentTurnedInOutlinedIcon fontSize="small" />}
                        onClick={() => setAssignTarget(r)}
                        fullWidth
                        sx={{ minHeight: 40 }}
                      >
                        Assign to Program
                      </Button>
                    )}
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>

          {/* Desktop table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Supplier</TableCell>
                    <TableCell>Bill No.</TableCell>
                    <TableCell>Color</TableCell>
                    <TableCell>Fabric Type</TableCell>
                    <TableCell>Individual Roll Meters</TableCell>
                    <TableCell align="right">Total Meters</TableCell>
                    <TableCell>Status</TableCell>
                    {isAdmin && <TableCell align="right">Action</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.receipt_date}</TableCell>
                      <TableCell>{r.supplier_name}</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>{r.bill_number}</TableCell>
                      <TableCell>
                        {r.color_no ? `#${r.color_no} ` : ''}
                        {r.color_name}
                      </TableCell>
                      <TableCell>{r.fabric_type}</TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                          {(r.roll_meters || [{ entry_order: 1, meter_qty: r.meter_qty }]).map((m, mi) => (
                            <Chip
                              key={m.id || `${r.id}-m-${mi}`}
                              size="small"
                              label={`${Number(m.meter_qty).toFixed(2)} m`}
                              variant="outlined"
                            />
                          ))}
                        </Stack>
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {r.meter_qty.toFixed(2)} m
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label="Pending" color="warning" variant="outlined" />
                      </TableCell>
                      {isAdmin && (
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="contained"
                            startIcon={<AssignmentTurnedInOutlinedIcon fontSize="small" />}
                            onClick={() => setAssignTarget(r)}
                            sx={{ minHeight: 34 }}
                          >
                            Assign
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}

      <AssignProgramDialog
        open={Boolean(assignTarget)}
        receipt={assignTarget}
        programs={programs}
        service={service}
        onClose={() => setAssignTarget(null)}
        onAssigned={handleAssignedSuccess}
      />
    </Box>
  );
}
