import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classifyNeckDupattaError,
  createNeckDupattaService,
  filterNeckDupattaIssues,
  getAllowedDestinations,
  getIssueHistorySummary,
  normalizeNeckDupattaIssueRow,
  validateNeckDupattaIssueInput,
} from '../src/services/neckDupattaService.js';

console.log('Running Phase 3 Task 1 — Neck & Dupatta Issue Management tests...\n');

// 1. Destination business rules (Dupatta -> Embroidery only; Neck -> Embroidery or Khatli)
{
  assert.deepEqual(getAllowedDestinations('DUPATTA'), ['EMBROIDERY']);
  assert.deepEqual(getAllowedDestinations('dupatta'), ['EMBROIDERY']);
  assert.deepEqual(getAllowedDestinations('NECK'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('neck'), ['EMBROIDERY', 'KHATLI']);
  assert.deepEqual(getAllowedDestinations('OTHER'), []);
  console.log('PASS 1: Destination rules enforce Dupatta->Embroidery only and Neck->Embroidery/Khatli');
}

// 2. Input validation (sufficient stock, negative/over-issue rejection, Dupatta->Khatli blocked)
{
  const base = {
    programId: 'prog-2005',
    programColorId: 'col-red',
    fabricType: 'Coral',
    materialType: 'DUPATTA',
    destination: 'EMBROIDERY',
    issueDate: '2026-12-27',
    meterQty: '25.5',
    remarks: 'Vendor A',
  };

  const validDup = validateNeckDupattaIssueInput(base, { availableMeters: 100 });
  assert.equal(validDup.valid, true);
  assert.equal(validDup.sanitized.materialType, 'DUPATTA');
  assert.equal(validDup.sanitized.destination, 'EMBROIDERY');
  assert.equal(validDup.sanitized.meterQty, 25.5);

  const badDupKhatli = validateNeckDupattaIssueInput(
    { ...base, destination: 'KHATLI' },
    { availableMeters: 100 }
  );
  assert.equal(badDupKhatli.valid, false);
  assert.ok(badDupKhatli.errors.destination.includes('Embroidery'));

  const validNeckKhatli = validateNeckDupattaIssueInput(
    { ...base, materialType: 'NECK', destination: 'KHATLI' },
    { availableMeters: 100 }
  );
  assert.equal(validNeckKhatli.valid, true);
  assert.equal(validNeckKhatli.sanitized.destination, 'KHATLI');

  const validNeckEmb = validateNeckDupattaIssueInput(
    { ...base, materialType: 'NECK', destination: 'EMBROIDERY' },
    { availableMeters: 100 }
  );
  assert.equal(validNeckEmb.valid, true);

  for (const badQty of ['', '0', '-5', 'abc']) {
    const r = validateNeckDupattaIssueInput({ ...base, meterQty: badQty }, { availableMeters: 100 });
    assert.equal(r.valid, false, `Expected meterQty="${badQty}" to fail`);
  }

  const overStock = validateNeckDupattaIssueInput({ ...base, meterQty: '100.01' }, { availableMeters: 100 });
  assert.equal(overStock.valid, false);
  assert.ok(overStock.errors.meterQty.includes('Insufficient DUPATTA stock in Godown'));

  const zeroStock = validateNeckDupattaIssueInput({ ...base, meterQty: '1' }, { availableMeters: 0 });
  assert.equal(zeroStock.valid, false);
  assert.ok(zeroStock.errors.meterQty.includes('No DUPATTA stock is available in Godown'));

  const missingFabric = validateNeckDupattaIssueInput({ ...base, fabricType: '' }, { availableMeters: 100 });
  assert.equal(missingFabric.valid, false);
  assert.ok(missingFabric.errors.fabricType);
  console.log('PASS 2: Validation blocks Dupatta->Khatli, zero/negative, over-stock & missing fabric bucket');
}

// 3. Separate Neck & Dupatta history filtering and summary metrics
{
  const rows = [
    normalizeNeckDupattaIssueRow({
      id: 'i-1', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
      fabric_type: 'Coral', material_type: 'NECK', destination: 'EMBROIDERY', issue_date: '2026-12-27', meter_qty: 12.5,
    }),
    normalizeNeckDupattaIssueRow({
      id: 'i-2', program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
      fabric_type: 'Coral', material_type: 'NECK', destination: 'KHATLI', issue_date: '2026-12-27', meter_qty: 8.25,
    }),
    normalizeNeckDupattaIssueRow({
      id: 'i-3', program_id: 'p2', program_code: '2005-2', program_color_id: 'c2', color_name: 'Blue',
      fabric_type: 'Mal Chanderi', material_type: 'DUPATTA', destination: 'EMBROIDERY', issue_date: '2026-12-27', meter_qty: 30,
    }),
  ];

  const neckRows = filterNeckDupattaIssues(rows, { materialType: 'NECK' });
  const dupRows = filterNeckDupattaIssues(rows, { materialType: 'DUPATTA' });
  assert.equal(neckRows.length, 2);
  assert.equal(dupRows.length, 1);
  assert.equal(getIssueHistorySummary(neckRows).totalMeters, 20.75);
  assert.equal(getIssueHistorySummary(neckRows).embroideryCount, 1);
  assert.equal(getIssueHistorySummary(neckRows).khatliCount, 1);
  assert.equal(getIssueHistorySummary(dupRows).totalMeters, 30);
  assert.equal(filterNeckDupattaIssues(neckRows, { search: 'khatli' }).length, 1);
  console.log('PASS 3: Separate Neck & Dupatta history filtering and summaries verified');
}

// 4. Service RPC delegation, idempotency key forwarding & error classification
{
  let captured = null;
  const svc = createNeckDupattaService({
    client: {
      rpc: async (name, params) => {
        captured = { name, params };
        if (name === 'rpc_create_neck_dupatta_issue') {
          return {
            data: {
              id: 'iss-1',
              program_id: params.p_program_id,
              program_code: '2005',
              program_color_id: params.p_program_color_id,
              color_name: 'Red',
              fabric_type: params.p_fabric_type,
              material_type: params.p_material_type,
              destination: params.p_destination,
              source_location: 'GODOWN',
              destination_location: params.p_destination === 'KHATLI' ? 'KHATLI_PENDING' : 'EMBROIDERY_PENDING',
              issue_date: params.p_issue_date,
              meter_qty: params.p_meter_qty,
              remarks: params.p_remarks,
            },
            error: null,
          };
        }
        if (name === 'rpc_list_neck_dupatta_issues') {
          return { data: [], error: null };
        }
        return { data: null, error: null };
      },
    },
  });

  const createRes = await svc.createIssue(
    {
      programId: 'p-1',
      programColorId: 'c-1',
      fabricType: 'Coral',
      materialType: 'NECK',
      destination: 'KHATLI',
      issueDate: '2026-12-27',
      meterQty: 15,
      remarks: 'Urgent',
    },
    { availableMeters: 50, idempotencyKey: '11111111-1111-4111-8111-111111111111' }
  );
  assert.equal(createRes.success, true);
  assert.equal(captured.name, 'rpc_create_neck_dupatta_issue');
  assert.equal(captured.params.p_idempotency_key, '11111111-1111-4111-8111-111111111111');
  assert.equal(createRes.data.destination_location, 'KHATLI_PENDING');

  const blockedRes = await svc.createIssue(
    {
      programId: 'p-1',
      programColorId: 'c-1',
      fabricType: 'Coral',
      materialType: 'DUPATTA',
      destination: 'KHATLI',
      issueDate: '2026-12-27',
      meterQty: 15,
    },
    { availableMeters: 50 }
  );
  assert.equal(blockedRes.success, false);
  assert.ok(blockedRes.fieldErrors.destination);

  const listRes = await svc.listIssues({ materialType: 'DUPATTA' });
  assert.equal(listRes.error, null);
  assert.equal(captured.name, 'rpc_list_neck_dupatta_issues');
  assert.equal(captured.params.p_material_type, 'DUPATTA');

  assert.equal(classifyNeckDupattaError({ code: 'PGRST202', message: 'Could not find the function' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyNeckDupattaError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyNeckDupattaError({ code: '23505', message: 'duplicate' }).code, 'DUPLICATE_ISSUE');
  assert.equal(classifyNeckDupattaError({ name: 'TypeError', message: 'Failed to fetch' }).code, 'NETWORK_ERROR');
  console.log('PASS 4: Service RPC delegation, idempotency key forwarding & error classification verified');
}

// 5. Static security & integrity checks on Phase 3 local draft migration SQL
{
  const sql = fs.readFileSync('supabase/migrations/20261227051500_phase3_neck_dupatta_issues.sql', 'utf8');
  const sqlCode = sql.replace(/--.*$/gm, '');
  assert.ok(sqlCode.includes('CREATE TABLE public.neck_dupatta_issues'));
  assert.ok(sqlCode.includes('REFERENCES public.program_colors (program_id, id)'));
  assert.ok(sqlCode.includes("material_type = 'DUPATTA' AND destination = 'EMBROIDERY'"));
  assert.ok(sqlCode.includes("material_type = 'NECK' AND destination IN ('EMBROIDERY', 'KHATLI')"));
  assert.ok(sqlCode.includes('uq_neck_dupatta_issues_idempotency_key'));
  assert.ok(sqlCode.includes('trg_neck_dupatta_issues_immutable_row'));
  assert.ok(sqlCode.includes('trg_neck_dupatta_issues_immutable_truncate'));
  assert.ok(sqlCode.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(sqlCode.includes('neck_dupatta_issues_select_admin_only'));
  assert.ok(sqlCode.includes('app_private.is_active_admin()'));
  assert.ok(sqlCode.includes('app_private.is_active_owner()'));
  assert.ok(sqlCode.includes("SET search_path = ''"));
  assert.ok(sqlCode.includes('FOR UPDATE'));
  assert.ok(sqlCode.includes("'GODOWN_TO_EMBROIDERY'"));
  assert.ok(sqlCode.includes("'GODOWN_TO_KHATLI'"));
  assert.ok(!/\broll_number\b/i.test(sqlCode), 'Must not introduce roll_number column');
  assert.ok(!/CREATE TABLE public\.neck_dupatta_balances/i.test(sqlCode), 'Must not create separate stock balance table');
  assert.ok(!/ALTER TABLE public\.stock_balances/i.test(sqlCode), 'Must not silently alter canonical stock_balances schema');
  assert.ok(!/sqlite/i.test(sqlCode), 'Must not reference SQLite');
  console.log('PASS 5: Migration SQL enforces F-01 FK, Dupatta rule, immutability, RLS, empty search_path & canonical ledger');
}

console.log('\nALL 5/5 NECK & DUPATTA ISSUE MANAGEMENT TESTS PASSED!\n');
