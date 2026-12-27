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
  MenuItem,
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
  groupReceiptsByProgram,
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
 * Program-wise Fabric Entry History screen.
 * - Strictly separates Programs (2005, 2005-2, 2005-3 never merged).
 * - Filters by Program Number, Supplier, Bill Number, Color, and Assigned/Pending status.
 * - Clearly shows multiple bills and multiple separate meter entries per color.
 */
export default function FabricHistoryScreen({
  role,
  service = defaultFabricService,
  programsVersion = 0,
}) {
  const isAdmin = role === 'ADMIN';

  const [receipts, setReceipts] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [searchProgram, setSearchProgram] = useState('');
  const [supplier, setSupplier] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [color, setColor] = useState('');
  const [status, setStatus] = useState('ALL');

  const [assignTarget, setAssignTarget] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    const [rcptRes, progRes] = await Promise.all([
      service.listFabricReceipts({ status: 'ALL' }),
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
        searchProgram,
        supplier,
        billNumber,
        color,
        status,
      }),
    [receipts, searchProgram, supplier, billNumber, color, status]
  );

  const groups = useMemo(() => groupReceiptsByProgram(filtered), [filtered]);
  const totalMeters = useMemo(
    () => filtered.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0),
    [filtered]
  );

  const handleAssignedSuccess = async () => {
    setSuccessMsg('Pending receipt assigned to Program.');
    await loadData();
  };

  return (
    <Box sx={{ maxWidth: 1040, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Fabric History
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Program-wise fabric receipts showing all bills and separate color entries.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" label={`${filtered.length} receipt(s)`} variant="outlined" />
          <Chip size="small" label={`${totalMeters.toFixed(2)} m`} color="primary" />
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

      {/* Search & Filter Bar */}
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
          <Grid container spacing={2}>
            <Grid size={{ xs: 6, sm: 3, md: 2.5 }}>
              <TextField
                label="Design No."
                size="small"
                fullWidth
                placeholder="e.g., 2005-2"
                value={searchProgram}
                onChange={(e) => setSearchProgram(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3, md: 2.5 }}>
              <TextField
                label="Supplier"
                size="small"
                fullWidth
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3, md: 2.5 }}>
              <TextField
                label="Bill Number"
                size="small"
                fullWidth
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3, md: 2.5 }}>
              <TextField
                label="Color Name / No."
                size="small"
                fullWidth
                value={color}
                onChange={(e) => setColor(e.target.value)}
                sx={FIELD_SX}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 4, md: 2 }}>
              <TextField
                label="Status"
                select
                size="small"
                fullWidth
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                sx={FIELD_SX}
              >
                <MenuItem value="ALL">All</MenuItem>
                <MenuItem value="ASSIGNED">Assigned</MenuItem>
                <MenuItem value="PENDING">Pending</MenuItem>
              </TextField>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Fabric History...
          </Typography>
        </Box>
      ) : !error && groups.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 8, textAlign: 'center' }}>
            <Typography variant="h4" sx={{ mb: 1 }}>
              No Fabric Receipts Found
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {receipts.length === 0
                ? 'No fabric entries have been saved to Supabase yet.'
                : 'No receipts match your current search filters.'}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={2.5}>
          {groups.map((group) => (
            <Card
              key={group.key}
              sx={{
                overflow: 'hidden',
                borderLeft: '4px solid',
                borderLeftColor: group.isPending ? 'warning.main' : 'primary.main',
              }}
            >
              <Box
                sx={{
                  px: 3,
                  py: 2,
                  backgroundColor: group.isPending ? 'warning.light' : 'surfaceMuted',
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 1.5,
                }}
              >
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="body1" sx={{ fontWeight: 700 }}>
                    {group.isPending ? group.program_code : `Program ${group.program_code}`}
                  </Typography>
                  {group.party_name && (
                    <Typography variant="caption" color="text.secondary">
                      {group.party_name}
                    </Typography>
                  )}
                  <Chip
                    size="small"
                    label={group.isPending ? 'Unassigned' : 'Assigned'}
                    color={group.isPending ? 'warning' : 'success'}
                    variant="outlined"
                  />
                </Stack>

                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Typography variant="caption" color="text.secondary">
                    {group.bill_count} bill(s) · {group.receipts.length} line(s)
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {group.total_meters.toFixed(2)} m
                  </Typography>
                </Stack>
              </Box>

              {/* Mobile compact rows */}
              <Stack
                divider={<Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }} />}
                sx={{ display: { xs: 'flex', md: 'none' } }}
              >
                {group.receipts.map((r) => (
                  <Box key={r.id} sx={{ px: 3, py: 2 }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {r.color_no ? `#${r.color_no} ` : ''}
                          {r.color_name} · {r.fabric_type}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {r.supplier_name} · Bill {r.bill_number} · {r.receipt_date}
                        </Typography>
                        <Typography variant="caption" color="text.primary" sx={{ display: 'block', mt: 0.5, fontWeight: 500 }}>
                          Rolls: {formatRollMetersExpression(r.roll_meters || [r.meter_qty])}
                        </Typography>
                        {r.remarks && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {r.remarks}
                          </Typography>
                        )}
                      </Box>
                      <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {r.meter_qty.toFixed(2)} m
                      </Typography>
                    </Stack>
                    {isAdmin && r.status === 'PENDING' && (
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AssignmentTurnedInOutlinedIcon fontSize="small" />}
                        onClick={() => setAssignTarget(r)}
                        sx={{ mt: 1.5, minHeight: 36 }}
                      >
                        Assign to Program
                      </Button>
                    )}
                  </Box>
                ))}
              </Stack>

              {/* Desktop table */}
              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Supplier</TableCell>
                      <TableCell>Bill No.</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric Type</TableCell>
                      <TableCell>Individual Roll Meters</TableCell>
                      <TableCell>Remarks</TableCell>
                      <TableCell align="right">Total Meters</TableCell>
                      {group.isPending && isAdmin && <TableCell align="right">Action</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {group.receipts.map((r) => (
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
                        <TableCell>{r.remarks || '—'}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {r.meter_qty.toFixed(2)} m
                        </TableCell>
                        {group.isPending && isAdmin && (
                          <TableCell align="right">
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => setAssignTarget(r)}
                              sx={{ minHeight: 32 }}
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
          ))}
        </Stack>
      )}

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
