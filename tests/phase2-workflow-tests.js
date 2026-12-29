import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDashboardOverview,
  buildDesignColorComponentStats,
  buildDesignColorIssueLogs,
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
  buildDesignMainFabricMap,
  createColorService,
} from '../src/services/colorService.js';
import {
  buildDirectMainFabricIssueRows,
  getAllowedDestinations,
  getUnselectedMainFabricColors,
} from '../src/services/neckDupattaService.js';
import {
  filterBills,
  groupReceiptsByBill,
} from '../src/services/fabricService.js';

console.log('Running Kurti Factory ERP Workflow & Main Fabric tests...\n');

// 1. Design-wise Main Fabric rules (Rules 1–5):
//    - Single Main Fabric per Design shared across all Colors.
//    - Marking Roman in Red automatically treats Roman as Main in Pich.
//    - Mal Chanderi stays Other Fabric in both Red and Pich.
//    - Color lacking Roman (Green with Coral only) does NOT auto-select Coral or prompt.
//    - Future Color receiving Roman automatically treats Roman as Main.
{
  const godownRows = [
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c1', color_no: '151', color_name: 'Red',
      fabric_type: 'Roman', fabric_type_key: 'roman', general_meters: 200, roll_count: 2,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c1', color_no: '151', color_name: 'Red',
      fabric_type: 'Mal Chanderi', fabric_type_key: 'mal chanderi', general_meters: 160, roll_count: 2,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c2', color_no: '152', color_name: 'Pich',
      fabric_type: 'Roman', fabric_type_key: 'roman', general_meters: 180, roll_count: 2,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c2', color_no: '152', color_name: 'Pich',
      fabric_type: 'Mal Chanderi', fabric_type_key: 'mal chanderi', general_meters: 120, roll_count: 1,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c3', color_no: '153', color_name: 'Green',
      fabric_type: 'Coral', fabric_type_key: 'coral', general_meters: 90, roll_count: 1,
    },
    {
      program_id: 'p1', program_code: '2005', party_name: 'A',
      program_color_id: 'c4', color_no: '154', color_name: 'Blue (Future)',
      fabric_type: 'Roman', fabric_type_key: 'roman', general_meters: 100, roll_count: 1,
    },
    {
      program_id: 'p2', program_code: '2006', party_name: 'B',
      program_color_id: 'c5', color_no: '201', color_name: 'Pink',
      fabric_type: 'Coral', fabric_type_key: 'coral', general_meters: 150, roll_count: 2,
    },
  ];
  const programColors = [
    // Only Red had Roman explicitly set (simulates pre-migration live state)
    { id: 'c1', program_id: 'p1', color_no: '151', color_name: 'Red', main_fabric_type: 'Roman' },
    { id: 'c2', program_id: 'p1', color_no: '152', color_name: 'Pich', main_fabric_type: null },
    { id: 'c3', program_id: 'p1', color_no: '153', color_name: 'Green', main_fabric_type: null },
    { id: 'c4', program_id: 'p1', color_no: '154', color_name: 'Blue (Future)', main_fabric_type: null },
    { id: 'c5', program_id: 'p2', color_no: '201', color_name: 'Pink', main_fabric_type: null },
  ];

  const designMainMap = buildDesignMainFabricMap({ programs: [], programColors, godownRows });
  assert.equal(designMainMap.get('p1'), 'Roman');
  assert.equal(designMainMap.has('p2'), false);

  const eligible = buildDirectMainFabricIssueRows(godownRows, programColors);
  assert.deepEqual(
    eligible.map((r) => `${r.program_code}/${r.color_name}/${r.fabric_type}`),
    [
      '2005/Blue (Future)/Roman',
      '2005/Pich/Roman',
      '2005/Red/Roman',
    ],
    'Roman must be Main in Red, Pich, and future Blue; Mal Chanderi & Green/Coral excluded'
  );

  // Only Design 2006 (with NO Design Main Fabric yet) should appear in unselected prompt
  const unselected = getUnselectedMainFabricColors(godownRows, programColors);
  assert.equal(unselected.length, 1);
  assert.equal(unselected[0].program_code, '2006');

  // Verify setDesignMainFabric calls rpc_set_design_main_fabric first
  const calls = [];
  const svcDirect = createColorService({
    client: {
      rpc: async (fn, params) => {
        calls.push({ fn, params });
        return { data: { program_id: params.p_program_id, main_fabric_type: params.p_main_fabric_type, synced_color_count: 3 }, error: null };
      },
    },
  });
  const resDirect = await svcDirect.setDesignMainFabric({ programId: 'p1', mainFabricType: 'Roman' });
  assert.equal(resDirect.success, true);
  assert.equal(calls[0].fn, 'rpc_set_design_main_fabric');

  // Verify fallback syncs ALL active colors of the Design when new RPC is not yet live (PGRST202)
  const fbCalls = [];
  const svcFallback = createColorService({
    client: {
      rpc: async (fn, params) => {
        fbCalls.push({ fn, params });
        if (fn === 'rpc_set_design_main_fabric') {
          return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.rpc_set_design_main_fabric' } };
        }
        return { data: { id: params.p_program_color_id, program_id: params.p_program_id, main_fabric_type: params.p_main_fabric_type }, error: null };
      },
    },
  });
  const resFb = await svcFallback.setDesignMainFabric({
    programId: 'p1',
    mainFabricType: 'Roman',
    programColorIds: ['c1', 'c2', 'c3'],
  });
  assert.equal(resFb.success, true);
  assert.equal(fbCalls.filter((c) => c.fn === 'rpc_set_color_main_fabric').length, 3);

  assert.deepEqual(getAllowedDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('DUPATTA'), ['EMBROIDERY']);
  console.log('PASS 1: Design-wise Main Fabric applies across all Colors without auto-promoting other fabrics');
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

  // Fabric Diary issue-only logs preserve separate dates & expose ZERO return fields
  const logs = buildDesignColorIssueLogs({
    programId: 'p1',
    issues: [
      { id: 'i1', program_id: 'p1', program_color_id: 'c1', material_type: 'NECK', meter_qty: 12.5, issue_date: '2026-12-27', total_returned_meters: 5, outstanding_meters: 7.5 },
      { id: 'i2', program_id: 'p1', program_color_id: 'c1', material_type: 'NECK', meter_qty: 8, issue_date: '2026-12-29', total_returned_meters: 0, outstanding_meters: 8 },
      { id: 'i3', program_id: 'p2', program_color_id: 'c1', material_type: 'DUPATTA', meter_qty: 99, issue_date: '2026-12-29' },
    ],
  });
  const c1Log = logs.get('c1');
  assert.equal(c1Log.neck_total_issued_m, 20.5);
  assert.equal(c1Log.neck_entries.length, 2, 'Separate issue dates must not be merged');
  assert.equal(c1Log.dupatta_total_issued_m, 0);
  assert.equal('total_returned_meters' in c1Log.neck_entries[0], false);
  assert.equal('outstanding_meters' in c1Log.neck_entries[0], false);
  assert.equal('return_date' in c1Log.neck_entries[0], false);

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

  const designMainSql = fs.readFileSync('supabase/migrations/20261229222500_phase2_design_main_fabric.sql', 'utf8');
  assert.match(designMainSql, /ALTER TABLE public\.programs[\s\S]*ADD COLUMN IF NOT EXISTS main_fabric_type text/);
  assert.match(designMainSql, /CREATE OR REPLACE FUNCTION public\.rpc_set_design_main_fabric/);
  assert.match(designMainSql, /CREATE OR REPLACE FUNCTION public\.rpc_set_color_main_fabric/);
  assert.match(designMainSql, /COALESCE\(p\.main_fabric_type, pc\.main_fabric_type\)/);
  assert.match(designMainSql, /SET search_path = ''/);
  assert.doesNotMatch(designMainSql, /DROP TABLE|DELETE FROM|TRUNCATE TABLE/i);
  console.log('PASS 5: Draft migrations enforce Design-wise Main Fabric & direct GODOWN GENERAL transfer safely');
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

  // Fabric Diary Design Detail checks: NO returned meters/dates/history; sequential Roll labels; Back to Design Register
  const detailNoComments = fs.readFileSync('src/features/programs/ProgramDetail.jsx', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
  assert.match(detailNoComments, /Back to Design Register/);
  assert.match(detailNoComments, /Color-wise Fabric Diary/);
  assert.match(detailNoComments, /Roll \{ri \+ 1\}:/);
  assert.match(detailNoComments, /0 \/ No Issue/);
  assert.doesNotMatch(detailNoComments, /Pending Return|Return History|Return Date|Returned:/i);

  // Bill-wise grouping, search, and Design -> Color -> Fabric -> Rolls hierarchy
  const bills = groupReceiptsByBill(
    [
      {
        id: 'r1', program_id: 'p1', program_code: '2068', party_name: 'Zeel',
        program_color_id: 'c1', color_no: '1', color_name: 'Rani',
        supplier_name: 'Zeel Textiles', bill_number: '526', bill_date: '2026-12-28', receipt_date: '2026-12-29',
        fabric_type: 'Rayon', meter_qty: 395.5, roll_meters: [{ meter_qty: 133.5 }, { meter_qty: 124 }, { meter_qty: 138 }],
      },
      {
        id: 'r2', program_id: 'p2', program_code: '2069', party_name: 'Zeel',
        program_color_id: 'c2', color_no: '2', color_name: 'Badami',
        supplier_name: 'Zeel Textiles', bill_number: '526', bill_date: '2026-12-28', receipt_date: '2026-12-29',
        fabric_type: 'Roman', meter_qty: 311, roll_meters: [{ meter_qty: 90.5 }, { meter_qty: 110 }, { meter_qty: 110.5 }],
      },
    ],
    [
      { program_id: 'p1', program_color_id: 'c1', fabric_type: 'Rayon', fabric_type_key: 'rayon', general_meters: 300, neck_meters: 0, dupatta_meters: 0, main_fabric_type: 'Rayon' },
    ],
    [
      { id: 'c1', main_fabric_type: 'Rayon' },
    ]
  );
  assert.equal(bills.length, 1, 'Same Supplier + Bill Number must group into ONE bill header');
  assert.equal(bills[0].design_count, 2);
  assert.equal(bills[0].entry_count, 2);
  assert.equal(bills[0].total_rolls, 6);
  assert.equal(bills[0].designs[0].colors[0].fabrics[0].is_main_fabric, true);
  assert.equal(bills[0].designs[0].colors[0].fabrics[0].available_meters, 300);
  assert.equal(filterBills(bills, '2069').length, 1);
  assert.equal(filterBills(bills, 'zeel').length, 1);
  assert.equal(filterBills(bills, '526').length, 1);
  assert.equal(filterBills(bills, '9999').length, 0);

  const fabricUi = fs.readFileSync('src/features/fabric/FabricEntryScreen.jsx', 'utf8');
  assert.match(fabricUi, /New Fabric Entry/);
  assert.match(fabricUi, /Bill History/);
  assert.match(fabricUi, /Add to Existing Bill/);
  const billPanelUi = fs.readFileSync('src/features/fabric/BillHistoryPanel.jsx', 'utf8');
  assert.match(billPanelUi, /Back to Bill History/);
  assert.match(billPanelUi, /Add More Fabric to This Bill/);
  const billDateSql = fs.readFileSync('supabase/migrations/20261229215500_phase2_fabric_bill_date.sql', 'utf8');
  assert.match(billDateSql, /ADD COLUMN IF NOT EXISTS bill_date date/);
  assert.doesNotMatch(billDateSql, /DROP TABLE|DELETE FROM|TRUNCATE TABLE/i);

  // Regression check: fabricService must NOT use broken composite-FK PostgREST embed
  const fabricSvcSrc = fs.readFileSync('src/services/fabricService.js', 'utf8');
  assert.doesNotMatch(fabricSvcSrc, /program_colors:program_color_id\s*\(/);
  console.log('PASS 6: Fabric Diary Detail, Bill-wise History, FK embed fix, 7-item nav & Dashboard clean');
}

console.log('\nALL 6/6 ERP WORKFLOW & MAIN FABRIC TESTS PASSED!\n');
