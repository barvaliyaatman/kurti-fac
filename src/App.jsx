import React, { useEffect, useState } from 'react';
import {
  AppBar,
  Avatar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Divider,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  Toolbar,
  Typography,
} from '@mui/material';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import GetAppOutlinedIcon from '@mui/icons-material/GetAppOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import { IconButton, Tooltip } from '@mui/material';
import { ERP_TONES, StatusPill } from './components/ErpUi.jsx';
import BrandMark from './components/BrandMark.jsx';
import GlobalSearchDialog from './components/GlobalSearchDialog.jsx';
import DashboardPage from './features/dashboard/DashboardPage';
import ProgramList from './features/programs/ProgramList';
import ProgramForm from './features/programs/ProgramForm';
import ProgramDetail from './features/programs/ProgramDetail';
import FabricEntryScreen from './features/fabric/FabricEntryScreen';
import GodownScreen from './features/godown/GodownScreen';
import IssueMaterialPage from './features/neck-dupatta/IssueMaterialPage';
import ReturnMaterialPage from './features/neck-dupatta/ReturnMaterialPage';
import SettingsPage from './features/settings/SettingsPage';
import UserManagementPage from './features/users/UserManagementPage';

const MOBILE_NAV_LABELS = {
  dashboard: 'Home',
  new: 'New',
  'fabric-entry': 'Fabric',
  godown: 'Godown',
  list: 'Designs',
  'issue-material': 'Issue',
  'return-material': 'Return',
};

const SIDEBAR_WIDTH = 216;

function getRoleBadgeMeta(role) {
  if (role === 'ADMIN') return { label: 'ADMIN', tone: 'blue' };
  if (role === 'OWNER') return { label: 'OWNER', tone: 'amber' };
  if (role === 'CUTTING_MASTER') return { label: 'CUTTING MASTER', tone: 'lavender' };
  return { label: 'READ ONLY', tone: 'neutral' };
}

function getInitials(name, phone) {
  const raw = (name || phone || 'KF').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase();
}

// Note: user, profile, and role are passed from AuthGate for read-only context.
// UI visibility is NOT backend security; actual permissions are enforced by Supabase RLS.
export default function App({ user, profile, role, onSignOut }) {
  const [currentView, setCurrentView] = useState('dashboard'); // 'dashboard' | 'new' | 'fabric-entry' | 'godown' | 'list' | 'detail' | 'edit' | 'issue-material' | 'return-material'
  const [selectedProgramId, setSelectedProgramId] = useState(null);
  const [fabricDefaultProgramId, setFabricDefaultProgramId] = useState('');
  const [issuePreselect, setIssuePreselect] = useState(null);
  const [programsVersion, setProgramsVersion] = useState(0);
  const [stockVersion, setStockVersion] = useState(0);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => setInstallPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    try {
      installPromptEvent.prompt();
      await installPromptEvent.userChoice;
    } finally {
      setInstallPromptEvent(null);
    }
  };

  const bumpProgramsVersion = () => setProgramsVersion((n) => n + 1);
  const bumpStockVersion = () => setStockVersion((n) => n + 1);

  const isAdmin = role === 'ADMIN';
  const canViewFabric = role === 'ADMIN' || role === 'OWNER';
  const roleBadge = getRoleBadgeMeta(role);

  const handleSignOutClick = async () => {
    if (!onSignOut || isSigningOut) return;
    setIsSigningOut(true);
    try {
      await onSignOut();
    } catch {
      // AuthGate displays the sign-out error banner.
    } finally {
      setIsSigningOut(false);
    }
  };

  const navigateToDashboard = () => {
    setSelectedProgramId(null);
    setCurrentView('dashboard');
  };

  const navigateToNew = () => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setCurrentView('new');
  };

  const navigateToFabricEntry = (defaultProgId = '') => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setFabricDefaultProgramId(typeof defaultProgId === 'string' ? defaultProgId : '');
    setCurrentView('fabric-entry');
  };

  const navigateToGodown = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('godown');
  };

  const navigateToList = () => {
    setSelectedProgramId(null);
    setCurrentView('list');
  };

  const navigateToDetail = (id) => {
    setSelectedProgramId(id);
    setCurrentView('detail');
  };

  const navigateToEdit = (id) => {
    if (!isAdmin) return;
    setSelectedProgramId(id);
    setCurrentView('edit');
  };

  const navigateToIssueMaterial = (preselect = null) => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setIssuePreselect(preselect && typeof preselect === 'object' ? preselect : null);
    setCurrentView('issue-material');
  };

  const navigateToReturnMaterial = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('return-material');
  };

  const navigateToUsers = () => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setCurrentView('users');
  };

  const navigateToSettings = () => {
    setSelectedProgramId(null);
    setCurrentView('settings');
  };

  const handleDashboardNavigate = (view) => {
    if (view === 'list') navigateToList();
    else if (view === 'godown') navigateToGodown();
    else if (view === 'issue-material') navigateToIssueMaterial(null);
    else if (view === 'return-material') navigateToReturnMaterial();
    else if (view === 'new') navigateToNew();
    else if (view === 'fabric-entry') navigateToFabricEntry('');
  };

  // Strictly the 7 approved navigation items, identical on desktop sidebar and mobile bottom navigation.
  const navItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <DashboardOutlinedIcon fontSize="small" />,
      onClick: navigateToDashboard,
      active: currentView === 'dashboard',
    },
    ...(isAdmin
      ? [
        {
          id: 'new',
          label: 'Job Card / Design',
          icon: <AddBoxOutlinedIcon fontSize="small" />,
          onClick: navigateToNew,
          active: currentView === 'new',
        },
        {
          id: 'fabric-entry',
          label: 'Fabric Entry',
          icon: <Inventory2OutlinedIcon fontSize="small" />,
          onClick: () => navigateToFabricEntry(''),
          active: currentView === 'fabric-entry',
        },
      ]
      : []),
    ...(canViewFabric
      ? [
        {
          id: 'godown',
          label: 'Godown',
          icon: <WarehouseOutlinedIcon fontSize="small" />,
          onClick: navigateToGodown,
          active: currentView === 'godown',
        },
      ]
      : []),
    {
      id: 'list',
      label: 'Design Register',
      icon: <ListAltOutlinedIcon fontSize="small" />,
      onClick: navigateToList,
      active: currentView === 'list' || currentView === 'detail' || currentView === 'edit',
    },
    ...(canViewFabric
      ? [
        {
          id: 'issue-material',
          label: 'Issue Material',
          icon: <OutboundOutlinedIcon fontSize="small" />,
          onClick: () => navigateToIssueMaterial(null),
          active: currentView === 'issue-material',
        },
        {
          id: 'return-material',
          label: 'Return Material',
          icon: <AssignmentReturnOutlinedIcon fontSize="small" />,
          onClick: navigateToReturnMaterial,
          active: currentView === 'return-material',
        },
      ]
      : []),
  ];

  const mobileNavValue =
    currentView === 'detail' || currentView === 'edit' ? 'list' : currentView;

  const handleMobileNavChange = (_event, nextValue) => {
    if (nextValue === 'dashboard') navigateToDashboard();
    else if (nextValue === 'new') navigateToNew();
    else if (nextValue === 'fabric-entry') navigateToFabricEntry('');
    else if (nextValue === 'godown') navigateToGodown();
    else if (nextValue === 'list') navigateToList();
    else if (nextValue === 'issue-material') navigateToIssueMaterial(null);
    else if (nextValue === 'return-material') navigateToReturnMaterial();
  };

  return (
    <Box
      sx={{
        minHeight: '100dvh',
        backgroundColor: 'background.default',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Application Bar */}
      <AppBar
        position="sticky"
        elevation={0}
        color="inherit"
        sx={{
          backgroundColor: 'rgba(255, 255, 255, 0.96)',
          backdropFilter: 'blur(12px)',
          borderBottom: '1px solid #e6e8ec',
          pt: 'env(safe-area-inset-top, 0px)',
          zIndex: (theme) => theme.zIndex.drawer + 1,
        }}
      >
        <Toolbar
          sx={{
            minHeight: { xs: 54, md: 56 },
            px: { xs: 1.5, sm: 2.5, md: 3 },
            justifyContent: 'space-between',
            gap: 1.25,
          }}
        >
          <Box
            component="button"
            type="button"
            onClick={navigateToDashboard}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              cursor: 'pointer',
              background: 'none',
              border: 'none',
              padding: 0,
              textAlign: 'left',
              minWidth: 0,
            }}
          >
            <BrandMark size={36} radius="11px" />
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="body1"
                sx={{
                  fontWeight: 800,
                  lineHeight: 1.15,
                  color: '#172033',
                  letterSpacing: '-0.02em',
                  fontSize: { xs: '0.9rem', sm: '0.96rem' },
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Fabric Management
              </Typography>
              <Typography
                variant="caption"
                sx={{ display: 'block', lineHeight: 1.15, color: '#64748b', fontSize: '0.68rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {profile?.full_name || user?.phone || 'Production Workspace'}
              </Typography>
            </Box>
          </Box>

          <Stack direction="row" spacing={{ xs: 0.65, sm: 1 }} sx={{ alignItems: 'center', flexShrink: 0 }}>
            <Tooltip title="Search designs, colors, bills...">
              <IconButton
                size="small"
                aria-label="Open global search"
                onClick={() => setSearchOpen(true)}
                sx={{
                  display: { xs: 'inline-flex', sm: 'none' },
                  border: '1px solid #C9D3F2',
                  backgroundColor: '#EEF1FB',
                  color: '#3448B5',
                  width: 36,
                  height: 36,
                  borderRadius: '10px',
                }}
              >
                <SearchOutlinedIcon sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
            <Box
              component="button"
              type="button"
              aria-label="Open global search"
              onClick={() => setSearchOpen(true)}
              sx={{
                display: { xs: 'none', sm: 'flex' },
                alignItems: 'center',
                gap: 0.9,
                height: 36,
                minWidth: { sm: 165, md: 220 },
                px: 1.35,
                borderRadius: '10px',
                border: '1px solid #DCE2EE',
                backgroundColor: '#F5F7FB',
                color: '#64748B',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: '0.8rem',
                fontWeight: 500,
                transition: 'border-color 140ms ease, background-color 140ms ease',
                '&:hover': {
                  borderColor: '#3448B5',
                  backgroundColor: '#FFFFFF',
                  color: '#172033',
                },
              }}
            >
              <SearchOutlinedIcon sx={{ fontSize: 17, color: '#5B43B8' }} />
              <span>Search...</span>
            </Box>

            {role && (
              <Box sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
                <StatusPill label={roleBadge.label} tone={roleBadge.tone} />
              </Box>
            )}

            {installPromptEvent && (
              <Tooltip title="Install Fabric Management">
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<GetAppOutlinedIcon fontSize="small" />}
                  onClick={handleInstallApp}
                  sx={{
                    minHeight: 36,
                    px: { xs: 1.1, sm: 1.5 },
                    borderRadius: '10px',
                    borderColor: '#C5CEED',
                    backgroundColor: '#EEF1FB',
                    color: '#27378B',
                    fontWeight: 700,
                    textTransform: 'none',
                    whiteSpace: 'nowrap',
                    display: { xs: 'none', sm: 'inline-flex' },
                  }}
                >
                  Install App
                </Button>
              </Tooltip>
            )}

            {isAdmin && (
              <Tooltip title="User Management">
                <IconButton
                  size="small"
                  aria-label="User Management"
                  onClick={navigateToUsers}
                  sx={{
                    border: '1px solid',
                    borderColor: currentView === 'users' ? ERP_TONES.blue.accent : '#e2e8f0',
                    backgroundColor: currentView === 'users' ? ERP_TONES.blue.bg : '#ffffff',
                    color: currentView === 'users' ? ERP_TONES.blue.accent : '#475569',
                    width: 36,
                    height: 36,
                    borderRadius: '10px',
                  }}
                >
                  <ManageAccountsOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}

            <Tooltip title="Settings">
              <IconButton
                size="small"
                aria-label="Settings"
                onClick={navigateToSettings}
                sx={{
                  border: '1px solid',
                  borderColor: currentView === 'settings' ? ERP_TONES.lavender.accent : '#e2e8f0',
                  backgroundColor: currentView === 'settings' ? ERP_TONES.lavender.bg : '#ffffff',
                  color: currentView === 'settings' ? ERP_TONES.lavender.accent : '#475569',
                  width: 36,
                  height: 36,
                  borderRadius: '10px',
                }}
              >
                <SettingsOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>

            {onSignOut && (
              <Button
                variant="outlined"
                color="inherit"
                size="small"
                startIcon={<LogoutOutlinedIcon fontSize="small" />}
                onClick={handleSignOutClick}
                disabled={isSigningOut}
                aria-label="Sign out"
                sx={{
                  borderColor: '#cbd5e1',
                  minHeight: 36,
                  px: { xs: 1.5, sm: 2 },
                }}
              >
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  {isSigningOut ? 'Signing out...' : 'Sign Out'}
                </Box>
              </Button>
            )}
          </Stack>
        </Toolbar>
      </AppBar>

      {/* Body: Desktop Sidebar + Main Content */}
      <Box sx={{ display: 'flex', flex: 1, minWidth: 0 }}>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', md: 'block' },
            width: SIDEBAR_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: SIDEBAR_WIDTH,
              boxSizing: 'border-box',
              top: 56,
              height: 'calc(100dvh - 56px)',
              borderRight: '1px solid #e6e8ec',
              backgroundColor: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            },
          }}
        >
          <Box sx={{ p: 2, overflowY: 'auto' }}>
            <Typography
              variant="caption"
              sx={{
                px: 1.5,
                py: 0.75,
                display: 'block',
                fontWeight: 700,
                fontSize: '0.68rem',
                color: '#94a3b8',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              Main Menu
            </Typography>
            <List disablePadding sx={{ mt: 0.5 }}>
              {navItems.map((item) => (
                <ListItemButton
                  key={item.id}
                  selected={item.active}
                  onClick={item.onClick}
                  sx={{
                    borderRadius: '10px',
                    mb: 0.5,
                    px: 1.5,
                    minHeight: 42,
                    border: '1px solid',
                    borderColor: item.active ? ERP_TONES.blue.border : 'transparent',
                    color: item.active ? ERP_TONES.blue.text : '#334155',
                    '& .MuiListItemIcon-root': {
                      color: item.active ? ERP_TONES.blue.accent : '#64748b',
                    },
                    '&:hover': {
                      backgroundColor: item.active ? ERP_TONES.blue.bg : '#f8fafc',
                    },
                    '&.Mui-selected': {
                      backgroundColor: ERP_TONES.blue.bg,
                      color: ERP_TONES.blue.text,
                      '&:hover': {
                        backgroundColor: ERP_TONES.blue.chipBg,
                      },
                    },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 34 }}>{item.icon}</ListItemIcon>
                  <ListItemText
                    primary={item.label}
                    slotProps={{
                      primary: {
                        variant: 'body2',
                        sx: {
                          fontWeight: item.active ? 700 : 500,
                          color: 'inherit',
                        },
                      },
                    }}
                  />
                </ListItemButton>
              ))}
            </List>
          </Box>

          {/* Admin / System Controls & User Context Footer */}
          <Box sx={{ p: 2 }}>
            {installPromptEvent && (
              <Button
                fullWidth
                size="small"
                variant="outlined"
                startIcon={<GetAppOutlinedIcon fontSize="small" />}
                onClick={handleInstallApp}
                sx={{
                  mb: 1.25,
                  minHeight: 38,
                  borderRadius: '10px',
                  borderColor: '#C5CEED',
                  backgroundColor: '#EEF1FB',
                  color: '#27378B',
                  fontWeight: 700,
                  textTransform: 'none',
                }}
              >
                Install Fabric App
              </Button>
            )}
            <Divider sx={{ mb: 1.25 }} />
            <List disablePadding sx={{ mb: 1.25 }}>
              {isAdmin && (
                <ListItemButton
                  selected={currentView === 'users'}
                  onClick={navigateToUsers}
                  sx={{
                    borderRadius: '10px',
                    mb: 0.5,
                    px: 1.5,
                    minHeight: 38,
                    color: currentView === 'users' ? ERP_TONES.blue.text : '#334155',
                    '&.Mui-selected': { backgroundColor: ERP_TONES.blue.bg },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 34, color: currentView === 'users' ? ERP_TONES.blue.accent : '#64748b' }}>
                    <ManageAccountsOutlinedIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText
                    primary="User Management"
                    slotProps={{ primary: { variant: 'body2', sx: { fontWeight: currentView === 'users' ? 700 : 500 } } }}
                  />
                </ListItemButton>
              )}
              <ListItemButton
                selected={currentView === 'settings'}
                onClick={navigateToSettings}
                sx={{
                  borderRadius: '10px',
                  px: 1.5,
                  minHeight: 38,
                  color: currentView === 'settings' ? ERP_TONES.lavender.text : '#334155',
                  '&.Mui-selected': { backgroundColor: ERP_TONES.lavender.bg },
                }}
              >
                <ListItemIcon sx={{ minWidth: 34, color: currentView === 'settings' ? ERP_TONES.lavender.accent : '#64748b' }}>
                  <SettingsOutlinedIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText
                  primary="Settings"
                  slotProps={{ primary: { variant: 'body2', sx: { fontWeight: currentView === 'settings' ? 700 : 500 } } }}
                />
              </ListItemButton>
            </List>
            <Box
              sx={{
                p: 1.25,
                borderRadius: '12px',
                backgroundColor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                <Avatar
                  sx={{
                    width: 34,
                    height: 34,
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    backgroundColor: ERP_TONES.blue.chipBg,
                    color: ERP_TONES.blue.text,
                  }}
                >
                  {getInitials(profile?.full_name, user?.phone)}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="caption"
                    sx={{
                      display: 'block',
                      fontWeight: 700,
                      color: '#0f172a',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {profile?.full_name || 'Factory User'}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ display: 'block', fontSize: '0.7rem', color: '#64748b' }}
                  >
                    {roleBadge.label}
                  </Typography>
                </Box>
              </Stack>
            </Box>
          </Box>
        </Drawer>

        <Box
          component="main"
          key={currentView}
          className="kf-view-enter"
          sx={{
            flex: 1,
            minWidth: 0,
            px: { xs: 1.25, sm: 2.25, md: 2.75 },
            py: { xs: 1.25, sm: 2.25 },
            pb: { xs: 'calc(96px + env(safe-area-inset-bottom, 0px))', md: 5 },
          }}
        >
          {(currentView === 'dashboard' ||
            (!isAdmin && (currentView === 'new' || currentView === 'edit' || currentView === 'fabric-entry' || currentView === 'users')) ||
            (!canViewFabric &&
              (currentView === 'godown' ||
                currentView === 'issue-material' ||
                currentView === 'return-material'))) && (
            <DashboardPage
              role={role}
              profile={profile}
              refreshKey={programsVersion + stockVersion}
              onNavigate={handleDashboardNavigate}
              onSelectDesign={navigateToDetail}
            />
          )}

          {currentView === 'list' && (
            <ProgramList
              role={role}
              canManagePrograms={isAdmin}
              refreshKey={programsVersion + stockVersion}
              onSelectProgram={navigateToDetail}
              onNewProgram={isAdmin ? navigateToNew : undefined}
              onEditProgram={isAdmin ? navigateToEdit : undefined}
              onProgramsChanged={bumpProgramsVersion}
              showNewButton={false}
              showRecycleBinButton={false}
            />
          )}

          {isAdmin && currentView === 'new' && (
            <ProgramForm
              role={role}
              onCancel={navigateToList}
              onSuccess={(saved) => {
                bumpProgramsVersion();
                if (saved?.id) navigateToDetail(saved.id);
                else navigateToList();
              }}
            />
          )}

          {isAdmin && currentView === 'edit' && (
            <ProgramForm
              role={role}
              programId={selectedProgramId}
              onCancel={() => navigateToDetail(selectedProgramId)}
              onSuccess={() => {
                bumpProgramsVersion();
                navigateToDetail(selectedProgramId);
              }}
            />
          )}

          {currentView === 'detail' && (
            <ProgramDetail
              role={role}
              canManagePrograms={isAdmin}
              programId={selectedProgramId}
              refreshKey={programsVersion + stockVersion}
              onBack={navigateToList}
              onEdit={isAdmin ? navigateToEdit : undefined}
              onAddFabric={isAdmin ? (progId) => navigateToFabricEntry(progId) : undefined}
              onOpenIssueMaterial={canViewFabric ? navigateToIssueMaterial : undefined}
              onDeleted={bumpProgramsVersion}
              onDataChanged={() => {
                bumpProgramsVersion();
                bumpStockVersion();
              }}
              showCrossPageShortcuts={false}
            />
          )}

          {isAdmin && currentView === 'fabric-entry' && (
            <FabricEntryScreen
              role={role}
              defaultProgramId={fabricDefaultProgramId}
              programsVersion={programsVersion}
              onProgramsChanged={bumpProgramsVersion}
              onSaved={bumpStockVersion}
              onNavigate={handleDashboardNavigate}
            />
          )}

          {canViewFabric && currentView === 'godown' && (
            <GodownScreen
              role={role}
              refreshKey={stockVersion + programsVersion}
              onStockChanged={bumpStockVersion}
              onOpenIssueMaterial={navigateToIssueMaterial}
              onSelectDesign={navigateToDetail}
              onNavigate={handleDashboardNavigate}
              showLegacyGodownUi={false}
            />
          )}

          {canViewFabric && currentView === 'issue-material' && (
            <IssueMaterialPage
              role={role}
              preselected={issuePreselect}
              refreshKey={stockVersion + programsVersion}
              onIssued={bumpStockVersion}
              onNavigate={handleDashboardNavigate}
            />
          )}

          {canViewFabric && currentView === 'return-material' && (
            <ReturnMaterialPage
              role={role}
              refreshKey={stockVersion + programsVersion}
              onReturned={bumpStockVersion}
              onNavigate={handleDashboardNavigate}
            />
          )}

          {isAdmin && currentView === 'users' && (
            <UserManagementPage
              role={role}
              currentUserId={user?.id || profile?.id || null}
            />
          )}

          {currentView === 'settings' && (
            <SettingsPage
              user={user}
              profile={profile}
              role={role}
            />
          )}
        </Box>
      </Box>

      {/* Mobile Bottom Navigation — Material 3 pill indicator, all items fit side-by-side at 360px+ */}
      <Paper
        elevation={0}
        sx={{
          display: { xs: 'block', md: 'none' },
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: (theme) => theme.zIndex.appBar,
          borderTop: '1px solid rgba(226, 232, 240, 0.9)',
          backgroundColor: 'rgba(255, 255, 255, 0.97)',
          backdropFilter: 'blur(14px)',
          boxShadow: '0 -6px 20px rgba(15, 23, 42, 0.06)',
          pb: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <BottomNavigation
          value={mobileNavValue}
          onChange={handleMobileNavChange}
          showLabels
          sx={{
            height: 62,
            width: '100%',
            justifyContent: 'space-around',
            backgroundColor: 'transparent',
            overflow: 'hidden',
          }}
        >
          {navItems.map((item) => (
            <BottomNavigationAction
              key={item.id}
              value={item.id}
              label={MOBILE_NAV_LABELS[item.id] || item.label}
              aria-label={item.label}
              icon={
                <Box
                  sx={{
                    width: 44,
                    height: 26,
                    borderRadius: '9999px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: item.active ? '#DFE4F7' : 'transparent',
                    color: item.active ? '#3346A8' : '#64748B',
                    transition: 'background-color 150ms ease, color 150ms ease',
                  }}
                >
                  {item.icon}
                </Box>
              }
              sx={{
                minWidth: 0,
                maxWidth: 'none',
                flex: 1,
                px: 0.15,
                py: 0.75,
                color: '#64748B',
                '& .MuiSvgIcon-root': {
                  fontSize: '1.15rem',
                },
                '& .MuiBottomNavigationAction-label': {
                  fontSize: '0.62rem',
                  fontWeight: item.active ? 700 : 500,
                  mt: 0.3,
                  lineHeight: 1.1,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: '100%',
                },
                '&.Mui-selected': {
                  color: '#3346A8',
                  '& .MuiBottomNavigationAction-label': {
                    fontSize: '0.62rem',
                    fontWeight: 700,
                  },
                },
              }}
            />
          ))}
        </BottomNavigation>
      </Paper>

      <GlobalSearchDialog
        open={searchOpen}
        role={role}
        refreshKey={programsVersion + stockVersion}
        onClose={() => setSearchOpen(false)}
        onSelectDesign={navigateToDetail}
        onNavigate={handleDashboardNavigate}
      />
    </Box>
  );
}
