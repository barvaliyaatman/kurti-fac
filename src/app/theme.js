import { createTheme } from '@mui/material/styles';

/**
 * Compact Textile ERP light theme aligned with Design Detail (commit f707c07).
 * Optimized for high information density without sacrificing readability or touch targets.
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
    fontSize: 13,
    h1: { fontSize: '1.3rem', fontWeight: 800, lineHeight: 1.2, letterSpacing: '-0.02em', color: '#0f172a' },
    h2: { fontSize: '1.15rem', fontWeight: 800, lineHeight: 1.22, letterSpacing: '-0.015em', color: '#0f172a' },
    h3: { fontSize: '1.05rem', fontWeight: 800, lineHeight: 1.25, letterSpacing: '-0.01em', color: '#0f172a' },
    h4: { fontSize: '0.94rem', fontWeight: 700, lineHeight: 1.28, color: '#0f172a' },
    body1: { fontSize: '0.84rem', lineHeight: 1.38, color: '#0f172a' },
    body2: { fontSize: '0.78rem', lineHeight: 1.38, color: '#334155' },
    caption: { fontSize: '0.71rem', lineHeight: 1.3, color: '#64748b' },
    button: { textTransform: 'none', fontWeight: 600, letterSpacing: '0em' },
  },
  spacing: 4,
  shape: {
    borderRadius: 8,
  },
  components: {
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 8,
          minHeight: 34,
          fontSize: '0.78rem',
          fontWeight: 600,
          paddingLeft: 12,
          paddingRight: 12,
          transition: 'background-color 140ms ease, border-color 140ms ease',
          '@media (max-width: 600px)': {
            minHeight: 36,
          },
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
          minHeight: 30,
          fontSize: '0.75rem',
          paddingLeft: 10,
          paddingRight: 10,
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          borderRadius: 10,
          border: '1px solid #e2e8f0',
          backgroundColor: '#ffffff',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.035)',
        },
      },
    },
    MuiCardContent: {
      styleOverrides: {
        root: {
          padding: 12,
          '&:last-child': {
            paddingBottom: 12,
          },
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
          fontSize: '0.7rem',
        },
        sizeSmall: {
          height: 21,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: '#ffffff',
          fontSize: '0.8rem',
          '@media (max-width: 600px)': {
            fontSize: '0.875rem',
          },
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
        inputSizeSmall: {
          padding: '7px 10px',
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          letterSpacing: 'normal',
          marginBottom: 0,
          fontSize: '0.76rem',
          fontWeight: 500,
          color: '#64748b',
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 38,
        },
        indicator: {
          height: 2.5,
          borderRadius: '3px 3px 0 0',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          fontSize: '0.79rem',
          minHeight: 38,
          padding: '6px 12px',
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
          fontSize: '0.77rem',
          padding: '6px 10px',
        },
        head: {
          backgroundColor: '#f8fafc',
          color: '#475569',
          fontWeight: 700,
          fontSize: '0.69rem',
          letterSpacing: '0.02em',
          borderBottom: '1px solid #e2e8f0',
          padding: '7px 10px',
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 12,
          border: '1px solid #e2e8f0',
          boxShadow: '0 16px 36px rgba(15, 23, 42, 0.14)',
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          fontSize: '0.96rem',
          fontWeight: 800,
          color: '#0f172a',
          borderBottom: '1px solid #f1f5f9',
          padding: '12px 18px',
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          padding: '14px 18px',
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          padding: '10px 18px 14px',
          borderTop: '1px solid #f1f5f9',
          gap: 6,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          fontSize: '0.76rem',
          padding: '4px 10px',
          alignItems: 'flex-start',
        },
        message: {
          padding: '4px 0',
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          borderRadius: 6,
          fontSize: '0.7rem',
          backgroundColor: '#0f172a',
        },
      },
    },
  },
});

export default theme;
