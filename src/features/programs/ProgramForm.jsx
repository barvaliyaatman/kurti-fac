import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid,
  IconButton,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ColorLensOutlinedIcon from '@mui/icons-material/ColorLensOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import NavigateNextOutlinedIcon from '@mui/icons-material/NavigateNextOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import StraightenOutlinedIcon from '@mui/icons-material/StraightenOutlined';
import {
  ERP_TONES,
  LoadingState,
  MetricTile,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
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

const COLOR_CARD_ACCENTS = ['#2563eb', '#7c3aed', '#16a34a', '#db2777', '#d97706'];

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
 * Rebuilt Two-Step Create / Edit Design & Job Card Wizard (ADMIN only):
 *   Step 1: Basic Design Details (Design Number with auto-suffix preview,
 *           Party Name, Design Date, Length Type [Long/Short], optional Remarks).
 *   Step 2: Individual Color Cards (Color No., Color Name, optional PCS,
 *           reusable Size Combination + quick-create) + Live Design Summary
 *           + Compact Final Review before saving.
 *
 * Preserves ALL existing business rules:
 *   - Auto duplicate suffixing (2005 -> 2005-2) on Create only.
 *   - Optional PCS (NULL when empty, never 0).
 *   - Derived Total PCS = SUM(color_pcs). No size-wise PCS entry.
 *   - Preserves values when navigating between Step 1 & Step 2.
 *   - Prevents accidental duplicate submissions.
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

  // Step 1 fields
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

  const selectedComboLabels = useMemo(() => {
    const map = new Map(sizeCombinations.map((sc) => [sc.id, sc.label]));
    const set = new Set();
    for (const c of colors) {
      if (c.sizeCombinationId && map.has(c.sizeCombinationId)) {
        set.add(map.get(c.sizeCombinationId));
      }
    }
    return [...set];
  }, [colors, sizeCombinations]);

  const comboLabelById = useMemo(
    () => new Map(sizeCombinations.map((sc) => [sc.id, sc.label])),
    [sizeCombinations]
  );

  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6 }}>
        <Card>
          <CardContent sx={{ p: 4, textAlign: 'center' }}>
            <Stack spacing={2} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" fontSize="large" />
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
        setError(friendlyErrorMessage(res.error, 'Could not save Design details. Please check your entries.'));
        return;
      }

      const isCreate = !targetDesignId;
      const requestedCode = programCode.trim();
      const finalCode = res.data?.program_code || requestedCode;
      setSavedProgram(res.data);
      if (finalCode) setProgramCode(finalCode);

      if (isCreate) {
        const wasAutoSuffixed = finalCode.toLowerCase() !== requestedCode.toLowerCase();
        setCreatedNotice(
          wasAutoSuffixed
            ? `Design "${requestedCode}" already existed, so this new Design was saved as "${finalCode}". Existing records stay untouched.`
            : `Design "${finalCode}" created! Now add Colors & PCS below.`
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
    setSizeCombinations((prev) => (prev.some((c) => c.id === savedCombo.id) ? prev : [...prev, savedCombo]));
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
        setStep2Error(friendlyErrorMessage(res.formError, 'Could not save Colors. Please check your entries.'));
        return;
      }
      onSuccess?.({
        ...(savedProgram || { id: targetDesignId }),
        total_pcs: validation.derivedTotalPcs,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading Design..." />;
  }

  const displayCode = savedProgram?.program_code || programCode || 'New';

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto' }}>
      <Button
        size="small"
        variant="outlined"
        color="inherit"
        startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
        onClick={onCancel}
        sx={{ mb: 1.25 }}
      >
        Back to Design Register
      </Button>

      {/* Compact Wizard Header & Progress */}
      <Card sx={{ mb: 1.5, overflow: 'hidden' }}>
        <Box
          sx={{
            px: { xs: 1.5, sm: 2.25 },
            py: { xs: 1.25, sm: 1.5 },
            background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
            borderBottom: '1px solid #e2e8f0',
          }}
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  boxShadow: '0 4px 12px rgba(37, 99, 235, 0.22)',
                }}
              >
                {isEdit ? <EditOutlinedIcon fontSize="small" /> : <AddBoxOutlinedIcon fontSize="small" />}
              </Box>
              <Box>
                <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.25rem', sm: '1.45rem' } }}>
                  {isEdit ? `Edit Design ${displayCode}` : 'Create Design / Job Card'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Fill Step 1 details, then add Colors &amp; optional PCS in Step 2. Duplicate numbers automatically get a suffix (like 2005-2).
                </Typography>
              </Box>
            </Stack>
            <StatusPill
              label={`Step ${activeStep + 1} of 2`}
              tone={activeStep === 0 ? 'blue' : 'lavender'}
            />
          </Stack>
        </Box>

        <LinearProgress
          variant="determinate"
          value={activeStep === 0 ? 50 : 100}
          sx={{
            height: 4,
            backgroundColor: '#e2e8f0',
            '& .MuiLinearProgress-bar': {
              background: 'linear-gradient(90deg, #2563eb 0%, #7c3aed 100%)',
            },
          }}
        />

        <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, backgroundColor: '#ffffff' }}>
          <Grid container spacing={1.25}>
            {[
              { idx: 0, title: 'Step 1: Basic Details', desc: 'Design No., Party, Date & Length', icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} /> },
              { idx: 1, title: 'Step 2: Colors & PCS', desc: 'Color cards, Size Combinations & Review', icon: <ColorLensOutlinedIcon sx={{ fontSize: 18 }} /> },
            ].map((s) => {
              const isCurrent = activeStep === s.idx;
              const isCompleted = s.idx === 0 && Boolean(targetDesignId) && activeStep === 1;
              return (
                <Grid key={s.idx} size={{ xs: 6 }}>
                  <Box
                    role={targetDesignId ? 'button' : undefined}
                    tabIndex={targetDesignId ? 0 : undefined}
                    onClick={() => targetDesignId && setActiveStep(s.idx)}
                    sx={{
                      p: { xs: 1.1, sm: 1.5 },
                      borderRadius: '10px',
                      border: '1px solid',
                      borderColor: isCurrent ? ERP_TONES.blue.accent : isCompleted ? ERP_TONES.green.strongBorder : '#e2e8f0',
                      backgroundColor: isCurrent ? ERP_TONES.blue.bg : isCompleted ? ERP_TONES.green.bg : '#f8fafc',
                      cursor: targetDesignId ? 'pointer' : 'default',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25,
                    }}
                  >
                    <Box
                      sx={{
                        color: isCurrent ? ERP_TONES.blue.accent : isCompleted ? ERP_TONES.green.accent : '#94a3b8',
                        display: 'flex',
                        flexShrink: 0,
                      }}
                    >
                      {isCompleted ? <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 18 }} /> : s.icon}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="caption" sx={{ fontWeight: 800, color: isCurrent ? ERP_TONES.blue.text : isCompleted ? ERP_TONES.green.text : '#334155', display: 'block', lineHeight: 1.2 }}>
                        {s.title}
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#64748b', fontSize: '0.68rem', display: { xs: 'none', sm: 'block' } }}>
                        {s.desc}
                      </Typography>
                    </Box>
                  </Box>
                </Grid>
              );
            })}
          </Grid>
        </Box>
      </Card>

      {/* STEP 1 — BASIC DESIGN INFORMATION */}
      {activeStep === 0 && (
        <SectionCard
          title="Basic Design Information"
          subtitle="Required fields are marked *. Your inputs are saved when you move to Step 2."
          headerTone="white"
        >
          {schemaNotice && (
            <Alert severity="warning" role="status" sx={{ mb: 2 }}>{schemaNotice}</Alert>
          )}
          {error && (
            <Alert severity="error" role="alert" sx={{ mb: 2 }}>{error}</Alert>
          )}

          <Box component="form" onSubmit={handleStep1Submit} noValidate>
            <Grid container spacing={1.5}>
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
                      ? 'Existing Design Number is preserved on edit.'
                      : 'Duplicates auto-assign next suffix (-2, -3...).')
                  }
                  disabled={submitting}
                />
                {suffixPreview?.autoSuffixed && (
                  <Alert severity="info" sx={{ mt: 1 }}>
                    <strong>{suffixPreview.original}</strong> already exists. This new Design will save as{' '}
                    <strong>{suffixPreview.resolved}</strong> without modifying existing records.
                  </Alert>
                )}
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  id="design-form-party"
                  label="Party Name"
                  placeholder="Enter buyer / party name"
                  fullWidth
                  required
                  value={partyName}
                  onChange={(e) => { setPartyName(e.target.value); clearStep1Err('partyName'); }}
                  error={Boolean(fieldErrors.partyName)}
                  helperText={fieldErrors.partyName || 'Buyer or order party name.'}
                  disabled={submitting}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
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
                />
              </Grid>

              <Grid size={{ xs: 12, sm: isEdit ? 4 : 8 }}>
                <Typography
                  variant="caption"
                  sx={{ display: 'block', mb: 0.75, fontWeight: 700, color: fieldErrors.lengthType ? 'error.main' : '#475569' }}
                >
                  Length Type *
                </Typography>
                <Grid container spacing={1.25} sx={{ maxWidth: 320 }}>
                  {[
                    { value: 'LONG', label: 'Long', sub: 'Full kurti length' },
                    { value: 'SHORT', label: 'Short', sub: 'Short top / kurti' },
                  ].map((opt) => {
                    const active = lengthType === opt.value;
                    return (
                      <Grid key={opt.value} size={{ xs: 6 }}>
                        <Box
                          role="button"
                          tabIndex={0}
                          aria-pressed={active}
                          onClick={() => {
                            if (submitting) return;
                            setLengthType(opt.value);
                            clearStep1Err('lengthType');
                          }}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && !submitting) {
                              setLengthType(opt.value);
                              clearStep1Err('lengthType');
                            }
                          }}
                          sx={{
                            px: 1.5,
                            py: 1,
                            borderRadius: '10px',
                            border: '1.5px solid',
                            borderColor: active ? ERP_TONES.lavender.accent : '#cbd5e1',
                            backgroundColor: active ? ERP_TONES.lavender.bg : '#ffffff',
                            cursor: submitting ? 'not-allowed' : 'pointer',
                            textAlign: 'center',
                            transition: 'all 130ms ease',
                          }}
                        >
                          <Typography variant="body2" sx={{ fontWeight: 800, color: active ? ERP_TONES.lavender.text : '#0f172a' }}>
                            {opt.label}
                          </Typography>
                          <Typography variant="caption" sx={{ fontSize: '0.67rem', color: '#64748b' }}>
                            {opt.sub}
                          </Typography>
                        </Box>
                      </Grid>
                    );
                  })}
                </Grid>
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
                  placeholder="Any special stitching, fabric, or packing notes..."
                  multiline
                  minRows={2}
                  fullWidth
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={submitting}
                />
              </Grid>
            </Grid>

            <Divider sx={{ my: { xs: 2, sm: 3 } }} />

            <Box
              sx={{
                position: { xs: 'sticky', md: 'static' },
                bottom: { xs: 'calc(62px + env(safe-area-inset-bottom, 0px))', md: 'auto' },
                zIndex: 10,
                mx: { xs: -1.25, sm: -1.75, md: 0 },
                px: { xs: 1.25, sm: 1.75, md: 0 },
                py: { xs: 1, md: 0 },
                backgroundColor: { xs: 'rgba(255, 255, 255, 0.96)', md: 'transparent' },
                backdropFilter: { xs: 'blur(8px)', md: 'none' },
                borderTop: { xs: '1px solid #e2e8f0', md: 'none' },
              }}
            >
              <Stack direction="row" spacing={1.25} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <Button color="inherit" onClick={onCancel} disabled={submitting} sx={{ minHeight: 40 }}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="contained"
                  endIcon={<NavigateNextOutlinedIcon fontSize="small" />}
                  disabled={submitting}
                  aria-busy={submitting}
                  sx={{ minHeight: 42, px: { xs: 2.25, sm: 3 }, flex: { xs: 1, sm: 'initial' }, maxWidth: { xs: 240, sm: 'none' } }}
                >
                  {submitting ? 'Saving...' : 'Continue: Colors & PCS'}
                </Button>
              </Stack>
            </Box>
          </Box>
        </SectionCard>
      )}

      {/* STEP 2 — COLORS, PCS, AUTO SUMMARY & FINAL REVIEW */}
      {activeStep === 1 && (
        <Box component="form" onSubmit={handleStep2Submit} noValidate>
          <Stack spacing={2.25}>
            {createdNotice && <Alert severity="success" role="status">{createdNotice}</Alert>}
            {comboNotice && <Alert severity="warning">{comboNotice}</Alert>}
            {step2Error && <Alert severity="error" role="alert">{step2Error}</Alert>}

            {/* Live Design Summary */}
            <Grid container spacing={1}>
              <Grid size={{ xs: 6, sm: 3 }}>
                <MetricTile
                  icon={<ColorLensOutlinedIcon sx={{ fontSize: 14 }} />}
                  label="Total Colors"
                  value={colors.length}
                  tone="lavender"
                />
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <MetricTile
                  icon={<Inventory2OutlinedIcon sx={{ fontSize: 14 }} />}
                  label="Auto Total PCS"
                  value={derivedTotalPcs !== null ? `${derivedTotalPcs}` : '—'}
                  tone="blue"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Box
                  sx={{
                    p: { xs: 1.5, sm: 1.75 },
                    borderRadius: '12px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 0.75,
                  }}
                >
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: '#475569' }}>
                    <StraightenOutlinedIcon sx={{ fontSize: 15 }} />
                    <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>
                      Selected Size Combinations
                    </Typography>
                  </Stack>
                  <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                    {selectedComboLabels.length > 0 ? (
                      selectedComboLabels.map((lbl) => (
                        <StatusPill key={lbl} label={lbl} tone="green" />
                      ))
                    ) : (
                      <Typography variant="caption" color="text.secondary">None selected yet</Typography>
                    )}
                  </Stack>
                </Box>
              </Grid>
            </Grid>

            {/* Individual Color Cards */}
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Box>
                <Typography variant="body1" sx={{ fontWeight: 800, color: '#0f172a' }}>
                  Colors ({colors.length})
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  PCS is optional. Never split by size — just pick each Color&apos;s Size Combination.
                </Typography>
              </Box>
              <Button
                type="button"
                size="small"
                variant="outlined"
                startIcon={<AddOutlinedIcon fontSize="small" />}
                onClick={() => setColors((prev) => [...prev, createEmptyColor()])}
                disabled={submitting}
              >
                Add Color
              </Button>
            </Stack>

            <Grid container spacing={1.25}>
              {colors.map((c, idx) => {
                const err = colorErrors[idx] || {};
                const barColor = COLOR_CARD_ACCENTS[idx % COLOR_CARD_ACCENTS.length];
                const rowOptions = activeCombinations.slice();
                if (c.sizeCombinationId && !rowOptions.some((o) => o.id === c.sizeCombinationId)) {
                  const assigned = sizeCombinations.find((o) => o.id === c.sizeCombinationId);
                  if (assigned) rowOptions.push(assigned);
                }

                return (
                  <Grid key={c.tempKey} size={{ xs: 12, md: 6 }}>
                    <Card
                      sx={{
                        height: '100%',
                        borderLeft: `4px solid ${barColor}`,
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                            <Box
                              sx={{
                                width: 24,
                                height: 24,
                                borderRadius: '9999px',
                                backgroundColor: barColor,
                                color: '#ffffff',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {idx + 1}
                            </Box>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a' }}>
                              {(c.colorName || '').trim() || `Color ${idx + 1}`}
                            </Typography>
                            {c.id && <StatusPill label="Saved" tone="green" variant="outlined" />}
                          </Stack>

                          {colors.length > 1 && !c.id && (
                            <Tooltip title="Remove unsaved color">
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
                          )}
                        </Stack>

                        <Grid container spacing={1.5}>
                          <Grid size={{ xs: 5 }}>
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
                            />
                          </Grid>
                          <Grid size={{ xs: 7 }}>
                            <TextField
                              label="Color Name"
                              placeholder="e.g., Rani, Navy Blue"
                              size="small"
                              fullWidth
                              required
                              value={c.colorName}
                              onChange={(e) => updateColorField(idx, 'colorName', e.target.value)}
                              error={Boolean(err.colorName)}
                              helperText={err.colorName || ''}
                              disabled={submitting}
                            />
                          </Grid>
                          <Grid size={{ xs: 5 }}>
                            <TextField
                              label="PCS"
                              type="number"
                              size="small"
                              fullWidth
                              placeholder="Optional"
                              value={c.colorPcs}
                              onChange={(e) => updateColorField(idx, 'colorPcs', e.target.value)}
                              error={Boolean(err.colorPcs)}
                              helperText={err.colorPcs || 'Whole number'}
                              slotProps={{ htmlInput: { min: 1, step: 1, inputMode: 'numeric', pattern: '[0-9]*' } }}
                              disabled={submitting}
                            />
                          </Grid>
                          <Grid size={{ xs: 7 }}>
                            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'flex-start' }}>
                              <TextField
                                label="Size Combination"
                                select
                                size="small"
                                fullWidth
                                value={c.sizeCombinationId}
                                onChange={(e) => updateColorField(idx, 'sizeCombinationId', e.target.value)}
                                disabled={submitting}
                              >
                                <MenuItem value=""><em>None</em></MenuItem>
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
                                    border: '1px solid #cbd5e1',
                                    borderRadius: '10px',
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
                        </Grid>
                      </CardContent>
                    </Card>
                  </Grid>
                );
              })}
            </Grid>

            {/* Final Review Card */}
            <SectionCard
              title="Final Review"
              subtitle="Confirm your Design summary before saving."
              icon={<CheckCircleOutlineOutlinedIcon fontSize="small" />}
              headerTone="blue"
            >
              <Grid container spacing={1.5} sx={{ mb: 1.5 }}>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: '#64748b' }}>
                    <Inventory2OutlinedIcon sx={{ fontSize: 13 }} />
                    <Typography variant="caption" sx={{ fontWeight: 600 }}>Design No.</Typography>
                  </Stack>
                  <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a' }}>{displayCode}</Typography>
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: '#64748b' }}>
                    <PersonOutlineOutlinedIcon sx={{ fontSize: 13 }} />
                    <Typography variant="caption" sx={{ fontWeight: 600 }}>Party Name</Typography>
                  </Stack>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>{partyName || '—'}</Typography>
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: '#64748b' }}>
                    <CalendarTodayOutlinedIcon sx={{ fontSize: 13 }} />
                    <Typography variant="caption" sx={{ fontWeight: 600 }}>Design Date</Typography>
                  </Stack>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: '#0f172a' }}>{programDate || '—'}</Typography>
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', display: 'block' }}>Length / Total PCS</Typography>
                  <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.blue.value }}>
                    {lengthType === 'SHORT' ? 'Short' : 'Long'} · {derivedTotalPcs !== null ? `${derivedTotalPcs} PCS` : '—'}
                  </Typography>
                </Grid>
              </Grid>

              <Divider sx={{ my: 1.25 }} />

              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                {colors.filter((c) => (c.colorName || '').trim()).map((c) => {
                  const scLabel = c.sizeCombinationId ? comboLabelById.get(c.sizeCombinationId) : '';
                  return (
                    <Chip
                      key={`rev-${c.tempKey}`}
                      size="small"
                      label={`${c.colorNo ? `#${c.colorNo} ` : ''}${c.colorName.trim()}${c.colorPcs ? ` · ${c.colorPcs} PCS` : ''}${scLabel ? ` · ${scLabel}` : ''}`}
                      sx={{ backgroundColor: '#ffffff', border: '1px solid #cbd5e1', color: '#334155', fontWeight: 600 }}
                    />
                  );
                })}
                {colors.every((c) => !(c.colorName || '').trim()) && (
                  <Typography variant="caption" color="text.secondary">
                    Enter at least one Color name above to preview here.
                  </Typography>
                )}
              </Stack>
            </SectionCard>

            {/* Step 2 Navigation Bar — sticky above bottom nav on mobile */}
            <Box
              sx={{
                position: { xs: 'sticky', md: 'static' },
                bottom: { xs: 'calc(62px + env(safe-area-inset-bottom, 0px))', md: 'auto' },
                zIndex: 10,
                mx: { xs: -1.25, md: 0 },
                px: { xs: 1.25, md: 0 },
                py: { xs: 1, md: 0 },
                backgroundColor: { xs: 'rgba(244, 246, 250, 0.96)', md: 'transparent' },
                backdropFilter: { xs: 'blur(8px)', md: 'none' },
                borderTop: { xs: '1px solid #e2e8f0', md: 'none' },
              }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <Button
                  type="button"
                  variant="outlined"
                  color="inherit"
                  startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
                  onClick={() => setActiveStep(0)}
                  disabled={submitting}
                  sx={{ minHeight: 40, flexShrink: 0, backgroundColor: '#ffffff' }}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>Back to Basic Details</Box>
                  <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>Back</Box>
                </Button>

                <Stack direction="row" spacing={0.75} sx={{ justifyContent: 'flex-end', flex: { xs: 1, sm: 'initial' } }}>
                  <Button
                    color="inherit"
                    onClick={() => onSuccess?.(savedProgram || { id: targetDesignId })}
                    disabled={submitting}
                    sx={{ minHeight: 40, px: { xs: 1, sm: 2 } }}
                  >
                    Skip
                  </Button>
                  <Button
                    type="submit"
                    variant="contained"
                    startIcon={<SaveOutlinedIcon fontSize="small" />}
                    disabled={submitting}
                    aria-busy={submitting}
                    sx={{ minHeight: 42, px: { xs: 2, sm: 3.5 }, flex: { xs: 1, sm: 'initial' }, whiteSpace: 'nowrap' }}
                  >
                    {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Design'}
                  </Button>
                </Stack>
              </Stack>
            </Box>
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
