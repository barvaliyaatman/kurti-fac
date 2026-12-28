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
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ContentCutOutlinedIcon from '@mui/icons-material/ContentCutOutlined';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import FactoryOutlinedIcon from '@mui/icons-material/FactoryOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import HandymanOutlinedIcon from '@mui/icons-material/HandymanOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import OutboundOutlinedIcon from '@mui/icons-material/OutboundOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import ProgramList from './features/programs/ProgramList';
import ProgramForm from './features/programs/ProgramForm';
import ProgramDetail from './features/programs/ProgramDetail';
import CuttingCompletePage from './features/cutting/CuttingCompletePage';
import CuttingPage from './features/cutting/CuttingPage';
import CuttingStockScreen from './features/cutting/CuttingStockScreen';
import DashboardPage from './features/dashboard/DashboardPage';
import FabricEntryScreen from './features/fabric/FabricEntryScreen';
import PendingStockScreen from './features/fabric/PendingStockScreen';
import FabricHistoryScreen from './features/fabric/FabricHistoryScreen';
import GodownScreen from './features/godown/GodownScreen';
import HandworkScreen from './features/handwork/HandworkScreen';
import IssueMaterialPage from './features/neck-dupatta/IssueMaterialPage';
import ProductionIssueScreen from './features/neck-dupatta/ProductionIssueScreen';
import ReturnMaterialPage from './features/neck-dupatta/ReturnMaterialPage';
import SettingsScreen from './features/settings/SettingsScreen';
import UsersScreen from './features/users/UsersScreen';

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
  const [currentView, setCurrentView] = useState('dashboard');
  const [selectedProgramId, setSelectedProgramId] = useState(null);
  const [fabricDefaultProgramId, setFabricDefaultProgramId] = useState('');
  const [issuePreselect, setIssuePreselect] = useState(null);
  const [cuttingCompleteInitialTab, setCuttingCompleteInitialTab] = useState('PENDING');
  const [programsVersion, setProgramsVersion] = useState(0);
  const [stockVersion, setStockVersion] = useState(0);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const bumpProgramsVersion = () => setProgramsVersion((n) => n + 1);
  const bumpStockVersion = () => setStockVersion((n) => n + 1);

  // Single source of truth for shell & module UI visibility.
  // Missing or unknown roles default to hiding all create/edit/users navigation.
  const canManagePrograms = role === 'ADMIN';
  const isAdmin = canManagePrograms;
  const canViewFabric = role === 'ADMIN' || role === 'OWNER';
  const canViewProductionIssue = role === 'ADMIN' || role === 'OWNER' || role === 'CUTTING_MASTER';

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

  const navigateToList = () => {
    setCurrentView('list');
    setSelectedProgramId(null);
  };

  const navigateToNew = () => {
    if (!canManagePrograms) return;
    setSelectedProgramId(null);
    setCurrentView('new');
  };

  const navigateToDetail = (id) => {
    setSelectedProgramId(id);
    setCurrentView('detail');
  };

  const navigateToEdit = (id) => {
    if (!canManagePrograms) return;
    setSelectedProgramId(id);
    setCurrentView('edit');
  };

  const navigateToUsers = () => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setCurrentView('users');
  };

  const navigateToSettings = () => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setCurrentView('settings');
  };

  const navigateToFabricEntry = (defaultProgId = '') => {
    if (!isAdmin) return;
    setSelectedProgramId(null);
    setFabricDefaultProgramId(typeof defaultProgId === 'string' ? defaultProgId : '');
    setCurrentView('fabric-entry');
  };

  const navigateToPendingStock = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('pending-stock');
  };

  const navigateToFabricHistory = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('fabric-history');
  };

  const navigateToGodown = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('godown');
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

  const navigateToCutting = () => {
    if (!canViewProductionIssue) return;
    setSelectedProgramId(null);
    setCurrentView('cutting');
  };

  const navigateToCuttingComplete = (initialTab = 'PENDING') => {
    if (!canViewProductionIssue) return;
    setSelectedProgramId(null);
    setCuttingCompleteInitialTab(initialTab === 'COMPLETED' ? 'COMPLETED' : 'PENDING');
    setCurrentView('cutting-complete');
  };

  const handleDashboardNavigate = (view, tab) => {
    if (view === 'issue-material') navigateToIssueMaterial(null);
    else if (view === 'return-material') navigateToReturnMaterial();
    else if (view === 'cutting') navigateToCutting();
    else if (view === 'cutting-complete') navigateToCuttingComplete(tab);
  };

  const navigateToMaterialAllocation = navigateToGodown;

  const navigateToNeckDupatta = () => navigateToIssueMaterial(null);

  const navigateToHandwork = () => {
    if (!canViewFabric) return;
    setSelectedProgramId(null);
    setCurrentView('handwork');
  };

  const navigateToProductionIssue = () => {
    if (!canViewProductionIssue) return;
    setSelectedProgramId(null);
    setCurrentView('production-issue');
  };

  const navigateToCuttingStock = () => {
    if (!canViewProductionIssue) return;
    setSelectedProgramId(null);
    setCurrentView('cutting-stock');
  };

  const navItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <DashboardOutlinedIcon fontSize="small" />,
      onClick: navigateToDashboard,
      active: currentView === 'dashboard',
    },
    {
      id: 'list',
      label: 'Designs',
      icon: <ListAltOutlinedIcon fontSize="small" />,
      onClick: navigateToList,
      active: currentView === 'list' || currentView === 'detail',
    },
    ...(isAdmin
      ? [
        {
          id: 'new',
          label: 'New Design',
          icon: <AddBoxOutlinedIcon fontSize="small" />,
          onClick: navigateToNew,
          active: currentView === 'new',
        },
        {
          id: 'fabric-entry',
          label: 'Fabric Entry',
          icon: <Inventory2OutlinedIcon fontSize="small" />,
          onClick: navigateToFabricEntry,
          active: currentView === 'fabric-entry',
        },
      ]
      : []),
    ...(canViewFabric
      ? [
        {
          id: 'pending-stock',
          label: 'Pending Stock',
          icon: <HourglassTopOutlinedIcon fontSize="small" />,
          onClick: navigateToPendingStock,
          active: currentView === 'pending-stock',
        },
        {
          id: 'godown',
          label: 'Godown',
          icon: <WarehouseOutlinedIcon fontSize="small" />,
          onClick: navigateToGodown,
          active: currentView === 'godown' || currentView === 'material-allocation',
        },
        {
          id: 'issue-material',
          label: 'Issue Material',
          icon: <OutboundOutlinedIcon fontSize="small" />,
          onClick: () => navigateToIssueMaterial(null),
          active: currentView === 'issue-material' || currentView === 'neck-dupatta',
        },
        {
          id: 'return-material',
          label: 'Return Material',
          icon: <AssignmentReturnOutlinedIcon fontSize="small" />,
          onClick: navigateToReturnMaterial,
          active: currentView === 'return-material',
        },
        {
          id: 'handwork',
          label: 'Handwork',
          icon: <HandymanOutlinedIcon fontSize="small" />,
          onClick: navigateToHandwork,
          active: currentView === 'handwork',
        },
        {
          id: 'fabric-history',
          label: 'Fabric History',
          icon: <HistoryOutlinedIcon fontSize="small" />,
          onClick: navigateToFabricHistory,
          active: currentView === 'fabric-history',
        },
      ]
      : []),
    ...(canViewProductionIssue
      ? [
        {
          id: 'cutting',
          label: 'Cutting',
          icon: <ContentCutOutlinedIcon fontSize="small" />,
          onClick: navigateToCutting,
          active: currentView === 'cutting',
        },
        {
          id: 'cutting-complete',
          label: 'Cutting Complete',
          icon: <CheckCircleOutlineOutlinedIcon fontSize="small" />,
          onClick: () => navigateToCuttingComplete('PENDING'),
          active: currentView === 'cutting-complete',
        },
        {
          id: 'production-issue',
          label: 'Production Issue',
          icon: <SendOutlinedIcon fontSize="small" />,
          onClick: navigateToProductionIssue,
          active: currentView === 'production-issue',
        },
        {
          id: 'cutting-stock',
          label: 'Cutting Stock',
          icon: <ContentCutOutlinedIcon fontSize="small" />,
          onClick: navigateToCuttingStock,
          active: currentView === 'cutting-stock',
        },
      ]
      : []),
    ...(isAdmin
      ? [
        {
          id: 'users',
          label: 'Users',
          icon: <GroupOutlinedIcon fontSize="small" />,
          onClick: navigateToUsers,
          active: currentView === 'users',
        },
        {
          id: 'settings',
          label: 'Settings',
          icon: <SettingsOutlinedIcon fontSize="small" />,
          onClick: navigateToSettings,
          active: currentView === 'settings',
        },
      ]
      : []),
  ];

  const mobileNavValue =
    currentView === 'detail' || currentView === 'edit'
      ? 'list'
      : currentView === 'material-allocation'
        ? 'godown'
        : currentView === 'neck-dupatta'
          ? 'issue-material'
          : currentView;

  const handleMobileNavChange = (_event, nextValue) => {
    if (nextValue === 'dashboard') navigateToDashboard();
    else if (nextValue === 'list') navigateToList();
    else if (nextValue === 'new') navigateToNew();
    else if (nextValue === 'fabric-entry') navigateToFabricEntry();
    else if (nextValue === 'pending-stock') navigateToPendingStock();
    else if (nextValue === 'godown') navigateToGodown();
    else if (nextValue === 'issue-material') navigateToIssueMaterial(null);
    else if (nextValue === 'return-material') navigateToReturnMaterial();
    else if (nextValue === 'material-allocation') navigateToMaterialAllocation();
    else if (nextValue === 'neck-dupatta') navigateToNeckDupatta();
    else if (nextValue === 'handwork') navigateToHandwork();
    else if (nextValue === 'cutting') navigateToCutting();
    else if (nextValue === 'cutting-complete') navigateToCuttingComplete('PENDING');
    else if (nextValue === 'production-issue') navigateToProductionIssue();
    else if (nextValue === 'cutting-stock') navigateToCuttingStock();
    else if (nextValue === 'fabric-history') navigateToFabricHistory();
    else if (nextValue === 'users') navigateToUsers();
    else if (nextValue === 'settings') navigateToSettings();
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
            (!canManagePrograms &&
              (currentView === 'new' ||
                currentView === 'edit' ||
                currentView === 'fabric-entry' ||
                currentView === 'users' ||
                currentView === 'settings')) ||
            (!canViewFabric &&
              (currentView === 'pending-stock' ||
                currentView === 'godown' ||
                currentView === 'issue-material' ||
                currentView === 'return-material' ||
                currentView === 'material-allocation' ||
                currentView === 'neck-dupatta' ||
                currentView === 'handwork' ||
                currentView === 'fabric-history')) ||
            (!canViewProductionIssue &&
              (currentView === 'cutting' ||
                currentView === 'cutting-complete' ||
                currentView === 'production-issue' ||
                currentView === 'cutting-stock'))) && (
              <DashboardPage
                role={role}
                refreshKey={stockVersion + programsVersion}
                onNavigate={handleDashboardNavigate}
              />
            )}

          {currentView === 'list' && (
              <ProgramList
                role={role}
                canManagePrograms={canManagePrograms}
                refreshKey={programsVersion}
                onSelectProgram={navigateToDetail}
                onNewProgram={canManagePrograms ? navigateToNew : undefined}
                onEditProgram={canManagePrograms ? navigateToEdit : undefined}
                onProgramsChanged={bumpProgramsVersion}
              />
            )}

          {canManagePrograms && currentView === 'new' && (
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

          {canManagePrograms && currentView === 'edit' && (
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
              canManagePrograms={canManagePrograms}
              programId={selectedProgramId}
              refreshKey={programsVersion + stockVersion}
              onBack={navigateToList}
              onEdit={canManagePrograms ? navigateToEdit : undefined}
              onAddFabric={canManagePrograms ? (progId) => navigateToFabricEntry(progId) : undefined}
              onOpenIssueMaterial={canViewFabric ? navigateToIssueMaterial : undefined}
              onDeleted={bumpProgramsVersion}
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

          {canViewFabric && currentView === 'pending-stock' && (
            <PendingStockScreen
              role={role}
              programsVersion={programsVersion}
              onAssigned={bumpStockVersion}
            />
          )}

          {canViewFabric && (currentView === 'godown' || currentView === 'material-allocation') && (
            <GodownScreen
              role={role}
              refreshKey={stockVersion + programsVersion}
              onStockChanged={bumpStockVersion}
              onOpenIssueMaterial={navigateToIssueMaterial}
            />
          )}

          {canViewFabric && (currentView === 'issue-material' || currentView === 'neck-dupatta') && (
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

          {canViewFabric && currentView === 'handwork' && (
            <HandworkScreen
              role={role}
              refreshKey={stockVersion}
              onChanged={bumpStockVersion}
            />
          )}

          {canViewProductionIssue && currentView === 'cutting' && (
            <CuttingPage
              role={role}
              refreshKey={stockVersion + programsVersion}
              onChanged={() => {
                bumpStockVersion();
                bumpProgramsVersion();
              }}
            />
          )}

          {canViewProductionIssue && currentView === 'cutting-complete' && (
            <CuttingCompletePage
              role={role}
              initialTab={cuttingCompleteInitialTab}
              refreshKey={stockVersion + programsVersion}
              onChanged={() => {
                bumpStockVersion();
                bumpProgramsVersion();
              }}
            />
          )}

          {canViewProductionIssue && currentView === 'production-issue' && (
            <ProductionIssueScreen
              role={role}
              refreshKey={stockVersion}
              onIssued={bumpStockVersion}
            />
          )}

          {canViewProductionIssue && currentView === 'cutting-stock' && (
            <CuttingStockScreen
              role={role}
              refreshKey={stockVersion}
            />
          )}

          {canViewFabric && currentView === 'fabric-history' && (
            <FabricHistoryScreen
              role={role}
              programsVersion={programsVersion}
            />
          )}

          {isAdmin && currentView === 'users' && (
            <UsersScreen role={role} />
          )}

          {isAdmin && currentView === 'settings' && (
            <SettingsScreen role={role} />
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
