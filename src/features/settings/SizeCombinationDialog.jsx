import React, { useEffect, useMemo, useState } from 'react';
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
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import defaultSizeCombinationService, {
  SUPPORTED_SIZES,
  buildSizeRange,
  formatCombinationLabel,
  validateSizeCombinationInput,
} from '../../services/sizeCombinationService.js';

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
 * Compact reusable dialog for creating or editing a Size Combination.
 * Used from both ProgramForm Step 2 (quick-create without leaving the form)
 * and Settings → Size Combinations.
 */
export default function SizeCombinationDialog({
  open,
  onClose,
  onSaved,
  editingCombination = null,
  existingCombinations = [],
  service = defaultSizeCombinationService,
}) {
  const isEdit = Boolean(editingCombination?.id);

  const [startSize, setStartSize] = useState('M');
  const [endSize, setEndSize] = useState('XXL');
  const [label, setLabel] = useState('');
  const [labelEdited, setLabelEdited] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingCombination) {
      const list = Array.isArray(editingCombination.sizes) && editingCombination.sizes.length > 0
        ? editingCombination.sizes
        : ['M', 'L', 'XL', 'XXL'];
      setStartSize(list[0]);
      setEndSize(list[list.length - 1]);
      setLabel(editingCombination.label || formatCombinationLabel(list));
      setLabelEdited(true);
    } else {
      setStartSize('M');
      setEndSize('XXL');
      setLabel('M-XXL');
      setLabelEdited(false);
    }
    setFieldErrors({});
    setSubmitError('');
  }, [open, editingCombination]);

  const previewSizes = useMemo(() => buildSizeRange(startSize, endSize) || [], [startSize, endSize]);

  const startIdx = SUPPORTED_SIZES.indexOf(startSize);
  const endOptions = useMemo(
    () => (startIdx >= 0 ? SUPPORTED_SIZES.slice(startIdx) : SUPPORTED_SIZES),
    [startIdx]
  );

  const handleStartChange = (nextStart) => {
    setStartSize(nextStart);
    const nextStartIdx = SUPPORTED_SIZES.indexOf(nextStart);
    const currEndIdx = SUPPORTED_SIZES.indexOf(endSize);
    const nextEnd = currEndIdx < nextStartIdx ? nextStart : endSize;
    if (nextEnd !== endSize) setEndSize(nextEnd);
    if (!labelEdited) {
      const nextRange = buildSizeRange(nextStart, nextEnd);
      if (nextRange) setLabel(formatCombinationLabel(nextRange));
    }
    setFieldErrors({});
    setSubmitError('');
  };

  const handleEndChange = (nextEnd) => {
    setEndSize(nextEnd);
    if (!labelEdited) {
      const nextRange = buildSizeRange(startSize, nextEnd);
      if (nextRange) setLabel(formatCombinationLabel(nextRange));
    }
    setFieldErrors({});
    setSubmitError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError('');

    const payload = {
      label,
      startSize,
      endSize,
    };
    const validation = validateSizeCombinationInput(payload, {
      existingCombinations,
      excludeId: editingCombination?.id || null,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = isEdit
        ? await service.updateSizeCombination(editingCombination.id, {
          ...payload,
          isActive: editingCombination.is_active,
        }, { existingCombinations })
        : await service.createSizeCombination(payload, { existingCombinations });

      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to save Size Combination.');
        return;
      }

      if (typeof onSaved === 'function') {
        onSaved(res.data);
      }
      if (typeof onClose === 'function') {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ backgroundColor: '#eff6ff', color: '#1e40af', borderBottom: '1px solid #bfdbfe' }}>
          {isEdit ? 'Edit Size Combination' : 'New Size Combination'}
        </DialogTitle>
        <DialogContent sx={{ pt: 1.5 }}>
          <Stack spacing={2.5} sx={{ pt: 0.5 }}>
            {submitError && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Grid container spacing={2}>
              <Grid size={{ xs: 6 }}>
                <TextField
                  id="size-combo-start"
                  label="From Size"
                  select
                  fullWidth
                  size="small"
                  value={startSize}
                  onChange={(e) => handleStartChange(e.target.value)}
                  disabled={submitting}
                  sx={FIELD_SX}
                >
                  {SUPPORTED_SIZES.map((sz) => (
                    <MenuItem key={sz} value={sz}>{sz}</MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <TextField
                  id="size-combo-end"
                  label="To Size"
                  select
                  fullWidth
                  size="small"
                  value={endSize}
                  onChange={(e) => handleEndChange(e.target.value)}
                  disabled={submitting}
                  sx={FIELD_SX}
                >
                  {endOptions.map((sz) => (
                    <MenuItem key={sz} value={sz}>{sz}</MenuItem>
                  ))}
                </TextField>
              </Grid>
            </Grid>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}>
                Ordered Size Range Preview
              </Typography>
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                {previewSizes.map((sz) => (
                  <Chip key={sz} size="small" label={sz} color="primary" variant="outlined" />
                ))}
              </Stack>
              {fieldErrors.range && (
                <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.75 }}>
                  {fieldErrors.range}
                </Typography>
              )}
            </Box>

            <TextField
              id="size-combo-label"
              label="Combination Label"
              fullWidth
              size="small"
              required
              placeholder="e.g., M-XXL"
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
                setLabelEdited(true);
                if (fieldErrors.label) setFieldErrors((p) => ({ ...p, label: '' }));
              }}
              error={Boolean(fieldErrors.label)}
              helperText={fieldErrors.label || 'Auto-filled from selected range; editable.'}
              disabled={submitting}
              sx={FIELD_SX}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={submitting}>
            {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Create'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
