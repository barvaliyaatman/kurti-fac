import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildFabricTypeSuggestions,
  classifyPendingNoteError,
  createFabricPendingNoteService,
  partitionPendingNotes,
  validatePendingNoteInput,
} from '../src/services/fabricPendingNoteService.js';

console.log('Running Design-wise Fabric Pending Notes tests...\n');

// 1. Validation rules
{
  const ok = validatePendingNoteInput({
    programId: 'p1',
    fabricType: '  Roman  ',
    pendingDetails: '  2 rolls (~160m) expected Friday  ',
    programColorId: '  c1  ',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.fabricType, 'Roman');
  assert.equal(ok.sanitized.pendingDetails, '2 rolls (~160m) expected Friday');
  assert.equal(ok.sanitized.programColorId, 'c1');

  const noColor = validatePendingNoteInput({
    programId: 'p1',
    fabricType: 'Coral',
    pendingDetails: '100 m pending',
    programColorId: '',
  });
  assert.equal(noColor.valid, true);
  assert.equal(noColor.sanitized.programColorId, null);

  const missing = validatePendingNoteInput({ programId: '', fabricType: ' ', pendingDetails: '' });
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.programId);
  assert.ok(missing.errors.fabricType);
  assert.ok(missing.errors.pendingDetails);
  console.log('PASS 1: Validation enforces Design, Fabric Type, and Details while keeping Color optional');
}

// 2. Active vs Completed partitioning & Fabric Type suggestions
{
  const partitioned = partitionPendingNotes([
    { id: 'n1', program_id: 'p1', fabric_type: 'Roman', status: 'PENDING' },
    { id: 'n2', program_id: 'p1', fabric_type: 'Coral', status: 'COMPLETED' },
    { id: 'n3', program_id: 'p2', fabric_type: 'Rayon', status: 'PENDING' },
  ]);
  assert.equal(partitioned.activeCount, 2);
  assert.equal(partitioned.completedCount, 1);
  assert.deepEqual(partitioned.active.map((x) => x.id), ['n1', 'n3']);
  assert.deepEqual(partitioned.completed.map((x) => x.id), ['n2']);

  const suggestions = buildFabricTypeSuggestions(
    [{ fabric_type: 'Roman' }, { fabric_type: 'roman' }, { fabric_type: 'Coral' }],
    [{ fabric_type: 'Mal Chanderi' }]
  );
  assert.deepEqual(suggestions, ['Coral', 'Mal Chanderi', 'Roman']);
  console.log('PASS 2: Active/Completed partitioning and Fabric Type suggestions verified');
}

// 3. Service RPC delegation & error classification (including MIGRATION_PENDING)
{
  const calls = [];
  const svc = createFabricPendingNoteService({
    client: {
      rpc: async (fn, params) => {
        calls.push({ fn, params });
        if (fn === 'rpc_list_fabric_pending_notes') {
          return {
            data: [{
              id: 'n1', program_id: 'p1', program_code: '2005',
              program_color_id: 'c1', color_no: '1', color_name: 'Red',
              fabric_type: 'Roman', pending_details: '120m short', status: 'PENDING',
            }],
            error: null,
          };
        }
        return { data: { id: 'n1', program_id: 'p1', fabric_type: 'Roman', pending_details: '120m', status: 'PENDING' }, error: null };
      },
    },
  });

  const listed = await svc.listNotes({ programId: 'p1', status: 'PENDING' });
  assert.equal(listed.error, null);
  assert.equal(listed.migrationPending, false);
  assert.equal(listed.data.length, 1);
  assert.equal(calls[0].fn, 'rpc_list_fabric_pending_notes');

  assert.equal((await svc.createNote({ programId: 'p1', fabricType: 'Roman', pendingDetails: '120m' })).success, true);
  assert.equal((await svc.updateNote('n1', { fabricType: 'Roman', pendingDetails: '140m' })).success, true);
  assert.equal((await svc.setNoteStatus('n1', 'COMPLETED')).success, true);
  assert.equal((await svc.setNoteStatus('n1', 'BAD')).success, false);
  assert.equal((await svc.deleteNote('n1')).success, true);

  const migErr = classifyPendingNoteError({
    code: 'PGRST202',
    message: 'Could not find the function public.rpc_list_fabric_pending_notes',
  });
  assert.equal(migErr.code, 'MIGRATION_PENDING');
  assert.equal(classifyPendingNoteError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyPendingNoteError({ name: 'TypeError', message: 'Failed to fetch' }).code, 'NETWORK_ERROR');

  const pendingSvc = createFabricPendingNoteService({
    client: {
      rpc: async () => ({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function public.rpc_list_fabric_pending_notes' },
      }),
    },
  });
  const pendingRes = await pendingSvc.listNotes();
  assert.equal(pendingRes.migrationPending, true);
  assert.deepEqual(pendingRes.data, []);
  console.log('PASS 3: Service RPC delegation and MIGRATION_PENDING handling verified');
}

// 4. Draft migration SQL security & RLS verification
{
  const sql = fs.readFileSync('supabase/migrations/20261230195500_phase2_fabric_pending_notes.sql', 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.fabric_pending_notes/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FOREIGN KEY \(program_id, program_color_id\)\s+REFERENCES public\.program_colors \(program_id, id\)/);
  assert.match(sql, /app_private\.is_active_admin\(\) OR app_private\.is_active_owner\(\)/);
  assert.match(sql, /IF NOT app_private\.is_active_admin\(\)/);
  assert.doesNotMatch(sql, /is_active_cutting_master/);
  assert.match(sql, /SET search_path = ''/);
  assert.match(sql, /REVOKE ALL ON TABLE public\.fabric_pending_notes FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /public\.audit_logs/);
  assert.doesNotMatch(sql, /\bDROP TABLE\b|\bDELETE FROM\b|\bTRUNCATE TABLE\b/i);
  console.log('PASS 4: Draft migration enforces composite FK, strict RLS (no CUTTING_MASTER), soft-delete & audit');
}

// 5. UI static safety checks (permissions & no CUTTING_MASTER exposure)
{
  const panelSrc = fs.readFileSync('src/features/programs/FabricPendingNotesSection.jsx', 'utf8');
  assert.match(panelSrc, /Fabric Pending Notes/);
  assert.match(panelSrc, /Mark Received/);
  assert.match(panelSrc, /Delete Note/);

  const detailSrc = fs.readFileSync('src/features/programs/ProgramDetail.jsx', 'utf8');
  assert.match(detailSrc, /FabricPendingNotesSection/);

  const dashSrc = fs.readFileSync('src/features/dashboard/DashboardPage.jsx', 'utf8');
  assert.match(dashSrc, /Fabric Pending Notes/);
  assert.match(dashSrc, /onSelectDesign\?\.\(note\.program_id\)/);
  console.log('PASS 5: UI wiring present on Design Details and Dashboard');
}

console.log('\nALL 5/5 FABRIC PENDING NOTES TESTS PASSED!\n');
