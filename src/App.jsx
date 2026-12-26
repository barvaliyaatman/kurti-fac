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
import FactoryOutlinedIcon from '@mui/icons-material/FactoryOutlined';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import ProgramList from './features/programs/ProgramList';
import ProgramForm from './features/programs/ProgramForm';
import ProgramDetail from './features/programs/ProgramDetail';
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
  const [currentView, setCurrentView] = useState('list'); // 'list' | 'new' | 'edit' | 'detail' | 'users'
  const [selectedProgramId, setSelectedProgramId] = useState(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Single source of truth for Phase 1 shell & Program UI visibility.
  // Missing or unknown roles default to hiding all create/edit/users navigation.
  const canManagePrograms = role === 'ADMIN';
  const isAdmin = canManagePrograms;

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

  const navItems = [
    {
      id: 'list',
      label: 'Programs',
      icon: <ListAltOutlinedIcon fontSize="small" />,
      onClick: navigateToList,
      active: currentView === 'list' || currentView === 'detail',
    },
    ...(isAdmin
      ? [
        {
          id: 'new',
          label: 'New Program',
          icon: <AddBoxOutlinedIcon fontSize="small" />,
          onClick: navigateToNew,
          active: currentView === 'new',
        },
        {
          id: 'users',
          label: 'Users',
          icon: <GroupOutlinedIcon fontSize="small" />,
          onClick: navigateToUsers,
          active: currentView === 'users',
        },
      ]
      : []),
  ];

  const mobileNavValue =
    currentView === 'detail' || currentView === 'edit' ? 'list' : currentView;

  const handleMobileNavChange = (_event, nextValue) => {
    if (nextValue === 'list') navigateToList();
    else if (nextValue === 'new') navigateToNew();
    else if (nextValue === 'users') navigateToUsers();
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
            onClick={navigateToList}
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
              Phase 1 Foundation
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
          {(currentView === 'list' ||
            (!canManagePrograms &&
              (currentView === 'new' || currentView === 'edit' || currentView === 'users'))) && (
              <ProgramList
                canManagePrograms={canManagePrograms}
                onSelectProgram={navigateToDetail}
                onNewProgram={canManagePrograms ? navigateToNew : undefined}
                onEditProgram={canManagePrograms ? navigateToEdit : undefined}
              />
            )}

          {canManagePrograms && currentView === 'new' && (
            <ProgramForm
              onCancel={navigateToList}
              onSuccess={navigateToList}
            />
          )}

          {canManagePrograms && currentView === 'edit' && (
            <ProgramForm
              programId={selectedProgramId}
              onCancel={() => navigateToDetail(selectedProgramId)}
              onSuccess={() => navigateToDetail(selectedProgramId)}
            />
          )}

          {currentView === 'detail' && (
            <ProgramDetail
              canManagePrograms={canManagePrograms}
              programId={selectedProgramId}
              onBack={navigateToList}
              onEdit={canManagePrograms ? navigateToEdit : undefined}
            />
          )}

          {isAdmin && currentView === 'users' && (
            <UsersScreen role={role} />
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
          sx={{ height: 58 }}
        >
          {navItems.map((item) => (
            <BottomNavigationAction
              key={item.id}
              value={item.id}
              label={item.label}
              icon={item.icon}
              sx={{
                minWidth: 0,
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
