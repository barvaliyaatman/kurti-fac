import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classifyFabricError,
  createFabricService,
  filterFabricReceipts,
  formatRollMetersExpression,
  getPendingStockSummary,
  groupReceiptsByProgram,
  hasIssuedStockForReceipt,
  normalizeReceiptRow,
  parseRollMetersInput,
  sumRollMeters,
  validateAssignReceiptInput,
  validateEditFabricReceiptInput,
  validateFabricBillInput,
  validateFabricReceiptLine,
  validateQuickProgramInput,
} from '../src/services/fabricService.js';

console.log('Running Phase 2 Task 1 — Fabric Entry & Pending Stock tests...\n');

// 1. Validation: no roll number, positive meter qty, optional color_no & remarks, flexible fabric type
{
  const ok = validateFabricReceiptLine({
    programId: 'prog-2005',
    colorNo: '12',
    colorName: 'Maroon',
    fabricType: 'Coral',
    meterQty: '45.5',
    remarks: 'First lot',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.meter_qty, 45.5);
  assert.equal('roll_number' in ok.sanitized, false);

  const pendingLine = validateFabricReceiptLine({
    programId: '',
    colorName: 'Teal',
    fabricType: 'Roman',
    meterQty: 20,
  });
  assert.equal(pendingLine.valid, true);
  assert.equal(pendingLine.sanitized.program_id, null);
  assert.equal(pendingLine.sanitized.color_no, null);

  assert.equal(validateFabricReceiptLine({ colorName: '', fabricType: 'Coral', meterQty: 10 }).valid, false);
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: '', meterQty: 10 }).valid, false);
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: 'Coral', meterQty: 0 }).valid, false);
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: 'Coral', meterQty: -5 }).valid, false);
  console.log('PASS 1: Receipt line validation enforces meters > 0, no roll number, optional fields');
}

// 2. Multi-color / multi-Program bill validation
{
  const bill = validateFabricBillInput({
    supplierName: '  Surat Textiles  ',
    billNumber: '  B-101  ',
    receiptDate: '2026-12-26',
    lines: [
      { programId: 'prog-1', colorName: 'Red', fabricType: 'Coral', meterQty: 50 },
      { programId: 'prog-2', colorName: 'Red', fabricType: 'Coral', meterQty: 30 },
      { programId: '', colorName: 'Blue', fabricType: 'Roman', meterQty: 25 },
      { programId: '', colorName: 'Green', fabricType: 'Mal Chanderi', meterQty: 40 },
    ],
  });
  assert.equal(bill.valid, true);
  assert.equal(bill.sanitized.lines.length, 4);
  assert.equal(bill.sanitized.supplierName, 'Surat Textiles');
  assert.equal(bill.sanitized.billNumber, 'B-101');
  assert.equal(bill.sanitized.lines[0].program_id, 'prog-1');
  assert.equal(bill.sanitized.lines[1].program_id, 'prog-2');
  assert.equal(bill.sanitized.lines[2].program_id, null);
  assert.equal(bill.sanitized.lines[3].program_id, null);

  assert.equal(validateFabricBillInput({ supplierName: '', billNumber: 'B-1', receiptDate: '2026-12-26', lines: [] }).valid, false);
  console.log('PASS 2: Multi-color & multi-Program bill validation (with mixed Pending Stock lines)');
}

// 3. Strict Program separation: 2005, 2005-2, 2005-3 never merge
{
  const sample = [
    { id: 'r1', program_id: 'p1', program_code: '2005', base_design_no: '2005', party_name: 'A', supplier_name: 'S1', bill_number: 'B1', color_no: '1', color_name: 'Red', fabric_type: 'Coral', meter_qty: 50, receipt_date: '2026-12-20', status: 'ASSIGNED' },
    { id: 'r2', program_id: 'p1', program_code: '2005', base_design_no: '2005', party_name: 'A', supplier_name: 'S1', bill_number: 'B2', color_no: '1', color_name: 'Red', fabric_type: 'Coral', meter_qty: 20, receipt_date: '2026-12-22', status: 'ASSIGNED' },
    { id: 'r3', program_id: 'p2', program_code: '2005-2', base_design_no: '2005', party_name: 'B', supplier_name: 'S2', bill_number: 'B3', color_no: '2', color_name: 'Blue', fabric_type: 'Roman', meter_qty: 35, receipt_date: '2026-12-21', status: 'ASSIGNED' },
    { id: 'r4', program_id: null, program_code: null, base_design_no: null, party_name: null, supplier_name: 'S1', bill_number: 'B1', color_no: '3', color_name: 'Yellow', fabric_type: 'Coral', meter_qty: 15, receipt_date: '2026-12-20', status: 'PENDING' },
  ];

  // Exact program match for '2005' must NOT include '2005-2'
  const exact2005 = filterFabricReceipts(sample, { status: 'ASSIGNED', exactProgramCode: '2005' });
  assert.equal(exact2005.length, 2);
  assert.ok(exact2005.every((r) => r.program_code === '2005'));

  // Search by supplier, bill number, color
  assert.equal(filterFabricReceipts(sample, { supplier: 's2' }).length, 1);
  assert.equal(filterFabricReceipts(sample, { billNumber: 'b1' }).length, 2);
  assert.equal(filterFabricReceipts(sample, { color: 'yellow' }).length, 1);
  assert.equal(filterFabricReceipts(sample, { status: 'PENDING' }).length, 1);

  // Grouping keeps Pending, 2005, and 2005-2 strictly separate
  const groups = groupReceiptsByProgram(sample);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].isPending, true);
  assert.equal(groups[0].total_meters, 15);
  assert.equal(groups[1].program_code, '2005');
  assert.equal(groups[1].total_meters, 70);
  assert.equal(groups[1].bill_count, 2);
  assert.equal(groups[2].program_code, '2005-2');
  assert.equal(groups[2].total_meters, 35);

  const summary = getPendingStockSummary(sample);
  assert.deepEqual(summary, { count: 1, rollCount: 1, billCount: 1, totalMeters: 15 });
  console.log('PASS 3: Strict Program isolation (2005 vs 2005-2), filters, grouping & Pending summary');
}

// 4. Service RPC delegation & error classification
{
  const calls = [];
  const mockClient = {
    rpc: async (name, params) => {
      calls.push({ name, params });
      if (name === 'rpc_create_fabric_bill_receipts') {
        return {
          data: params.p_lines.map((l, idx) => ({
            id: `rcpt-${idx + 1}`,
            program_id: l.program_id,
            supplier_name: params.p_supplier_name,
            bill_number: params.p_bill_number,
            color_no: l.color_no,
            color_name: l.color_name,
            fabric_type: l.fabric_type,
            meter_qty: l.meter_qty,
            receipt_date: params.p_receipt_date,
            status: l.program_id ? 'ASSIGNED' : 'PENDING',
          })),
          error: null,
        };
      }
      if (name === 'rpc_assign_pending_fabric_receipt_with_color' || name === 'rpc_assign_pending_fabric_receipt') {
        return {
          data: {
            id: params.p_receipt_id,
            program_id: params.p_program_id,
            status: 'ASSIGNED',
            meter_qty: 15,
          },
          error: null,
        };
      }
      if (name === 'rpc_create_program_quick') {
        return {
          data: { id: 'prog-new', program_code: params.p_program_code },
          error: null,
        };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };

  const svc = createFabricService({ client: mockClient });

  const billRes = await svc.createFabricBillReceipts({
    supplierName: 'Shree Mills',
    billNumber: 'SM-77',
    receiptDate: '2026-12-26',
    lines: [
      { programId: '', colorName: 'Pink', fabricType: 'Coral', meterQty: 25 },
      { programId: 'prog-2005', colorName: 'Pink', fabricType: 'Coral', meterQty: 15 },
    ],
  }, { idempotencyKey: '11111111-1111-4111-8111-111111111111' });
  assert.equal(billRes.success, true);
  assert.equal(billRes.data.length, 2);
  assert.equal(billRes.data[0].status, 'PENDING');
  assert.equal(billRes.data[1].status, 'ASSIGNED');
  assert.equal(calls[0].name, 'rpc_create_fabric_bill_receipts');

  const assignRes = await svc.assignPendingFabricReceipt({
    receiptId: 'rcpt-1',
    programId: 'prog-2005-2',
    reason: 'Confirmed by master',
  });
  assert.equal(assignRes.success, true);
  assert.equal(assignRes.data.id, 'rcpt-1');
  assert.equal(assignRes.data.status, 'ASSIGNED');

  assert.equal(validateAssignReceiptInput({ receiptId: '', programId: 'p1' }).valid, false);
  assert.equal(validateQuickProgramInput({ programCode: '' }).valid, false);
  const progRes = await svc.createQuickProgram({ programCode: '2005-3' });
  assert.equal(progRes.success, true);
  assert.equal(progRes.data.program_code, '2005-3');

  assert.equal(classifyFabricError({ code: 'PGRST205', message: 'Could not find the table fabric_receipts' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyFabricError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  console.log('PASS 4: Fabric service RPC calls and error classification verified');
}

// 5. Static migration security & rule check (no roll_number, RLS, FOR UPDATE, guard trigger, no SQLite)
{
  const sql = fs.readFileSync('supabase/migrations/20261226183000_phase2_fabric_entry_pending_stock.sql', 'utf8');
  assert.ok(!/\broll_number\b/i.test(sql), 'Must not include roll_number column');
  assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(sql.includes('trg_fabric_receipts_guard_mutation'));
  assert.ok(sql.includes('FOR UPDATE'), 'Must lock pending receipt row to block concurrent double assignment');
  assert.ok(sql.includes('app_private.is_active_admin()'));
  assert.ok(sql.includes("SET search_path = ''"));
  assert.ok(sql.includes('TO service_role;'));
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.rpc_assign_pending_fabric_receipt'));
  assert.ok(sql.includes('uq_programs_code_normalized'));
  assert.ok(sql.includes('fabric_receipts_assignment_consistent'));

  const svcSrc = fs.readFileSync('src/services/fabricService.js', 'utf8');
  const svcNoComments = svcSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.ok(!/sqlite|\/api\/programs/i.test(svcNoComments), 'fabricService must not use SQLite or legacy APIs');
  console.log('PASS 5: Phase 2 migration SQL security/integrity & zero-SQLite checks passed');
}

// 6. Individual Roll Meter Entries (75.50 + 100.50 + 80.00 = 256.00 m — NO roll number!)
{
  const multiRoll = validateFabricReceiptLine({
    programId: 'prog-2005',
    programColorId: 'col-red',
    colorName: 'Red',
    fabricType: 'Roman',
    rollMeters: ['75.50', '100.50', '80.00'],
  });
  assert.equal(multiRoll.valid, true);
  assert.deepEqual(multiRoll.sanitized.roll_meters, [75.5, 100.5, 80]);
  assert.equal(multiRoll.sanitized.meter_qty, 256);
  assert.equal('roll_number' in multiRoll.sanitized, false);
  assert.equal(sumRollMeters(['75.50', '100.50', '80.00']), 256);
  assert.equal(formatRollMetersExpression([75.5, 100.5, 80]), '75.50 + 100.50 + 80.00 = 256.00 m');

  // Rejects empty / invalid / zero roll meter
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: 'Roman', rollMeters: [] }).valid, false);
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: 'Roman', rollMeters: ['75.50', '0'] }).valid, false);
  assert.equal(validateFabricReceiptLine({ colorName: 'Red', fabricType: 'Roman', rollMeters: ['75.50', '-5'] }).valid, false);

  // Normalizes child records sorted by entry_order and calculates total from rolls
  const normalized = normalizeReceiptRow({
    id: 'r-2005',
    program_id: 'p1',
    supplier_name: 'Zeel',
    bill_number: 'Zeel-520',
    color_name: 'Red',
    fabric_type: 'Roman',
    meter_qty: 999, // ignored in favor of exact sum of child roll meters!
    status: 'PENDING',
    fabric_receipt_meters: [
      { id: 'm3', entry_order: 3, meter_qty: 80 },
      { id: 'm1', entry_order: 1, meter_qty: 75.5 },
      { id: 'm2', entry_order: 2, meter_qty: 100.5 },
    ],
  });
  assert.equal(normalized.roll_count, 3);
  assert.deepEqual(normalized.roll_meters.map((m) => m.meter_qty), [75.5, 100.5, 80]);
  assert.equal(normalized.meter_qty, 256);

  // Backward compatibility: pre-Task-4 single-meter row preserves original quantity
  const legacy = normalizeReceiptRow({
    id: 'r-legacy',
    supplier_name: 'Old',
    bill_number: 'OB-1',
    color_name: 'Blue',
    fabric_type: 'Coral',
    meter_qty: 42.25,
    status: 'ASSIGNED',
  });
  assert.equal(legacy.roll_count, 1);
  assert.equal(legacy.roll_meters[0].meter_qty, 42.25);
  assert.equal(legacy.meter_qty, 42.25);

  // Static check on Task 4 migration SQL
  const rollSql = fs.readFileSync('supabase/migrations/20261227044200_phase2_individual_roll_meters.sql', 'utf8');
  const rollSqlCode = rollSql.replace(/--.*$/gm, '');
  assert.ok(rollSqlCode.includes('CREATE TABLE public.fabric_receipt_meters'));
  assert.ok(!/\broll_number\b/i.test(rollSqlCode), 'Must not include roll_number column');
  assert.ok(rollSqlCode.includes('trg_fabric_receipt_meters_immutable_row'));
  assert.ok(rollSqlCode.includes('trg_fabric_receipt_meters_immutable_truncate'));
  assert.ok(rollSqlCode.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(rollSqlCode.includes('INSERT INTO public.fabric_receipt_meters'));
  assert.ok(rollSqlCode.includes("SET search_path = ''"));
  assert.ok(rollSqlCode.includes('app_private.is_active_admin()'));
  console.log('PASS 6: Individual roll meters (75.50+100.50+80.00=256.00 m), legacy compat & SQL immutability verified');
}

// 7. Single text-input parser (space & comma separated) -> separate roll_meters records
{
  const pSpace = parseRollMetersInput('90 42 100 10');
  assert.equal(pSpace.valid, true);
  assert.deepEqual(pSpace.meters, [90, 42, 100, 10]);
  assert.equal(pSpace.rollCount, 4);
  assert.equal(pSpace.totalMeters, 242);

  const pComma = parseRollMetersInput('90,42,100,10');
  assert.equal(pComma.valid, true);
  assert.deepEqual(pComma.meters, [90, 42, 100, 10]);
  assert.equal(pComma.rollCount, 4);
  assert.equal(pComma.totalMeters, 242);

  const pMessy = parseRollMetersInput('  90 ,  42   100 , , 10  ');
  assert.equal(pMessy.valid, true);
  assert.deepEqual(pMessy.meters, [90, 42, 100, 10]);
  assert.equal(pMessy.totalMeters, 242);

  const pDec = parseRollMetersInput('75.50, 100.50, 80');
  assert.equal(pDec.valid, true);
  assert.deepEqual(pDec.meters, [75.5, 100.5, 80]);
  assert.equal(pDec.rollCount, 3);
  assert.equal(pDec.totalMeters, 256);

  for (const bad of ['', '   ,  ', '90 0 10', '90 -5 10', '90 abc 10', '12.3.4', '75.5m']) {
    const res = parseRollMetersInput(bad);
    assert.equal(res.valid, false, `Expected "${bad}" to be rejected`);
    assert.ok(res.error.length > 0);
  }

  // Validation produces 4 separate roll_meters entries for DB child records
  const validated = validateFabricReceiptLine({
    programId: 'prog-2005',
    programColorId: 'col-red',
    colorName: 'Red',
    fabricType: 'Roman',
    rollMetersText: '90 42 100 10',
  });
  assert.equal(validated.valid, true);
  assert.deepEqual(validated.sanitized.roll_meters, [90, 42, 100, 10]);
  assert.equal(validated.sanitized.meter_qty, 242);

  // Confirm RPC receives the 4-element array (NOT one combined 242 value)
  let capturedLines = null;
  const svc = createFabricService({
    client: {
      rpc: async (name, params) => {
        if (name === 'rpc_create_fabric_bill_receipts') {
          capturedLines = params.p_lines;
          return {
            data: [{
              id: 'r-new',
              supplier_name: params.p_supplier_name,
              bill_number: params.p_bill_number,
              color_name: 'Red',
              fabric_type: 'Roman',
              meter_qty: 242,
              status: 'ASSIGNED',
              fabric_receipt_meters: params.p_lines[0].roll_meters.map((m, i) => ({ id: `m-${i}`, entry_order: i + 1, meter_qty: m })),
            }],
            error: null,
          };
        }
        return { data: null, error: null };
      },
    },
  });
  const saveRes = await svc.createFabricBillReceipts({
    supplierName: 'Zeel',
    billNumber: 'Zeel-520',
    receiptDate: '2026-12-27',
    lines: [{ programId: 'prog-2005', colorName: 'Red', fabricType: 'Roman', rollMetersText: '90 42 100 10' }],
  });
  assert.equal(saveRes.success, true);
  assert.deepEqual(capturedLines[0].roll_meters, [90, 42, 100, 10]);
  assert.equal(saveRes.data[0].roll_count, 4);
  assert.equal(saveRes.data[0].meter_qty, 242);

  // Static check: FabricEntryScreen uses single input without Add Roll Meter button
  const feSrc = fs.readFileSync('src/features/fabric/FabricEntryScreen.jsx', 'utf8');
  assert.ok(!feSrc.includes('Add Roll Meter'), 'Add Roll Meter button must be removed');
  assert.ok(feSrc.includes('Roll Meters (space or comma separated)'));
  console.log('PASS 7: Single text-input roll meter parser (space/comma/decimal/invalid) & 4-record RPC verified');
}

// 8. Safe Fabric Entry Edit & Delete validation, issued guard, RPCs & local draft migration
{
  const invalidEdit = validateEditFabricReceiptInput({
    receiptId: 'r1',
    supplierName: '',
    billNumber: '526',
    receiptDate: '2026-12-29',
    programId: 'p1',
    programColorId: '',
    fabricType: 'Roman',
    rollMeters: ['0'],
  });
  assert.equal(invalidEdit.valid, false);
  assert.ok(invalidEdit.errors.supplierName);
  assert.ok(invalidEdit.errors.programColorId);
  assert.ok(invalidEdit.errors.rollMeters);

  const validEdit = validateEditFabricReceiptInput({
    receiptId: 'r1',
    supplierName: 'Zeel',
    billNumber: '526',
    billDate: '2026-12-28',
    receiptDate: '2026-12-29',
    programId: 'p1',
    programColorId: 'c1',
    colorName: 'Red',
    fabricType: 'Roman',
    rollMeters: ['90.5', '100', '50.25'],
  });
  assert.equal(validEdit.valid, true);
  assert.equal(validEdit.sanitized.totalMeters, 240.75);

  const issued = hasIssuedStockForReceipt(
    { status: 'ASSIGNED', program_id: 'p1', program_color_id: 'c1', fabric_type: 'Roman' },
    [{ program_id: 'p1', program_color_id: 'c1', fabric_type: 'roman' }]
  );
  assert.equal(issued, true);
  assert.equal(
    hasIssuedStockForReceipt(
      { status: 'ASSIGNED', program_id: 'p1', program_color_id: 'c1', fabric_type: 'Mal Chanderi' },
      [{ program_id: 'p1', program_color_id: 'c1', fabric_type: 'Roman' }]
    ),
    false
  );

  // RPC delegation + PGRST202 clear message before draft migration is applied
  const svcPending = createFabricService({
    client: {
      rpc: async (name) => ({ data: null, error: { code: 'PGRST202', message: `Could not find ${name}` } }),
    },
  });
  const editPend = await svcPending.editFabricReceipt({
    receiptId: 'r1', supplierName: 'Zeel', billNumber: '526', receiptDate: '2026-12-29',
    programId: 'p1', programColorId: 'c1', fabricType: 'Roman', rollMeters: ['80'],
  });
  assert.equal(editPend.success, false);
  assert.equal(editPend.code, 'MIGRATION_PENDING');

  const delPend = await svcPending.deleteFabricReceipt({ receiptId: 'r1' });
  assert.equal(delPend.success, false);
  assert.equal(delPend.code, 'MIGRATION_PENDING');

  const editDeleteSql = fs.readFileSync('supabase/migrations/20261229224000_phase2_fabric_receipt_edit_delete.sql', 'utf8');
  const editDeleteSqlNoComments = editDeleteSql.replace(/--.*/g, '');
  assert.match(editDeleteSql, /CREATE OR REPLACE FUNCTION public\.rpc_edit_fabric_receipt/);
  assert.match(editDeleteSql, /CREATE OR REPLACE FUNCTION public\.rpc_delete_fabric_receipt/);
  assert.match(editDeleteSql, /RECEIPT_EDIT_REVERSAL/);
  assert.match(editDeleteSql, /RECEIPT_EDIT_REPOST/);
  assert.match(editDeleteSql, /RECEIPT_DELETE_REVERSAL/);
  assert.match(editDeleteSql, /neck_dupatta_issues/);
  assert.match(editDeleteSql, /SET search_path = ''/);
  assert.doesNotMatch(
    editDeleteSqlNoComments,
    /DROP TABLE|TRUNCATE TABLE|DELETE FROM public\.stock_ledger\b|DELETE FROM public\.audit_logs\b|DELETE FROM public\.fabric_receipts\b/i
  );
  console.log('PASS 8: Fabric Entry Edit/Delete validation, issued guard, RPCs & safe draft SQL verified');
}

console.log('\nALL 8/8 FABRIC ENTRY & PENDING STOCK TESTS PASSED!\n');
