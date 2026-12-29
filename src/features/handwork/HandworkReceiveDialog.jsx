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
import defaultHandworkService, {
  getHandworkStatusLabel,
  validateHandworkReceiveInput,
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
 * Admin-only dialog for partial or full Receive of Neck PCS back from Handwork.
 */
export default function HandworkReceiveDialog({
  open,
  issue,
  service = defaultHandworkService,
  onClose,
  onSaved,
}) {
  const [receivedDate, setReceivedDate] = useState(todayIso);
  const [receivedPcs, setReceivedPcs] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReceivedDate(todayIso());
      setReceivedPcs('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      setFieldErrors({});
      setSubmitError('');
    }
  }, [open, issue?.id]);

  if (!issue) return null;

  const issuedPcs = Number(issue.issue_pcs ?? 0);
  const receivedSoFar = Number(issue.total_received_pcs ?? 0);
  const pendingPcs = Number(
    issue.pending_pcs !== undefined ? issue.pending_pcs : Math.max(issuedPcs - receivedSoFar, 0)
  );
  const typedPcs = receivedPcs === '' ? 0 : Number(receivedPcs);
  const projectedPending = Number.isInteger(typedPcs) && typedPcs >= 0
    ? pendingPcs - typedPcs
    : null;
  const colorLabel = `${issue.color_no ? `#${issue.color_no} ` : ''}${issue.color_name || '—'}`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError('');

    const payload = {
      handworkIssueId: issue.id,
      receivedDate,
      receivedPcs,
      remarks,
    };

    const validation = validateHandworkReceiveInput(payload, { issue });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await service.createHandworkReceive(payload, { issue, idempotencyKey });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to record Handwork receive.');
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
        <DialogTitle sx={{ backgroundColor: '#eff6ff', color: '#1e40af', borderBottom: '1px solid #bfdbfe' }}>
          Receive Handwork Neck PCS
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
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 1, flexWrap: 'wrap', gap: 1 }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    Program {issue.program_code} · {colorLabel}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Vendor: {issue.vendor_name} · {issue.fabric_type} · Issued {issue.issue_date}
                  </Typography>
                </Box>
                <Chip
                  size="small"
                  label={getHandworkStatusLabel(issue.status)}
                  color={issue.status === 'PARTIALLY_RECEIVED' ? 'warning' : 'info'}
                  variant="outlined"
                />
              </Stack>

              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Chip size="small" label={`Issued: ${issuedPcs} PCS`} variant="outlined" />
                <Chip size="small" label={`Already Received: ${receivedSoFar} PCS`} variant="outlined" />
                <Chip size="small" label={`Pending: ${pendingPcs} PCS`} color="warning" />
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
                  id="hw-recv-date"
                  label="Received Date"
                  type="date"
                  fullWidth
                  required
                  value={receivedDate}
                  onChange={(e) => {
                    setReceivedDate(e.target.value);
                    if (fieldErrors.receivedDate) setFieldErrors((p) => ({ ...p, receivedDate: '' }));
                  }}
                  error={Boolean(fieldErrors.receivedDate)}
                  helperText={fieldErrors.receivedDate || ''}
                  disabled={submitting}
                  slotProps={{ inputLabel: { shrink: true } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="hw-recv-pcs"
                  label="Received PCS"
                  type="number"
                  fullWidth
                  required
                  placeholder={`Up to ${pendingPcs} PCS`}
                  value={receivedPcs}
                  onChange={(e) => {
                    setReceivedPcs(e.target.value);
                    if (fieldErrors.receivedPcs) setFieldErrors((p) => ({ ...p, receivedPcs: '' }));
                  }}
                  error={Boolean(fieldErrors.receivedPcs)}
                  helperText={
                    fieldErrors.receivedPcs ||
                    (projectedPending !== null
                      ? `Remaining pending: ${projectedPending} PCS`
                      : `Max: ${pendingPcs} PCS (partial allowed)`)
                  }
                  disabled={submitting}
                  slotProps={{ htmlInput: { min: 1, step: 1 } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <TextField
                  id="hw-recv-remarks"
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
            disabled={submitting || pendingPcs <= 0}
            aria-busy={submitting}
          >
            {submitting ? 'Saving...' : 'Save Receive'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
