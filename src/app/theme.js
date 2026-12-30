import { createTheme } from '@mui/material/styles';

/**
 * Kurti Factory ERP — Refined Premium Android Design System.
 * Primary: Deep Royal Blue (#3346A8) · Secondary: Elegant Teal (#168C83)
 * Background: Soft Cool White (#F5F7FB) · Surface: Pure White (#FFFFFF)
 * Text: Dark Navy (#172033) / Slate Grey (#64748B)
 * Semantic: Fresh Green (#15966A) · Warm Amber (#D99024) · Soft Red (#DC5353)
 */
export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#3346A8',
      dark: '#27378B',
      light: '#EEF1FB',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#168C83',
      dark: '#117069',
      light: '#EDF8F7',
      contrastText: '#FFFFFF',
    },
    background: {
      default: '#F5F7FB',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#172033',
      secondary: '#64748B',
    },
    divider: '#E4E8F0',
    success: {
      main: '#15966A',
      dark: '#0F7653',
      light: '#ECF8F3',
    },
    warning: {
      main: '#D99024',
      dark: '#B27316',
      light: '#FDF6E9',
    },
    error: {
      main: '#DC5353',
      dark: '#B83D3D',
      light: '#FDF0F0',
    },
    info: {
      main: '#3346A8',
      dark: '#27378B',
      light: '#EEF1FB',
    },
    surfaceMuted: '#F8F9FC',
  },
  typography: {
    fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: 13.5,
    h1: { fontSize: '1.38rem', fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.025em', color: '#172033' },
    h2: { fontSize: '1.2rem', fontWeight: 700, lineHeight: 1.22, letterSpacing: '-0.02em', color: '#172033' },
    h3: { fontSize: '1.08rem', fontWeight: 700, lineHeight: 1.25, letterSpacing: '-0.015em', color: '#172033' },
    h4: { fontSize: '0.96rem', fontWeight: 700, lineHeight: 1.28, letterSpacing: '-0.01em', color: '#172033' },
    body1: { fontSize: '0.86rem', lineHeight: 1.42, color: '#172033' },
    body2: { fontSize: '0.81rem', lineHeight: 1.42, color: '#334155' },
    caption: { fontSize: '0.72rem', lineHeight: 1.32, color: '#64748B' },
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
          borderRadius: 10,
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
            minHeight: 40,
          },
        },
        containedPrimary: {
          backgroundColor: '#3346A8',
          boxShadow: '0 2px 8px rgba(51, 70, 168, 0.2)',
          '&:hover': {
            backgroundColor: '#27378B',
            boxShadow: '0 3px 10px rgba(51, 70, 168, 0.26)',
          },
        },
        containedSecondary: {
          backgroundColor: '#168C83',
          boxShadow: '0 2px 8px rgba(22, 140, 131, 0.2)',
          '&:hover': {
            backgroundColor: '#117069',
          },
        },
        containedSuccess: {
          backgroundColor: '#15966A',
          boxShadow: '0 2px 8px rgba(21, 150, 106, 0.2)',
          '&:hover': {
            backgroundColor: '#0F7653',
          },
        },
        outlined: {
          borderColor: '#CDD4E2',
        },
        outlinedInherit: {
          borderColor: '#CDD4E2',
          backgroundColor: '#FFFFFF',
          color: '#334155',
          '&:hover': {
            backgroundColor: '#F8F9FC',
            borderColor: '#94A3B8',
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
          border: '1px solid #E4E8F0',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 2px 8px rgba(23, 32, 51, 0.04)',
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
          borderColor: '#E4E8F0',
        },
      },
    },
    MuiDivider: {
      styleOverrides: {
        root: {
          borderColor: '#EAEEF5',
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 9999,
          fontWeight: 600,
          fontSize: '0.71rem',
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
          backgroundColor: '#FFFFFF',
          fontSize: '0.84rem',
          transition: 'border-color 140ms ease, box-shadow 140ms ease',
          '@media (max-width: 600px)': {
            fontSize: '0.875rem',
          },
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: '#CDD4E2',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#94A3B8',
          },
          '&.Mui-focused': {
            boxShadow: '0 0 0 3px rgba(51, 70, 168, 0.11)',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#3346A8',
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
          color: '#64748B',
        },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: {
          backgroundColor: '#F5F7FB',
          borderRadius: 10,
          padding: 2,
          border: '1px solid #E4E8F0',
        },
        grouped: {
          border: 'none !important',
          borderRadius: '8px !important',
          margin: 0,
          color: '#64748B',
          '&.Mui-selected': {
            backgroundColor: '#3346A8',
            color: '#FFFFFF',
            '&:hover': {
              backgroundColor: '#27378B',
            },
          },
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          minHeight: 42,
        },
        indicator: {
          height: 3,
          borderRadius: '3px 3px 0 0',
          backgroundColor: '#3346A8',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          fontSize: '0.8rem',
          minHeight: 42,
          padding: '8px 14px',
          color: '#64748B',
          '&.Mui-selected': {
            color: '#3346A8',
            fontWeight: 700,
          },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: {
          borderBottomColor: '#EAEEF5',
          fontSize: '0.79rem',
          padding: '9px 12px',
          color: '#172033',
        },
        head: {
          backgroundColor: '#F8F9FC',
          color: '#64748B',
          fontWeight: 700,
          fontSize: '0.69rem',
          letterSpacing: '0.035em',
          textTransform: 'uppercase',
          borderBottom: '1px solid #E4E8F0',
          padding: '9px 12px',
          whiteSpace: 'nowrap',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          borderRadius: 18,
          border: '1px solid #E4E8F0',
          boxShadow: '0 20px 44px rgba(23, 32, 51, 0.16)',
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
          color: '#172033',
          backgroundColor: '#F8F9FC',
          borderBottom: '1px solid #E4E8F0',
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
          backgroundColor: '#F8F9FC',
          padding: '12px 18px 14px',
          borderTop: '1px solid #E4E8F0',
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
        standardSuccess: {
          backgroundColor: '#ECF8F3',
          color: '#0F5C41',
          border: '1px solid #BCE8D7',
        },
        standardWarning: {
          backgroundColor: '#FDF6E9',
          color: '#8C5A10',
          border: '1px solid #F3D9A6',
        },
        standardError: {
          backgroundColor: '#FDF0F0',
          color: '#9A2E2E',
          border: '1px solid #F4C4C4',
        },
        standardInfo: {
          backgroundColor: '#EEF1FB',
          color: '#27378B',
          border: '1px solid #CFD7F0',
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
          backgroundColor: '#172033',
        },
      },
    },
  },
});

export default theme;
