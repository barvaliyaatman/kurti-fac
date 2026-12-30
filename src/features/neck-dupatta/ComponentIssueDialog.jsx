import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultNeckDupattaService, {
  getAllowedDestinations,
  validateNeckDupattaIssueInput,
} from '../../services/neckDupattaService.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * Shared direct-issue dialog used by Design Detail ("Issue Neck" / "Issue Dupatta").
 * - Uses ONLY the Design's designated Main Fabric (auto-selected; non-main fabrics blocked).
 * - Issues directly from Godown Main Fabric balance (NO intermediate allocation step).
 * - Reuses the exact same canonical `neckDupattaService.createIssue` RPC as `IssueMaterialPage`.
 */
export default function ComponentIssueDialog({
  open,
  program,
  color,
  component, // 'NECK' | 'DUPATTA'
  mainFabricType = null,
  godownRows = [],
  onClose,
  onCompleted,
  neckDupattaService = defaultNeckDupattaService,
}) {
  const comp = component === 'DUPATTA' ? 'DUPATTA' : 'NECK';
  const allowedDestinations = getAllowedDestinations(comp);

  const mainKey = mainFabricType ? mainFabricType.trim().toLowerCase() : null;

  const mainBucket = useMemo(() => {
    if (!program?.id || !color?.id || !mainKey) return null;
    return (godownRows || []).find(
      (g) =>
        g.program_id === program.id &&
        g.program_color_id === color.id &&
        (g.fabric_type_key || (g.fabric_type || '').trim().toLowerCase()) === mainKey
    ) || null;
  }, [godownRows, program?.id, color?.id, mainKey]);

  const maxMeters = Number(Number(mainBucket?.general_meters ?? mainBucket?.available_meters ?? 0).toFixed(3));

  const [destination, setDestination] = useState('EMBROIDERY');
  const [meterQty, setMeterQty] = useState('');
  const [entryDate, setEntryDate] = useState(todayIso);
  const [remarks, setRemarks] = useState('');
  const [idemKey, setIdemKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDestination('EMBROIDERY');
    setMeterQty('');
    setEntryDate(todayIso());
    setRemarks('');
    setFieldErrors({});
    setSubmitError('');
    setIdemKey(generateIdempotencyKey());
  }, [open, comp]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !mainBucket || maxMeters <= 0) return;
    setSubmitError('');

    const payload = {
      programId: program.id,
      programColorId: color.id,
      fabricType: mainBucket.fabric_type,
      materialType: comp,
      destination: comp === 'DUPATTA' ? 'EMBROIDERY' : destination,
      issueDate: entryDate,
      meterQty,
      remarks,
    };
    const v = validateNeckDupattaIssueInput(payload, { availableMeters: maxMeters });
    if (!v.valid) {
      setFieldErrors(v.errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await neckDupattaService.createIssue(payload, {
        availableMeters: maxMeters,
        idempotencyKey: idemKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to issue material.');
        return;
      }
      onCompleted?.(
        `Issued ${formatMeters(res.data?.meter_qty ?? meterQty)} ${comp === 'DUPATTA' ? 'Dupatta' : 'Neck'} from Main Fabric ${mainBucket.fabric_type} to ${payload.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}.`
      );
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ backgroundColor: '#f5f3ff', color: '#5b21b6', borderBottom: '1px solid #ddd6fe' }}>
          Issue {comp === 'DUPATTA' ? 'Dupatta' : 'Neck'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              Design <strong>{program?.program_code}</strong> · {color?.color_no ? `#${color.color_no} ` : ''}{color?.color_name}
            </Typography>

            {!mainFabricType ? (
              <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
                No Main Fabric is designated for this Design yet. Mark one Fabric Type as Main Fabric first (applies to all Colors of the Design).
              </Alert>
            ) : !mainBucket || maxMeters <= 0 ? (
              <Alert severity="info" sx={{ fontSize: '0.8125rem' }}>
                No available Godown stock for Design Main Fabric <strong>{mainFabricType}</strong> in this Color.
              </Alert>
            ) : (
              <>
                {submitError && (
                  <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>{submitError}</Alert>
                )}

                <TextField
                  label="Main Fabric Type"
                  size="small"
                  fullWidth
                  value={`${mainBucket.fabric_type} (${formatMeters(maxMeters)} available)`}
                  slotProps={{ input: { readOnly: true } }}
                />

                <TextField
                  label="Destination"
                  select
                  size="small"
                  fullWidth
                  value={comp === 'DUPATTA' ? 'EMBROIDERY' : destination}
                  onChange={(e) => setDestination(e.target.value)}
                  disabled={submitting || comp === 'DUPATTA'}
                  helperText={comp === 'DUPATTA' ? 'Dupatta can go to Embroidery only' : ''}
                >
                  {allowedDestinations.map((d) => (
                    <MenuItem key={d} value={d}>{d === 'KHATLI' ? 'Khatli' : 'Embroidery'}</MenuItem>
                  ))}
                </TextField>

                <TextField
                  label="Issue Meters"
                  type="number"
                  size="small"
                  fullWidth
                  required
                  value={meterQty}
                  onChange={(e) => {
                    setMeterQty(e.target.value);
                    if (fieldErrors.meterQty) setFieldErrors((p) => ({ ...p, meterQty: '' }));
                  }}
                  error={Boolean(fieldErrors.meterQty)}
                  helperText={fieldErrors.meterQty || `Available: ${formatMeters(maxMeters)}`}
                  slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                  disabled={submitting}
                />

                <TextField
                  label="Issue Date"
                  type="date"
                  size="small"
                  fullWidth
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                  disabled={submitting}
                />

                <TextField
                  label="Remarks (Optional)"
                  size="small"
                  fullWidth
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={submitting}
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={submitting}>Cancel</Button>
          {mainBucket && maxMeters > 0 && (
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Issuing...' : `Issue ${comp === 'DUPATTA' ? 'Dupatta' : 'Neck'}`}
            </Button>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
}
