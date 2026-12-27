import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import defaultSizeCombinationService from '../../services/sizeCombinationService.js';
import SizeCombinationDialog from './SizeCombinationDialog.jsx';

/**
 * Admin-only Settings screen for managing reusable Size Combinations
 * (e.g., M-XXL, M-3XL, L-3XL).
 * - Used combinations cannot be deleted; deactivate instead.
 */
export default function SettingsScreen({
  role = 'ADMIN',
  service = defaultSizeCombinationService,
}) {
  const isAdmin = role === 'ADMIN';

  const [combinations, setCombinations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busyId, setBusyId] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);

  const loadCombinations = useCallback(async () => {
    setLoading(true);
    setError('');
    const res = await service.listSizeCombinations({ includeInactive: true });
    if (res.error) {
      setCombinations([]);
      setError(res.error.message || 'Unable to load Size Combinations.');
    } else {
      setCombinations(res.data || []);
    }
    setLoading(false);
  }, [service]);

  useEffect(() => {
    if (isAdmin) {
      loadCombinations();
    }
  }, [isAdmin, loadCombinations]);

  if (!isAdmin) {
    return (
      <Box sx={{ maxWidth: 540, mx: 'auto', py: 6 }}>
        <Card>
          <CardContent sx={{ p: 5, textAlign: 'center' }}>
            <Stack spacing={3} sx={{ alignItems: 'center' }}>
              <BlockOutlinedIcon color="error" />
              <Typography variant="h4">Access Denied</Typography>
              <Alert severity="error" role="alert" sx={{ width: '100%' }}>
                Only an active Admin can manage Settings.
              </Alert>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const handleToggleActive = async (combo) => {
    if (busyId) return;
    setBusyId(combo.id);
    setError('');
    setFeedback('');
    try {
      const nextActive = !combo.is_active;
      const res = await service.updateSizeCombination(
        combo.id,
        {
          label: combo.label,
          sizes: combo.sizes,
          isActive: nextActive,
          reason: nextActive ? 'Activated Size Combination' : 'Deactivated Size Combination',
        },
        { existingCombinations: combinations }
      );
      if (!res.success) {
        setError(res.error || 'Unable to update status.');
        return;
      }
      setFeedback(`${res.data.label} ${nextActive ? 'activated' : 'deactivated'}.`);
      await loadCombinations();
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (combo) => {
    if (busyId || combo.usage_count > 0) return;
    setBusyId(combo.id);
    setError('');
    setFeedback('');
    try {
      const res = await service.deleteSizeCombination(combo.id);
      if (!res.success) {
        setError(res.error || 'Unable to delete Size Combination.');
        return;
      }
      setFeedback(`Deleted unused Size Combination "${combo.label}".`);
      await loadCombinations();
    } finally {
      setBusyId('');
    }
  };

  return (
    <Box sx={{ maxWidth: 960, mx: 'auto', pb: 12 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { xs: 'stretch', sm: 'center' }, mb: 3 }}
      >
        <Box>
          <Typography variant="h3" component="h1">
            Settings — Size Combinations
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Reusable ordered size ranges shared across all Designs. Combinations used by existing Colors cannot be deleted; deactivate instead.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            startIcon={<RefreshOutlinedIcon fontSize="small" />}
            onClick={loadCombinations}
            disabled={loading}
            sx={{ borderColor: 'divider', minHeight: 36 }}
          >
            Refresh
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<AddOutlinedIcon fontSize="small" />}
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
            sx={{ minHeight: 36 }}
          >
            New Combination
          </Button>
        </Stack>
      </Stack>

      {feedback && (
        <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
          {feedback}
        </Alert>
      )}

      {error && (
        <Alert severity="error" role="alert" sx={{ mb: 2.5, fontSize: '0.8125rem' }}>
          {error}
        </Alert>
      )}

      {loading ? (
        <Box role="status" sx={{ py: 10, textAlign: 'center' }}>
          <CircularProgress size={26} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading Size Combinations...
          </Typography>
        </Box>
      ) : combinations.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No Size Combinations found yet.
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile compact list */}
          <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
            {combinations.map((c) => {
              const inUse = c.usage_count > 0;
              return (
                <Card key={c.id} variant="outlined">
                  <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography variant="body1" sx={{ fontWeight: 700 }}>
                        {c.label}
                      </Typography>
                      <Chip
                        size="small"
                        label={c.is_active ? 'Active' : 'Inactive'}
                        color={c.is_active ? 'success' : 'default'}
                        variant="outlined"
                      />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
                      {(c.sizes || []).join(' · ')} — Used in {c.usage_count} color(s)
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<EditOutlinedIcon fontSize="small" />}
                        onClick={() => {
                          setEditing(c);
                          setDialogOpen(true);
                        }}
                        disabled={busyId === c.id}
                        sx={{ minHeight: 32 }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        color={c.is_active ? 'warning' : 'success'}
                        onClick={() => handleToggleActive(c)}
                        disabled={busyId === c.id}
                        sx={{ minHeight: 32 }}
                      >
                        {c.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                      {!inUse && (
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                          onClick={() => handleDelete(c)}
                          disabled={busyId === c.id}
                          sx={{ minHeight: 32 }}
                        >
                          Delete
                        </Button>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>

          {/* Desktop compact table */}
          <Card sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden' }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Label</TableCell>
                    <TableCell>Sizes</TableCell>
                    <TableCell align="right">Used In</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {combinations.map((c) => {
                    const inUse = c.usage_count > 0;
                    return (
                      <TableRow key={c.id} hover>
                        <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {c.label}
                        </TableCell>
                        <TableCell>
                          <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                            {(c.sizes || []).map((sz) => (
                              <Chip key={sz} size="small" label={sz} variant="outlined" />
                            ))}
                          </Stack>
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {c.usage_count} color(s)
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={c.is_active ? 'Active' : 'Inactive'}
                            color={c.is_active ? 'success' : 'default'}
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => {
                                setEditing(c);
                                setDialogOpen(true);
                              }}
                              disabled={busyId === c.id}
                              sx={{ minHeight: 30 }}
                            >
                              Edit
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color={c.is_active ? 'warning' : 'success'}
                              onClick={() => handleToggleActive(c)}
                              disabled={busyId === c.id}
                              sx={{ minHeight: 30 }}
                            >
                              {c.is_active ? 'Deactivate' : 'Activate'}
                            </Button>
                            <Tooltip
                              title={inUse ? 'Used by existing Design Colors. Deactivate instead.' : 'Delete unused combination'}
                            >
                              <span>
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="error"
                                  onClick={() => handleDelete(c)}
                                  disabled={inUse || busyId === c.id}
                                  sx={{ minHeight: 30 }}
                                >
                                  Delete
                                </Button>
                              </span>
                            </Tooltip>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      )}

      <SizeCombinationDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        editingCombination={editing}
        existingCombinations={combinations}
        service={service}
        onSaved={(saved) => {
          setFeedback(
            editing
              ? `Updated Size Combination "${saved.label}".`
              : `Created Size Combination "${saved.label}".`
          );
          loadCombinations();
        }}
      />
    </Box>
  );
}
