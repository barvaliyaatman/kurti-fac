import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import CheckBoxOutlinedIcon from '@mui/icons-material/CheckBoxOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import {
  ERP_TONES,
  GroupedSheet,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService, {
  validateCombinedIssueSelection,
} from '../../services/neckDupattaService.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * Responsive Design Issue Modal / Dialog (no inline accordion):
 *  - Nearly full-screen on Android mobile (calc(100dvh - 16px)), centered modal on desktop.
 *  - Internal vertically scrollable body with sticky header & bottom action bar.
 *  - Step 1: Select Colors (+ Select All Available), choose Neck / Dupatta / Neck + Dupatta,
 *            common or per-Color meters, Neck dest (Embroidery/Khatli), Dupatta (Embroidery only).
 *  - Step 2: Review summary & Total meters before Confirm & Issue.
 *  - Closing/canceling discards unsaved form state safely without altering stock or DB.
 */
export default function DesignIssueDialog({
  open,
  design,
  isAdmin = false,
  preselectedColorId = '',
  preselectedMode = 'NECK',
  neckDupattaService = defaultNeckDupattaService,
  onClose,
  onIssued,
}) {
  const [step, setStep] = useState('SELECT'); // 'SELECT' | 'REVIEW'
  const [selectedColorIds, setSelectedColorIds] = useState([]);
  const [issueMode, setIssueMode] = useState('NECK'); // 'NECK' | 'DUPATTA' | 'BOTH'
  const [quantityMode, setQuantityMode] = useState('COMMON'); // 'COMMON' | 'INDIVIDUAL'
  const [commonNeckQty, setCommonNeckQty] = useState('');
  const [commonDupattaQty, setCommonDupattaQty] = useState('');
  const [individualNeckMeters, setIndividualNeckMeters] = useState({});
  const [individualDupattaMeters, setIndividualDupattaMeters] = useState({});
  const [neckDestination, setNeckDestination] = useState('EMBROIDERY');
  const [issueDate, setIssueDate] = useState(todayIso);
  const [remarks, setRemarks] = useState('');

  const [formErrors, setFormErrors] = useState({});
  const [colorErrors, setColorErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Stable per-(design, color, component, dest) idempotency keys across retries
  const keysRef = useRef(new Map());

  const getKey = (designId, colorId, component, dest) => {
    const mapKey = `${designId}::${colorId}::${component}::${dest}`;
    if (!keysRef.current.has(mapKey)) {
      keysRef.current.set(mapKey, generateIdempotencyKey());
    }
    return { mapKey, key: keysRef.current.get(mapKey) };
  };

  useEffect(() => {
    if (!open || !design) return;
    setStep('SELECT');
    const validPreselect = preselectedColorId && design.colors.some((c) => c.program_color_id === preselectedColorId && c.available);
    setSelectedColorIds(validPreselect ? [preselectedColorId] : []);
    setIssueMode(preselectedMode === 'DUPATTA' || preselectedMode === 'BOTH' ? preselectedMode : 'NECK');
    setQuantityMode('COMMON');
    setCommonNeckQty('');
    setCommonDupattaQty('');
    setIndividualNeckMeters({});
    setIndividualDupattaMeters({});
    setNeckDestination('EMBROIDERY');
    setIssueDate(todayIso());
    setRemarks('');
    setFormErrors({});
    setColorErrors({});
    setSubmitError('');
  }, [open, design?.program_id, preselectedColorId, preselectedMode]);

  const includeNeck = issueMode === 'NECK' || issueMode === 'BOTH';
  const includeDupatta = issueMode === 'DUPATTA' || issueMode === 'BOTH';

  const availColorIds = useMemo(
    () => (design ? design.colors.filter((c) => c.available).map((c) => c.program_color_id) : []),
    [design]
  );

  const allSelected = availColorIds.length > 0 && availColorIds.every((id) => selectedColorIds.includes(id));

  const live = useMemo(() => {
    if (!design || selectedColorIds.length === 0) {
      return { valid: false, formErrors: {}, colorErrors: {}, items: [], perColor: [], neckTotalMeters: 0, dupattaTotalMeters: 0, totalMeters: 0 };
    }
    return validateCombinedIssueSelection({
      design,
      selectedColorIds,
      issueMode,
      quantityMode,
      commonNeckQty,
      commonDupattaQty,
      individualNeckMeters,
      individualDupattaMeters,
      neckDestination,
      issueDate,
      remarks,
    });
  }, [
    design,
    selectedColorIds,
    issueMode,
    quantityMode,
    commonNeckQty,
    commonDupattaQty,
    individualNeckMeters,
    individualDupattaMeters,
    neckDestination,
    issueDate,
    remarks,
  ]);

  if (!design) return null;

  const clearErrors = () => {
    setFormErrors({});
    setColorErrors({});
    setSubmitError('');
  };

  const handleClose = () => {
    if (submitting) return;
    onClose?.();
  };

  const handleToggleColor = (color) => {
    if (!isAdmin || !color.available) return;
    setSelectedColorIds((prev) =>
      prev.includes(color.program_color_id)
        ? prev.filter((id) => id !== color.program_color_id)
        : [...prev, color.program_color_id]
    );
    clearErrors();
  };

  const handleSelectAll = () => {
    if (!isAdmin) return;
    setSelectedColorIds(allSelected ? [] : availColorIds);
    clearErrors();
  };

  const handleReview = () => {
    const check = validateCombinedIssueSelection({
      design,
      selectedColorIds,
      issueMode,
      quantityMode,
      commonNeckQty,
      commonDupattaQty,
      individualNeckMeters,
      individualDupattaMeters,
      neckDestination,
      issueDate,
      remarks,
    });
    if (!check.valid) {
      setFormErrors(check.formErrors);
      setColorErrors(check.colorErrors);
      return;
    }
    clearErrors();
    setStep('REVIEW');
  };

  const handleConfirm = async () => {
    if (!isAdmin || submitting) return;
    const check = validateCombinedIssueSelection({
      design,
      selectedColorIds,
      issueMode,
      quantityMode,
      commonNeckQty,
      commonDupattaQty,
      individualNeckMeters,
      individualDupattaMeters,
      neckDestination,
      issueDate,
      remarks,
    });
    if (!check.valid) {
      setFormErrors(check.formErrors);
      setColorErrors(check.colorErrors);
      setStep('SELECT');
      return;
    }

    setSubmitting(true);
    setSubmitError('');

    const succeeded = [];
    const failed = [];

    try {
      for (const item of check.items) {
        const { mapKey, key } = getKey(
          design.program_id,
          item.color.program_color_id,
          item.component,
          item.payload.destination
        );
        // Note: availableMeters check inside RPC uses live balance atomically per transaction.
        const res = await neckDupattaService.createIssue(item.payload, {
          availableMeters: item.color.available_meters,
          idempotencyKey: key,
        });
        if (res.success) {
          succeeded.push({ color: item.color, component: item.component, qty: item.payload.meterQty, data: res.data });
          keysRef.current.delete(mapKey);
        } else {
          failed.push({
            color: item.color,
            component: item.component,
            error: friendlyErrorMessage(res.error, 'Could not issue this entry.'),
          });
        }
      }

      if (succeeded.length > 0 && failed.length === 0) {
        const total = succeeded.reduce((s, x) => s + x.qty, 0);
        const modeLabel = issueMode === 'BOTH' ? 'Neck + Dupatta' : issueMode === 'DUPATTA' ? 'Dupatta' : 'Neck';
        onIssued?.({
          successMsg: `Issued ${modeLabel} for Design ${design.program_code} (${design.main_fabric_type}) across ${check.perColor.length} ${check.perColor.length === 1 ? 'Color' : 'Colors'}. Total: ${formatMeters(total)}.`,
          warningMsg: '',
          lastData: succeeded[succeeded.length - 1]?.data,
        });
        onClose?.();
      } else if (succeeded.length > 0 && failed.length > 0) {
        const totalOk = succeeded.reduce((s, x) => s + x.qty, 0);
        onIssued?.({
          successMsg: `Issued ${succeeded.length} ${succeeded.length === 1 ? 'entry' : 'entries'} (${formatMeters(totalOk)}) for Design ${design.program_code}.`,
          warningMsg: `Could not issue ${failed.length} ${failed.length === 1 ? 'entry' : 'entries'}: ${failed.map((f) => `${f.color.color_name} ${f.component} (${f.error})`).join('; ')}.`,
          lastData: succeeded[succeeded.length - 1]?.data,
        });
        onClose?.();
      } else {
        setSubmitError(
          failed.map((f) => `${f.color.color_name} ${f.component}: ${f.error}`).join(' · ') || 'Unable to issue material.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const neckDestLabel = neckDestination === 'KHATLI' ? 'Khatli' : 'Embroidery';
  const modeLabel = issueMode === 'BOTH' ? 'Neck + Dupatta' : issueMode === 'DUPATTA' ? 'Dupatta only' : 'Neck only';

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            m: { xs: 1, sm: 2.5 },
            width: { xs: 'calc(100% - 16px)', sm: '100%' },
            height: { xs: 'calc(100dvh - 16px)', sm: 'auto' },
            maxHeight: { xs: 'calc(100dvh - 16px)', sm: 'calc(100dvh - 48px)' },
            borderRadius: { xs: '18px', sm: '18px' },
          },
        },
      }}
    >
      {/* Fixed Header */}
      <DialogTitle
        sx={{
          px: { xs: 1.75, sm: 2.25 },
          py: 1.5,
          background: 'linear-gradient(135deg, #eef2ff 0%, #f0fdfa 100%)',
          borderBottom: '1px solid #dbeafe',
        }}
      >
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h4" component="div" sx={{ fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
              {step === 'REVIEW' ? `Review Issue — Design ${design.program_code}` : `Design ${design.program_code}`}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
              {design.party_name || 'No Party'} · Main Fabric Type: <strong>{design.main_fabric_type}</strong>
            </Typography>
          </Box>
          <IconButton
            size="small"
            aria-label="Close issue dialog"
            onClick={handleClose}
            disabled={submitting}
            sx={{ mt: -0.25 }}
          >
            <CloseOutlinedIcon fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>

      {/* Scrollable Body */}
      <DialogContent sx={{ px: { xs: 1.5, sm: 2.25 }, py: 1.75 }}>
        {step === 'SELECT' ? (
          <Stack spacing={2}>
            {!isAdmin && (
              <Alert severity="info">
                Read-only view of available stock for Design {design.program_code}. Only Admin can issue material.
              </Alert>
            )}

            {(formErrors.selection || formErrors.design) && (
              <Alert severity="error">{formErrors.selection || formErrors.design}</Alert>
            )}

            {/* 1. Colors Selection */}
            <Box>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.85, flexWrap: 'wrap', gap: 0.75 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Colors ({design.colors.length})
                  </Typography>
                  {isAdmin && selectedColorIds.length > 0 && (
                    <StatusPill label={`${selectedColorIds.length} selected`} tone="blue" />
                  )}
                </Stack>
                {isAdmin && availColorIds.length > 0 && (
                  <Button
                    size="small"
                    variant="outlined"
                    color="primary"
                    startIcon={<CheckBoxOutlinedIcon sx={{ fontSize: 15 }} />}
                    onClick={handleSelectAll}
                    sx={{ minHeight: 30 }}
                  >
                    {allSelected ? 'Clear All' : `Select All (${availColorIds.length})`}
                  </Button>
                )}
              </Stack>

              <GroupedSheet>
                {design.colors.map((c, idx) => {
                  const isChecked = selectedColorIds.includes(c.program_color_id);
                  const rowErr = colorErrors[c.program_color_id] || (selectedColorIds.length > 0 && isChecked ? live.colorErrors[c.program_color_id] : '') || '';
                  const showRowError = Boolean(rowErr && (colorErrors[c.program_color_id] || (quantityMode === 'COMMON' ? (commonNeckQty !== '' || commonDupattaQty !== '') : false)));

                  return (
                    <Box
                      key={c.program_color_id}
                      sx={{
                        borderBottom: idx < design.colors.length - 1 ? '1px solid #eceef2' : 'none',
                        backgroundColor: isChecked ? '#eef2ff' : c.available ? '#ffffff' : '#fafbfc',
                        opacity: c.available ? 1 : 0.65,
                      }}
                    >
                      <Box
                        onClick={() => isAdmin && c.available && handleToggleColor(c)}
                        sx={{
                          px: { xs: 1, sm: 1.5 },
                          py: 1,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.75,
                          cursor: isAdmin && c.available ? 'pointer' : 'default',
                        }}
                      >
                        {isAdmin && (
                          <Checkbox
                            size="medium"
                            checked={isChecked}
                            disabled={!c.available}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleToggleColor(c);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            slotProps={{ input: { 'aria-label': `Select ${formatColorText(c)}` } }}
                            sx={{ p: 0.5 }}
                          />
                        )}

                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: c.available ? '#0f172a' : '#64748b' }}>
                              {formatColorText(c)}
                            </Typography>
                            <StatusPill
                              label={c.available ? 'Available' : 'Unavailable'}
                              tone={c.available ? 'green' : 'neutral'}
                              variant={c.available ? 'soft' : 'outlined'}
                            />
                          </Stack>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2, fontSize: '0.68rem', fontVariantNumeric: 'tabular-nums' }}>
                            Neck issued: {formatMeters(c.neck_issued_meters)} · Dupatta issued: {formatMeters(c.dupatta_issued_meters)}
                          </Typography>
                        </Box>

                        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 800, color: c.available ? ERP_TONES.green.value : '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
                            {formatMeters(c.available_meters)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.63rem' }}>
                            {c.available ? 'Main Stock' : 'No Stock'}
                          </Typography>
                        </Box>
                      </Box>

                      {/* Individual meter inputs inside this Color row */}
                      {isAdmin && isChecked && quantityMode === 'INDIVIDUAL' && (
                        <Box sx={{ px: { xs: 1.5, sm: 2 }, pb: 1.25, pt: 0.25 }} onClick={(e) => e.stopPropagation()}>
                          <Grid container spacing={1}>
                            {includeNeck && (
                              <Grid size={{ xs: includeDupatta ? 6 : 12 }}>
                                <TextField
                                  label="Neck (m)"
                                  type="number"
                                  size="small"
                                  fullWidth
                                  placeholder={`Max ${c.available_meters.toFixed(2)}`}
                                  value={individualNeckMeters[c.program_color_id] ?? ''}
                                  onChange={(e) => {
                                    setIndividualNeckMeters((p) => ({ ...p, [c.program_color_id]: e.target.value }));
                                    clearErrors();
                                  }}
                                  error={Boolean(rowErr)}
                                  slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                                />
                              </Grid>
                            )}
                            {includeDupatta && (
                              <Grid size={{ xs: includeNeck ? 6 : 12 }}>
                                <TextField
                                  label="Dupatta (m)"
                                  type="number"
                                  size="small"
                                  fullWidth
                                  placeholder={`Max ${c.available_meters.toFixed(2)}`}
                                  value={individualDupattaMeters[c.program_color_id] ?? ''}
                                  onChange={(e) => {
                                    setIndividualDupattaMeters((p) => ({ ...p, [c.program_color_id]: e.target.value }));
                                    clearErrors();
                                  }}
                                  error={Boolean(rowErr)}
                                  slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                                />
                              </Grid>
                            )}
                          </Grid>
                          {rowErr && (
                            <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.4, fontWeight: 600 }}>
                              {rowErr}
                            </Typography>
                          )}
                        </Box>
                      )}

                      {isAdmin && isChecked && quantityMode === 'COMMON' && showRowError && (
                        <Box sx={{ px: { xs: 1.5, sm: 2 }, pb: 0.85 }}>
                          <Typography variant="caption" color="error.main" sx={{ fontWeight: 600 }}>
                            {rowErr}
                          </Typography>
                        </Box>
                      )}
                    </Box>
                  );
                })}
              </GroupedSheet>
            </Box>

            {/* 2. Issue Mode, Destinations & Meters */}
            {isAdmin && (
              <Stack spacing={1.5}>
                <Box>
                  <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', mb: 0.75 }}>
                    Issue Type
                  </Typography>
                  <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    value={issueMode}
                    onChange={(_e, next) => {
                      if (!next) return;
                      setIssueMode(next);
                      clearErrors();
                    }}
                    aria-label="Issue component mode"
                  >
                    <ToggleButton value="NECK" sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.78rem', py: 0.75 }}>
                      Neck only
                    </ToggleButton>
                    <ToggleButton value="DUPATTA" sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.78rem', py: 0.75 }}>
                      Dupatta only
                    </ToggleButton>
                    <ToggleButton value="BOTH" sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.78rem', py: 0.75 }}>
                      Neck + Dupatta
                    </ToggleButton>
                  </ToggleButtonGroup>
                </Box>

                {selectedColorIds.length > 1 && (
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography variant="caption" sx={{ fontWeight: 600, color: '#475569' }}>
                      Meter Entry Mode
                    </Typography>
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      value={quantityMode}
                      onChange={(_e, next) => {
                        if (!next) return;
                        setQuantityMode(next);
                        clearErrors();
                      }}
                    >
                      <ToggleButton value="COMMON" sx={{ px: 1.25, py: 0.35, textTransform: 'none', fontSize: '0.73rem', fontWeight: 600 }}>
                        Same for all
                      </ToggleButton>
                      <ToggleButton value="INDIVIDUAL" sx={{ px: 1.25, py: 0.35, textTransform: 'none', fontSize: '0.73rem', fontWeight: 600 }}>
                        Per color
                      </ToggleButton>
                    </ToggleButtonGroup>
                  </Stack>
                )}

                <Grid container spacing={1.25}>
                  {includeNeck && (
                    <Grid size={{ xs: includeDupatta ? 6 : 12, sm: 6 }}>
                      <TextField
                        label="Neck Destination"
                        select
                        size="small"
                        fullWidth
                        value={neckDestination}
                        onChange={(e) => setNeckDestination(e.target.value)}
                      >
                        <MenuItem value="EMBROIDERY">Embroidery</MenuItem>
                        <MenuItem value="KHATLI">Khatli</MenuItem>
                      </TextField>
                    </Grid>
                  )}

                  {includeDupatta && (
                    <Grid size={{ xs: includeNeck ? 6 : 12, sm: 6 }}>
                      <TextField
                        label="Dupatta Destination"
                        size="small"
                        fullWidth
                        value="Embroidery"
                        slotProps={{ input: { readOnly: true } }}
                        helperText="Embroidery only"
                      />
                    </Grid>
                  )}

                  {quantityMode === 'COMMON' && includeNeck && (
                    <Grid size={{ xs: includeDupatta ? 6 : 12, sm: 6 }}>
                      <TextField
                        label={selectedColorIds.length > 1 ? 'Neck Meters / Color' : 'Neck Meters'}
                        type="number"
                        size="small"
                        fullWidth
                        required
                        placeholder="e.g., 20"
                        value={commonNeckQty}
                        onChange={(e) => {
                          setCommonNeckQty(e.target.value);
                          clearErrors();
                        }}
                        error={Boolean(formErrors.commonNeckQty)}
                        helperText={formErrors.commonNeckQty || ''}
                        slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                      />
                    </Grid>
                  )}

                  {quantityMode === 'COMMON' && includeDupatta && (
                    <Grid size={{ xs: includeNeck ? 6 : 12, sm: 6 }}>
                      <TextField
                        label={selectedColorIds.length > 1 ? 'Dupatta Meters / Color' : 'Dupatta Meters'}
                        type="number"
                        size="small"
                        fullWidth
                        required
                        placeholder="e.g., 20"
                        value={commonDupattaQty}
                        onChange={(e) => {
                          setCommonDupattaQty(e.target.value);
                          clearErrors();
                        }}
                        error={Boolean(formErrors.commonDupattaQty)}
                        helperText={formErrors.commonDupattaQty || ''}
                        slotProps={{ htmlInput: { min: 0.001, step: 'any', inputMode: 'decimal' } }}
                      />
                    </Grid>
                  )}

                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Issue Date"
                      type="date"
                      size="small"
                      fullWidth
                      required
                      value={issueDate}
                      onChange={(e) => {
                        setIssueDate(e.target.value);
                        clearErrors();
                      }}
                      error={Boolean(formErrors.issueDate)}
                      helperText={formErrors.issueDate || ''}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Remarks (Optional)"
                      size="small"
                      fullWidth
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                    />
                  </Grid>
                </Grid>

                {issueMode === 'BOTH' && (
                  <Alert severity="info" sx={{ fontSize: '0.73rem' }}>
                    Both Neck and Dupatta draw from each Color&apos;s Main Fabric stock. Combined meters per Color cannot exceed its available stock.
                  </Alert>
                )}
              </Stack>
            )}
          </Stack>
        ) : (
          /* STEP 2: REVIEW SUMMARY BEFORE SUBMISSION */
          <Stack spacing={1.75}>
            {submitError && (
              <Alert severity="error" role="alert">
                {submitError}
              </Alert>
            )}

            <Box sx={{ p: 1.35, borderRadius: '12px', backgroundColor: '#f8f9fb', border: '1px solid #e6e8ec' }}>
              <Grid container spacing={1}>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Issue Type</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{modeLabel}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Issue Date</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatDisplayDate(issueDate)}</Typography>
                </Grid>
                {includeNeck && (
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="caption" color="text.secondary">Neck → Destination</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{neckDestLabel}</Typography>
                  </Grid>
                )}
                {includeDupatta && (
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="caption" color="text.secondary">Dupatta → Destination</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>Embroidery</Typography>
                  </Grid>
                )}
              </Grid>
            </Box>

            <Box>
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'block', mb: 0.7 }}>
                Selected Colors ({live.perColor.length})
              </Typography>
              <GroupedSheet>
                {live.perColor.map((row, idx) => (
                  <Stack
                    key={row.color.program_color_id}
                    direction="row"
                    sx={{
                      px: 1.35,
                      py: 1,
                      borderBottom: idx < live.perColor.length - 1 ? '1px solid #eceef2' : 'none',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1,
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {formatColorText(row.color)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {includeNeck && `Neck ${formatMeters(row.neckMeters)}`}
                        {includeNeck && includeDupatta && ' + '}
                        {includeDupatta && `Dupatta ${formatMeters(row.dupattaMeters)}`}
                        {` · ${formatMeters(row.remainingMeters)} left`}
                      </Typography>
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.blue.value, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {formatMeters(row.combinedMeters)}
                    </Typography>
                  </Stack>
                ))}
              </GroupedSheet>
            </Box>

            <Divider />

            <Stack spacing={0.5}>
              {includeNeck && includeDupatta && (
                <>
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                    <Typography variant="caption" color="text.secondary">Total Neck</Typography>
                    <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatMeters(live.neckTotalMeters)}</Typography>
                  </Stack>
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                    <Typography variant="caption" color="text.secondary">Total Dupatta</Typography>
                    <Typography variant="caption" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{formatMeters(live.dupattaTotalMeters)}</Typography>
                  </Stack>
                </>
              )}
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>Total Issue Quantity</Typography>
                <Typography variant="h3" sx={{ fontWeight: 800, color: '#1e40af', fontVariantNumeric: 'tabular-nums' }}>
                  {formatMeters(live.totalMeters)}
                </Typography>
              </Stack>
            </Stack>

            {remarks.trim() && (
              <Typography variant="caption" color="text.secondary">
                Remarks: {remarks.trim()}
              </Typography>
            )}
          </Stack>
        )}
      </DialogContent>

      {/* Fixed Footer */}
      <DialogActions sx={{ px: { xs: 1.5, sm: 2.25 }, py: 1.25, justifyContent: 'space-between' }}>
        {step === 'SELECT' ? (
          <>
            <Box sx={{ minWidth: 0 }}>
              {isAdmin && selectedColorIds.length > 0 ? (
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155', fontVariantNumeric: 'tabular-nums', display: 'block', lineHeight: 1.2 }}>
                  {selectedColorIds.length} {selectedColorIds.length === 1 ? 'color' : 'colors'}
                  {live.valid ? ` · ${formatMeters(live.totalMeters)}` : ''}
                </Typography>
              ) : (
                <Typography variant="caption" color="text.secondary">
                  {isAdmin ? 'Select colors to continue' : 'Read-only view'}
                </Typography>
              )}
            </Box>

            <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }}>
              <Button color="inherit" onClick={handleClose} disabled={submitting}>
                {isAdmin ? 'Cancel' : 'Close'}
              </Button>
              {isAdmin && (
                <Button
                  variant="contained"
                  startIcon={<OutboundOutlinedIcon fontSize="small" />}
                  onClick={handleReview}
                  disabled={selectedColorIds.length === 0 || submitting}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Review &amp; Issue
                </Button>
              )}
            </Stack>
          </>
        ) : (
          <>
            <Button
              color="inherit"
              startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
              onClick={() => setStep('SELECT')}
              disabled={submitting}
            >
              Back
            </Button>
            <Button
              variant="contained"
              startIcon={<OutboundOutlinedIcon fontSize="small" />}
              onClick={handleConfirm}
              disabled={submitting || live.items.length === 0}
              sx={{ whiteSpace: 'nowrap' }}
            >
              {submitting ? 'Issuing...' : `Confirm & Issue (${formatMeters(live.totalMeters)})`}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
