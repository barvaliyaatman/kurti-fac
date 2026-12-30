import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classifyNeckDupattaError,
  createNeckDupattaService,
  filterNeckDupattaIssues,
  getAllowedDestinations,
  getIssueHistorySummary,
  groupEligibleStockByDesign,
  normalizeNeckDupattaIssueRow,
  validateBatchIssueSelection,
  validateCombinedIssueSelection,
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

// 6. Design-wise grouping & multi-color batch issue validation (COMMON + INDIVIDUAL)
{
  const eligibleRows = [
    { program_id: 'p2005', program_code: '2005', party_name: 'Zeel', program_color_id: 'cRed', color_no: '1', color_name: 'Red', fabric_type: 'Roman', available_meters: 50, roll_count: 1 },
    { program_id: 'p2005', program_code: '2005', party_name: 'Zeel', program_color_id: 'cBlue', color_no: '2', color_name: 'Blue', fabric_type: 'Roman', available_meters: 80, roll_count: 2 },
    { program_id: 'p2005', program_code: '2005', party_name: 'Zeel', program_color_id: 'cGreen', color_no: '3', color_name: 'Green', fabric_type: 'Roman', available_meters: 15, roll_count: 1 },
    { program_id: 'p2006', program_code: '2006', party_name: 'Dev', program_color_id: 'cPink', color_no: '1', color_name: 'Pink', fabric_type: 'Coral', available_meters: 40, roll_count: 1 },
  ];
  const programColors = [
    { id: 'cRed', program_id: 'p2005', color_no: '1', color_name: 'Red' },
    { id: 'cBlue', program_id: 'p2005', color_no: '2', color_name: 'Blue' },
    { id: 'cGreen', program_id: 'p2005', color_no: '3', color_name: 'Green' },
    { id: 'cYellow', program_id: 'p2005', color_no: '4', color_name: 'Yellow' }, // Unavailable
    { id: 'cPink', program_id: 'p2006', color_no: '1', color_name: 'Pink' },
    { id: 'cEmpty', program_id: 'p2007', color_no: '1', color_name: 'White' }, // Design has NO stock
  ];
  const issues = [
    { program_id: 'p2005', program_color_id: 'cRed', material_type: 'NECK', meter_qty: 12 },
    { program_id: 'p2005', program_color_id: 'cRed', material_type: 'DUPATTA', meter_qty: 8 },
  ];

  const grouped = groupEligibleStockByDesign(eligibleRows, programColors, issues);
  assert.equal(grouped.length, 2, 'Only Designs with issueable stock appear');
  const d2005 = grouped[0];
  assert.equal(d2005.program_code, '2005');
  assert.equal(d2005.available_color_count, 3);
  assert.equal(d2005.unavailable_color_count, 1);
  assert.equal(d2005.total_available_meters, 145);
  assert.equal(d2005.total_neck_issued_meters, 12);
  assert.equal(d2005.total_dupatta_issued_meters, 8);
  assert.equal(d2005.colors.find((c) => c.program_color_id === 'cYellow').available, false);

  // COMMON mode: Red (50m) + Blue (80m) with 20m -> Red 20m, Blue 20m, total 40m
  const commonOk = validateBatchIssueSelection({
    design: d2005,
    selectedColorIds: ['cRed', 'cBlue'],
    quantityMode: 'COMMON',
    commonMeterQty: '20',
    materialType: 'NECK',
    destination: 'KHATLI',
    issueDate: '2026-12-30',
  });
  assert.equal(commonOk.valid, true);
  assert.equal(commonOk.items.length, 2);
  assert.equal(commonOk.totalMeters, 40);
  assert.deepEqual(commonOk.items.map((i) => i.payload.meterQty), [20, 20]);

  // COMMON mode over-stock check: Red (50m) + Green (15m) with 20m -> Green rejected
  const commonFail = validateBatchIssueSelection({
    design: d2005,
    selectedColorIds: ['cRed', 'cGreen'],
    quantityMode: 'COMMON',
    commonMeterQty: '20',
    materialType: 'NECK',
    destination: 'EMBROIDERY',
    issueDate: '2026-12-30',
  });
  assert.equal(commonFail.valid, false);
  assert.ok(commonFail.colorErrors.cGreen, 'Green must fail because 20 > 15');
  assert.equal(commonFail.colorErrors.cRed, undefined);

  // INDIVIDUAL mode: custom quantities per Color
  const indivOk = validateBatchIssueSelection({
    design: d2005,
    selectedColorIds: ['cRed', 'cGreen'],
    quantityMode: 'INDIVIDUAL',
    individualMeters: { cRed: '30', cGreen: '10.5' },
    materialType: 'DUPATTA',
    destination: 'KHATLI', // coerced cleanly to EMBROIDERY for Dupatta
    issueDate: '2026-12-30',
  });
  assert.equal(indivOk.valid, true);
  assert.equal(indivOk.totalMeters, 40.5);
  assert.equal(indivOk.items[0].payload.destination, 'EMBROIDERY');

  // Unavailable Color cannot be selected
  const unavailFail = validateBatchIssueSelection({
    design: d2005,
    selectedColorIds: ['cYellow'],
    quantityMode: 'COMMON',
    commonMeterQty: '5',
    materialType: 'NECK',
    destination: 'EMBROIDERY',
    issueDate: '2026-12-30',
  });
  assert.equal(unavailFail.valid, false);
  assert.ok(unavailFail.colorErrors.cYellow);
  console.log('PASS 6: Design-wise grouping, COMMON & INDIVIDUAL multi-color issue validation verified');
}

// 7. Combined Neck + Dupatta mode enforces per-Color combined balance (no double spend)
{
  const design = {
    program_id: 'p2005',
    program_code: '2005',
    party_name: 'Zeel',
    main_fabric_type: 'Roman',
    colors: [
      { program_color_id: 'cRed', color_no: '1', color_name: 'Red', fabric_type: 'Roman', available: true, available_meters: 50 },
      { program_color_id: 'cBlue', color_no: '2', color_name: 'Blue', fabric_type: 'Roman', available: true, available_meters: 80 },
      { program_color_id: 'cOff', color_no: '3', color_name: 'Grey', fabric_type: 'Roman', available: false, available_meters: 0 },
    ],
  };

  // Neck 20 + Dupatta 20 = 40 <= 50 (Red) and <= 80 (Blue) -> VALID (4 separate RPC payloads)
  const okBoth = validateCombinedIssueSelection({
    design,
    selectedColorIds: ['cRed', 'cBlue'],
    issueMode: 'BOTH',
    quantityMode: 'COMMON',
    commonNeckQty: '20',
    commonDupattaQty: '20',
    neckDestination: 'KHATLI',
    issueDate: '2026-12-30',
  });
  assert.equal(okBoth.valid, true);
  assert.equal(okBoth.items.length, 4);
  assert.equal(okBoth.neckTotalMeters, 40);
  assert.equal(okBoth.dupattaTotalMeters, 40);
  assert.equal(okBoth.totalMeters, 80);
  // Dupatta MUST always go to EMBROIDERY even when Neck goes to KHATLI
  const redNeck = okBoth.items.find((i) => i.color.program_color_id === 'cRed' && i.component === 'NECK');
  const redDup = okBoth.items.find((i) => i.color.program_color_id === 'cRed' && i.component === 'DUPATTA');
  assert.equal(redNeck.payload.destination, 'KHATLI');
  assert.equal(redDup.payload.destination, 'EMBROIDERY');

  // Neck 30 + Dupatta 30 = 60 > 50 (Red) -> BLOCKED (Blue is fine)
  const overBoth = validateCombinedIssueSelection({
    design,
    selectedColorIds: ['cRed', 'cBlue'],
    issueMode: 'BOTH',
    quantityMode: 'COMMON',
    commonNeckQty: '30',
    commonDupattaQty: '30',
    neckDestination: 'EMBROIDERY',
    issueDate: '2026-12-30',
  });
  assert.equal(overBoth.valid, false);
  assert.ok(overBoth.colorErrors.cRed.includes('60.00 m'));
  assert.equal(overBoth.colorErrors.cBlue, undefined);

  // INDIVIDUAL combined mode: Red 25N+20D=45, Blue 10N+15D=25 -> Total 70m
  const indivBoth = validateCombinedIssueSelection({
    design,
    selectedColorIds: ['cRed', 'cBlue'],
    issueMode: 'BOTH',
    quantityMode: 'INDIVIDUAL',
    individualNeckMeters: { cRed: '25', cBlue: '10' },
    individualDupattaMeters: { cRed: '20', cBlue: '15' },
    neckDestination: 'KHATLI',
    issueDate: '2026-12-30',
  });
  assert.equal(indivBoth.valid, true);
  assert.equal(indivBoth.neckTotalMeters, 35);
  assert.equal(indivBoth.dupattaTotalMeters, 35);
  assert.equal(indivBoth.totalMeters, 70);
  assert.equal(indivBoth.perColor[0].remainingMeters, 5);
  console.log('PASS 7: Combined Neck + Dupatta mode prevents double-spending & enforces Embroidery for Dupatta');
}

console.log('\nALL 7/7 NECK & DUPATTA ISSUE MANAGEMENT TESTS PASSED!\n');
