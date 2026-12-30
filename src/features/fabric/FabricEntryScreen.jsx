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
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import {
  ERP_TONES,
  NextStepBanner,
  PageHeader,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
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
import defaultNeckDupattaService from '../../services/neckDupattaService.js';
import BillHistoryPanel from './BillHistoryPanel.jsx';
import DeleteFabricReceiptDialog from './DeleteFabricReceiptDialog.jsx';
import EditFabricReceiptDialog from './EditFabricReceiptDialog.jsx';

const FIELD_SX = {
  '& .MuiOutlinedInput-root': {
    backgroundColor: '#FFFFFF',
  },
  '& .MuiOutlinedInput-input, & .MuiOutlinedInput-input:focus': {
    border: 'none',
    boxShadow: 'none',
    backgroundColor: 'transparent',
    padding: '10px 13px',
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
  neckDupattaService = defaultNeckDupattaService,
  defaultProgramId = '',
  programsVersion = 0,
  onProgramsChanged,
  onSaved,
  onNavigate,
}) {
  const isAdmin = role === 'ADMIN';

  // Two tabs: New Fabric Entry | Bill History (+ nested Bill Detail via selectedBillKey)
  const [activeTab, setActiveTab] = useState('NEW'); // 'NEW' | 'HISTORY'
  const [receipts, setReceipts] = useState([]);
  const [godownRows, setGodownRows] = useState([]);
  const [allProgramColors, setAllProgramColors] = useState([]);
  const [issues, setIssues] = useState([]);
  const [editTarget, setEditTarget] = useState(null); // { receipt, isIssued }
  const [deleteTarget, setDeleteTarget] = useState(null); // { receipt, isIssued }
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
    const [rcptRes, stockRes, colRes, issueRes] = await Promise.all([
      service.listFabricReceipts({ status: 'ALL' }),
      godownService.listGodownStock(),
      colorService.listAllProgramColors(),
      typeof neckDupattaService?.listIssues === 'function'
        ? neckDupattaService.listIssues()
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (rcptRes.error) {
      setReceipts([]);
      setHistoryError(rcptRes.error.message || 'Unable to load Bill History.');
    } else {
      setReceipts(rcptRes.data || []);
    }
    setGodownRows(stockRes?.error ? [] : (stockRes?.data || []));
    setAllProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setHistoryLoading(false);
  }, [isAdmin, service, godownService, colorService, neckDupattaService]);

  useEffect(() => {
    loadPrograms();
    loadBillHistory();
  }, [loadPrograms, loadBillHistory, programsVersion]);

  const bills = React.useMemo(
    () => groupReceiptsByBill(receipts, godownRows, allProgramColors, programs),
    [receipts, godownRows, allProgramColors, programs]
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
        setSubmitError(friendlyErrorMessage(res.error, 'Could not save this fabric bill. Please check the highlighted fields.'));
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
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      <datalist id="fabric-type-suggestions">
        {SUGGESTED_FABRIC_TYPES.map((ft) => (
          <option key={ft} value={ft} />
        ))}
      </datalist>

      <PageHeader
        icon={<Inventory2OutlinedIcon fontSize="small" />}
        title="Fabric Entry"
        subtitle="Add incoming fabric bills with roll meters, or check Bill History."
        tone="blue"
        badges={
          activeTab === 'NEW' ? (
            <>
              <StatusPill label={`${lines.length} line(s)`} tone="neutral" variant="outlined" />
              <StatusPill label={`${totalRolls} roll(s)`} tone="lavender" variant="outlined" />
              <StatusPill label={`${totalMeters.toFixed(2)} m`} tone="blue" />
              {pendingLineCount > 0 && (
                <StatusPill label={`${pendingLineCount} Pending`} tone="amber" />
              )}
            </>
          ) : null
        }
      />

      {programsError && (
        <Alert severity="warning" sx={{ mb: 1.25, fontSize: '0.8125rem' }}>
          {programsError}
        </Alert>
      )}

      {colorLoadError && (
        <Alert severity="info" sx={{ mb: 1.25, fontSize: '0.8125rem' }}>
          {colorLoadError}
        </Alert>
      )}

      {successMsg && (
        <NextStepBanner
          title="Fabric Bill Saved"
          description={successMsg}
          onClose={() => setSuccessMsg('')}
          actions={[
            {
              label: 'View Bill History',
              onClick: () => {
                setActiveTab('HISTORY');
                loadBillHistory();
              },
            },
            ...(typeof onNavigate === 'function'
              ? [
                {
                  label: 'Check Godown',
                  onClick: () => onNavigate('godown'),
                },
                {
                  label: 'Issue Material',
                  onClick: () => onNavigate('issue-material'),
                },
              ]
              : []),
          ]}
        />
      )}

      {submitError && (
        <Alert severity="error" role="alert" sx={{ mb: 1.25, fontSize: '0.8125rem' }}>
          {submitError}
        </Alert>
      )}

      {/* Two Main Tabs: New Fabric Entry | Bill History */}
      <Card variant="outlined" sx={{ mb: 1.5 }}>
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
          onEditEntry={(receipt, isIssued) => setEditTarget({ receipt, isIssued })}
          onDeleteEntry={(receipt, isIssued) => setDeleteTarget({ receipt, isIssued })}
          issues={issues}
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

        {/* 1. BILL INFORMATION SECTION */}
        <SectionCard
          title="1. Bill Information"
          subtitle="Supplier, Bill Number, and dates (* required)."
          headerTone="blue"
          sx={{ mb: 2 }}
          contentSx={{ p: { xs: 1.6, sm: 2.25 }, '&:last-child': { pb: { xs: 1.6, sm: 2.25 } } }}
        >
          <Grid container spacing={1.75}>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                id="fabric-supplier-name"
                label="Supplier Name"
                placeholder="Enter supplier name"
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

            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                id="fabric-bill-number"
                label="Bill Number"
                placeholder="e.g., 520 or Z-520"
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

            <Grid size={{ xs: 12, sm: 6 }}>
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

            <Grid size={{ xs: 12, sm: 6 }}>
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
        </SectionCard>

        {/* 2. FABRIC ENTRIES SECTION */}
        <Stack spacing={1.75} sx={{ mb: 2 }}>
          <Stack
            direction="row"
            sx={{ justifyContent: 'space-between', alignItems: 'center', px: 0.25, gap: 1 }}
          >
            <Box>
              <Typography variant="h4" component="h2" sx={{ fontWeight: 800, color: '#172033', fontSize: '1rem' }}>
                2. Fabric Entries ({lines.length})
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Add one entry per Design, Color &amp; Fabric Type.
              </Typography>
            </Box>
            <Button
              type="button"
              size="small"
              variant="outlined"
              color="primary"
              onClick={() => handleOpenQuickProgram(null)}
              disabled={submitting}
              sx={{ minHeight: 34, whiteSpace: 'nowrap', backgroundColor: '#FFFFFF' }}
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
                  overflow: 'clip',
                  borderLeft: `4px solid ${isPending ? '#D99024' : '#168C83'}`,
                }}
              >
                {/* Entry Header */}
                <Box
                  sx={{
                    px: { xs: 1.6, sm: 2.25 },
                    py: 1.1,
                    backgroundColor: isPending ? '#FDF6E9' : '#F8F9FC',
                    borderBottom: '1px solid',
                    borderColor: isPending ? '#F0CC88' : '#E4E8F0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 1,
                  }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Box
                      sx={{
                        width: 26,
                        height: 26,
                        borderRadius: '8px',
                        backgroundColor: isPending ? '#D99024' : '#3346A8',
                        color: '#FFFFFF',
                        fontWeight: 800,
                        fontSize: '0.78rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {idx + 1}
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033' }}>
                      Entry {idx + 1}
                    </Typography>
                    <StatusPill
                      label={isPending ? 'Pending Stock' : 'Assigned'}
                      tone={isPending ? 'amber' : 'lavender'}
                    />
                  </Stack>

                  {lines.length > 1 && (
                    <Button
                      size="small"
                      color="error"
                      startIcon={<DeleteOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
                      onClick={() => handleRemoveLine(idx)}
                      disabled={submitting}
                      sx={{ minHeight: 30, px: 1, fontSize: '0.74rem' }}
                    >
                      Remove
                    </Button>
                  )}
                </Box>

                <CardContent sx={{ p: { xs: 1.6, sm: 2.25 }, '&:last-child': { pb: { xs: 1.6, sm: 2.25 } } }}>
                  <Grid container spacing={1.75}>
                    <Grid size={{ xs: 12, sm: 6 }}>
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
                            : 'Saved directly under this Design'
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
                          + Create New Design...
                        </MenuItem>
                      </TextField>
                    </Grid>

                    {!isPending ? (
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                          label="Color"
                          select
                          fullWidth
                          required
                          value={line.programColorId}
                          onChange={(e) => handleSelectProgramColor(idx, line.programId, e.target.value)}
                          error={Boolean(err.colorName)}
                          helperText={
                            err.colorName ||
                            'Choose a Color or "+ Add New Color"'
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
                            + Add New Color to Design...
                          </MenuItem>
                        </TextField>
                      </Grid>
                    ) : (
                      <>
                        <Grid size={{ xs: 12, sm: 3 }}>
                          <TextField
                            label="Color Number (Optional)"
                            placeholder="e.g., 101"
                            fullWidth
                            value={line.colorNo}
                            onChange={(e) => updateLine(idx, 'colorNo', e.target.value)}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>

                        <Grid size={{ xs: 12, sm: 3 }}>
                          <TextField
                            label="Color Name"
                            placeholder="e.g., Rani, Navy"
                            fullWidth
                            required
                            value={line.colorName}
                            onChange={(e) => updateLine(idx, 'colorName', e.target.value)}
                            error={Boolean(err.colorName)}
                            helperText={err.colorName || ''}
                            disabled={submitting}
                            sx={FIELD_SX}
                          />
                        </Grid>
                      </>
                    )}

                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        label="Fabric Type"
                        placeholder="e.g., Roman, Coral, Rayon"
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

                    {/* Roll Meters Input + Prominent Live Calculation Strip */}
                    <Grid size={{ xs: 12 }}>
                      <TextField
                        id={`fabric-roll-meters-${idx}`}
                        label="Roll Meters (space or comma separated)"
                        placeholder="90 42 100 10"
                        fullWidth
                        required
                        value={line.rollMetersText}
                        onChange={(e) => updateLine(idx, 'rollMetersText', e.target.value)}
                        error={Boolean(rollInputError)}
                        helperText={
                          rollInputError ||
                          (!parsedLine.valid ? 'Example: 90 42 100 10 or 75.5, 100.5, 80' : '')
                        }
                        disabled={submitting}
                        slotProps={{
                          htmlInput: { inputMode: 'text', autoComplete: 'off' },
                        }}
                        sx={FIELD_SX}
                      />

                      {parsedLine.valid && validRollCount > 0 && (
                        <Box
                          sx={{
                            mt: 1,
                            px: 1.4,
                            py: 1,
                            borderRadius: '12px',
                            backgroundColor: '#EDF8F7',
                            border: '1px solid #A5E1DB',
                          }}
                        >
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1, flexWrap: 'wrap', rowGap: 0.5 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700, color: '#117069' }}>
                              {validRollCount} {validRollCount === 1 ? 'Roll' : 'Rolls'} entered
                            </Typography>
                            <Typography variant="body1" sx={{ fontWeight: 800, color: '#117069', fontVariantNumeric: 'tabular-nums' }}>
                              Total: {lineTotal.toFixed(2)} m
                            </Typography>
                          </Stack>
                          <Stack direction="row" spacing={0.6} sx={{ flexWrap: 'wrap', rowGap: 0.5, mt: 0.75 }}>
                            {parsedLine.meters.map((m, mi) => (
                              <Box
                                key={`${line.key}-r-${mi}`}
                                sx={{
                                  px: 0.9,
                                  py: 0.2,
                                  borderRadius: '6px',
                                  backgroundColor: '#FFFFFF',
                                  border: '1px solid #A5E1DB',
                                  fontSize: '0.73rem',
                                  fontWeight: 700,
                                  color: '#172033',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {m} m
                              </Box>
                            ))}
                          </Stack>
                        </Box>
                      )}
                    </Grid>

                    <Grid size={{ xs: 12 }}>
                      <TextField
                        label="Remarks (Optional)"
                        placeholder="Optional note for this fabric entry..."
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

          {/* Clear Easy-to-Find Add Another Entry Button */}
          <Button
            type="button"
            variant="outlined"
            color="primary"
            fullWidth
            startIcon={<AddOutlinedIcon />}
            onClick={handleAddLine}
            disabled={submitting}
            sx={{
              minHeight: 46,
              borderRadius: '14px',
              borderStyle: 'dashed',
              borderWidth: '1.5px',
              backgroundColor: '#FFFFFF',
              fontWeight: 700,
              fontSize: '0.86rem',
            }}
          >
            Add Another Entry
          </Button>
        </Stack>

        {/* Clear Bill Total Summary Card */}
        <Box
          sx={{
            mb: 2,
            p: { xs: 1.5, sm: 2 },
            borderRadius: '16px',
            backgroundColor: '#EEF1FB',
            border: '1px solid #C5CEED',
          }}
        >
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#27378B', textTransform: 'uppercase', letterSpacing: '0.045em', display: 'block', mb: 1 }}>
            Bill Summary
          </Typography>
          <Grid container spacing={1}>
            <Grid size={{ xs: 4 }}>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>Entries</Typography>
              <Typography variant="h3" sx={{ fontWeight: 800, color: '#172033', fontVariantNumeric: 'tabular-nums' }}>
                {lines.length}
              </Typography>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>Total Rolls</Typography>
              <Typography variant="h3" sx={{ fontWeight: 800, color: '#168C83', fontVariantNumeric: 'tabular-nums' }}>
                {totalRolls}
              </Typography>
            </Grid>
            <Grid size={{ xs: 4 }}>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>Total Meters</Typography>
              <Typography variant="h3" sx={{ fontWeight: 800, color: '#3346A8', fontVariantNumeric: 'tabular-nums' }}>
                {totalMeters.toFixed(2)} m
              </Typography>
            </Grid>
          </Grid>
        </Box>

        {/* Sticky Mobile Save Bill Bar (stays cleanly above bottom nav) */}
        <Box
          sx={{
            position: { xs: 'sticky', md: 'static' },
            bottom: { xs: 'calc(62px + env(safe-area-inset-bottom, 0px))', md: 'auto' },
            zIndex: 10,
            mx: { xs: -1.25, md: 0 },
            px: { xs: 1.25, md: 0 },
            py: { xs: 1.1, md: 0 },
            backgroundColor: { xs: 'rgba(255, 255, 255, 0.97)', md: 'transparent' },
            backdropFilter: { xs: 'blur(12px)', md: 'none' },
            borderTop: { xs: '1px solid #C5CEED', md: 'none' },
            boxShadow: { xs: '0 -4px 14px rgba(23, 32, 51, 0.06)', md: 'none' },
          }}
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 800, color: '#172033', lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>
                {totalMeters.toFixed(2)} m
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {totalRolls} {totalRolls === 1 ? 'roll' : 'rolls'} · {lines.length} {lines.length === 1 ? 'entry' : 'entries'}
              </Typography>
            </Box>

            <Button
              type="submit"
              variant="contained"
              startIcon={<SaveOutlinedIcon fontSize="small" />}
              disabled={submitting}
              aria-busy={submitting}
              sx={{ minHeight: 44, px: { xs: 2.5, sm: 4 }, whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {submitting ? 'Saving...' : 'Save Bill'}
            </Button>
          </Stack>
        </Box>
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
          <DialogActions>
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
          <DialogTitle sx={{ backgroundColor: '#EEF1FB', color: '#27378B', borderBottom: '1px solid #C5CEED' }}>
            Add Color to Design
          </DialogTitle>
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
          <DialogActions>
            <Button onClick={() => setColorDialogOpen(false)} disabled={colorSubmitting} color="inherit">
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={colorSubmitting}>
              {colorSubmitting ? 'Adding...' : 'Add Color'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Safe Fabric Entry Edit & Delete Dialogs (Admin Only) */}
      <EditFabricReceiptDialog
        open={Boolean(editTarget)}
        receipt={editTarget?.receipt || null}
        isIssued={Boolean(editTarget?.isIssued)}
        programs={programs}
        allProgramColors={allProgramColors}
        service={service}
        onClose={() => setEditTarget(null)}
        onSaved={async (updated) => {
          setSuccessMsg(
            `Updated Fabric Entry on Bill ${updated?.bill_number || editTarget?.receipt?.bill_number || ''}. Stock balances refreshed.`
          );
          await loadBillHistory();
          onSaved?.(updated);
          onProgramsChanged?.();
        }}
      />

      <DeleteFabricReceiptDialog
        open={Boolean(deleteTarget)}
        receipt={deleteTarget?.receipt || null}
        isIssued={Boolean(deleteTarget?.isIssued)}
        service={service}
        onClose={() => setDeleteTarget(null)}
        onDeleted={async () => {
          setSuccessMsg(
            `Deleted single Fabric Entry from Bill ${deleteTarget?.receipt?.bill_number || ''}. Remaining bill entries are unchanged.`
          );
          await loadBillHistory();
          onSaved?.();
          onProgramsChanged?.();
        }}
      />
    </Box>
  );
}
