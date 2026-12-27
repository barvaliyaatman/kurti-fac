import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  Chip,
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import defaultFabricService, {
  filterFabricReceipts,
} from '../../services/fabricService.js';

/**
 * Compact Program-scoped Fabric Receipt History panel rendered inside ProgramDetail.
 * Strictly filters by `programId` (when provided) so different Program IDs never mix,
 * and falls back to exact `programCode` matching if only code is passed.
 */
export default function ProgramFabricHistorySection({
  programId = null,
  programCode,
  service = defaultFabricService,
}) {
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(Boolean(programId || programCode));
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!programId && !programCode) {
      setReceipts([]);
      setLoading(false);
      return undefined;
    }

    let mounted = true;
    setLoading(true);
    setNotice('');

    service
      .listFabricReceipts({ status: 'ASSIGNED', programId: programId || null })
      .then((res) => {
        if (!mounted) return;
        if (res.error) {
          setReceipts([]);
          setNotice(res.error.message || 'Unable to load Supabase fabric receipts.');
        } else {
          const rows = programId
            ? (res.data || []).filter((r) => r.program_id === programId)
            : filterFabricReceipts(res.data || [], {
              status: 'ASSIGNED',
              exactProgramCode: programCode,
            });
          setReceipts(rows);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [programId, programCode, service]);

  const totalMeters = receipts.reduce((sum, r) => sum + Number(r.meter_qty || 0), 0);
  const billCount = new Set(receipts.map((r) => `${r.supplier_name}||${r.bill_number}`)).size;

  return (
    <Box sx={{ mt: 3, mb: 3 }}>
      <Stack
        direction="row"
        sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}
      >
        <Typography variant="body1" sx={{ fontWeight: 700 }}>
          Fabric Receipts History (Supabase) — {programCode}
        </Typography>
        {!loading && !notice && receipts.length > 0 && (
          <Stack direction="row" spacing={1}>
            <Chip size="small" label={`${billCount} bill(s)`} variant="outlined" />
            <Chip size="small" label={`${totalMeters.toFixed(2)} m`} color="primary" />
          </Stack>
        )}
      </Stack>

      {loading ? (
        <Box sx={{ py: 3, textAlign: 'center' }}>
          <CircularProgress size={20} />
        </Box>
      ) : notice ? (
        <Alert severity="info" sx={{ fontSize: '0.8125rem' }}>
          {notice}
        </Alert>
      ) : receipts.length === 0 ? (
        <Alert severity="info" sx={{ fontSize: '0.8125rem' }}>
          No Supabase fabric receipts assigned to Program <strong>{programCode}</strong> yet.
        </Alert>
      ) : (
        <Card sx={{ overflow: 'hidden' }}>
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
                </TableRow>
              </TableHead>
              <TableBody>
                {receipts.map((r) => (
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      )}
    </Box>
  );
}
