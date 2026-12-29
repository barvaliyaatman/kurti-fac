import assert from 'node:assert/strict';
import fs from 'node:fs';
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

console.log('Running Six-Page Approved App Foundation tests...\n');

// 1. Dynamic operational reset cutoff helpers
{
  const cutoff = '2026-12-28T16:33:26.000792+00:00';
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:25.999+00:00', cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:26.000792+00:00', cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:33:27.000+00:00', cutoff), true);
  assert.equal(isAfterResetCutoff(null, cutoff), false);
  assert.equal(isAfterResetCutoff('2026-12-28T16:00:00+00:00', null), true);

  const rows = [
    { id: 'old', created_at: '2026-12-28T15:00:00+00:00' },
    { id: 'new', created_at: '2026-12-28T17:00:00+00:00' },
  ];
  assert.deepEqual(
    filterAfterResetCutoff(rows, cutoff, 'created_at').map((r) => r.id),
    ['new']
  );
  console.log('PASS 1: Dynamic reset cutoff helpers verified');
}

// 2. Cutoff service graceful fallback
{
  const svcMissing = createWorkflowCutoffService({
    client: {
      rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }),
    },
  });
  const res = await svcMissing.getOperationalResetCutoff();
  assert.equal(res.resetAt, null);
  assert.equal(res.unavailable, true);
  console.log('PASS 2: Workflow cutoff service fallback verified');
}

// 3. Pending Issue & General Godown row builders
{
  const godownRows = [
    {
      key: 'k1',
      program_id: 'p1',
      program_code: '2005',
      program_color_id: 'c1',
      color_name: 'Red',
      fabric_type: 'Coral',
      general_meters: 360,
      neck_meters: 12.5,
      dupatta_meters: 0,
    },
    {
      key: 'k2',
      program_id: 'p2',
      program_code: '2005-2',
      program_color_id: 'c2',
      color_name: 'Blue',
      fabric_type: 'Coral',
      general_meters: 0,
      neck_meters: 0,
      dupatta_meters: 8,
    },
  ];
  const pending = buildPendingIssueRows(godownRows);
  assert.deepEqual(
    pending.map((p) => [p.program_code, p.component, p.available_meters]),
    [
      ['2005', 'NECK', 12.5],
      ['2005-2', 'DUPATTA', 8],
    ]
  );
  const general = buildGodownGeneralRows(godownRows);
  assert.deepEqual(
    general.map((g) => [g.program_code, g.color_name, g.available_general_meters]),
    [['2005', 'Red', 360]]
  );
  assert.deepEqual(getAllowedDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('DUPATTA'), ['EMBROIDERY']);
  assert.equal(summarizeGodownDashboardStock([]).hasStock, false);
  console.log('PASS 3: Issue Material Neck/Dupatta/General rules verified');
}

// 4. Strictly 6 approved navigation items in App.jsx & removed pages deleted
{
  const appJsx = fs.readFileSync('src/App.jsx', 'utf8');
  const navBlock = appJsx.match(/const navItems = \[([\s\S]*?)\];\s*\n\s*const mobileNavValue/)?.[1] || '';
  const navLabels = [...navBlock.matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(navLabels, [
    'Job Card / Design',
    'Fabric Entry',
    'Godown',
    'Design Register',
    'Issue Material',
    'Return Material',
  ]);

  const removedPaths = [
    'src/features/dashboard/DashboardPage.jsx',
    'src/features/cutting/CuttingPage.jsx',
    'src/features/cutting/CuttingCompletePage.jsx',
    'src/features/cutting/CuttingStockScreen.jsx',
    'src/features/settings/SettingsScreen.jsx',
    'src/features/history/HistoryRecycleBinPage.jsx',
    'src/features/fabric/FabricHistoryScreen.jsx',
    'src/features/fabric/PendingStockScreen.jsx',
    'src/features/godown/MaterialAllocationScreen.jsx',
    'src/features/handwork/HandworkScreen.jsx',
    'src/features/neck-dupatta/NeckDupattaIssueScreen.jsx',
    'src/features/neck-dupatta/ProductionIssueScreen.jsx',
    'src/features/users/UsersScreen.jsx',
    'src/services/api.js',
    'src/services/cuttingWorkflowService.js',
    'src/services/cuttingStockService.js',
    'src/services/userManagementService.js',
  ];
  for (const p of removedPaths) {
    assert.equal(fs.existsSync(p), false, `${p} must be permanently removed`);
  }
  console.log('PASS 4: Strictly 6 approved pages retained and all unapproved pages permanently deleted');
}

console.log('\nALL 4/4 SIX-PAGE FOUNDATION TESTS PASSED!\n');
