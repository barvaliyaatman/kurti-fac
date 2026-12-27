import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  SUPPORTED_SIZES,
  computeDerivedTotalPcs,
  createProgramService,
  resolveNextAvailableDesignNumber,
  validateColorSizeEntry,
  validateDesignStep1Input,
  validateDesignStep2Colors,
} from '../src/services/programService.js';
import {
  DEFAULT_SIZE_COMBINATIONS,
  buildSizeRange,
  classifySizeCombinationError,
  createSizeCombinationService,
  formatCombinationLabel,
  normalizeSizeArray,
  validateSizeCombinationInput,
} from '../src/services/sizeCombinationService.js';

console.log('Running Design Form & Size Combinations tests...\n');

// 1. Auto-suffix resolution (2005 -> 2005-2 -> 2005-3 -> 2005-4; free base stays free)
{
  const r0 = resolveNextAvailableDesignNumber('2005', []);
  assert.equal(r0.resolved, '2005');
  assert.equal(r0.autoSuffixed, false);

  const r1 = resolveNextAvailableDesignNumber('2005', ['2005']);
  assert.equal(r1.resolved, '2005-2');
  assert.equal(r1.autoSuffixed, true);

  const r2 = resolveNextAvailableDesignNumber('2005', ['2005', '2005-2']);
  assert.equal(r2.resolved, '2005-3');
  assert.equal(r2.autoSuffixed, true);

  const r3 = resolveNextAvailableDesignNumber('2005', ['2005', '2005-2', '2005-3']);
  assert.equal(r3.resolved, '2005-4');
  assert.equal(r3.autoSuffixed, true);

  const rOnlySuffix = resolveNextAvailableDesignNumber('2005', ['2005-2']);
  assert.equal(rOnlySuffix.resolved, '2005');
  assert.equal(rOnlySuffix.autoSuffixed, false);

  const r5 = resolveNextAvailableDesignNumber('d-100', ['D-100']);
  assert.equal(r5.resolved, 'd-100-2');
  assert.equal(r5.autoSuffixed, true);
  console.log('PASS 1: Auto-suffix resolves cleanly and preserves free base Design Number');
}

// 2. Step 1 Basic Details (NO Total PCS input; auto-suffix on create; preserved on edit)
{
  const base = {
    programCode: '2005',
    partyName: 'Party A',
    programDate: '2026-12-27',
    lengthType: 'LONG',
    notes: 'Festival lot',
  };

  const ok = validateDesignStep1Input(base);
  assert.equal(ok.valid, true);
  assert.equal('totalPcs' in ok.sanitized, false, 'Step 1 must not collect manual Total PCS');

  const okAuto = validateDesignStep1Input(base, {
    existingPrograms: [{ id: 'p1', program_code: '2005' }],
    allowAutoSuffix: true,
  });
  assert.equal(okAuto.valid, true);
  assert.equal(okAuto.sanitized.programCode, '2005-2');
  assert.equal(okAuto.sanitized.requestedCode, '2005');

  const okEdit = validateDesignStep1Input(
    { ...base, programCode: '2005-2' },
    { existingPrograms: [{ id: 'p1', program_code: '2005' }, { id: 'p2', program_code: '2005-2' }], excludeProgramId: 'p2', allowAutoSuffix: false }
  );
  assert.equal(okEdit.valid, true);
  assert.equal(okEdit.sanitized.programCode, '2005-2');

  assert.equal(validateDesignStep1Input({ ...base, programCode: '' }).valid, false);
  assert.equal(validateDesignStep1Input({ ...base, partyName: '' }).valid, false);
  assert.equal(validateDesignStep1Input({ ...base, programDate: '' }).valid, false);
  assert.equal(validateDesignStep1Input({ ...base, lengthType: '' }).valid, false);
  console.log('PASS 2: Step 1 excludes manual Total PCS and preserves auto-suffix & safe edit');
}

// 3. Step 2 Colors, PCS & Size Combination (derived Total PCS, NO size-wise PCS)
{
  assert.deepEqual([...SUPPORTED_SIZES], ['M', 'L', 'XL', 'XXL', '3XL', '4XL']);

  const blank = validateColorSizeEntry({ colorName: 'Red', colorPcs: '', sizeCombinationId: 'sc-1' });
  assert.equal(blank.valid, true);
  assert.equal(blank.sanitized.color_pcs, null);
  assert.equal(blank.sanitized.size_combination_id, 'sc-1');
  assert.equal('sizes' in blank.sanitized, false, 'Must not send size-wise PCS arrays');

  assert.equal(validateColorSizeEntry({ colorName: 'Red', colorPcs: '0' }).valid, false);
  assert.equal(validateColorSizeEntry({ colorName: 'Red', colorPcs: '-5' }).valid, false);
  assert.equal(validateColorSizeEntry({ colorName: 'Red', colorPcs: '12.5' }).valid, false);

  const step2 = validateDesignStep2Colors([
    { colorNo: '1', colorName: 'Red', colorPcs: '100', sizeCombinationId: 'sc-1' },
    { colorNo: '2', colorName: 'Black', colorPcs: '50', sizeCombinationId: 'sc-2' },
    { colorNo: '3', colorName: 'Blue', colorPcs: '', sizeCombinationId: 'sc-3' },
  ]);
  assert.equal(step2.valid, true);
  assert.equal(step2.totalColorPcs, 150);
  assert.equal(step2.derivedTotalPcs, 150);
  assert.equal(computeDerivedTotalPcs([{ colorPcs: '' }, { colorPcs: null }]), null, 'Blank PCS derives null, never 0');
  assert.equal(computeDerivedTotalPcs([{ color_pcs: 120 }, { color_pcs: 80 }]), 200);
  console.log('PASS 3: Step 2 uses Color PCS + Size Combination and auto-derives Total PCS');
}

// 4. Size Combination Management (defaults, contiguous ranges, duplicates, delete vs deactivate)
{
  assert.deepEqual(
    DEFAULT_SIZE_COMBINATIONS.map((c) => c.label),
    ['M-XXL', 'M-3XL', 'L-3XL']
  );

  assert.deepEqual(buildSizeRange('M', 'XXL'), ['M', 'L', 'XL', 'XXL']);
  assert.deepEqual(buildSizeRange('L', '3XL'), ['L', 'XL', 'XXL', '3XL']);
  assert.equal(buildSizeRange('XXL', 'M'), null, 'Reversed range must be rejected');
  assert.equal(normalizeSizeArray(['M', 'XL']), null, 'Non-contiguous range must be rejected');
  assert.equal(formatCombinationLabel(['M', 'L', 'XL', 'XXL', '3XL']), 'M-3XL');
  assert.equal(formatCombinationLabel(['XL']), 'XL');

  const existing = [
    { id: 'sc-1', label: 'M-XXL', sizes: ['M', 'L', 'XL', 'XXL'], range_key: 'M,L,XL,XXL', is_active: true, usage_count: 2 },
    { id: 'sc-2', label: 'M-3XL', sizes: ['M', 'L', 'XL', 'XXL', '3XL'], range_key: 'M,L,XL,XXL,3XL', is_active: true, usage_count: 0 },
  ];

  // Duplicate label & duplicate range both rejected
  assert.equal(
    validateSizeCombinationInput({ label: 'm-xxl', startSize: 'L', endSize: '4XL' }, { existingCombinations: existing }).valid,
    false
  );
  assert.equal(
    validateSizeCombinationInput({ label: 'Custom Medium Set', startSize: 'M', endSize: 'XXL' }, { existingCombinations: existing }).valid,
    false
  );
  // New valid range accepted
  const validNew = validateSizeCombinationInput({ label: '', startSize: 'XL', endSize: '4XL' }, { existingCombinations: existing });
  assert.equal(validNew.valid, true);
  assert.equal(validNew.sanitized.label, 'XL-4XL');
  assert.deepEqual(validNew.sanitized.sizes, ['XL', 'XXL', '3XL', '4XL']);

  // Service error mapping: IN_USE (23503), DUPLICATE (23505), MIGRATION_PENDING
  assert.equal(classifySizeCombinationError({ code: '23503', message: 'already used by existing Design Colors' }).code, 'IN_USE');
  assert.equal(classifySizeCombinationError({ code: '23505', message: 'already exists' }).code, 'DUPLICATE_COMBINATION');
  assert.equal(classifySizeCombinationError({ code: 'PGRST202', message: 'Could not find rpc_list_size_combinations' }).code, 'MIGRATION_PENDING');

  const scCalls = [];
  const scSvc = createSizeCombinationService({
    client: {
      rpc: async (name, params) => {
        scCalls.push({ name, params });
        if (name === 'rpc_delete_size_combination' && params.p_id === 'sc-1') {
          return { data: null, error: { code: '23503', message: 'Size Combination "M-XXL" is already used by existing Design Colors. Deactivate it instead.' } };
        }
        if (name === 'rpc_create_size_combination') {
          return { data: { id: 'sc-new', label: params.p_label, sizes: params.p_sizes, is_active: true, usage_count: 0 }, error: null };
        }
        if (name === 'rpc_update_size_combination') {
          return { data: { id: params.p_id, label: params.p_label, sizes: params.p_sizes, is_active: params.p_is_active, usage_count: 2 }, error: null };
        }
        return { data: existing, error: null };
      },
    },
  });

  const delBlocked = await scSvc.deleteSizeCombination('sc-1');
  assert.equal(delBlocked.success, false);
  assert.ok(delBlocked.error.includes('Deactivate'));

  const deactivated = await scSvc.updateSizeCombination('sc-1', { label: 'M-XXL', sizes: ['M', 'L', 'XL', 'XXL'], isActive: false }, { existingCombinations: existing });
  assert.equal(deactivated.success, true);
  assert.equal(deactivated.data.is_active, false);

  const created = await scSvc.createSizeCombination({ label: 'XL-4XL', startSize: 'XL', endSize: '4XL' }, { existingCombinations: existing });
  assert.equal(created.success, true);
  assert.equal(created.data.label, 'XL-4XL');
  console.log('PASS 4: Size Combination validation, duplicates, IN_USE delete protection & deactivate verified');
}

// 5. Program service RPC delegation (Step 1 always sends p_total_pcs: null; PGRST204 fallback)
{
  const calls = [];
  const svc = createProgramService({
    client: {
      from: () => ({
        select: (cols) => ({
          is: () => ({
            order: async () => {
              calls.push({ cols });
              if (cols.includes('total_pcs')) {
                return { data: null, error: { code: 'PGRST204', message: "Could not find the 'total_pcs' column of 'programs' in the schema cache" } };
              }
              return { data: [{ id: 'p1', program_code: '2005', party_name: 'A', status: 'ACTIVE' }], error: null };
            },
          }),
        }),
      }),
      rpc: async (name, params) => {
        calls.push({ name, params });
        if (name === 'rpc_create_design_program') {
          return { data: { id: 'p-new', program_code: '2005-2', total_pcs: params.p_total_pcs, length_type: params.p_length_type }, error: null };
        }
        if (name === 'rpc_get_program_colors_with_sizes') {
          return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.rpc_get_program_colors_with_sizes(p_program_id) in the schema cache' } };
        }
        return { data: [], error: null };
      },
    },
  });

  const listRes = await svc.listPrograms();
  assert.equal(listRes.error, null);
  assert.equal(listRes.data.length, 1);

  const pendingColors = await svc.getProgramColorsWithSizes('p1');
  assert.equal(pendingColors.error, null);
  assert.equal(pendingColors.featureUnavailable, true);

  const createRes = await svc.createDesignProgram(
    { programCode: '2005', partyName: 'Party A', programDate: '2026-12-27', lengthType: 'SHORT' },
    { existingPrograms: [{ id: 'p1', program_code: '2005' }] }
  );
  assert.equal(createRes.success, true);
  assert.equal(createRes.data.program_code, '2005-2');
  const createCall = calls.find((c) => c.name === 'rpc_create_design_program');
  assert.equal(createCall.params.p_design_no, '2005');
  assert.equal(createCall.params.p_total_pcs, null);
  console.log('PASS 5: Program service keeps Step 1 p_total_pcs null, sends raw code for advisory lock, & handles PGRST204');
}

// 6. Static UI & SQL verification
{
  const formSrc = fs.readFileSync('src/features/programs/ProgramForm.jsx', 'utf8');
  assert.ok(!formSrc.includes('design-form-total-pcs'), 'Step 1 must not have manual Total PCS input');
  assert.ok(!formSrc.includes('Select Sizes (enter exact PCS per size'), 'Must remove old size-wise PCS heading/workflow');
  assert.ok(formSrc.includes('SizeCombinationDialog'), 'Must support quick-creating Size Combination inside Design Form');

  const sql = fs.readFileSync('supabase/migrations/20261227090000_phase3_size_combinations.sql', 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.ok(code.includes('CREATE TABLE IF NOT EXISTS public.size_combinations'));
  assert.ok(code.includes("'M-XXL'") && code.includes("'M-3XL'") && code.includes("'L-3XL'"));
  assert.ok(code.includes('ON DELETE RESTRICT'));
  assert.ok(code.includes('uq_size_combinations_label_normalized'));
  assert.ok(code.includes('uq_size_combinations_range_key'));
  assert.ok(code.includes('pg_catalog.sum(pc.color_pcs)::integer'));
  assert.ok(!/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?public\.program_color_sizes/i.test(code), 'Must preserve legacy program_color_sizes table');
  assert.ok(code.includes("SET search_path = ''"));
  assert.ok(!/pg_catalog\.substring\([^)]*\bFROM\b/i.test(code));
  assert.ok(!/sqlite/i.test(code));
  console.log('PASS 6: UI removes manual Total PCS & size-wise inputs; forward SQL migration verified');
}

console.log('\nALL 6/6 DESIGN FORM & SIZE COMBINATIONS TESTS PASSED!\n');
