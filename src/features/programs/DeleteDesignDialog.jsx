import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import defaultProgramService from '../../services/programService.js';

/**
 * Compact Admin-only confirmation dialog for soft-deleting a mistaken Design
 * into the Recycle Bin. Never performs permanent deletion; preserves all
 * linked stock/ledger history (and surfaces exact blocker reasons from the DB).
 */
export default function DeleteDesignDialog({
  open,
  program,
  onClose,
  onDeleted,
  service = defaultProgramService,
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    if (submitting) return;
    setReason('');
    setError('');
    onClose?.();
  };

  const handleConfirm = async (event) => {
    event.preventDefault();
    if (!program?.id || submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await service.softDeleteProgram(program.id, { reason });
      if (!res.success) {
        setError(res.error || 'Unable to delete this Design.');
        return;
      }
      setReason('');
      onDeleted?.(res.data || program);
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={handleClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleConfirm} noValidate>
          <DialogTitle sx={{ backgroundColor: '#fef2f2', color: '#991b1b', borderBottom: '1px solid #fecaca' }}>
            Delete Design {program?.program_code || ''}?
          </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              This moves Design <strong>{program?.program_code}</strong> to the{' '}
              <strong>Recycle Bin</strong> and removes it from active Design and Godown lists.
              You can restore it later. Permanent deletion is not available here.
            </Typography>
            <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
              If this Design has linked Fabric receipts, stock balances, ledger movements, or
              issues, deletion is automatically blocked to protect history.
            </Alert>
            {error && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {error}
              </Alert>
            )}
            <TextField
              label="Reason (Optional)"
              size="small"
              fullWidth
              placeholder="e.g., Created by mistake"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleClose} color="inherit" disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" color="error" disabled={submitting}>
            {submitting ? 'Deleting...' : 'Move to Recycle Bin'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
