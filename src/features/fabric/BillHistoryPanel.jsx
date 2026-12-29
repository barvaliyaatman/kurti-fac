import React, { useMemo, useState } from 'react';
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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import { filterBills } from '../../services/fabricService.js';
import { formatDisplayDate } from '../../services/godownService.js';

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

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

/**
 * Compact Bill History list + full Bill Detail page:
 *  - Search by Bill Number, Supplier Name, or Design Number
 *  - Clicking any bill opens its full Bill Detail view:
 *      Bill Header -> Design -> Color -> Fabric Type (Main/Other) -> Individual Rolls
 *  - Admin can click "Add More Fabric to This Bill" to append new entries under the same bill.
 */
export default function BillHistoryPanel({
  bills = [],
  loading = false,
  error = '',
  selectedBillKey = null,
  onSelectBill,
  onBackToHistory,
  onRefresh,
  onAddMoreFabric,
  isAdmin = false,
}) {
  const [search, setSearch] = useState('');

  const filteredBills = useMemo(() => filterBills(bills, search), [bills, search]);

  const selectedBill = useMemo(
    () => (selectedBillKey ? bills.find((b) => b.key === selectedBillKey) || null : null),
    [bills, selectedBillKey]
  );

  // Full Bill Detail View
  if (selectedBill) {
    return (
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.25}
          sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' } }}
        >
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
            onClick={onBackToHistory}
            sx={{ borderColor: 'divider', minHeight: 36, alignSelf: { xs: 'flex-start', sm: 'auto' } }}
          >
            Back to Bill History
          </Button>
          {isAdmin && typeof onAddMoreFabric === 'function' && (
            <Button
              size="small"
              variant="contained"
              startIcon={<AddOutlinedIcon fontSize="small" />}
              onClick={() => onAddMoreFabric(selectedBill)}
              sx={{ minHeight: 36 }}
            >
              Add More Fabric to This Bill
            </Button>
          )}
        </Stack>

        {/* Bill Header */}
        <Card variant="outlined">
          <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
            <Typography variant="h4" component="h2" sx={{ fontWeight: 800, mb: 1.5 }}>
              Bill {selectedBill.bill_number}
            </Typography>
            <Grid container spacing={1.75}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Supplier Name</Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{selectedBill.supplier_name || '—'}</Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Bill Date</Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatDisplayDate(selectedBill.bill_date)}</Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Received Date</Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatDisplayDate(selectedBill.receipt_date)}</Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Designs / Entries / Rolls</Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  {selectedBill.design_count} / {selectedBill.entry_count} / {selectedBill.total_rolls}
                </Typography>
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        {/* Design -> Color -> Fabric Type -> Individual Roll Meters */}
        {selectedBill.designs.map((d) => (
          <Card key={d.key} variant="outlined" sx={{ borderLeft: '3px solid', borderLeftColor: d.program_id ? 'primary.main' : 'warning.main' }}>
            <Box sx={{ px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider', backgroundColor: 'surfaceMuted' }}>
              <Typography variant="body1" sx={{ fontWeight: 800 }}>
                {d.program_id ? `Design ${d.program_code}` : 'Pending Stock (Unassigned)'}
                {d.party_name ? (
                  <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                    {d.party_name}
                  </Typography>
                ) : null}
              </Typography>
            </Box>

            <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
              <Stack spacing={2} divider={<Divider flexItem />}>
                {d.colors.map((c) => (
                  <Box key={c.key}>
                    <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>
                      {c.color_no ? `#${c.color_no} ` : ''}{c.color_name || '—'}
                    </Typography>

                    <Stack spacing={1.25} sx={{ pl: { xs: 1, sm: 1.5 } }}>
                      {c.fabrics.map((fg) => (
                        <Box key={fg.fabric_type_key} sx={{ p: 1.25, border: '1px solid', borderColor: 'divider', borderRadius: '8px' }}>
                          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>
                              {fg.fabric_type}
                            </Typography>
                            <Chip
                              size="small"
                              color={fg.is_main_fabric ? 'success' : 'default'}
                              variant={fg.is_main_fabric ? 'filled' : 'outlined'}
                              label={fg.is_main_fabric ? 'Main Fabric' : 'Other Fabric'}
                            />
                            <Typography variant="caption" color="text.secondary">
                              {fg.roll_count} {fg.roll_count === 1 ? 'Roll' : 'Rolls'}
                            </Typography>
                          </Stack>

                          <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', mb: 0.5 }}>
                            Rolls: {fg.rolls.map((r, ri) => `R${ri + 1}: ${formatMeters(r.meter_qty)}`).join(' · ')}
                          </Typography>

                          <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap' }}>
                            <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                              Total Received: {formatMeters(fg.total_received_meters)}
                            </Typography>
                            <Typography
                              variant="caption"
                              sx={{ fontWeight: 700, color: fg.available_meters > 0 ? 'primary.main' : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
                            >
                              Current Available: {formatMeters(fg.available_meters)}
                            </Typography>
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </Card>
        ))}
      </Stack>
    );
  }

  // Bill History Compact List View
  return (
    <Stack spacing={2}>
      <Card variant="outlined">
        <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <TextField
              id="bill-history-search"
              label="Search by Bill Number, Supplier Name, or Design Number"
              size="small"
              fullWidth
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={FIELD_SX}
            />
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<RefreshOutlinedIcon fontSize="small" />}
              onClick={onRefresh}
              disabled={loading}
              sx={{ borderColor: 'divider', minHeight: 36, flexShrink: 0 }}
            >
              Refresh
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {error && (
        <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>{error}</Alert>
      )}

      {loading ? (
        <Box role="status" sx={{ py: 8, textAlign: 'center' }}>
          <CircularProgress size={26} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>Loading Bills...</Typography>
        </Box>
      ) : filteredBills.length === 0 ? (
        <Card variant="outlined">
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {bills.length === 0 ? 'No fabric bills recorded yet.' : 'No bills match your search.'}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile compact cards */}
          <Stack spacing={1.25} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {filteredBills.map((b) => (
              <Card
                key={b.key}
                variant="outlined"
                onClick={() => onSelectBill?.(b.key)}
                sx={{ cursor: 'pointer' }}
              >
                <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body1" sx={{ fontWeight: 700 }}>
                        Bill {b.bill_number}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {b.supplier_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        Bill: {formatDisplayDate(b.bill_date)} · Rec: {formatDisplayDate(b.receipt_date)}
                      </Typography>
                      <Typography variant="caption" sx={{ display: 'block', mt: 0.25, fontWeight: 600 }}>
                        Designs: {b.design_count} · Entries: {b.entry_count} · Rolls: {b.total_rolls}
                      </Typography>
                    </Box>
                    <Chip size="small" color="primary" variant="outlined" label="View" />
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>

          {/* Desktop compact table */}
          <Card variant="outlined" sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Bill Number</TableCell>
                    <TableCell>Supplier Name</TableCell>
                    <TableCell>Bill Date</TableCell>
                    <TableCell>Received Date</TableCell>
                    <TableCell align="center">Designs</TableCell>
                    <TableCell align="center">Entries</TableCell>
                    <TableCell align="center">Total Rolls</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredBills.map((b) => (
                    <TableRow key={b.key} hover onClick={() => onSelectBill?.(b.key)} sx={{ cursor: 'pointer' }}>
                      <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{b.bill_number}</TableCell>
                      <TableCell>{b.supplier_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(b.bill_date)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDisplayDate(b.receipt_date)}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>{b.design_count}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>{b.entry_count}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>{b.total_rolls}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectBill?.(b.key);
                          }}
                        >
                          Details
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      )}
    </Stack>
  );
}
