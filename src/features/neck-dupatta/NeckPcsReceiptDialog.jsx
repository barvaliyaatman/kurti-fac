import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultHandworkService, {
  validateNeckPcsReceiptInput,
} from '../../services/handworkService.js';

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
    padding: '10px 12px',
  },
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Admin-only dialog to record actual Returned Neck PCS received back from Embroidery.
 * - Independent of meter returns (works before, during, or after meter return completes).
 * - Adds exact physical PCS received into Godown Neck PCS balance (never alters meters).
 * - Never converts meters into PCS or imposes an invented expected PCS cap.
 */
export default function NeckPcsReceiptDialog({
  open,
  issue,
  service = defaultHandworkService,
  onClose,
  onSaved,
}) {
  const [receiptDate, setReceiptDate] = useState(todayIso);
  const [pcsQty, setPcsQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReceiptDate(todayIso());
      setPcsQty('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      setFieldErrors({});
      setSubmitError('');
    }
  }, [open, issue?.id]);

  if (!issue) return null;

  const colorLabel = `${issue.color_no ? `#${issue.color_no} ` : ''}${issue.color_name || '—'}`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError('');

    const payload = {
      issueId: issue.id,
      receiptDate,
      pcsQty,
      remarks,
    };

    const validation = validateNeckPcsReceiptInput(payload, { issue });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await service.recordNeckPcsReceipt(payload, { issue, idempotencyKey });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to save Neck PCS receipt.');
        return;
      }
      if (typeof onSaved === 'function') {
        onSaved(res.data);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !submitting && onClose && onClose()} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ backgroundColor: '#f0fdf4', color: '#166534', borderBottom: '1px solid #bbf7d0' }}>
          Record Returned Neck PCS
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Box
              sx={{
                p: 2,
                borderRadius: '8px',
                backgroundColor: 'surfaceMuted',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Program {issue.program_code} · {colorLabel}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                {issue.fabric_type} · Embroidery issue dated {issue.issue_date}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Chip size="small" label={`Issued: ${Number(issue.meter_qty).toFixed(2)} m`} variant="outlined" />
                <Chip size="small" label="Credits: Godown Neck PCS" color="primary" variant="outlined" />
              </Stack>
            </Box>

            <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
              Record the <strong>actual physical Neck PCS received</strong> (e.g., 102 PCS). This
              does not change meter balances or convert meters into PCS.
            </Alert>

            {submitError && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="neck-pcs-receipt-date"
                  label="Receipt Date"
                  type="date"
                  fullWidth
                  required
                  value={receiptDate}
                  onChange={(e) => {
                    setReceiptDate(e.target.value);
                    if (fieldErrors.receiptDate) setFieldErrors((p) => ({ ...p, receiptDate: '' }));
                  }}
                  error={Boolean(fieldErrors.receiptDate)}
                  helperText={fieldErrors.receiptDate || ''}
                  disabled={submitting}
                  slotProps={{ inputLabel: { shrink: true } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="neck-pcs-receipt-qty"
                  label="Received Neck PCS"
                  type="number"
                  fullWidth
                  required
                  placeholder="e.g., 102"
                  value={pcsQty}
                  onChange={(e) => {
                    setPcsQty(e.target.value);
                    if (fieldErrors.pcsQty) setFieldErrors((p) => ({ ...p, pcsQty: '' }));
                  }}
                  error={Boolean(fieldErrors.pcsQty)}
                  helperText={fieldErrors.pcsQty || 'Whole number > 0 (partial allowed)'}
                  disabled={submitting}
                  slotProps={{ htmlInput: { min: 1, step: 1, inputMode: 'numeric', pattern: '[0-9]*' } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <TextField
                  id="neck-pcs-receipt-remarks"
                  label="Remarks (Optional)"
                  fullWidth
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={submitting}
                  sx={FIELD_SX}
                />
              </Grid>
            </Grid>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            startIcon={<InventoryOutlinedIcon fontSize="small" />}
            disabled={submitting}
            aria-busy={submitting}
          >
            {submitting ? 'Saving...' : 'Save Neck PCS'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
