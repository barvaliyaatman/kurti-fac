import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeReturnStatus,
  createNeckDupattaService,
  filterNeckDupattaIssues,
  filterNeckDupattaReturns,
  filterPendingReturns,
  getReturnHistorySummary,
  getReturnStatusLabel,
  normalizeNeckDupattaIssueRow,
  validateNeckDupattaReturnInput,
} from '../src/services/neckDupattaService.js';

console.log('Running Phase 3 Task 3 — Embroidery & Khatli Return Management tests...\n');

// 1. Sequential partial return lifecycle: 100 -> 60 (40) -> 25 (15) -> 15 (0)
{
  assert.equal(computeReturnStatus(100, 0), 'PENDING');
  assert.equal(getReturnStatusLabel('PENDING'), 'Pending');

  assert.equal(computeReturnStatus(100, 60), 'PARTIALLY_RETURNED');
  assert.equal(getReturnStatusLabel('PARTIALLY_RETURNED'), 'Partially Returned');

  assert.equal(computeReturnStatus(100, 85), 'PARTIALLY_RETURNED');
  assert.equal(computeReturnStatus(100, 100), 'FULLY_RETURNED');
  assert.equal(getReturnStatusLabel('FULLY_RETURNED'), 'Fully Returned');

  let issue = normalizeNeckDupattaIssueRow({
    id: 'iss-100',
    program_id: 'p-2005',
    program_code: '2005',
    program_color_id: 'c-red',
    color_name: 'Red',
    fabric_type: 'Coral',
    material_type: 'NECK',
    destination: 'KHATLI',
    issue_date: '2026-12-27',
    meter_qty: 100,
    total_returned_meters: 0,
  });
  assert.equal(issue.outstanding_meters, 100);
  assert.equal(issue.return_status, 'PENDING');

  // Return 60
  const r1 = validateNeckDupattaReturnInput(
    { issueId: issue.id, sourceDestination: 'KHATLI', returnDate: '2026-12-27', meterQty: '60' },
    { issue }
  );
  assert.equal(r1.valid, true);
  issue = normalizeNeckDupattaIssueRow({ ...issue, total_returned_meters: 60, outstanding_meters: undefined, return_status: undefined });
  assert.equal(issue.outstanding_meters, 40);
  assert.equal(issue.return_status, 'PARTIALLY_RETURNED');

  // Return 25
  const r2 = validateNeckDupattaReturnInput(
    { issueId: issue.id, sourceDestination: 'KHATLI', returnDate: '2026-12-28', meterQty: '25' },
    { issue }
  );
  assert.equal(r2.valid, true);
  issue = normalizeNeckDupattaIssueRow({ ...issue, total_returned_meters: 85, outstanding_meters: undefined, return_status: undefined });
  assert.equal(issue.outstanding_meters, 15);
  assert.equal(issue.return_status, 'PARTIALLY_RETURNED');

  // Over-return 16 must fail
  const over = validateNeckDupattaReturnInput(
    { issueId: issue.id, sourceDestination: 'KHATLI', returnDate: '2026-12-29', meterQty: '16' },
    { issue }
  );
  assert.equal(over.valid, false);
  assert.ok(over.errors.meterQty.includes('15.00 m'));

  // Final return 15 -> 0 outstanding
  const r3 = validateNeckDupattaReturnInput(
    { issueId: issue.id, sourceDestination: 'KHATLI', returnDate: '2026-12-29', meterQty: '15' },
    { issue }
  );
  assert.equal(r3.valid, true);
  issue = normalizeNeckDupattaIssueRow({ ...issue, total_returned_meters: 100, outstanding_meters: undefined, return_status: undefined });
  assert.equal(issue.outstanding_meters, 0);
  assert.equal(issue.return_status, 'FULLY_RETURNED');

  // Further return on fully returned issue must fail
  const extra = validateNeckDupattaReturnInput(
    { issueId: issue.id, sourceDestination: 'KHATLI', returnDate: '2026-12-30', meterQty: '1' },
    { issue }
  );
  assert.equal(extra.valid, false);
  assert.ok(extra.errors.meterQty.includes('already fully returned'));
  console.log('PASS 1: Partial returns 100 -> 60 (40) -> 25 (15) -> 15 (0) & over-return blocks verified');
}

// 2. Destination matching rules (never return through a different destination)
{
  const neckEmb = normalizeNeckDupattaIssueRow({
    id: 'i-ne', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
    fabric_type: 'Coral', material_type: 'NECK', destination: 'EMBROIDERY', issue_date: '2026-12-27', meter_qty: 50,
  });
  const neckKha = normalizeNeckDupattaIssueRow({
    id: 'i-nk', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
    fabric_type: 'Coral', material_type: 'NECK', destination: 'KHATLI', issue_date: '2026-12-27', meter_qty: 50,
  });
  const dupEmb = normalizeNeckDupattaIssueRow({
    id: 'i-de', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
    fabric_type: 'Coral', material_type: 'DUPATTA', destination: 'EMBROIDERY', issue_date: '2026-12-27', meter_qty: 50,
  });

  assert.equal(validateNeckDupattaReturnInput({ issueId: 'i-ne', sourceDestination: 'KHATLI', returnDate: '2026-12-28', meterQty: 10 }, { issue: neckEmb }).valid, false);
  assert.equal(validateNeckDupattaReturnInput({ issueId: 'i-nk', sourceDestination: 'EMBROIDERY', returnDate: '2026-12-28', meterQty: 10 }, { issue: neckKha }).valid, false);
  assert.equal(validateNeckDupattaReturnInput({ issueId: 'i-de', sourceDestination: 'KHATLI', returnDate: '2026-12-28', meterQty: 10 }, { issue: dupEmb }).valid, false);
  assert.equal(validateNeckDupattaReturnInput({ issueId: 'i-de', sourceDestination: 'EMBROIDERY', returnDate: '2026-12-28', meterQty: 10 }, { issue: dupEmb }).valid, true);
  console.log('PASS 2: Cross-destination return attempts strictly rejected');
}

// 3. Filtering Pending Returns & Return History by Program, Color, Material, Destination
{
  const issues = [
    normalizeNeckDupattaIssueRow({ id: '1', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red', fabric_type: 'Coral', material_type: 'NECK', destination: 'KHATLI', meter_qty: 100, total_returned_meters: 100 }),
    normalizeNeckDupattaIssueRow({ id: '2', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red', fabric_type: 'Coral', material_type: 'NECK', destination: 'EMBROIDERY', meter_qty: 50, total_returned_meters: 20 }),
    normalizeNeckDupattaIssueRow({ id: '3', program_id: 'p2', program_code: '2005-2', program_color_id: 'c2', color_name: 'Blue', fabric_type: 'Mal Chanderi', material_type: 'DUPATTA', destination: 'EMBROIDERY', meter_qty: 40, total_returned_meters: 0 }),
  ];

  assert.equal(filterPendingReturns(issues).length, 2);
  assert.equal(filterPendingReturns(issues, { materialType: 'DUPATTA' }).length, 1);
  assert.equal(filterPendingReturns(issues, { searchProgram: '2005-2', color: 'blue' }).length, 1);
  assert.equal(filterNeckDupattaIssues(issues, { destination: 'KHATLI' }).length, 1);

  const rets = [
    { id: 'r1', program_code: '2005', color_name: 'Red', fabric_type: 'Coral', material_type: 'NECK', source_destination: 'KHATLI', meter_qty: 60 },
    { id: 'r2', program_code: '2005', color_name: 'Red', fabric_type: 'Coral', material_type: 'NECK', source_destination: 'EMBROIDERY', meter_qty: 20 },
  ];
  assert.equal(filterNeckDupattaReturns(rets, { destination: 'KHATLI' }).length, 1);
  assert.equal(getReturnHistorySummary(rets).totalReturnedMeters, 80);
  console.log('PASS 3: Pending return & return history filtering verified');
}

// 4. Service RPC delegation & idempotency key forwarding
{
  let captured = null;
  const issue = normalizeNeckDupattaIssueRow({
    id: 'iss-1', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
    fabric_type: 'Coral', material_type: 'DUPATTA', destination: 'EMBROIDERY', meter_qty: 80, total_returned_meters: 20,
  });

  const svc = createNeckDupattaService({
    client: {
      rpc: async (name, params) => {
        captured = { name, params };
        if (name === 'rpc_create_neck_dupatta_return') {
          return {
            data: {
              id: 'ret-1',
              issue_id: params.p_issue_id,
              program_id: 'p1',
              program_code: '2005',
              program_color_id: 'c1',
              color_name: 'Red',
              fabric_type: 'Coral',
              material_type: 'DUPATTA',
              source_destination: 'EMBROIDERY',
              source_location: 'EMBROIDERY_PENDING',
              destination_location: 'GODOWN',
              return_date: params.p_return_date,
              meter_qty: params.p_meter_qty,
              total_returned_meters: 50,
              outstanding_meters: 30,
              return_status: 'PARTIALLY_RETURNED',
            },
            error: null,
          };
        }
        return { data: [], error: null };
      },
    },
  });

  const res = await svc.createReturn(
    { issueId: 'iss-1', sourceDestination: 'EMBROIDERY', returnDate: '2026-12-28', meterQty: 30, remarks: 'Lot 1' },
    { issue, idempotencyKey: '33333333-3333-4333-8333-333333333333' }
  );
  assert.equal(res.success, true);
  assert.equal(captured.name, 'rpc_create_neck_dupatta_return');
  assert.equal(captured.params.p_idempotency_key, '33333333-3333-4333-8333-333333333333');
  assert.equal(res.data.destination_location, 'GODOWN');
  assert.equal(res.data.return_status, 'PARTIALLY_RETURNED');

  const listRes = await svc.listReturns({ materialType: 'DUPATTA', issueId: 'iss-1' });
  assert.equal(listRes.error, null);
  assert.equal(captured.name, 'rpc_list_neck_dupatta_returns');
  assert.equal(captured.params.p_material_type, 'DUPATTA');
  assert.equal(captured.params.p_issue_id, 'iss-1');
  console.log('PASS 4: Return service RPC delegation & idempotency verified');
}

// 5. Static SQL checks on Phase 3 Task 3 migration
{
  const sql = fs.readFileSync('supabase/migrations/20261227060000_phase3_neck_dupatta_returns.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('CREATE TABLE public.neck_dupatta_returns'));
  assert.ok(code.includes('REFERENCES public.neck_dupatta_issues (id)'));
  assert.ok(code.includes('REFERENCES public.program_colors (program_id, id)'));
  assert.ok(code.includes("material_type = 'DUPATTA' AND source_destination = 'EMBROIDERY'"));
  assert.ok(code.includes("source_destination = 'EMBROIDERY' AND source_location = 'EMBROIDERY_PENDING'::public.stock_location"));
  assert.ok(code.includes("source_destination = 'KHATLI' AND source_location = 'KHATLI_PENDING'::public.stock_location"));
  assert.ok(code.includes("destination_location = 'GODOWN'::public.stock_location"));
  assert.ok(code.includes('uq_neck_dupatta_returns_idempotency_key'));
  assert.ok(code.includes('trg_neck_dupatta_returns_immutable_row'));
  assert.ok(code.includes('trg_neck_dupatta_returns_immutable_truncate'));
  assert.ok(code.includes('FROM public.neck_dupatta_issues AS i'));
  assert.ok(code.includes('FOR UPDATE'));
  assert.ok(code.includes("'EMBROIDERY_TO_GODOWN'"));
  assert.ok(code.includes("'KHATLI_TO_GODOWN'"));
  assert.ok(code.includes("'RETURN'::public.audit_action"));
  assert.ok(code.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(code.includes('neck_dupatta_returns_select_admin_only'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(!/'GENERAL'::public\.stock_component/.test(code), 'Returns must never credit GENERAL stock');
  assert.ok(!/\broll_number\b/i.test(code), 'Must not include roll_number');
  assert.ok(!/sqlite/i.test(code), 'Must not reference SQLite');
  console.log('PASS 5: Return migration enforces row locking, component-only GODOWN credit, immutability & RLS');
}

console.log('\nALL 5/5 EMBROIDERY & KHATLI RETURN MANAGEMENT TESTS PASSED!\n');
