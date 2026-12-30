import React from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined';
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';

/**
 * Fabric Management — Refined Premium Palette Tokens.
 * Primary: Deep Royal Blue (#3346A8) · Secondary: Elegant Teal (#168C83)
 * Success: Fresh Green (#15966A) · Warning: Warm Amber (#D99024) · Error: Soft Red (#DC5353)
 */
export const ERP_TONES = Object.freeze({
  blue: {
    bg: '#EEF1FB',
    chipBg: '#DFE4F7',
    border: '#C5CEED',
    strongBorder: '#9AA8E0',
    accent: '#3346A8',
    text: '#27378B',
    value: '#3346A8',
  },
  green: {
    bg: '#ECF8F3',
    chipBg: '#D2F0E4',
    border: '#A8E3CD',
    strongBorder: '#72D1AE',
    accent: '#15966A',
    text: '#0F6E4E',
    value: '#15966A',
  },
  lavender: {
    bg: '#EDF8F7',
    chipBg: '#D2F0ED',
    border: '#A5E1DB',
    strongBorder: '#6ECAC1',
    accent: '#168C83',
    text: '#117069',
    value: '#168C83',
  },
  amber: {
    bg: '#FDF6E9',
    chipBg: '#F9E6C2',
    border: '#F0CC88',
    strongBorder: '#E5B257',
    accent: '#D99024',
    text: '#9B6512',
    value: '#B97818',
  },
  neutral: {
    bg: '#F8F9FC',
    chipBg: '#EFF2F7',
    border: '#E4E8F0',
    strongBorder: '#CDD4E2',
    accent: '#64748B',
    text: '#334155',
    value: '#172033',
  },
  red: {
    bg: '#FDF0F0',
    chipBg: '#F9D6D6',
    border: '#F0B0B0',
    strongBorder: '#E48484',
    accent: '#DC5353',
    text: '#A23232',
    value: '#DC5353',
  },
});

export const ERP_FIELD_SX = {
  '& .MuiInputLabel-root': {
    textTransform: 'none',
    letterSpacing: 'normal',
    marginBottom: 0,
    fontSize: '0.78rem',
    fontWeight: 500,
  },
  '& .MuiOutlinedInput-root': {
    backgroundColor: '#ffffff',
  },
  '& .MuiOutlinedInput-input, & .MuiOutlinedInput-input:focus': {
    border: 'none',
    boxShadow: 'none',
    backgroundColor: 'transparent',
  },
};

/**
 * Quiet Material 3 section heading placed directly on the canvas above a GroupedSheet.
 */
export function SectionHeading({ title, count = null, action = null, sx = {} }) {
  return (
    <Stack
      direction="row"
      sx={{
        justifyContent: 'space-between',
        alignItems: 'center',
        px: 0.5,
        mb: 0.75,
        ...sx,
      }}
    >
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            fontSize: '0.7rem',
            letterSpacing: '0.045em',
            textTransform: 'uppercase',
            color: '#64748b',
          }}
        >
          {title}
        </Typography>
        {count !== null && count !== undefined && (
          <Typography
            variant="caption"
            sx={{
              fontWeight: 700,
              fontSize: '0.68rem',
              color: '#475569',
              backgroundColor: '#e6e8ec',
              px: 0.85,
              py: 0.1,
              borderRadius: '9999px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {count}
          </Typography>
        )}
      </Stack>
      {action}
    </Stack>
  );
}

/**
 * Single crisp white surface container with hairline dividers between rows.
 * Replaces dozens of separate bordered boxes for a true native Android feel.
 */
export function GroupedSheet({ children, sx = {} }) {
  return (
    <Box
      sx={{
        backgroundColor: '#ffffff',
        border: '1px solid rgba(226, 232, 240, 0.9)',
        borderRadius: '16px',
        overflow: 'clip',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.045)',
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/**
 * Rich, polished tonal summary strip used across all screens (Design Register, Godown,
 * Issue, Return, User Management). Uses subtle colored indicators & confident typography.
 */
export function StatBand({ items = [], sx = {} }) {
  return (
    <Box
      sx={{
        borderRadius: '16px',
        overflow: 'clip',
        background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        border: '1px solid rgba(203, 213, 225, 0.7)',
        boxShadow: '0 4px 14px rgba(15, 23, 42, 0.05)',
        ...sx,
      }}
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: `repeat(${Math.min(items.length, 3)}, minmax(0, 1fr))`,
            sm: `repeat(${items.length}, minmax(0, 1fr))`,
          },
        }}
      >
        {items.map((item, idx) => {
          const clickable = typeof item.onClick === 'function';
          const tone = ERP_TONES[item.tone] || ERP_TONES.blue;
          const isActive = Boolean(item.active);
          const hasTone = Boolean(item.tone && item.tone !== 'neutral');
          return (
            <Box
              key={item.label || idx}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? item.onClick : undefined}
              onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && item.onClick() : undefined}
              sx={{
                px: { xs: 1.25, sm: 1.85 },
                py: { xs: 1.3, sm: 1.5 },
                cursor: clickable ? 'pointer' : 'default',
                position: 'relative',
                backgroundColor: isActive ? tone.bg : 'transparent',
                borderRight: idx < items.length - 1 ? '1px solid #eceef2' : 'none',
                borderBottom: {
                  xs: items.length > 3 && idx < 3 ? '1px solid #eceef2' : 'none',
                  sm: 'none',
                },
                transition: 'background-color 140ms ease',
                '&:hover': clickable ? { backgroundColor: isActive ? tone.bg : '#f1f5f9' } : undefined,
                '&::after': isActive
                  ? {
                    content: '""',
                    position: 'absolute',
                    left: 14,
                    right: 14,
                    bottom: 0,
                    height: 3,
                    borderRadius: '3px 3px 0 0',
                    backgroundColor: tone.accent,
                  }
                  : undefined,
              }}
            >
              <Stack direction="row" spacing={0.55} sx={{ alignItems: 'center', mb: 0.3 }}>
                <Box
                  sx={{
                    width: 6,
                    height: 6,
                    borderRadius: '9999px',
                    backgroundColor: hasTone ? tone.accent : '#94a3b8',
                    flexShrink: 0,
                  }}
                />
                <Typography
                  variant="caption"
                  sx={{
                    fontSize: '0.69rem',
                    fontWeight: 600,
                    color: isActive ? tone.text : '#64748b',
                    lineHeight: 1.2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {item.label}
                </Typography>
              </Stack>
              <Typography
                sx={{
                  fontSize: { xs: '1.22rem', sm: '1.38rem' },
                  fontWeight: 800,
                  letterSpacing: '-0.025em',
                  color: hasTone ? tone.value : '#0f172a',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.12,
                }}
              >
                {item.value}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

/**
 * Native Android-style scannable list row with hairline divider, leading badge, and trailing slot.
 */
export function ListRow({
  leading = null,
  title,
  subtitle = '',
  meta = null,
  trailing = null,
  showChevron = false,
  onClick = null,
  divider = true,
  sx = {},
}) {
  const clickable = typeof onClick === 'function';
  return (
    <Box
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
      sx={{
        px: { xs: 1.4, sm: 1.75 },
        py: { xs: 1.15, sm: 1.2 },
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        cursor: clickable ? 'pointer' : 'default',
        borderBottom: divider ? '1px solid #eceef2' : 'none',
        backgroundColor: '#ffffff',
        transition: clickable ? 'background-color 110ms ease' : undefined,
        '&:hover': clickable ? { backgroundColor: '#f8f9fb' } : undefined,
        '&:active': clickable ? { backgroundColor: '#f1f5f9' } : undefined,
        ...sx,
      }}
    >
      {leading && <Box sx={{ flexShrink: 0, display: 'flex' }}>{leading}</Box>}

      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="body2"
          sx={{ fontWeight: 700, color: '#0f172a', lineHeight: 1.25, fontSize: '0.84rem' }}
        >
          {title}
        </Typography>
        {subtitle && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', lineHeight: 1.3, mt: 0.2, fontSize: '0.73rem' }}
          >
            {subtitle}
          </Typography>
        )}
        {meta && <Box sx={{ mt: 0.5 }}>{meta}</Box>}
      </Box>

      {trailing && (
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexShrink: 0 }}>
          {trailing}
        </Stack>
      )}
      {showChevron && (
        <ChevronRightOutlinedIcon sx={{ fontSize: 18, color: '#94a3b8', flexShrink: 0, ml: -0.25 }} />
      )}
    </Box>
  );
}

export function PageHeader({ icon = null, title, subtitle = '', tone = 'blue', badges = null, actions = null }) {
  const palette = ERP_TONES[tone] || ERP_TONES.blue;
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1}
      sx={{
        justifyContent: 'space-between',
        alignItems: { xs: 'stretch', sm: 'center' },
        mb: 1.75,
      }}
    >
      <Stack direction="row" spacing={1.15} sx={{ alignItems: 'center', minWidth: 0 }}>
        {icon && (
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: '12px',
              backgroundColor:
                tone === 'green'
                  ? '#15966A'
                  : tone === 'lavender'
                    ? '#168C83'
                    : tone === 'amber'
                      ? '#D99024'
                      : '#3346A8',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow:
                tone === 'green'
                  ? '0 3px 10px rgba(21, 150, 106, 0.22)'
                  : tone === 'lavender'
                    ? '0 3px 10px rgba(22, 140, 131, 0.22)'
                    : tone === 'amber'
                      ? '0 3px 10px rgba(217, 144, 36, 0.22)'
                      : '0 3px 10px rgba(51, 70, 168, 0.22)',
            }}
          >
            {icon}
          </Box>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
            <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.16rem', sm: '1.26rem' } }}>
              {title}
            </Typography>
            {badges}
          </Stack>
          {subtitle && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: { xs: 'none', sm: 'block' }, lineHeight: 1.3, mt: 0.15 }}
            >
              {subtitle}
            </Typography>
          )}
        </Box>
      </Stack>

      {actions && (
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

/**
 * Refined restrained MetricTile (kept for full backwards compatibility).
 */
export function MetricTile({
  icon = null,
  label,
  value,
  sublabel = '',
  tone = 'blue',
  onClick = null,
}) {
  const p = ERP_TONES[tone] || ERP_TONES.neutral;
  const clickable = typeof onClick === 'function';
  return (
    <Box
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? onClick : undefined}
      onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onClick() : undefined}
      sx={{
        px: { xs: 1.25, sm: 1.6 },
        py: { xs: 1, sm: 1.2 },
        borderRadius: '12px',
        backgroundColor: '#ffffff',
        border: '1px solid #e6e8ec',
        height: '100%',
        minHeight: { xs: 58, sm: 64 },
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 0.2,
        cursor: clickable ? 'pointer' : 'default',
        transition: clickable ? 'border-color 140ms ease, background-color 140ms ease' : undefined,
        '&:hover': clickable ? { borderColor: p.accent, backgroundColor: '#fafbff' } : undefined,
      }}
    >
      <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 6, height: 6, borderRadius: '9999px', backgroundColor: p.accent, flexShrink: 0 }} />
        {icon}
        <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600, fontSize: '0.69rem', lineHeight: 1.15 }}>
          {label}
        </Typography>
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Typography
          sx={{
            fontSize: { xs: '1.12rem', sm: '1.22rem' },
            fontWeight: 800,
            letterSpacing: '-0.02em',
            color: tone === 'neutral' ? '#0f172a' : p.value,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.15,
          }}
        >
          {value}
        </Typography>
        {sublabel && (
          <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: '0.66rem', lineHeight: 1.1 }}>
            {sublabel}
          </Typography>
        )}
      </Stack>
    </Box>
  );
}

export function StatusPill({ label, tone = 'neutral', icon = null, variant = 'soft', size = 'small' }) {
  const p = ERP_TONES[tone] || ERP_TONES.neutral;
  const isSoft = variant === 'soft';
  return (
    <Chip
      size={size}
      icon={icon || undefined}
      label={label}
      sx={{
        backgroundColor: isSoft ? p.chipBg : '#ffffff',
        color: p.text,
        border: isSoft ? 'none' : `1px solid ${p.strongBorder || p.border}`,
        fontWeight: 700,
        height: 21,
        fontSize: '0.68rem',
        '& .MuiChip-label': { px: 0.95 },
        '& .MuiChip-icon': { color: p.accent, fontSize: 13, ml: 0.5 },
      }}
    />
  );
}

export function SectionCard({
  title = '',
  subtitle = '',
  icon = null,
  headerTone = 'white',
  headerRight = null,
  children,
  sx = {},
  contentSx = {},
  accentBar = null,
}) {
  const p = ERP_TONES[headerTone] || ERP_TONES.neutral;
  const hasHeader = Boolean(title || headerRight || icon);
  return (
    <Card
      sx={{
        overflow: 'clip',
        borderLeft: accentBar ? `3px solid ${accentBar}` : undefined,
        ...sx,
      }}
    >
      {hasHeader && (
        <Box
          sx={{
            px: { xs: 1.4, sm: 1.75 },
            py: 1.05,
            backgroundColor: headerTone === 'white' || headerTone === 'neutral' ? '#ffffff' : p.bg,
            borderBottom: '1px solid',
            borderColor: headerTone === 'white' || headerTone === 'neutral' ? '#eceef2' : p.border,
          }}
        >
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}
          >
            <Stack direction="row" spacing={0.85} sx={{ alignItems: 'center', minWidth: 0 }}>
              {icon && (
                <Box sx={{ color: headerTone === 'white' || headerTone === 'neutral' ? '#1e40af' : p.accent, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                  {icon}
                </Box>
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, color: headerTone === 'white' || headerTone === 'neutral' ? '#0f172a' : p.text, lineHeight: 1.2 }}>
                  {title}
                </Typography>
                {subtitle && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' }, fontSize: '0.7rem', lineHeight: 1.2 }}>
                    {subtitle}
                  </Typography>
                )}
              </Box>
            </Stack>
            {headerRight && (
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                {headerRight}
              </Stack>
            )}
          </Stack>
        </Box>
      )}
      <CardContent sx={{ p: { xs: 1.4, sm: 1.75 }, '&:last-child': { pb: { xs: 1.4, sm: 1.75 } }, ...contentSx }}>
        {children}
      </CardContent>
    </Card>
  );
}

export function InfoDatum({ icon = null, label, value, valueColor = '#0f172a' }) {
  return (
    <Box>
      <Stack direction="row" spacing={0.45} sx={{ alignItems: 'center', color: '#64748b' }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', fontSize: '0.68rem' }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" sx={{ fontWeight: 700, color: valueColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
        {value}
      </Typography>
    </Box>
  );
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <Box role="status" sx={{ py: 6, textAlign: 'center' }}>
      <CircularProgress size={24} thickness={4} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.25 }}>
        {label}
      </Typography>
    </Box>
  );
}

export function EmptyState({ icon = null, title, description = '', action = null }) {
  return (
    <Box sx={{ py: { xs: 3.5, sm: 4.5 }, px: 2, textAlign: 'center' }}>
      <Stack spacing={1.1} sx={{ alignItems: 'center' }}>
        {icon && (
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '14px',
              backgroundColor: '#f1f5f9',
              color: '#64748b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {icon}
          </Box>
        )}
        <Typography variant="body1" sx={{ fontWeight: 700, color: '#0f172a' }}>
          {title}
        </Typography>
        {description && (
          <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 360 }}>
            {description}
          </Typography>
        )}
        {action && <Box sx={{ pt: 0.75 }}>{action}</Box>}
      </Stack>
    </Box>
  );
}

export function CompactPagination({
  totalItems = 0,
  page = 1,
  pageSize = 15,
  onPageChange,
}) {
  const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
  if (totalItems <= pageSize) return null;
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, totalItems);

  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        px: 1.5,
        py: 1,
        borderTop: '1px solid #eceef2',
        backgroundColor: '#f8f9fb',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
        {start}–{end} of {totalItems}
      </Typography>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={safePage <= 1}
          onClick={() => onPageChange?.(safePage - 1)}
          startIcon={<ChevronLeftOutlinedIcon sx={{ fontSize: 15 }} />}
          sx={{ minHeight: 30, px: 1 }}
        >
          Prev
        </Button>
        <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a', minWidth: 38, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
          {safePage}/{totalPages}
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange?.(safePage + 1)}
          endIcon={<ChevronRightOutlinedIcon sx={{ fontSize: 15 }} />}
          sx={{ minHeight: 30, px: 1 }}
        >
          Next
        </Button>
      </Stack>
    </Stack>
  );
}

/**
 * Converts technical Supabase / PostgREST / PostgreSQL / network errors into
 * simple, calm, plain-language guidance for factory staff.
 */
export function friendlyErrorMessage(rawError, fallback = 'Something went wrong. Please try again.') {
  const msg = typeof rawError === 'string'
    ? rawError.trim()
    : (rawError?.message || '').trim();
  if (!msg) return fallback;

  const lower = msg.toLowerCase();

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network request failed')) {
    return 'Unable to connect to the server. Please check your internet connection and tap Retry.';
  }
  if (lower.includes('jwt expired') || lower.includes('invalid jwt') || lower.includes('not authenticated') || lower.includes('auth session missing')) {
    return 'Your login session has expired. Please sign out and sign in again.';
  }
  if (lower.includes('permission denied') || lower.includes('row-level security') || lower.includes('42501') || lower.includes('unauthorized')) {
    return 'You do not have permission to perform this action. Please contact your Admin.';
  }
  if (lower.includes('pgrst202') || lower.includes('pgrst204') || lower.includes('schema cache') || lower.includes('could not find the function')) {
    return 'This feature is temporarily unavailable on the server. Please refresh or contact your Admin.';
  }
  if (lower.includes('duplicate key') || lower.includes('23505') || lower.includes('already exists')) {
    return 'This record already exists. Please check your entry and try again.';
  }
  if (lower.includes('foreign key') || lower.includes('23503') || lower.includes('still referenced')) {
    return 'This item is linked to other records and cannot be changed right now.';
  }
  if (lower.includes('insufficient') || lower.includes('non-negative') || lower.includes('exceeds available')) {
    return 'Not enough stock is available for this quantity. Please check the available meters and try again.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'The request took too long. Please check your internet connection and try again.';
  }
  if (/relation "public\.|syntax error at or near|column ".*" does not exist|pgrst\d+/i.test(msg)) {
    return fallback;
  }
  return msg;
}

/**
 * Compact, actionable confirmation banner shown after completing a key task.
 */
export function NextStepBanner({
  title = 'Saved successfully',
  description = '',
  actions = [],
  onClose = null,
}) {
  return (
    <Box
      role="status"
      sx={{
        mb: 1.75,
        px: 1.5,
        py: 1.25,
        borderRadius: '14px',
        backgroundColor: ERP_TONES.green.bg,
        border: `1px solid ${ERP_TONES.green.border}`,
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.1}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' } }}
      >
        <Stack direction="row" spacing={1.1} sx={{ alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
          <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 20, color: ERP_TONES.green.accent, mt: 0.1, flexShrink: 0 }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700, color: ERP_TONES.green.text, lineHeight: 1.25 }}>
              {title}
            </Typography>
            {description && (
              <Typography variant="caption" sx={{ color: '#065f46', display: 'block', lineHeight: 1.32, mt: 0.2 }}>
                {description}
              </Typography>
            )}
          </Box>
        </Stack>

        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, flexShrink: 0 }}>
          {actions.map((act, idx) => (
            <Button
              key={act.label || idx}
              size="small"
              variant={idx === 0 ? 'contained' : 'outlined'}
              color={idx === 0 ? 'success' : 'inherit'}
              startIcon={act.icon || undefined}
              onClick={act.onClick}
              sx={{ minHeight: 32, px: 1.25, whiteSpace: 'nowrap', backgroundColor: idx === 0 ? undefined : '#ffffff' }}
            >
              {act.label}
            </Button>
          ))}
          {onClose && (
            <Button
              size="small"
              color="inherit"
              aria-label="Dismiss confirmation"
              onClick={onClose}
              sx={{ minWidth: 28, minHeight: 28, px: 0.4, color: ERP_TONES.green.text }}
            >
              <CloseOutlinedIcon sx={{ fontSize: 16 }} />
            </Button>
          )}
        </Stack>
      </Stack>
    </Box>
  );
}
