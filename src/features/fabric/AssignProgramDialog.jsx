import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import defaultColorService, {
  formatColorLabel,
  validateProgramColorInput,
} from '../../services/colorService.js';
import defaultFabricService, {
  formatRollMetersExpression,
  validateAssignReceiptInput,
} from '../../services/fabricService.js';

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

/**
 * Shared Admin dialog to assign an existing Pending Stock receipt to:
 *   1. Target Program (2005, 2005-2, 2005-3 stay strictly separate)
 *   2. Existing Color in that Program OR create a new Color in that Program
 *
 * Updates the existing receipt row in place (never duplicates stock/receipt).
 * Preserves original bill, supplier, date, fabric type, color snapshot, and meters.
 */
export default function AssignProgramDialog({
  open,
  receipt,
  programs = [],
  onClose,
  onAssigned,
  service = defaultFabricService,
  colorService = defaultColorService,
}) {
  const [programId, setProgramId] = useState('');
  const [programColors, setProgramColors] = useState([]);
  const [colorsLoading, setColorsLoading] = useState(false);
  const [selectedColorMode, setSelectedColorMode] = useState('__NEW_COLOR__');
  const [newColorNo, setNewColorNo] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && receipt) {
      setProgramId('');
      setProgramColors([]);
      setSelectedColorMode('__NEW_COLOR__');
      setNewColorNo(receipt.color_no || '');
      setNewColorName(receipt.color_name || '');
      setReason('');
      setFieldErrors({});
      setError('');
    }
  }, [open, receipt]);

  useEffect(() => {
    if (!open || !programId) {
      setProgramColors([]);
      return undefined;
    }

    let mounted = true;
    setColorsLoading(true);
    colorService
      .listProgramColors(programId)
      .then((res) => {
        if (!mounted) return;
        const list = res.error ? [] : (res.data || []);
        setProgramColors(list);
        if (list.length > 0 && receipt) {
          const rNo = (receipt.color_no || '').trim().toLowerCase();
          const rName = (receipt.color_name || '').trim().toLowerCase();
          const match = rNo
            ? list.find((c) => (c.color_no || '').trim().toLowerCase() === rNo)
            : list.find((c) => !(c.color_no || '').trim() && (c.color_name || '').trim().toLowerCase() === rName);
          setSelectedColorMode(match ? match.id : '__NEW_COLOR__');
        } else {
          setSelectedColorMode('__NEW_COLOR__');
        }
      })
      .finally(() => {
        if (mounted) setColorsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [open, programId, colorService, receipt]);

  const isCreateNewColor = selectedColorMode === '__NEW_COLOR__';

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting || !receipt) return;
    setError('');

    const nextErrors = {};
    if (!programId) {
      nextErrors.programId = 'Select a target Program.';
    } else if (isCreateNewColor) {
      const colorVal = validateProgramColorInput(
        { programId, colorNo: newColorNo, colorName: newColorName },
        { existingColors: programColors }
      );
      if (!colorVal.valid) {
        Object.assign(nextErrors, colorVal.errors);
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const validation = validateAssignReceiptInput({
      receiptId: receipt.id,
      programId,
      programColorId: isCreateNewColor ? null : selectedColorMode,
      newColorNo: isCreateNewColor ? newColorNo : '',
      newColorName: isCreateNewColor ? newColorName : '',
      reason,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await service.assignPendingFabricReceipt(validation.sanitized);
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setError(res.error || 'Unable to assign Pending Stock receipt.');
        return;
      }
      if (typeof onAssigned === 'function') {
        onAssigned(res.data);
      }
      if (typeof onClose === 'function') {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(open && receipt)} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Assign Pending Stock to Program &amp; Color</DialogTitle>
        <DialogContent>
          <Stack spacing={3} sx={{ pt: 1 }}>
            <Box
              sx={{
                p: 2.5,
                borderRadius: '8px',
                backgroundColor: 'surfaceMuted',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                {receipt?.color_no ? `#${receipt.color_no} ` : ''}
                {receipt?.color_name} · {receipt?.fabric_type} · {Number(receipt?.meter_qty || 0).toFixed(2)} m
              </Typography>
              <Typography variant="caption" color="text.primary" sx={{ display: 'block', mb: 0.5 }}>
                Rolls: {formatRollMetersExpression(receipt?.roll_meters || [receipt?.meter_qty || 0])}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Supplier: {receipt?.supplier_name} | Bill: {receipt?.bill_number} | Date: {receipt?.receipt_date}
              </Typography>
            </Box>

            <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
              Atomically transfers this existing stock from Pending Stock into <strong>Godown</strong> and preserves ALL individual roll meter entries without duplicating or combining them.
            </Alert>

            {error && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {error}
              </Alert>
            )}

            <TextField
              id="assign-pending-program"
              label="1. Target Design Number"
              select
              fullWidth
              required
              value={programId}
              onChange={(e) => {
                setProgramId(e.target.value);
                if (fieldErrors.programId) setFieldErrors((p) => ({ ...p, programId: '' }));
              }}
              error={Boolean(fieldErrors.programId)}
              helperText={fieldErrors.programId || '2005, 2005-2, and 2005-3 stay strictly separate.'}
              disabled={submitting}
              sx={FIELD_SX}
            >
              <MenuItem value="">
                <em>Select a Program...</em>
              </MenuItem>
              {programs.map((p) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.program_code}
                  {p.party_name ? ` — ${p.party_name}` : ''}
                </MenuItem>
              ))}
            </TextField>

            {programId && (
              <>
                {colorsLoading ? (
                  <Box sx={{ py: 1, textAlign: 'center' }}>
                    <CircularProgress size={18} />
                  </Box>
                ) : (
                  <TextField
                    id="assign-pending-color"
                    label="2. Program Color"
                    select
                    fullWidth
                    value={selectedColorMode}
                    onChange={(e) => {
                      setSelectedColorMode(e.target.value);
                      setFieldErrors((p) => ({ ...p, colorNo: '', colorName: '' }));
                    }}
                    disabled={submitting}
                    helperText="Link to an existing Color or create a new Color in this Program."
                    sx={FIELD_SX}
                  >
                    {programColors.map((c) => (
                      <MenuItem key={c.id} value={c.id}>
                        Existing: {formatColorLabel(c)}
                      </MenuItem>
                    ))}
                    {programColors.length > 0 && <Divider />}
                    <MenuItem value="__NEW_COLOR__">
                      + Create New Color in this Program
                    </MenuItem>
                  </TextField>
                )}

                {isCreateNewColor && (
                  <Stack direction="row" spacing={2}>
                    <TextField
                      label="New Color No."
                      placeholder="Optional"
                      value={newColorNo}
                      onChange={(e) => {
                        setNewColorNo(e.target.value);
                        if (fieldErrors.colorNo) setFieldErrors((p) => ({ ...p, colorNo: '' }));
                      }}
                      error={Boolean(fieldErrors.colorNo)}
                      helperText={fieldErrors.colorNo || ''}
                      disabled={submitting}
                      sx={{ ...FIELD_SX, width: '40%' }}
                    />
                    <TextField
                      label="New Color Name"
                      required
                      value={newColorName}
                      onChange={(e) => {
                        setNewColorName(e.target.value);
                        if (fieldErrors.colorName) setFieldErrors((p) => ({ ...p, colorName: '' }));
                      }}
                      error={Boolean(fieldErrors.colorName)}
                      helperText={fieldErrors.colorName || ''}
                      disabled={submitting}
                      sx={{ ...FIELD_SX, width: '60%' }}
                    />
                  </Stack>
                )}
              </>
            )}

            <TextField
              id="assign-pending-reason"
              label="Note / Reason (Optional)"
              fullWidth
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              sx={FIELD_SX}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 5, pb: 4 }}>
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={submitting || colorsLoading} aria-busy={submitting}>
            {submitting ? 'Assigning...' : 'Assign to Program'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
