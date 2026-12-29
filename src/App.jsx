import React, { useState } from 'react';
import {
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Chip,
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
import FactoryOutlinedIcon from '@mui/icons-material/FactoryOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import DashboardPage from './features/dashboard/DashboardPage';
import ProgramList from './features/programs/ProgramList';
import ProgramForm from './features/programs/ProgramForm';
import ProgramDetail from './features/programs/ProgramDetail';
import FabricEntryScreen from './features/fabric/FabricEntryScreen';
import GodownScreen from './features/godown/GodownScreen';
import IssueMaterialPage from './features/neck-dupatta/IssueMaterialPage';
import ReturnMaterialPage from './features/neck-dupatta/ReturnMaterialPage';

const SIDEBAR_WIDTH = 220;

function getRoleBadgeLabel(role) {
  if (role === 'ADMIN') return 'ADMIN';
  if (role === 'OWNER') return 'OWNER';
  if (role === 'CUTTING_MASTER') return 'CUTTING MASTER';
  return 'READ ONLY';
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

  const bumpProgramsVersion = () => setProgramsVersion((n) => n + 1);
  const bumpStockVersion = () => setStockVersion((n) => n + 1);

  const isAdmin = role === 'ADMIN';
  const canViewFabric = role === 'ADMIN' || role === 'OWNER';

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
        minHeight: '100vh',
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
          backgroundColor: 'background.paper',
          borderBottom: '1px solid',
          borderColor: 'divider',
          zIndex: (theme) => theme.zIndex.drawer + 1,
        }}
      >
        <Toolbar
          sx={{
            minHeight: { xs: 56, md: 60 },
            px: { xs: 3, md: 4 },
            justifyContent: 'space-between',
            gap: 2,
          }}
        >
          <Box
            component="button"
            type="button"
            onClick={navigateToDashboard}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              cursor: 'pointer',
              background: 'none',
              border: 'none',
              padding: 0,
              textAlign: 'left',
            }}
          >
            <Box
              sx={{
                width: 34,
                height: 34,
                borderRadius: '8px',
                backgroundColor: 'primary.main',
                color: 'primary.contrastText',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FactoryOutlinedIcon fontSize="small" />
            </Box>
            <Box>
              <Typography
                variant="body1"
                sx={{ fontWeight: 700, lineHeight: 1.2, color: 'text.primary' }}
              >
                Kurti Factory
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', lineHeight: 1.1 }}
              >
                {profile?.full_name || user?.phone || 'Production App'}
              </Typography>
            </Box>
          </Box>

          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            {role && (
              <Chip
                size="small"
                label={getRoleBadgeLabel(role)}
                color={role === 'ADMIN' ? 'primary' : role === 'OWNER' ? 'warning' : 'info'}
                variant="outlined"
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}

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
                  borderColor: 'divider',
                  minHeight: 36,
                  px: { xs: 2, sm: 3 },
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
      <Box sx={{ display: 'flex', flex: 1 }}>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: 'none', md: 'block' },
            width: SIDEBAR_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: SIDEBAR_WIDTH,
              boxSizing: 'border-box',
              top: 60,
              height: 'calc(100vh - 60px)',
              borderRight: '1px solid',
              borderColor: 'divider',
              backgroundColor: 'background.paper',
            },
          }}
        >
          <Box sx={{ p: 2 }}>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ px: 2, py: 1, display: 'block', fontWeight: 700, textTransform: 'uppercase' }}
            >
              Navigation
            </Typography>
            <List disablePadding>
              {navItems.map((item) => (
                <ListItemButton
                  key={item.id}
                  selected={item.active}
                  onClick={item.onClick}
                  sx={{
                    borderRadius: '8px',
                    mb: 0.5,
                    minHeight: 42,
                    '&.Mui-selected': {
                      backgroundColor: 'primary.light',
                      color: 'primary.main',
                      '& .MuiListItemIcon-root': {
                        color: 'primary.main',
                      },
                    },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 34 }}>{item.icon}</ListItemIcon>
                  <ListItemText
                    primary={item.label}
                    slotProps={{ primary: { variant: 'body2', fontWeight: item.active ? 600 : 500 } }}
                  />
                </ListItemButton>
              ))}
            </List>
            <Divider sx={{ my: 2 }} />
            <Typography variant="caption" color="text.secondary" sx={{ px: 2, display: 'block' }}>
              Factory Workspace
            </Typography>
          </Box>
        </Drawer>

        <Box
          component="main"
          sx={{
            flex: 1,
            minWidth: 0,
            px: { xs: 3, sm: 4 },
            py: { xs: 4, sm: 5 },
            pb: { xs: 18, md: 6 },
          }}
        >
          {(currentView === 'dashboard' ||
            (!isAdmin && (currentView === 'new' || currentView === 'edit' || currentView === 'fabric-entry')) ||
            (!canViewFabric &&
              (currentView === 'godown' ||
                currentView === 'issue-material' ||
                currentView === 'return-material'))) && (
            <DashboardPage
              role={role}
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
            />
          )}

          {canViewFabric && currentView === 'godown' && (
            <GodownScreen
              role={role}
              refreshKey={stockVersion + programsVersion}
              onStockChanged={bumpStockVersion}
              onOpenIssueMaterial={navigateToIssueMaterial}
              onSelectDesign={navigateToDetail}
              showLegacyGodownUi={false}
            />
          )}

          {canViewFabric && currentView === 'issue-material' && (
            <IssueMaterialPage
              role={role}
              preselected={issuePreselect}
              refreshKey={stockVersion + programsVersion}
              onIssued={bumpStockVersion}
            />
          )}

          {canViewFabric && currentView === 'return-material' && (
            <ReturnMaterialPage
              role={role}
              refreshKey={stockVersion + programsVersion}
              onReturned={bumpStockVersion}
            />
          )}
        </Box>
      </Box>

      {/* Mobile Bottom Navigation */}
      <Paper
        elevation={3}
        sx={{
          display: { xs: 'block', md: 'none' },
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          zIndex: (theme) => theme.zIndex.appBar,
          borderTop: '1px solid',
          borderColor: 'divider',
        }}
      >
        <BottomNavigation
          value={mobileNavValue}
          onChange={handleMobileNavChange}
          showLabels
          sx={{
            height: 58,
            overflowX: 'auto',
            justifyContent: { xs: 'flex-start', sm: 'center' },
          }}
        >
          {navItems.map((item) => (
            <BottomNavigationAction
              key={item.id}
              value={item.id}
              label={item.label}
              icon={item.icon}
              sx={{
                minWidth: 72,
                flexShrink: 0,
                padding: '6px 8px',
                borderRadius: 0,
              }}
            />
          ))}
        </BottomNavigation>
      </Paper>
    </Box>
  );
}
