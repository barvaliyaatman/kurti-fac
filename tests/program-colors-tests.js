import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classifyColorError,
  computeProgramColorStats,
  createColorService,
  findDuplicateProgramColor,
  formatColorLabel,
  validateProgramColorInput,
} from '../src/services/colorService.js';
import {
  createFabricService,
  validateAssignReceiptInput,
  validateFabricReceiptLine,
} from '../src/services/fabricService.js';

console.log('Running Phase 2 Task 3 — Program Color Master tests...\n');

// 1. Rules 5 & 6: duplicate prevention within a single Program
{
  const existing = [
    { id: 'c1', program_id: 'p1', color_no: '101', color_name: 'Red' },
    { id: 'c2', program_id: 'p1', color_no: null, color_name: 'Navy Blue' },
  ];

  // Rule 5: Color Number matches as primary identity within Program
  assert.ok(findDuplicateProgramColor(existing, { colorNo: ' 101 ', colorName: 'Crimson' }));
  assert.equal(findDuplicateProgramColor(existing, { colorNo: '102', colorName: 'Red' }), null, 'Same name allowed when Color No. differs');
  assert.equal(findDuplicateProgramColor(existing, { colorNo: '101', colorName: 'Red', excludeColorId: 'c1' }), null, 'Self edit allowed');

  // Rule 6: Without Color Number, normalized Color Name prevents duplicates
  assert.ok(findDuplicateProgramColor(existing, { colorNo: '', colorName: '  navy blue  ' }));
  assert.equal(findDuplicateProgramColor(existing, { colorNo: '202', colorName: 'Navy Blue' }), null, 'Adding Color No. does not collide with no-number row');

  // Validation
  assert.equal(validateProgramColorInput({ programId: '', colorName: 'Pink' }).valid, false);
  assert.equal(validateProgramColorInput({ programId: 'p1', colorName: '  ' }).valid, false);
  assert.equal(validateProgramColorInput({ programId: 'p1', colorNo: '101', colorName: 'Red' }, { existingColors: existing }).valid, false);
  assert.equal(validateProgramColorInput({ programId: 'p1', colorNo: '103', colorName: 'Green' }, { existingColors: existing }).valid, true);
  assert.equal(formatColorLabel({ color_no: '101', color_name: 'Red' }), '#101 Red');
  assert.equal(formatColorLabel({ color_no: null, color_name: 'Navy Blue' }), 'Navy Blue');
  console.log('PASS 1: Rules 5 & 6 duplicate detection and label formatting verified');
}

// 2. Per-Program isolation & Color stats computation (never mixes 2005 and 2005-2)
{
  const colorsP1 = [
    { id: 'c1', program_id: 'p1', color_no: '1', color_name: 'Red' },
    { id: 'c2', program_id: 'p1', color_no: '2', color_name: 'Blue' },
  ];
  const receipts = [
    { id: 'r1', program_id: 'p1', program_color_id: 'c1', supplier_name: 'S1', bill_number: 'B1', meter_qty: 20, status: 'ASSIGNED' },
    { id: 'r2', program_id: 'p1', program_color_id: 'c1', supplier_name: 'S1', bill_number: 'B1', meter_qty: 15.5, status: 'ASSIGNED' }, // same Color & Bill kept separate!
    { id: 'r3', program_id: 'p1', program_color_id: 'c1', supplier_name: 'S2', bill_number: 'B2', meter_qty: 10, status: 'ASSIGNED' },
    { id: 'r4', program_id: 'p2', program_color_id: 'c1', supplier_name: 'S3', bill_number: 'B3', meter_qty: 99, status: 'ASSIGNED' }, // mismatched program_id excluded!
  ];

  const stats = computeProgramColorStats(colorsP1, receipts);
  assert.equal(stats[0].receipt_count, 3);
  assert.equal(stats[0].bill_count, 2);
  assert.equal(stats[0].total_meters, 45.5);
  assert.equal(stats[0].receipts.length, 3);
  assert.equal(stats[1].receipt_count, 0);
  assert.equal(stats[1].total_meters, 0);
  console.log('PASS 2: Color receipt stats stay strictly scoped by program_id + program_color_id');
}

// 3. colorService & fabricService RPC integration
{
  const calls = [];
  const mockClient = {
    rpc: async (name, params) => {
      calls.push({ name, params });
      if (name === 'rpc_create_program_color') {
        return { data: { id: 'c-new', program_id: params.p_program_id, color_no: params.p_color_no, color_name: params.p_color_name }, error: null };
      }
      if (name === 'rpc_update_program_color') {
        return { data: { id: params.p_color_id, program_id: 'p1', color_no: params.p_color_no, color_name: params.p_color_name }, error: null };
      }
      if (name === 'rpc_assign_pending_fabric_receipt_with_color') {
        return {
          data: {
            id: params.p_receipt_id,
            program_id: params.p_program_id,
            program_color_id: params.p_program_color_id || 'c-created',
            status: 'ASSIGNED',
            meter_qty: 25,
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };

  const cSvc = createColorService({ client: mockClient });
  const created = await cSvc.createProgramColor({ programId: 'p1', colorNo: '5', colorName: 'Maroon' });
  assert.equal(created.success, true);
  assert.equal(created.data.color_no, '5');

  const updated = await cSvc.updateProgramColor('c-new', { colorNo: '5A', colorName: 'Dark Maroon' });
  assert.equal(updated.success, true);
  assert.equal(updated.data.color_name, 'Dark Maroon');

  assert.equal(classifyColorError({ code: 'PGRST205', message: 'Could not find the table program_colors' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyColorError({ code: '23505', message: 'already exists' }).code, 'DUPLICATE_COLOR');

  // Pending line drops program_color_id cleanly; assigned line preserves it
  assert.equal(validateFabricReceiptLine({ programId: '', programColorId: 'c1', colorName: 'Red', fabricType: 'Coral', meterQty: 10 }).sanitized.program_color_id, null);
  assert.equal(validateFabricReceiptLine({ programId: 'p1', programColorId: 'c1', colorName: 'Red', fabricType: 'Coral', meterQty: 10 }).sanitized.program_color_id, 'c1');

  const fSvc = createFabricService({ client: mockClient });
  const assignVal = validateAssignReceiptInput({
    receiptId: 'r-pend',
    programId: 'p2',
    programColorId: 'c-2005-2-red',
    reason: 'Matched color swatch',
  });
  assert.equal(assignVal.valid, true);
  const assignRes = await fSvc.assignPendingFabricReceipt(assignVal.sanitized);
  assert.equal(assignRes.success, true);
  assert.equal(assignRes.data.program_color_id, 'c-2005-2-red');
  assert.equal(calls[2].name, 'rpc_assign_pending_fabric_receipt_with_color');
  console.log('PASS 3: Color & Pending-assign RPC contracts and error classification verified');
}

// 4. Static migration security & F-01 composite FK checks
{
  const sql = fs.readFileSync('supabase/migrations/20261227043500_phase2_program_colors.sql', 'utf8');
  assert.ok(sql.includes('CREATE TABLE public.program_colors'));
  assert.ok(sql.includes('UNIQUE (program_id, id)'));
  assert.ok(sql.includes('FOREIGN KEY (program_id, program_color_id)'));
  assert.ok(sql.includes('REFERENCES public.program_colors (program_id, id)'));
  assert.ok(sql.includes('uq_program_colors_program_color_no'));
  assert.ok(sql.includes('uq_program_colors_program_color_name_no_num'));
  assert.ok(sql.includes('fabric_receipts_pending_no_color'));
  assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(sql.includes('app_private.is_active_admin()'));
  assert.ok(sql.includes("SET search_path = ''"));
  assert.ok(sql.includes('FOR UPDATE'));
  assert.ok(sql.includes('rpc_assign_pending_fabric_receipt_with_color'));

  const cSrc = fs.readFileSync('src/services/colorService.js', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.ok(!/sqlite|services\/api/i.test(cSrc), 'colorService must not reference SQLite or legacy API');
  console.log('PASS 4: Migration F-01 composite FK, Rules 5 & 6 indexes, RLS & zero-SQLite verified');
}

console.log('\nALL 4/4 PROGRAM COLOR MASTER TESTS PASSED!\n');
