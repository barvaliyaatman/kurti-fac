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
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import { getPermittedIssueDestinations } from '../../services/godownService.js';
import defaultHandworkService, {
  validateHandworkIssueInput,
} from '../../services/handworkService.js';
import defaultMaterialAllocationService, {
  calculateRemainingGeneral,
  validateAllocationInput,
} from '../../services/materialAllocationService.js';
import defaultNeckDupattaService, {
  validateNeckDupattaIssueInput,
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

function componentLabel(comp) {
  if (comp === 'GENERAL') return 'General Fabric (Allocate inside Godown)';
  if (comp === 'NECK') return 'Neck (Meters)';
  if (comp === 'NECK_PCS') return 'Neck PCS (Send to Handwork)';
  if (comp === 'DUPATTA') return 'Dupatta (Meters)';
  return comp;
}

function destinationLabel(dest) {
  if (dest === 'NECK') return 'Godown → Neck';
  if (dest === 'DUPATTA') return 'Godown → Dupatta';
  if (dest === 'EMBROIDERY') return 'Embroidery';
  if (dest === 'KHATLI') return 'Khatli';
  if (dest === 'HANDWORK') return 'Handwork Vendor (via Godown)';
  return dest;
}

/**
 * Unified Admin-only Issue Material dialog launched directly from a selected
 * Design + Color row inside Godown. Reuses existing canonical ledger services:
 *   - GENERAL  -> materialAllocationService.allocateMaterial()
 *   - NECK     -> neckDupattaService.createIssue() (EMBROIDERY | KHATLI)
 *   - NECK_PCS -> handworkService.createHandworkIssue() (Godown -> Handwork only)
 *   - DUPATTA  -> neckDupattaService.createIssue() (EMBROIDERY only)
 *
 * Zero duplicate stock/ledger systems. Client idempotencyKey prevents double posts.
 */
export default function IssueMaterialDialog({
  open,
  design,
  color,
  onClose,
  onSaved,
  allocationService = defaultMaterialAllocationService,
  neckDupattaService = defaultNeckDupattaService,
  handworkService = defaultHandworkService,
}) {
  const fabrics = useMemo(
    () => (Array.isArray(color?.fabrics) ? color.fabrics : []),
    [color]
  );

  const [component, setComponent] = useState('GENERAL');
  const [fabricType, setFabricType] = useState('');
  const [destination, setDestination] = useState('NECK');
  const [vendorName, setVendorName] = useState('');
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [quantity, setQuantity] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Pick the first fabric & component that actually holds positive stock on open.
  useEffect(() => {
    if (!open || !color) return;
    const defaultFabric = fabrics[0]?.fabric_type || '';
    let defaultComp = 'GENERAL';
    const first = fabrics[0];
    if (first) {
      if (Number(first.general_meters) > 0) defaultComp = 'GENERAL';
      else if (Number(first.neck_meters) > 0) defaultComp = 'NECK';
      else if (Number(first.dupatta_meters) > 0) defaultComp = 'DUPATTA';
      else if (Number(first.neck_pcs) > 0) defaultComp = 'NECK_PCS';
    }
    const allowed = getPermittedIssueDestinations(defaultComp);
    setComponent(defaultComp);
    setFabricType(defaultFabric);
    setDestination(allowed[0] || '');
    setVendorName('');
    setExpectedReturnDate('');
    setIssueDate(todayIso());
    setQuantity('');
    setRemarks('');
    setIdempotencyKey(generateIdempotencyKey());
    setFieldErrors({});
    setSubmitError('');
  }, [open, color?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!design || !color) return null;

  const selectedBucket = fabrics.find((f) => f.fabric_type === fabricType) || null;
  const availableQty = (() => {
    if (!selectedBucket) return 0;
    if (component === 'GENERAL') return Number(selectedBucket.general_meters ?? 0);
    if (component === 'NECK') return Number(selectedBucket.neck_meters ?? 0);
    if (component === 'NECK_PCS') return Number(selectedBucket.neck_pcs ?? 0);
    if (component === 'DUPATTA') return Number(selectedBucket.dupatta_meters ?? 0);
    return 0;
  })();

  const isPcs = component === 'NECK_PCS';
  const unitLabel = isPcs ? 'PCS' : 'm';
  const permittedDestinations = getPermittedIssueDestinations(component);

  const remainingGeneral = component === 'GENERAL'
    ? calculateRemainingGeneral(availableQty, quantity)
    : null;

  const handleComponentChange = (nextComp) => {
    setComponent(nextComp);
    const allowed = getPermittedIssueDestinations(nextComp);
    setDestination(allowed[0] || '');
    setQuantity('');
    setFieldErrors({});
    setSubmitError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError('');

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (component === 'GENERAL') {
        const payload = {
          programId: design.program_id,
          programColorId: color.program_color_id,
          fabricType,
          targetComponent: destination,
          allocationDate: issueDate,
          meterQty: quantity,
          remarks,
        };
        const v = validateAllocationInput(payload, { availableGeneralMeters: availableQty });
        if (!v.valid) {
          setFieldErrors(v.errors);
          return;
        }
        const res = await allocationService.allocateMaterial(payload, {
          availableGeneralMeters: availableQty,
          idempotencyKey,
        });
        if (!res.success) {
          setFieldErrors(res.fieldErrors || {});
          setSubmitError(res.error || 'Unable to allocate General fabric.');
          return;
        }
        onSaved?.(
          `Allocated ${Number(res.data?.meter_qty ?? quantity).toFixed(2)} m from GENERAL to ${destination} inside Godown.`
        );
      } else if (component === 'NECK_PCS') {
        const payload = {
          programId: design.program_id,
          programColorId: color.program_color_id,
          fabricType,
          vendorName,
          issueDate,
          expectedReturnDate,
          issuePcs: quantity,
          remarks,
        };
        const v = validateHandworkIssueInput(payload, { availableNeckPcs: availableQty });
        if (!v.valid) {
          setFieldErrors(v.errors);
          return;
        }
        const res = await handworkService.createHandworkIssue(payload, {
          availableNeckPcs: availableQty,
          idempotencyKey,
        });
        if (!res.success) {
          setFieldErrors(res.fieldErrors || {});
          setSubmitError(res.error || 'Unable to send Neck PCS to Handwork.');
          return;
        }
        onSaved?.(
          `Sent ${res.data?.issue_pcs ?? quantity} Neck PCS from Godown to Handwork (${vendorName.trim()}).`
        );
      } else {
        const payload = {
          programId: design.program_id,
          programColorId: color.program_color_id,
          fabricType,
          materialType: component,
          destination,
          issueDate,
          meterQty: quantity,
          remarks,
        };
        const v = validateNeckDupattaIssueInput(payload, { availableMeters: availableQty });
        if (!v.valid) {
          setFieldErrors(v.errors);
          return;
        }
        const res = await neckDupattaService.createIssue(payload, {
          availableMeters: availableQty,
          idempotencyKey,
        });
        if (!res.success) {
          setFieldErrors(res.fieldErrors || {});
          setSubmitError(res.error || 'Unable to issue material.');
          return;
        }
        onSaved?.(
          `Issued ${Number(res.data?.meter_qty ?? quantity).toFixed(2)} m of ${component === 'DUPATTA' ? 'Dupatta' : 'Neck'} to ${destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}.`
        );
      }
      setIdempotencyKey(generateIdempotencyKey());
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  const colorHeading = `${color.color_no ? `#${color.color_no} ` : ''}${color.color_name || '—'}`;
  const qtyError = fieldErrors.meterQty || fieldErrors.issuePcs || '';

  return (
    <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ backgroundColor: '#f5f3ff', color: '#5b21b6', borderBottom: '1px solid #ddd6fe' }}>
          Issue Material
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            {/* Locked Design & Color Context */}
            <Box
              sx={{
                p: 1.5,
                borderRadius: '12px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Design {design.program_code} · {colorHeading}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
                {color.color_pcs !== null && color.color_pcs !== undefined && (
                  <Chip size="small" label={`${color.color_pcs} PCS`} variant="outlined" />
                )}
                {color.size_combination_label && (
                  <Chip size="small" label={`Size: ${color.size_combination_label}`} variant="outlined" />
                )}
                <Chip
                  size="small"
                  color={availableQty > 0 ? 'primary' : 'default'}
                  label={`Available (${component}): ${isPcs ? availableQty : availableQty.toFixed(2)} ${unitLabel}`}
                />
              </Stack>
            </Box>

            {fabrics.length === 0 && (
              <Alert severity="warning" sx={{ fontSize: '0.8125rem' }}>
                No Godown stock bucket is currently available for this Color.
              </Alert>
            )}

            {component === 'NECK_PCS' && (
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Handwork receives <strong>Neck PCS only from Godown</strong> after Embroidery return. Direct Embroidery → Handwork is not allowed.
              </Alert>
            )}

            {submitError && (
              <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="issue-material-fabric"
                  label="Fabric Type"
                  select
                  fullWidth
                  size="small"
                  required
                  value={fabricType}
                  onChange={(e) => {
                    setFabricType(e.target.value);
                    setFieldErrors({});
                  }}
                  error={Boolean(fieldErrors.fabricType)}
                  helperText={fieldErrors.fabricType || ''}
                  disabled={submitting || fabrics.length === 0}
                  sx={FIELD_SX}
                >
                  {fabrics.map((f) => (
                    <MenuItem key={f.key} value={f.fabric_type}>
                      {f.fabric_type}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="issue-material-component"
                  label="Component"
                  select
                  fullWidth
                  size="small"
                  required
                  value={component}
                  onChange={(e) => handleComponentChange(e.target.value)}
                  disabled={submitting}
                  sx={FIELD_SX}
                >
                  <MenuItem value="GENERAL">{componentLabel('GENERAL')}</MenuItem>
                  <MenuItem value="NECK">{componentLabel('NECK')}</MenuItem>
                  <MenuItem value="NECK_PCS">{componentLabel('NECK_PCS')}</MenuItem>
                  <MenuItem value="DUPATTA">{componentLabel('DUPATTA')}</MenuItem>
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="issue-material-destination"
                  label="Destination"
                  select
                  fullWidth
                  size="small"
                  required
                  value={destination}
                  onChange={(e) => {
                    setDestination(e.target.value);
                    setFieldErrors((p) => ({ ...p, destination: '', targetComponent: '' }));
                  }}
                  error={Boolean(fieldErrors.destination || fieldErrors.targetComponent)}
                  helperText={
                    fieldErrors.destination ||
                    fieldErrors.targetComponent ||
                    (component === 'DUPATTA' ? 'Dupatta goes to Embroidery only' : '')
                  }
                  disabled={submitting || permittedDestinations.length <= 1}
                  sx={FIELD_SX}
                >
                  {permittedDestinations.map((d) => (
                    <MenuItem key={d} value={d}>
                      {destinationLabel(d)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 6, sm: 3 }}>
                <TextField
                  id="issue-material-qty"
                  label={`Issue Qty (${unitLabel})`}
                  type="number"
                  fullWidth
                  size="small"
                  required
                  placeholder={isPcs ? 'e.g., 50' : 'e.g., 25'}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value);
                    setFieldErrors((p) => ({ ...p, meterQty: '', issuePcs: '' }));
                  }}
                  error={Boolean(qtyError)}
                  helperText={
                    qtyError ||
                    (remainingGeneral !== null && quantity !== ''
                      ? `Left: ${remainingGeneral.toFixed(2)} m`
                      : `Max: ${isPcs ? availableQty : availableQty.toFixed(2)} ${unitLabel}`)
                  }
                  disabled={submitting || availableQty <= 0}
                  slotProps={{ htmlInput: { min: isPcs ? 1 : 0.001, step: isPcs ? 1 : 'any' } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 6, sm: 3 }}>
                <TextField
                  id="issue-material-date"
                  label="Issue Date"
                  type="date"
                  fullWidth
                  size="small"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                  disabled={submitting}
                  sx={FIELD_SX}
                />
              </Grid>

              {component === 'NECK_PCS' && (
                <>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      id="issue-material-vendor"
                      label="Handwork Vendor Name"
                      fullWidth
                      size="small"
                      required
                      value={vendorName}
                      onChange={(e) => {
                        setVendorName(e.target.value);
                        setFieldErrors((p) => ({ ...p, vendorName: '' }));
                      }}
                      error={Boolean(fieldErrors.vendorName)}
                      helperText={fieldErrors.vendorName || ''}
                      disabled={submitting}
                      sx={FIELD_SX}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      id="issue-material-expected-return"
                      label="Expected Return Date (Optional)"
                      type="date"
                      fullWidth
                      size="small"
                      value={expectedReturnDate}
                      onChange={(e) => setExpectedReturnDate(e.target.value)}
                      error={Boolean(fieldErrors.expectedReturnDate)}
                      helperText={fieldErrors.expectedReturnDate || ''}
                      slotProps={{ inputLabel: { shrink: true } }}
                      disabled={submitting}
                      sx={FIELD_SX}
                    />
                  </Grid>
                </>
              )}

              <Grid size={{ xs: 12 }}>
                <TextField
                  id="issue-material-remarks"
                  label="Remarks (Optional)"
                  fullWidth
                  size="small"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={submitting}
                  sx={FIELD_SX}
                />
              </Grid>
            </Grid>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            startIcon={<OutboundOutlinedIcon fontSize="small" />}
            disabled={submitting || availableQty <= 0}
            aria-busy={submitting}
          >
            {submitting ? 'Saving...' : component === 'GENERAL' ? 'Allocate Fabric' : 'Issue Material'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
