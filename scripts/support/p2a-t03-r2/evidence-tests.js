const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const Database = require('better-sqlite3');
const { current, exercise } = require('../../verify-page-performance');
require(path.join(current, 'services/logger-service')).getLogger = () => ({ info() {}, success() {}, warn() {}, error() {} });
const { SQLiteService } = require(path.join(current, 'services/sqlite-service'));
const { discoverDestination } = require(path.join(current, 'services/export-destination'));
const destination = discoverDestination('SYNTHETIC', {
  spreadsheetId: 'SYNTHETIC', sheets: [{ properties: { sheetId: 0, title: 'MASTER' } }],
});
const row = letter => ({ userName: 'synthetic', amount: 1, processDate: 'synthetic-date', accountNumber: 'synthetic',
  exportStatus: 'pending', filterProfile: 'synthetic', transactionFingerprint: letter.repeat(40) });

const corruptions = [
  ['payload mismatch', "UPDATE export_snapshots SET payload='[\"other\",1,\"AAAAAAAA\",\"synthetic-date\"]' WHERE fingerprint LIKE 'a%'"],
  ['destination mismatch', "UPDATE export_snapshots SET worksheet_id=5 WHERE fingerprint LIKE 'a%'"],
  ['missing member', "DELETE FROM export_intent_rows WHERE target_row=3"],
  ['invalid position', "UPDATE export_intent_rows SET target_row=4 WHERE target_row=3"],
  ['cross destination', "UPDATE export_intents SET worksheet_id=5"],
  ['active exported', "UPDATE transactions SET export_status='exported', exported_at='synthetic' WHERE transaction_fingerprint LIKE 'a%'"],
  ['finalized pending', "UPDATE export_intents SET state='FINALIZED'"],
  ['overlapping active ownership', "INSERT INTO export_intents(id,spreadsheet_id,worksheet_id,worksheet_title,first_row,last_row,state) VALUES('duplicate','SYNTHETIC',5,'MASTER',2,2,'PREPARED'); INSERT INTO export_intent_rows VALUES('duplicate', lower(hex(zeroblob(0))) || 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',2)"],
  ['malformed payload', "UPDATE export_snapshots SET payload='invalid-json' WHERE fingerprint LIKE 'a%'"],
];

async function fixture(directory, index, sql) {
  const filename = path.join(directory, index + '.db');
  const service = new SQLiteService({ getDatabasePath: () => filename }, true);
  await service.initialize();
  for (const letter of ['a', 'b']) await service.claimTransaction(row(letter), destination);
  service.durableExport().prepare(destination, 2, [row('a'), row('b')]);
  const db = service.getDb();
  const guards = db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger'").all();
  db.transaction(() => {
    for (const { name } of guards) db.exec('DROP TRIGGER ' + name);
    db.exec(sql);
    for (const guard of guards) db.exec(guard.sql);
  })();
  service.close();
  return [filename, service];
}

function snapshot(filename) {
  const db = new Database(filename, { readonly: true });
  try { return ['sqlite_schema', 'transactions', 'export_snapshots', 'export_intents', 'export_intent_rows', 'app_state']
    .map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()); }
  finally { db.close(); }
}

async function run(directory, reproduce = false) {
  for (const [index, [label, sql]] of corruptions.entries()) {
    const [filename, service] = await fixture(directory, index, sql);
    if (reproduce) {
      try { await service.initialize(); console.log('R1 admitted ' + label); }
      catch { console.log('R1 rejected ' + label); }
      finally { service.close(); }
    } else {
      const original = snapshot(filename);
      await assert.rejects(service.initialize(), /schema could not be verified/, label);
      assert.equal(service.isReady(), false);
      await assert.rejects(service.claimTransaction(row('c'), destination), /not initialized/);
      assert.deepEqual(snapshot(filename), original);
      console.log('PASS R2 rejected ' + label + ' with original evidence preserved');
    }
  }
  if (!reproduce) {
    const validation = require(path.join(current, 'services/durable-evidence-validation'));
    const check = validation.verifyDurableEvidence;
    const [, service] = await fixture(directory, 'mutated-integrity', corruptions[0][1]);
    validation.verifyDurableEvidence = () => {};
    try {
      await assert.rejects(assert.rejects(service.initialize(), /schema could not be verified/), /Missing expected rejection/);
    } finally { validation.verifyDurableEvidence = check; service.close(); }
    console.log('PASS R2 semantic-admission bypass fails the compiled SQLite safety assertion');
  }
  const startup = await exercise(path.join(directory, 'startup'), current, {
    destinationStartup: true, destinationScope: {}, startup: true, boundPendingOnOpen: true, r2SkippedStartup: true,
  });
  if (reproduce) console.log('R1 skipped startup: ready=' + (startup.business.failure === undefined) + ' marker=' + Boolean(startup.business.marker));
  else {
    const noPrematureRead = result => assert(!result.business.trace.some(([event]) => event === 'forbidden-marker-read'),
      'premature marker read');
    noPrematureRead(startup);
    assert(startup.business.failure);
    assert.equal(startup.business.marker, null);
    assert.equal(startup.business.rows[0].export_status, 'pending');
    console.log('PASS R2 skipped strict startup preserves marker and prevents monitoring');
    const options = { destinationStartup: true, destinationScope: {}, startup: true, boundPendingOnOpen: true };
    for (const [label, r2StartupState, recoverRemoteMatch, r2StartupReadFailure, ready] of [
      ['prepared', 'PREPARED', false, false, true],
      ['acknowledged', 'ACKNOWLEDGED', true, false, true],
      ['unresolved-exact', 'UNRESOLVED', true, false, true],
      ['unresolved-empty', 'UNRESOLVED', false, false, false],
      ['unresolved-read-failed', 'UNRESOLVED', false, true, false],
    ]) {
      const result = await exercise(path.join(directory, label), current, {
        ...options, r2StartupState, recoverRemoteMatch, r2StartupReadFailure,
      });
      assert.equal(!result.business.failure, ready, label);
      assert.equal(result.business.rows[0].export_status, ready ? 'exported' : 'pending');
      assert.equal(Boolean(result.business.marker), ready);
      const sends = result.business.trace.filter(([event]) => event === 'durable-values-update').length;
      assert.equal(sends, r2StartupState === 'PREPARED' ? 1 : 0);
      console.log('PASS R2 strict startup ' + label);
    }
    const marker = 'OLD_MARKER';
    for (const [label, extra] of [
      ['existing-marker', { r2SkippedStartup: true }],
      ['closed-or-stopped', { r2StartupState: 'PREPARED', r2StopOnRecoveryRead: true }],
      ['failed-finalization', { r2StartupState: 'ACKNOWLEDGED',
        r2Sentinel: { stage: 'finalize', error: new Error('synthetic fault') } }],
    ]) {
      const result = await exercise(path.join(directory, label), current, { ...options, r2ExistingMarker: marker, ...extra });
      assert(result.business.failure, label);
      assert.equal(result.business.marker, marker, label);
      assert.equal(result.business.rows[0].export_status, 'pending', label);
      assert(!result.business.trace.some(([event]) => event === 'durable-values-update'), label);
      console.log('PASS R2 strict startup retained scoped marker: ' + label);
    }
    const { services, files } = require('../p1-t04/validation');
    const { csv } = require('../../verify-page-performance');
    for (let bits = 0; bits < 8; bits++) {
      const folder = path.join(directory, 'historical-hold-' + bits);
      const result = await exercise(folder, current, { ...options, boundPendingOnOpen: false, historicalBoundOnOpen: true },
        ...services(bits, folder));
      assert.equal(result.monitoringState, 'HOLD');
      assert.equal(result.business.rows[0].export_status, 'pending');
      assert.equal(result.business.marker, null);
      const exports = csv(folder, files[1]);
      assert.equal(exports.length > 0, Boolean(bits & 2));
      if (exports.length) {
        assert.equal(exports[0].logical_api_operations, '0');
        assert.equal(exports[0].attempted_export_count, '0');
        assert.equal(exports[0].confirmed_export_count, '0');
        assert.equal(exports[0].outcome, 'SHEETS_APPEND');
      }
    }
    console.log('PASS R2 historical HOLD and zero write accounting across all eight diagnostics states');
    const file = path.join(current, 'services/monitoring-engine.js');
    const exports = require(file);
    const original = exports.MonitoringEngine;
    const Module = require('node:module');
    const isolated = new Module(file, module);
    isolated.filename = file;
    isolated.paths = Module._nodeModulePaths(path.dirname(file));
    const source = fs.readFileSync(file, 'utf8');
    const guard = /if \(result.failureClass \|\| result.skipped \|\| result.remaining !== 0[\s\S]*?active\(this.destination\)\)/;
    assert.match(source, guard);
    isolated._compile(source.replace(guard, 'if (false)'), file);
    exports.MonitoringEngine = isolated.exports.MonitoringEngine;
    try {
      const mutant = await exercise(path.join(directory, 'mutated-startup'), current, { ...options, r2SkippedStartup: true });
      assert.throws(() => noPrematureRead(mutant), /premature marker read/);
      assert(mutant.business.failure);
      assert.equal(mutant.business.marker, null);
      assert.equal(mutant.business.rows[0].export_status, 'pending');
    } finally { exports.MonitoringEngine = original; }
    console.log('PASS R2 compiled startup-gate bypass detected at forbidden read, T06 independently blocks advancement');
  }
}

module.exports = { run, fixture };
if (require.main === module) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 't03-r2-'));
  run(directory, process.argv.includes('--reproduce')).catch(error => { console.error(error); process.exitCode = 1; })
    .finally(() => fs.rmSync(directory, { recursive: true, force: true }));
}
