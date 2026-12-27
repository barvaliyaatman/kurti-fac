import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDesignDetailColorHierarchy,
  buildDesignListSummaries,
  classifyProgramError,
  createProgramService,
  filterPrograms,
  normalizeProgramCodeKey,
  validateProgramInput,
} from '../src/services/programService.js';

console.log('Running Phase 2 Task 2 — Supabase Program Management tests...\n');

// 1. Normalization & strict separation (2005, 2005-2, 2005-3 never merge)
{
  assert.equal(normalizeProgramCodeKey('  2005  '), '2005');
  assert.equal(normalizeProgramCodeKey('2005-2'), '2005-2');
  assert.notEqual(normalizeProgramCodeKey('2005'), normalizeProgramCodeKey('2005-2'));
  assert.notEqual(normalizeProgramCodeKey('2005-2'), normalizeProgramCodeKey('2005-3'));

  const programs = [
    { id: 'p1', program_code: '2005', party_name: 'Alpha', program_date: '2026-12-20', status: 'ACTIVE' },
    { id: 'p2', program_code: '2005-2', party_name: 'Beta', program_date: '2026-12-21', status: 'ACTIVE' },
    { id: 'p3', program_code: '2005-3', party_name: 'Alpha', program_date: '2026-12-22', status: 'CLOSED' },
  ];

  // Exact search for 2005 must return ONLY 2005 (never 2005-2 or 2005-3)
  const exact2005 = filterPrograms(programs, { exactProgramCode: ' 2005 ' });
  assert.equal(exact2005.length, 1);
  assert.equal(exact2005[0].id, 'p1');

  assert.equal(filterPrograms(programs, { exactProgramCode: '2005-2' }).length, 1);
  assert.equal(filterPrograms(programs, { partyName: 'alpha' }).length, 2);
  assert.equal(filterPrograms(programs, { status: 'CLOSED' }).length, 1);
  assert.equal(filterPrograms(programs, { status: 'ACTIVE' }).length, 2);
  console.log('PASS 1: Exact Program Number matching keeps 2005, 2005-2, 2005-3 strictly separate');
}

// 2. Validation: only Program Number mandatory; normalized duplicate rejected
{
  const existing = [{ id: 'p1', program_code: '2005' }];

  const minValid = validateProgramInput({ programCode: '2005-2' }, { existingPrograms: existing });
  assert.equal(minValid.valid, true);
  assert.equal(minValid.sanitized.partyName, null);
  assert.equal(minValid.sanitized.notes, null);

  const dup = validateProgramInput({ programCode: '  2005 ' }, { existingPrograms: existing });
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.programCode);

  const selfUpdate = validateProgramInput(
    { programCode: '2005', partyName: 'Updated Party' },
    { existingPrograms: existing, excludeProgramId: 'p1' }
  );
  assert.equal(selfUpdate.valid, true);

  assert.equal(validateProgramInput({ programCode: '' }).valid, false);
  assert.equal(validateProgramInput({ programCode: '2005', programDate: 'bad-date' }).valid, false);
  assert.equal(validateProgramInput({ programCode: '2005', status: 'INVALID' }).valid, false);
  console.log('PASS 2: Validation enforces unique Program Number with no extra mandatory fields');
}

// 3. Service RPC calls (createProgram / updateProgram / duplicate error mapping)
{
  const rpcCalls = [];
  const mockClient = {
    rpc: async (name, params) => {
      rpcCalls.push({ name, params });
      if (name === 'rpc_create_program_quick') {
        if (params.p_program_code === 'DUP-1') {
          return { data: null, error: { code: '23505', message: 'duplicate key value' } };
        }
        return {
          data: {
            id: 'p-new',
            program_code: params.p_program_code,
            base_design_no: params.p_base_design_no,
            party_name: params.p_party_name,
            program_date: params.p_program_date,
            notes: params.p_notes,
            status: 'ACTIVE',
          },
          error: null,
        };
      }
      if (name === 'rpc_update_program') {
        return {
          data: {
            id: params.p_program_id,
            program_code: params.p_program_code,
            party_name: params.p_party_name,
            program_date: params.p_program_date,
            notes: params.p_notes,
            status: params.p_status,
          },
          error: null,
        };
      }
      return { data: null, error: { message: 'unknown rpc' } };
    },
  };

  const svc = createProgramService({ client: mockClient });
  const created = await svc.createProgram({ programCode: '2005-2', partyName: 'Party B', notes: 'Urgent' });
  assert.equal(created.success, true);
  assert.equal(created.data.program_code, '2005-2');
  assert.equal(rpcCalls[0].name, 'rpc_create_program_quick');

  const dup = await svc.createProgram({ programCode: 'DUP-1' });
  assert.equal(dup.success, false);
  assert.ok(dup.fieldErrors.programCode);

  const updated = await svc.updateProgram('p-new', {
    programCode: '2005-2',
    partyName: 'Party B Updated',
    status: 'CLOSED',
    notes: 'Completed entry',
  });
  assert.equal(updated.success, true);
  assert.equal(updated.data.status, 'CLOSED');
  assert.equal(rpcCalls[2].name, 'rpc_update_program');

  assert.equal(classifyProgramError({ code: 'PGRST202', message: 'Could not find the function rpc_update_program' }).code, 'MIGRATION_PENDING');
  assert.equal(classifyProgramError({ code: 'PGRST205', message: "Could not find the table 'public.programs' in the schema cache" }).code, 'MIGRATION_PENDING');
  assert.equal(classifyProgramError({ code: 'PGRST202', message: 'Could not find the function public.rpc_create_design_program in the schema cache' }).code, 'DESIGN_FORM_MIGRATION_PENDING');
  assert.equal(classifyProgramError({ code: 'PGRST202', message: 'Could not find the function public.rpc_get_program_colors_with_sizes in the schema cache' }).code, 'DESIGN_FORM_MIGRATION_PENDING');
  assert.equal(classifyProgramError({ code: '42P01', message: 'relation "public.program_color_sizes" does not exist' }).code, 'DESIGN_FORM_MIGRATION_PENDING');
  assert.equal(classifyProgramError({ code: 'PGRST202', message: 'Could not find the function public.unrelated_rpc' }).code, 'PGRST202');
  assert.equal(classifyProgramError({ code: '42501', message: 'permission denied for table programs' }).code, 'PERMISSION_DENIED');
  assert.equal(classifyProgramError({ name: 'TypeError', message: 'Failed to fetch' }).code, 'NETWORK_ERROR');
  console.log('PASS 3: Program service RPC calls and error classification verified');
}

// 4. Static checks: no duplicate programs table, zero SQLite in active Program screens, secure RPC
{
  const sql = fs.readFileSync('supabase/migrations/20261226185000_phase2_program_management.sql', 'utf8');
  assert.ok(!/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.programs/i.test(sql), 'Must reuse existing public.programs table');
  assert.ok(sql.includes('rpc_update_program'));
  assert.ok(sql.includes('app_private.is_active_admin()'));
  assert.ok(sql.includes("SET search_path = ''"));
  assert.ok(sql.includes('FOR UPDATE'));
  assert.ok(sql.includes('public.audit_logs'));
  assert.ok(sql.includes('FROM PUBLIC, anon;'));

  for (const file of [
    'src/services/programService.js',
    'src/features/programs/ProgramList.jsx',
    'src/features/programs/ProgramForm.jsx',
    'src/features/programs/ProgramDetail.jsx',
  ]) {
    const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.ok(!/services\/api|sqlite/i.test(code), `${file} must not depend on legacy SQLite API`);
  }
  console.log('PASS 4: Migration reuses public.programs safely; active Program screens have zero SQLite dependency');
}

// 5. Safe Design soft-delete & Recycle Bin restore (protects linked stock & immutable ledger)
{
  const rbCalls = [];
  const rbSvc = createProgramService({
    client: {
      rpc: async (name, params) => {
        rbCalls.push({ name, params });
        if (name === 'rpc_soft_delete_program' && params.p_program_id === 'p-linked') {
          return {
            data: null,
            error: {
              code: '23503',
              message: 'Cannot delete Design "2005" because it has linked historical/active records: 2 fabric receipt(s), 4 stock ledger movement(s).',
            },
          };
        }
        if (name === 'rpc_soft_delete_program') {
          return { data: { id: params.p_program_id, program_code: '2099', status: 'ACTIVE' }, error: null };
        }
        if (name === 'rpc_list_deleted_programs') {
          return { data: [{ id: 'p-mistake', program_code: '2099', delete_reason: 'Typo' }], error: null };
        }
        if (name === 'rpc_restore_program') {
          return { data: { id: params.p_program_id, program_code: '2099', status: 'ACTIVE' }, error: null };
        }
        return { data: null, error: null };
      },
    },
  });

  const blocked = await rbSvc.softDeleteProgram('p-linked');
  assert.equal(blocked.success, false);
  assert.equal(blocked.code, 'DELETE_BLOCKED');
  assert.ok(blocked.error.includes('fabric receipt'));

  const deleted = await rbSvc.softDeleteProgram('p-mistake', { reason: 'Typo' });
  assert.equal(deleted.success, true);

  const listDel = await rbSvc.listDeletedPrograms();
  assert.equal(listDel.error, null);
  assert.equal(listDel.data.length, 1);

  const restored = await rbSvc.restoreProgram('p-mistake');
  assert.equal(restored.success, true);

  assert.equal(
    classifyProgramError({ code: 'PGRST202', message: 'Could not find the function public.rpc_soft_delete_program' }).code,
    'RECYCLE_BIN_MIGRATION_PENDING'
  );

  const rbSql = fs.readFileSync('supabase/migrations/20261227100000_phase3_program_soft_delete_recycle_bin.sql', 'utf8');
  const rbCode = rbSql.replace(/--.*$/gm, '');
  assert.ok(rbCode.includes("'SOFT_DELETE'::public.audit_action"));
  assert.ok(rbCode.includes("'RESTORE'::public.audit_action"));
  assert.ok(rbCode.includes('public.fabric_receipts'));
  assert.ok(rbCode.includes('public.stock_ledger'));
  assert.ok(rbCode.includes('public.stock_balances'));
  assert.ok(rbCode.includes('sb.balance_meter > 0 OR sb.balance_pcs > 0'));
  assert.ok(rbCode.includes('public.neck_dupatta_issues'));
  assert.ok(rbCode.includes('public.handwork_issues'));
  assert.ok(rbCode.includes('public.production_issues'));
  assert.ok(!/\bDELETE\s+FROM\b/i.test(rbCode), 'Soft-delete migration must never DELETE rows');
  assert.ok(!/ON\s+DELETE\s+CASCADE/i.test(rbCode), 'Must never cascade-delete stock/ledger history');
  assert.ok(rbCode.includes("SET search_path = ''"));
  assert.ok(rbCode.includes('REVOKE ALL ON FUNCTION public.rpc_soft_delete_program'));
  console.log('PASS 5: Safe Design soft-delete, Recycle Bin restore & linked-history protection verified');
}

// 6. Design List summaries & Design Detail hierarchy (Color -> Fabric Type -> Rolls)
{
  const programs = [
    { id: 'p1', program_code: '2005', party_name: 'Alpha', program_date: '2026-12-27', total_pcs: null, status: 'ACTIVE' },
    { id: 'p2', program_code: '2005-2', party_name: 'Beta', program_date: '2026-12-27', total_pcs: null, status: 'ACTIVE' },
  ];
  const programColors = [
    { id: 'c1', program_id: 'p1', color_no: '101', color_name: 'Blue', color_pcs: 150 },
    { id: 'c2', program_id: 'p1', color_no: '102', color_name: 'Red', color_pcs: 80 },
    { id: 'c3', program_id: 'p2', color_no: '201', color_name: 'Green', color_pcs: null },
  ];
  const godownRows = [
    { program_id: 'p1', program_color_id: 'c1', general_meters: 500, neck_meters: 20, dupatta_meters: 10, neck_pcs: 5, dupatta_pcs: 0 },
  ];

  const listSummaries = buildDesignListSummaries({ programs, programColors, godownRows });
  const s1 = listSummaries.find((x) => x.id === 'p1');
  const s2 = listSummaries.find((x) => x.id === 'p2');
  assert.equal(s1.total_colors, 2);
  assert.equal(s1.received_colors, 1);
  assert.equal(s1.pending_colors, 1);
  assert.equal(s1.total_pcs, 230);
  assert.equal(s1.godown_summary.total_meters, 530);
  assert.equal(s1.godown_summary.neck_pcs, 5);
  assert.equal(s2.total_pcs, null, 'Missing Color PCS must never invent 0 Total PCS');
  assert.equal(s2.godown_summary.has_stock, false);

  const hierarchy = buildDesignDetailColorHierarchy({
    programId: 'p1',
    colorsWithSizes: [
      { id: 'c1', color_no: '101', color_name: 'Blue', color_pcs: 150, size_combination_label: 'M-XXL', size_combination_sizes: ['M', 'L', 'XL', 'XXL'] },
      { id: 'c2', color_no: '102', color_name: 'Red', color_pcs: 80, size_combination_label: 'L-3XL', size_combination_sizes: ['L', 'XL', 'XXL', '3XL'] },
    ],
    programColors,
    receipts: [
      {
        id: 'r1', program_id: 'p1', program_color_id: 'c1',
        fabric_type: 'Coral', bill_number: '12', supplier_name: 'Zeel', receipt_date: '2026-12-27',
        roll_meters: [{ id: 'm1', meter_qty: 90 }, { id: 'm2', meter_qty: 152 }, { id: 'm3', meter_qty: 40 }],
      },
      {
        id: 'r2', program_id: 'p1', program_color_id: 'c1',
        fabric_type: 'coral', bill_number: '15', supplier_name: 'Om', receipt_date: '2026-12-28',
        roll_meters: [{ id: 'm4', meter_qty: 200 }, { id: 'm5', meter_qty: 18 }],
      },
      {
        id: 'r3', program_id: 'p1', program_color_id: 'c1',
        fabric_type: 'Roman', bill_number: '18', supplier_name: 'Zeel', receipt_date: '2026-12-28',
        roll_meters: [{ id: 'm6', meter_qty: 90 }, { id: 'm7', meter_qty: 100 }, { id: 'm8', meter_qty: 80 }],
      },
      {
        id: 'r-other', program_id: 'p2', program_color_id: 'c3',
        fabric_type: 'Coral', bill_number: '99', supplier_name: 'Other', receipt_date: '2026-12-28',
        roll_meters: [{ id: 'm9', meter_qty: 999 }],
      },
      {
        id: 'r-unlinked', program_id: 'p1', program_color_id: null, color_name: 'Blue',
        fabric_type: 'Roman', bill_number: '7', supplier_name: 'Legacy', receipt_date: '2026-12-20', meter_qty: 25,
      },
    ],
    godownRows,
  });

  assert.equal(hierarchy.total_colors, 2);
  assert.equal(hierarchy.derived_total_pcs, 230);
  assert.deepEqual(hierarchy.size_combinations, ['M-XXL', 'L-3XL']);
  assert.equal(hierarchy.unlinked_receipts.length, 1);

  const blue = hierarchy.colors.find((c) => c.id === 'c1');
  assert.equal(blue.color_pcs, 150, 'Must use saved Color PCS directly');
  assert.equal(blue.total_fabric_types, 2);
  assert.equal(blue.total_rolls, 8);
  assert.equal(blue.total_meters, 770);

  const coral = blue.fabric_groups.find((f) => f.fabric_type_key === 'coral');
  const roman = blue.fabric_groups.find((f) => f.fabric_type_key === 'roman');
  assert.equal(coral.roll_count, 5);
  assert.equal(coral.total_meters, 500);
  assert.deepEqual(coral.rolls.map((r) => r.meter_qty), [90, 152, 40, 200, 18]);
  assert.equal(coral.sources.length, 2, 'Different bills/suppliers stay traceable separately');
  assert.equal('roll_number' in coral.rolls[0], false);
  assert.equal(roman.roll_count, 3);
  assert.equal(roman.total_meters, 270);
  console.log('PASS 6: Design List summaries & Design Detail Color -> Fabric Type -> Rolls hierarchy verified');
}

console.log('\nALL 6/6 PROGRAM MANAGEMENT TESTS PASSED!\n');
