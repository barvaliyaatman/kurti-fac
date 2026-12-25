import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const defaultDbPath = path.resolve(__dirname, '../data/kurti_factory.db');
const dbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : defaultDbPath;

// Ensure database directory exists
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new DatabaseSync(dbPath);

// Enable Foreign Keys and WAL mode for reliability and performance
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

// Initialize Schema
export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS programs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      design_no TEXT NOT NULL,
      program_date TEXT NOT NULL,
      party_name TEXT,
      remarks TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_programs_design_no ON programs(design_no);
    CREATE INDEX IF NOT EXISTS idx_programs_party ON programs(party_name);
    CREATE INDEX IF NOT EXISTS idx_programs_date ON programs(program_date);
    CREATE INDEX IF NOT EXISTS idx_programs_status ON programs(status);

    CREATE TABLE IF NOT EXISTS program_colors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
      color_name TEXT NOT NULL,
      color_value TEXT NOT NULL DEFAULT '#3B82F6',
      pcs INTEGER NOT NULL CHECK (pcs > 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_colors_program_id ON program_colors(program_id);

    CREATE TABLE IF NOT EXISTS color_size_breakup (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      program_color_id INTEGER NOT NULL REFERENCES program_colors(id) ON DELETE CASCADE,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (program_color_id, size)
    );

    CREATE INDEX IF NOT EXISTS idx_sizes_color_id ON color_size_breakup(program_color_id);

    CREATE TABLE IF NOT EXISTS fabric_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      program_color_id INTEGER NOT NULL REFERENCES program_colors(id) ON DELETE CASCADE,
      received_meter REAL NOT NULL CHECK (received_meter > 0),
      consumed_meter REAL NOT NULL DEFAULT 0.0 CHECK (consumed_meter >= 0),
      entry_date TEXT NOT NULL,
      remarks TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_fabric_color_id ON fabric_entries(program_color_id);
    CREATE INDEX IF NOT EXISTS idx_fabric_date ON fabric_entries(entry_date);
  `);
}

// Decimal-safe formatting helper
export function roundToTwoDecimals(val) {
  const num = typeof val === 'number' ? val : parseFloat(val);
  if (isNaN(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

// Transaction helper for atomic operations
export function runTransaction(callback) {
  db.exec('BEGIN TRANSACTION;');
  try {
    const result = callback(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

