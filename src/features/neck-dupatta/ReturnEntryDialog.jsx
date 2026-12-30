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
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultNeckDupattaService, {
  getReturnStatusLabel,
  validateNeckDupattaReturnInput,
} from '../../services/neckDupattaService.js';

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
 * Admin-only dialog to record a partial or full Return against an existing
 * Neck or Dupatta issue.
 * - Return source is locked to the original issue destination (no cross-stage returns).
 * - Returned meters strictly go back into Godown component NECK or DUPATTA (never GENERAL).
 * - Client-generated idempotencyKey prevents duplicate submissions on retry.
 */
export default function ReturnEntryDialog({
  open,
  issue,
  service = defaultNeckDupattaService,
  onClose,
  onSaved,
}) {
  const [returnDate, setReturnDate] = useState(todayIso);
  const [meterQty, setMeterQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReturnDate(todayIso());
      setMeterQty('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      setFieldErrors({});
      setSubmitError('');
    }
  }, [open, issue?.id]);

  if (!issue) return null;

  const issuedQty = Number(issue.meter_qty ?? 0);
  const returnedSoFar = Number(issue.total_returned_meters ?? 0);
  const outstanding = Number(
    issue.outstanding_meters !== undefined
      ? issue.outstanding_meters
      : Math.max(issuedQty - returnedSoFar, 0)
  );
  const typedQty = meterQty === '' ? 0 : Number(meterQty);
  const projectedOutstanding = Number.isFinite(typedQty) && typedQty >= 0
    ? Number((outstanding - typedQty).toFixed(3))
    : null;

  const destLabel = issue.destination === 'KHATLI' ? 'Khatli' : 'Embroidery';
  const colorLabel = `${issue.color_no ? `#${issue.color_no} ` : ''}${issue.color_name || '—'}`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError('');

    const payload = {
      issueId: issue.id,
      sourceDestination: issue.destination,
      returnDate,
      meterQty,
      remarks,
    };

    const validation = validateNeckDupattaReturnInput(payload, { issue });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await service.createReturn(payload, { issue, idempotencyKey });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to save return.');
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
    <Dialog
      open={open}
      onClose={() => !submitting && onClose && onClose()}
      fullWidth
      maxWidth="sm"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ backgroundColor: '#fffbeb', color: '#92400e', borderBottom: '1px solid #fde68a' }}>
          Record Material Return
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {/* Locked Issue Summary */}
            <Box
              sx={{
                p: 2,
                borderRadius: '12px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 1, flexWrap: 'wrap', gap: 1 }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    Program {issue.program_code} · {colorLabel}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {issue.fabric_type} · Issued {issue.issue_date}
                  </Typography>
                </Box>
                <Chip
                  size="small"
                  label={getReturnStatusLabel(issue.return_status)}
                  color={issue.return_status === 'PARTIALLY_RETURNED' ? 'warning' : 'info'}
                  variant="outlined"
                />
              </Stack>

              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mt: 1 }}>
                <Chip size="small" label={`${issue.material_type} → Godown ${issue.material_type}`} color="primary" variant="outlined" />
                <Chip size="small" label={`From: ${destLabel}`} variant="outlined" />
                <Chip size="small" label={`Issued: ${issuedQty.toFixed(2)} m`} variant="outlined" />
                <Chip size="small" label={`Returned: ${returnedSoFar.toFixed(2)} m`} variant="outlined" />
                <Chip size="small" label={`Outstanding: ${outstanding.toFixed(2)} m`} color="warning" />
              </Stack>
            </Box>

            {submitError && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="nd-return-from"
                  label="Returning From (Locked)"
                  fullWidth
                  value={destLabel}
                  slotProps={{ input: { readOnly: true } }}
                  helperText="Must match original issue destination"
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="nd-return-date"
                  label="Return Date"
                  type="date"
                  fullWidth
                  required
                  value={returnDate}
                  onChange={(e) => {
                    setReturnDate(e.target.value);
                    if (fieldErrors.returnDate) setFieldErrors((p) => ({ ...p, returnDate: '' }));
                  }}
                  error={Boolean(fieldErrors.returnDate)}
                  helperText={fieldErrors.returnDate || ''}
                  disabled={submitting}
                  slotProps={{ inputLabel: { shrink: true } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <TextField
                  id="nd-return-meter-qty"
                  label="Returned Meter Quantity"
                  type="number"
                  fullWidth
                  required
                  placeholder={`Up to ${outstanding.toFixed(2)} m`}
                  value={meterQty}
                  onChange={(e) => {
                    setMeterQty(e.target.value);
                    if (fieldErrors.meterQty) setFieldErrors((p) => ({ ...p, meterQty: '' }));
                  }}
                  error={Boolean(fieldErrors.meterQty)}
                  helperText={
                    fieldErrors.meterQty ||
                    (projectedOutstanding !== null
                      ? `Remaining outstanding after return: ${projectedOutstanding.toFixed(2)} m`
                      : `Max: ${outstanding.toFixed(2)} m (partial return allowed)`)
                  }
                  disabled={submitting}
                  slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <TextField
                  id="nd-return-remarks"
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
            startIcon={<AssignmentReturnOutlinedIcon fontSize="small" />}
            disabled={submitting || outstanding <= 0}
            aria-busy={submitting}
          >
            {submitting ? 'Saving...' : 'Save Return'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
