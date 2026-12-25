import { Router } from 'express';
import { db, runTransaction, roundToTwoDecimals } from '../db.js';

export const programsRouter = Router();

// Helper: validate date string YYYY-MM-DD
function isValidDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const regex = /^\d{4}-\d{2}-\d{2}$/;
  if (!regex.test(dateStr)) return false;
  const d = new Date(dateStr);
  return d instanceof Date && !isNaN(d.getTime());
}

// -----------------------------------------------------------------------------
// GET /api/programs - List programs with search/filter & summary
// -----------------------------------------------------------------------------
programsRouter.get('/', (req, res) => {
  try {
    const { search, party, date, status } = req.query;

    let query = `
      SELECT 
        p.id,
        p.design_no,
        p.program_date,
        p.party_name,
        p.remarks,
        p.status,
        p.created_at,
        p.updated_at,
        COALESCE((SELECT SUM(pcs) FROM program_colors WHERE program_id = p.id), 0) AS total_pcs,
        COALESCE((SELECT COUNT(*) FROM program_colors WHERE program_id = p.id), 0) AS colors_count,
        COALESCE((
          SELECT COUNT(*) 
          FROM fabric_entries fe 
          JOIN program_colors pc ON fe.program_color_id = pc.id 
          WHERE pc.program_id = p.id
        ), 0) AS fabric_entries_count,
        COALESCE((
          SELECT SUM(received_meter) 
          FROM fabric_entries fe 
          JOIN program_colors pc ON fe.program_color_id = pc.id 
          WHERE pc.program_id = p.id
        ), 0) AS total_fabric_meter
      FROM programs p
      WHERE 1=1
    `;
    const params = [];

    if (search && search.trim()) {
      query += ` AND (p.design_no LIKE ? OR p.party_name LIKE ? OR p.remarks LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    if (party && party.trim()) {
      query += ` AND p.party_name LIKE ?`;
      params.push(`%${party.trim()}%`);
    }

    if (date && date.trim()) {
      query += ` AND p.program_date = ?`;
      params.push(date.trim());
    }

    if (status && status.trim()) {
      query += ` AND p.status = ?`;
      params.push(status.trim());
    }

    query += `
      ORDER BY p.program_date DESC, p.id DESC
    `;

    const stmt = db.prepare(query);
    const rows = stmt.all(...params);

    // Fetch brief colors summary for each program
    const colorStmt = db.prepare(`
      SELECT id, program_id, color_name, color_value, pcs 
      FROM program_colors 
      ORDER BY id ASC
    `);
    const allColors = colorStmt.all();

    const colorsByProgram = {};
    for (const c of allColors) {
      if (!colorsByProgram[c.program_id]) {
        colorsByProgram[c.program_id] = [];
      }
      colorsByProgram[c.program_id].push(c);
    }

    const result = rows.map((r) => ({
      ...r,
      total_pcs: Number(r.total_pcs),
      colors_count: Number(r.colors_count),
      fabric_entries_count: Number(r.fabric_entries_count),
      total_fabric_meter: roundToTwoDecimals(r.total_fabric_meter),
      colors: colorsByProgram[r.id] || []
    }));

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Error fetching programs:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// GET /api/programs/:id - Program Details with Colors, Size Breakup, Fabric Entries
// -----------------------------------------------------------------------------
programsRouter.get('/:id', (req, res) => {
  try {
    const programId = req.params.id;

    const programStmt = db.prepare(`SELECT * FROM programs WHERE id = ?`);
    const program = programStmt.get(programId);

    if (!program) {
      return res.status(404).json({ success: false, error: 'Program not found' });
    }

    // Get Colors
    const colorsStmt = db.prepare(`
      SELECT * FROM program_colors 
      WHERE program_id = ? 
      ORDER BY id ASC
    `);
    const colors = colorsStmt.all(programId);

    // Get sizes and fabric for each color
    const sizeStmt = db.prepare(`
      SELECT * FROM color_size_breakup 
      WHERE program_color_id = ? 
      ORDER BY id ASC
    `);

    const fabricStmt = db.prepare(`
      SELECT * FROM fabric_entries 
      WHERE program_color_id = ? 
      ORDER BY entry_date ASC, id ASC
    `);

    let totalPcs = 0;
    const enrichedColors = colors.map((c) => {
      totalPcs += c.pcs;
      const sizes = sizeStmt.all(c.id).map((s) => ({
        ...s,
        quantity: Number(s.quantity)
      }));

      const fabricEntries = fabricStmt.all(c.id).map((fe) => ({
        ...fe,
        received_meter: roundToTwoDecimals(fe.received_meter),
        consumed_meter: roundToTwoDecimals(fe.consumed_meter),
        available_meter: roundToTwoDecimals(fe.received_meter - fe.consumed_meter)
      }));

      const sizeTotal = sizes.reduce((acc, s) => acc + s.quantity, 0);
      const fabricReceivedTotal = fabricEntries.reduce((acc, f) => acc + f.received_meter, 0);
      const fabricConsumedTotal = fabricEntries.reduce((acc, f) => acc + f.consumed_meter, 0);
      const fabricAvailableTotal = fabricEntries.reduce((acc, f) => acc + f.available_meter, 0);

      return {
        ...c,
        pcs: Number(c.pcs),
        size_breakup: sizes,
        size_total: sizeTotal,
        fabric_entries: fabricEntries,
        fabric_received_total: roundToTwoDecimals(fabricReceivedTotal),
        fabric_consumed_total: roundToTwoDecimals(fabricConsumedTotal),
        fabric_available_total: roundToTwoDecimals(fabricAvailableTotal)
      };
    });

    res.json({
      success: true,
      data: {
        ...program,
        total_pcs: totalPcs,
        colors: enrichedColors
      }
    });
  } catch (err) {
    console.error('Error fetching program detail:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /api/programs - Create Single Combined Program + Colors + Sizes + Fabric
// -----------------------------------------------------------------------------
programsRouter.post('/', (req, res) => {
  try {
    const { designNo, programDate, partyName, remarks, status, colors } = req.body;

    // 1. Validation
    if (!designNo || !designNo.toString().trim()) {
      return res.status(400).json({ success: false, error: 'Design No. is required' });
    }
    if (!isValidDate(programDate)) {
      return res.status(400).json({ success: false, error: 'Valid Program Date (YYYY-MM-DD) is required' });
    }
    if (!Array.isArray(colors) || colors.length === 0) {
      return res.status(400).json({ success: false, error: 'At least one Color is required in the Program' });
    }

    // Validate each color
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      if (!c.colorName || !c.colorName.toString().trim()) {
        return res.status(400).json({ success: false, error: `Color #${i + 1} requires a valid Color Name` });
      }
      const pcsNum = parseInt(c.pcs, 10);
      if (isNaN(pcsNum) || pcsNum <= 0) {
        return res.status(400).json({ success: false, error: `Color "${c.colorName}" must have PCS > 0` });
      }

      // Validate size breakup
      if (!Array.isArray(c.sizes) || c.sizes.length === 0) {
        return res.status(400).json({ success: false, error: `Color "${c.colorName}" must have size breakup defined` });
      }

      let sizeSum = 0;
      const seenSizes = new Set();
      for (const s of c.sizes) {
        const sizeName = (s.size || '').toString().trim().toUpperCase();
        if (!sizeName) {
          return res.status(400).json({ success: false, error: `Color "${c.colorName}" has an empty size name` });
        }
        if (seenSizes.has(sizeName)) {
          return res.status(400).json({ success: false, error: `Color "${c.colorName}" has duplicate size "${sizeName}"` });
        }
        seenSizes.add(sizeName);

        const qty = parseInt(s.quantity, 10);
        if (isNaN(qty) || qty < 0) {
          return res.status(400).json({ success: false, error: `Size "${sizeName}" quantity in "${c.colorName}" cannot be negative` });
        }
        sizeSum += qty;
      }

      if (sizeSum !== pcsNum) {
        return res.status(400).json({
          success: false,
          error: `Size breakup total (${sizeSum}) must equal Color PCS (${pcsNum}) for "${c.colorName}".`
        });
      }

      // Validate fabric entries if provided
      if (Array.isArray(c.fabricEntries)) {
        for (const fe of c.fabricEntries) {
          const meter = parseFloat(fe.receivedMeter);
          if (isNaN(meter) || meter <= 0) {
            return res.status(400).json({ success: false, error: `Fabric meter must be greater than 0 for "${c.colorName}"` });
          }
          if (!isValidDate(fe.entryDate)) {
            return res.status(400).json({ success: false, error: `Fabric entry date is required for "${c.colorName}"` });
          }
        }
      }
    }

    // 2. Atomic Transaction Execution
    const newProgramId = runTransaction((database) => {
      const insertProgram = database.prepare(`
        INSERT INTO programs (design_no, program_date, party_name, remarks, status)
        VALUES (?, ?, ?, ?, ?)
      `);
      const progResult = insertProgram.run(
        designNo.toString().trim(),
        programDate.trim(),
        partyName ? partyName.toString().trim() : null,
        remarks ? remarks.toString().trim() : null,
        status && ['DRAFT', 'ACTIVE', 'COMPLETED'].includes(status) ? status : 'ACTIVE'
      );
      const programId = progResult.lastInsertRowid;

      const insertColor = database.prepare(`
        INSERT INTO program_colors (program_id, color_name, color_value, pcs)
        VALUES (?, ?, ?, ?)
      `);

      const insertSize = database.prepare(`
        INSERT INTO color_size_breakup (program_color_id, size, quantity)
        VALUES (?, ?, ?)
      `);

      const insertFabric = database.prepare(`
        INSERT INTO fabric_entries (program_color_id, received_meter, consumed_meter, entry_date, remarks)
        VALUES (?, ?, 0.0, ?, ?)
      `);

      for (const c of colors) {
        const colorName = c.colorName.toString().trim();
        const colorValue = c.colorValue ? c.colorValue.toString().trim() : '#3B82F6';
        const pcs = parseInt(c.pcs, 10);

        const colorResult = insertColor.run(programId, colorName, colorValue, pcs);
        const colorId = colorResult.lastInsertRowid;

        // Size breakup
        for (const s of c.sizes) {
          const sizeName = s.size.toString().trim().toUpperCase();
          const quantity = parseInt(s.quantity, 10);
          insertSize.run(colorId, sizeName, quantity);
        }

        // Fabric entries
        if (Array.isArray(c.fabricEntries)) {
          for (const fe of c.fabricEntries) {
            const meter = roundToTwoDecimals(fe.receivedMeter);
            const entryDate = fe.entryDate.trim();
            const feRemarks = fe.remarks ? fe.remarks.toString().trim() : null;
            insertFabric.run(colorId, meter, entryDate, feRemarks);
          }
        }
      }

      return programId;
    });

    res.status(201).json({
      success: true,
      message: 'Program created successfully',
      data: { id: newProgramId }
    });
  } catch (err) {
    console.error('Error creating program:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// PUT /api/programs/:id - Edit Program, Colors, Size Breakups, Fabric Entries
// -----------------------------------------------------------------------------
programsRouter.put('/:id', (req, res) => {
  try {
    const programId = req.params.id;
    const { designNo, programDate, partyName, remarks, status, colors } = req.body;

    const existingProg = db.prepare(`SELECT * FROM programs WHERE id = ?`).get(programId);
    if (!existingProg) {
      return res.status(404).json({ success: false, error: 'Program not found' });
    }

    if (!designNo || !designNo.toString().trim()) {
      return res.status(400).json({ success: false, error: 'Design No. is required' });
    }
    if (!isValidDate(programDate)) {
      return res.status(400).json({ success: false, error: 'Valid Program Date (YYYY-MM-DD) is required' });
    }
    if (!Array.isArray(colors) || colors.length === 0) {
      return res.status(400).json({ success: false, error: 'Program must have at least one color' });
    }

    // Validate colors and size breakup
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      if (!c.colorName || !c.colorName.toString().trim()) {
        return res.status(400).json({ success: false, error: `Color #${i + 1} requires a valid Color Name` });
      }
      const pcsNum = parseInt(c.pcs, 10);
      if (isNaN(pcsNum) || pcsNum <= 0) {
        return res.status(400).json({ success: false, error: `Color "${c.colorName}" must have PCS > 0` });
      }

      if (!Array.isArray(c.sizes) || c.sizes.length === 0) {
        return res.status(400).json({ success: false, error: `Color "${c.colorName}" must have size breakup defined` });
      }

      let sizeSum = 0;
      const seenSizes = new Set();
      for (const s of c.sizes) {
        const sizeName = (s.size || '').toString().trim().toUpperCase();
        if (!sizeName) {
          return res.status(400).json({ success: false, error: `Color "${c.colorName}" has an empty size name` });
        }
        if (seenSizes.has(sizeName)) {
          return res.status(400).json({ success: false, error: `Color "${c.colorName}" has duplicate size "${sizeName}"` });
        }
        seenSizes.add(sizeName);

        const qty = parseInt(s.quantity, 10);
        if (isNaN(qty) || qty < 0) {
          return res.status(400).json({ success: false, error: `Size "${sizeName}" quantity in "${c.colorName}" cannot be negative` });
        }
        sizeSum += qty;
      }

      if (sizeSum !== pcsNum) {
        return res.status(400).json({
          success: false,
          error: `Size breakup total (${sizeSum}) must equal Color PCS (${pcsNum}) for "${c.colorName}".`
        });
      }
    }

    // Execute atomic update
    runTransaction((database) => {
      // 1. Update program header
      database.prepare(`
        UPDATE programs
        SET design_no = ?,
            program_date = ?,
            party_name = ?,
            remarks = ?,
            status = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        designNo.toString().trim(),
        programDate.trim(),
        partyName ? partyName.toString().trim() : null,
        remarks ? remarks.toString().trim() : null,
        status && ['DRAFT', 'ACTIVE', 'COMPLETED'].includes(status) ? status : existingProg.status,
        programId
      );

      // Existing colors in DB
      const existingColors = database.prepare(`SELECT * FROM program_colors WHERE program_id = ?`).all(programId);
      const incomingColorIds = new Set(colors.filter((c) => c.id).map((c) => Number(c.id)));

      // Delete removed colors
      for (const ec of existingColors) {
        if (!incomingColorIds.has(ec.id)) {
          database.prepare(`DELETE FROM program_colors WHERE id = ?`).run(ec.id);
        }
      }

      // Upsert colors
      const updateColorStmt = database.prepare(`
        UPDATE program_colors 
        SET color_name = ?, color_value = ?, pcs = ?, updated_at = datetime('now') 
        WHERE id = ?
      `);
      const insertColorStmt = database.prepare(`
        INSERT INTO program_colors (program_id, color_name, color_value, pcs)
        VALUES (?, ?, ?, ?)
      `);
      const deleteSizesStmt = database.prepare(`DELETE FROM color_size_breakup WHERE program_color_id = ?`);
      const insertSizeStmt = database.prepare(`
        INSERT INTO color_size_breakup (program_color_id, size, quantity)
        VALUES (?, ?, ?)
      `);
      const insertFabricStmt = database.prepare(`
        INSERT INTO fabric_entries (program_color_id, received_meter, consumed_meter, entry_date, remarks)
        VALUES (?, ?, 0.0, ?, ?)
      `);

      for (const c of colors) {
        const colorName = c.colorName.toString().trim();
        const colorValue = c.colorValue ? c.colorValue.toString().trim() : '#3B82F6';
        const pcs = parseInt(c.pcs, 10);
        let colorId = c.id ? Number(c.id) : null;

        if (colorId && existingColors.some((ec) => ec.id === colorId)) {
          updateColorStmt.run(colorName, colorValue, pcs, colorId);
        } else {
          const res = insertColorStmt.run(programId, colorName, colorValue, pcs);
          colorId = res.lastInsertRowid;
        }

        // Replace size breakup for this color
        deleteSizesStmt.run(colorId);
        for (const s of c.sizes) {
          const sizeName = s.size.toString().trim().toUpperCase();
          const quantity = parseInt(s.quantity, 10);
          insertSizeStmt.run(colorId, sizeName, quantity);
        }

        // Add any newly provided fabric entries (entries with no existing id)
        if (Array.isArray(c.fabricEntries)) {
          for (const fe of c.fabricEntries) {
            if (!fe.id && fe.receivedMeter && fe.entryDate) {
              const meter = roundToTwoDecimals(fe.receivedMeter);
              if (meter > 0 && isValidDate(fe.entryDate)) {
                insertFabricStmt.run(colorId, meter, fe.entryDate.trim(), fe.remarks ? fe.remarks.toString().trim() : null);
              }
            }
          }
        }
      }
    });

    res.json({ success: true, message: 'Program updated successfully' });
  } catch (err) {
    console.error('Error updating program:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /api/programs/:id/colors - Add a Color to existing Program later
// -----------------------------------------------------------------------------
programsRouter.post('/:id/colors', (req, res) => {
  try {
    const programId = req.params.id;
    const { colorName, colorValue, pcs, sizes, fabricEntries } = req.body;

    const program = db.prepare(`SELECT * FROM programs WHERE id = ?`).get(programId);
    if (!program) {
      return res.status(404).json({ success: false, error: 'Program not found' });
    }

    if (!colorName || !colorName.toString().trim()) {
      return res.status(400).json({ success: false, error: 'Color Name is required' });
    }
    const pcsNum = parseInt(pcs, 10);
    if (isNaN(pcsNum) || pcsNum <= 0) {
      return res.status(400).json({ success: false, error: 'Color PCS must be > 0' });
    }
    if (!Array.isArray(sizes) || sizes.length === 0) {
      return res.status(400).json({ success: false, error: 'Size breakup is required' });
    }

    let sizeSum = 0;
    const seenSizes = new Set();
    for (const s of sizes) {
      const sizeName = (s.size || '').toString().trim().toUpperCase();
      if (!sizeName) return res.status(400).json({ success: false, error: 'Empty size name' });
      if (seenSizes.has(sizeName)) return res.status(400).json({ success: false, error: `Duplicate size "${sizeName}"` });
      seenSizes.add(sizeName);

      const qty = parseInt(s.quantity, 10);
      if (isNaN(qty) || qty < 0) return res.status(400).json({ success: false, error: `Invalid quantity for size "${sizeName}"` });
      sizeSum += qty;
    }

    if (sizeSum !== pcsNum) {
      return res.status(400).json({
        success: false,
        error: `Size breakup total (${sizeSum}) must equal Color PCS (${pcsNum}).`
      });
    }

    const newColorId = runTransaction((database) => {
      const colorRes = database.prepare(`
        INSERT INTO program_colors (program_id, color_name, color_value, pcs)
        VALUES (?, ?, ?, ?)
      `).run(
        programId,
        colorName.toString().trim(),
        colorValue ? colorValue.toString().trim() : '#3B82F6',
        pcsNum
      );
      const colorId = colorRes.lastInsertRowid;

      const insertSize = database.prepare(`
        INSERT INTO color_size_breakup (program_color_id, size, quantity)
        VALUES (?, ?, ?)
      `);
      for (const s of sizes) {
        insertSize.run(colorId, s.size.toString().trim().toUpperCase(), parseInt(s.quantity, 10));
      }

      if (Array.isArray(fabricEntries)) {
        const insertFabric = database.prepare(`
          INSERT INTO fabric_entries (program_color_id, received_meter, consumed_meter, entry_date, remarks)
          VALUES (?, ?, 0.0, ?, ?)
        `);
        for (const fe of fabricEntries) {
          const meter = roundToTwoDecimals(fe.receivedMeter);
          if (meter > 0 && isValidDate(fe.entryDate)) {
            insertFabric.run(colorId, meter, fe.entryDate.trim(), fe.remarks ? fe.remarks.toString().trim() : null);
          }
        }
      }

      return colorId;
    });

    res.status(201).json({
      success: true,
      message: 'Color added successfully to Program',
      data: { id: newColorId }
    });
  } catch (err) {
    console.error('Error adding color to program:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// POST /api/colors/:colorId/fabric-entries - Add a new Fabric Entry later
// -----------------------------------------------------------------------------
programsRouter.post('/colors/:colorId/fabric-entries', (req, res) => {
  try {
    const { colorId } = req.params;
    const { receivedMeter, entryDate, remarks } = req.body;

    const color = db.prepare(`SELECT * FROM program_colors WHERE id = ?`).get(colorId);
    if (!color) {
      return res.status(404).json({ success: false, error: 'Color not found' });
    }

    const meter = roundToTwoDecimals(receivedMeter);
    if (isNaN(meter) || meter <= 0) {
      return res.status(400).json({ success: false, error: 'Fabric received meter must be greater than 0' });
    }
    if (!isValidDate(entryDate)) {
      return res.status(400).json({ success: false, error: 'Valid entry date (YYYY-MM-DD) is required' });
    }

    const stmt = db.prepare(`
      INSERT INTO fabric_entries (program_color_id, received_meter, consumed_meter, entry_date, remarks)
      VALUES (?, ?, 0.0, ?, ?)
    `);
    const result = stmt.run(
      colorId,
      meter,
      entryDate.trim(),
      remarks ? remarks.toString().trim() : null
    );

    res.status(201).json({
      success: true,
      message: 'Fabric entry recorded successfully',
      data: {
        id: result.lastInsertRowid,
        program_color_id: Number(colorId),
        received_meter: meter,
        consumed_meter: 0.0,
        available_meter: meter,
        entry_date: entryDate.trim(),
        remarks: remarks ? remarks.toString().trim() : null
      }
    });
  } catch (err) {
    console.error('Error adding fabric entry:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// DELETE /api/fabric-entries/:id - Delete a specific fabric entry
// -----------------------------------------------------------------------------
programsRouter.delete('/fabric-entries/:id', (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare(`SELECT * FROM fabric_entries WHERE id = ?`).get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Fabric entry not found' });
    }

    if (existing.consumed_meter > 0) {
      return res.status(400).json({
        success: false,
        error: 'Cannot delete fabric entry that already has consumed fabric'
      });
    }

    db.prepare(`DELETE FROM fabric_entries WHERE id = ?`).run(id);
    res.json({ success: true, message: 'Fabric entry deleted successfully' });
  } catch (err) {
    console.error('Error deleting fabric entry:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// -----------------------------------------------------------------------------
// DELETE /api/programs/:id - Delete a Program
// -----------------------------------------------------------------------------
programsRouter.delete('/:id', (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare(`SELECT * FROM programs WHERE id = ?`).get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Program not found' });
    }

    db.prepare(`DELETE FROM programs WHERE id = ?`).run(id);
    res.json({ success: true, message: 'Program deleted successfully' });
  } catch (err) {
    console.error('Error deleting program:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});
