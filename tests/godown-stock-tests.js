import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ISSUE_COMPONENTS,
  buildColorFabricTypeGroups,
  buildColorIssueSummary,
  buildDesignComponentFlow,
  buildGodownDesignDashboard,
  classifyGodownError,
  createGodownService,
  filterGodownDesigns,
  filterGodownStock,
  formatDisplayDate,
  getGodownDashboardMetrics,
  getGodownSummary,
  getPermittedIssueDestinations,
  groupFabricRollsBySource,
  hasPositiveGodownStock,
  normalizeGodownStockRow,
} from '../src/services/godownService.js';

console.log('Running Phase 2 Task 5 — Godown Stock Management tests...\n');

// 1. Normalization preserves canonical ledger balance and individual rolls (no Roll Number!)
{
  const row = normalizeGodownStockRow({
    program_id: 'p-2005',
    program_code: '2005',
    party_name: 'Party A',
    program_color_id: 'c-red',
    color_no: '101',
    color_name: 'Red',
    fabric_type: 'Roman',
    fabric_type_key: 'roman',
    available_meters: 256,
    available_pcs: 0,
    roll_count: 3,
    rolls: [
      { id: 'm1', receipt_id: 'r1', entry_order: 1, meter_qty: 75.5, bill_number: 'Zeel-520', supplier_name: 'Zeel', receipt_date: '2026-12-26' },
      { id: 'm2', receipt_id: 'r1', entry_order: 2, meter_qty: 100.5, bill_number: 'Zeel-520', supplier_name: 'Zeel', receipt_date: '2026-12-26' },
      { id: 'm3', receipt_id: 'r1', entry_order: 3, meter_qty: 80, bill_number: 'Zeel-520', supplier_name: 'Zeel', receipt_date: '2026-12-26' },
    ],
  });
  assert.equal(row.available_meters, 256);
  assert.equal(row.receipt_meter_sum, 256);
  assert.equal(row.has_movement_diff, false);
  assert.equal(row.roll_count, 3);
  assert.deepEqual(row.rolls.map((r) => r.meter_qty), [75.5, 100.5, 80]);
  assert.equal('roll_number' in row.rolls[0], false);

  // Detects ledger movement difference (canonical stock_balances vs receipt sum)
  const deducted = normalizeGodownStockRow({
    program_id: 'p-2005',
    program_code: '2005',
    program_color_id: 'c-red',
    color_name: 'Red',
    fabric_type: 'Roman',
    available_meters: 200,
    roll_count: 3,
    rolls: [
      { id: 'm1', meter_qty: 75.5 },
      { id: 'm2', meter_qty: 100.5 },
      { id: 'm3', meter_qty: 80 },
    ],
  });
  assert.equal(deducted.available_meters, 200);
  assert.equal(deducted.receipt_meter_sum, 256);
  assert.equal(deducted.has_movement_diff, true);
  console.log('PASS 1: Godown balance normalization preserves individual rolls and detects ledger drift');
}

// 2. Filtering & summary metrics
{
  const list = [
    normalizeGodownStockRow({ program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_no: '1', color_name: 'Red', fabric_type: 'Roman', available_meters: 256, roll_count: 3 }),
    normalizeGodownStockRow({ program_id: 'p2', program_code: '2005-2', program_color_id: 'c2', color_no: '2', color_name: 'Blue', fabric_type: 'Coral', available_meters: 100, roll_count: 2 }),
  ];

  assert.equal(filterGodownStock(list, { searchProgram: '2005-2' }).length, 1);
  assert.equal(filterGodownStock(list, { color: 'red' }).length, 1);
  assert.equal(filterGodownStock(list, { color: '2' }).length, 1);
  assert.equal(filterGodownStock(list, { fabricType: 'coral' }).length, 1);
  assert.deepEqual(getGodownSummary(list), {
    rowCount: 2,
    programCount: 2,
    totalRolls: 5,
    totalGeneralMeters: 356,
    totalNeckMeters: 0,
    totalDupattaMeters: 0,
    totalMeters: 356,
    totalNeckPcs: 0,
    totalDupattaPcs: 0,
  });
  console.log('PASS 2: Godown search/filter and summary metrics verified');
}

// 3. Service RPC delegation & error classification
{
  const calls = [];
  const mockClient = {
    rpc: async (name, params) => {
      calls.push({ name, params });
      if (name === 'rpc_list_godown_stock') {
        return {
          data: [
            {
              program_id: 'p1',
              program_code: '2005',
              program_color_id: 'c1',
              color_name: 'Red',
              fabric_type: 'Roman',
              available_meters: 256,
              roll_count: 3,
              rolls: [
                { id: 'm1', entry_order: 1, meter_qty: 75.5 },
                { id: 'm2', entry_order: 2, meter_qty: 100.5 },
                { id: 'm3', entry_order: 3, meter_qty: 80 },
              ],
            },
          ],
          error: null,
        };
      }
      if (name === 'rpc_post_assigned_receipt_to_godown') {
        return { data: { receipt_id: params.p_receipt_id, location: 'GODOWN', posted_meters: 256 }, error: null };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };

  const svc = createGodownService({ client: mockClient });
  const listRes = await svc.listGodownStock();
  assert.equal(listRes.error, null);
  assert.equal(listRes.data.length, 1);
  assert.equal(listRes.data[0].available_meters, 256);

  const postRes = await svc.postAssignedReceiptToGodown({ receiptId: 'r1', reason: 'Sync to Godown' });
  assert.equal(postRes.success, true);
  assert.equal(calls[1].name, 'rpc_post_assigned_receipt_to_godown');

  assert.equal(classifyGodownError({ code: 'PGRST202', message: 'Could not find the function rpc_list_godown_stock' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyGodownError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyGodownError({ code: '23505', message: 'already posted' }).code, 'ALREADY_POSTED');
  console.log('PASS 3: Godown service RPC delegation and error classification verified');
}

// 4. Static migration security & single-ledger checks
{
  const sql = fs.readFileSync('supabase/migrations/20261227045000_phase2_godown_stock_management.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(!/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.godown/i.test(code), 'Must not create a second balance system');
  assert.ok(!/\broll_number\b/i.test(code), 'Must not include roll_number');
  assert.ok(code.includes('fk_stock_ledger_program'));
  assert.ok(code.includes('fk_stock_ledger_program_color_pair'));
  assert.ok(code.includes("'PENDING_TO_GODOWN', true"));
  assert.ok(code.includes("'GODOWN_RECEIPT', false"));
  assert.ok(code.includes('FROM public.stock_balances AS sb'));
  assert.ok(code.includes('app_private.is_active_admin() OR app_private.is_active_owner()'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(code.includes('REVOKE ALL ON FUNCTION public.rpc_list_godown_stock()'));
  assert.ok(code.includes('REVOKE ALL ON FUNCTION public.rpc_post_assigned_receipt_to_godown'));

  const gSrc = fs.readFileSync('src/services/godownService.js', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.ok(!/sqlite|services\/api/i.test(gSrc), 'godownService must not use SQLite or legacy API');
  console.log('PASS 4: Migration single-ledger transfer, composite FKs, RLS & zero-SQLite verified');
}

// 5. Design-wise Dashboard aggregation, Pending Color rules (NO Required Meter!), search & metrics
{
  assert.equal(hasPositiveGodownStock({ general_meters: 0, neck_meters: 0, dupatta_meters: 0, neck_pcs: 0, dupatta_pcs: 0 }), false);
  assert.equal(hasPositiveGodownStock({ general_meters: 10 }), true);
  assert.equal(hasPositiveGodownStock({ neck_meters: 5 }), true);
  assert.equal(hasPositiveGodownStock({ dupatta_meters: 2 }), true);
  assert.equal(hasPositiveGodownStock({ neck_pcs: 1 }), true);
  assert.equal(hasPositiveGodownStock({ dupatta_pcs: 1 }), true);

  const programs = [
    { id: 'p1', program_code: '2005', party_name: 'Alpha', status: 'ACTIVE' },
    { id: 'p2', program_code: '2005-2', party_name: 'Beta', status: 'ACTIVE' },
    { id: 'p3', program_code: '2006', party_name: 'Gamma', status: 'ACTIVE' },
    { id: 'p4', program_code: '1999', party_name: 'Old', status: 'CLOSED' },
  ];
  const programColors = [
    { id: 'c1', program_id: 'p1', color_no: '101', color_name: 'Red' },
    { id: 'c2', program_id: 'p1', color_no: '102', color_name: 'Blue' },
    { id: 'c3', program_id: 'p2', color_no: '201', color_name: 'Green' },
    { id: 'c4', program_id: 'p3', color_no: '301', color_name: 'Black' },
  ];
  const godownRows = [
    normalizeGodownStockRow({
      program_id: 'p1', program_code: '2005', party_name: 'Alpha',
      program_color_id: 'c1', color_no: '101', color_name: 'Red', fabric_type: 'Roman',
      general_meters: 100, neck_meters: 20, dupatta_meters: 15, available_meters: 135,
      neck_pcs: 12, dupatta_pcs: 10, roll_count: 2,
      rolls: [{ id: 'm1', meter_qty: 60 }, { id: 'm2', meter_qty: 75 }],
    }),
    normalizeGodownStockRow({
      program_id: 'p2', program_code: '2005-2', party_name: 'Beta',
      program_color_id: 'c3', color_no: '201', color_name: 'Green', fabric_type: 'Coral',
      general_meters: 50, neck_meters: 0, dupatta_meters: 0, available_meters: 50,
      neck_pcs: 0, dupatta_pcs: 0, roll_count: 1,
    }),
  ];

  const designs = buildGodownDesignDashboard({ programs, programColors, godownRows });
  assert.equal(designs.length, 3, 'Closed Design with no stock must be excluded');

  const d2005 = designs.find((d) => d.program_id === 'p1');
  const d2005_2 = designs.find((d) => d.program_id === 'p2');
  const d2006 = designs.find((d) => d.program_id === 'p3');

  assert.equal(d2005.status, 'PARTIAL');
  assert.equal(d2005.total_colors, 2);
  assert.equal(d2005.received_colors, 1);
  assert.equal(d2005.pending_colors, 1);
  assert.equal(d2005.general_meters, 100);
  assert.equal(d2005.neck_meters, 20);
  assert.equal(d2005.dupatta_meters, 15);
  assert.equal(d2005.neck_pcs, 12);
  assert.equal(d2005.dupatta_pcs, 10);

  assert.equal(d2005_2.status, 'RECEIVED');
  assert.equal(d2006.status, 'NO_STOCK');

  // Unified search & status filters
  assert.equal(filterGodownDesigns(designs, { search: '2005-2' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { search: 'alpha' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { search: 'blue' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { search: 'coral' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { statusFilter: 'PARTIAL' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { statusFilter: 'RECEIVED' }).length, 1);
  assert.equal(filterGodownDesigns(designs, { statusFilter: 'NO_STOCK' }).length, 1);

  const metrics = getGodownDashboardMetrics(designs);
  assert.equal(metrics.designCount, 3);
  assert.equal(metrics.totalColors, 4);
  assert.equal(metrics.pendingColors, 2);
  assert.deepEqual(
    metrics.pendingColorList.map((c) => `${c.program_code}:${c.color_name}`),
    ['2005:Blue', '2006:Black']
  );

  // Filtered metrics update dynamically
  const filteredMetrics = getGodownDashboardMetrics(filterGodownDesigns(designs, { statusFilter: 'PARTIAL' }));
  assert.equal(filteredMetrics.designCount, 1);
  assert.equal(filteredMetrics.totalColors, 2);
  assert.equal(filteredMetrics.pendingColors, 1);

  // UI static integrity: separate Pending Stock view, clickable metrics, zero required_meter input
  const uiSrc = fs.readFileSync('src/features/godown/GodownScreen.jsx', 'utf8');
  assert.ok(uiSrc.includes('pending-stock') && uiSrc.includes('pending-colors'));
  assert.ok(!/required_meter|Required Meter\s*[:=<]/i.test(uiSrc));
  assert.ok(!/TextField[^>]*Required Meter/i.test(uiSrc));
  console.log('PASS 5: Design-wise dashboard, Pending Color rules, filters & metrics verified');
}

// 6. Source grouping (Bill/Supplier/Date), optional roll expansion & Neck/Dupatta stock flow
{
  const rolls = [
    { id: 'r1', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', meter_qty: 100 },
    { id: 'r2', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', meter_qty: 82 },
    { id: 'r3', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', meter_qty: 100 },
    { id: 'r4', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', meter_qty: 100 },
    { id: 'r5', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', meter_qty: 100 },
    { id: 'r6', bill_number: '15', supplier_name: 'Om', receipt_date: '2026-12-28', meter_qty: 90 },
  ];
  const groups = groupFabricRollsBySource(rolls, 'Roman');
  assert.equal(groups.length, 2, 'Different bills/suppliers must remain separate groups');
  const bill12 = groups.find((g) => g.bill_number === '12');
  assert.equal(bill12.supplier_name, 'Zeel');
  assert.equal(bill12.roll_count, 5);
  assert.equal(bill12.total_meters, 482);
  assert.equal(bill12.rolls.length, 5);
  assert.equal(formatDisplayDate('2026-12-27'), '27-12-2026');

  // Neck & Dupatta real stock-flow separation (Embroidery -> Godown -> Handwork -> Godown)
  const flow = buildDesignComponentFlow({
    design: { program_id: 'p1', neck_meters: 15, neck_pcs: 40, dupatta_meters: 25, dupatta_pcs: 10 },
    neckDupattaIssues: [
      { program_id: 'p1', material_type: 'NECK', destination: 'EMBROIDERY', meter_qty: 50, total_returned_meters: 35, outstanding_meters: 15 },
      { program_id: 'p1', material_type: 'NECK', destination: 'KHATLI', meter_qty: 20, total_returned_meters: 20, outstanding_meters: 0 },
      { program_id: 'p1', material_type: 'DUPATTA', destination: 'EMBROIDERY', meter_qty: 60, total_returned_meters: 40, outstanding_meters: 20 },
      { program_id: 'p-other', material_type: 'DUPATTA', destination: 'EMBROIDERY', meter_qty: 999, total_returned_meters: 0, outstanding_meters: 999 },
    ],
    handworkIssues: [
      { program_id: 'p1', issue_pcs: 30, total_received_pcs: 18, pending_pcs: 12 },
      { program_id: 'p-other', issue_pcs: 500, total_received_pcs: 0, pending_pcs: 500 },
    ],
  });
  assert.equal(flow.neck.godown_meters, 15);
  assert.equal(flow.neck.embroidery_issued_meters, 50);
  assert.equal(flow.neck.embroidery_returned_meters, 35);
  assert.equal(flow.neck.embroidery_pending_meters, 15);
  assert.equal(flow.neck.khatli_issued_meters, 20);
  assert.equal(flow.neck.khatli_pending_meters, 0);
  assert.equal(flow.neck.handwork_issued_pcs, 30);
  assert.equal(flow.neck.handwork_received_pcs, 18);
  assert.equal(flow.neck.handwork_pending_pcs, 12);
  assert.equal(flow.dupatta.godown_meters, 25);
  assert.equal(flow.dupatta.embroidery_issued_meters, 60);
  assert.equal(flow.dupatta.embroidery_returned_meters, 40);
  assert.equal(flow.dupatta.embroidery_pending_meters, 20);

  const uiSrc = fs.readFileSync('src/features/godown/GodownScreen.jsx', 'utf8');
  assert.ok(uiSrc.includes('IssueMaterialDialog'), 'GodownScreen must integrate unified IssueMaterialDialog');
  assert.ok(uiSrc.includes('ComponentFlowPanel'), 'Must display Neck & Dupatta stock flow');
  console.log('PASS 6: Source grouping, Color fabric groups & Neck/Dupatta flow separation verified');
}

// 7. Unified Issue Material workflow rules, Color Fabric Type groups & App dedup
{
  assert.deepEqual([...ISSUE_COMPONENTS], ['GENERAL', 'NECK', 'NECK_PCS', 'DUPATTA']);
  assert.deepEqual(getPermittedIssueDestinations('GENERAL'), ['NECK', 'DUPATTA']);
  assert.deepEqual(getPermittedIssueDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getPermittedIssueDestinations('NECK_PCS'), ['HANDWORK']);
  assert.deepEqual(getPermittedIssueDestinations('DUPATTA'), ['EMBROIDERY']);

  const groups = buildColorFabricTypeGroups({
    programId: 'p1',
    programColorId: 'c1',
    receipts: [
      { id: 'r1', program_id: 'p1', program_color_id: 'c1', fabric_type: 'Coral', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27', roll_meters: [{ meter_qty: 90 }, { meter_qty: 152 }, { meter_qty: 40 }] },
      { id: 'r2', program_id: 'p1', program_color_id: 'c1', fabric_type: 'coral', bill_number: '15', supplier_name: 'Om', receipt_date: '2026-12-28', roll_meters: [{ meter_qty: 200 }, { meter_qty: 18 }] },
      { id: 'r3', program_id: 'p1', program_color_id: 'c1', fabric_type: 'Roman', bill_number: '18', supplier_name: 'Zeel', receipt_date: '2026-12-28', roll_meters: [{ meter_qty: 90 }, { meter_qty: 100 }, { meter_qty: 80 }] },
      { id: 'r-other', program_id: 'p2', program_color_id: 'c1', fabric_type: 'Coral', bill_number: '99', supplier_name: 'X', receipt_date: '2026-12-28', roll_meters: [{ meter_qty: 999 }] },
    ],
  });
  assert.equal(groups.length, 2);
  assert.equal(groups[0].fabric_type_key, 'coral');
  assert.equal(groups[0].roll_count, 5);
  assert.equal(groups[0].total_meters, 500);
  assert.equal(groups[0].sources.length, 2);
  assert.equal(groups[1].fabric_type_key, 'roman');
  assert.equal(groups[1].total_meters, 270);

  const issueSum = buildColorIssueSummary({
    programId: 'p1',
    programColorId: 'c1',
    neckDupattaIssues: [
      { program_id: 'p1', program_color_id: 'c1', material_type: 'NECK', destination: 'EMBROIDERY', meter_qty: 40, total_returned_meters: 15, outstanding_meters: 25 },
      { program_id: 'p1', program_color_id: 'c1', material_type: 'DUPATTA', destination: 'EMBROIDERY', meter_qty: 60, total_returned_meters: 60, outstanding_meters: 0 },
    ],
    handworkIssues: [
      { program_id: 'p1', program_color_id: 'c1', issue_pcs: 20, total_received_pcs: 8, pending_pcs: 12 },
    ],
  });
  assert.equal(issueSum.neckEmb.pending, 25);
  assert.equal(issueSum.dupEmb.returned, 60);
  assert.equal(issueSum.handwork.pending, 12);
  assert.equal(issueSum.hasActivity, true);

  // Confirm duplicate nav entries removed from App.jsx
  const appSrc = fs.readFileSync('src/App.jsx', 'utf8');
  assert.ok(!appSrc.includes("label: 'Material Allocation'"), 'Duplicate Material Allocation nav item must be removed');
  assert.ok(!appSrc.includes("label: 'Neck & Dupatta'"), 'Duplicate Neck & Dupatta nav item must be removed');
  console.log('PASS 7: Unified Issue Material rules, Color Fabric Type groups & nav deduplication verified');
}

console.log('\nALL 7/7 GODOWN STOCK MANAGEMENT TESTS PASSED!\n');
