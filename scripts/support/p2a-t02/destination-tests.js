const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const Database = require('better-sqlite3');
const { current, exercise, csv } = require('../../verify-page-performance');
const { discoverDestination } = require(path.join(current, 'services/export-destination'));
const { SQLiteService } = require(path.join(current, 'services/sqlite-service'));
const { hasLifecycleException, verifyLifecycleCandidate, approved } = require('../p2a-t02-r2/integrity');
const { reviewed } = require('../p1-t01-r2/integrity');
const { services } = require('../p1-t04/validation');

const metadata = (spreadsheetId, sheetId, title = 'MASTER') => ({
  spreadsheetId, sheets: [{ properties: { title, sheetId } }],
});
const a = discoverDestination('SYNTHETIC_A', metadata('SYNTHETIC_A', 0));
const b = discoverDestination('SYNTHETIC_A', metadata('SYNTHETIC_A', 4));
const c = discoverDestination('SYNTHETIC_B', metadata('SYNTHETIC_B', 0));
const make = (fingerprint, exportStatus = 'pending') => ({
  transactionFingerprint: fingerprint.repeat(40), userName: 'synthetic-user', amount: 1,
  accountNumber: 'synthetic-account', processDate: 'synthetic-date', filterProfile: 'synthetic-profile', exportStatus,
});

function v1(dbfile, rows) {
  const db = new Database(dbfile);
  db.exec(`
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_fingerprint TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL, account_number TEXT NOT NULL, amount REAL NOT NULL, process_date TEXT NOT NULL,
      filter_profile TEXT NOT NULL, export_status TEXT NOT NULL DEFAULT 'pending', exported_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO schema_version(version) VALUES (1);
    INSERT INTO app_state(key,value) VALUES('resume_marker','LEGACY');
  `);
  for (const row of rows) db.prepare(`INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,
    process_date,filter_profile,export_status,created_at,exported_at) VALUES (?,?,?,?,?,?,?,?,?)`).run(
    row.transactionFingerprint, row.userName, row.accountNumber, row.amount, row.processDate, row.filterProfile,
    row.exportStatus, '2026-01-01 10:15:00', row.exportStatus === 'exported' ? '2026-01-01 10:16:00' : null);
  return db;
}

async function migration(temporary) {
  const open = dbfile => new SQLiteService({ getDatabasePath: () => dbfile }, true);
  for (const [label, rows] of [
    ['fresh', null], ['empty', []], ['historical', [make('a', 'exported')]], ['legacy', [make('b')]],
    ['mixed', [make('a', 'exported'), make('b'), make('c')]],
  ]) {
    const dbfile = path.join(temporary, label + '.db');
    const before = rows && v1(dbfile, rows);
    const old = before?.prepare('SELECT * FROM transactions ORDER BY id').all() ?? [];
    before?.close();
    const sqlite = open(dbfile);
    await sqlite.initialize();
    const db = sqlite.getDb();
    assert.equal(db.prepare('SELECT version FROM schema_version').get().version, 2);
    const preserve = row => {
      assert.equal(row.binding_version, null);
      const { spreadsheet_id, worksheet_id, worksheet_title, binding_version, ...fields } = row;
      return fields;
    };
    assert.deepEqual(db.prepare('SELECT * FROM transactions ORDER BY id').all().map(preserve), old);
    assert.equal(await sqlite.getResumeMarker(a), null);
    if (rows) assert.equal(await sqlite.getResumeMarker(), 'LEGACY');
    if (rows?.some(row => row.exportStatus === 'pending')) {
      await assert.rejects(sqlite.getPendingExports(a), /unresolved/);
      assert.throws(() => sqlite.assertPendingDestination(b), /unresolved/);
    }
    if (label === 'mixed') {
      const assign = (destination, fingerprints) => sqlite.assignLegacyDestination({
        approved: true, verifiedDestination: destination, fingerprints,
      });
      assert.throws(() => assign(a, ['b'.repeat(40), 'a'.repeat(40)]), /ineligible/);
      assert.equal(db.prepare("SELECT binding_version FROM transactions WHERE export_status='pending'").get().binding_version, null);
      assert.throws(() => assign({ ...a }, ['b'.repeat(40)]), /verification/);
      assign(a, ['b'.repeat(40), 'c'.repeat(40)]);
      assign(a, ['b'.repeat(40), 'c'.repeat(40)]);
      assert.throws(() => assign(b, ['b'.repeat(40)]), /conflicting/);
      assert.throws(() => db.exec("UPDATE transactions SET worksheet_id=19 WHERE binding_version=1"), /immutable/);
      assert.equal((await sqlite.getPendingExports(a)).length, 2);
      await assert.rejects(sqlite.getPendingExports(b), /unresolved/);
      await assert.rejects(sqlite.getPendingExports(c), /unresolved/);
      assert.equal(await sqlite.claimTransaction(make('d'), a), true);
      assert.equal(await sqlite.claimTransaction(make('d'), a), false);
      assert.equal(await sqlite.claimTransaction(make('d'), b), false);
      assert.equal(db.prepare("SELECT worksheet_id FROM transactions WHERE transaction_fingerprint=?").get('d'.repeat(40)).worksheet_id, 0);
      await assert.rejects(sqlite.claimTransaction(make('e')), /verified/);
      await assert.rejects(sqlite.claimTransaction(make('e'), { ...a, bindingVersion: 2 }), /Unsupported/);
      await assert.rejects(sqlite.claimTransaction({ ...make('e'), accountNumber: null }, a), /NOT NULL/);
      assert.equal(db.prepare('SELECT count(*) as count FROM transactions WHERE transaction_fingerprint=?').get('e'.repeat(40)).count, 0);
      await assert.rejects(sqlite.updateExportStatus(['b'.repeat(40)], 'exported', b), /does not match/);
      await sqlite.saveResumeMarker('BOUND', a);
      assert.equal(await sqlite.getResumeMarker(a), 'BOUND');
      assert.equal(await sqlite.getResumeMarker(b), null);
      assert.equal(await sqlite.getResumeMarker(), 'LEGACY');
    }
    const snapshot = db.prepare('SELECT * FROM transactions ORDER BY id').all();
    sqlite.close();
    await sqlite.initialize();
    assert.deepEqual(sqlite.getDb().prepare('SELECT * FROM transactions ORDER BY id').all(), snapshot);
    sqlite.close();
  }

  for (const [name, perturb] of [
    ['rollback', db => db.exec('CREATE TRIGGER destination_update_guard BEFORE UPDATE ON transactions BEGIN SELECT 1; END')],
    ['partial', db => db.exec('ALTER TABLE transactions ADD COLUMN spreadsheet_id TEXT')],
    ['invalid', db => db.exec('UPDATE schema_version SET version = 88')],
  ]) {
    const dbfile = path.join(temporary, name + '.db');
    const setup = v1(dbfile, [make('f')]);
    perturb(setup);
    const original = setup.pragma('table_info(transactions)');
    setup.close();
    const sqlite = open(dbfile);
    await assert.rejects(sqlite.initialize(), /schema could not be verified/);
    assert.equal(sqlite.isReady(), false);
    const reopened = new Database(dbfile);
    assert.deepEqual(reopened.pragma('table_info(transactions)'), original);
    assert.equal(reopened.prepare('SELECT count(*) AS count FROM transactions').get().count, 1);
    reopened.close();
  }
  console.log('PASS T02 migration: fresh/legacy/mixed, transactional rollback, partial rejection, reopen, immutability, assignment, atomic claims, global duplicates and scoped markers');
}

function project(result) {
  const trace = result.business.trace.map(entry => {
    const [kind, method, args] = entry;
    if (kind === 'sqlite' && ['claimTransaction','updateExportStatus','saveResumeMarker','getPendingExports'].includes(method)) {
      return [kind, method, args.filter(arg => arg?.bindingVersion !== 1)];
    }
    return entry;
  });
  return { ...result.business, trace };
}

function assertNoUpdates(result, label) {
  assert.equal(result.business.trace.filter(event => event[0] === 'sheets-update').length, 0, label);
}

async function preUpdateMutation(temporary) {
  const mutated = await exercise(path.join(temporary, 'pre-update-mutant'), current, {
    destinationScope: { replaceAt: 4 }, traceSqlite: true,
    configureDiagnostics(engine) {
      const sheets = engine.googleSheetsService;
      const verify = sheets.verifyDestination.bind(sheets);
      let calls = 0;
      sheets.verifyDestination = (expected, headers) => ++calls === 4
        ? Promise.resolve(expected) : verify(expected, headers);
    },
  });
  assert.throws(() => assertNoUpdates(mutated, 'pre-update destination guard bypass'), /guard bypass/);
  console.log('PASS T02 behavioral mutation: removed pre-update metadata check fails the zero-update assertion');
}

async function transport(temporary, baseline) {
  for (const [scope, outcome] of [
    [{}, 'matched'], [{ replaceAt: 2 }, 'pre-reconciliation replacement'],
    [{ replaceAt: 4 }, 'pre-update replacement'], [{ title: 'RENAMED' }, 'renamed'],
    [{ spreadsheetId: 'DIFFERENT' }, 'spreadsheet mismatch'], [{ failMetadataAt: 2 }, 'metadata outage'],
  ]) {
    const directory = path.join(temporary, 'dest-' + outcome);
    const result = await exercise(directory, current, { destinationScope: scope, traceSqlite: true });
    const remote = kind => result.business.trace.filter(event => event[0] === kind);
    if (outcome === 'matched') {
      assert.equal(result.business.failure, undefined);
      assert.equal(result.business.rows.length, 2);
      assert(result.bindings.every(row => row.worksheet_id === 0 && row.binding_version === 1 && row.worksheet_title === 'MASTER'));
      const historical = await exercise(path.join(temporary, 'dest-reference'), baseline ?? current, { traceSqlite: true });
      assert.deepEqual(project(result), historical.business);
      for (let bits = 1; bits < 8; bits++) {
        const onDir = path.join(temporary, 'destination-activation-' + bits);
        const candidate = await exercise(onDir, current, { destinationScope: scope, traceSqlite: true }, ...services(bits, onDir));
        assert.deepEqual(candidate.business, result.business);
        assert.deepEqual(candidate.bindings, result.bindings);
        for (const file of ['performance-pages.csv','performance-export.csv','performance-cycles.csv']) {
          assert(csv(onDir, file).every(row => !JSON.stringify(row).includes('PRIVATE_SHEET_ID')));
        }
      }
      console.log(`PASS T02 destination: matched projection and eight activation modes, ${result.metadataReads} extra metadata reads for two updates`);
    } else {
      assertNoUpdates(result, outcome);
      assert(result.business.failure, outcome);
      if (outcome === 'pre-update replacement') {
        assert.equal(result.business.rows.length, 1);
        assert.equal(result.business.rows[0].export_status, 'pending');
      } else {
        assert.equal(remote('sheets-get').length, 0, outcome);
        assert.equal(result.business.rows.length, 0);
      }
      console.log('PASS T02 destination rejection: ' + outcome);
    }
  }
}

async function startupAdmission(temporary) {
  const scenario = { destinationScope: {}, destinationStartup: true, startup: true, traceSqlite: true };
  const allowed = await exercise(path.join(temporary, 'startup-verified'), current, scenario);
  assert.equal(allowed.business.failure, undefined);
  assert(allowed.business.trace.some(([kind, options]) => kind === 'sheets-get' && options.range.endsWith('!B1:E1')));
  const denied = await exercise(path.join(temporary, 'startup-legacy-unbound'), current, { ...scenario, legacyAtStartup: true });
  assert(denied.business.failure);
  assert.equal(denied.business.rows[0].export_status, 'pending');
  assert.equal(denied.bindings[0].binding_version, null);
  assert(!denied.business.trace.some(([kind, options]) =>
    kind === 'sheets-update' || (kind === 'sheets-get' && options.range.endsWith('!D2:D'))));
  console.log('PASS T02 startup: verified header contract, while unbound pending prevents marker/recovery reads');
}

async function lifetime(temporary) {
  const stopped = await exercise(path.join(temporary, 'managed-stop'), current, {
    destinationScope: { assertExclusive: true }, destinationStartup: true, stopDuringExport: true, traceSqlite: true,
  });
  assert.equal(stopped.business.failure, undefined);
  assert.equal(stopped.business.rows.length, 1);
  assert.equal(stopped.business.rows[0].export_status, 'exported');
  assert(stopped.business.marker);
  assert.equal(stopped.bindings[0].worksheet_id, 0);

  const replaced = await exercise(path.join(temporary, 'late-replacement'), current, {
    destinationScope: { replaceAfterUpdate: true }, traceSqlite: true,
  });
  assert(replaced.business.failure);
  assert.equal(replaced.business.trace.filter(([kind]) => kind === 'sheets-update').length, 1);
  assert.equal(replaced.business.rows[0].export_status, 'exported');
  assert(replaced.business.marker);
  const faultDir = path.join(temporary, 'destination-telemetry-fault');
  const [page] = services(1, faultDir, () => {});
  page.sink.armFlush = () => { throw new Error('synthetic diagnostic fault'); };
  const denied = await exercise(faultDir, current, { destinationScope: { replaceAt: 4 }, traceSqlite: true }, page);
  assert(denied.business.failure);
  assert.equal(denied.business.trace.filter(([kind]) => kind === 'sheets-update').length, 0);
  assert.equal(denied.business.rows[0].export_status, 'pending');
  assert(page.sink.dropped > 0);
  console.log('PASS T02 lifetime: exclusive switch rejected during update, scoped STOP settlement, late replacement and concurrent diagnostic failure');
}

async function configurationIPC(temporary) {
  const filename = path.join(current, 'ipc-handlers.js');
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  const handlers = new Map();
  const originalRequire = isolated.require.bind(isolated);
  isolated.require = name => name === 'electron'
    ? { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } }
    : originalRequire(name);
  isolated._compile(fs.readFileSync(filename, 'utf8'), filename);
  const { MonitoringLifecycle } = require(path.join(current, 'services/monitoring-lifecycle'));
  const lifecycle = new MonitoringLifecycle();
  const dbfile = path.join(temporary, 'configuration.db');
  v1(dbfile, [make('f')]).close();
  const sqlite = new SQLiteService({ getDatabasePath: () => dbfile }, true);
  await sqlite.initialize();
  let copied = 0;
  let saved = 0;
  let selected = a;
  isolated.exports.registerIPCHandlers({
    monitoringEngine: { setStateChangeCallback() {}, setStatsUpdateCallback() {},
      runExclusive: operation => lifecycle.claimExclusive(operation) },
    sqliteService: sqlite, appDirManager: { getFilterOptionsCachePath: () => path.join(temporary, "cache.json") }, configManager: { async saveGoogleSheetsConfig() { saved++; } },
    googleSheetsService: {
      async verifyConfigurationDestination() { return selected; },
      async saveCredentialFile() { copied++; return 'synthetic-credential-path'; },
    },
  });
  const save = () => handlers.get('google:save-config')(null, 'synthetic-source', selected.spreadsheetId);
  try {
    assert.equal((await save()).success, false);
    assert.equal(copied, 0);
    sqlite.assignLegacyDestination({ approved: true, verifiedDestination: a, fingerprints: ['f'.repeat(40)] });
    assert.equal((await save()).success, true);
    selected = b;
    assert.equal((await save()).success, false);
    selected = c;
    assert.equal((await save()).success, false);
    assert.equal(saved, 1);
    await sqlite.updateExportStatus(['f'.repeat(40)], 'exported', a);
    assert.equal((await save()).success, true);
    const run = lifecycle.reserve();
    let finishRun;
    lifecycle.track(run, new Promise(resolve => { finishRun = resolve; }));
    assert.equal((await save()).success, false);
    const stopping = lifecycle.stop(() => {}, () => {});
    finishRun();
    await stopping;
    lifecycle.reserve();
    await lifecycle.write(async admission => admission.unresolved());
    assert.equal((await save()).success, false);
    assert.equal(saved, 2);
  } finally { sqlite.close(); }
  console.log('PASS T02 configuration IPC: unbound and mismatched switches denied, same identity allowed, settled switch allowed, active and HOLD denied');
}

function negatives() {
  const root = path.resolve(__dirname, '../../..');
  for (const [file, reference, search, replace] of [
    ['services/sqlite-service.ts', reviewed, 'destination?.worksheetId ?? null', 'null'],
    ['services/sqlite-service.ts', reviewed, 'ON CONFLICT(transaction_fingerprint) DO NOTHING', 'ON CONFLICT(transaction_fingerprint) DO UPDATE SET worksheet_id=excluded.worksheet_id'],
    ['services/sqlite-service.ts', reviewed, 'if (destination) this.assertPendingDestination(destination);', 'void destination;'],
    ['services/database-migration.ts', reviewed, 'this.verifySchema(2);', 'void 2;'],
    ['services/google-sheets-service.ts', reviewed, 'await this.verifyDestination(destination);', 'void destination;'],
    ['index.ts', approved, 'new SQLiteService(appDirManager, true)', 'new SQLiteService(appDirManager)'],
    ['services/export-writer-queue.ts', approved, 'destination?: ExportDestination;', 'destination?: string;'],
  ]) {
    const relative = 'src/main/' + file;
    assert(hasLifecycleException(relative));
    const actual = fs.readFileSync(path.join(root, relative), 'utf8');
    verifyLifecycleCandidate(root, relative, reference, actual);
    assert(actual.includes(search));
    assert.throws(() => verifyLifecycleCandidate(root, relative, reference, actual.replace(search, replace)), /exact P2A-T02/);
  }
  console.log('PASS T02 mutations: unbound atomic claim, duplicate rebind, mixed selection, unchecked migration, pre-update verification and production-scope bypass rejected');
}

module.exports = async (temporary, baseline) => {
  assert.throws(() => discoverDestination('SYNTHETIC_A', { spreadsheetId: 'SYNTHETIC_A' }), /metadata/);
  assert.throws(() => discoverDestination('SYNTHETIC_A', metadata('SYNTHETIC_A', '0')), /Unsupported/);
  negatives();
  await migration(temporary);
  await startupAdmission(temporary);
  await lifetime(temporary);
  await configurationIPC(temporary);
  await preUpdateMutation(temporary);
  await transport(temporary, baseline);
};

module.exports.v1 = v1;
module.exports.make = make;
module.exports.project = project;
