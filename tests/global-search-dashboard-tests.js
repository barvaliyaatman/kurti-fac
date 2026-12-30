import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_SEARCH_HISTORY,
  buildSmartDashboardMetrics,
  clearSearchHistory,
  loadSearchHistory,
  saveSearchHistoryItem,
  searchFactoryEntities,
} from '../src/services/globalSearchService.js';

console.log('Running Global Search & Smart Dashboard tests...\n');

const samplePrograms = [
  { id: 'p1', program_code: '2005', party_name: 'Zeel Textiles', main_fabric_type: 'Roman', program_date: '2026-12-28', created_at: '2026-12-28T10:00:00Z', updated_at: '2026-12-30T09:00:00Z' },
  { id: 'p2', program_code: '2005-2', party_name: 'Mahavir Fashion', main_fabric_type: 'Coral', program_date: '2026-12-29', created_at: '2026-12-29T10:00:00Z', updated_at: '2026-12-29T10:00:00Z' },
  { id: 'p3', program_code: '3010', party_name: 'Om Fabrics', main_fabric_type: null, program_date: '2026-12-30', created_at: '2026-12-30T08:00:00Z', updated_at: '2026-12-30T08:00:00Z' },
];
const sampleColors = [
  { id: 'c1', program_id: 'p1', color_no: '151', color_name: 'Rani Pink' },
  { id: 'c2', program_id: 'p2', color_no: '202', color_name: 'Royal Blue' },
];
const sampleReceipts = [
  { id: 'r1', program_id: 'p1', program_code: '2005', supplier_name: 'Shree Sai Mills', bill_number: 'ZB-520', fabric_type: 'Roman', meter_qty: 200, receipt_date: '2026-12-28', status: 'ASSIGNED', created_at: '2026-12-28T12:00:00Z' },
  { id: 'r2', program_id: null, supplier_name: 'Krishna Looms', bill_number: 'KL-99', fabric_type: 'Mal Chanderi', meter_qty: 120, receipt_date: '2026-12-29', status: 'PENDING', created_at: '2026-12-29T14:00:00Z' },
];
const sampleGodown = [
  { program_id: 'p1', program_color_id: 'c1', fabric_type: 'Roman', general_meters: 150, neck_meters: 20, dupatta_meters: 10 },
];
const sampleNotes = [
  { id: 'n1', program_id: 'p1', program_code: '2005', fabric_type: 'Roman', pending_details: '2 rolls pending', status: 'PENDING', created_at: '2026-12-30T07:00:00Z', created_by_name: 'Admin' },
  { id: 'n2', program_id: 'p2', program_code: '2005-2', fabric_type: 'Coral', pending_details: 'Done', status: 'COMPLETED', created_at: '2026-12-29T07:00:00Z' },
];
const sampleIssues = [
  { id: 'i1', program_id: 'p1', program_code: '2005', color_name: 'Rani Pink', material_type: 'NECK', destination: 'EMBROIDERY', meter_qty: 20, issue_date: '2026-12-30', created_at: '2026-12-30T10:30:00Z', created_by_name: 'Admin' },
];

// 1. All 6 searchable fields + Design Number priority
{
  const byDesign = searchFactoryEntities('2005', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.deepEqual(byDesign.designs.map((d) => d.program_code), ['2005', '2005-2'], 'Exact Design Number must rank first');

  const byParty = searchFactoryEntities('mahavir', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(byParty.designs[0].program_code, '2005-2');

  const byColor = searchFactoryEntities('rani', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(byColor.colors[0].color_name, 'Rani Pink');

  const byColorNo = searchFactoryEntities('202', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(byColorNo.colors[0].program_code, '2005-2');

  const bySupplier = searchFactoryEntities('shree sai', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(bySupplier.bills[0].bill_number, 'ZB-520');

  const byBill = searchFactoryEntities('KL-99', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(byBill.bills[0].supplier_name, 'Krishna Looms');

  const byFabric = searchFactoryEntities('chanderi', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: true,
  });
  assert.equal(byFabric.fabrics[0].fabric_type, 'Mal Chanderi');
  console.log('PASS 1: All 6 searchable fields and Design Number priority verified');
}

// 2. Role-based visibility (CUTTING_MASTER cannot see bills/suppliers/fabrics/pending notes)
{
  const cmSearch = searchFactoryEntities('ZB-520', {
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts, godownRows: sampleGodown, canViewFabric: false,
  });
  assert.equal(cmSearch.bills.length, 0);
  assert.equal(cmSearch.fabrics.length, 0);
  assert.equal(cmSearch.totalCount, 0);

  const cmMetrics = buildSmartDashboardMetrics({
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts,
    godownRows: sampleGodown, pendingNotes: sampleNotes, issues: sampleIssues, canViewFabric: false,
  });
  assert.equal(cmMetrics.totalFabricReceivedMeters, 0);
  assert.equal(cmMetrics.activePendingNotesCount, 0);
  assert.equal(cmMetrics.availableGodownMeters, 0);
  assert.ok(cmMetrics.recentActivities.every((a) => a.type === 'DESIGN_CREATED' || a.type === 'DESIGN_UPDATED'));
  console.log('PASS 2: Role-based filtering hides fabric/bill/note data from CUTTING_MASTER');
}

// 3. Search history caps at 5 deduplicated items & clears cleanly
{
  const map = new Map();
  const mockStore = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  saveSearchHistoryItem('2005', mockStore);
  saveSearchHistoryItem('Roman', mockStore);
  saveSearchHistoryItem('Zeel', mockStore);
  saveSearchHistoryItem('Red', mockStore);
  saveSearchHistoryItem('ZB-520', mockStore);
  saveSearchHistoryItem('Coral', mockStore);
  saveSearchHistoryItem('roman', mockStore);
  const hist = loadSearchHistory(mockStore);
  assert.equal(hist.length, MAX_SEARCH_HISTORY);
  assert.equal(hist[0], 'roman');
  assert.equal(clearSearchHistory(mockStore).length, 0);
  console.log('PASS 3: Search history deduplicates, caps at 5, and clears cleanly');
}

// 4. Smart Dashboard metrics & empty DB behavior
{
  const metrics = buildSmartDashboardMetrics({
    programs: samplePrograms, programColors: sampleColors, fabricReceipts: sampleReceipts,
    godownRows: sampleGodown, pendingNotes: sampleNotes, issues: sampleIssues, canViewFabric: true,
  });
  assert.equal(metrics.totalDesigns, 3);
  assert.equal(metrics.totalColors, 2);
  assert.equal(metrics.totalFabricReceivedMeters, 320);
  assert.equal(metrics.activePendingNotesCount, 1);
  assert.equal(metrics.availableGodownMeters, 180);
  assert.equal(metrics.recentlyUpdatedDesigns[0].program_code, '2005');
  assert.ok(metrics.recentActivities.length >= 4);

  const empty = buildSmartDashboardMetrics({ canViewFabric: true });
  assert.equal(empty.totalDesigns, 0);
  assert.equal(empty.totalColors, 0);
  assert.equal(empty.totalFabricReceivedMeters, 0);
  assert.equal(empty.availableGodownMeters, 0);
  assert.equal(empty.recentActivities.length, 0);
  console.log('PASS 4: Smart Dashboard metrics, recency order, and empty-DB behavior verified');
}

// 5. UI integration checks
{
  const appSrc = fs.readFileSync('src/App.jsx', 'utf8');
  assert.match(appSrc, /GlobalSearchDialog/);
  assert.match(appSrc, /Open global search/);

  const dashSrc = fs.readFileSync('src/features/dashboard/DashboardPage.jsx', 'utf8');
  assert.match(dashSrc, /buildSmartDashboardMetrics/);
  assert.match(dashSrc, /Available Godown Stock/);
  assert.match(dashSrc, /Fabric Received/);
  assert.match(dashSrc, /Recent Activity/);
  assert.match(dashSrc, /Design Overview/);
  assert.match(dashSrc, /Ready Neck & Dupatta/);
  assert.doesNotMatch(dashSrc, /Cutting Completed/i);
  console.log('PASS 5: Header Global Search & Smart Dashboard wiring verified');
}

console.log('\nALL 5/5 GLOBAL SEARCH & SMART DASHBOARD TESTS PASSED!\n');
