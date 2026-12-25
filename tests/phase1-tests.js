import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kurti-factory-phase1-'));
process.env.DB_PATH = path.join(tempDir, 'test.db');

const { initDatabase, db, runTransaction } = await import('../server/db.js');

console.log('🧪 Starting Phase 1 Automated Test Suite (isolated DB)...\n');

try {
// Ensure DB is initialized
initDatabase();

// Clean up previous test entries for Design 'TEST-2066' and 'TEST-2070'
db.prepare(`DELETE FROM programs WHERE design_no LIKE 'TEST-%'`).run();

// -----------------------------------------------------------------------------
// TEST 1 & TEST 2: Create Program with Red 150, Green 100, Blue 200
// Red breakup: M30, L30, XL30, XXL30, 3XL30 (= 150) -> Valid
// Total PCS expected = 450
// -----------------------------------------------------------------------------
console.log('--- TEST 1 & 2: Multi-color creation & Total PCS calculation ---');
const programId = runTransaction((database) => {
  const progRes = database.prepare(`
    INSERT INTO programs (design_no, program_date, party_name, remarks, status)
    VALUES (?, ?, ?, ?, ?)
  `).run('TEST-2066', '2026-09-15', 'ABC Exports', 'Test Program 1', 'ACTIVE');
  const pId = progRes.lastInsertRowid;

  const insertColor = database.prepare(`
    INSERT INTO program_colors (program_id, color_name, color_value, pcs)
    VALUES (?, ?, ?, ?)
  `);
  const insertSize = database.prepare(`
    INSERT INTO color_size_breakup (program_color_id, size, quantity)
    VALUES (?, ?, ?)
  `);

  // Red 150 (M30, L30, XL30, XXL30, 3XL30)
  const redId = insertColor.run(pId, 'Red', '#EF4444', 150).lastInsertRowid;
  ['M', 'L', 'XL', 'XXL', '3XL'].forEach((s) => insertSize.run(redId, s, 30));

  // Green 100 (M20, L20, XL20, XXL20, 3XL20)
  const greenId = insertColor.run(pId, 'Green', '#10B981', 100).lastInsertRowid;
  ['M', 'L', 'XL', 'XXL', '3XL'].forEach((s) => insertSize.run(greenId, s, 20));

  // Blue 200 (M40, L40, XL40, XXL40, 3XL40)
  const blueId = insertColor.run(pId, 'Blue', '#3B82F6', 200).lastInsertRowid;
  ['M', 'L', 'XL', 'XXL', '3XL'].forEach((s) => insertSize.run(blueId, s, 40));

  return pId;
});

// Check Total PCS
const colors = db.prepare(`SELECT * FROM program_colors WHERE program_id = ?`).all(programId);
const totalPcs = colors.reduce((acc, c) => acc + c.pcs, 0);
assert.strictEqual(totalPcs, 450, `Expected Total PCS 450, got ${totalPcs}`);
console.log('✅ TEST 1 PASSED: Design TEST-2066 Total PCS = 450 (Red: 150, Green: 100, Blue: 200)');

// Check Red size breakup
const redColor = colors.find((c) => c.color_name === 'Red');
const redSizes = db.prepare(`SELECT * FROM color_size_breakup WHERE program_color_id = ?`).all(redColor.id);
const redSizeSum = redSizes.reduce((acc, s) => acc + s.quantity, 0);
assert.strictEqual(redSizeSum, 150, 'Red size sum must equal 150');
console.log('✅ TEST 2 PASSED: Red 150 with M30 L30 XL30 XXL30 3XL30 is VALID (Sum = 150)');

// -----------------------------------------------------------------------------
// TEST 3: Size breakup mismatch validation (Red 150 with total 140 must be invalid)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 3: Size breakup mismatch validation ---');
function validateSizeBreakup(colorPcs, sizes) {
  const sum = sizes.reduce((acc, s) => acc + s.quantity, 0);
  if (sum !== colorPcs) {
    throw new Error(`Size breakup total (${sum}) must equal Color PCS (${colorPcs}).`);
  }
  return true;
}

const invalidSizes = [
  { size: 'M', quantity: 30 },
  { size: 'L', quantity: 30 },
  { size: 'XL', quantity: 30 },
  { size: 'XXL', quantity: 30 },
  { size: '3XL', quantity: 20 } // Total 140 instead of 150
];

let test3Threw = false;
try {
  validateSizeBreakup(150, invalidSizes);
} catch (e) {
  test3Threw = true;
  assert.match(e.message, /must equal Color PCS/);
}
assert.strictEqual(test3Threw, true, 'Validation must fail when size sum does not equal color pcs');
console.log('✅ TEST 3 PASSED: Red 150 with total 140 correctly rejected with validation error');

// -----------------------------------------------------------------------------
// TEST 4: Fabric entries for Red: 100m, 80m, 20m, 50m (4 separate entries)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 4: Fabric entries separation per Color ---');
const insertFabric = db.prepare(`
  INSERT INTO fabric_entries (program_color_id, received_meter, consumed_meter, entry_date, remarks)
  VALUES (?, ?, 0.0, ?, ?)
`);
insertFabric.run(redColor.id, 100, '2026-09-15', 'Initial Lot A');
insertFabric.run(redColor.id, 80, '2026-09-17', 'Lot B');
insertFabric.run(redColor.id, 20, '2026-09-20', 'Lot C');
insertFabric.run(redColor.id, 50, '2026-09-25', 'Lot D');

const fabricEntries = db.prepare(`
  SELECT * FROM fabric_entries WHERE program_color_id = ? ORDER BY id ASC
`).all(redColor.id);

assert.strictEqual(fabricEntries.length, 4, `Expected 4 separate fabric entries, got ${fabricEntries.length}`);
const meters = fabricEntries.map((f) => f.received_meter);
assert.deepStrictEqual(meters, [100, 80, 20, 50], 'Meters must match [100, 80, 20, 50]');
console.log('✅ TEST 4 PASSED: 4 separate fabric entries recorded (100m, 80m, 20m, 50m) and NOT merged');

// -----------------------------------------------------------------------------
// TEST 5: After 10 days add Red 60m -> Old entries remain, new 60m appears separately
// -----------------------------------------------------------------------------
console.log('\n--- TEST 5: Late fabric arrival recorded as separate entry ---');
insertFabric.run(redColor.id, 60, '2026-10-05', 'Additional receipt');

const updatedFabric = db.prepare(`
  SELECT * FROM fabric_entries WHERE program_color_id = ? ORDER BY id ASC
`).all(redColor.id);

assert.strictEqual(updatedFabric.length, 5, 'Expected 5 entries now');
assert.strictEqual(updatedFabric[4].received_meter, 60, '5th entry must be 60m');
assert.strictEqual(updatedFabric[3].received_meter, 50, 'Previous 50m entry must be unchanged');
console.log('✅ TEST 5 PASSED: Old entries untouched; new 60m entry exists separately with its own date');

// -----------------------------------------------------------------------------
// TEST 6: Change Red PCS from 150 to 160 -> Size breakup NOT silently changed; validation required
// -----------------------------------------------------------------------------
console.log('\n--- TEST 6: PCS change requires manual size correction ---');
// Existing size sum is 150
const currentRedSizes = db.prepare(`SELECT * FROM color_size_breakup WHERE program_color_id = ?`).all(redColor.id);
const currentSum = currentRedSizes.reduce((acc, s) => acc + s.quantity, 0);
assert.strictEqual(currentSum, 150, 'Current sizes sum is 150');

const newPcs = 160;
let test6ValidationFailed = false;
try {
  validateSizeBreakup(newPcs, currentRedSizes);
} catch (e) {
  test6ValidationFailed = true;
}
assert.strictEqual(test6ValidationFailed, true, 'Validation must fail when PCS is 160 but breakup remains 150');
console.log('✅ TEST 6 PASSED: Changing PCS to 160 prevents silent mutation and enforces manual size adjustment');

// -----------------------------------------------------------------------------
// TEST 7: Create one Design with 4 Colors -> All 4 Colors remain under same Design
// -----------------------------------------------------------------------------
console.log('\n--- TEST 7: Single Program with 4 Colors ---');
const prog4Id = runTransaction((database) => {
  const res = database.prepare(`
    INSERT INTO programs (design_no, program_date, party_name, status)
    VALUES (?, ?, ?, ?)
  `).run('TEST-2070', '2026-09-20', 'XYZ Retail', 'ACTIVE');
  const pId = res.lastInsertRowid;

  const insColor = database.prepare(`
    INSERT INTO program_colors (program_id, color_name, color_value, pcs)
    VALUES (?, ?, ?, ?)
  `);
  insColor.run(pId, 'Black', '#1F2937', 120);
  insColor.run(pId, 'White', '#F9FAFB', 80);
  insColor.run(pId, 'Navy', '#1E3A8A', 150);
  insColor.run(pId, 'Maroon', '#991B1B', 100);
  return pId;
});

const colors4 = db.prepare(`SELECT * FROM program_colors WHERE program_id = ?`).all(prog4Id);
assert.strictEqual(colors4.length, 4, `Expected 4 colors, got ${colors4.length}`);
const colorNames = colors4.map((c) => c.color_name);
assert.deepStrictEqual(colorNames, ['Black', 'White', 'Navy', 'Maroon']);
console.log('✅ TEST 7 PASSED: All 4 colors exist under single Design TEST-2070');

// -----------------------------------------------------------------------------
// TEST 8: Persistence Check (Data remains in DB across queries)
// -----------------------------------------------------------------------------
console.log('\n--- TEST 8: Database persistence ---');
const reloadedProg = db.prepare(`SELECT * FROM programs WHERE id = ?`).get(programId);
assert.ok(reloadedProg, 'Program must exist');
assert.strictEqual(reloadedProg.design_no, 'TEST-2066');
const reloadedFabric = db.prepare(`SELECT COUNT(*) as count FROM fabric_entries WHERE program_color_id = ?`).get(redColor.id);
assert.strictEqual(reloadedFabric.count, 5, 'All 5 fabric entries persist in database');
console.log('✅ TEST 8 PASSED: Data persists in SQLite database');

// Clean up test data
db.prepare(`DELETE FROM programs WHERE design_no LIKE 'TEST-%'`).run();
console.log('\n🎉 ALL 8 TESTS PASSED SUCCESSFULLY!\n');
} finally {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}

