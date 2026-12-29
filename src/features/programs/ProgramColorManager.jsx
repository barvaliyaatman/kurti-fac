import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import defaultColorService, {
  computeProgramColorStats,
  formatColorLabel,
  validateProgramColorInput,
} from '../../services/colorService.js';
import defaultFabricService from '../../services/fabricService.js';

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

function formatDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

/**
 * Program-wise Color Master & Color Receipt History section for ProgramDetail.
 * - Colors strictly belong to `program.id` (never merged across Programs).
 * - Shows receipt count & calculated total meters per Color.
 * - Selecting a Color displays all individual Fabric receipt entries for that Color.
 * - ADMIN: Add & Edit Colors. OWNER / CUTTING_MASTER: Read-only.
 */
export default function ProgramColorManager({
  program,
  canManagePrograms = false,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  refreshKey = 0,
  onColorsChanged,
}) {
  const programId = program?.id ?? null;

  const [colors, setColors] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(Boolean(programId));
  const [notice, setNotice] = useState('');
  const [selectedColorId, setSelectedColorId] = useState(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingColor, setEditingColor] = useState(null);
  const [colorNo, setColorNo] = useState('');
  const [colorName, setColorName] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  const loadData = useCallback(async () => {
    if (!programId) {
      setColors([]);
      setReceipts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setNotice('');

    const [colRes, rcptRes] = await Promise.all([
      colorService.listProgramColors(programId),
      fabricService.listFabricReceipts({ status: 'ASSIGNED', programId }),
    ]);

    if (colRes.error) {
      setColors([]);
      setNotice(colRes.error.message || 'Unable to load Program Colors.');
    } else {
      setColors(colRes.data || []);
    }

    if (!rcptRes.error) {
      setReceipts((rcptRes.data || []).filter((r) => r.program_id === programId));
    } else {
      setReceipts([]);
    }

    setLoading(false);
  }, [programId, colorService, fabricService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const enrichedColors = useMemo(
    () => computeProgramColorStats(colors, receipts),
    [colors, receipts]
  );

  const selectedColor = useMemo(
    () => enrichedColors.find((c) => c.id === selectedColorId) || null,
    [enrichedColors, selectedColorId]
  );

  const openAddDialog = () => {
    setEditingColor(null);
    setColorNo('');
    setColorName('');
    setFieldErrors({});
    setSubmitError('');
    setDialogOpen(true);
  };

  const openEditDialog = (color) => {
    setEditingColor(color);
    setColorNo(color.color_no || '');
    setColorName(color.color_name || '');
    setFieldErrors({});
    setSubmitError('');
    setDialogOpen(true);
  };

  const handleSaveColor = async (event) => {
    event.preventDefault();
    if (submitting || !programId) return;
    setSubmitError('');
    setSuccessMsg('');

    const validation = validateProgramColorInput(
      { programId, colorNo, colorName },
      {
        existingColors: colors,
        excludeColorId: editingColor?.id ?? null,
      }
    );
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = editingColor
        ? await colorService.updateProgramColor(
          editingColor.id,
          { colorNo, colorName },
          { existingColors: colors }
        )
        : await colorService.createProgramColor(
          { programId, colorNo, colorName },
          { existingColors: colors }
        );

      if (!res.success) {
        setFieldErrors(res.fieldErrors || {});
        setSubmitError(res.error || 'Unable to save Color.');
        return;
      }

      setDialogOpen(false);
      setSuccessMsg(
        editingColor
          ? `Updated Color "${formatColorLabel(res.data)}".`
          : `Added Color "${formatColorLabel(res.data)}" to Program ${program.program_code}.`
      );
      await loadData();
      if (typeof onColorsChanged === 'function') {
        onColorsChanged(res.data);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card sx={{ mb: 3, overflow: 'hidden' }}>
      <Box
        sx={{
          px: { xs: 2, sm: 2.5 },
          py: 1.5,
          backgroundColor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body1" sx={{ fontWeight: 700, color: '#0f172a' }}>
              Colors — Design {program?.program_code}
            </Typography>
            <Chip size="small" label={`${enrichedColors.length}`} variant="outlined" />
          </Stack>

          {canManagePrograms && (
            <Button
              size="small"
              variant="contained"
              startIcon={<AddOutlinedIcon fontSize="small" />}
              onClick={openAddDialog}
              sx={{ minHeight: 34 }}
            >
              Add Color
            </Button>
          )}
        </Stack>
      </Box>
      <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>

      {successMsg && (
        <Alert severity="success" onClose={() => setSuccessMsg('')} sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {successMsg}
        </Alert>
      )}

      {notice && (
        <Alert severity="info" sx={{ mb: 2, fontSize: '0.8125rem' }}>
          {notice}
        </Alert>
      )}

      {loading ? (
        <Box role="status" sx={{ py: 5, textAlign: 'center' }}>
          <CircularProgress size={22} />
        </Box>
      ) : !notice && enrichedColors.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 5, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No Colors added to Program <strong>{program?.program_code}</strong> yet.
            </Typography>
          </CardContent>
        </Card>
      ) : enrichedColors.length > 0 ? (
        <>
          {/* Color-wise Cards (responsive grid for both mobile and desktop) */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' },
              gap: 1.5,
            }}
          >
            {enrichedColors.map((c, idx) => {
              const isSelected = c.id === selectedColorId;
              const accents = ['#2563eb', '#7c3aed', '#16a34a', '#db2777', '#d97706'];
              const barColor = accents[idx % accents.length];
              return (
                <Card
                  key={c.id}
                  sx={{
                    borderLeft: `4px solid ${isSelected ? '#2563eb' : barColor}`,
                    backgroundColor: isSelected ? '#eff6ff' : '#ffffff',
                    borderColor: isSelected ? '#93c5fd' : '#e2e8f0',
                    transition: 'border-color 140ms ease, box-shadow 140ms ease',
                    '&:hover': { boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)' },
                  }}
                >
                  <CardContent sx={{ p: 1.25, '&:last-child': { pb: 1.25 } }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a' }}>
                          {formatColorLabel(c)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.2 }}>
                          {c.receipt_count} receipt(s) · {formatDate(c.created_at)}
                        </Typography>
                      </Box>
                      <Typography variant="body2" sx={{ fontWeight: 800, color: '#1d4ed8', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {c.total_meters.toFixed(2)} m
                      </Typography>
                    </Stack>

                    <Stack direction="row" spacing={1} sx={{ mt: 1.25 }}>
                      <Button
                        size="small"
                        variant={isSelected ? 'contained' : 'outlined'}
                        color={isSelected ? 'primary' : 'inherit'}
                        startIcon={<HistoryOutlinedIcon fontSize="small" />}
                        onClick={() => setSelectedColorId(isSelected ? null : c.id)}
                        sx={{ flex: 1, minHeight: 32 }}
                      >
                        {isSelected ? 'Hide Receipts' : 'View Receipts'}
                      </Button>
                      {canManagePrograms && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<EditOutlinedIcon fontSize="small" />}
                          onClick={() => openEditDialog(c)}
                          sx={{ minHeight: 32 }}
                        >
                          Edit
                        </Button>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Box>

          {/* Desktop detail table retained hidden when using card grid */}
          <Card sx={{ display: 'none', overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Color No.</TableCell>
                    <TableCell>Color Name</TableCell>
                    <TableCell align="right">Receipts</TableCell>
                    <TableCell align="right">Total Meters</TableCell>
                    <TableCell>Created Date</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {enrichedColors.map((c) => {
                    const isSelected = c.id === selectedColorId;
                    return (
                      <TableRow
                        key={c.id}
                        selected={isSelected}
                        hover
                        onClick={() => setSelectedColorId(isSelected ? null : c.id)}
                        sx={{ cursor: 'pointer' }}
                      >
                        <TableCell sx={{ fontWeight: 600 }}>{c.color_no || '—'}</TableCell>
                        <TableCell sx={{ fontWeight: 600 }}>{c.color_name}</TableCell>
                        <TableCell align="right">{c.receipt_count}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {c.total_meters.toFixed(2)} m
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(c.created_at)}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                            <Button
                              size="small"
                              variant={isSelected ? 'contained' : 'outlined'}
                              color={isSelected ? 'primary' : 'inherit'}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedColorId(isSelected ? null : c.id);
                              }}
                              sx={{ minHeight: 30, borderColor: 'divider' }}
                            >
                              {isSelected ? 'Hide' : 'Receipts'}
                            </Button>
                            {canManagePrograms && (
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditDialog(c);
                                }}
                                sx={{ minHeight: 30 }}
                              >
                                Edit
                              </Button>
                            )}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      ) : null}

      {/* Selected Color Receipt History */}
      {selectedColor && (
        <Card sx={{ mt: 2, overflow: 'hidden', borderLeft: '4px solid', borderLeftColor: 'primary.main' }}>
          <Box
            sx={{
              px: 2.5,
              py: 1.5,
              backgroundColor: 'surfaceMuted',
              borderBottom: '1px solid',
              borderColor: 'divider',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
            }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Color Receipts — {formatColorLabel(selectedColor)}
              </Typography>
              <Chip
                size="small"
                label={`Total: ${selectedColor.total_meters.toFixed(2)} m`}
                color="primary"
              />
            </Stack>
            <Button
              size="small"
              color="inherit"
              startIcon={<CloseOutlinedIcon fontSize="small" />}
              onClick={() => setSelectedColorId(null)}
              sx={{ minHeight: 30 }}
            >
              Close
            </Button>
          </Box>

          {selectedColor.receipts.length === 0 ? (
            <Box sx={{ p: 3, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No Fabric receipts recorded for {formatColorLabel(selectedColor)} yet.
              </Typography>
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Bill No.</TableCell>
                    <TableCell>Supplier</TableCell>
                    <TableCell>Receipt Date</TableCell>
                    <TableCell>Fabric Type</TableCell>
                    <TableCell>Individual Roll Meters</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Total Meters</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {selectedColor.receipts.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell sx={{ fontWeight: 600 }}>{r.bill_number}</TableCell>
                      <TableCell>{r.supplier_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.receipt_date}</TableCell>
                      <TableCell>{r.fabric_type}</TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                          {(r.roll_meters || [{ entry_order: 1, meter_qty: r.meter_qty }]).map((m, mi) => (
                            <Chip
                              key={m.id || `${r.id}-m-${mi}`}
                              size="small"
                              label={`${Number(m.meter_qty).toFixed(2)} m`}
                              variant="outlined"
                            />
                          ))}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={r.status === 'PENDING' ? 'Pending' : 'Assigned'}
                          color={r.status === 'PENDING' ? 'warning' : 'success'}
                          variant="outlined"
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {Number(r.meter_qty || 0).toFixed(2)} m
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Card>
      )}

      {/* Add / Edit Color Dialog (ADMIN only) */}
      <Dialog open={dialogOpen} onClose={() => !submitting && setDialogOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleSaveColor} noValidate>
          <DialogTitle sx={{ backgroundColor: '#f5f3ff', color: '#5b21b6', borderBottom: '1px solid #ddd6fe' }}>
            {editingColor ? 'Edit Design Color' : `Add Color to Design ${program?.program_code}`}
          </DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ pt: 1 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Colors belong only to Program <strong>{program?.program_code}</strong>. When Color Number is provided, it uniquely identifies the Color; otherwise Color Name is checked for duplicates.
              </Alert>

              {submitError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                  {submitError}
                </Alert>
              )}

              <TextField
                id="program-color-no"
                label="Color Number (Optional)"
                placeholder="e.g., 101"
                fullWidth
                value={colorNo}
                onChange={(e) => {
                  setColorNo(e.target.value);
                  if (fieldErrors.colorNo) setFieldErrors((p) => ({ ...p, colorNo: '' }));
                }}
                error={Boolean(fieldErrors.colorNo)}
                helperText={fieldErrors.colorNo || ''}
                disabled={submitting}
                sx={FIELD_SX}
              />

              <TextField
                id="program-color-name"
                label="Color Name"
                placeholder="e.g., Red, Navy Blue"
                fullWidth
                required
                value={colorName}
                onChange={(e) => {
                  setColorName(e.target.value);
                  if (fieldErrors.colorName) setFieldErrors((p) => ({ ...p, colorName: '' }));
                }}
                error={Boolean(fieldErrors.colorName)}
                helperText={fieldErrors.colorName || ''}
                disabled={submitting}
                sx={FIELD_SX}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialogOpen(false)} disabled={submitting} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Saving...' : editingColor ? 'Save Color' : 'Add Color'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
      </CardContent>
    </Card>
  );
}
