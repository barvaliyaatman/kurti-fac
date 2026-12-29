import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import { ERP_TONES, StatusPill } from '../../components/ErpUi.jsx';
import { formatColorLabel } from '../../services/colorService.js';
import defaultFabricService, {
  SUGGESTED_FABRIC_TYPES,
  validateEditFabricReceiptInput,
} from '../../services/fabricService.js';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

/**
 * Admin-only modal dialog to edit a single Fabric Entry safely via
 * `rpc_edit_fabric_receipt` (atomic append-only reversal + repost).
 */
export default function EditFabricReceiptDialog({
  open,
  receipt = null,
  programs = [],
  allProgramColors = [],
  isIssued = false,
  service = defaultFabricService,
  onClose,
  onSaved,
}) {
  const [supplierName, setSupplierName] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState('');
  const [receiptDate, setReceiptDate] = useState('');
  const [programId, setProgramId] = useState('');
  const [programColorId, setProgramColorId] = useState('');
  const [colorNo, setColorNo] = useState('');
  const [colorName, setColorName] = useState('');
  const [fabricType, setFabricType] = useState('');
  const [rollMeters, setRollMeters] = useState(['']);
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !receipt) return;
    setSupplierName(receipt.supplier_name || '');
    setBillNumber(receipt.bill_number || '');
    setBillDate(receipt.bill_date || receipt.receipt_date || '');
    setReceiptDate(receipt.receipt_date || '');
    setProgramId(receipt.program_id || '');
    setProgramColorId(receipt.program_color_id || '');
    setColorNo(receipt.linked_color_no ?? receipt.color_no ?? '');
    setColorName(receipt.linked_color_name ?? receipt.color_name ?? '');
    setFabricType(receipt.fabric_type || '');
    const initialRolls = Array.isArray(receipt.roll_meters) && receipt.roll_meters.length > 0
      ? receipt.roll_meters.map((m) => String(typeof m === 'object' && m !== null ? m.meter_qty : m))
      : [String(receipt.meter_qty || '')];
    setRollMeters(initialRolls);
    setRemarks(receipt.remarks || '');
    setReason('');
    setFieldErrors({});
    setSubmitError('');
  }, [open, receipt]);

  const designColors = useMemo(() => {
    if (!programId) return [];
    return (allProgramColors || []).filter((c) => c.program_id === programId);
  }, [allProgramColors, programId]);

  const oldTotal = Number(receipt?.meter_qty || 0);
  const newTotal = useMemo(() => {
    return Number(
      rollMeters
        .reduce((sum, raw) => {
          const n = Number(String(raw ?? '').trim());
          return Number.isFinite(n) && n > 0 ? sum + n : sum;
        }, 0)
        .toFixed(3)
    );
  }, [rollMeters]);
  const delta = Number((newTotal - oldTotal).toFixed(3));

  if (!receipt) return null;

  const handleProgramChange = (nextPid) => {
    setProgramId(nextPid);
    setProgramColorId('');
    if (fieldErrors.programColorId) setFieldErrors((p) => ({ ...p, programColorId: '' }));
  };

  const handleColorSelect = (nextCid) => {
    setProgramColorId(nextCid);
    const match = designColors.find((c) => c.id === nextCid);
    if (match) {
      setColorNo(match.color_no || '');
      setColorName(match.color_name || '');
    }
    if (fieldErrors.programColorId) setFieldErrors((p) => ({ ...p, programColorId: '' }));
  };

  const handleRollChange = (idx, value) => {
    setRollMeters((prev) => prev.map((r, i) => (i === idx ? value : r)));
    if (fieldErrors.rollMeters) setFieldErrors((p) => ({ ...p, rollMeters: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || isIssued) return;
    setSubmitError('');

    const payload = {
      receiptId: receipt.id,
      supplierName,
      billNumber,
      billDate,
      receiptDate,
      programId,
      programColorId,
      colorNo,
      colorName,
      fabricType,
      rollMeters,
      remarks,
      reason,
    };

    const validation = validateEditFabricReceiptInput(payload);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await service.editFabricReceipt(payload);
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to update Fabric Entry.');
        return;
      }
      onSaved?.(res.data);
      onClose?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !submitting && onClose?.()} fullWidth maxWidth="md">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle
          sx={{
            backgroundColor: ERP_TONES.blue.bg,
            color: ERP_TONES.blue.text,
            borderBottom: `1px solid ${ERP_TONES.blue.border}`,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
          }}
        >
          <EditOutlinedIcon fontSize="small" />
          Edit Fabric Entry — Bill {receipt.bill_number}
        </DialogTitle>

        <DialogContent>
          <datalist id="edit-fabric-type-suggestions">
            {SUGGESTED_FABRIC_TYPES.map((ft) => (
              <option key={ft} value={ft} />
            ))}
          </datalist>

          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            {isIssued ? (
              <Alert severity="error" role="alert">
                <strong>Edit Blocked — Stock Already Issued:</strong> Neck or Dupatta material has already been issued for this Design / Color / Fabric Type. Editing this entry directly would corrupt issue history. Record any correction via stock adjustment/return workflows instead.
              </Alert>
            ) : (
              <Alert severity="info">
                Edits update only this single entry safely via an atomic append-only <strong>Reversal + Repost</strong> in the stock ledger. Other entries on Bill <strong>{receipt.bill_number}</strong> stay untouched.
              </Alert>
            )}

            {submitError && (
              <Alert severity="error" role="alert">{submitError}</Alert>
            )}

            {/* Bill Header Fields */}
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  label="Supplier Name"
                  size="small"
                  fullWidth
                  required
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  error={Boolean(fieldErrors.supplierName)}
                  helperText={fieldErrors.supplierName || ''}
                  disabled={submitting || isIssued}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  label="Bill Number"
                  size="small"
                  fullWidth
                  required
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  error={Boolean(fieldErrors.billNumber)}
                  helperText={fieldErrors.billNumber || ''}
                  disabled={submitting || isIssued}
                />
              </Grid>
              <Grid size={{ xs: 6, sm: 6, md: 3 }}>
                <TextField
                  label="Bill Date"
                  type="date"
                  size="small"
                  fullWidth
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  error={Boolean(fieldErrors.billDate)}
                  helperText={fieldErrors.billDate || ''}
                  slotProps={{ inputLabel: { shrink: true } }}
                  disabled={submitting || isIssued}
                />
              </Grid>
              <Grid size={{ xs: 6, sm: 6, md: 3 }}>
                <TextField
                  label="Received Date"
                  type="date"
                  size="small"
                  fullWidth
                  required
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  error={Boolean(fieldErrors.receiptDate)}
                  helperText={fieldErrors.receiptDate || ''}
                  slotProps={{ inputLabel: { shrink: true } }}
                  disabled={submitting || isIssued}
                />
              </Grid>
            </Grid>

            {/* Design / Color / Fabric Fields */}
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  label="Design Number"
                  select
                  size="small"
                  fullWidth
                  value={programId}
                  onChange={(e) => handleProgramChange(e.target.value)}
                  disabled={submitting || isIssued}
                >
                  <MenuItem value=""><em>Pending Stock (Unassigned)</em></MenuItem>
                  {programs.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.program_code}{p.party_name ? ` — ${p.party_name}` : ''}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              {programId ? (
                <Grid size={{ xs: 12, sm: 4 }}>
                  <TextField
                    label="Color"
                    select
                    size="small"
                    fullWidth
                    required
                    value={programColorId}
                    onChange={(e) => handleColorSelect(e.target.value)}
                    error={Boolean(fieldErrors.programColorId)}
                    helperText={fieldErrors.programColorId || ''}
                    disabled={submitting || isIssued}
                  >
                    <MenuItem value=""><em>Select Color...</em></MenuItem>
                    {designColors.map((c) => (
                      <MenuItem key={c.id} value={c.id}>{formatColorLabel(c)}</MenuItem>
                    ))}
                  </TextField>
                </Grid>
              ) : (
                <>
                  <Grid size={{ xs: 5, sm: 2 }}>
                    <TextField
                      label="Color No."
                      size="small"
                      fullWidth
                      value={colorNo}
                      onChange={(e) => setColorNo(e.target.value)}
                      disabled={submitting || isIssued}
                    />
                  </Grid>
                  <Grid size={{ xs: 7, sm: 2 }}>
                    <TextField
                      label="Color Name"
                      size="small"
                      fullWidth
                      required
                      value={colorName}
                      onChange={(e) => setColorName(e.target.value)}
                      error={Boolean(fieldErrors.colorName)}
                      helperText={fieldErrors.colorName || ''}
                      disabled={submitting || isIssued}
                    />
                  </Grid>
                </>
              )}

              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  label="Fabric Type"
                  size="small"
                  fullWidth
                  required
                  value={fabricType}
                  onChange={(e) => setFabricType(e.target.value)}
                  error={Boolean(fieldErrors.fabricType)}
                  helperText={fieldErrors.fabricType || ''}
                  slotProps={{ htmlInput: { list: 'edit-fabric-type-suggestions' } }}
                  disabled={submitting || isIssued}
                />
              </Grid>
            </Grid>

            {/* Individual Roll Meters */}
            <Box
              sx={{
                p: 1.75,
                borderRadius: '12px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.25, flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  Individual Roll Meters ({rollMeters.length})
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<AddOutlinedIcon fontSize="small" />}
                  onClick={() => setRollMeters((p) => [...p, ''])}
                  disabled={submitting || isIssued}
                >
                  Add Roll
                </Button>
              </Stack>

              <Grid container spacing={1}>
                {rollMeters.map((val, idx) => (
                  <Grid key={`roll-edit-${idx}`} size={{ xs: 6, sm: 4, md: 3 }}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                      <TextField
                        label={`Roll ${idx + 1} (m)`}
                        type="number"
                        size="small"
                        fullWidth
                        value={val}
                        onChange={(e) => handleRollChange(idx, e.target.value)}
                        slotProps={{ htmlInput: { min: 0.001, step: 'any' } }}
                        disabled={submitting || isIssued}
                      />
                      {rollMeters.length > 1 && (
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={`Remove Roll ${idx + 1}`}
                          onClick={() => setRollMeters((p) => p.filter((_, i) => i !== idx))}
                          disabled={submitting || isIssued}
                        >
                          <DeleteOutlineOutlinedIcon fontSize="small" />
                        </IconButton>
                      )}
                    </Stack>
                  </Grid>
                ))}
              </Grid>

              {fieldErrors.rollMeters && (
                <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 1 }}>
                  {fieldErrors.rollMeters}
                </Typography>
              )}
            </Box>

            {/* Old vs Updated Totals Comparison */}
            <Grid container spacing={1.25}>
              <Grid size={{ xs: 4 }}>
                <Box sx={{ p: 1.25, borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600 }}>Old Total</Typography>
                  <Typography variant="body1" sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{formatMeters(oldTotal)}</Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 4 }}>
                <Box sx={{ p: 1.25, borderRadius: '10px', backgroundColor: ERP_TONES.blue.bg, border: `1px solid ${ERP_TONES.blue.border}` }}>
                  <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, color: ERP_TONES.blue.text }}>Updated Total</Typography>
                  <Typography variant="body1" sx={{ fontWeight: 800, color: ERP_TONES.blue.value, fontVariantNumeric: 'tabular-nums' }}>{formatMeters(newTotal)}</Typography>
                </Box>
              </Grid>
              <Grid size={{ xs: 4 }}>
                <Box
                  sx={{
                    p: 1.25,
                    borderRadius: '10px',
                    backgroundColor: delta === 0 ? '#f8fafc' : delta > 0 ? ERP_TONES.green.bg : ERP_TONES.amber.bg,
                    border: `1px solid ${delta === 0 ? '#e2e8f0' : delta > 0 ? ERP_TONES.green.border : ERP_TONES.amber.border}`,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                  }}
                >
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600 }}>Difference</Typography>
                  <StatusPill
                    label={`${delta > 0 ? '+' : ''}${formatMeters(delta)}`}
                    tone={delta === 0 ? 'neutral' : delta > 0 ? 'green' : 'amber'}
                  />
                </Box>
              </Grid>
            </Grid>

            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="Remarks (Optional)"
                  size="small"
                  fullWidth
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={submitting || isIssued}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="Reason for Edit (Optional)"
                  size="small"
                  fullWidth
                  placeholder="e.g., Corrected Roll 2 meter reading"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={submitting || isIssued}
                />
              </Grid>
            </Grid>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button
            type="submit"
            variant="contained"
            startIcon={<SaveOutlinedIcon fontSize="small" />}
            disabled={submitting || isIssued}
          >
            {submitting ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
