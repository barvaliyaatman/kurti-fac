import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getGodownSummary,
  normalizeGodownStockRow,
} from '../src/services/godownService.js';
import {
  classifyProductionIssueError,
  createProductionIssueService,
  filterProductionIssues,
  getProductionIssueSummary,
  validateCombinedProductionIssueInput,
  validateDupattaPcsReceiptInput,
} from '../src/services/productionIssueService.js';

console.log('Running Phase 3 Task 5 — Dupatta PCS & Combined Production Issue tests...\n');

// 1. Dupatta PCS receipt validation (DUPATTA + EMBROIDERY only, whole PCS > 0)
{
  const dupEmb = { id: 'd1', material_type: 'DUPATTA', destination: 'EMBROIDERY' };
  const neckEmb = { id: 'n1', material_type: 'NECK', destination: 'EMBROIDERY' };

  const ok = validateDupattaPcsReceiptInput(
    { issueId: 'd1', receiptDate: '2026-12-27', pcsQty: '100' },
    { issue: dupEmb }
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.pcsQty, 100);

  assert.equal(validateDupattaPcsReceiptInput({ issueId: 'n1', receiptDate: '2026-12-27', pcsQty: '50' }, { issue: neckEmb }).valid, false);
  for (const bad of ['', '0', '-10', '5.5', 'abc']) {
    assert.equal(validateDupattaPcsReceiptInput({ issueId: 'd1', receiptDate: '2026-12-27', pcsQty: bad }, { issue: dupEmb }).valid, false);
  }
  console.log('PASS 1: Dupatta PCS receipt enforces Embroidery Dupatta & positive whole PCS');
}

// 2. Godown exposes separate neck_pcs AND dupatta_pcs independently of meters
{
  const row = normalizeGodownStockRow({
    program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red',
    fabric_type: 'Coral', general_meters: 100, neck_meters: 0, dupatta_meters: 0,
    available_meters: 100, neck_pcs: 102, dupatta_pcs: 95,
  });
  assert.equal(row.neck_pcs, 102);
  assert.equal(row.dupatta_pcs, 95);
  assert.equal(getGodownSummary([row]).totalDupattaPcs, 95);
  console.log('PASS 2: Godown tracks neck_pcs (102) and dupatta_pcs (95) separately from meters');
}

// 3. Combined Production Issue requires BOTH Neck PCS > 0 AND Dupatta PCS > 0 within stock
{
  const base = {
    programId: 'p1',
    programColorId: 'c1',
    neckFabricType: 'Coral',
    dupattaFabricType: 'Mal Chanderi',
    neckPcs: '90',
    dupattaPcs: '90',
    issueDate: '2026-12-27',
    remarks: 'Lot A',
  };

  assert.equal(validateCombinedProductionIssueInput(base, { availableNeckPcs: 102, availableDupattaPcs: 95 }).valid, true);
  assert.equal(validateCombinedProductionIssueInput({ ...base, neckPcs: '0' }, { availableNeckPcs: 102, availableDupattaPcs: 95 }).valid, false);
  assert.equal(validateCombinedProductionIssueInput({ ...base, dupattaPcs: '0' }, { availableNeckPcs: 102, availableDupattaPcs: 95 }).valid, false);
  assert.equal(validateCombinedProductionIssueInput({ ...base, neckPcs: '103' }, { availableNeckPcs: 102, availableDupattaPcs: 95 }).valid, false);
  assert.equal(validateCombinedProductionIssueInput({ ...base, dupattaPcs: '96' }, { availableNeckPcs: 102, availableDupattaPcs: 95 }).valid, false);
  assert.equal(validateCombinedProductionIssueInput(base, { availableNeckPcs: 0, availableDupattaPcs: 95 }).valid, false);
  assert.equal(validateCombinedProductionIssueInput(base, { availableNeckPcs: 102, availableDupattaPcs: 0 }).valid, false);
  console.log('PASS 3: Combined issue blocks single-component issues & over-issuing');
}

// 4. Filtering, summaries, RPC delegation & error classification
{
  const rows = [
    { id: '1', program_code: '2005', color_name: 'Red', neck_pcs: 90, dupatta_pcs: 88 },
    { id: '2', program_code: '2005-2', color_name: 'Blue', neck_pcs: 50, dupatta_pcs: 50 },
  ];
  assert.equal(filterProductionIssues(rows, { searchProgram: '2005-2' }).length, 1);
  assert.equal(filterProductionIssues(rows, { color: 'red' }).length, 1);
  assert.deepEqual(getProductionIssueSummary(rows), {
    count: 2,
    totalNeckPcs: 140,
    totalDupattaPcs: 138,
  });

  const calls = [];
  const svc = createProductionIssueService({
    client: {
      rpc: async (name, params) => {
        calls.push({ name, params });
        return { data: { id: 'ok', neck_pcs: 90, dupatta_pcs: 88, pcs_qty: 95 }, error: null };
      },
    },
  });

  const r1 = await svc.recordDupattaPcsReceipt(
    { issueId: 'd1', receiptDate: '2026-12-27', pcsQty: 95 },
    { issue: { material_type: 'DUPATTA', destination: 'EMBROIDERY' }, idempotencyKey: 'dup-k' }
  );
  assert.equal(r1.success, true);
  assert.equal(calls[0].name, 'rpc_record_dupatta_pcs_receipt');

  const r2 = await svc.createProductionIssue(
    {
      programId: 'p1', programColorId: 'c1',
      neckFabricType: 'Coral', dupattaFabricType: 'Mal Chanderi',
      neckPcs: 90, dupattaPcs: 88, issueDate: '2026-12-27',
    },
    { availableNeckPcs: 102, availableDupattaPcs: 95, idempotencyKey: 'pi-k' }
  );
  assert.equal(r2.success, true);
  assert.equal(r2.data.destination_location, 'CUTTING');
  assert.equal(r2.data.source_location, 'GODOWN');
  assert.equal(calls[1].name, 'rpc_create_production_issue');
  assert.equal(calls[1].params.p_neck_fabric_type, 'Coral');
  assert.equal(calls[1].params.p_dupatta_fabric_type, 'Mal Chanderi');

  assert.equal(classifyProductionIssueError({ code: 'PGRST202', message: 'Could not find the function' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyProductionIssueError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  console.log('PASS 4: Service RPC delegation, summaries & error classification verified');
}

// 5. Static SQL checks on Phase 3 Task 5 migration
{
  const sql = fs.readFileSync('supabase/migrations/20261227064500_phase3_production_issue.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('CREATE TABLE public.dupatta_pcs_receipts'));
  assert.ok(code.includes('CREATE TABLE public.production_issues'));
  assert.ok(code.includes('neck_transaction_id <> dupatta_transaction_id'));
  assert.ok(code.includes('CHECK (neck_pcs > 0)'));
  assert.ok(code.includes('CHECK (dupatta_pcs > 0)'));
  assert.ok(code.includes("'EMBROIDERY_DUPATTA_PCS_RECEIPT'"));
  assert.ok(code.includes("'GODOWN_TO_CUTTING_NECK'"));
  assert.ok(code.includes("'GODOWN_TO_CUTTING_DUPATTA'"));
  assert.ok(code.includes("destination_location = 'CUTTING'::public.stock_location"));
  assert.ok(!/GODOWN_TO_PRODUCTION/i.test(code), 'Must not route Production Issue through PRODUCTION');
  assert.ok(!/'PRODUCTION'::public\.stock_location/i.test(code), 'No Production Issue stock may enter PRODUCTION location');
  assert.ok(code.includes('ORDER BY sb.id'));
  assert.ok(code.includes('FOR UPDATE'));
  assert.ok(code.includes('dupatta_pcs'));
  assert.ok(code.includes('app_private.is_authenticated_active()'));
  assert.ok(code.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(!/EMBROIDERY_TO_PRODUCTION/i.test(code), 'Must not allow direct Embroidery -> Cutting');
  assert.ok(!/HANDWORK_TO_PRODUCTION/i.test(code), 'Must not allow direct Handwork -> Cutting');
  assert.ok(!/sqlite/i.test(code), 'Must not reference SQLite');
  console.log('PASS 5: Migration enforces atomic dual-transfer, deadlock-safe locking, RLS & security');
}

console.log('\nALL 5/5 DUPATTA PCS & COMBINED PRODUCTION ISSUE TESTS PASSED!\n');
