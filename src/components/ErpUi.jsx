import React from 'react';
import {
  Box,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';

/**
 * Shared Textile ERP visual system tokens matching Design Detail (commit f707c07).
 * Soft blue, green, lavender, amber, and cool neutral slate.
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
  },
};

export function PageHeader({ icon = null, title, subtitle = '', tone = 'blue', badges = null, actions = null }) {
  const palette = ERP_TONES[tone] || ERP_TONES.blue;
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{
        justifyContent: 'space-between',
        alignItems: { xs: 'stretch', sm: 'center' },
        mb: 2.5,
      }}
    >
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
        {icon && (
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: '11px',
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
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography variant="h2" component="h1" sx={{ fontSize: { xs: '1.22rem', sm: '1.35rem' } }}>
              {title}
            </Typography>
            {badges}
          </Stack>
          {subtitle && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
      </Stack>

      {actions && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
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
        p: { xs: 1.5, sm: 1.75 },
        borderRadius: '12px',
        backgroundColor: p.bg,
        border: `1px solid ${p.border}`,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 0.5,
        cursor: clickable ? 'pointer' : 'default',
        transition: clickable ? 'border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease' : undefined,
        '&:hover': clickable
          ? {
            borderColor: p.accent,
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
            transform: 'translateY(-1px)',
          }
          : undefined,
      }}
    >
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: p.text }}>
        {icon}
        <Typography variant="caption" sx={{ color: p.text, fontWeight: 700, lineHeight: 1.25 }}>
          {label}
        </Typography>
      </Stack>
      <Typography
        variant="h3"
        sx={{
          fontSize: { xs: '1.15rem', sm: '1.3rem' },
          fontWeight: 800,
          color: p.value,
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.2,
        }}
      >
        {value}
      </Typography>
      {sublabel && (
        <Typography variant="caption" sx={{ color: '#64748b', fontSize: '0.7rem', lineHeight: 1.2 }}>
          {sublabel}
        </Typography>
      )}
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
        '& .MuiChip-icon': { color: p.accent },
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
        borderLeft: accentBar ? `4px solid ${accentBar}` : undefined,
        ...sx,
      }}
    >
      {hasHeader && (
        <Box
          sx={{
            px: { xs: 2, sm: 2.5 },
            py: 1.5,
            backgroundColor: headerTone === 'white' ? '#ffffff' : p.bg,
            borderBottom: '1px solid',
            borderColor: headerTone === 'white' ? '#f1f5f9' : p.border,
          }}
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
              {icon && (
                <Box sx={{ color: p.accent, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                  {icon}
                </Box>
              )}
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body1" sx={{ fontWeight: 700, color: headerTone === 'white' ? '#0f172a' : p.text }}>
                  {title}
                </Typography>
                {subtitle && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {subtitle}
                  </Typography>
                )}
              </Box>
            </Stack>
            {headerRight && (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                {headerRight}
              </Stack>
            )}
          </Stack>
        </Box>
      )}
      <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } }, ...contentSx }}>
        {children}
      </CardContent>
    </Card>
  );
}

export function InfoDatum({ icon = null, label, value, valueColor = '#0f172a' }) {
  return (
    <Box>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: '#64748b', mb: 0.25 }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 600, color: '#64748b' }}>
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" sx={{ fontWeight: 700, color: valueColor, fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
    </Box>
  );
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <Box role="status" sx={{ py: 8, textAlign: 'center' }}>
      <CircularProgress size={28} />
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
        {label}
      </Typography>
    </Box>
  );
}

export function EmptyState({ icon = null, title, description = '', action = null }) {
  return (
    <Card>
      <CardContent sx={{ py: { xs: 5, sm: 7 }, px: 3, textAlign: 'center' }}>
        <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
          {icon && (
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: '14px',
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
          <Typography variant="h4" sx={{ color: '#0f172a' }}>
            {title}
          </Typography>
          {description && (
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
              {description}
            </Typography>
          )}
          {action && <Box sx={{ pt: 1 }}>{action}</Box>}
        </Stack>
      </CardContent>
    </Card>
  );
}
