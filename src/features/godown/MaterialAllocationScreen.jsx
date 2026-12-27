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
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import defaultColorService, { formatColorLabel } from '../../services/colorService.js';
import { generateIdempotencyKey } from '../../services/fabricService.js';
import defaultGodownService from '../../services/godownService.js';
import defaultMaterialAllocationService, {
  calculateRemainingGeneral,
  validateAllocationInput,
} from '../../services/materialAllocationService.js';
import defaultProgramService from '../../services/programService.js';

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

function formatColorText(row) {
  return `${row.color_no ? `#${row.color_no} ` : ''}${row.color_name || '—'}`;
}

/**
 * Phone-first Material Allocation screen.
 * Converts GENERAL Godown stock into separate NECK or DUPATTA component stock
 * within the same GODOWN location (total physical stock unchanged).
 *
 * - ADMIN: allocate stock + view history.
 * - OWNER: read-only allocation history.
 * - CUTTING_MASTER / unknown: access denied.
 */
export default function MaterialAllocationScreen({
  role,
  allocationService = defaultMaterialAllocationService,
  godownService = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  refreshKey = 0,
  onAllocated,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [allocations, setAllocations] = useState([]);
  const [allocLoading, setAllocLoading] = useState(canView);
  const [allocError, setAllocError] = useState('');

  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [colorsForProgram, setColorsForProgram] = useState([]);
  const [stockLoading, setStockLoading] = useState(isAdmin);
  const [stockError, setStockError] = useState('');

  const [programId, setProgramId] = useState('');
  const [programColorId, setProgramColorId] = useState('');
  const [fabricType, setFabricType] = useState('');
  const [targetComponent, setTargetComponent] = useState('NECK');
  const [allocationDate, setAllocationDate] = useState(todayIso);
  const [meterQty, setMeterQty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!canView) return;
    setAllocLoading(true);
    setAllocError('');
    if (isAdmin) {
      setStockLoading(true);
      setStockError('');
    }

    const tasks = [allocationService.listAllocations()];
    if (isAdmin) {
      tasks.push(godownService.listGodownStock());
      tasks.push(programService.listPrograms());
    }

    const results = await Promise.all(tasks);
    const allocRes = results[0];
    if (allocRes.error) {
      setAllocations([]);
      setAllocError(allocRes.error.message || 'Unable to load allocation history.');
    } else {
      setAllocations(allocRes.data || []);
    }
    setAllocLoading(false);

    if (isAdmin) {
      const godownRes = results[1];
      const progRes = results[2];
      if (godownRes.error) {
        setGodownRows([]);
        setStockError(godownRes.error.message || 'Unable to load Godown stock.');
      } else {
        setGodownRows(godownRes.data || []);
      }
      setPrograms(!progRes.error ? (progRes.data || []) : []);
      setStockLoading(false);
    }
  }, [canView, isAdmin, allocationService, godownService, programService]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshKey]);

  useEffect(() => {
    let active = true;
    async function fetchColors() {
      if (!isAdmin || !programId) {
        setColorsForProgram([]);
        return;
      }
      const res = await colorService.listProgramColors(programId);
      if (active) {
        setColorsForProgram(res.error ? [] : (res.data || []));
      }
    }
    fetchColors();
    return () => {
      active = false;
    };
  }, [isAdmin, programId, colorService]);

  // Only show buckets with GENERAL stock > 0 for selected Program + Color
  const generalBuckets = useMemo(() => {
    if (!programId || !programColorId) return [];
    return godownRows.filter(
      (r) =>
        r.program_id === programId &&
        r.program_color_id === programColorId &&
        Number(r.general_meters ?? r.available_meters ?? 0) > 0
    );
  }, [godownRows, programId, programColorId]);

  const selectedBucket = useMemo(
    () => generalBuckets.find((b) => b.fabric_type === fabricType) || null,
    [generalBuckets, fabricType]
  );

  const availableGeneral = selectedBucket
    ? Number(selectedBucket.general_meters ?? selectedBucket.available_meters ?? 0)
    : 0;
  const remainingGeneral = selectedBucket
    ? calculateRemainingGeneral(availableGeneral, meterQty)
    : null;

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: 'error.light',
                  color: 'error.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <BlockOutlinedIcon />
              </Box>
              <Typography variant="h4" component="h1">
                Access Denied
              </Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Material Allocation records.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const clearFieldError = (name) => {
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (submitError) setSubmitError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!isAdmin || submitting) return;

    setSubmitError('');
    setSuccessMsg('');

    const payload = {
      programId,
      programColorId,
      fabricType,
      targetComponent,
      allocationDate,
      meterQty,
      remarks,
    };

    const validation = validateAllocationInput(payload, {
      availableGeneralMeters: availableGeneral,
    });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await allocationService.allocateMaterial(payload, {
        availableGeneralMeters: availableGeneral,
        idempotencyKey,
      });
      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to allocate material.');
        return;
      }

      const saved = res.data;
      setSuccessMsg(
        `Allocated ${Number(saved?.meter_qty ?? meterQty).toFixed(2)} m from GENERAL to ${targetComponent} ` +
          `(${saved?.fabric_type || fabricType}). Total physical Godown stock unchanged.`
      );
      setMeterQty('');
      setRemarks('');
      setIdempotencyKey(generateIdempotencyKey());
      await loadAll();
      if (typeof onAllocated === 'function') {
        onAllocated(saved);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const canAttemptSubmit = Boolean(
    isAdmin && !submitting && selectedBucket && availableGeneral > 0
  );

  return (
    <Box sx={{ maxWidth: 1020, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Material Allocation
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {isAdmin
              ? 'Move GENERAL Godown stock into separate NECK or DUPATTA balances inside Godown.'
              : 'Read-only view of GENERAL → NECK / DUPATTA allocations inside Godown.'}
          </Typography>
        </Box>

        <Button
          size="small"
          variant="outlined"
          startIcon={<RefreshOutlinedIcon fontSize="small" />}
          onClick={loadAll}
          disabled={allocLoading || stockLoading}
          sx={{ minHeight: 36 }}
        >
          Refresh
        </Button>
      </Stack>

      {isAdmin && (
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 2.5, sm: 3.5 }, '&:last-child': { pb: { xs: 2.5, sm: 3.5 } } }}>
            <Typography variant="body1" sx={{ fontWeight: 700, mb: 2 }}>
              Allocate GENERAL Stock
            </Typography>

            {stockError && (
              <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {stockError}
              </Alert>
            )}
            {successMsg && (
              <Alert
                severity="success"
                onClose={() => setSuccessMsg('')}
                sx={{ mb: 2, fontSize: '0.8125rem' }}
              >
                {successMsg}
              </Alert>
            )}
            {submitError && (
              <Alert severity="error" role="alert" sx={{ mb: 2, fontSize: '0.8125rem' }}>
                {submitError}
              </Alert>
            )}

            <Box component="form" onSubmit={handleSubmit} noValidate>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="alloc-program"
                    label="Design Number"
                    select
                    fullWidth
                    required
                    value={programId}
                    onChange={(e) => {
                      setProgramId(e.target.value);
                      setProgramColorId('');
                      setFabricType('');
                      clearFieldError('programId');
                      clearFieldError('programColorId');
                      clearFieldError('fabricType');
                    }}
                    error={Boolean(fieldErrors.programId)}
                    helperText={fieldErrors.programId || ''}
                    disabled={submitting || stockLoading}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>Select a Design...</em>
                    </MenuItem>
                    {programs.map((p) => (
                      <MenuItem key={p.id} value={p.id}>
                        {p.program_code}
                        {p.party_name ? ` — ${p.party_name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="alloc-color"
                    label="Color"
                    select
                    fullWidth
                    required
                    value={programColorId}
                    onChange={(e) => {
                      setProgramColorId(e.target.value);
                      setFabricType('');
                      clearFieldError('programColorId');
                      clearFieldError('fabricType');
                    }}
                    error={Boolean(fieldErrors.programColorId)}
                    helperText={fieldErrors.programColorId || ''}
                    disabled={submitting || !programId}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>{programId ? 'Select a Color...' : 'Select Program first'}</em>
                    </MenuItem>
                    {colorsForProgram.map((c) => (
                      <MenuItem key={c.id} value={c.id}>
                        {formatColorLabel(c)}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <TextField
                    id="alloc-fabric"
                    label="Fabric Type"
                    select
                    fullWidth
                    required
                    value={fabricType}
                    onChange={(e) => {
                      setFabricType(e.target.value);
                      clearFieldError('fabricType');
                      clearFieldError('meterQty');
                    }}
                    error={Boolean(fieldErrors.fabricType)}
                    helperText={
                      fieldErrors.fabricType ||
                      (programId && programColorId && generalBuckets.length === 0
                        ? 'No GENERAL stock available in Godown.'
                        : selectedBucket
                          ? `Available GENERAL: ${availableGeneral.toFixed(2)} m`
                          : 'Choose fabric with GENERAL stock')
                    }
                    disabled={submitting || !programColorId || generalBuckets.length === 0}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="">
                      <em>
                        {!programColorId
                          ? 'Select Color first'
                          : generalBuckets.length === 0
                            ? 'No GENERAL stock'
                            : 'Select Fabric Type...'}
                      </em>
                    </MenuItem>
                    {generalBuckets.map((b) => (
                      <MenuItem key={b.key} value={b.fabric_type}>
                        {b.fabric_type} — {Number(b.general_meters ?? b.available_meters ?? 0).toFixed(2)} m GENERAL
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="alloc-source"
                    label="Source"
                    fullWidth
                    value="GENERAL"
                    slotProps={{ input: { readOnly: true } }}
                    helperText="Fixed source bucket"
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="alloc-target"
                    label="Allocate To"
                    select
                    fullWidth
                    required
                    value={targetComponent}
                    onChange={(e) => {
                      setTargetComponent(e.target.value);
                      clearFieldError('targetComponent');
                    }}
                    error={Boolean(fieldErrors.targetComponent)}
                    helperText={fieldErrors.targetComponent || 'Same Godown location'}
                    disabled={submitting}
                    sx={FIELD_SX}
                  >
                    <MenuItem value="NECK">NECK</MenuItem>
                    <MenuItem value="DUPATTA">DUPATTA</MenuItem>
                  </TextField>
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="alloc-meter-qty"
                    label="Meter Quantity"
                    type="number"
                    fullWidth
                    required
                    placeholder="e.g., 100.00"
                    value={meterQty}
                    onChange={(e) => {
                      setMeterQty(e.target.value);
                      clearFieldError('meterQty');
                    }}
                    error={Boolean(fieldErrors.meterQty)}
                    helperText={
                      fieldErrors.meterQty ||
                      (selectedBucket
                        ? `Max: ${availableGeneral.toFixed(2)} m`
                        : 'Select stock first')
                    }
                    disabled={submitting || !selectedBucket}
                    slotProps={{ htmlInput: { min: 0.001, step: 'any' } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 6, sm: 3 }}>
                  <TextField
                    id="alloc-date"
                    label="Date"
                    type="date"
                    fullWidth
                    required
                    value={allocationDate}
                    onChange={(e) => {
                      setAllocationDate(e.target.value);
                      clearFieldError('allocationDate');
                    }}
                    error={Boolean(fieldErrors.allocationDate)}
                    helperText={fieldErrors.allocationDate || ''}
                    disabled={submitting}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={FIELD_SX}
                  />
                </Grid>

                {selectedBucket && (
                  <Grid size={{ xs: 12 }}>
                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{
                        flexWrap: 'wrap',
                        p: 1.5,
                        borderRadius: '8px',
                        backgroundColor: 'surfaceMuted',
                        border: '1px solid',
                        borderColor: 'divider',
                      }}
                    >
                      <Chip
                        size="small"
                        label={`Available GENERAL: ${availableGeneral.toFixed(2)} m`}
                        variant="outlined"
                      />
                      <Chip
                        size="small"
                        color={remainingGeneral !== null && remainingGeneral < 0 ? 'error' : 'primary'}
                        label={
                          remainingGeneral !== null
                            ? `Remaining GENERAL: ${remainingGeneral.toFixed(2)} m`
                            : 'Remaining GENERAL: —'
                        }
                      />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Current NECK: ${Number(selectedBucket.neck_meters ?? 0).toFixed(2)} m`}
                      />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Current DUPATTA: ${Number(selectedBucket.dupatta_meters ?? 0).toFixed(2)} m`}
                      />
                    </Stack>
                  </Grid>
                )}

                <Grid size={{ xs: 12, sm: 8, md: 9 }}>
                  <TextField
                    id="alloc-remarks"
                    label="Remarks (Optional)"
                    fullWidth
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    disabled={submitting}
                    sx={FIELD_SX}
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 4, md: 3 }}>
                  <Button
                    type="submit"
                    variant="contained"
                    fullWidth
                    startIcon={<SwapHorizOutlinedIcon fontSize="small" />}
                    disabled={!canAttemptSubmit}
                    aria-busy={submitting}
                    sx={{ minHeight: 42 }}
                  >
                    {submitting ? 'Allocating...' : `Allocate to ${targetComponent}`}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>
      )}

      {/* Allocation History */}
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          <Typography variant="body1" sx={{ fontWeight: 700, mb: 2 }}>
            Allocation History ({allocations.length})
          </Typography>

          {allocError && (
            <Alert severity="warning" sx={{ mb: 2, fontSize: '0.8125rem' }}>
              {allocError}
            </Alert>
          )}

          {allocLoading ? (
            <Stack spacing={2} sx={{ alignItems: 'center', py: 5 }}>
              <CircularProgress size={26} />
              <Typography variant="body2" color="text.secondary">
                Loading allocation history...
              </Typography>
            </Stack>
          ) : allocations.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 4 }}>
              <Typography variant="body2" color="text.secondary">
                No material allocations recorded yet.
              </Typography>
            </Box>
          ) : (
            <>
              <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
                {allocations.map((row) => (
                  <Card key={row.id} variant="outlined">
                    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 0.75 }}>
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 700 }}>
                            {row.program_code} · {formatColorText(row)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {row.fabric_type} · {row.allocation_date}
                          </Typography>
                        </Box>
                        <Chip
                          size="small"
                          label={`GENERAL → ${row.target_component}`}
                          color="info"
                          variant="outlined"
                        />
                      </Stack>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="caption" color="text.secondary">
                          {row.remarks || 'No remarks'}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: 'primary.main' }}>
                          {Number(row.meter_qty).toFixed(2)} m
                        </Typography>
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Stack>

              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Design No.</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Fabric Type</TableCell>
                      <TableCell>Conversion</TableCell>
                      <TableCell align="right">Meters</TableCell>
                      <TableCell>Remarks</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {allocations.map((row) => (
                      <TableRow key={row.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.allocation_date}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{row.program_code}</TableCell>
                        <TableCell>{formatColorText(row)}</TableCell>
                        <TableCell>{row.fabric_type}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={`GENERAL → ${row.target_component}`}
                            color="info"
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700 }}>
                          {Number(row.meter_qty).toFixed(2)} m
                        </TableCell>
                        <TableCell sx={{ color: 'text.secondary' }}>
                          {row.remarks || '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
