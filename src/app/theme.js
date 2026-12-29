import { createTheme } from '@mui/material/styles';

/**
 * Global Textile ERP light theme aligned with Design Detail (commit f707c07).
 * Soft blue, green, lavender, amber, and cool neutral slate palette.
 * JavaScript only.
 */
export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#2563eb',
      dark: '#1d4ed8',
      light: '#eff6ff',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#7c3aed',
      dark: '#6d28d9',
      light: '#f5f3ff',
      contrastText: '#ffffff',
    },
    background: {
      default: '#f4f6fa',
      paper: '#ffffff',
    },
    text: {
      primary: '#0f172a',
      secondary: '#64748b',
    },
    divider: '#e2e8f0',
    success: {
      main: '#16a34a',
      dark: '#15803d',
      light: '#f0fdf4',
    },
    warning: {
      main: '#d97706',
      dark: '#b45309',
      light: '#fffbeb',
    },
    error: {
      main: '#dc2626',
      dark: '#b91c1c',
      light: '#fef2f2',
    },
    info: {
      main: '#2563eb',
      dark: '#1d4ed8',
      light: '#eff6ff',
    },
    surfaceMuted: '#f8fafc',
  },
  typography: {
    fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 14,
    h1: { fontSize: '1.625rem', fontWeight: 800, lineHeight: 1.25, letterSpacing: '-0.02em', color: '#0f172a' },
    h2: { fontSize: '1.375rem', fontWeight: 800, lineHeight: 1.28, letterSpacing: '-0.015em', color: '#0f172a' },
    h3: { fontSize: '1.2rem', fontWeight: 800, lineHeight: 1.3, letterSpacing: '-0.01em', color: '#0f172a' },
    h4: { fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.35, color: '#0f172a' },
    body1: { fontSize: '0.875rem', lineHeight: 1.48, color: '#0f172a' },
    body2: { fontSize: '0.8125rem', lineHeight: 1.48, color: '#334155' },
    caption: { fontSize: '0.75rem', lineHeight: 1.4, color: '#64748b' },
    button: { textTransform: 'none', fontWeight: 600, letterSpacing: '0em' },
  },
  spacing: 4,
  shape: {
    borderRadius: 10,
  },
  components: {
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 10,
          minHeight: 38,
          fontWeight: 600,
          transition: 'background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease',
        },
        containedPrimary: {
          '&:hover': {
            backgroundColor: '#1d4ed8',
          },
        },
        outlined: {
          borderColor: '#cbd5e1',
        },
        outlinedInherit: {
          borderColor: '#cbd5e1',
          backgroundColor: '#ffffff',
          color: '#334155',
          '&:hover': {
            backgroundColor: '#f8fafc',
            borderColor: '#94a3b8',
          },
        },
        sizeSmall: {
          minHeight: 34,
          fontSize: '0.8125rem',
          paddingLeft: 12,
          paddingRight: 12,
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: {
          borderColor: '#e2e8f0',
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 9999,
          fontWeight: 600,
          fontSize: '0.75rem',
        },
        sizeSmall: {
          height: 24,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#ffffff',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: '#cbd5e1',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#94a3b8',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#2563eb',
            borderWidth: 1.5,
          },
        },
        input: {
          border: 'none',
          boxShadow: 'none',
          backgroundColor: 'transparent',
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          letterSpacing: 'normal',
          marginBottom: 0,
          fontSize: '0.8125rem',
          fontWeight: 500,
          color: '#64748b',
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 44,
        },
        indicator: {
          height: 3,
          borderRadius: '3px 3px 0 0',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          fontSize: '0.84rem',
          minHeight: 44,
          paddingLeft: 16,
          paddingRight: 16,
          color: '#64748b',
          '&.Mui-selected': {
            color: '#2563eb',
          },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          borderBottomColor: '#f1f5f9',
          fontSize: '0.8125rem',
          padding: '10px 14px',
        },
        head: {
          backgroundColor: '#f8fafc',
          color: '#475569',
          fontWeight: 700,
          fontSize: '0.73rem',
          letterSpacing: '0.02em',
          borderBottom: '1px solid #e2e8f0',
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 16,
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.14)',
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          fontSize: '1.05rem',
          fontWeight: 800,
          color: '#0f172a',
          borderBottom: '1px solid #f1f5f9',
          padding: '16px 24px',
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          padding: '18px 24px',
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          padding: '12px 24px 18px',
          borderTop: '1px solid #f1f5f9',
          gap: 8,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          fontSize: '0.8125rem',
          alignItems: 'flex-start',
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          borderRadius: 8,
          fontSize: '0.73rem',
          backgroundColor: '#0f172a',
        },
      },
    },
  },
});

export default theme;
