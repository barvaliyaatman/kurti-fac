import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import { ERP_TONES, InfoDatum } from '../../components/ErpUi.jsx';
import defaultFabricService from '../../services/fabricService.js';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

/**
 * Admin-only confirmation dialog to safely soft-delete ONE Fabric Entry
 * (never the entire bill) via `rpc_delete_fabric_receipt`.
 */
export default function DeleteFabricReceiptDialog({
  open,
  receipt = null,
  isIssued = false,
  service = defaultFabricService,
  onClose,
  onDeleted,
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setError('');
    }
  }, [open, receipt?.id]);

  if (!receipt) return null;

  const rollCount = Array.isArray(receipt.roll_meters) && receipt.roll_meters.length > 0
    ? receipt.roll_meters.length
    : 1;
  const colorText = `${receipt.linked_color_no ?? receipt.color_no ? `#${receipt.linked_color_no ?? receipt.color_no} ` : ''}${receipt.linked_color_name ?? receipt.color_name ?? '—'}`;
  const locationLabel = receipt.status === 'ASSIGNED' ? 'Godown' : 'Pending Stock';

  const handleConfirm = async (e) => {
    e.preventDefault();
    if (submitting || isIssued) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await service.deleteFabricReceipt({ receiptId: receipt.id, reason });
      if (!res.success) {
        setError(res.error || 'Unable to delete Fabric Entry.');
        return;
      }
      onDeleted?.(res.data || receipt);
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleConfirm} noValidate>
        <DialogTitle
          sx={{
            backgroundColor: ERP_TONES.red.bg,
            color: ERP_TONES.red.text,
            borderBottom: `1px solid ${ERP_TONES.red.border}`,
          }}
        >
          Delete Fabric Entry?
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              This removes <strong>only this single Fabric Entry</strong> — the rest of Bill{' '}
              <strong>{receipt.bill_number}</strong> stays untouched.
            </Typography>

            <Box
              sx={{
                p: 1.5,
                borderRadius: '12px',
                backgroundColor: '#F8F9FC',
                border: '1px solid #E4E8F0',
              }}
            >
              <Grid container spacing={1.25}>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Bill Number" value={receipt.bill_number || '—'} />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Design" value={receipt.program_code || 'Pending Stock'} />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Color" value={colorText} />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Fabric Type" value={receipt.fabric_type || '—'} />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Roll Count" value={`${rollCount} ${rollCount === 1 ? 'Roll' : 'Rolls'}`} />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <InfoDatum label="Total Meters" value={formatMeters(receipt.meter_qty)} valueColor={ERP_TONES.red.value} />
                </Grid>
              </Grid>
            </Box>

            {isIssued ? (
              <Alert severity="error" role="alert">
                <strong>Deletion Blocked:</strong> Stock has already been issued for this Design / Color / Fabric Type. Deleting this entry is blocked to protect issue history.
              </Alert>
            ) : (
              <Alert severity="warning">
                <strong>Stock Impact:</strong> <strong>-{formatMeters(receipt.meter_qty)}</strong> will be posted as an immutable reversal in <strong>{locationLabel}</strong>. Original ledger and audit history remain preserved.
              </Alert>
            )}

            {error && (
              <Alert severity="error" role="alert">{error}</Alert>
            )}

            {!isIssued && (
              <TextField
                label="Reason for Delete (Optional)"
                size="small"
                fullWidth
                placeholder="e.g., Entered duplicate fabric line"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={submitting}
              />
            )}
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button
            type="submit"
            variant="contained"
            color="error"
            startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
            disabled={submitting || isIssued}
          >
            {submitting ? 'Deleting...' : 'Delete Entry'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
