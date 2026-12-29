import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import defaultColorService, {
  formatColorLabel,
  validateProgramColorInput,
} from '../../services/colorService.js';
import defaultFabricService, {
  SUGGESTED_FABRIC_TYPES,
  formatRollMetersExpression,
  generateIdempotencyKey,
  groupReceiptsByBill,
  parseRollMetersInput,
  validateFabricBillInput,
  validateQuickProgramInput,
} from '../../services/fabricService.js';
import defaultGodownService from '../../services/godownService.js';
import BillHistoryPanel from './BillHistoryPanel.jsx';

const FIELD_SX = {
  '& .MuiInputLabel-root': {
    textTransform: 'none',
    letterSpacing: 'normal',
    marginBottom: 0,
    fontSize: '0.8125rem',
    fontWeight: 500,
  },
  '& .MuiOutlinedInput-root': {
    backgroundColor: '#ffffff',
  },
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

function createEmptyLine(defaultProgramId = '') {
  return {
    key: generateIdempotencyKey(),
    programId: defaultProgramId,
    programColorId: '',
    colorNo: '',
    colorName: '',
    fabricType: '',
    rollMetersText: '',
    remarks: '',
  };
}

/**
 * Admin-only Fabric Entry screen.
 * - One bill supports multiple colors AND multiple independent Programs (or Pending Stock).
 * - Each line saves as its own separate `public.fabric_receipts` row (never merged).
 * - NO physical Roll Number field (meters only).
 */
export default function FabricEntryScreen({
  role,
  service = defaultFabricService,
  colorService = defaultColorService,
  godownService = defaultGodownService,
  defaultProgramId = '',
  programsVersion = 0,
  onProgramsChanged,
  onSaved,
}) {
  const isAdmin = role === 'ADMIN';

  // Two tabs: New Fabric Entry | Bill History (+ nested Bill Detail via selectedBillKey)
  const [activeTab, setActiveTab] = useState('NEW'); // 'NEW' | 'HISTORY'
  const [receipts, setReceipts] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [allProgramColors, setAllProgramColors] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [selectedBillKey, setSelectedBillKey] = useState(null);
  const [addingToBillKey, setAddingToBillKey] = useState(null);

  const [programs, setPrograms] = useState([]);
  const [programsError, setProgramsError] = useState('');
  const [programsLoading, setProgramsLoading] = useState(isAdmin);
  const [colorsByProgram, setColorsByProgram] = useState({});
  const [colorLoadError, setColorLoadError] = useState('');

  const [supplierName, setSupplierName] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(todayIso);
  const [receiptDate, setReceiptDate] = useState(todayIso);
  const [lines, setLines] = useState(() => [createEmptyLine(defaultProgramId || '')]);

  const [headerErrors, setHeaderErrors] = useState({});
  const [lineErrors, setLineErrors] = useState([]);
  const [submitError, setSubmitError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Quick-add Program dialog (strictly separate program codes: 2005, 2005-2, ...)
  const [progDialogOpen, setProgDialogOpen] = useState(false);
  const [progForm, setProgForm] = useState({
    programCode: '',
    baseDesignNo: '',
    partyName: '',
    programDate: todayIso(),
    notes: '',
  });
  const [progFieldErrors, setProgFieldErrors] = useState({});
  const [progSubmitError, setProgSubmitError] = useState('');
  const [progSubmitting, setProgSubmitting] = useState(false);
  const [progTargetLineIdx, setProgTargetLineIdx] = useState(null);

  // Inline Add Color dialog (strictly scoped to one Program ID)
  const [colorDialogOpen, setColorDialogOpen] = useState(false);
  const [colorTargetLineIdx, setColorTargetLineIdx] = useState(null);
  const [colorTargetProgramId, setColorTargetProgramId] = useState('');
  const [newColorNo, setNewColorNo] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [colorFieldErrors, setColorFieldErrors] = useState({});
  const [colorSubmitError, setColorSubmitError] = useState('');
  const [colorSubmitting, setColorSubmitting] = useState(false);

  const loadColorsForProgram = useCallback(async (programId) => {
    if (!programId || !isAdmin) return;
    const res = await colorService.listProgramColors(programId);
    if (res.error) {
      setColorLoadError(res.error.message || 'Unable to load Program Colors.');
      setColorsByProgram((prev) => ({ ...prev, [programId]: [] }));
    } else {
      setColorLoadError('');
      setColorsByProgram((prev) => ({ ...prev, [programId]: res.data || [] }));
    }
  }, [colorService, isAdmin]);

  useEffect(() => {
    const activeProgIds = [...new Set(lines.map((l) => l.programId).filter(Boolean))];
    for (const pid of activeProgIds) {
      if (!(pid in colorsByProgram)) {
        loadColorsForProgram(pid);
      }
    }
  }, [lines, colorsByProgram, loadColorsForProgram]);

  const loadPrograms = useCallback(async () => {
    if (!isAdmin) return;
    setProgramsLoading(true);
    setProgramsError('');
    const res = await service.listPrograms();
    if (res.error) {
      setPrograms([]);
      setProgramsError(res.error.message);
    } else {
      setPrograms(res.data || []);
    }
    setProgramsLoading(false);
  }, [isAdmin, service]);

  const loadBillHistory = useCallback(async () => {
    if (!isAdmin) return;
    setHistoryLoading(true);
    setHistoryError('');
    const [rcptRes, stockRes, colRes] = await Promise.all([
      service.listFabricReceipts({ status: 'ALL' }),
      godownService.listGodownStock(),
      colorService.listAllProgramColors(),
    ]);
    if (rcptRes.error) {
      setReceipts([]);
      setHistoryError(rcptRes.error.message || 'Unable to load Bill History.');
    } else {
      setReceipts(rcptRes.data || []);
    }
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setAllProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setHistoryLoading(false);
  }, [isAdmin, service, godownService, colorService]);

  useEffect(() => {
    loadPrograms();
    loadBillHistory();
  }, [loadPrograms, loadBillHistory, programsVersion]);

  const bills = React.useMemo(
    () => groupReceiptsByBill(receipts, godownRows, allProgramColors),
    [receipts, godownRows, allProgramColors]
  );

  // Detect if entered (Supplier + Bill Number) already exists in Bill History
  const matchingExistingBill = React.useMemo(() => {
    if (addingToBillKey) return null;
    const s = supplierName.trim().toLowerCase();
    const b = billNumber.trim().toLowerCase();
    if (!s || !b) return null;
    return bills.find((bill) => bill.key === `${s}::${b}`) || null;
  }, [addingToBillKey, supplierName, billNumber, bills]);

  const handleStartAddToExistingBill = (bill) => {
    if (!bill) return;
    setSupplierName(bill.supplier_name);
    setBillNumber(bill.bill_number);
    setBillDate(bill.bill_date || bill.receipt_date || todayIso());
    setReceiptDate(bill.receipt_date || todayIso());
    setAddingToBillKey(bill.key);
    setLines([createEmptyLine('')]);
    setHeaderErrors({});
    setLineErrors([]);
    setSubmitError('');
    setSuccessMsg('');
    setActiveTab('NEW');
  };

  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 560, mx: 'auto', py: 6, px: 3 }}>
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
                Only an active Admin can record new fabric receipts.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const parsedByLine = lines.map((l) => parseRollMetersInput(l.rollMetersText));
  const totalRolls = parsedByLine.reduce((sum, p) => sum + (p.valid ? p.rollCount : 0), 0);
  const totalMeters = parsedByLine.reduce((sum, p) => sum + (p.valid ? p.totalMeters : 0), 0);

  const pendingLineCount = lines.filter((l) => !l.programId).length;

  const updateLine = (idx, field, value) => {
    setLines((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
    if (lineErrors[idx]?.[field] || (field === 'rollMetersText' && lineErrors[idx]?.meterQty)) {
      setLineErrors((prev) =>
        prev.map((e, i) =>
          i === idx
            ? {
              ...e,
              [field]: '',
              ...(field === 'rollMetersText' ? { meterQty: '', rollMetersText: '' } : {}),
            }
            : e
        )
      );
    }
    if (submitError) setSubmitError('');
  };

  const handleAddLine = () => {
    const lastProgramId = lines.length > 0 ? lines[lines.length - 1].programId : '';
    setLines((prev) => [...prev, createEmptyLine(lastProgramId)]);
  };

  const handleRemoveLine = (idx) => {
    if (lines.length <= 1) return;
    setLines((prev) => prev.filter((_, i) => i !== idx));
    setLineErrors((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleOpenQuickProgram = (lineIdx = null) => {
    setProgTargetLineIdx(lineIdx);
    setProgForm({
      programCode: '',
      baseDesignNo: '',
      partyName: '',
      programDate: receiptDate || todayIso(),
      notes: '',
    });
    setProgFieldErrors({});
    setProgSubmitError('');
    setProgDialogOpen(true);
  };

  const handleProgramChange = (idx, nextProgramId) => {
    if (nextProgramId === '__NEW__') {
      handleOpenQuickProgram(idx);
      return;
    }
    setLines((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
            ...item,
            programId: nextProgramId,
            programColorId: '',
            colorNo: nextProgramId ? '' : item.colorNo,
            colorName: nextProgramId ? '' : item.colorName,
          }
          : item
      )
    );
    if (nextProgramId) {
      loadColorsForProgram(nextProgramId);
    }
  };

  const handleOpenAddColor = (idx, programId) => {
    setColorTargetLineIdx(idx);
    setColorTargetProgramId(programId);
    setNewColorNo('');
    setNewColorName('');
    setColorFieldErrors({});
    setColorSubmitError('');
    setColorDialogOpen(true);
  };

  const handleCreateColorSubmit = async (event) => {
    event.preventDefault();
    if (colorSubmitting || !colorTargetProgramId) return;
    setColorSubmitError('');
    const existing = colorsByProgram[colorTargetProgramId] || [];
    const validation = validateProgramColorInput(
      { programId: colorTargetProgramId, colorNo: newColorNo, colorName: newColorName },
      { existingColors: existing }
    );
    if (!validation.valid) {
      setColorFieldErrors(validation.errors);
      return;
    }
    setColorSubmitting(true);
    try {
      const res = await colorService.createProgramColor(
        { programId: colorTargetProgramId, colorNo: newColorNo, colorName: newColorName },
        { existingColors: existing }
      );
      if (!res.success) {
        setColorFieldErrors(res.fieldErrors || {});
        setColorSubmitError(res.error || 'Unable to add Color.');
        return;
      }
      await loadColorsForProgram(colorTargetProgramId);
      if (colorTargetLineIdx !== null && res.data?.id) {
        setLines((prev) =>
          prev.map((item, i) =>
            i === colorTargetLineIdx
              ? {
                ...item,
                programColorId: res.data.id,
                colorNo: res.data.color_no || '',
                colorName: res.data.color_name || '',
              }
              : item
          )
        );
      }
      setColorDialogOpen(false);
    } finally {
      setColorSubmitting(false);
    }
  };

  const handleSelectProgramColor = (idx, programId, selectedColorId) => {
    if (selectedColorId === '__NEW_COLOR__') {
      handleOpenAddColor(idx, programId);
      return;
    }
    const list = colorsByProgram[programId] || [];
    const found = list.find((c) => c.id === selectedColorId);
    setLines((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
            ...item,
            programColorId: found ? found.id : '',
            colorNo: found?.color_no || '',
            colorName: found?.color_name || '',
          }
          : item
      )
    );
    if (lineErrors[idx]?.colorName) {
      setLineErrors((prev) =>
        prev.map((e, i) => (i === idx ? { ...e, colorName: '' } : e))
      );
    }
  };

  const handleCreateQuickProgram = async (event) => {
    event.preventDefault();
    if (progSubmitting) return;
    setProgSubmitError('');
    const validation = validateQuickProgramInput(progForm);
    if (!validation.valid) {
      setProgFieldErrors(validation.errors);
      return;
    }
    setProgSubmitting(true);
    try {
      const res = await service.createQuickProgram(validation.sanitized);
      if (!res.success) {
        setProgFieldErrors(res.fieldErrors || {});
        setProgSubmitError(res.error || 'Unable to create Program.');
        return;
      }
      await loadPrograms();
      if (typeof onProgramsChanged === 'function') {
        onProgramsChanged(res.data);
      }
      if (progTargetLineIdx !== null && res.data?.id) {
        updateLine(progTargetLineIdx, 'programId', res.data.id);
      }
      setProgDialogOpen(false);
    } finally {
      setProgSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    setSubmitError('');
    setSuccessMsg('');

    const payload = {
      supplierName,
      billNumber,
      billDate,
      receiptDate,
      lines,
    };

    const validation = validateFabricBillInput(payload);
    if (!validation.valid) {
      setHeaderErrors(validation.headerErrors);
      setLineErrors(validation.lineErrors);
      return;
    }

    setHeaderErrors({});
    setLineErrors([]);
    setSubmitting(true);
    try {
      const res = await service.createFabricBillReceipts(payload);
      if (!res.success) {
        setHeaderErrors(res.headerErrors || {});
        setLineErrors(res.lineErrors || []);
        setSubmitError(res.error || 'Unable to save fabric bill.');
        return;
      }

      const savedCount = res.data.length;
      const savedRolls = res.data.reduce((sum, r) => sum + Number(r.roll_count || r.roll_meters?.length || 1), 0);
      const savedPending = res.data.filter((r) => r.status === 'PENDING').length;
      const savedBillKey = `${supplierName.trim().toLowerCase()}::${billNumber.trim().toLowerCase()}`;
      setSuccessMsg(
        `Saved ${savedCount} fabric line(s) (${savedRolls} individual roll meter entry/entries) for bill ${billNumber.trim()}` +
          (savedPending > 0 ? ` (${savedPending} placed in Pending Stock).` : '.')
      );
      const wasAddingToExisting = Boolean(addingToBillKey);
      setAddingToBillKey(null);
      if (!wasAddingToExisting) {
        setBillNumber('');
      }
      setLines([createEmptyLine('')]);
      await loadBillHistory();
      if (wasAddingToExisting) {
        setSelectedBillKey(savedBillKey);
        setActiveTab('HISTORY');
      }
      if (typeof onSaved === 'function') {
        onSaved(res.data);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto', pb: 12 }}>
      <datalist id="fabric-type-suggestions">
        {SUGGESTED_FABRIC_TYPES.map((ft) => (
          <option key={ft} value={ft} />
        ))}
      </datalist>

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1" color="text.primary">
            Fabric Entry
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            One bill can include multiple colors, multiple Programs, or unassigned Pending Stock.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
          <Chip size="small" label={`${lines.length} line(s)`} variant="outlined" />
          <Chip size="small" label={`${totalRolls} roll(s)`} variant="outlined" />
          <Chip
            size="small"
            label={`${totalMeters.toFixed(2)} m`}
            color="primary"
          />
          {pendingLineCount > 0 && (
            <Chip
              size="small"
              label={`${pendingLineCount} Pending`}
              color="warning"
              variant="outlined"
            />
          )}
        </Stack>
      </Stack>

      {programsError && (
        <Alert severity="warning" sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {programsError}
        </Alert>
      )}

      {colorLoadError && (
        <Alert severity="info" sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {colorLoadError}
        </Alert>
      )}

      {successMsg && (
        <Alert
          severity="success"
          onClose={() => setSuccessMsg('')}
          sx={{ mb: 3, fontSize: '0.8125rem' }}
        >
          {successMsg}
        </Alert>
      )}

      {submitError && (
        <Alert severity="error" role="alert" sx={{ mb: 3, fontSize: '0.8125rem' }}>
          {submitError}
        </Alert>
      )}

      {/* Two Main Tabs: New Fabric Entry | Bill History */}
      <Card variant="outlined" sx={{ mb: 2.5 }}>
        <Tabs
          value={activeTab}
          onChange={(_e, next) => {
            setActiveTab(next);
            if (next === 'HISTORY') {
              loadBillHistory();
            }
          }}
          sx={{ px: 1 }}
        >
          <Tab value="NEW" label="New Fabric Entry" sx={{ textTransform: 'none', fontWeight: 600 }} />
          <Tab value="HISTORY" label={`Bill History (${bills.length})`} sx={{ textTransform: 'none', fontWeight: 600 }} />
        </Tabs>
      </Card>

      {activeTab === 'HISTORY' ? (
        <BillHistoryPanel
          bills={bills}
          loading={historyLoading}
          error={historyError}
          selectedBillKey={selectedBillKey}
          onSelectBill={(key) => setSelectedBillKey(key)}
          onBackToHistory={() => setSelectedBillKey(null)}
          onRefresh={loadBillHistory}
          onAddMoreFabric={handleStartAddToExistingBill}
          isAdmin={isAdmin}
        />
      ) : (
      <Box component="form" onSubmit={handleSubmit} noValidate>
        {addingToBillKey && (
          <Alert
            severity="info"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  setAddingToBillKey(null);
                  setBillNumber('');
                  setSupplierName('');
                }}
              >
                Cancel
              </Button>
            }
            sx={{ mb: 2, fontSize: '0.8125rem' }}
          >
            Adding more fabric entries under existing <strong>Bill {billNumber}</strong> ({supplierName}). Existing bill details stay unchanged.
          </Alert>
        )}

        {matchingExistingBill && (
          <Alert
            severity="warning"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => handleStartAddToExistingBill(matchingExistingBill)}
              >
                Add to Existing Bill
              </Button>
            }
            sx={{ mb: 2, fontSize: '0.8125rem' }}
          >
            Bill <strong>{matchingExistingBill.bill_number}</strong> for <strong>{matchingExistingBill.supplier_name}</strong> already exists ({matchingExistingBill.entry_count} entries, {matchingExistingBill.total_rolls} rolls). Add more fabric entries to it without duplicating the bill header.
          </Alert>
        )}

        {/* Bill Header */}
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 3, sm: 4 }, '&:last-child': { pb: { xs: 3, sm: 4 } } }}>
            <Typography variant="body1" sx={{ fontWeight: 700, mb: 2.5 }}>
              Bill Details
            </Typography>
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, sm: 3 }}>
                <TextField
                  id="fabric-supplier-name"
                  label="Supplier Name"
                  fullWidth
                  required
                  value={supplierName}
                  onChange={(e) => {
                    setSupplierName(e.target.value);
                    if (headerErrors.supplierName) setHeaderErrors((p) => ({ ...p, supplierName: '' }));
                  }}
                  error={Boolean(headerErrors.supplierName)}
                  helperText={headerErrors.supplierName || ''}
                  disabled={submitting || Boolean(addingToBillKey)}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 3 }}>
                <TextField
                  id="fabric-bill-number"
                  label="Bill Number"
                  fullWidth
                  required
                  value={billNumber}
                  onChange={(e) => {
                    setBillNumber(e.target.value);
                    if (headerErrors.billNumber) setHeaderErrors((p) => ({ ...p, billNumber: '' }));
                  }}
                  error={Boolean(headerErrors.billNumber)}
                  helperText={headerErrors.billNumber || ''}
                  disabled={submitting || Boolean(addingToBillKey)}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 6, sm: 3 }}>
                <TextField
                  id="fabric-bill-date"
                  label="Bill Date"
                  type="date"
                  fullWidth
                  value={billDate}
                  onChange={(e) => {
                    setBillDate(e.target.value);
                    if (headerErrors.billDate) setHeaderErrors((p) => ({ ...p, billDate: '' }));
                  }}
                  error={Boolean(headerErrors.billDate)}
                  helperText={headerErrors.billDate || ''}
                  disabled={submitting || Boolean(addingToBillKey)}
                  slotProps={{ inputLabel: { shrink: true } }}
                  sx={FIELD_SX}
                />
              </Grid>

              <Grid size={{ xs: 6, sm: 3 }}>
                <TextField
                  id="fabric-receipt-date"
                  label="Received Date"
                  type="date"
                  fullWidth
                  required
                  value={receiptDate}
                  onChange={(e) => {
                    setReceiptDate(e.target.value);
                    if (headerErrors.receiptDate) setHeaderErrors((p) => ({ ...p, receiptDate: '' }));
                  }}
                  error={Boolean(headerErrors.receiptDate)}
                  helperText={headerErrors.receiptDate || ''}
                  disabled={submitting || Boolean(addingToBillKey)}
                  slotProps={{ inputLabel: { shrink: true } }}
                  sx={FIELD_SX}
                />
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        {/* Independent Receipt Lines */}
        <Stack spacing={2} sx={{ mb: 3 }}>
          <Stack
            direction="row"
            sx={{ justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Typography variant="body1" sx={{ fontWeight: 700 }}>
              Received Colors / Meter Lines
            </Typography>
            <Button
              type="button"
              size="small"
              variant="outlined"
              onClick={() => handleOpenQuickProgram(null)}
              disabled={submitting}
              sx={{ minHeight: 34 }}
            >
              + New Design
            </Button>
          </Stack>

          {lines.map((line, idx) => {
            const err = lineErrors[idx] || {};
            const isPending = !line.programId;
            const parsedLine = parsedByLine[idx];
            const hasTypedMeters = Boolean((line.rollMetersText || '').trim());
            const lineTotal = parsedLine.valid ? parsedLine.totalMeters : 0;
            const validRollCount = parsedLine.valid ? parsedLine.rollCount : 0;
            const rollInputError = err.rollMetersText || err.meterQty || (hasTypedMeters && !parsedLine.valid ? parsedLine.error : '');
            return (
              <Card
                key={line.key}
                sx={{
                  borderLeft: '3px solid',
                  borderLeftColor: isPending ? 'warning.main' : 'primary.main',
                }}
              >
                <CardContent sx={{ p: { xs: 2.5, sm: 3 }, '&:last-child': { pb: { xs: 2.5, sm: 3 } } }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}
                  >
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        Line {idx + 1}
                      </Typography>
                      <Chip
                        size="small"
                        label={isPending ? 'Pending Stock' : 'Assigned'}
                        color={isPending ? 'warning' : 'success'}
                        variant="outlined"
                      />
                      <Chip
                        size="small"
                        label={`Total: ${lineTotal.toFixed(2)} m (${validRollCount} roll${validRollCount === 1 ? '' : 's'})`}
                        color="primary"
                        variant="outlined"
                      />
                    </Stack>

                    {lines.length > 1 && (
                      <IconButton
                        size="small"
                        color="error"
                        aria-label={`Remove line ${idx + 1}`}
                        onClick={() => handleRemoveLine(idx)}
                        disabled={submitting}
                        sx={{ minWidth: 36, minHeight: 36 }}
                      >
                        <DeleteOutlineOutlinedIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>

                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                      <TextField
                        label="Design Number"
                        select
                        fullWidth
                        value={line.programId}
                        onChange={(e) => handleProgramChange(idx, e.target.value)}
                        disabled={submitting || programsLoading}
                        helperText={
                          isPending
                            ? 'Saved to Pending Stock (assign later)'
                            : 'Strictly isolated to selected Program'
                        }
                        sx={FIELD_SX}
                      >
                        <MenuItem value="">
                          <em>Pending Stock (Assign Later)</em>
                        </MenuItem>
                        {programs.map((p) => (
                          <MenuItem key={p.id} value={p.id}>
                            {p.program_code}
                            {p.party_name ? ` — ${p.party_name}` : ''}
                          </MenuItem>
                        ))}
                        <Divider />
                        <MenuItem value="__NEW__">
                          + Create New Program Code...
                        </MenuItem>
                      </TextField>
                    </Grid>

                    {!isPending ? (
                      <Grid size={{ xs: 12, sm: 6, md: 5 }}>
                        <TextField
                          label="Program Color"
                          select
                          fullWidth
                          required
                          value={line.programColorId}
                          onChange={(e) => handleSelectProgramColor(idx, line.programId, e.target.value)}
                          error={Boolean(err.colorName)}
                          helperText={
                            err.colorName ||
                            'Select an existing Color or add a new Color for this Program'
                          }
                          disabled={submitting}
                          sx={FIELD_SX}
                        >
                          <MenuItem value="">
                            <em>Select a Color...</em>
                          </MenuItem>
                          {(colorsByProgram[line.programId] || []).map((c) => (
                            <MenuItem key={c.id} value={c.id}>
                              {formatColorLabel(c)}
                            </MenuItem>
                          ))}
                          <Divider />
                          <MenuItem value="__NEW_COLOR__">
                            + Add New Color to Program...
                          </MenuItem>
                        </TextField>
                      </Grid>
                    ) : (
                      <>
                        <Grid size={{ xs: 5, sm: 3, md: 2 }}>
                          <TextField
                            label="Color No."
                            placeholder="Optional"
                            fullWidth
                            value={line.colorNo}
                            onChange={(e) => updateLine(idx, 'colorNo', e.target.value)}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>

                        <Grid size={{ xs: 7, sm: 3, md: 3 }}>
                          <TextField
                            label="Color Name"
                            fullWidth
                            required
                            value={line.colorName}
                            onChange={(e) => updateLine(idx, 'colorName', e.target.value)}
                            error={Boolean(err.colorName)}
                            helperText={err.colorName || 'Preserved until assigned'}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>
                      </>
                    )}

                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <TextField
                        label="Fabric Type"
                        placeholder="e.g., Coral, Roman"
                        fullWidth
                        required
                        value={line.fabricType}
                        onChange={(e) => updateLine(idx, 'fabricType', e.target.value)}
                        error={Boolean(err.fabricType)}
                        helperText={err.fabricType || ''}
                        disabled={submitting}
                        slotProps={{ htmlInput: { list: 'fabric-type-suggestions' } }}
                        sx={FIELD_SX}
                      />
                    </Grid>

                    {/* Single Compact Individual Roll Meters Input (NO Roll Number!) */}
                    <Grid size={{ xs: 12 }}>
                      <TextField
                        id={`fabric-roll-meters-${idx}`}
                        label="Roll Meters (space or comma separated)"
                        placeholder="e.g., 90 42 100 10 or 75.50, 100.50, 80"
                        fullWidth
                        required
                        value={line.rollMetersText}
                        onChange={(e) => updateLine(idx, 'rollMetersText', e.target.value)}
                        error={Boolean(rollInputError)}
                        helperText={
                          rollInputError ||
                          (parsedLine.valid
                            ? `${parsedLine.rollCount} roll(s): ${formatRollMetersExpression(parsedLine.meters)}`
                            : 'Enter each roll meter separated by spaces or commas (no roll number needed).')
                        }
                        disabled={submitting}
                        slotProps={{
                          htmlInput: { inputMode: 'text', autoComplete: 'off' },
                        }}
                        sx={FIELD_SX}
                      />
                    </Grid>

                    <Grid size={{ xs: 12 }}>
                      <TextField
                        label="Remarks (Optional)"
                        fullWidth
                        value={line.remarks}
                        onChange={(e) => updateLine(idx, 'remarks', e.target.value)}
                        disabled={submitting}
                        sx={FIELD_SX}
                      />
                    </Grid>
                  </Grid>
                </CardContent>
              </Card>
            );
          })}
        </Stack>

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' } }}
        >
          <Button
            type="button"
            variant="outlined"
            startIcon={<AddOutlinedIcon />}
            onClick={handleAddLine}
            disabled={submitting}
            sx={{ minHeight: 42 }}
          >
            Add Color / Line
          </Button>

          <Button
            type="submit"
            variant="contained"
            startIcon={<SaveOutlinedIcon />}
            disabled={submitting}
            aria-busy={submitting}
            sx={{ minHeight: 42, px: 5 }}
          >
            {submitting
              ? 'Saving...'
              : `Save Bill (${lines.length} line${lines.length === 1 ? '' : 's'} · ${totalMeters.toFixed(2)} m)`}
          </Button>
        </Stack>
      </Box>
      )}

      {/* Quick Create Program Dialog */}
      <Dialog
        open={progDialogOpen}
        onClose={() => !progSubmitting && setProgDialogOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        <Box component="form" onSubmit={handleCreateQuickProgram} noValidate>
          <DialogTitle>New Design Number</DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ pt: 1 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Each Program (e.g., <strong>2005</strong>, <strong>2005-2</strong>, <strong>2005-3</strong>) is stored separately and never merged.
              </Alert>

              {progSubmitError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                  {progSubmitError}
                </Alert>
              )}

              <TextField
                label="Design Number"
                placeholder="e.g., 2005 or 2005-2"
                fullWidth
                required
                value={progForm.programCode}
                onChange={(e) => {
                  setProgForm((p) => ({ ...p, programCode: e.target.value }));
                  if (progFieldErrors.programCode) setProgFieldErrors((p) => ({ ...p, programCode: '' }));
                }}
                error={Boolean(progFieldErrors.programCode)}
                helperText={progFieldErrors.programCode || ''}
                disabled={progSubmitting}
                sx={FIELD_SX}
              />

              <TextField
                label="Base Design No. (Optional)"
                placeholder="Defaults to Design Number"
                fullWidth
                value={progForm.baseDesignNo}
                onChange={(e) => setProgForm((p) => ({ ...p, baseDesignNo: e.target.value }))}
                disabled={progSubmitting}
                sx={FIELD_SX}
              />

              <TextField
                label="Party Name (Optional)"
                fullWidth
                value={progForm.partyName}
                onChange={(e) => setProgForm((p) => ({ ...p, partyName: e.target.value }))}
                disabled={progSubmitting}
                sx={FIELD_SX}
              />

              <TextField
                label="Program Date"
                type="date"
                fullWidth
                value={progForm.programDate}
                onChange={(e) => setProgForm((p) => ({ ...p, programDate: e.target.value }))}
                slotProps={{ inputLabel: { shrink: true } }}
                disabled={progSubmitting}
                sx={FIELD_SX}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 5, pb: 4 }}>
            <Button onClick={() => setProgDialogOpen(false)} disabled={progSubmitting} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={progSubmitting}>
              {progSubmitting ? 'Creating...' : 'Create Design'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Inline Add Color Dialog (Scoped strictly to selected Program) */}
      <Dialog
        open={colorDialogOpen}
        onClose={() => !colorSubmitting && setColorDialogOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        <Box component="form" onSubmit={handleCreateColorSubmit} noValidate>
          <DialogTitle>Add Color to Program</DialogTitle>
          <DialogContent>
            <Stack spacing={3} sx={{ pt: 1 }}>
              <Alert severity="info" sx={{ fontSize: '0.75rem' }}>
                Adds a new Color strictly under{' '}
                <strong>
                  {programs.find((p) => p.id === colorTargetProgramId)?.program_code || 'selected Program'}
                </strong>
                . Never shared across Programs.
              </Alert>

              {colorSubmitError && (
                <Alert severity="error" role="alert" sx={{ fontSize: '0.8125rem' }}>
                  {colorSubmitError}
                </Alert>
              )}

              <TextField
                label="Color Number (Optional)"
                placeholder="e.g., 101"
                fullWidth
                value={newColorNo}
                onChange={(e) => {
                  setNewColorNo(e.target.value);
                  if (colorFieldErrors.colorNo) setColorFieldErrors((p) => ({ ...p, colorNo: '' }));
                }}
                error={Boolean(colorFieldErrors.colorNo)}
                helperText={colorFieldErrors.colorNo || ''}
                disabled={colorSubmitting}
                sx={FIELD_SX}
              />

              <TextField
                label="Color Name"
                placeholder="e.g., Red, Navy Blue"
                fullWidth
                required
                value={newColorName}
                onChange={(e) => {
                  setNewColorName(e.target.value);
                  if (colorFieldErrors.colorName) setColorFieldErrors((p) => ({ ...p, colorName: '' }));
                }}
                error={Boolean(colorFieldErrors.colorName)}
                helperText={colorFieldErrors.colorName || ''}
                disabled={colorSubmitting}
                sx={FIELD_SX}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 5, pb: 4 }}>
            <Button onClick={() => setColorDialogOpen(false)} disabled={colorSubmitting} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={colorSubmitting}>
              {colorSubmitting ? 'Adding...' : 'Add Color'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
