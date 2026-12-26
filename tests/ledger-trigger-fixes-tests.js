import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const fixMigrationPath = path.join(
  rootDir,
  'supabase',
  'migrations',
  '20261226173300_phase1_ledger_trigger_fixes.sql'
);

const sql = fs.readFileSync(fixMigrationPath, 'utf8');
const sqlWithoutComments = sql.replace(/--.*$/gm, '');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('Negative-delta stock balance fix uses zero-row INSERT ... ON CONFLICT DO NOTHING before UPDATE', () => {
  const fnMatch = sql.match(
    /CREATE OR REPLACE FUNCTION app_private\.apply_stock_ledger_to_balances\(\)[\s\S]*?\$\$;[\s\S]*?REVOKE ALL/
  );
  assert.ok(fnMatch, 'Expected apply_stock_ledger_to_balances() definition and REVOKE statement');
  const body = fnMatch[0];

  // Ensure negative NEW.delta_meter / NEW.delta_pcs are NOT inserted directly
  assert.ok(
    /VALUES\s*\([\s\S]*?0,\s*0,\s*NEW\.created_at\s*\)\s*ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING;/i.test(body),
    'Expected (0, 0) zero-row insert with ON CONFLICT ON CONSTRAINT uq_stock_balances_bucket DO NOTHING'
  );
  assert.ok(
    !/DO\s+UPDATE\s+SET/i.test(body),
    'Must not use INSERT ... ON CONFLICT DO UPDATE (PostgreSQL checks CHECK constraint before conflict resolution)'
  );
  assert.ok(
    /UPDATE public\.stock_balances[\s\S]*?balance_meter\s*=\s*public\.stock_balances\.balance_meter \+ NEW\.delta_meter[\s\S]*?balance_pcs\s*=\s*public\.stock_balances\.balance_pcs\s*\+ NEW\.delta_pcs/i.test(body),
    'Expected atomic UPDATE applying NEW.delta_meter and NEW.delta_pcs'
  );
  assert.ok(
    /IS NOT DISTINCT FROM NEW\.program_id[\s\S]*?IS NOT DISTINCT FROM NEW\.program_color_id/i.test(body),
    'Expected NULL-safe IS NOT DISTINCT FROM matching for program_id and program_color_id'
  );
  assert.ok(
    /SECURITY DEFINER[\s\S]*?SET search_path = ''/.test(body),
    'Expected SECURITY DEFINER with empty search_path'
  );
  assert.ok(
    /IF NOT FOUND THEN[\s\S]*?RAISE EXCEPTION/.test(body),
    'Expected explicit failure guard if balance bucket row is unexpectedly missing'
  );
});

test('Transfer trigger fix replaces cross-table CASE with table-specific wrappers', () => {
  assert.ok(
    !/CASE\s+WHEN\s+TG_TABLE_NAME/i.test(sqlWithoutComments),
    'Must not use cross-table CASE WHEN TG_TABLE_NAME in PL/pgSQL trigger'
  );
  assert.ok(
    /DROP FUNCTION IF EXISTS app_private\.check_transfer_transaction_balanced\(\);/.test(sql),
    'Expected cleanup drop of broken check_transfer_transaction_balanced()'
  );

  const ledgerWrapper = sql.match(
    /CREATE OR REPLACE FUNCTION app_private\.check_ledger_txn_transfer_balanced\(\)[\s\S]*?\$\$;/
  );
  assert.ok(ledgerWrapper, 'Expected check_ledger_txn_transfer_balanced() wrapper');
  assert.ok(
    ledgerWrapper[0].includes('NEW.id') && !ledgerWrapper[0].includes('NEW.transaction_id'),
    'ledger_transactions wrapper must read only NEW.id, never NEW.transaction_id'
  );

  const stockWrapper = sql.match(
    /CREATE OR REPLACE FUNCTION app_private\.check_stock_ledger_transfer_balanced\(\)[\s\S]*?\$\$;/
  );
  assert.ok(stockWrapper, 'Expected check_stock_ledger_transfer_balanced() wrapper');
  assert.ok(
    stockWrapper[0].includes('NEW.transaction_id') && !stockWrapper[0].includes('NEW.id'),
    'stock_ledger wrapper must read only NEW.transaction_id, never NEW.id'
  );
});

test('Both deferred constraint triggers reattach to their matching wrapper functions', () => {
  assert.ok(
    /CREATE CONSTRAINT TRIGGER trg_ledger_txns_transfer_balanced[\s\S]*?AFTER INSERT ON public\.ledger_transactions[\s\S]*?DEFERRABLE INITIALLY DEFERRED[\s\S]*?EXECUTE FUNCTION app_private\.check_ledger_txn_transfer_balanced\(\);/.test(sql),
    'Expected deferred constraint trigger on ledger_transactions calling check_ledger_txn_transfer_balanced()'
  );
  assert.ok(
    /CREATE CONSTRAINT TRIGGER trg_stock_ledger_transfer_balanced[\s\S]*?AFTER INSERT ON public\.stock_ledger[\s\S]*?DEFERRABLE INITIALLY DEFERRED[\s\S]*?EXECUTE FUNCTION app_private\.check_stock_ledger_transfer_balanced\(\);/.test(sql),
    'Expected deferred constraint trigger on stock_ledger calling check_stock_ledger_transfer_balanced()'
  );
});

test('All functions in fix migration enforce SECURITY DEFINER, empty search_path, and REVOKE ALL', () => {
  const expectedFns = [
    'app_private.apply_stock_ledger_to_balances()',
    'app_private.assert_transfer_transaction_balanced(uuid)',
    'app_private.check_ledger_txn_transfer_balanced()',
    'app_private.check_stock_ledger_transfer_balanced()',
  ];
  for (const fnSig of expectedFns) {
    const escaped = fnSig.replace(/[().]/g, '\\$&');
    assert.ok(
      new RegExp(`REVOKE ALL ON FUNCTION ${escaped}\\s+FROM PUBLIC, anon, authenticated;`).test(sql),
      `Expected REVOKE ALL on ${fnSig}`
    );
  }
  const secdefMatches = sql.match(/SECURITY DEFINER/g) || [];
  const searchPathMatches = sql.match(/SET search_path = ''/g) || [];
  assert.ok(secdefMatches.length >= 4, 'Expected at least 4 SECURITY DEFINER declarations');
  assert.ok(searchPathMatches.length >= 4, 'Expected at least 4 empty search_path declarations');
});

console.log(`\nALL ${passed}/${passed} ledger trigger fix regression checks passed.`);
