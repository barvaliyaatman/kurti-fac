import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import NavigateNextOutlinedIcon from '@mui/icons-material/NavigateNextOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import {
  ERP_TONES,
  LoadingState,
  PageHeader,
  SectionCard,
  StatusPill,
} from '../../components/ErpUi.jsx';
import defaultProgramService, {
  PROGRAM_STATUS_OPTIONS,
  computeDerivedTotalPcs,
  resolveNextAvailableDesignNumber,
  validateDesignStep1Input,
  validateDesignStep2Colors,
} from '../../services/programService.js';
import defaultSizeCombinationService from '../../services/sizeCombinationService.js';
import SizeCombinationDialog from '../settings/SizeCombinationDialog.jsx';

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
    padding: '9px 12px',
  },
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

let tempColorKey = 0;
function createEmptyColor() {
  tempColorKey += 1;
  return {
    tempKey: `c-new-${tempColorKey}`,
    id: null,
    colorNo: '',
    colorName: '',
    colorPcs: '',
    sizeCombinationId: '',
    remarks: '',
  };
}

/**
 * Two-step Design-Based Program Form (ADMIN only):
 *   Step 1: Basic Details (Design Number, Party Name, Design Date,
 *           Length Type [Long/Short], optional Remarks). NO Total PCS input.
 *   Step 2: Compact Color rows with Color No. (optional), Color Name, PCS,
 *           and reusable Size Combination selector (plus quick-create dialog).
 *           Total PCS is automatically calculated as the sum of Color PCS.
 *           NO individual size-wise PCS entry or auto-distribution.
 */
export default function ProgramForm({
  role = 'ADMIN',
  programId = null,
  onCancel,
  onSuccess,
  service = defaultProgramService,
  sizeCombinationService = defaultSizeCombinationService,
}) {
  const isAdmin = role === 'ADMIN';
  const isEdit = Boolean(programId);

  const [activeStep, setActiveStep] = useState(0);
  const [savedProgram, setSavedProgram] = useState(null);
  const [existingPrograms, setExistingPrograms] = useState([]);

  // Step 1 fields (Total PCS intentionally removed — derived from Step 2 Colors)
  const [programCode, setProgramCode] = useState('');
  const [partyName, setPartyName] = useState('');
  const [programDate, setProgramDate] = useState(todayIso);
  const [lengthType, setLengthType] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState('ACTIVE');

  // Step 2 fields
  const [colors, setColors] = useState(() => [createEmptyColor()]);
  const [colorErrors, setColorErrors] = useState([]);
  const [step2Error, setStep2Error] = useState('');

  // Reusable Size Combinations
  const [sizeCombinations, setSizeCombinations] = useState([]);
  const [comboNotice, setComboNotice] = useState('');
  const [comboDialogOpen, setComboDialogOpen] = useState(false);
  const [comboTargetIdx, setComboTargetIdx] = useState(null);

  const [loading, setLoading] = useState(isEdit);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [schemaNotice, setSchemaNotice] = useState('');
  const [createdNotice, setCreatedNotice] = useState('');

  const loadSizeCombinations = useCallback(async () => {
    const res = await sizeCombinationService.listSizeCombinations({ includeInactive: true });
    if (res.error) {
      setSizeCombinations([]);
      setComboNotice(res.error.message || '');
    } else {
      setSizeCombinations(res.data || []);
      setComboNotice('');
    }
  }, [sizeCombinationService]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let mounted = true;

    async function load() {
      const [listRes] = await Promise.all([
        service.listPrograms(),
        loadSizeCombinations(),
      ]);
      if (mounted && !listRes.error) {
        setExistingPrograms(listRes.data || []);
      }

      if (!programId) {
        if (mounted) setLoading(false);
        return;
      }

      setLoading(true);
      const [res, colRes] = await Promise.all([
        service.getProgramById(programId),
        service.getProgramColorsWithSizes(programId),
      ]);
      if (!mounted) return;
      if (res.error || !res.data) {
        setError(res.error?.message || 'Design not found.');
      } else {
        setSavedProgram(res.data);
        setProgramCode(res.data.program_code || '');
        setPartyName(res.data.party_name || '');
        setProgramDate(res.data.program_date || todayIso());
        setLengthType(res.data.length_type || '');
        setNotes(res.data.notes || '');
        setStatus(res.data.status || 'ACTIVE');
      }

      if (colRes?.featureUnavailable && colRes?.notice) {
        setSchemaNotice(colRes.notice);
      } else if (!colRes?.error && Array.isArray(colRes?.data) && colRes.data.length > 0) {
        setColors(
          colRes.data.map((c, idx) => ({
            tempKey: c.id || `c-existing-${idx}`,
            id: c.id || null,
            colorNo: c.color_no || '',
            colorName: c.color_name || '',
            colorPcs: c.color_pcs !== null && c.color_pcs !== undefined ? String(c.color_pcs) : '',
            sizeCombinationId: c.size_combination_id || '',
            remarks: c.remarks || '',
          }))
        );
      }
      setLoading(false);
    }

    load();
    return () => { mounted = false; };
  }, [isAdmin, programId, service, loadSizeCombinations]);

  const targetDesignId = savedProgram?.id || programId;
  const suffixPreview = useMemo(
    () => (targetDesignId ? null : resolveNextAvailableDesignNumber(programCode, existingPrograms)),
    [targetDesignId, programCode, existingPrograms]
  );

  const derivedTotalPcs = useMemo(() => computeDerivedTotalPcs(colors), [colors]);

  const activeCombinations = useMemo(
    () => sizeCombinations.filter((sc) => sc.is_active),
    [sizeCombinations]
  );

  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only an active Admin can create or edit Designs.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const clearStep1Err = (field) => {
    if (fieldErrors[field]) setFieldErrors((p) => ({ ...p, [field]: '' }));
    if (error) setError('');
  };

  const handleStep1Submit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setError('');

    const payload = {
      programCode,
      partyName,
      programDate,
      lengthType,
      notes,
      status,
    };

    const validation = validateDesignStep1Input(payload, {
      existingPrograms,
      excludeProgramId: targetDesignId,
      allowAutoSuffix: !targetDesignId,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = targetDesignId
        ? await service.updateDesignProgram(targetDesignId, payload, { existingPrograms })
        : await service.createDesignProgram(payload, { existingPrograms });

      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setError(res.error || 'Unable to save Design details.');
        return;
      }

      const isCreate = !targetDesignId;
      const requestedCode = programCode.trim();
      const finalCode = res.data?.program_code || requestedCode;
      setSavedProgram(res.data);
      if (finalCode) {
        setProgramCode(finalCode);
      }
      if (isCreate) {
        const wasAutoSuffixed = finalCode.toLowerCase() !== requestedCode.toLowerCase();
        setCreatedNotice(
          wasAutoSuffixed
            ? `Design "${requestedCode}" already existed, so this new Design was saved as "${finalCode}". Existing records were not modified.`
            : `Design "${finalCode}" created successfully.`
        );
      } else {
        setCreatedNotice('');
      }
      setActiveStep(1);
    } finally {
      setSubmitting(false);
    }
  };

  const updateColorField = (idx, field, value) => {
    setColors((prev) => prev.map((c, i) => (i === idx ? { ...c, [field]: value } : c)));
    if (colorErrors[idx]?.[field]) {
      setColorErrors((prev) => prev.map((e, i) => (i === idx ? { ...e, [field]: '' } : e)));
    }
    if (step2Error) setStep2Error('');
  };

  const handleRemoveColor = (idx) => {
    if (colors.length <= 1 || colors[idx].id) return;
    setColors((prev) => prev.filter((_, i) => i !== idx));
    setColorErrors((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleOpenQuickCombo = (idx) => {
    setComboTargetIdx(idx);
    setComboDialogOpen(true);
  };

  const handleComboCreated = (savedCombo) => {
    if (!savedCombo?.id) return;
    setSizeCombinations((prev) => {
      if (prev.some((c) => c.id === savedCombo.id)) return prev;
      return [...prev, savedCombo];
    });
    setComboNotice('');
    if (comboTargetIdx !== null && comboTargetIdx >= 0) {
      updateColorField(comboTargetIdx, 'sizeCombinationId', savedCombo.id);
    }
    setComboTargetIdx(null);
  };

  const handleStep2Submit = async (event) => {
    event.preventDefault();
    if (submitting || !targetDesignId) return;
    setStep2Error('');

    const validation = validateDesignStep2Colors(colors);
    if (!validation.valid) {
      setColorErrors(validation.colorErrors);
      setStep2Error(validation.formError);
      return;
    }

    setColorErrors([]);
    setSubmitting(true);
    try {
      const res = await service.saveProgramColorsAndSizes(targetDesignId, colors);
      if (!res.success) {
        setColorErrors(res.colorErrors || []);
        setStep2Error(res.formError || 'Unable to save Colors.');
        return;
      }
      if (typeof onSuccess === 'function') {
        onSuccess({
          ...(savedProgram || { id: targetDesignId }),
          total_pcs: validation.derivedTotalPcs,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading Design..." />;
  }

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto' }}>
      <Button
        size="small"
        variant="outlined"
        color="inherit"
        startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
        onClick={onCancel}
        sx={{ mb: 2 }}
      >
        Back to Design Register
      </Button>

      <PageHeader
        icon={<AddBoxOutlinedIcon fontSize="small" />}
        title={isEdit ? `Edit Design ${programCode || ''}` : 'Create Design / Job Card'}
        subtitle="Two-step workflow. Entries like 2005, 2005-2, and 2005-3 stay strictly separate."
        tone="blue"
      />

      <Card sx={{ mb: 2.5, px: { xs: 2, sm: 3 }, py: 2, backgroundColor: '#ffffff' }}>
        <Stepper activeStep={activeStep}>
          <Step completed={Boolean(targetDesignId) && activeStep === 1}>
            <StepLabel>Step 1: Basic Details</StepLabel>
          </Step>
          <Step>
            <StepLabel>Step 2: Colors &amp; PCS</StepLabel>
          </Step>
        </Stepper>
      </Card>

      {/* STEP 1 — BASIC DETAILS (NO manual Total PCS input) */}
      {activeStep === 0 && (
        <SectionCard
          title="Basic Design Details"
          subtitle="Enter Design Number, Party Name, Date, Length Type, and optional remarks."
          headerTone="blue"
        >
            {schemaNotice && (
              <Alert severity="warning" role="status" sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
                {schemaNotice}
              </Alert>
            )}

            {error && (
              <Alert severity="error" role="alert" sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
                {error}
              </Alert>
            )}

            <Box component="form" onSubmit={handleStep1Submit} noValidate>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    id="design-form-code"
                    label="Design Number"
                    placeholder="e.g., 2005 or 2005-2"
                    fullWidth
                    required
                    value={programCode}
                    onChange={(e) => { setProgramCode(e.target.value); clearStep1Err('programCode'); }}
                    error={Boolean(fieldErrors.programCode)}
                    helperText={
                      fieldErrors.programCode ||
                      (isEdit
                        ? 'Current Design Number is preserved on edit (no auto-suffix).'
                        : 'If duplicate exists, next suffix (-2, -3...) is auto-assigned.')
                    }
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                  {suffixPreview?.autoSuffixed && (
                    <Alert severity="info" sx={{ mt: 1, fontSize: '0.75rem' }}>
                      <strong>{suffixPreview.original}</strong> already exists. This new Design will be saved as{' '}
                      <strong>{suffixPreview.resolved}</strong> without modifying existing records.
                    </Alert>
                  )}
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    id="design-form-party"
                    label="Party Name"
                    fullWidth
                    required
                    value={partyName}
                    onChange={(e) => { setPartyName(e.target.value); clearStep1Err('partyName'); }}
                    error={Boolean(fieldErrors.partyName)}
                    helperText={fieldErrors.partyName || ''}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 4 }}>
                  <TextField
                    id="design-form-date"
                    label="Design Date"
                    type="date"
                    fullWidth
                    required
                    value={programDate}
                    onChange={(e) => { setProgramDate(e.target.value); clearStep1Err('programDate'); }}
                    error={Boolean(fieldErrors.programDate)}
                    helperText={fieldErrors.programDate || ''}
                    slotProps={{ inputLabel: { shrink: true } }}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: isEdit ? 4 : 8 }}>
                  <Typography variant="caption" color={fieldErrors.lengthType ? 'error.main' : 'text.secondary'} sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}>
                    Length Type *
                  </Typography>
                  <ToggleButtonGroup
                    exclusive
                    fullWidth
                    value={lengthType}
                    onChange={(_e, val) => {
                      if (val) {
                        setLengthType(val);
                        clearStep1Err('lengthType');
                      }
                    }}
                    disabled={submitting}
                    aria-label="Length Type"
                    size="small"
                    sx={{ maxWidth: 260 }}
                  >
                    <ToggleButton value="LONG" sx={{ minHeight: 38, fontWeight: 600 }}>Long</ToggleButton>
                    <ToggleButton value="SHORT" sx={{ minHeight: 38, fontWeight: 600 }}>Short</ToggleButton>
                  </ToggleButtonGroup>
                  {fieldErrors.lengthType && (
                    <Typography variant="caption" color="error.main" sx={{ display: 'block', mt: 0.5 }}>
                      {fieldErrors.lengthType}
                    </Typography>
                  )}
                </Grid>

                {isEdit && (
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField
                      id="design-form-status"
                      label="Status"
                      select
                      fullWidth
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      disabled={submitting}
                      sx={FIELD_SX}
                    >
                      {PROGRAM_STATUS_OPTIONS.map((opt) => (
                        <MenuItem key={opt} value={opt}>
                          {opt === 'CLOSED' ? 'Closed' : 'Active'}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Grid>
                )}

                <Grid size={{ xs: 12 }}>
                  <TextField
                    id="design-form-notes"
                    label="Remarks (Optional)"
                    multiline
                    minRows={2}
                    fullWidth
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>
              </Grid>

              <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end', mt: 3.5 }}>
                <Button color="inherit" onClick={onCancel} disabled={submitting}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="contained"
                  endIcon={<NavigateNextOutlinedIcon fontSize="small" />}
                  disabled={submitting}
                  aria-busy={submitting}
                  sx={{ minHeight: 40, px: 4 }}
                >
                  {submitting ? 'Saving...' : 'Save & Next: Colors & PCS'}
                </Button>
              </Stack>
            </Box>
        </SectionCard>
      )}

      {/* STEP 2 — COMPACT COLORS, PCS & SIZE COMBINATION ROWS */}
      {activeStep === 1 && (
        <Box component="form" onSubmit={handleStep2Submit} noValidate>
          <Card sx={{ mb: 2, backgroundColor: ERP_TONES.blue.bg, borderColor: ERP_TONES.blue.border }}>
            <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, alignItems: 'center' }}>
                  <StatusPill label={`Design: ${savedProgram?.program_code || programCode}`} tone="blue" />
                  <StatusPill label={`Party: ${partyName}`} tone="neutral" variant="outlined" />
                  <StatusPill label={`Date: ${programDate}`} tone="neutral" variant="outlined" />
                  <StatusPill label={`Length: ${lengthType === 'SHORT' ? 'Short' : 'Long'}`} tone="lavender" />
                  <StatusPill
                    label={`Total PCS: ${derivedTotalPcs !== null ? `${derivedTotalPcs} PCS` : '—'}`}
                    tone="green"
                  />
                </Stack>
                <Button size="small" variant="outlined" onClick={() => setActiveStep(0)} disabled={submitting} sx={{ backgroundColor: '#ffffff' }}>
                  Edit Step 1
                </Button>
              </Stack>
            </CardContent>
          </Card>

          {createdNotice && (
            <Alert severity="success" role="status" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {createdNotice}
            </Alert>
          )}

          {comboNotice && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {comboNotice}
            </Alert>
          )}

          {step2Error && (
            <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {step2Error}
            </Alert>
          )}

          <Card variant="outlined" sx={{ mb: 2.5 }}>
            <CardContent sx={{ p: { xs: 1.5, sm: 2.5 }, '&:last-child': { pb: { xs: 1.5, sm: 2.5 } } }}>
              <Stack spacing={1.5}>
                {colors.map((c, idx) => {
                  const err = colorErrors[idx] || {};
                  // Include currently assigned inactive combination on edit so existing Designs remain valid.
                  const rowOptions = activeCombinations.slice();
                  if (c.sizeCombinationId && !rowOptions.some((o) => o.id === c.sizeCombinationId)) {
                    const assigned = sizeCombinations.find((o) => o.id === c.sizeCombinationId);
                    if (assigned) rowOptions.push(assigned);
                  }

                  return (
                    <Box
                      key={c.tempKey}
                      sx={{
                        p: 1.5,
                        border: '1px solid',
                        borderColor: 'divider',
                        borderRadius: '8px',
                        backgroundColor: 'background.paper',
                      }}
                    >
                      <Grid container spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                        <Grid size={{ xs: 4, sm: 2 }}>
                          <TextField
                            label="Color No."
                            placeholder="Optional"
                            size="small"
                            fullWidth
                            value={c.colorNo}
                            onChange={(e) => updateColorField(idx, 'colorNo', e.target.value)}
                            error={Boolean(err.colorNo)}
                            helperText={err.colorNo || ''}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>

                        <Grid size={{ xs: 8, sm: 3.5 }}>
                          <TextField
                            label="Color Name"
                            size="small"
                            fullWidth
                            required
                            value={c.colorName}
                            onChange={(e) => updateColorField(idx, 'colorName', e.target.value)}
                            error={Boolean(err.colorName)}
                            helperText={err.colorName || ''}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>

                        <Grid size={{ xs: 5, sm: 2 }}>
                          <TextField
                            label="PCS"
                            type="number"
                            size="small"
                            fullWidth
                            placeholder="Optional"
                            value={c.colorPcs}
                            onChange={(e) => updateColorField(idx, 'colorPcs', e.target.value)}
                            error={Boolean(err.colorPcs)}
                            helperText={err.colorPcs || ''}
                            slotProps={{ htmlInput: { min: 1, step: 1 } }}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>

                        <Grid size={{ xs: 7, sm: 3.5 }}>
                          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'flex-start' }}>
                            <TextField
                              label="Size Combination"
                              select
                              size="small"
                              fullWidth
                              value={c.sizeCombinationId}
                              onChange={(e) => updateColorField(idx, 'sizeCombinationId', e.target.value)}
                              disabled={submitting}
                              sx={FIELD_SX}
                            >
                              <MenuItem value="">
                                <em>None</em>
                              </MenuItem>
                              {rowOptions.map((sc) => (
                                <MenuItem key={sc.id} value={sc.id}>
                                  {sc.label}{sc.is_active ? '' : ' (Inactive)'}
                                </MenuItem>
                              ))}
                            </TextField>
                            <Tooltip title="Create new Size Combination">
                              <IconButton
                                size="small"
                                color="primary"
                                aria-label="Add size combination"
                                onClick={() => handleOpenQuickCombo(idx)}
                                disabled={submitting}
                                sx={{
                                  border: '1px solid',
                                  borderColor: 'divider',
                                  borderRadius: '8px',
                                  height: 38,
                                  width: 38,
                                  flexShrink: 0,
                                }}
                              >
                                <AddOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        </Grid>

                        <Grid size={{ xs: 12, sm: 1 }} sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', minHeight: { sm: 38 } }}>
                          {colors.length > 1 && !c.id ? (
                            <Tooltip title="Remove color">
                              <IconButton
                                size="small"
                                color="error"
                                aria-label={`Remove color ${idx + 1}`}
                                onClick={() => handleRemoveColor(idx)}
                                disabled={submitting}
                              >
                                <DeleteOutlineOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          ) : c.id ? (
                            <Chip size="small" label="Saved" color="success" variant="outlined" />
                          ) : null}
                        </Grid>
                      </Grid>
                    </Box>
                  );
                })}
              </Stack>
            </CardContent>
          </Card>

          {/* Pre-Save Review Summary */}
          <Card sx={{ mb: 2, backgroundColor: '#f8fafc', borderColor: '#e2e8f0' }}>
            <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155' }}>
                  Pre-Save Summary: <strong>{colors.length}</strong> {colors.length === 1 ? 'Color' : 'Colors'} · Total PCS:{' '}
                  <Box component="span" sx={{ color: ERP_TONES.blue.value, fontWeight: 800 }}>
                    {derivedTotalPcs !== null ? `${derivedTotalPcs} PCS` : 'Not entered'}
                  </Box>
                </Typography>
                <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                  {colors.filter((c) => (c.colorName || '').trim()).slice(0, 6).map((c) => (
                    <Chip
                      key={`sum-${c.tempKey}`}
                      size="small"
                      label={`${c.colorNo ? `#${c.colorNo} ` : ''}${c.colorName.trim()}${c.colorPcs ? ` (${c.colorPcs})` : ''}`}
                      sx={{ height: 22, backgroundColor: '#ffffff', border: '1px solid #cbd5e1', color: '#334155' }}
                    />
                  ))}
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' } }}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Button
                type="button"
                variant="outlined"
                startIcon={<AddOutlinedIcon fontSize="small" />}
                onClick={() => setColors((prev) => [...prev, createEmptyColor()])}
                disabled={submitting}
                sx={{ minHeight: 38 }}
              >
                Add Color
              </Button>
              <Chip
                color="primary"
                label={`Auto Total PCS: ${derivedTotalPcs !== null ? `${derivedTotalPcs} PCS` : '—'}`}
              />
            </Stack>

            <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
              <Button
                color="inherit"
                onClick={() => onSuccess?.(savedProgram || { id: targetDesignId })}
                disabled={submitting}
              >
                Skip for Now
              </Button>
              <Button
                type="submit"
                variant="contained"
                startIcon={<SaveOutlinedIcon fontSize="small" />}
                disabled={submitting}
                aria-busy={submitting}
                sx={{ minHeight: 40, px: 3.5 }}
              >
                {submitting ? 'Saving...' : 'Save Colors & PCS'}
              </Button>
            </Stack>
          </Stack>
        </Box>
      )}

      <SizeCombinationDialog
        open={comboDialogOpen}
        onClose={() => {
          setComboDialogOpen(false);
          setComboTargetIdx(null);
        }}
        existingCombinations={sizeCombinations}
        service={sizeCombinationService}
        onSaved={handleComboCreated}
      />
    </Box>
  );
}
