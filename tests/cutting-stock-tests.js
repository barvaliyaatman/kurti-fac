import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classifyCuttingStockError,
  createCuttingStockService,
  filterCuttingIssueHistory,
  filterCuttingStockGroups,
  getCuttingStockSummary,
  groupCuttingStockByProgram,
  normalizeCuttingStockRow,
} from '../src/services/cuttingStockService.js';

console.log('Running Phase 3 Task 7 — Cutting Stock Read-Only View tests...\n');

// 1. Design-wise grouping keeps Programs strictly separate & Neck/Dupatta PCS separate
{
  const raw = [
    normalizeCuttingStockRow({ program_id: 'p1', program_code: '2005', party_name: 'Party A', program_color_id: 'c1', color_no: '101', color_name: 'Red', neck_pcs: 90, dupatta_pcs: 88 }),
    normalizeCuttingStockRow({ program_id: 'p1', program_code: '2005', party_name: 'Party A', program_color_id: 'c2', color_no: '102', color_name: 'Blue', neck_pcs: 40, dupatta_pcs: 0 }),
    normalizeCuttingStockRow({ program_id: 'p2', program_code: '2005-2', party_name: 'Party B', program_color_id: 'c3', color_no: '201', color_name: 'Red', neck_pcs: 50, dupatta_pcs: 50 }),
  ];

  const groups = groupCuttingStockByProgram(raw);
  assert.equal(groups.length, 2, '2005 and 2005-2 must remain separate groups');
  assert.equal(groups[0].program_code, '2005');
  assert.equal(groups[0].color_count, 2);
  assert.equal(groups[0].total_neck_pcs, 130);
  assert.equal(groups[0].total_dupatta_pcs, 88);
  assert.equal(groups[1].program_code, '2005-2');
  assert.equal(groups[1].total_neck_pcs, 50);
  assert.equal(groups[1].total_dupatta_pcs, 50);
  assert.equal('total_pcs' in groups[0], false, 'Must not combine Neck and Dupatta into one total');
  console.log('PASS 1: Design-wise grouping keeps 2005 vs 2005-2 & Neck vs Dupatta PCS strictly separate');
}

// 2. Exact Design search, Color filtering & Zero-stock display
{
  const groups = groupCuttingStockByProgram([
    normalizeCuttingStockRow({ program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_no: '101', color_name: 'Red', neck_pcs: 90, dupatta_pcs: 0 }),
    normalizeCuttingStockRow({ program_id: 'p1', program_code: '2005', program_color_id: 'c2', color_no: '102', color_name: 'Green', neck_pcs: 0, dupatta_pcs: 45 }),
    normalizeCuttingStockRow({ program_id: 'p2', program_code: '2005-2', program_color_id: 'c3', color_name: 'Red', neck_pcs: 50, dupatta_pcs: 50 }),
  ]);

  const exact2005 = filterCuttingStockGroups(groups, { exactProgramCode: '2005' });
  assert.equal(exact2005.length, 1, 'Exact search for 2005 must NOT include 2005-2');
  assert.equal(exact2005[0].total_neck_pcs, 90);
  assert.equal(exact2005[0].total_dupatta_pcs, 45);

  const colorRed = filterCuttingStockGroups(groups, { color: 'red' });
  assert.equal(colorRed.length, 2);
  assert.equal(colorRed[0].colors[0].dupatta_pcs, 0, 'Zero Dupatta PCS must display cleanly as 0');

  const noMatch = filterCuttingStockGroups(groups, { exactProgramCode: '9999' });
  assert.equal(noMatch.length, 0);
  assert.deepEqual(getCuttingStockSummary(noMatch), {
    programCount: 0,
    colorRowCount: 0,
    totalNeckPcs: 0,
    totalDupattaPcs: 0,
  });

  const hist = filterCuttingIssueHistory(
    [
      { program_code: '2005', color_name: 'Red', neck_pcs: 90, dupatta_pcs: 88 },
      { program_code: '2005-2', color_name: 'Red', neck_pcs: 50, dupatta_pcs: 50 },
    ],
    { exactProgramCode: '2005', color: 'red' }
  );
  assert.equal(hist.length, 1);
  console.log('PASS 2: Exact Design search, Color filter & zero-stock display verified');
}

// 3. Service is strictly READ-ONLY (zero mutation methods exposed)
{
  let calledRpc = null;
  const svc = createCuttingStockService({
    client: {
      rpc: async (name) => {
        calledRpc = name;
        return {
          data: [
            { program_id: 'p1', program_code: '2005', program_color_id: 'c1', color_name: 'Red', neck_pcs: 90, dupatta_pcs: 88 },
          ],
          error: null,
        };
      },
    },
  });
  assert.deepEqual(Object.keys(svc), ['listCuttingStock'], 'Cutting stock service must have ZERO mutation methods');
  const res = await svc.listCuttingStock();
  assert.equal(calledRpc, 'rpc_list_cutting_stock');
  assert.equal(res.error, null);
  assert.equal(res.data[0].neck_pcs, 90);
  assert.equal(res.data[0].dupatta_pcs, 88);

  assert.equal(classifyCuttingStockError({ code: 'PGRST202', message: 'Could not find the function' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyCuttingStockError({ code: '42501', message: 'permission denied' }).code, 'PERMISSION_DENIED');
  console.log('PASS 3: Service is strictly read-only & delegates to rpc_list_cutting_stock');
}

// 4. Static SQL & UI checks: canonical stock_balances at CUTTING, no mutation controls
{
  const sql = fs.readFileSync('supabase/migrations/20261227070000_phase3_cutting_stock_view.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('FROM public.stock_balances AS sb'));
  assert.ok(code.includes("sb.location = 'CUTTING'::public.stock_location"));
  assert.ok(code.includes('app_private.is_authenticated_active()'));
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(code.includes('STABLE'));
  assert.ok(!/\bINSERT\s+INTO\b|\bUPDATE\s+public\.|\bDELETE\s+FROM\b/i.test(code), 'Must be strictly read-only');
  assert.ok(!/sqlite/i.test(code), 'Must not reference SQLite');

  const ui = fs.readFileSync('src/features/cutting/CuttingStockScreen.jsx', 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.ok(!/createProductionIssue|recordNeckPcs|recordDupattaPcs|allocateMaterial|delete/i.test(ui), 'UI must have ZERO mutation actions');
  console.log('PASS 4: Migration & UI enforce read-only CUTTING balances with zero mutation actions');
}

console.log('\nALL 4/4 CUTTING STOCK VIEW TESTS PASSED!\n');
