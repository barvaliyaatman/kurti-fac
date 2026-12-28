import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import RestoreFromTrashOutlinedIcon from '@mui/icons-material/RestoreFromTrashOutlined';
import defaultProgramService from '../../services/programService.js';
import FabricHistoryScreen from '../fabric/FabricHistoryScreen.jsx';

/**
 * Combined `History / Recycle Bin` view composing existing modules:
 *  - Tab 1: Fabric History (existing `FabricHistoryScreen` — read-only for Owner)
 *  - Tab 2 (Admin only): Recycle Bin (existing `listDeletedPrograms` / `restoreProgram`)
 * Permanent deletion stays disabled; immutable ledger & audit history are preserved.
 */
export default function HistoryRecycleBinPage({
  role,
  programsVersion = 0,
  onProgramsChanged,
  programService = defaultProgramService,
}) {
  const isAdmin = role === 'ADMIN';
  const [tab, setTab] = useState('HISTORY'); // 'HISTORY' | 'RECYCLE_BIN'

  const [deletedPrograms, setDeletedPrograms] = useState([]);
  const [recycleLoading, setRecycleLoading] = useState(false);
  const [recycleError, setRecycleError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [restoringId, setRestoringId] = useState('');

  const loadRecycleBin = useCallback(async () => {
    if (!isAdmin) return;
    setRecycleLoading(true);
    setRecycleError('');
    const res = await programService.listDeletedPrograms();
    if (res.error) {
      setDeletedPrograms([]);
      setRecycleError(res.error.message || 'Unable to load Recycle Bin.');
    } else {
      setDeletedPrograms(res.data || []);
    }
    setRecycleLoading(false);
  }, [isAdmin, programService]);

  useEffect(() => {
    if (tab === 'RECYCLE_BIN' && isAdmin) {
      loadRecycleBin();
    }
  }, [tab, isAdmin, loadRecycleBin, programsVersion]);

  const handleRestore = async (dp) => {
    if (!isAdmin || restoringId) return;
    setRestoringId(dp.id);
    setRecycleError('');
    setFeedback('');
    try {
      const res = await programService.restoreProgram(dp.id);
      if (!res.success) {
        setRecycleError(res.error || 'Unable to restore Design.');
        return;
      }
      setFeedback(`Design ${dp.program_code} restored.`);
      await loadRecycleBin();
      onProgramsChanged?.();
    } finally {
      setRestoringId('');
    }
  };

  return (
    <Box sx={{ maxWidth: 1080, mx: 'auto', pb: 12 }}>
      <Box sx={{ mb: 2 }}>
        <Typography variant="h3" component="h1">
          History / Recycle Bin
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
          Immutable Fabric Entry history{isAdmin ? ' and soft-deleted Design recovery.' : '.'}
        </Typography>
      </Box>

      {isAdmin && (
        <Card variant="outlined" sx={{ mb: 2.5 }}>
          <Tabs
            value={tab}
            onChange={(_e, next) => setTab(next)}
            sx={{ px: 1 }}
          >
            <Tab
              value="HISTORY"
              icon={<HistoryOutlinedIcon fontSize="small" />}
              iconPosition="start"
              label="Fabric History"
              sx={{ textTransform: 'none', fontWeight: 600, minHeight: 44 }}
            />
            <Tab
              value="RECYCLE_BIN"
              icon={<DeleteOutlineOutlinedIcon fontSize="small" />}
              iconPosition="start"
              label="Recycle Bin"
              sx={{ textTransform: 'none', fontWeight: 600, minHeight: 44 }}
            />
          </Tabs>
        </Card>
      )}

      {tab === 'HISTORY' || !isAdmin ? (
        <FabricHistoryScreen
          role={role}
          programsVersion={programsVersion}
        />
      ) : (
        <Card variant="outlined" sx={{ borderLeft: '3px solid', borderLeftColor: 'warning.main' }}>
          <CardContent sx={{ p: { xs: 2, sm: 2.5 }, '&:last-child': { pb: { xs: 2, sm: 2.5 } } }}>
            <Stack
              direction="row"
              sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}
            >
              <Typography variant="body1" sx={{ fontWeight: 700 }}>
                Recycle Bin — Soft-Deleted Designs
              </Typography>
              <Button
                size="small"
                variant="outlined"
                color="inherit"
                startIcon={<RefreshOutlinedIcon fontSize="small" />}
                onClick={loadRecycleBin}
                disabled={recycleLoading}
                sx={{ borderColor: 'divider' }}
              >
                Refresh
              </Button>
            </Stack>

            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
              Permanent deletion is disabled. Stock ledger and audit history remain immutable. Restore a Design to make it active again.
            </Typography>

            {feedback && (
              <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 1.5, fontSize: '0.8125rem' }}>
                {feedback}
              </Alert>
            )}
            {recycleError && (
              <Alert severity="error" sx={{ mb: 1.5, fontSize: '0.8125rem' }}>
                {recycleError}
              </Alert>
            )}

            {recycleLoading ? (
              <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress size={22} /></Box>
            ) : deletedPrograms.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                Recycle Bin is empty.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {deletedPrograms.map((dp) => (
                  <Stack
                    key={dp.id}
                    direction={{ xs: 'column', sm: 'row' }}
                    sx={{
                      p: 1.5,
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: '8px',
                      justifyContent: 'space-between',
                      alignItems: { xs: 'flex-start', sm: 'center' },
                      gap: 1,
                    }}
                  >
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        Design {dp.program_code} · {dp.party_name || 'No Party'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Reason: {dp.delete_reason || '—'}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="outlined"
                      color="success"
                      startIcon={<RestoreFromTrashOutlinedIcon fontSize="small" />}
                      onClick={() => handleRestore(dp)}
                      disabled={restoringId === dp.id}
                    >
                      {restoringId === dp.id ? 'Restoring...' : 'Restore'}
                    </Button>
                  </Stack>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>
      )}
    </Box>
  );
}
