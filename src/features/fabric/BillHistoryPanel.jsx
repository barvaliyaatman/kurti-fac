import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  Divider,
  Grid,
  InputAdornment,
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
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import StarOutlinedIcon from '@mui/icons-material/StarOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  InfoDatum,
  LoadingState,
  SectionCard,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import { filterBills, hasIssuedStockForReceipt } from '../../services/fabricService.js';
import { formatDisplayDate } from '../../services/godownService.js';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

/**
 * Modern Bill History list + full Bill Detail page matching Design Detail (f707c07):
 *  - Search by Bill Number, Supplier Name, or Design Number
 *  - Bill Detail: Bill Header -> Design -> Color -> Fabric Type (Main/Other)
 *    with Received (Blue), Available (Green), and collapsible Roll Details.
 *  - Admin can click "Add More Fabric to This Bill".
 */
export default function BillHistoryPanel({
  bills = [],
  loading = false,
  error = '',
  selectedBillKey = null,
  onSelectBill,
  onBackToHistory,
  onRefresh,
  onAddMoreFabric,
  onEditEntry,
  onDeleteEntry,
  issues = [],
  isAdmin = false,
}) {
  const [search, setSearch] = useState('');
  const [designFilter, setDesignFilter] = useState('ALL');
  const [expandedRolls, setExpandedRolls] = useState(() => new Set());
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;

  const toggleRolls = (key) => {
    setExpandedRolls((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const filteredBills = useMemo(() => filterBills(bills, search), [bills, search]);

  React.useEffect(() => {
    setPage(1);
  }, [search]);

  const pagedBills = useMemo(
    () => filteredBills.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredBills, page]
  );

  const selectedBill = useMemo(
    () => (selectedBillKey ? bills.find((b) => b.key === selectedBillKey) || null : null),
    [bills, selectedBillKey]
  );

  React.useEffect(() => {
    setDesignFilter('ALL');
  }, [selectedBillKey]);

  // Full Bill Detail View
  if (selectedBill) {
    const visibleDesigns = designFilter === 'ALL'
      ? selectedBill.designs
      : selectedBill.designs.filter((d) => d.key === designFilter);
    return (
      <Stack spacing={1.25}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}
        >
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<ArrowBackOutlinedIcon fontSize="small" />}
            onClick={onBackToHistory}
            sx={{ alignSelf: { xs: 'flex-start', sm: 'auto' } }}
          >
            Back to Bill History
          </Button>
          {isAdmin && typeof onAddMoreFabric === 'function' && (
            <Button
              size="small"
              variant="contained"
              startIcon={<AddOutlinedIcon fontSize="small" />}
              onClick={() => onAddMoreFabric(selectedBill)}
            >
              Add More Fabric to This Bill
            </Button>
          )}
        </Stack>

        {/* Bill Summary Card */}
        <SectionCard
          title={`Bill ${selectedBill.bill_number}`}
          subtitle={selectedBill.supplier_name || 'Unknown Supplier'}
          icon={<ReceiptLongOutlinedIcon fontSize="small" />}
          headerTone="blue"
          headerRight={
            <StatusPill label={formatMeters(selectedBill.total_meters)} tone="blue" />
          }
        >
          <Grid container spacing={1.25}>
            <Grid size={{ xs: 6, sm: 3 }}>
              <InfoDatum
                icon={<StorefrontOutlinedIcon sx={{ fontSize: 13 }} />}
                label="Supplier Name"
                value={selectedBill.supplier_name || '—'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3 }}>
              <InfoDatum
                icon={<CalendarTodayOutlinedIcon sx={{ fontSize: 13 }} />}
                label="Bill Date"
                value={formatDisplayDate(selectedBill.bill_date)}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3 }}>
              <InfoDatum
                icon={<CalendarTodayOutlinedIcon sx={{ fontSize: 13 }} />}
                label="Received Date"
                value={formatDisplayDate(selectedBill.receipt_date)}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 3 }}>
              <InfoDatum
                icon={<LayersOutlinedIcon sx={{ fontSize: 13 }} />}
                label="Designs / Entries / Rolls"
                value={`${selectedBill.design_count} / ${selectedBill.entry_count} / ${selectedBill.total_rolls}`}
                valueColor={ERP_TONES.blue.value}
              />
            </Grid>
          </Grid>
        </SectionCard>

        {selectedBill.designs.length > 1 && (
          <Stack direction="row" spacing={0.6} sx={{ flexWrap: 'wrap', rowGap: 0.5, alignItems: 'center' }}>
            <Chip
              size="small"
              label={`All Designs (${selectedBill.designs.length})`}
              color={designFilter === 'ALL' ? 'primary' : 'default'}
              variant={designFilter === 'ALL' ? 'filled' : 'outlined'}
              clickable
              onClick={() => setDesignFilter('ALL')}
            />
            {selectedBill.designs.map((d) => (
              <Chip
                key={d.key}
                size="small"
                label={d.program_id ? `Design ${d.program_code}` : 'Pending Stock'}
                color={designFilter === d.key ? 'primary' : 'default'}
                variant={designFilter === d.key ? 'filled' : 'outlined'}
                clickable
                onClick={() => setDesignFilter(d.key)}
              />
            ))}
          </Stack>
        )}

        {/* Design -> Color -> Fabric Type -> Collapsible Roll Meters */}
        {visibleDesigns.map((d) => (
          <SectionCard
            key={d.key}
            title={d.program_id ? `Design ${d.program_code}` : 'Pending Stock (Unassigned)'}
            subtitle={d.party_name || ''}
            headerTone={d.program_id ? 'neutral' : 'amber'}
            accentBar={d.program_id ? ERP_TONES.blue.accent : ERP_TONES.amber.accent}
            headerRight={
              <StatusPill
                label={`${d.colors.length} ${d.colors.length === 1 ? 'Color' : 'Colors'}`}
                tone={d.program_id ? 'lavender' : 'amber'}
                variant="outlined"
              />
            }
          >
            <Stack spacing={1.25} divider={<Divider flexItem />}>
              {d.colors.map((c) => (
                <Box key={c.key}>
                  <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', mb: 0.75 }}>
                    {c.color_no ? `#${c.color_no} ` : ''}{c.color_name || '—'}
                  </Typography>

                  <Grid container spacing={1}>
                    {c.fabrics.map((fg) => {
                      const rollKey = `${selectedBill.key}::${d.key}::${c.key}::${fg.fabric_type_key}`;
                      const rollsOpen = expandedRolls.has(rollKey);
                      return (
                        <Grid key={fg.fabric_type_key} size={{ xs: 12, md: c.fabrics.length > 1 ? 6 : 12 }}>
                          <Box
                            sx={{
                              p: 1.15,
                              borderRadius: '10px',
                              border: '1px solid',
                              borderColor: fg.is_main_fabric ? ERP_TONES.green.strongBorder : '#e2e8f0',
                              backgroundColor: '#ffffff',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 0.85,
                              height: '100%',
                            }}
                          >
                            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                              <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a' }}>
                                {fg.fabric_type}
                              </Typography>
                              <StatusPill
                                icon={fg.is_main_fabric ? <StarOutlinedIcon sx={{ fontSize: 13 }} /> : undefined}
                                label={fg.is_main_fabric ? 'Main Fabric' : 'Other Fabric'}
                                tone={fg.is_main_fabric ? 'green' : 'neutral'}
                              />
                              <Chip
                                size="small"
                                label={`${fg.roll_count} ${fg.roll_count === 1 ? 'Roll' : 'Rolls'}`}
                                sx={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', height: 22 }}
                              />
                            </Stack>

                            <Grid container spacing={0.85}>
                              <Grid size={{ xs: 6 }}>
                                <Box sx={{ px: 1, py: 0.7, borderRadius: '8px', backgroundColor: ERP_TONES.blue.bg, border: `1px solid ${ERP_TONES.blue.border}` }}>
                                  <Typography variant="caption" sx={{ color: ERP_TONES.blue.text, fontWeight: 700, display: 'block', fontSize: '0.66rem', lineHeight: 1.15 }}>
                                    Total Received
                                  </Typography>
                                  <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.blue.value, fontVariantNumeric: 'tabular-nums', mt: 0.15 }}>
                                    {formatMeters(fg.total_received_meters)}
                                  </Typography>
                                </Box>
                              </Grid>
                              <Grid size={{ xs: 6 }}>
                                <Box
                                  sx={{
                                    px: 1,
                                    py: 0.7,
                                    borderRadius: '8px',
                                    backgroundColor: fg.available_meters > 0 ? ERP_TONES.green.bg : '#f8fafc',
                                    border: `1px solid ${fg.available_meters > 0 ? ERP_TONES.green.border : '#e2e8f0'}`,
                                  }}
                                >
                                  <Typography
                                    variant="caption"
                                    sx={{ color: fg.available_meters > 0 ? ERP_TONES.green.text : '#64748b', fontWeight: 700, display: 'block', fontSize: '0.66rem', lineHeight: 1.15 }}
                                  >
                                    Current Available
                                  </Typography>
                                  <Typography
                                    variant="body2"
                                    sx={{ fontWeight: 800, color: fg.available_meters > 0 ? ERP_TONES.green.value : '#64748b', fontVariantNumeric: 'tabular-nums', mt: 0.15 }}
                                  >
                                    {formatMeters(fg.available_meters)}
                                  </Typography>
                                </Box>
                              </Grid>
                            </Grid>

                            <Box>
                              <Button
                                size="small"
                                variant="outlined"
                                color="inherit"
                                fullWidth
                                endIcon={rollsOpen ? <ExpandLessOutlinedIcon fontSize="small" /> : <ExpandMoreOutlinedIcon fontSize="small" />}
                                onClick={() => toggleRolls(rollKey)}
                                aria-expanded={rollsOpen}
                                sx={{ justifyContent: 'space-between', backgroundColor: '#f8fafc', borderColor: '#e2e8f0', minHeight: 32 }}
                              >
                                {rollsOpen ? `Hide Roll Details (${fg.roll_count})` : `View Roll Details (${fg.roll_count})`}
                              </Button>

                              <Collapse in={rollsOpen} timeout="auto" unmountOnExit>
                                <Stack spacing={0.5} sx={{ mt: 1, p: 1.25, borderRadius: '8px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                  {fg.rolls.map((r, ri) => (
                                    <Stack
                                      key={r.id || `${rollKey}-${ri}`}
                                      direction="row"
                                      sx={{
                                        px: 1,
                                        py: 0.4,
                                        borderRadius: '6px',
                                        backgroundColor: '#ffffff',
                                        border: '1px solid #f1f5f9',
                                        justifyContent: 'space-between',
                                      }}
                                    >
                                      <Typography variant="caption" sx={{ color: '#475569', fontWeight: 600 }}>
                                        Roll {ri + 1}
                                      </Typography>
                                      <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                        {formatMeters(r.meter_qty)}
                                      </Typography>
                                    </Stack>
                                  ))}
                                </Stack>
                              </Collapse>
                            </Box>

                            {isAdmin && Array.isArray(fg.receipts) && fg.receipts.length > 0 && (
                              <Box
                                sx={{
                                  pt: 1,
                                  borderTop: '1px solid #f1f5f9',
                                }}
                              >
                                <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', display: 'block', mb: 0.75 }}>
                                  Individual Entries ({fg.receipts.length})
                                </Typography>
                                <Stack spacing={0.75}>
                                  {fg.receipts.map((entry, ei) => {
                                    const entryIssued = hasIssuedStockForReceipt(entry, issues);
                                    const entryRolls = Array.isArray(entry.roll_meters) && entry.roll_meters.length > 0
                                      ? entry.roll_meters.length
                                      : 1;
                                    return (
                                      <Stack
                                        key={entry.id || `${rollKey}-e-${ei}`}
                                        direction={{ xs: 'column', sm: 'row' }}
                                        spacing={0.75}
                                        sx={{
                                          px: 1.25,
                                          py: 0.75,
                                          borderRadius: '8px',
                                          backgroundColor: '#f8fafc',
                                          border: '1px solid #e2e8f0',
                                          justifyContent: 'space-between',
                                          alignItems: { xs: 'stretch', sm: 'center' },
                                        }}
                                      >
                                        <Box sx={{ minWidth: 0 }}>
                                          <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a', display: 'block' }}>
                                            Entry {ei + 1}: {formatMeters(entry.meter_qty)} ({entryRolls} {entryRolls === 1 ? 'roll' : 'rolls'})
                                          </Typography>
                                          <Typography variant="caption" color="text.secondary">
                                            {formatDisplayDate(entry.receipt_date)}
                                            {entryIssued ? ' · Issued (locked)' : ''}
                                          </Typography>
                                        </Box>

                                        <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }}>
                                          <Button
                                            size="small"
                                            variant="outlined"
                                            startIcon={<EditOutlinedIcon sx={{ fontSize: 14 }} />}
                                            onClick={() => onEditEntry?.(entry, entryIssued)}
                                            sx={{ minHeight: 28, px: 1.25, fontSize: '0.74rem' }}
                                          >
                                            Edit
                                          </Button>
                                          <Button
                                            size="small"
                                            variant="outlined"
                                            color="error"
                                            startIcon={<DeleteOutlineOutlinedIcon sx={{ fontSize: 14 }} />}
                                            onClick={() => onDeleteEntry?.(entry, entryIssued)}
                                            sx={{ minHeight: 28, px: 1.25, fontSize: '0.74rem' }}
                                          >
                                            Delete
                                          </Button>
                                        </Stack>
                                      </Stack>
                                    );
                                  })}
                                </Stack>
                              </Box>
                            )}
                          </Box>
                        </Grid>
                      );
                    })}
                  </Grid>
                </Box>
              ))}
            </Stack>
          </SectionCard>
        ))}
      </Stack>
    );
  }

  // Bill History List View
  return (
    <Stack spacing={1.25}>
      <SectionCard contentSx={{ p: { xs: 1.15, sm: 1.35 }, '&:last-child': { pb: { xs: 1.15, sm: 1.35 } } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}>
          <TextField
            id="bill-history-search"
            label="Search by Bill Number, Supplier Name, or Design Number"
            size="small"
            fullWidth
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlinedIcon sx={{ fontSize: 18, color: '#64748b' }} />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={onRefresh}
            disabled={loading}
            sx={{ flexShrink: 0, minHeight: 38 }}
          >
            Refresh
          </Button>
        </Stack>
      </SectionCard>

      {error && (
        <Alert severity="error" role="alert">
          {friendlyErrorMessage(error, 'Could not load Bill History. Please tap Refresh.')}
        </Alert>
      )}

      {loading ? (
        <LoadingState label="Loading Bills..." />
      ) : filteredBills.length === 0 ? (
        <EmptyState
          icon={<ReceiptLongOutlinedIcon />}
          title={bills.length === 0 ? 'No Fabric Bills Yet' : 'No Matching Bills'}
          description={
            bills.length === 0
              ? 'Save a new Fabric Entry to see complete bill history here.'
              : 'Try searching by a different bill number, supplier, or design number.'
          }
        />
      ) : (
        <>
          {/* Mobile compact bill cards */}
          <Stack spacing={0.9} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {pagedBills.map((b) => (
              <Card
                key={b.key}
                onClick={() => onSelectBill?.(b.key)}
                sx={{
                  cursor: 'pointer',
                  borderLeft: `3px solid ${ERP_TONES.blue.accent}`,
                  '&:hover': { borderColor: '#cbd5e1' },
                }}
              >
                <CardContent sx={{ px: 1.35, py: 1, '&:last-child': { pb: 1 } }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
                        Bill {b.bill_number}
                        <Box component="span" sx={{ fontWeight: 500, color: '#64748b', ml: 0.75 }}>
                          {b.supplier_name}
                        </Box>
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2, mt: 0.2 }}>
                        Bill: {formatDisplayDate(b.bill_date)} · Rec: {formatDisplayDate(b.receipt_date)} · {b.design_count}D · {b.total_rolls}R
                      </Typography>
                    </Box>
                    <StatusPill label={formatMeters(b.total_meters)} tone="blue" />
                  </Stack>
                </CardContent>
              </Card>
            ))}
            <CompactPagination
              totalItems={filteredBills.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Stack>

          {/* Desktop table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Bill Number</TableCell>
                    <TableCell>Supplier Name</TableCell>
                    <TableCell>Bill Date</TableCell>
                    <TableCell>Received Date</TableCell>
                    <TableCell align="center">Designs</TableCell>
                    <TableCell align="center">Entries</TableCell>
                    <TableCell align="center">Total Rolls</TableCell>
                    <TableCell align="right">Total Meters</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedBills.map((b) => (
                    <TableRow
                      key={b.key}
                      hover
                      onClick={() => onSelectBill?.(b.key)}
                      sx={{ cursor: 'pointer', '&:hover': { backgroundColor: '#f8fafc' } }}
                    >
                      <TableCell sx={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>{b.bill_number}</TableCell>
                      <TableCell>{b.supplier_name}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569' }}>{formatDisplayDate(b.bill_date)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569' }}>{formatDisplayDate(b.receipt_date)}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 700, color: '#5b21b6' }}>{b.design_count}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>{b.entry_count}</TableCell>
                      <TableCell align="center" sx={{ fontWeight: 600 }}>{b.total_rolls}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 800, color: '#1d4ed8', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {formatMeters(b.total_meters)}
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectBill?.(b.key);
                          }}
                          sx={{ minHeight: 30 }}
                        >
                          Details
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            <CompactPagination
              totalItems={filteredBills.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </Card>
        </>
      )}
    </Stack>
  );
}
