import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDesignComponentStatusMap,
  classifyCuttingWorkflowError,
  createCuttingWorkflowService,
  formatComponentStatusLabel,
  getCuttingStatusLabel,
  partitionCuttingWorkflow,
} from '../src/services/cuttingWorkflowService.js';
import {
  buildGodownGeneralRows,
  buildPendingIssueRows,
  getAllowedDestinations,
} from '../src/services/neckDupattaService.js';
import {
  summarizeGodownDashboardStock,
} from '../src/services/godownService.js';
import {
  createWorkflowCutoffService,
  filterAfterResetCutoff,
  isAfterResetCutoff,
} from '../src/services/workflowCutoffService.js';

console.log('Running Phase 2 Complete Workflow tests...\n');

// 1. Dynamic operational reset cutoff helpers
{
  const cutoff = '2026-12-28T16:33:26.000792+00:00';
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:25.999+00:00', cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:26.000792+00:00', cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:27.000+00:00', cutoff), true);
  assert.equal(isAfterResetCutoff(null, cutoff), false);
  assert.equal(isAfterResetCutoff('invalid-date', cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:00:00+00:00', null), true);

  const rows = [
    { id: 'old', created_at: '2026-12-28T15:00:00+00:00' },
    { id: 'boundary', created_at: cutoff },
    { id: 'new', created_at: '2026-12-28T17:00:00+00:00' },
  ];
  assert.deepEqual(
    filterAfterResetCutoff(rows, cutoff, 'created_at').map((r) => r.id),
    ['new']
  );
  assert.deepEqual(
    filterAfterResetCutoff(rows, null, 'created_at').map((r) => r.id),
    ['old', 'boundary', 'new']
  );
  console.log('PASS 1: Dynamic reset cutoff boundary filtering verified');
}

// 2. Cutoff service graceful fallback when RPC is not yet applied
{
  const svcOk = createWorkflowCutoffService({
    client: {
      rpc: async (fn) => {
        assert.equal(fn, 'rpc_get_operational_reset_cutoff');
        return {
          data: {
            transaction_id: 'txn-1',
            reset_at: '2026-12-28T16:33:26.000792+00:00',
            reason: 'Operational stock reset',
          },
          error: null,
        };
      },
    },
  });
  const resOk = await svcOk.getOperationalResetCutoff();
  assert.equal(resOk.resetAt, '2026-12-28T16:33:26.000792+00:00');
  assert.equal(resOk.unavailable, false);

  const svcMissing = createWorkflowCutoffService({
    client: {
      rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }),
    },
  });
  const resMissing = await svcMissing.getOperationalResetCutoff();
  assert.equal(resMissing.resetAt, null);
  assert.equal(resMissing.unavailable, true);
  console.log('PASS 2: Workflow cutoff service returns dynamic timestamp and handles missing RPC safely');
}

// 3. Pending Issue rows exclude zero-stock components & keep Neck/Dupatta independent
{
  const godownRows = [
    {
      key: 'k1',
      program_id: 'p1',
      program_code: '2005',
      party_name: 'Party A',
      program_color_id: 'c1',
      color_no: '1',
      color_name: 'Red',
      fabric_type: 'Roman',
      neck_meters: 12.5,
      dupatta_meters: 0,
    },
    {
      key: 'k2',
      program_id: 'p2',
      program_code: '2005-2',
      party_name: 'Party B',
      program_color_id: 'c2',
      color_no: '2',
      color_name: 'Blue',
      fabric_type: 'Coral',
      neck_meters: 0,
      dupatta_meters: 8,
    },
    {
      key: 'k3',
      program_id: 'p3',
      program_code: '2006',
      party_name: 'Party C',
      program_color_id: 'c3',
      color_no: '3',
      color_name: 'Green',
      fabric_type: 'Roman',
      neck_meters: 0,
      dupatta_meters: 0,
    },
  ];
  const pending = buildPendingIssueRows(godownRows);
  assert.equal(pending.length, 2);
  assert.deepEqual(
    pending.map((p) => [p.program_code, p.component, p.available_meters]),
    [
      ['2005', 'NECK', 12.5],
      ['2005-2', 'DUPATTA', 8],
    ]
  );
  assert.deepEqual(getAllowedDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('DUPATTA'), ['EMBROIDERY']);

  // General Godown rows (e.g., 2005-4 red/blue Coral 360m) are exposed for explicit allocation
  const generalRows = buildGodownGeneralRows([
    {
      key: 'g1',
      program_id: 'p-2005-4',
      program_code: '2005-4',
      party_name: 'Party X',
      program_color_id: 'c-red',
      color_name: 'red',
      fabric_type: 'Coral',
      general_meters: 360,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
    },
    {
      key: 'g2',
      program_id: 'p-2005-4',
      program_code: '2005-4',
      party_name: 'Party X',
      program_color_id: 'c-blue',
      color_name: 'blue',
      fabric_type: 'Coral',
      general_meters: 360,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
    },
    {
      key: 'g3',
      program_id: 'p-2005',
      program_code: '2005',
      program_color_id: 'c-zero',
      color_name: 'black',
      fabric_type: 'Coral',
      general_meters: 0,
      neck_meters: 10,
      dupatta_meters: 0,
      neck_pcs: 5,
    },
  ]);
  assert.equal(generalRows.length, 2);
  assert.deepEqual(
    generalRows.map((r) => [r.program_code, r.color_name, r.available_general_meters]),
    [
      ['2005-4', 'blue', 360],
      ['2005-4', 'red', 360],
    ]
  );

  // Dashboard Godown Stock Summary aggregates strictly from canonical rows
  const dashSummary = summarizeGodownDashboardStock([
    {
      program_id: 'p-2005-4',
      program_color_id: 'c-red',
      general_meters: 360,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
    },
    {
      program_id: 'p-2005-4',
      program_color_id: 'c-blue',
      general_meters: 360,
      neck_meters: 10,
      dupatta_meters: 20,
      neck_pcs: 5,
    },
    {
      program_id: 'p-empty',
      program_color_id: 'c-empty',
      general_meters: 0,
      neck_meters: 0,
      dupatta_meters: 0,
      neck_pcs: 0,
    },
  ]);
  assert.deepEqual(dashSummary, {
    designCount: 1,
    colorCount: 2,
    generalMeters: 720,
    neckMeters: 10,
    dupattaMeters: 20,
    neckPcs: 5,
    hasStock: true,
  });
  assert.equal(summarizeGodownDashboardStock([]).hasStock, false);
  console.log('PASS 3: buildPendingIssueRows, buildGodownGeneralRows & Dashboard Godown summary verified');
}

// 4. Cutting workflow partitioning & independent Neck/Dupatta statuses
{
  const wfRows = [
    { program_id: 'p1', program_code: '2005', cutting_status: 'NOT_SENT' },
    { program_id: 'p2', program_code: '2005-2', cutting_status: 'SENT', active_send_event_id: 's-2' },
    { program_id: 'p3', program_code: '2006', cutting_status: 'COMPLETED', completed_event_id: 'c-3' },
  ];
  const { notSent, awaitingComplete, completed } = partitionCuttingWorkflow(wfRows);
  assert.deepEqual(notSent.map((r) => r.program_code), ['2005']);
  assert.deepEqual(awaitingComplete.map((r) => r.program_code), ['2005-2']);
  assert.deepEqual(completed.map((r) => r.program_code), ['2006']);
  assert.equal(getCuttingStatusLabel('NOT_SENT'), 'Not Sent');
  assert.equal(getCuttingStatusLabel('SENT'), 'Sent to Cutting');
  assert.equal(getCuttingStatusLabel('COMPLETED'), 'Cutting Complete');

  const statusMap = buildDesignComponentStatusMap({
    godownRows: [{ program_id: 'p1', neck_meters: 5, dupatta_meters: 0 }],
    neckDupattaIssues: [
      { program_id: 'p3', material_type: 'NECK', meter_qty: 10, total_returned_meters: 4, outstanding_meters: 6 },
      { program_id: 'p3', material_type: 'DUPATTA', meter_qty: 8, total_returned_meters: 8, outstanding_meters: 0 },
    ],
  });
  assert.equal(formatComponentStatusLabel(statusMap.get('p1'), 'NECK'), 'In Godown 5.0 m');
  assert.equal(formatComponentStatusLabel(statusMap.get('p1'), 'DUPATTA'), 'Not Issued');
  assert.equal(formatComponentStatusLabel(statusMap.get('p3'), 'NECK'), 'Pending 6.0 m');
  assert.equal(formatComponentStatusLabel(statusMap.get('p3'), 'DUPATTA'), 'Returned');
  console.log('PASS 4: Cutting status partitioning stays independent from pending Neck/Dupatta returns');
}

// 5. Cutting workflow service RPC calls & error classification
{
  const calls = [];
  const svc = createCuttingWorkflowService({
    client: {
      rpc: async (fn, params) => {
        calls.push({ fn, params });
        if (fn === 'rpc_list_cutting_workflow') return { data: [{ program_id: 'p1', cutting_status: 'NOT_SENT' }], error: null };
        if (fn === 'rpc_send_design_to_cutting') return { data: { id: 'ev-1', event_type: 'SENT' }, error: null };
        if (fn === 'rpc_complete_design_cutting') return { data: { id: 'ev-2', event_type: 'COMPLETED' }, error: null };
        return { data: null, error: null };
      },
    },
  });

  const listRes = await svc.listCuttingWorkflow();
  assert.equal(listRes.error, null);
  assert.equal(listRes.data.length, 1);

  const sendRes = await svc.sendDesignToCutting({ programId: 'p1', remarks: 'Ready', idempotencyKey: 'idem-1' });
  assert.equal(sendRes.success, true);
  assert.equal(calls[1].fn, 'rpc_send_design_to_cutting');
  assert.equal(calls[1].params.p_program_id, 'p1');
  assert.equal('p_pcs' in calls[1].params, false);

  const compRes = await svc.completeDesignCutting({ sendEventId: 'ev-1', remarks: 'Done', idempotencyKey: 'idem-2' });
  assert.equal(compRes.success, true);
  assert.equal(calls[2].fn, 'rpc_complete_design_cutting');
  assert.equal(calls[2].params.p_send_event_id, 'ev-1');
  assert.equal('p_pcs' in calls[2].params, false);

  assert.equal(classifyCuttingWorkflowError({ code: '23505', message: 'already sent' }).code, 'DUPLICATE_ACTION');
  assert.equal(classifyCuttingWorkflowError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyCuttingWorkflowError({ code: 'PGRST202', message: 'rpc_list_cutting_workflow missing' }).code, 'MIGRATION_PENDING');
  console.log('PASS 5: Cutting workflow service RPC delegation and error classification verified');
}

// 6. Static SQL safety & immutability assertions on draft migration
{
  const sql = fs.readFileSync('supabase/migrations/20261228221000_phase2_cutting_workflow_and_cutoff.sql', 'utf8');
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_get_operational_reset_cutoff\(\)/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.design_cutting_events/);
  assert.match(sql, /uq_design_cutting_events_single_complete/);
  assert.match(sql, /trg_design_cutting_events_immutable_row/);
  assert.match(sql, /trg_design_cutting_events_immutable_truncate/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /SET search_path = ''/);
  assert.match(sql, /'ISSUE'::public\.audit_action/);
  assert.match(sql, /'UPDATE'::public\.audit_action/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.rpc_send_design_to_cutting\(uuid, text, uuid\) FROM PUBLIC, anon;/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.rpc_complete_design_cutting\(uuid, text, uuid\) FROM PUBLIC, anon;/);
  assert.doesNotMatch(sql, /\bpcs_qty\b|\bcutting_pcs\b|\btotal_pcs\s+integer/i);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM|TRUNCATE TABLE/i);
  // Ensure design_cutting_events table definition has no PCS column
  const tableBlock = sql.match(/CREATE TABLE IF NOT EXISTS public\.design_cutting_events \(([\s\S]*?)\);/)?.[1] || '';
  assert.doesNotMatch(tableBlock, /\bpcs\b/i);
  console.log('PASS 6: Migration SQL static safety, immutability, RLS, and no-PCS checks passed');
}

// 7. Static UI assertions (no PCS entry inputs in Cutting pages; App wiring; cutoff usage)
{
  const cuttingPage = fs.readFileSync('src/features/cutting/CuttingPage.jsx', 'utf8');
  const cuttingCompletePage = fs.readFileSync('src/features/cutting/CuttingCompletePage.jsx', 'utf8');
  const appJsx = fs.readFileSync('src/App.jsx', 'utf8');
  const godownJsx = fs.readFileSync('src/features/godown/GodownScreen.jsx', 'utf8');
  const issuePage = fs.readFileSync('src/features/neck-dupatta/IssueMaterialPage.jsx', 'utf8');
  const returnPage = fs.readFileSync('src/features/neck-dupatta/ReturnMaterialPage.jsx', 'utf8');

  assert.doesNotMatch(cuttingPage, /type="number"|label=".*PCS/i);
  assert.doesNotMatch(cuttingCompletePage, /type="number"|label=".*PCS/i);
  assert.match(appJsx, /DashboardPage/);
  assert.match(appJsx, /IssueMaterialPage/);
  assert.match(appJsx, /ReturnMaterialPage/);
  assert.match(appJsx, /CuttingPage/);
  assert.match(appJsx, /CuttingCompletePage/);
  assert.match(godownJsx, /filterAfterResetCutoff/);
  assert.match(issuePage, /filterAfterResetCutoff/);
  assert.match(returnPage, /filterAfterResetCutoff/);

  // Confirm strictly the 11 approved navigation labels in App.jsx
  const navBlock = appJsx.match(/const navItems = \[([\s\S]*?)\];\s*\n\s*const mobileNavValue/)?.[1] || '';
  const navLabels = [...navBlock.matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(navLabels, [
    'Dashboard',
    'Job Card / Design',
    'Fabric Entry',
    'Godown',
    'Design Register',
    'Issue Material',
    'Return Material',
    'Cutting',
    'Cutting Complete',
    'Settings',
    'History / Recycle Bin',
  ]);
  for (const hidden of ['Pending Stock', 'Handwork', 'Production Issue', 'Cutting Stock', 'Users']) {
    assert.equal(navLabels.includes(hidden), false, `${hidden} must be hidden from navigation`);
  }
  assert.match(appJsx, /HistoryRecycleBinPage/);
  assert.match(appJsx, /showLegacyGodownUi=\{false\}/);
  assert.match(appJsx, /showNewButton=\{false\}/);
  assert.match(appJsx, /showRecycleBinButton=\{false\}/);
  assert.match(appJsx, /showCrossPageShortcuts=\{false\}/);
  console.log('PASS 7: UI static assertions (PCS-free Cutting, 11 approved nav items, hidden legacy UI, cutoff) passed');
}

console.log('\nAll Phase 2 Complete Workflow tests passed!');
