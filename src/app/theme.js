import { createTheme } from '@mui/material/styles';

/**
 * Kurti Factory ERP — Unified Mobile-First Android Design System (Material 3 inspired).
 * Restrained palette: Deep Indigo brand + Textile Teal accent + calm Slate surfaces.
 * Uses hairline dividers and tonal hierarchy instead of heavy boxed-card soup.
 */
export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#1e40af',
      dark: '#1e3a8a',
      light: '#eef2ff',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#0f766e',
      dark: '#115e59',
      light: '#f0fdfa',
      contrastText: '#ffffff',
    },
    background: {
      default: '#f5f6f8',
      paper: '#ffffff',
    },
    text: {
      primary: '#0f172a',
      secondary: '#64748b',
    },
    divider: '#e6e8ec',
    success: {
      main: '#047857',
      dark: '#065f46',
      light: '#ecfdf5',
    },
    warning: {
      main: '#b45309',
      dark: '#92400e',
      light: '#fffbeb',
    },
    error: {
      main: '#b91c1c',
      dark: '#991b1b',
      light: '#fef2f2',
    },
    info: {
      main: '#1e40af',
      dark: '#1e3a8a',
      light: '#eef2ff',
    },
    surfaceMuted: '#f8f9fb',
  },
  typography: {
    fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 13.5,
    h1: { fontSize: '1.35rem', fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.025em', color: '#0f172a' },
    h2: { fontSize: '1.18rem', fontWeight: 700, lineHeight: 1.22, letterSpacing: '-0.02em', color: '#0f172a' },
    h3: { fontSize: '1.05rem', fontWeight: 700, lineHeight: 1.25, letterSpacing: '-0.015em', color: '#0f172a' },
    h4: { fontSize: '0.94rem', fontWeight: 700, lineHeight: 1.28, letterSpacing: '-0.01em', color: '#0f172a' },
    body1: { fontSize: '0.86rem', lineHeight: 1.4, color: '#0f172a' },
    body2: { fontSize: '0.8rem', lineHeight: 1.4, color: '#334155' },
    caption: { fontSize: '0.72rem', lineHeight: 1.32, color: '#64748b' },
    button: { textTransform: 'none', fontWeight: 600, letterSpacing: '-0.005em' },
  },
  spacing: 4,
  shape: {
    borderRadius: 12,
  },
  components: {
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 11,
          minHeight: 38,
          fontSize: '0.81rem',
          fontWeight: 600,
          paddingLeft: 14,
          paddingRight: 14,
          transition: 'background-color 140ms ease, border-color 140ms ease, transform 90ms ease, box-shadow 140ms ease',
          '&:active': {
            transform: 'scale(0.98)',
          },
          '@media (max-width: 600px)': {
            minHeight: 39,
          },
        },
        containedPrimary: {
          background: 'linear-gradient(135deg, #1e40af 0%, #2563eb 100%)',
          boxShadow: '0 3px 10px rgba(30, 64, 175, 0.22)',
          '&:hover': {
            background: 'linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 100%)',
            boxShadow: '0 4px 12px rgba(30, 64, 175, 0.28)',
          },
        },
        containedSuccess: {
          background: 'linear-gradient(135deg, #0f766e 0%, #047857 100%)',
          boxShadow: '0 3px 10px rgba(15, 118, 110, 0.22)',
          '&:hover': {
            background: 'linear-gradient(135deg, #115e59 0%, #065f46 100%)',
          },
        },
        outlined: {
          borderColor: '#d2d6dc',
        },
        outlinedInherit: {
          borderColor: '#d2d6dc',
          backgroundColor: '#ffffff',
          color: '#334155',
          '&:hover': {
            backgroundColor: '#f8f9fb',
            borderColor: '#94a3b8',
          },
        },
        sizeSmall: {
          minHeight: 32,
          fontSize: '0.76rem',
          paddingLeft: 11,
          paddingRight: 11,
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          borderRadius: 16,
          border: '1px solid rgba(226, 232, 240, 0.9)',
          backgroundColor: '#ffffff',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.045)',
        },
      },
    },
    MuiCardContent: {
      styleOverrides: {
        root: {
          padding: 14,
          '&:last-child': {
            paddingBottom: 14,
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: {
          borderColor: '#e6e8ec',
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: '#eceef2',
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
          height: 22,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#ffffff',
          fontSize: '0.84rem',
          transition: 'border-color 140ms ease, box-shadow 140ms ease',
          '@media (max-width: 600px)': {
            fontSize: '0.875rem',
          },
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: '#d2d6dc',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#94a3b8',
          },
          '&.Mui-focused': {
            boxShadow: '0 0 0 3px rgba(30, 64, 175, 0.1)',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#1e40af',
            borderWidth: 1.5,
          },
        },
        input: {
          border: 'none',
          boxShadow: 'none',
          backgroundColor: 'transparent',
        },
        inputSizeSmall: {
          padding: '8.5px 12px',
        },
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          letterSpacing: 'normal',
          marginBottom: 0,
          fontSize: '0.78rem',
          fontWeight: 500,
          color: '#64748b',
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 40,
        },
        indicator: {
          height: 2.5,
          borderRadius: '3px 3px 0 0',
          backgroundColor: '#1e40af',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          fontSize: '0.8rem',
          minHeight: 40,
          padding: '8px 14px',
          color: '#64748b',
          '&.Mui-selected': {
            color: '#1e40af',
            fontWeight: 700,
          },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          borderBottomColor: '#eceef2',
          fontSize: '0.79rem',
          padding: '9px 12px',
        },
        head: {
          backgroundColor: '#f8f9fb',
          color: '#475569',
          fontWeight: 700,
          fontSize: '0.7rem',
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
          borderBottom: '1px solid #e6e8ec',
          padding: '9px 12px',
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 18,
          border: '1px solid #e6e8ec',
          boxShadow: '0 20px 44px rgba(15, 23, 42, 0.16)',
          margin: 14,
          width: 'calc(100% - 28px)',
          maxHeight: 'calc(100dvh - 28px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          '& > form': {
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            maxHeight: '100%',
            flex: '1 1 auto',
          },
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: {
          flexShrink: 0,
          fontSize: '1rem',
          fontWeight: 700,
          letterSpacing: '-0.015em',
          color: '#0f172a',
          borderBottom: '1px solid #eceef2',
          padding: '14px 18px',
        },
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: {
          flex: '1 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch',
          padding: '16px 18px',
        },
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: {
          flexShrink: 0,
          padding: '12px 18px 16px',
          borderTop: '1px solid #eceef2',
          gap: 8,
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          fontSize: '0.79rem',
          padding: '6px 12px',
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
          borderRadius: 8,
          fontSize: '0.71rem',
          backgroundColor: '#0f172a',
        },
      },
    },
  },
});

export default theme;
