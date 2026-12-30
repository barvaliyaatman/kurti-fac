import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  InputAdornment,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import {
  CompactPagination,
  ERP_TONES,
  EmptyState,
  ListRow,
  LoadingState,
  NextStepBanner,
  PageHeader,
  SectionCard,
  StatBand,
  StatusPill,
  friendlyErrorMessage,
} from '../../components/ErpUi.jsx';
import defaultColorService from '../../services/colorService.js';
import defaultGodownService, { formatDisplayDate } from '../../services/godownService.js';
import defaultNeckDupattaService, {
  buildDirectMainFabricIssueRows,
  buildPendingIssueRows,
  getReturnStatusLabel,
  getUnselectedMainFabricColors,
  groupEligibleStockByDesign,
} from '../../services/neckDupattaService.js';
import defaultProgramService from '../../services/programService.js';
import defaultWorkflowCutoffService, {
  filterAfterResetCutoff,
} from '../../services/workflowCutoffService.js';
import DesignIssueDialog from './DesignIssueDialog.jsx';

export { buildPendingIssueRows };

function formatColorText(row) {
  return `${row?.color_no ? `#${row.color_no} ` : ''}${row?.color_name || '—'}`;
}

function formatMeters(val) {
  return `${Number(val || 0).toFixed(2)} m`;
}

/**
 * Issue Material Page — Clean Design-wise list opening a responsive Modal Dialog.
 *  - NO inline expandable Design accordion.
 *  - Tapping any Design opens `DesignIssueDialog` (nearly full-screen on mobile,
 *    centered modal on desktop) with Neck only / Dupatta only / Neck + Dupatta modes,
 *    multi-Color selection, common or individual meters, and Review before submit.
 *  - Preserves exact "Given / Issue History" tab and existing RPCs/business rules.
 */
export default function IssueMaterialPage({
  role,
  preselected = null,
  godownService = defaultGodownService,
  programService = defaultProgramService,
  colorService = defaultColorService,
  neckDupattaService = defaultNeckDupattaService,
  cutoffService = defaultWorkflowCutoffService,
  refreshKey = 0,
  onIssued,
  onNavigate,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [tab, setTab] = useState('PENDING'); // 'PENDING' | 'HISTORY'
  const [godownRows, setGodownRows] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [programColors, setProgramColors] = useState([]);
  const [issues, setIssues] = useState([]);
  const [cutoffIso, setCutoffIso] = useState(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [batchWarning, setBatchWarning] = useState('');

  const [search, setSearch] = useState('');
  const [designPage, setDesignPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const PAGE_SIZE = 15;
  const [settingMainKey, setSettingMainKey] = useState('');

  // Modal dialog target
  const [dialogProgramId, setDialogProgramId] = useState('');
  const [dialogPreColorId, setDialogPreColorId] = useState('');
  const [dialogPreMode, setDialogPreMode] = useState('NECK');

  const loadData = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');

    const [stockRes, progRes, colRes, issueRes, cutoffRes] = await Promise.all([
      godownService.listGodownStock(),
      typeof programService?.listPrograms === 'function'
        ? programService.listPrograms()
        : Promise.resolve({ data: [], error: null }),
      colorService.listAllProgramColors(),
      neckDupattaService.listIssues(),
      cutoffService.getOperationalResetCutoff(),
    ]);

    if (stockRes.error) {
      setGodownRows([]);
      setError(stockRes.error.message || 'Unable to load Godown stock.');
    } else {
      setGodownRows(stockRes.data || []);
    }

    setPrograms(progRes?.error ? [] : (progRes?.data || []));
    setProgramColors(colRes?.error ? [] : (colRes?.data || []));
    setIssues(issueRes?.error ? [] : (issueRes?.data || []));
    setCutoffIso(cutoffRes?.resetAt || null);
    setLoading(false);
  }, [canView, godownService, programService, colorService, neckDupattaService, cutoffService]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  const eligibleRows = useMemo(
    () => buildDirectMainFabricIssueRows(godownRows, programColors, programs),
    [godownRows, programColors, programs]
  );

  const unselectedMainColors = useMemo(
    () => getUnselectedMainFabricColors(godownRows, programColors, programs),
    [godownRows, programColors, programs]
  );

  const activeIssues = useMemo(
    () => filterAfterResetCutoff(issues, cutoffIso, 'created_at'),
    [issues, cutoffIso]
  );

  const groupedDesigns = useMemo(
    () => groupEligibleStockByDesign(eligibleRows, programColors, activeIssues),
    [eligibleRows, programColors, activeIssues]
  );

  // Open dialog cleanly when navigated from Godown / Design Detail shortcuts
  useEffect(() => {
    if (!preselected?.programId) return;
    setTab('PENDING');
    setDialogProgramId(preselected.programId);
    setDialogPreColorId(preselected.programColorId || '');
    setDialogPreMode(preselected.component === 'DUPATTA' ? 'DUPATTA' : 'NECK');
  }, [preselected]);

  const activeDialogDesign = useMemo(
    () => (dialogProgramId ? groupedDesigns.find((d) => d.program_id === dialogProgramId) || null : null),
    [groupedDesigns, dialogProgramId]
  );

  const filteredDesigns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groupedDesigns;
    return groupedDesigns.filter((d) => {
      const colorText = d.colors.map((c) => `${c.color_no || ''} ${c.color_name || ''}`).join(' ');
      return `${d.program_code} ${d.party_name || ''} ${d.main_fabric_type || ''} ${colorText}`
        .toLowerCase()
        .includes(q);
    });
  }, [groupedDesigns, search]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeIssues;
    return activeIssues.filter((i) =>
      `${i.program_code} ${i.party_name || ''} ${i.color_no || ''} ${i.color_name} ${i.fabric_type} ${i.destination}`
        .toLowerCase()
        .includes(q)
    );
  }, [activeIssues, search]);

  useEffect(() => {
    setDesignPage(1);
    setHistoryPage(1);
  }, [search]);

  const pagedDesigns = useMemo(
    () => filteredDesigns.slice((designPage - 1) * PAGE_SIZE, designPage * PAGE_SIZE),
    [filteredDesigns, designPage]
  );

  const pagedIssues = useMemo(
    () => filteredIssues.slice((historyPage - 1) * PAGE_SIZE, historyPage * PAGE_SIZE),
    [filteredIssues, historyPage]
  );

  if (!canView) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6, px: 3 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4" component="h1">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only Admin and Owner can view Issue Material.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleOpenDesign = (design) => {
    setDialogPreColorId('');
    setDialogPreMode('NECK');
    setDialogProgramId(design.program_id);
  };

  const handleCloseDialog = () => {
    setDialogProgramId('');
    setDialogPreColorId('');
  };

  const handleDialogIssued = async ({ successMsg: okMsg, warningMsg: warnMsg, lastData }) => {
    setSuccessMsg(okMsg || '');
    setBatchWarning(warnMsg || '');
    await loadData();
    onIssued?.(lastData);
  };

  const handleSetMainFabric = async (entry, fabricType) => {
    if (!isAdmin || settingMainKey) return;
    setSettingMainKey(`${entry.key}::${fabricType}`);
    setError('');
    setSuccessMsg('');
    try {
      const colorIds = (programColors || [])
        .filter((c) => c.program_id === entry.program_id)
        .map((c) => c.id)
        .filter(Boolean);
      const res = typeof colorService.setDesignMainFabric === 'function'
        ? await colorService.setDesignMainFabric({
            programId: entry.program_id,
            mainFabricType: fabricType,
            programColorIds: colorIds,
          })
        : await colorService.setColorMainFabric({
            programId: entry.program_id,
            programColorId: entry.program_color_id,
            mainFabricType: fabricType,
          });
      if (!res.success) {
        setError(res.error || 'Unable to set Design Main Fabric.');
        return;
      }
      setSuccessMsg(`Design Main Fabric set to "${fabricType}" for all Colors of Design ${entry.program_code}.`);
      await loadData();
      onIssued?.();
    } finally {
      setSettingMainKey('');
    }
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto' }}>
      <PageHeader
        icon={<OutboundOutlinedIcon fontSize="small" />}
        title="Issue Material"
        subtitle="Tap any Design to select Colors and issue Neck, Dupatta, or both."
        tone="blue"
        actions={
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadData}
            disabled={loading}
          >
            Refresh
          </Button>
        }
      />

      {successMsg && (
        <NextStepBanner
          title="Material Issued"
          description={successMsg}
          onClose={() => setSuccessMsg('')}
          actions={[
            { label: 'View Issue History', onClick: () => setTab('HISTORY') },
            ...(typeof onNavigate === 'function'
              ? [
                { label: 'Receive Returns', onClick: () => onNavigate('return-material') },
                { label: 'Check Godown', onClick: () => onNavigate('godown') },
              ]
              : []),
          ]}
        />
      )}

      {batchWarning && (
        <Alert severity="warning" onClose={() => setBatchWarning('')} sx={{ mb: 1.5 }}>
          {batchWarning}
        </Alert>
      )}

      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 1.5 }}>
          {friendlyErrorMessage(error, 'Could not load stock for issuing. Please refresh and try again.')}
        </Alert>
      )}

      {/* Unified Flat StatBand */}
      <StatBand
        sx={{ mb: 1.75 }}
        items={[
          {
            label: 'Designs Ready',
            value: groupedDesigns.length,
            tone: groupedDesigns.length > 0 ? 'green' : 'neutral',
            active: tab === 'PENDING',
            onClick: () => setTab('PENDING'),
          },
          { label: 'Colors Ready', value: eligibleRows.length, tone: 'neutral' },
          {
            label: 'Issue History',
            value: activeIssues.length,
            tone: 'blue',
            active: tab === 'HISTORY',
            onClick: () => setTab('HISTORY'),
          },
          {
            label: 'Need Main',
            value: unselectedMainColors.length,
            tone: unselectedMainColors.length > 0 ? 'amber' : 'neutral',
          },
        ]}
      />

      {/* Search Bar */}
      <Box sx={{ mb: 1.5 }}>
        <TextField
          id="issue-material-search"
          placeholder="Search Design No., Party, Color, or Main Fabric..."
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
      </Box>

      {/* Main 2 Tabs */}
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={tab} onChange={(_e, v) => setTab(v)} sx={{ px: 1 }}>
          <Tab value="PENDING" label={`Pending Issue (${groupedDesigns.length})`} />
          <Tab value="HISTORY" label={`Given / Issue History (${activeIssues.length})`} />
        </Tabs>
      </Card>

      {tab === 'PENDING' ? (
        <Stack spacing={1.75}>
          {/* Design-level Main Fabric designation prompt (only when needed) */}
          {unselectedMainColors.length > 0 && (
            <Alert severity="warning">
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.4 }}>
                Select Main Fabric Type for Designs with Stock
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.85 }}>
                Main Fabric Type is shared across all Colors of a Design and used for Neck &amp; Dupatta issues.
              </Typography>
              <Stack spacing={0.75}>
                {unselectedMainColors.map((entry) => (
                  <Stack key={entry.key} direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                    <Typography variant="caption" sx={{ fontWeight: 700 }}>
                      Design {entry.program_code}:
                    </Typography>
                    {entry.fabrics.map((f) => (
                      isAdmin ? (
                        <Button
                          key={f.key}
                          size="small"
                          variant="outlined"
                          color="warning"
                          disabled={settingMainKey === `${entry.key}::${f.fabric_type}`}
                          onClick={() => handleSetMainFabric(entry, f.fabric_type)}
                          sx={{ minHeight: 28, py: 0 }}
                        >
                          Set {f.fabric_type} as Main ({formatMeters(f.available_meters)})
                        </Button>
                      ) : (
                        <Chip key={f.key} size="small" variant="outlined" label={`${f.fabric_type} (${formatMeters(f.available_meters)})`} />
                      )
                    ))}
                  </Stack>
                ))}
              </Stack>
            </Alert>
          )}

          {/* Clean Design-wise Ready Neck & Dupatta Stock list (tap row -> Modal Dialog) */}
          <SectionCard
            title={`Ready Neck & Dupatta Stock (${filteredDesigns.length} ${filteredDesigns.length === 1 ? 'Design' : 'Designs'})`}
            subtitle="Tap any Design row to open the issue dialog."
            headerTone="white"
            contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
          >
            {loading ? (
              <LoadingState label="Loading ready stock..." />
            ) : filteredDesigns.length === 0 ? (
              <EmptyState
                icon={<OutboundOutlinedIcon />}
                title="No Ready Designs"
                description={
                  unselectedMainColors.length > 0
                    ? 'Select a Main Fabric Type above (or inside Godown / Design Detail) to enable issuing.'
                    : 'No Design currently has positive Main Fabric stock in Godown.'
                }
              />
            ) : (
              <>
                <Box>
                  {pagedDesigns.map((design, idx) => {
                    const hasIssued = design.total_neck_issued_meters > 0 || design.total_dupatta_issued_meters > 0;
                    return (
                      <ListRow
                        key={design.program_id}
                        divider={idx < pagedDesigns.length - 1}
                        onClick={() => handleOpenDesign(design)}
                        leading={
                          <Box
                            sx={{
                              minWidth: 50,
                              height: 40,
                              px: 0.75,
                              borderRadius: '10px',
                              backgroundColor: ERP_TONES.green.bg,
                              color: ERP_TONES.green.text,
                              fontWeight: 800,
                              fontSize: '0.78rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {design.program_code}
                          </Box>
                        }
                        title={design.party_name || `Design ${design.program_code}`}
                        subtitle={`Main Fabric Type: ${design.main_fabric_type} · ${design.available_color_count}/${design.total_color_count} ${design.total_color_count === 1 ? 'color' : 'colors'} ready`}
                        meta={
                          hasIssued ? (
                            <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.68rem', fontVariantNumeric: 'tabular-nums' }}>
                              Issued: Neck {formatMeters(design.total_neck_issued_meters)} · Dupatta {formatMeters(design.total_dupatta_issued_meters)}
                            </Typography>
                          ) : null
                        }
                        trailing={
                          <Stack spacing={0.15} sx={{ alignItems: 'flex-end' }}>
                            <Typography variant="body2" sx={{ fontWeight: 800, color: ERP_TONES.green.value, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                              {formatMeters(design.total_available_meters)}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.64rem' }}>
                              Available
                            </Typography>
                          </Stack>
                        }
                        showChevron
                      />
                    );
                  })}
                </Box>
                <CompactPagination
                  totalItems={filteredDesigns.length}
                  page={designPage}
                  pageSize={PAGE_SIZE}
                  onPageChange={setDesignPage}
                />
              </>
            )}
          </SectionCard>
        </Stack>
      ) : (
        /* Tab 2: Given / Issue History */
        <SectionCard
          title={`Given / Issue History (${filteredIssues.length})`}
          subtitle="All issued Neck and Dupatta entries."
          headerTone="white"
          contentSx={{ p: 0, '&:last-child': { pb: 0 } }}
        >
          {loading ? (
            <LoadingState label="Loading issue history..." />
          ) : filteredIssues.length === 0 ? (
            <EmptyState
              icon={<OutboundOutlinedIcon />}
              title="No Issue Entries Yet"
              description="Issued Neck and Dupatta entries will appear here."
            />
          ) : (
            <>
              <Box sx={{ display: { xs: 'block', md: 'none' } }}>
                {pagedIssues.map((i, idx) => {
                  const isDup = i.material_type === 'DUPATTA';
                  return (
                    <ListRow
                      key={i.id}
                      divider={idx < pagedIssues.length - 1}
                      leading={
                        <Box
                          sx={{
                            width: 32,
                            height: 32,
                            borderRadius: '9999px',
                            backgroundColor: isDup ? ERP_TONES.lavender.bg : ERP_TONES.blue.bg,
                            color: isDup ? ERP_TONES.lavender.accent : ERP_TONES.blue.accent,
                            fontWeight: 800,
                            fontSize: '0.7rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isDup ? 'D' : 'N'}
                        </Box>
                      }
                      title={`${i.program_code} · ${formatColorText(i)}`}
                      subtitle={`${formatDisplayDate(i.issue_date)} · ${i.fabric_type} · ${i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}`}
                      meta={
                        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap' }}>
                          <StatusPill label={isDup ? 'Dupatta' : 'Neck'} tone={isDup ? 'lavender' : 'blue'} />
                          <StatusPill label={getReturnStatusLabel(i.return_status)} tone="neutral" variant="outlined" />
                        </Stack>
                      }
                      trailing={
                        <Typography variant="body2" sx={{ fontWeight: 800, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                          {formatMeters(i.meter_qty)}
                        </Typography>
                      }
                    />
                  );
                })}
              </Box>

              <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Design No.</TableCell>
                      <TableCell>Color</TableCell>
                      <TableCell>Main Fabric</TableCell>
                      <TableCell>Component</TableCell>
                      <TableCell>Destination</TableCell>
                      <TableCell align="right">Issued Qty</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {pagedIssues.map((i) => (
                      <TableRow key={i.id} hover>
                        <TableCell sx={{ whiteSpace: 'nowrap', color: '#475569' }}>{formatDisplayDate(i.issue_date)}</TableCell>
                        <TableCell sx={{ fontWeight: 800 }}>{i.program_code}</TableCell>
                        <TableCell>{formatColorText(i)}</TableCell>
                        <TableCell>{i.fabric_type}</TableCell>
                        <TableCell>
                          <StatusPill
                            label={i.material_type === 'DUPATTA' ? 'Dupatta' : 'Neck'}
                            tone={i.material_type === 'DUPATTA' ? 'lavender' : 'blue'}
                          />
                        </TableCell>
                        <TableCell>{i.destination === 'KHATLI' ? 'Khatli' : 'Embroidery'}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                          {formatMeters(i.meter_qty)}
                        </TableCell>
                        <TableCell>
                          <StatusPill label={getReturnStatusLabel(i.return_status)} tone="neutral" variant="outlined" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <CompactPagination
                totalItems={filteredIssues.length}
                page={historyPage}
                pageSize={PAGE_SIZE}
                onPageChange={setHistoryPage}
              />
            </>
          )}
        </SectionCard>
      )}

      {/* Responsive Modal Dialog (nearly full-screen on mobile, centered on desktop) */}
      <DesignIssueDialog
        open={Boolean(activeDialogDesign)}
        design={activeDialogDesign}
        isAdmin={isAdmin}
        preselectedColorId={dialogPreColorId}
        preselectedMode={dialogPreMode}
        neckDupattaService={neckDupattaService}
        onClose={handleCloseDialog}
        onIssued={handleDialogIssued}
      />
    </Box>
  );
}
