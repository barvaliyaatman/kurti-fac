import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDashboardOverview,
  buildDesignColorComponentStats,
  buildDesignFabricMetaMap,
  getFabricAvailabilityStatus,
  partitionReturnDesigns,
} from '../src/services/workflowSummaryService.js';
import {
  createCuttingService,
  getCuttingDispatchLabel,
  normalizeCuttingStatus,
} from '../src/services/cuttingService.js';
import {
  buildDirectMainFabricIssueRows,
  getAllowedDestinations,
  getUnselectedMainFabricColors,
} from '../src/services/neckDupattaService.js';

console.log('Running Kurti Factory ERP Workflow & Main Fabric tests...\n');

// 1. Main Fabric rule: ONLY Main Fabric appears; non-main fabric excluded; ZERO duplicate rows
{
  const godownRows = [
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c1', color_no: '151', color_name: 'Red',
      fabric_type: 'Coral', fabric_type_key: 'coral', general_meters: 360, roll_count: 4,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c1', color_no: '151', color_name: 'Red',
      fabric_type: 'Roman', fabric_type_key: 'roman', general_meters: 200, roll_count: 2,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c2', color_no: '152', color_name: 'Blue',
      fabric_type: 'Coral', fabric_type_key: 'coral', general_meters: 150, roll_count: 2,
    },
  ];
  const programColors = [
    { id: 'c1', program_id: 'p1', color_no: '151', color_name: 'Red', main_fabric_type: 'Coral' },
    { id: 'c2', program_id: 'p1', color_no: '152', color_name: 'Blue', main_fabric_type: null },
  ];

  const eligible = buildDirectMainFabricIssueRows(godownRows, programColors);
  assert.equal(eligible.length, 1, 'Only designated Main Fabric row should be eligible');
  assert.equal(eligible[0].fabric_type, 'Coral');
  assert.equal(eligible[0].available_meters, 360);

  const unselected = getUnselectedMainFabricColors(godownRows, programColors);
  assert.equal(unselected.length, 1);
  assert.equal(unselected[0].color_name, 'Blue');

  assert.deepEqual(getAllowedDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('DUPATTA'), ['EMBROIDERY']);
  console.log('PASS 1: Main Fabric rule excludes non-main fabrics & prevents duplicate rows');
}

// 2. Dashboard summary & meter-free Design-wise Stock Overview (NO Cutting Completed)
{
  const overview = buildDashboardOverview({
    programs: [
      { id: 'p1', program_code: '2005', party_name: 'A' },
      { id: 'p2', program_code: '2006', party_name: 'B' },
    ],
    programColors: [
      { id: 'c1', program_id: 'p1', color_name: 'Red', main_fabric_type: 'Coral' },
      { id: 'c2', program_id: 'p1', color_name: 'Blue', main_fabric_type: 'Coral' },
      { id: 'c3', program_id: 'p1', color_name: 'Green', main_fabric_type: null },
      { id: 'c4', program_id: 'p2', color_name: 'Pink', main_fabric_type: 'Mal Chanderi' },
      { id: 'c5', program_id: 'p2', color_name: 'Yellow', main_fabric_type: null },
    ],
    godownRows: [
      { program_id: 'p1', program_color_id: 'c1', fabric_type: 'Coral', fabric_type_key: 'coral', general_meters: 100 },
      { program_id: 'p1', program_color_id: 'c1', fabric_type: 'Roman', fabric_type_key: 'roman', general_meters: 50 },
      { program_id: 'p2', program_color_id: 'c4', fabric_type: 'Mal Chanderi', fabric_type_key: 'mal chanderi', general_meters: 80 },
    ],
    issues: [
      { id: 'i1', program_id: 'p1', material_type: 'NECK', meter_qty: 10, total_returned_meters: 4, outstanding_meters: 6 },
      { id: 'i2', program_id: 'p1', material_type: 'DUPATTA', meter_qty: 20, total_returned_meters: 20, outstanding_meters: 0 },
      { id: 'i3', program_id: 'p2', material_type: 'DUPATTA', meter_qty: 15, total_returned_meters: 0, outstanding_meters: 15 },
    ],
    cuttingStatuses: [
      { program_id: 'p1', cutting_status: 'SENT', is_sent: true },
      { program_id: 'p2', cutting_status: 'NOT_SENT', is_sent: false },
    ],
  });

  assert.deepEqual(overview.summary, {
    totalDesigns: 2,
    totalColors: 5,
    pendingNeckIssue: 2,
    pendingDupattaIssue: 2,
    pendingNeckReturn: 1,
    pendingDupattaReturn: 1,
    sentToCutting: 1,
  });
  assert.equal('completedCutting' in overview.summary, false);
  assert.deepEqual(overview.designStockOverview[0].fabric_types, ['Coral', 'Roman']);
  assert.equal('general_meters' in overview.designStockOverview[0], false);
  console.log('PASS 2: Dashboard summary & meter-free Design-wise Overview match Main Fabric rules');
}

// 3. Design Detail stats & Return Material Completed gating
{
  const stats = buildDesignColorComponentStats({
    programId: 'p1',
    godownRows: [
      { program_id: 'p1', program_color_id: 'c1', general_meters: 50, neck_meters: 0, dupatta_meters: 0 },
    ],
    issues: [
      { program_id: 'p1', program_color_id: 'c1', material_type: 'NECK', meter_qty: 20, total_returned_meters: 5, outstanding_meters: 15 },
    ],
  });
  assert.equal(stats.get('c1').neck_pending_m, 15);

  const { pendingDesigns, completedDesigns } = partitionReturnDesigns([
    { id: 'i1', program_id: 'p1', program_code: '2005', material_type: 'NECK', meter_qty: 10, total_returned_meters: 10, outstanding_meters: 0 },
    { id: 'i2', program_id: 'p1', program_code: '2005', material_type: 'DUPATTA', meter_qty: 15, total_returned_meters: 5, outstanding_meters: 10 },
    { id: 'i3', program_id: 'p2', program_code: '2006', material_type: 'NECK', meter_qty: 8, total_returned_meters: 8, outstanding_meters: 0 },
    { id: 'i4', program_id: 'p2', program_code: '2006', material_type: 'DUPATTA', meter_qty: 12, total_returned_meters: 12, outstanding_meters: 0 },
  ]);
  assert.deepEqual(pendingDesigns.map((d) => d.program_code), ['2005']);
  assert.deepEqual(completedDesigns.map((d) => d.program_code), ['2006']);
  console.log('PASS 3: Design Detail stats & Return Material Completed gating verified');
}

// 4. Cutting independence & fabric metadata
{
  assert.equal(normalizeCuttingStatus('COMPLETED'), 'SENT');
  assert.equal(getCuttingDispatchLabel('SENT'), 'Sent to Cutting');
  assert.equal(getFabricAvailabilityStatus({ total_colors: 2, received_colors: 1 }).label, 'Partial');
  assert.deepEqual(
    buildDesignFabricMetaMap([{ program_id: 'p1', fabric_type: 'Coral' }], []).get('p1'),
    ['Coral']
  );
  const svc = createCuttingService({
    client: { rpc: async () => ({ data: { id: 'ev' }, error: null }) },
  });
  assert.equal((await svc.sendDesignToCutting({ programId: 'p1' })).success, true);
  console.log('PASS 4: Independent Cutting & Design Register helpers verified');
}

// 5. Draft migration static safety assertions
{
  const sql = fs.readFileSync('supabase/migrations/20261229091500_phase2_main_fabric_direct_issue.sql', 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS main_fabric_type text/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_set_color_main_fabric/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_create_neck_dupatta_issue/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.rpc_create_neck_dupatta_return/);
  assert.match(sql, /is not the Main Fabric/);
  assert.match(sql, /'GODOWN'::public\.stock_location, 'GENERAL'::public\.stock_component/);
  assert.match(sql, /SET search_path = ''/);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM|TRUNCATE TABLE/i);
  console.log('PASS 5: Draft migration enforces Main Fabric & direct GODOWN GENERAL transfer safely');
}

// 6. UI static checks: allocation workflow REMOVED from Issue Material & 7 nav items
{
  const issueJsx = fs.readFileSync('src/features/neck-dupatta/IssueMaterialPage.jsx', 'utf8');
  assert.doesNotMatch(issueJsx, /To Neck|To Dupatta|Available General Stock in Godown|allocateMaterial/);
  assert.match(issueJsx, /Given \/ Issue History/);
  assert.match(issueJsx, /Main Fabric Type/);

  const appJsx = fs.readFileSync('src/App.jsx', 'utf8');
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
  ]);
  const dashNoComments = fs.readFileSync('src/features/dashboard/DashboardPage.jsx', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
  assert.doesNotMatch(dashNoComments, /Cutting Completed/i);
  console.log('PASS 6: Intermediate allocation removed from UI; 7-item nav & Dashboard clean');
}

console.log('\nALL 6/6 ERP WORKFLOW & MAIN FABRIC TESTS PASSED!\n');
