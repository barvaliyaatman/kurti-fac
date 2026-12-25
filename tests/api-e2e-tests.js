import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kurti-factory-e2e-'));
process.env.DB_PATH = path.join(tempDir, 'test.db');

const { default: app } = await import('../server/index.js');
const { db } = await import('../server/db.js');

const PORT = 5099;
let server;

async function runApiTests() {
  console.log('🚀 Running Full API Integration Tests on port', PORT);

  await new Promise((resolve) => {
    server = app.listen(PORT, resolve);
  });

  const BASE_URL = `http://127.0.0.1:${PORT}/api`;

  try {
    // Clean test data
    db.prepare(`DELETE FROM programs WHERE design_no LIKE 'E2E-%'`).run();

    // -------------------------------------------------------------------------
    // 1. Test Validation: Invalid Size breakup (sum 140 != 150)
    // -------------------------------------------------------------------------
    console.log('\n1. Testing validation: size breakup sum mismatch...');
    const invalidRes = await fetch(`${BASE_URL}/programs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        designNo: 'E2E-INVALID',
        programDate: '2026-09-15',
        colors: [
          {
            colorName: 'Red',
            pcs: 150,
            sizes: [
              { size: 'M', quantity: 30 },
              { size: 'L', quantity: 30 },
              { size: 'XL', quantity: 30 },
              { size: 'XXL', quantity: 30 },
              { size: '3XL', quantity: 20 }, // 140 total
            ],
          },
        ],
      }),
    });
    const invalidData = await invalidRes.json();
    assert.strictEqual(invalidRes.status, 400, 'Must return 400 status');
    assert.strictEqual(invalidData.success, false);
    assert.match(invalidData.error, /Size breakup total \(140\) must equal Color PCS \(150\)/);
    console.log('✅ Validation correctly rejected mismatch: 140 != 150');

    // -------------------------------------------------------------------------
    // 2. Create Multi-Color Program (Design E2E-2066 with Red 150, Green 100, Blue 200)
    // -------------------------------------------------------------------------
    console.log('\n2. Testing Program creation: Design E2E-2066 with 3 Colors & Fabric entries...');
    const createRes = await fetch(`${BASE_URL}/programs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        designNo: 'E2E-2066',
        programDate: '2026-09-15',
        partyName: 'ABC Exports',
        remarks: 'E2E Test Program',
        colors: [
          {
            colorName: 'Red',
            colorValue: '#EF4444',
            pcs: 150,
            sizes: [
              { size: 'M', quantity: 30 },
              { size: 'L', quantity: 30 },
              { size: 'XL', quantity: 30 },
              { size: 'XXL', quantity: 30 },
              { size: '3XL', quantity: 30 },
            ],
            fabricEntries: [
              { receivedMeter: 100, entryDate: '2026-09-15', remarks: 'Thaan 1' },
              { receivedMeter: 80, entryDate: '2026-09-17', remarks: 'Thaan 2' },
              { receivedMeter: 20, entryDate: '2026-09-20', remarks: 'Thaan 3' },
              { receivedMeter: 50, entryDate: '2026-09-25', remarks: 'Thaan 4' },
            ],
          },
          {
            colorName: 'Green',
            colorValue: '#10B981',
            pcs: 100,
            sizes: [
              { size: 'M', quantity: 20 },
              { size: 'L', quantity: 20 },
              { size: 'XL', quantity: 20 },
              { size: 'XXL', quantity: 20 },
              { size: '3XL', quantity: 20 },
            ],
          },
          {
            colorName: 'Blue',
            colorValue: '#3B82F6',
            pcs: 200,
            sizes: [
              { size: 'M', quantity: 40 },
              { size: 'L', quantity: 40 },
              { size: 'XL', quantity: 40 },
              { size: 'XXL', quantity: 40 },
              { size: '3XL', quantity: 40 },
            ],
          },
        ],
      }),
    });
    const createData = await createRes.json();
    assert.strictEqual(createRes.status, 201, 'Must return 201 Created');
    assert.strictEqual(createData.success, true);
    const programId = createData.data.id;
    console.log(`✅ Program created successfully with ID: ${programId}`);

    // -------------------------------------------------------------------------
    // 3. Fetch Program Details & Verify calculations
    // -------------------------------------------------------------------------
    console.log('\n3. Verifying Program details and calculations...');
    const detailRes = await fetch(`${BASE_URL}/programs/${programId}`);
    const detailData = await detailRes.json();
    assert.strictEqual(detailData.success, true);
    const prog = detailData.data;

    assert.strictEqual(prog.design_no, 'E2E-2066');
    assert.strictEqual(prog.total_pcs, 450, `Expected 450 PCS, got ${prog.total_pcs}`);
    assert.strictEqual(prog.colors.length, 3, 'Must have 3 colors');

    const redColor = prog.colors.find((c) => c.color_name === 'Red');
    assert.ok(redColor, 'Red color must exist');
    assert.strictEqual(redColor.pcs, 150);
    assert.strictEqual(redColor.fabric_entries.length, 4, 'Red must have 4 fabric entries');
    assert.strictEqual(redColor.fabric_received_total, 250, 'Red total fabric received must be 250m');
    assert.strictEqual(redColor.fabric_available_total, 250, 'Red available fabric must be 250m');
    console.log('✅ Details verified: Total PCS = 450, Red Fabric entries = 4 (Total 250m)');

    // -------------------------------------------------------------------------
    // 4. Add 5th fabric entry for Red (60m)
    // -------------------------------------------------------------------------
    console.log('\n4. Testing Adding new fabric entry later: Red 60m...');
    const addFabricRes = await fetch(`${BASE_URL}/programs/colors/${redColor.id}/fabric-entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receivedMeter: 60,
        entryDate: '2026-10-05',
        remarks: 'New shipment',
      }),
    });
    const addFabricData = await addFabricRes.json();
    assert.strictEqual(addFabricRes.status, 201);
    assert.strictEqual(addFabricData.success, true);

    // Verify detail again
    const detailRes2 = await fetch(`${BASE_URL}/programs/${programId}`);
    const detailData2 = await detailRes2.json();
    const updatedRed = detailData2.data.colors.find((c) => c.color_name === 'Red');
    assert.strictEqual(updatedRed.fabric_entries.length, 5, 'Red must now have 5 entries');
    assert.strictEqual(updatedRed.fabric_received_total, 310, 'Red total fabric should now be 310m');
    console.log('✅ Added 60m fabric: Red now has 5 entries (Total 310m); historical entries unchanged');

    // -------------------------------------------------------------------------
    // 5. Add Yellow color later to existing Program
    // -------------------------------------------------------------------------
    console.log('\n5. Testing Adding Yellow 120 color to existing Program...');
    const addColorRes = await fetch(`${BASE_URL}/programs/${programId}/colors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        colorName: 'Yellow',
        colorValue: '#EAB308',
        pcs: 120,
        sizes: [
          { size: 'M', quantity: 24 },
          { size: 'L', quantity: 24 },
          { size: 'XL', quantity: 24 },
          { size: 'XXL', quantity: 24 },
          { size: '3XL', quantity: 24 },
        ],
      }),
    });
    const addColorData = await addColorRes.json();
    assert.strictEqual(addColorRes.status, 201);

    const detailRes3 = await fetch(`${BASE_URL}/programs/${programId}`);
    const detailData3 = await detailRes3.json();
    assert.strictEqual(detailData3.data.colors.length, 4, 'Must now have 4 colors');
    assert.strictEqual(detailData3.data.total_pcs, 570, 'Total PCS must now be 450 + 120 = 570');
    console.log('✅ Yellow added: Program now has 4 colors, Total PCS = 570');

    // -------------------------------------------------------------------------
    // 6. Test Program List Search & Filter
    // -------------------------------------------------------------------------
    console.log('\n6. Testing Program List search & filter...');
    const listRes = await fetch(`${BASE_URL}/programs?search=E2E-2066`);
    const listData = await listRes.json();
    assert.strictEqual(listData.success, true);
    assert.strictEqual(listData.data.length, 1);
    assert.strictEqual(listData.data[0].design_no, 'E2E-2066');
    assert.strictEqual(listData.data[0].total_pcs, 570);
    console.log('✅ Search filter works correctly');

    // Clean up
    db.prepare(`DELETE FROM programs WHERE design_no LIKE 'E2E-%'`).run();
    console.log('\n✨ ALL E2E API INTEGRATION TESTS PASSED!');
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runApiTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
