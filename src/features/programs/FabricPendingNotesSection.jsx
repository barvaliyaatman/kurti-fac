import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import NoteAltOutlinedIcon from '@mui/icons-material/NoteAltOutlined';
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined';
import defaultNoteService, {
  FABRIC_PENDING_NOTE_STATUS,
  buildFabricTypeSuggestions,
  partitionPendingNotes,
  validatePendingNoteInput,
} from '../../services/fabricPendingNoteService.js';
import { formatDisplayDate } from '../../services/godownService.js';

function FieldLabel({ children, required = false }) {
  return (
    <Typography
      variant="caption"
      sx={{
        display: 'block',
        fontWeight: 700,
        fontSize: '0.78rem',
        color: '#334155',
        mb: 0.6,
      }}
    >
      {children}
      {required && (
        <Box component="span" sx={{ color: '#DC5353', ml: 0.35 }}>
          *
        </Box>
      )}
    </Typography>
  );
}

function NoteStatusBadge({ completed = false }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.55,
        px: 1,
        py: 0.28,
        borderRadius: '9999px',
        backgroundColor: completed ? '#D8F1E6' : '#F9EBD0',
        color: completed ? '#0F6344' : '#8C5E0F',
        fontSize: '0.7rem',
        fontWeight: 700,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      <Box
        component="span"
        sx={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          backgroundColor: completed ? '#16845B' : '#D99A28',
        }}
      />
      {completed ? 'Received / Completed' : 'Pending'}
    </Box>
  );
}

/**
 * Design-wise Fabric Pending Notes section for Design Details.
 * - ADMIN: Add, edit, mark Received/Completed, reopen, and soft-delete (with confirm).
 * - OWNER: Read-only view of active notes and completed history.
 * - CUTTING_MASTER / other: Hidden completely.
 */
export default function FabricPendingNotesSection({
  role = null,
  program,
  programColors = [],
  fabricGroups = [],
  noteService = defaultNoteService,
  refreshKey = 0,
  onNotesChanged,
}) {
  const isAdmin = role === 'ADMIN';
  const canView = role === 'ADMIN' || role === 'OWNER';

  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [migrationPending, setMigrationPending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [busyId, setBusyId] = useState(null);

  // Add / Edit dialog state
  const [formOpen, setFormOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(null);
  const [fabricType, setFabricType] = useState('');
  const [colorId, setColorId] = useState('');
  const [pendingDetails, setPendingDetails] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadNotes = useCallback(async () => {
    if (!canView || !program?.id) {
      setNotes([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    const res = await noteService.listNotes({ programId: program.id });
    if (res.migrationPending) {
      setMigrationPending(true);
      setNotes([]);
      setLoadError('');
    } else if (res.error) {
      setMigrationPending(false);
      setNotes([]);
      setLoadError(res.error.message || 'Unable to load Fabric Pending Notes.');
    } else {
      setMigrationPending(false);
      setNotes(res.data || []);
    }
    setLoading(false);
  }, [canView, program?.id, noteService]);

  useEffect(() => {
    loadNotes();
  }, [loadNotes, refreshKey]);

  const { active, completed, activeCount, completedCount } = useMemo(
    () => partitionPendingNotes(notes),
    [notes]
  );

  const fabricSuggestions = useMemo(
    () => buildFabricTypeSuggestions(fabricGroups, notes),
    [fabricGroups, notes]
  );

  if (!canView) return null;

  const openAddDialog = () => {
    setEditingNote(null);
    setFabricType('');
    setColorId('');
    setPendingDetails('');
    setFormErrors({});
    setActionError('');
    setFormOpen(true);
  };

  const openEditDialog = (note) => {
    setEditingNote(note);
    setFabricType(note.fabric_type || '');
    setColorId(note.program_color_id || '');
    setPendingDetails(note.pending_details || '');
    setFormErrors({});
    setActionError('');
    setFormOpen(true);
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    if (!isAdmin || saving) return;
    const check = validatePendingNoteInput(
      {
        programId: program.id,
        fabricType,
        pendingDetails,
        programColorId: colorId || null,
      },
      { requireProgramId: !editingNote }
    );
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }

    setSaving(true);
    setFormErrors({});
    setActionError('');
    setFeedback('');

    try {
      const res = editingNote
        ? await noteService.updateNote(editingNote.id, {
            fabricType: check.sanitized.fabricType,
            pendingDetails: check.sanitized.pendingDetails,
            programColorId: check.sanitized.programColorId,
          })
        : await noteService.createNote({
            programId: program.id,
            fabricType: check.sanitized.fabricType,
            pendingDetails: check.sanitized.pendingDetails,
            programColorId: check.sanitized.programColorId,
          });

      if (!res.success) {
        setActionError(res.error || 'Could not save note.');
        return;
      }

      setFormOpen(false);
      setFeedback(editingNote ? 'Pending note updated.' : 'Pending fabric note added.');
      await loadNotes();
      onNotesChanged?.();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (note, targetStatus) => {
    if (!isAdmin || !note?.id || busyId) return;
    setBusyId(note.id);
    setActionError('');
    setFeedback('');
    try {
      const res = await noteService.setNoteStatus(note.id, targetStatus);
      if (!res.success) {
        setActionError(res.error || 'Could not update note status.');
        return;
      }
      setFeedback(
        targetStatus === FABRIC_PENDING_NOTE_STATUS.COMPLETED
          ? 'Note marked Received / Completed.'
          : 'Note reopened as Pending.'
      );
      await loadNotes();
      onNotesChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !deleteTarget?.id || deleting) return;
    setDeleting(true);
    setActionError('');
    setFeedback('');
    try {
      const res = await noteService.deleteNote(deleteTarget.id);
      if (!res.success) {
        setActionError(res.error || 'Could not delete note.');
        return;
      }
      setDeleteTarget(null);
      setFeedback('Pending note deleted.');
      await loadNotes();
      onNotesChanged?.();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Box
      sx={{
        mb: 2.5,
        backgroundColor: '#FFFFFF',
        borderRadius: '16px',
        border: `1px solid ${activeCount > 0 ? '#EBD09B' : '#E4E8F0'}`,
        boxShadow: '0 2px 10px rgba(23, 32, 51, 0.045)',
        overflow: 'clip',
      }}
    >
      {/* Section Header */}
      <Box
        sx={{
          px: { xs: 1.75, sm: 2.25 },
          py: 1.3,
          borderBottom: '1px solid #EAEEF5',
          backgroundColor: activeCount > 0 ? '#FEF9EE' : '#F8F9FC',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          flexWrap: 'wrap',
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Box
            sx={{
              width: 30,
              height: 30,
              borderRadius: '9px',
              backgroundColor: activeCount > 0 ? '#D99A28' : '#3448B5',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <NoteAltOutlinedIcon sx={{ fontSize: 17 }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <Typography sx={{ fontWeight: 800, fontSize: { xs: '0.94rem', sm: '1rem' }, color: '#172033' }}>
                Fabric Pending Notes
              </Typography>
              <Box
                component="span"
                sx={{
                  minWidth: 22,
                  height: 20,
                  px: 0.75,
                  borderRadius: '9999px',
                  backgroundColor: activeCount > 0 ? '#F9EBD0' : '#E6EBFA',
                  color: activeCount > 0 ? '#8C5E0F' : '#24358F',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {activeCount}
              </Box>
            </Stack>
            <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.71rem', display: 'block' }}>
              Manual reminders for fabric still pending on Design {program?.program_code}
            </Typography>
          </Box>
        </Stack>

        {isAdmin && (
          <Button
            size="small"
            variant="contained"
            startIcon={<AddOutlinedIcon sx={{ fontSize: 16 }} />}
            disabled={migrationPending}
            onClick={openAddDialog}
            sx={{
              minHeight: 36,
              px: 1.5,
              borderRadius: '10px',
              fontWeight: 700,
              fontSize: '0.78rem',
              textTransform: 'none',
              boxShadow: 'none',
              backgroundColor: '#D99A28',
              '&:hover': { boxShadow: 'none', backgroundColor: '#B07917' },
            }}
          >
            Add Note
          </Button>
        )}
      </Box>

      {/* Body */}
      <Box sx={{ p: { xs: 1.5, sm: 2 } }}>
        {feedback && (
          <Alert severity="success" onClose={() => setFeedback('')} sx={{ mb: 1.25, borderRadius: '10px' }}>
            {feedback}
          </Alert>
        )}
        {actionError && (
          <Alert severity="error" onClose={() => setActionError('')} sx={{ mb: 1.25, borderRadius: '10px' }}>
            {actionError}
          </Alert>
        )}

        {migrationPending ? (
          <Stack direction="row" spacing={1} sx={{ p: 1.5, borderRadius: '10px', backgroundColor: '#FEF9EE', border: '1px solid #EBD09B', alignItems: 'flex-start' }}>
            <InfoOutlinedIcon sx={{ fontSize: 18, color: '#B07917', mt: 0.1, flexShrink: 0 }} />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#8C5E0F', fontSize: '0.82rem' }}>
                Database update pending approval
              </Typography>
              <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.74rem' }}>
                Fabric Pending Notes will be ready to save once the draft migration is approved and applied on Supabase.
              </Typography>
            </Box>
          </Stack>
        ) : loading ? (
          <Stack direction="row" spacing={1.25} sx={{ py: 2, justifyContent: 'center', alignItems: 'center' }}>
            <CircularProgress size={18} sx={{ color: '#D99A28' }} />
            <Typography variant="caption" color="text.secondary">
              Loading notes...
            </Typography>
          </Stack>
        ) : loadError ? (
          <Alert
            severity="error"
            action={<Button color="inherit" size="small" onClick={loadNotes}>Retry</Button>}
            sx={{ borderRadius: '10px' }}
          >
            {loadError}
          </Alert>
        ) : (
          <Stack spacing={1.25}>
            {/* Active Notes */}
            {active.length === 0 ? (
              <Box sx={{ py: 2, textAlign: 'center' }}>
                <Typography variant="body2" sx={{ color: '#64748B', fontSize: '0.83rem' }}>
                  No pending fabric notes for this Design.
                </Typography>
              </Box>
            ) : (
              <Stack spacing={1}>
                {active.map((note) => {
                  const isBusy = busyId === note.id;
                  const colorLabel = note.color_name
                    ? `${note.color_no ? `#${note.color_no} · ` : ''}${note.color_name}`
                    : '';
                  return (
                    <Box
                      key={note.id}
                      sx={{
                        p: { xs: 1.35, sm: 1.5 },
                        borderRadius: '12px',
                        backgroundColor: '#FFFDF8',
                        border: '1px solid #EBD09B',
                        borderLeft: '4px solid #D99A28',
                      }}
                    >
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.4 }}>
                            <Typography sx={{ fontWeight: 800, fontSize: '0.92rem', color: '#172033' }}>
                              {note.fabric_type}
                            </Typography>
                            {colorLabel && (
                              <Box
                                component="span"
                                sx={{
                                  px: 0.85,
                                  py: 0.15,
                                  borderRadius: '6px',
                                  backgroundColor: '#EAE3FA',
                                  color: '#5A3BA3',
                                  fontSize: '0.7rem',
                                  fontWeight: 700,
                                }}
                              >
                                {colorLabel}
                              </Box>
                            )}
                          </Stack>
                          <Typography variant="body2" sx={{ color: '#334155', fontSize: '0.84rem', mt: 0.45, lineHeight: 1.4, wordBreak: 'break-word' }}>
                            {note.pending_details}
                          </Typography>
                          {note.created_at && (
                            <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.69rem', display: 'block', mt: 0.45 }}>
                              Added {formatDisplayDate(note.created_at.slice(0, 10))}
                            </Typography>
                          )}
                        </Box>

                        <NoteStatusBadge completed={false} />
                      </Stack>

                      {isAdmin && (
                        <Stack
                          direction="row"
                          spacing={0.85}
                          sx={{ mt: 1.15, pt: 1, borderTop: '1px solid #F2E3C2', alignItems: 'center', justifyContent: 'space-between' }}
                        >
                          <Button
                            size="small"
                            variant="contained"
                            startIcon={<CheckCircleOutlineOutlinedIcon sx={{ fontSize: 16 }} />}
                            disabled={isBusy}
                            onClick={() => handleToggleStatus(note, FABRIC_PENDING_NOTE_STATUS.COMPLETED)}
                            sx={{
                              minHeight: 34,
                              px: 1.4,
                              borderRadius: '9px',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              textTransform: 'none',
                              boxShadow: 'none',
                              backgroundColor: '#16845B',
                              '&:hover': { boxShadow: 'none', backgroundColor: '#0F6344' },
                            }}
                          >
                            {isBusy ? 'Updating...' : 'Mark Received'}
                          </Button>

                          <Stack direction="row" spacing={0.5}>
                            <Tooltip title="Edit note">
                              <IconButton
                                size="small"
                                aria-label="Edit pending note"
                                disabled={isBusy}
                                onClick={() => openEditDialog(note)}
                                sx={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: '8px',
                                  border: '1px solid #DCE2EE',
                                  backgroundColor: '#FFFFFF',
                                  color: '#3448B5',
                                }}
                              >
                                <EditOutlinedIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete note">
                              <IconButton
                                size="small"
                                aria-label="Delete pending note"
                                disabled={isBusy}
                                onClick={() => setDeleteTarget(note)}
                                sx={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: '8px',
                                  border: '1px solid #F0C0C4',
                                  backgroundColor: '#FFFFFF',
                                  color: '#DC5353',
                                }}
                              >
                                <DeleteOutlineOutlinedIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        </Stack>
                      )}
                    </Box>
                  );
                })}
              </Stack>
            )}

            {/* Completed / History Accordion */}
            {completedCount > 0 && (
              <Box>
                <Box
                  component="button"
                  type="button"
                  onClick={() => setShowHistory((p) => !p)}
                  aria-expanded={showHistory}
                  sx={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 1.35,
                    py: 0.85,
                    minHeight: 38,
                    borderRadius: '10px',
                    border: '1px solid #AEDAC7',
                    backgroundColor: showHistory ? '#D8F1E6' : '#F2FAF6',
                    color: '#0F6344',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                  }}
                >
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <HistoryOutlinedIcon sx={{ fontSize: 16 }} />
                    <span>Completed History ({completedCount})</span>
                  </Stack>
                  <ExpandMoreOutlinedIcon
                    sx={{
                      fontSize: 18,
                      transition: 'transform 180ms ease',
                      transform: showHistory ? 'rotate(180deg)' : 'rotate(0deg)',
                    }}
                  />
                </Box>

                <Collapse in={showHistory} timeout="auto" unmountOnExit>
                  <Stack spacing={0.85} sx={{ mt: 1 }}>
                    {completed.map((note) => {
                      const isBusy = busyId === note.id;
                      const colorLabel = note.color_name
                        ? `${note.color_no ? `#${note.color_no} · ` : ''}${note.color_name}`
                        : '';
                      return (
                        <Box
                          key={note.id}
                          sx={{
                            p: 1.25,
                            borderRadius: '11px',
                            backgroundColor: '#F6FBF9',
                            border: '1px solid #CBE8DC',
                            borderLeft: '4px solid #16845B',
                          }}
                        >
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                            <Box sx={{ minWidth: 0, flex: 1 }}>
                              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                                <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: '#172033' }}>
                                  {note.fabric_type}
                                </Typography>
                                {colorLabel && (
                                  <Typography variant="caption" sx={{ color: '#5A3BA3', fontWeight: 700, fontSize: '0.7rem' }}>
                                    · {colorLabel}
                                  </Typography>
                                )}
                              </Stack>
                              <Typography variant="body2" sx={{ color: '#475569', fontSize: '0.8rem', mt: 0.3, wordBreak: 'break-word' }}>
                                {note.pending_details}
                              </Typography>
                              {note.completed_at && (
                                <Typography variant="caption" sx={{ color: '#0F6344', fontSize: '0.69rem', display: 'block', mt: 0.35 }}>
                                  Completed {formatDisplayDate(note.completed_at.slice(0, 10))}
                                </Typography>
                              )}
                            </Box>
                            <NoteStatusBadge completed />
                          </Stack>

                          {isAdmin && (
                            <Stack direction="row" spacing={0.75} sx={{ mt: 0.9, justifyContent: 'flex-end' }}>
                              <Button
                                size="small"
                                variant="text"
                                startIcon={<ReplayOutlinedIcon sx={{ fontSize: 15 }} />}
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(note, FABRIC_PENDING_NOTE_STATUS.PENDING)}
                                sx={{ minHeight: 30, fontSize: '0.72rem', fontWeight: 700, color: '#3448B5', textTransform: 'none' }}
                              >
                                Reopen
                              </Button>
                              <IconButton
                                size="small"
                                aria-label="Delete completed note"
                                disabled={isBusy}
                                onClick={() => setDeleteTarget(note)}
                                sx={{ width: 30, height: 30, color: '#DC5353' }}
                              >
                                <DeleteOutlineOutlinedIcon sx={{ fontSize: 16 }} />
                              </IconButton>
                            </Stack>
                          )}
                        </Box>
                      );
                    })}
                  </Stack>
                </Collapse>
              </Box>
            )}
          </Stack>
        )}
      </Box>

      {/* Add / Edit Pending Note Dialog */}
      <Dialog open={formOpen} onClose={() => !saving && setFormOpen(false)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={handleSave} noValidate>
          <DialogTitle sx={{ pb: 1, fontWeight: 800, color: '#172033' }}>
            {editingNote ? 'Edit Fabric Pending Note' : 'Add Fabric Pending Note'}
          </DialogTitle>
          <DialogContent sx={{ pt: 1 }}>
            <Stack spacing={2}>
              {actionError && (
                <Alert severity="error" sx={{ borderRadius: '10px' }}>
                  {actionError}
                </Alert>
              )}

              <Box>
                <FieldLabel required>Fabric Type</FieldLabel>
                <Autocomplete
                  freeSolo
                  options={fabricSuggestions}
                  inputValue={fabricType}
                  onInputChange={(_e, val) => {
                    setFabricType(val);
                    if (formErrors.fabricType) setFormErrors((p) => ({ ...p, fabricType: '' }));
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      size="small"
                      placeholder="e.g. Roman, Coral, Mal Chanderi"
                      error={Boolean(formErrors.fabricType)}
                      helperText={formErrors.fabricType || 'Select an existing fabric or type a new one.'}
                    />
                  )}
                />
              </Box>

              <Box>
                <FieldLabel>Color (Optional)</FieldLabel>
                <FormControl fullWidth size="small">
                  <Select
                    displayEmpty
                    value={colorId}
                    onChange={(e) => setColorId(e.target.value)}
                  >
                    <MenuItem value="">
                      <em>No specific Color</em>
                    </MenuItem>
                    {programColors.map((pc) => (
                      <MenuItem key={pc.id} value={pc.id}>
                        {pc.color_no ? `#${pc.color_no} · ` : ''}
                        {pc.color_name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>

              <Box>
                <FieldLabel required>Pending Details / Quantity</FieldLabel>
                <TextField
                  fullWidth
                  multiline
                  minRows={3}
                  size="small"
                  placeholder="e.g. 2 rolls (~160 m) pending from supplier, expected Friday"
                  value={pendingDetails}
                  onChange={(e) => {
                    setPendingDetails(e.target.value);
                    if (formErrors.pendingDetails) setFormErrors((p) => ({ ...p, pendingDetails: '' }));
                  }}
                  error={Boolean(formErrors.pendingDetails)}
                  helperText={formErrors.pendingDetails || ''}
                />
              </Box>
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button color="inherit" onClick={() => setFormOpen(false)} disabled={saving} sx={{ textTransform: 'none' }}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={saving}
              sx={{
                textTransform: 'none',
                fontWeight: 700,
                boxShadow: 'none',
                backgroundColor: '#D99A28',
                '&:hover': { boxShadow: 'none', backgroundColor: '#B07917' },
              }}
            >
              {saving ? 'Saving...' : editingNote ? 'Save Changes' : 'Add Note'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onClose={() => !deleting && setDeleteTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ pb: 1, fontWeight: 800, color: '#172033' }}>
          Delete Note?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Remove the pending note for <strong>{deleteTarget?.fabric_type}</strong>
            {deleteTarget?.color_name ? ` (${deleteTarget.color_name})` : ''}?
          </Typography>
          {deleteTarget?.pending_details && (
            <Box
              sx={{
                mt: 1.25,
                p: 1.15,
                borderRadius: '10px',
                backgroundColor: '#F8F9FC',
                border: '1px solid #E4E8F0',
              }}
            >
              <Typography variant="caption" sx={{ color: '#334155', fontSize: '0.78rem' }}>
                {deleteTarget.pending_details}
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button color="inherit" onClick={() => setDeleteTarget(null)} disabled={deleting} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleting}
            onClick={handleConfirmDelete}
            sx={{ textTransform: 'none', fontWeight: 700, boxShadow: 'none' }}
          >
            {deleting ? 'Deleting...' : 'Delete Note'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
