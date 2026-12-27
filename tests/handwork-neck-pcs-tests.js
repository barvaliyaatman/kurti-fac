import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getGodownSummary,
  normalizeGodownStockRow,
} from '../src/services/godownService.js';
import {
  classifyHandworkError,
  computeHandworkStatus,
  createHandworkService,
  filterHandworkRows,
  filterPendingHandwork,
  getHandworkStatusLabel,
  getHandworkSummary,
  normalizeHandworkIssueRow,
  validateHandworkIssueInput,
  validateHandworkReceiveInput,
  validateNeckPcsReceiptInput,
} from '../src/services/handworkService.js';

console.log('Running Phase 3 Task 4 — Neck PCS & Handwork Send/Receive tests...\n');

// 1. Separate METER & PCS balances (102 Neck PCS received stays exact without touching meters)
{
  const row = normalizeGodownStockRow({
    program_id: 'p-2005',
    program_code: '2005',
    program_color_id: 'c-red',
    color_name: 'Red',
    fabric_type: 'Coral',
    general_meters: 250,
    neck_meters: 40,
    dupatta_meters: 150,
    available_meters: 440,
    neck_pcs: 102,
    available_pcs: 102,
  });
  assert.equal(row.neck_meters, 40);
  assert.equal(row.neck_pcs, 102);
  assert.equal(row.available_meters, 440);
  const summary = getGodownSummary([row]);
  assert.equal(summary.totalNeckPcs, 102);
  assert.equal(summary.totalDupattaPcs, 0);
  assert.equal(summary.totalNeckMeters, 40);

  // Zero-meter row with 102 PCS still normalizes cleanly
  const pcsOnly = normalizeGodownStockRow({
    program_id: 'p-2005',
    program_code: '2005',
    program_color_id: 'c-red',
    color_name: 'Red',
    fabric_type: 'Coral',
    general_meters: 0,
    neck_meters: 0,
    dupatta_meters: 0,
    available_meters: 0,
    neck_pcs: 102,
  });
  assert.equal(pcsOnly.neck_pcs, 102);
  assert.equal(pcsOnly.available_meters, 0);
  console.log('PASS 1: METER and PCS balances remain strictly separate (102 Neck PCS verified)');
}

// 2. Returned Neck PCS receipt validation (NECK + EMBROIDERY only, independent of meter qty)
{
  const neckEmb = { id: 'i1', material_type: 'NECK', destination: 'EMBROIDERY' };
  const neckKhatli = { id: 'i2', material_type: 'NECK', destination: 'KHATLI' };
  const dupEmb = { id: 'i3', material_type: 'DUPATTA', destination: 'EMBROIDERY' };

  const ok = validateNeckPcsReceiptInput(
    { issueId: 'i1', receiptDate: '2026-12-27', pcsQty: '102', remarks: 'Exact physical count' },
    { issue: neckEmb }
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.pcsQty, 102);

  assert.equal(validateNeckPcsReceiptInput({ issueId: 'i2', receiptDate: '2026-12-27', pcsQty: '50' }, { issue: neckKhatli }).valid, false);
  assert.equal(validateNeckPcsReceiptInput({ issueId: 'i3', receiptDate: '2026-12-27', pcsQty: '50' }, { issue: dupEmb }).valid, false);
  for (const bad of ['', '0', '-5', '12.5', 'abc']) {
    assert.equal(validateNeckPcsReceiptInput({ issueId: 'i1', receiptDate: '2026-12-27', pcsQty: bad }, { issue: neckEmb }).valid, false);
  }
  console.log('PASS 2: Neck PCS receipt allows exact whole PCS (102) on Embroidery Neck only');
}

// 3. Handwork partial send/receive lifecycle: 100 -> 60 (40) -> 25 (15) -> 15 (0)
{
  const issueValid = validateHandworkIssueInput(
    {
      programId: 'p1',
      programColorId: 'c1',
      fabricType: 'Coral',
      vendorName: 'Ramesh Karigar',
      issueDate: '2026-12-27',
      expectedReturnDate: '2027-01-05',
      issuePcs: '100',
    },
    { availableNeckPcs: 102 }
  );
  assert.equal(issueValid.valid, true);
  assert.equal(issueValid.sanitized.issuePcs, 100);

  const overIssue = validateHandworkIssueInput(
    {
      programId: 'p1', programColorId: 'c1', fabricType: 'Coral',
      vendorName: 'Ramesh', issueDate: '2026-12-27', issuePcs: '103',
    },
    { availableNeckPcs: 102 }
  );
  assert.equal(overIssue.valid, false);
  assert.ok(overIssue.errors.issuePcs.includes('102 PCS'));

  const badDates = validateHandworkIssueInput(
    {
      programId: 'p1', programColorId: 'c1', fabricType: 'Coral',
      vendorName: 'Ramesh', issueDate: '2026-12-27', expectedReturnDate: '2026-12-20', issuePcs: '10',
    },
    { availableNeckPcs: 102 }
  );
  assert.equal(badDates.valid, false);
  assert.ok(badDates.errors.expectedReturnDate);

  assert.equal(computeHandworkStatus(100, 0), 'PENDING');
  assert.equal(computeHandworkStatus(100, 60), 'PARTIALLY_RECEIVED');
  assert.equal(computeHandworkStatus(100, 85), 'PARTIALLY_RECEIVED');
  assert.equal(computeHandworkStatus(100, 100), 'FULLY_RECEIVED');
  assert.equal(getHandworkStatusLabel('PARTIALLY_RECEIVED'), 'Partially Received');

  let hw = normalizeHandworkIssueRow({
    id: 'hw-1', program_id: 'p1', program_code: '2005', program_color_id: 'c1',
    color_name: 'Red', fabric_type: 'Coral', vendor_name: 'Ramesh', issue_date: '2026-12-27',
    issue_pcs: 100, total_received_pcs: 0,
  });
  assert.equal(hw.pending_pcs, 100);
  assert.equal(validateHandworkReceiveInput({ handworkIssueId: 'hw-1', receivedDate: '2026-12-28', receivedPcs: '60' }, { issue: hw }).valid, true);

  hw = normalizeHandworkIssueRow({ ...hw, total_received_pcs: 60, pending_pcs: undefined, status: undefined });
  assert.equal(hw.pending_pcs, 40);
  assert.equal(hw.status, 'PARTIALLY_RECEIVED');
  assert.equal(validateHandworkReceiveInput({ handworkIssueId: 'hw-1', receivedDate: '2026-12-29', receivedPcs: '25' }, { issue: hw }).valid, true);

  hw = normalizeHandworkIssueRow({ ...hw, total_received_pcs: 85, pending_pcs: undefined, status: undefined });
  assert.equal(hw.pending_pcs, 15);
  assert.equal(validateHandworkReceiveInput({ handworkIssueId: 'hw-1', receivedDate: '2026-12-30', receivedPcs: '16' }, { issue: hw }).valid, false);
  assert.equal(validateHandworkReceiveInput({ handworkIssueId: 'hw-1', receivedDate: '2026-12-30', receivedPcs: '15' }, { issue: hw }).valid, true);

  hw = normalizeHandworkIssueRow({ ...hw, total_received_pcs: 100, pending_pcs: undefined, status: undefined });
  assert.equal(hw.pending_pcs, 0);
  assert.equal(hw.status, 'FULLY_RECEIVED');
  assert.equal(validateHandworkReceiveInput({ handworkIssueId: 'hw-1', receivedDate: '2026-12-31', receivedPcs: '1' }, { issue: hw }).valid, false);
  console.log('PASS 3: Handwork partial send/receive (100 -> 60 -> 25 -> 15 -> 0) & bounds verified');
}

// 4. Filtering, summaries, RPC delegation & error classification
{
  const list = [
    normalizeHandworkIssueRow({ id: '1', program_code: '2005', color_name: 'Red', vendor_name: 'Ramesh', issue_pcs: 100, total_received_pcs: 100 }),
    normalizeHandworkIssueRow({ id: '2', program_code: '2005-2', color_name: 'Blue', vendor_name: 'Suresh', issue_pcs: 80, total_received_pcs: 20 }),
  ];
  assert.equal(filterPendingHandwork(list).length, 1);
  assert.equal(filterHandworkRows(list, { vendor: 'ramesh' }).length, 1);
  assert.deepEqual(getHandworkSummary(list), {
    count: 2,
    totalIssuedPcs: 180,
    totalReceivedPcs: 120,
    totalPendingPcs: 60,
  });

  const calls = [];
  const svc = createHandworkService({
    client: {
      rpc: async (name, params) => {
        calls.push({ name, params });
        return { data: { id: 'ok', pcs_qty: 102, issue_pcs: 100, received_pcs: 60 }, error: null };
      },
    },
  });

  const r1 = await svc.recordNeckPcsReceipt(
    { issueId: 'i1', receiptDate: '2026-12-27', pcsQty: 102 },
    { issue: { material_type: 'NECK', destination: 'EMBROIDERY' }, idempotencyKey: 'k-1' }
  );
  assert.equal(r1.success, true);
  assert.equal(calls[0].name, 'rpc_record_neck_pcs_receipt');

  const r2 = await svc.createHandworkIssue(
    { programId: 'p1', programColorId: 'c1', fabricType: 'Coral', vendorName: 'Ramesh', issueDate: '2026-12-27', issuePcs: 100 },
    { availableNeckPcs: 102, idempotencyKey: 'k-2' }
  );
  assert.equal(r2.success, true);
  assert.equal(calls[1].name, 'rpc_create_handwork_issue');

  const r3 = await svc.createHandworkReceive(
    { handworkIssueId: 'hw-1', receivedDate: '2026-12-28', receivedPcs: 60 },
    { issue: { issue_pcs: 100, total_received_pcs: 0, pending_pcs: 100 }, idempotencyKey: 'k-3' }
  );
  assert.equal(r3.success, true);
  assert.equal(calls[2].name, 'rpc_create_handwork_receive');

  assert.equal(classifyHandworkError({ code: 'PGRST202', message: 'Could not find the function' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyHandworkError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  console.log('PASS 4: Filtering, summaries, RPC contracts & error classification verified');
}

// 5. Static SQL checks on BOTH Task 4 migrations (separate enum commit + full security)
{
  const enumSql = fs.readFileSync('supabase/migrations/20261227061500_phase3_handwork_location_enum.sql', 'utf8');
  assert.ok(enumSql.includes("ADD VALUE IF NOT EXISTS 'HANDWORK_PENDING'"));

  const sql = fs.readFileSync('supabase/migrations/20261227062000_phase3_neck_pcs_and_handwork.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('stock_ledger_location_scope'));
  assert.ok(code.includes("'HANDWORK_PENDING'::public.stock_location"));
  assert.ok(code.includes('CREATE TABLE public.neck_pcs_receipts'));
  assert.ok(code.includes('CREATE TABLE public.handwork_issues'));
  assert.ok(code.includes('CREATE TABLE public.handwork_receives'));
  assert.ok(code.includes("'EMBROIDERY_NECK_PCS_RECEIPT'"));
  assert.ok(code.includes("'GODOWN_TO_HANDWORK'"));
  assert.ok(code.includes("'HANDWORK_TO_GODOWN'"));
  assert.ok(code.includes('FOR UPDATE'));
  assert.ok(code.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(code.includes('neck_pcs_receipts_select_admin_only'));
  assert.ok(code.includes('handwork_issues_select_admin_only'));
  assert.ok(code.includes('handwork_receives_select_admin_only'));
  assert.ok(!/DUPATTA.*HANDWORK/i.test(code), 'Must not allow Dupatta in Handwork');
  assert.ok(!/EMBROIDERY_TO_HANDWORK/i.test(code), 'Must not allow direct Embroidery -> Handwork transfer');
  assert.ok(!/sqlite/i.test(code), 'Must not reference SQLite');
  console.log('PASS 5: Separate enum migration + PCS-only Handwork schema, locking, RLS & security verified');
}

console.log('\nALL 5/5 NECK PCS & HANDWORK TESTS PASSED!\n');
