import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  IconButton,
  InputBase,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import ColorLensOutlinedIcon from '@mui/icons-material/ColorLensOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import SearchOffOutlinedIcon from '@mui/icons-material/SearchOffOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import StyleOutlinedIcon from '@mui/icons-material/StyleOutlined';
import defaultColorService from '../services/colorService.js';
import defaultFabricService from '../services/fabricService.js';
import defaultGodownService, { formatDisplayDate } from '../services/godownService.js';
import defaultProgramService from '../services/programService.js';
import {
  clearSearchHistory,
  loadSearchHistory,
  saveSearchHistoryItem,
  searchFactoryEntities,
} from '../services/globalSearchService.js';

function formatMeters(val) {
  const num = Number(val || 0);
  return `${Number.isInteger(num) ? num : num.toFixed(2)} m`;
}

function CategoryLabel({ icon, label, count }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', px: 0.5, mb: 0.75 }}>
      <Box sx={{ color: '#5B43B8', display: 'flex', alignItems: 'center' }}>{icon}</Box>
      <Typography
        variant="caption"
        sx={{
          fontWeight: 800,
          fontSize: '0.7rem',
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
          color: '#475569',
        }}
      >
        {label}
      </Typography>
      <Box
        component="span"
        sx={{
          px: 0.7,
          py: 0.05,
          borderRadius: '9999px',
          backgroundColor: '#EAE3FA',
          color: '#5A3BA3',
          fontSize: '0.66rem',
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {count}
      </Box>
    </Stack>
  );
}

function ResultRow({ badge, badgeBg, badgeColor, title, subtitle, trailing = null, onClick, isLast = false }) {
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onClick?.()}
      sx={{
        px: 1.5,
        py: 1.2,
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        cursor: 'pointer',
        borderBottom: isLast ? 'none' : '1px solid #EAEEF5',
        transition: 'background-color 120ms ease',
        '&:hover': { backgroundColor: '#F4F6FD' },
        '&:active': { backgroundColor: '#EAEFFA' },
      }}
    >
      <Box
        sx={{
          minWidth: 48,
          height: 40,
          px: 0.8,
          borderRadius: '11px',
          backgroundColor: badgeBg,
          color: badgeColor,
          fontWeight: 800,
          fontSize: '0.78rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontVariantNumeric: 'tabular-nums',
          flexShrink: 0,
        }}
      >
        {badge}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033', fontSize: '0.88rem', lineHeight: 1.22, wordBreak: 'break-word' }}>
          {title}
        </Typography>
        <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.73rem', display: 'block', mt: 0.2 }}>
          {subtitle}
        </Typography>
      </Box>
      {trailing}
      <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8', flexShrink: 0 }} />
    </Box>
  );
}

/**
 * Mobile-first Global Search modal (full-screen on Android, centered on desktop).
 * Loads canonical Supabase snapshot once on open and debounces local filtering
 * so typing NEVER fires unnecessary database requests on every keypress.
 */
export default function GlobalSearchDialog({
  open,
  role = null,
  refreshKey = 0,
  onClose,
  onSelectDesign,
  onNavigate,
  programService = defaultProgramService,
  colorService = defaultColorService,
  fabricService = defaultFabricService,
  godownService = defaultGodownService,
}) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const canViewFabric = role === 'ADMIN' || role === 'OWNER';

  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [snapshot, setSnapshot] = useState({
    programs: [],
    programColors: [],
    fabricReceipts: [],
    godownRows: [],
  });

  // Load recent search history & real database snapshot when opened
  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [progRes, colRes, rcptRes, stockRes] = await Promise.all([
        programService.listPrograms(),
        colorService.listAllProgramColors(),
        canViewFabric ? fabricService.listFabricReceipts({ status: 'ALL' }) : Promise.resolve({ data: [], error: null }),
        canViewFabric ? godownService.listGodownStock() : Promise.resolve({ data: [], error: null }),
      ]);
      if (progRes?.error) {
        setError(progRes.error.message || 'Unable to load search data right now.');
      }
      setSnapshot({
        programs: progRes?.error ? [] : (progRes?.data || []),
        programColors: colRes?.error ? [] : (colRes?.data || []),
        fabricReceipts: rcptRes?.error ? [] : (rcptRes?.data || []),
        godownRows: stockRes?.error ? [] : (stockRes?.data || []),
      });
    } catch {
      setError('Unable to load search data right now.');
    } finally {
      setLoading(false);
    }
  }, [canViewFabric, programService, colorService, fabricService, godownService]);

  useEffect(() => {
    if (!open) return;
    setHistory(loadSearchHistory());
    loadSnapshot();
    const t = setTimeout(() => inputRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [open, refreshKey, loadSnapshot]);

  // Debounce typing to keep filtering ultra-responsive with zero wasted work
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const results = useMemo(
    () => searchFactoryEntities(debouncedQuery, { ...snapshot, canViewFabric }),
    [debouncedQuery, snapshot, canViewFabric]
  );

  const hasAnyData =
    snapshot.programs.length > 0 ||
    snapshot.programColors.length > 0 ||
    snapshot.fabricReceipts.length > 0;

  const commitHistoryAndRun = (term, action) => {
    const q = String(term || query).trim();
    if (q) setHistory(saveSearchHistoryItem(q));
    onClose?.();
    action?.();
  };

  const handleOpenDesign = (programId) => {
    if (!programId) return;
    commitHistoryAndRun(query, () => onSelectDesign?.(programId));
  };

  const handleOpenFallback = (target) => {
    commitHistoryAndRun(query, () => onNavigate?.(target));
  };

  const handleEnterKey = () => {
    const first =
      results.designs[0] ||
      results.colors[0] ||
      results.bills[0] ||
      results.fabrics[0];
    if (!first) return;
    if (first.program_id) handleOpenDesign(first.program_id);
    else if (first.category === 'BILL') handleOpenFallback('fabric-entry');
    else handleOpenFallback('godown');
  };

  const sheetSx = {
    backgroundColor: '#FFFFFF',
    borderRadius: '14px',
    border: '1px solid #E4E8F0',
    overflow: 'clip',
    boxShadow: '0 2px 8px rgba(23, 32, 51, 0.04)',
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullScreen={isMobile}
      fullWidth
      maxWidth="sm"
      PaperProps={{
        sx: {
          backgroundColor: '#F5F7FB',
          borderRadius: isMobile ? 0 : '20px',
          maxHeight: isMobile ? '100dvh' : '82dvh',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >
      {/* Top Search Header Bar */}
      <Box
        sx={{
          px: 1.25,
          py: 1.1,
          pt: isMobile ? 'calc(10px + env(safe-area-inset-top, 0px))' : 1.1,
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #E4E8F0',
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
        }}
      >
        <IconButton
          aria-label="Close search"
          onClick={onClose}
          sx={{ width: 42, height: 42, color: '#334155', flexShrink: 0 }}
        >
          <ArrowBackOutlinedIcon />
        </IconButton>

        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1.35,
            height: 44,
            borderRadius: '12px',
            backgroundColor: '#F5F7FB',
            border: '1px solid #DCE2EE',
            '&:focus-within': {
              borderColor: '#3448B5',
              backgroundColor: '#FFFFFF',
              boxShadow: '0 0 0 3px rgba(52, 72, 181, 0.12)',
            },
          }}
        >
          <SearchOutlinedIcon sx={{ fontSize: 20, color: '#5B43B8', flexShrink: 0 }} />
          <InputBase
            inputRef={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleEnterKey();
              }
            }}
            placeholder={
              canViewFabric
                ? 'Design, party, color, supplier, fabric, bill...'
                : 'Search design number, party or color...'
            }
            inputProps={{
              'aria-label': 'Global search',
              enterKeyHint: 'search',
            }}
            sx={{ flex: 1, fontSize: '0.92rem', color: '#172033' }}
          />
          {query && (
            <IconButton
              size="small"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                setDebouncedQuery('');
                inputRef.current?.focus();
              }}
              sx={{ width: 28, height: 28, color: '#64748B' }}
            >
              <CloseOutlinedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* Scrollable Search Body */}
      <Box
        sx={{
          flex: 1,
          overflowY: 'auto',
          px: { xs: 1.75, sm: 2.25 },
          py: 2,
          pb: isMobile ? 'calc(24px + env(safe-area-inset-bottom, 0px))' : 2.5,
        }}
      >
        {error && (
          <Alert
            severity="error"
            action={<Button color="inherit" size="small" onClick={loadSnapshot}>Retry</Button>}
            sx={{ mb: 2, borderRadius: '12px' }}
          >
            {error}
          </Alert>
        )}

        {loading && (
          <Stack direction="row" spacing={1.25} sx={{ py: 4, justifyContent: 'center', alignItems: 'center' }}>
            <CircularProgress size={20} sx={{ color: '#3448B5' }} />
            <Typography variant="body2" color="text.secondary">
              Loading records...
            </Typography>
          </Stack>
        )}

        {!loading && !debouncedQuery.trim() && (
          <Stack spacing={2}>
            {history.length > 0 && (
              <Box>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 0.5, mb: 0.85 }}>
                  <Stack direction="row" spacing={0.65} sx={{ alignItems: 'center', color: '#64748B' }}>
                    <HistoryOutlinedIcon sx={{ fontSize: 16 }} />
                    <Typography variant="caption" sx={{ fontWeight: 700, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Recent Searches
                    </Typography>
                  </Stack>
                  <Button
                    size="small"
                    color="inherit"
                    onClick={() => setHistory(clearSearchHistory())}
                    sx={{ fontSize: '0.72rem', minHeight: 26, color: '#64748B', textTransform: 'none' }}
                  >
                    Clear
                  </Button>
                </Stack>
                <Box sx={sheetSx}>
                  {history.map((term, idx) => (
                    <Box
                      key={term}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        setQuery(term);
                        setDebouncedQuery(term);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setQuery(term);
                          setDebouncedQuery(term);
                        }
                      }}
                      sx={{
                        px: 1.5,
                        py: 1.15,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1.25,
                        cursor: 'pointer',
                        borderBottom: idx < history.length - 1 ? '1px solid #EAEEF5' : 'none',
                        '&:hover': { backgroundColor: '#F4F6FD' },
                      }}
                    >
                      <HistoryOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8' }} />
                      <Typography variant="body2" sx={{ color: '#172033', fontWeight: 600, flex: 1 }}>
                        {term}
                      </Typography>
                      <ChevronRightOutlinedIcon sx={{ fontSize: 16, color: '#CBD5E1' }} />
                    </Box>
                  ))}
                </Box>
              </Box>
            )}

            <Box sx={{ py: 3, px: 2, textAlign: 'center' }}>
              <Box
                sx={{
                  width: 48,
                  height: 48,
                  borderRadius: '14px',
                  backgroundColor: '#EEF1FB',
                  color: '#3448B5',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  mb: 1.25,
                }}
              >
                <SearchOutlinedIcon />
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#172033' }}>
                {hasAnyData ? 'Search across Fabric Management' : 'No records saved yet'}
              </Typography>
              <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mt: 0.4 }}>
                {hasAnyData
                  ? canViewFabric
                    ? 'Try a Design Number, Party, Color, Supplier, Fabric Type or Bill Number.'
                    : 'Try a Design Number, Party Name or Color.'
                  : 'Create a Design or Fabric Entry to make it searchable here.'}
              </Typography>
            </Box>
          </Stack>
        )}

        {!loading && debouncedQuery.trim() && results.totalCount === 0 && (
          <Box sx={{ py: 6, px: 2, textAlign: 'center' }}>
            <Box
              sx={{
                width: 52,
                height: 52,
                borderRadius: '15px',
                backgroundColor: '#F1F5F9',
                color: '#64748B',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                mb: 1.25,
              }}
            >
              <SearchOffOutlinedIcon />
            </Box>
            <Typography variant="body1" sx={{ fontWeight: 800, color: '#172033' }}>
              No results found
            </Typography>
            <Typography variant="caption" sx={{ color: '#64748B', display: 'block', mt: 0.4 }}>
              Nothing matched &ldquo;{debouncedQuery.trim()}&rdquo;. Check spelling or try another term.
            </Typography>
          </Box>
        )}

        {!loading && results.totalCount > 0 && (
          <Stack spacing={2.25}>
            {/* 1. DESIGNS (Highest priority) */}
            {results.designs.length > 0 && (
              <Box>
                <CategoryLabel
                  icon={<StyleOutlinedIcon sx={{ fontSize: 15 }} />}
                  label="Designs"
                  count={results.designs.length}
                />
                <Box sx={sheetSx}>
                  {results.designs.map((d, idx) => (
                    <ResultRow
                      key={d.id}
                      badge={d.program_code || '—'}
                      badgeBg="#E6EBFA"
                      badgeColor="#24358F"
                      title={`Design ${d.program_code}`}
                      subtitle={`${d.party_name || 'No party'} · ${d.color_count} ${d.color_count === 1 ? 'Color' : 'Colors'}${d.main_fabric_type ? ` · Main: ${d.main_fabric_type}` : ''}`}
                      onClick={() => handleOpenDesign(d.program_id)}
                      isLast={idx === results.designs.length - 1}
                    />
                  ))}
                </Box>
              </Box>
            )}

            {/* 2. COLORS */}
            {results.colors.length > 0 && (
              <Box>
                <CategoryLabel
                  icon={<ColorLensOutlinedIcon sx={{ fontSize: 15 }} />}
                  label="Colors"
                  count={results.colors.length}
                />
                <Box sx={sheetSx}>
                  {results.colors.map((c, idx) => (
                    <ResultRow
                      key={c.id}
                      badge={c.program_code || '—'}
                      badgeBg="#EAE3FA"
                      badgeColor="#5A3BA3"
                      title={`${c.color_no ? `#${c.color_no} · ` : ''}${c.color_name}`}
                      subtitle={`Design ${c.program_code}${c.party_name ? ` · ${c.party_name}` : ''}`}
                      onClick={() => handleOpenDesign(c.program_id)}
                      isLast={idx === results.colors.length - 1}
                    />
                  ))}
                </Box>
              </Box>
            )}

            {/* 3. BILLS & SUPPLIERS (ADMIN / OWNER) */}
            {results.bills.length > 0 && (
              <Box>
                <CategoryLabel
                  icon={<ReceiptLongOutlinedIcon sx={{ fontSize: 15 }} />}
                  label="Bills & Suppliers"
                  count={results.bills.length}
                />
                <Box sx={sheetSx}>
                  {results.bills.map((b, idx) => (
                    <ResultRow
                      key={b.id}
                      badge="BILL"
                      badgeBg="#F9EBD0"
                      badgeColor="#8C5E0F"
                      title={`Bill ${b.bill_number || '—'} · ${b.supplier_name || '—'}`}
                      subtitle={`${b.program_code ? `Design ${b.program_code} · ` : ''}${formatMeters(b.total_meters)}${b.receipt_date ? ` · ${formatDisplayDate(b.receipt_date)}` : ''}`}
                      onClick={() =>
                        b.program_id
                          ? handleOpenDesign(b.program_id)
                          : handleOpenFallback('fabric-entry')
                      }
                      isLast={idx === results.bills.length - 1}
                    />
                  ))}
                </Box>
              </Box>
            )}

            {/* 4. FABRIC TYPES (ADMIN / OWNER) */}
            {results.fabrics.length > 0 && (
              <Box>
                <CategoryLabel
                  icon={<LayersOutlinedIcon sx={{ fontSize: 15 }} />}
                  label="Fabric Types"
                  count={results.fabrics.length}
                />
                <Box sx={sheetSx}>
                  {results.fabrics.map((f, idx) => (
                    <ResultRow
                      key={f.id}
                      badge={f.program_code || 'FAB'}
                      badgeBg="#DAF2F0"
                      badgeColor="#065F5A"
                      title={f.fabric_type}
                      subtitle={`${f.program_code ? `Design ${f.program_code}` : 'Unassigned'}${f.party_name ? ` · ${f.party_name}` : ''}${f.available_meters > 0 ? ` · ${formatMeters(f.available_meters)} avail` : f.received_meters > 0 ? ` · ${formatMeters(f.received_meters)} recd` : ''}`}
                      onClick={() =>
                        f.program_id
                          ? handleOpenDesign(f.program_id)
                          : handleOpenFallback('godown')
                      }
                      isLast={idx === results.fabrics.length - 1}
                    />
                  ))}
                </Box>
              </Box>
            )}
          </Stack>
        )}
      </Box>
    </Dialog>
  );
}
