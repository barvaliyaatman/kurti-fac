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
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined';
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';

/**
 * Shared compact Textile ERP design system tokens matching Design Detail (f707c07).
 */
export const ERP_TONES = Object.freeze({
  blue: {
    bg: '#eff6ff',
    chipBg: '#dbeafe',
    border: '#bfdbfe',
    accent: '#2563eb',
    text: '#1e40af',
    value: '#1d4ed8',
  },
  green: {
    bg: '#f0fdf4',
    chipBg: '#dcfce7',
    border: '#bbf7d0',
    strongBorder: '#86efac',
    accent: '#16a34a',
    text: '#166534',
    value: '#15803d',
  },
  lavender: {
    bg: '#f5f3ff',
    chipBg: '#ede9fe',
    border: '#ddd6fe',
    accent: '#7c3aed',
    text: '#5b21b6',
    value: '#6d28d9',
  },
  amber: {
    bg: '#fffbeb',
    chipBg: '#fef3c7',
    border: '#fde68a',
    accent: '#d97706',
    text: '#92400e',
    value: '#b45309',
  },
  neutral: {
    bg: '#f8fafc',
    chipBg: '#f1f5f9',
    border: '#e2e8f0',
    strongBorder: '#cbd5e1',
    accent: '#475569',
    text: '#334155',
    value: '#0f172a',
  },
  red: {
    bg: '#fef2f2',
    chipBg: '#fee2e2',
    border: '#fecaca',
    accent: '#dc2626',
    text: '#991b1b',
    value: '#b91c1c',
  },
});

export const ERP_FIELD_SX = {
  '& .MuiInputLabel-root': {
    textTransform: 'none',
    letterSpacing: 'normal',
    marginBottom: 0,
    fontSize: '0.76rem',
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

export function PageHeader({ icon = null, title, subtitle = '', tone = 'blue', badges = null, actions = null }) {
  const palette = ERP_TONES[tone] || ERP_TONES.blue;
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1}
      sx={{
        justifyContent: 'space-between',
        alignItems: { xs: 'stretch', sm: 'center' },
        mb: 1.5,
      }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
        {icon && (
          <Box
            sx={{
              width: 32,
              height: 32,
              borderRadius: '8px',
              backgroundColor: palette.bg,
              border: `1px solid ${palette.border}`,
              color: palette.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {icon}
          </Box>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.25 }}>
            <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.08rem', sm: '1.18rem' } }}>
              {title}
            </Typography>
            {badges}
          </Stack>
          {subtitle && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: { xs: 'none', sm: 'block' }, lineHeight: 1.25 }}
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
        px: { xs: 1.25, sm: 1.5 },
        py: { xs: 0.9, sm: 1.1 },
        borderRadius: '9px',
        backgroundColor: p.bg,
        border: `1px solid ${p.border}`,
        height: '100%',
        minHeight: { xs: 56, sm: 62 },
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 0.2,
        cursor: clickable ? 'pointer' : 'default',
        transition: clickable ? 'border-color 140ms ease, background-color 140ms ease' : undefined,
        '&:hover': clickable
          ? {
            borderColor: p.accent,
          }
          : undefined,
      }}
    >
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: p.text }}>
        {icon}
        <Typography variant="caption" sx={{ color: p.text, fontWeight: 700, fontSize: '0.68rem', lineHeight: 1.15 }}>
          {label}
        </Typography>
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Typography
          variant="h3"
          sx={{
            fontSize: { xs: '1.05rem', sm: '1.18rem' },
            fontWeight: 800,
            color: p.value,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.15,
          }}
        >
          {value}
        </Typography>
        {sublabel && (
          <Typography variant="caption" sx={{ color: '#64748b', fontSize: '0.65rem', lineHeight: 1.1 }}>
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
        border: `1px solid ${p.strongBorder || p.border}`,
        fontWeight: 700,
        height: 20,
        fontSize: '0.68rem',
        '& .MuiChip-label': { px: 0.9 },
        '& .MuiChip-icon': { color: p.accent, fontSize: 13, ml: 0.5 },
      }}
    />
  );
}

export function SectionCard({
  title = '',
  subtitle = '',
  icon = null,
  headerTone = 'neutral',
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
        overflow: 'hidden',
        borderLeft: accentBar ? `3px solid ${accentBar}` : undefined,
        ...sx,
      }}
    >
      {hasHeader && (
        <Box
          sx={{
            px: { xs: 1.25, sm: 1.75 },
            py: 0.9,
            backgroundColor: headerTone === 'white' ? '#ffffff' : p.bg,
            borderBottom: '1px solid',
            borderColor: headerTone === 'white' ? '#f1f5f9' : p.border,
          }}
        >
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}
          >
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
              {icon && (
                <Box sx={{ color: p.accent, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                  {icon}
                </Box>
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, color: headerTone === 'white' ? '#0f172a' : p.text, lineHeight: 1.2 }}>
                  {title}
                </Typography>
                {subtitle && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' }, fontSize: '0.68rem', lineHeight: 1.15 }}>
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
      <CardContent sx={{ p: { xs: 1.25, sm: 1.75 }, '&:last-child': { pb: { xs: 1.25, sm: 1.75 } }, ...contentSx }}>
        {children}
      </CardContent>
    </Card>
  );
}

export function InfoDatum({ icon = null, label, value, valueColor = '#0f172a' }) {
  return (
    <Box>
      <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center', color: '#64748b' }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b', fontSize: '0.67rem' }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" sx={{ fontWeight: 700, color: valueColor, fontVariantNumeric: 'tabular-nums', lineHeight: 1.25 }}>
        {value}
      </Typography>
    </Box>
  );
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <Box role="status" sx={{ py: 5, textAlign: 'center' }}>
      <CircularProgress size={22} />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
        {label}
      </Typography>
    </Box>
  );
}

export function EmptyState({ icon = null, title, description = '', action = null }) {
  return (
    <Card>
      <CardContent sx={{ py: { xs: 3, sm: 4 }, px: 2, textAlign: 'center' }}>
        <Stack spacing={1} sx={{ alignItems: 'center' }}>
          {icon && (
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: '10px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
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
            <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 380 }}>
              {description}
            </Typography>
          )}
          {action && <Box sx={{ pt: 0.5 }}>{action}</Box>}
        </Stack>
      </CardContent>
    </Card>
  );
}

/**
 * Lightweight, mobile-friendly client-side pagination bar for long ERP lists.
 * Hidden automatically when `totalItems <= pageSize`.
 */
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
        borderTop: '1px solid #e2e8f0',
        backgroundColor: '#f8fafc',
        justifyContent: 'space-between',
        alignItems: 'center',
      }}
    >
      <Typography variant="caption" sx={{ fontWeight: 600, color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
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
          sx={{ minHeight: 28, px: 1 }}
        >
          Prev
        </Button>
        <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a', minWidth: 40, textAlign: 'center' }}>
          {safePage}/{totalPages}
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange?.(safePage + 1)}
          endIcon={<ChevronRightOutlinedIcon sx={{ fontSize: 15 }} />}
          sx={{ minHeight: 28, px: 1 }}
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
  // Hide raw PostgreSQL SQL details if present
  if (/relation "public\.|syntax error at or near|column ".*" does not exist|pgrst\d+/i.test(msg)) {
    return fallback;
  }
  return msg;
}

/**
 * Compact, actionable confirmation banner shown after completing a key task.
 * Tells staff what succeeded and offers 1–2 obvious next-step buttons.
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
        mb: 1.5,
        px: 1.35,
        py: 1.1,
        borderRadius: '10px',
        backgroundColor: ERP_TONES.green.bg,
        border: `1px solid ${ERP_TONES.green.strongBorder}`,
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' } }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
          <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 19, color: ERP_TONES.green.accent, mt: 0.15, flexShrink: 0 }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700, color: ERP_TONES.green.text, lineHeight: 1.25 }}>
              {title}
            </Typography>
            {description && (
              <Typography variant="caption" sx={{ color: '#166534', display: 'block', lineHeight: 1.3, mt: 0.2 }}>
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
              sx={{ minHeight: 30, px: 1.25, whiteSpace: 'nowrap', backgroundColor: idx === 0 ? undefined : '#ffffff' }}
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
