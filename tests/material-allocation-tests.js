import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getComponentAvailableMeters,
  getGodownSummary,
  normalizeGodownStockRow,
} from '../src/services/godownService.js';
import {
  calculateRemainingGeneral,
  classifyAllocationError,
  createMaterialAllocationService,
  normalizeAllocationRow,
  validateAllocationInput,
} from '../src/services/materialAllocationService.js';

console.log('Running Phase 3 Task 2 — Material Allocation & Component Balances tests...\n');

// 1. Sequential allocation math matches documented example: 500 -> 400/100/0 -> 250/100/150
{
  const initialGeneral = 500;
  const afterNeck = calculateRemainingGeneral(initialGeneral, 100);
  assert.equal(afterNeck, 400);
  const afterDupatta = calculateRemainingGeneral(afterNeck, 150);
  assert.equal(afterDupatta, 250);
  assert.equal(afterDupatta + 100 + 150, 500);
  assert.equal(calculateRemainingGeneral(500, ''), 500);
  assert.equal(calculateRemainingGeneral(500, -10), null);

  const row = normalizeGodownStockRow({
    program_id: 'p-2005',
    program_code: '2005',
    program_color_id: 'c-red',
    color_name: 'Red',
    fabric_type: 'Coral',
    general_meters: 250,
    neck_meters: 100,
    dupatta_meters: 150,
    available_meters: 500,
    roll_count: 5,
    rolls: [{ id: 'm1', meter_qty: 500 }],
  });
  assert.equal(getComponentAvailableMeters(row, 'GENERAL'), 250);
  assert.equal(getComponentAvailableMeters(row, 'NECK'), 100);
  assert.equal(getComponentAvailableMeters(row, 'DUPATTA'), 150);
  assert.equal(row.available_meters, 500);

  const summary = getGodownSummary([row]);
  assert.equal(summary.totalGeneralMeters, 250);
  assert.equal(summary.totalNeckMeters, 100);
  assert.equal(summary.totalDupattaMeters, 150);
  assert.equal(summary.totalMeters, 500);
  assert.equal(summary.totalNeckPcs, 0);
  console.log('PASS 1: Component balances track GENERAL=250, NECK=100, DUPATTA=150 (total=500 m)');
}

// 2. Validation rejects zero, negative, over-GENERAL, invalid target & missing fields
{
  const base = {
    programId: 'p-2005',
    programColorId: 'c-red',
    fabricType: 'Coral',
    targetComponent: 'NECK',
    allocationDate: '2026-12-27',
    meterQty: '100',
    remarks: 'For neck work',
  };

  assert.equal(validateAllocationInput(base, { availableGeneralMeters: 500 }).valid, true);
  assert.equal(
    validateAllocationInput({ ...base, targetComponent: 'DUPATTA' }, { availableGeneralMeters: 500 }).valid,
    true
  );

  for (const badQty of ['', '0', '-5', 'abc']) {
    const r = validateAllocationInput({ ...base, meterQty: badQty }, { availableGeneralMeters: 500 });
    assert.equal(r.valid, false, `Expected qty="${badQty}" to fail`);
  }

  const over = validateAllocationInput({ ...base, meterQty: '500.01' }, { availableGeneralMeters: 500 });
  assert.equal(over.valid, false);
  assert.ok(over.errors.meterQty.includes('Insufficient GENERAL Godown stock'));

  const noGen = validateAllocationInput({ ...base, meterQty: '10' }, { availableGeneralMeters: 0 });
  assert.equal(noGen.valid, false);
  assert.ok(noGen.errors.meterQty.includes('No GENERAL Godown stock'));

  const badTarget = validateAllocationInput({ ...base, targetComponent: 'GENERAL' }, { availableGeneralMeters: 500 });
  assert.equal(badTarget.valid, false);
  assert.ok(badTarget.errors.targetComponent);

  assert.equal(validateAllocationInput({ ...base, programId: '' }, { availableGeneralMeters: 500 }).valid, false);
  assert.equal(validateAllocationInput({ ...base, programColorId: '' }, { availableGeneralMeters: 500 }).valid, false);
  assert.equal(validateAllocationInput({ ...base, fabricType: '' }, { availableGeneralMeters: 500 }).valid, false);
  console.log('PASS 2: Validation enforces GENERAL source, NECK/DUPATTA targets & non-negative bounds');
}

// 3. Service RPC delegation, idempotency key forwarding & error classification
{
  let captured = null;
  const svc = createMaterialAllocationService({
    client: {
      rpc: async (name, params) => {
        captured = { name, params };
        if (name === 'rpc_allocate_godown_material') {
          return {
            data: {
              id: 'alloc-1',
              program_id: params.p_program_id,
              program_code: '2005',
              program_color_id: params.p_program_color_id,
              color_name: 'Red',
              fabric_type: params.p_fabric_type,
              source_component: 'GENERAL',
              target_component: params.p_target_component,
              allocation_date: params.p_allocation_date,
              meter_qty: params.p_meter_qty,
              remarks: params.p_remarks,
              deduplicated: false,
            },
            error: null,
          };
        }
        if (name === 'rpc_list_godown_material_allocations') {
          return { data: [], error: null };
        }
        return { data: null, error: null };
      },
    },
  });

  const allocRes = await svc.allocateMaterial(
    {
      programId: 'p-1',
      programColorId: 'c-1',
      fabricType: 'Coral',
      targetComponent: 'DUPATTA',
      allocationDate: '2026-12-27',
      meterQty: 150,
      remarks: 'Split',
    },
    { availableGeneralMeters: 400, idempotencyKey: '22222222-2222-4222-8222-222222222222' }
  );
  assert.equal(allocRes.success, true);
  assert.equal(captured.name, 'rpc_allocate_godown_material');
  assert.equal(captured.params.p_idempotency_key, '22222222-2222-4222-8222-222222222222');
  assert.equal(allocRes.data.source_component, 'GENERAL');
  assert.equal(allocRes.data.target_component, 'DUPATTA');

  const norm = normalizeAllocationRow(allocRes.data);
  assert.equal(norm.meter_qty, 150);

  const listRes = await svc.listAllocations();
  assert.equal(listRes.error, null);
  assert.equal(captured.name, 'rpc_list_godown_material_allocations');

  assert.equal(classifyAllocationError({ code: 'PGRST202', message: 'Could not find the function' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyAllocationError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyAllocationError({ code: '23505', message: 'duplicate' }).code, 'DUPLICATE_ALLOCATION');
  assert.equal(classifyAllocationError({ name: 'TypeError', message: 'Failed to fetch' }).code, 'NETWORK_ERROR');
  console.log('PASS 3: Service RPC delegation, idempotency key forwarding & error classification verified');
}

// 4. Static SQL checks: canonical stock_balances extended, zero second balance system,
//    strict component issue deduction, transfer hardening, RLS & immutability
{
  const sql = fs.readFileSync('supabase/migrations/20261227053000_phase3_component_stock_allocation.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('ADD COLUMN IF NOT EXISTS component public.stock_component'));
  assert.ok(code.includes('program_id, program_color_id, fabric_type_key, location, component'));
  assert.ok(code.includes('ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING'));
  assert.ok(code.includes("'GODOWN_COMPONENT_ALLOCATION'"));
  assert.ok(code.includes('v_distinct_locations < 2'));
  assert.ok(code.includes('v_distinct_comps <> 2'));
  assert.ok(code.includes('CREATE TABLE public.godown_material_allocations'));
  assert.ok(code.includes('trg_godown_allocations_immutable_row'));
  assert.ok(code.includes('trg_godown_allocations_immutable_truncate'));
  assert.ok(code.includes('uq_godown_allocations_idempotency_key'));
  assert.ok(code.includes("AND sb.component = 'GENERAL'::public.stock_component"));
  assert.ok(code.includes('AND sb.component = v_material_comp'));
  assert.ok(code.includes('general_meters'));
  assert.ok(code.includes('neck_meters'));
  assert.ok(code.includes('dupatta_meters'));
  assert.ok(code.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(code.includes('godown_material_allocations_select_admin_only'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(!/\broll_number\b/i.test(code), 'Must not include roll_number');
  assert.ok(!/CREATE TABLE public\.component_balances/i.test(code), 'Must not create a second balance system');
  assert.ok(!/sqlite/i.test(code), 'Must not reference SQLite');

  const ndUi = fs.readFileSync('src/features/neck-dupatta/NeckDupattaIssueScreen.jsx', 'utf8');
  assert.ok(ndUi.includes('getComponentAvailableMeters(r, materialType)'));
  assert.ok(!ndUi.includes('r.available_meters > 0'), 'Issue screen must never filter by combined total/GENERAL meters');
  console.log('PASS 4: Migration extends canonical stock_balances, hardens transfers & strictly separates component issues');
}

console.log('\nALL 4/4 MATERIAL ALLOCATION & COMPONENT BALANCE TESTS PASSED!\n');
