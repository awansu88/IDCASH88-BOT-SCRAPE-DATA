const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const Database = require('better-sqlite3');
const { current, exercise, csv } = require('../../verify-page-performance');
const { services } = require('../p1-t04/validation');
const { make, project, v1 } = require('../p2a-t02/destination-tests');
const { verifyDestinationSource, verifyLifecycleCandidate, baseline } = require('../p2a-t02-r3/integrity');
const { reviewed } = require('../p1-t01-r2/integrity');
const { SQLiteService } = require(path.join(current, 'services/sqlite-service'));
const { discoverDestination } = require(path.join(current, 'services/export-destination'));

const strictCompletion = 'P2A-T02 R2 STRICT START CASES COMPLETED';
const completion = 'P2A-T02 R2 REQUIRED HARDENING CASES COMPLETED';
const identity = discoverDestination('SYNTHETIC_R2', {
  spreadsheetId: 'SYNTHETIC_R2', sheets: [{ properties: { sheetId: 0, title: 'MASTER' } }],
});
const copy = value => JSON.parse(JSON.stringify(value));
const open = dbfile => new SQLiteService({ getDatabasePath: () => dbfile }, true);

async function provenance(temporary) {
  const sqlite = open(path.join(temporary, 'provenance.db'));
  await sqlite.initialize();
  try {
    for (const fabricated of [copy(identity), { ...identity }, Object.freeze({ ...identity })]) {
      await assert.rejects(sqlite.claimTransaction(make('a'), fabricated), /verification/);
    }
    await assert.rejects(sqlite.claimTransaction(make('a')), /verified/);
    await assert.rejects(sqlite.claimTransaction(make('a'), { ...identity, worksheetId: -1 }), /Unsupported/);
    assert.equal(sqlite.getDb().prepare('SELECT COUNT(*) AS count FROM transactions').get().count, 0);
    assert.equal(await sqlite.claimTransaction(make('a'), identity), true);
    const alternate = discoverDestination('SYNTHETIC_R2', {
      spreadsheetId: 'SYNTHETIC_R2', sheets: [{ properties: { sheetId: 1, title: 'MASTER' } }],
    });
    assert.equal(await sqlite.claimTransaction(make('a'), alternate), false);
    assert.equal(sqlite.getDb().prepare('SELECT worksheet_id FROM transactions').get().worksheet_id, 0);
  } finally { sqlite.close(); }
  console.log('PASS T02 R2 provenance: structural copies rejected before SQL, verified zero accepted, duplicate preserves original binding');
}

async function migrationIntegrity(temporary) {
  for (const [label, corrupt, migrated] of [
    ['missing column', db => db.exec('ALTER TABLE transactions DROP COLUMN exported_at')],
    ['wrong default', db => db.exec("ALTER TABLE app_state DROP COLUMN updated_at; ALTER TABLE app_state ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''")],
    ['missing metadata', db => db.exec('DROP TABLE schema_version')],
    ['conflicting versions', db => db.exec('INSERT INTO schema_version(version) VALUES(2)')],
    ['missing metadata key', db => db.exec('DROP TABLE schema_version; CREATE TABLE schema_version(version INTEGER,applied_at TEXT); INSERT INTO schema_version VALUES(1,CURRENT_TIMESTAMP)')],
    ['missing state key', db => db.exec('DROP TABLE app_state; CREATE TABLE app_state(key TEXT,value TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')],
    ['composite state key', db => db.exec('DROP TABLE app_state; CREATE TABLE app_state(key TEXT,value TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(key,value))')],
    ['missing trigger', db => db.exec('DROP TRIGGER destination_update_guard'), true],
    ['substituted trigger', db => db.exec('DROP TRIGGER destination_update_guard; CREATE TRIGGER destination_update_guard BEFORE UPDATE ON transactions BEGIN SELECT 1; END'), true],
    ['partial binding', db => alterStored(db, "spreadsheet_id='synthetic'"), true],
    ['unsupported binding version', db => alterStored(db, "spreadsheet_id='synthetic',worksheet_id=0,worksheet_title='MASTER',binding_version=2"), true],
    ['wrong worksheet type', db => alterStored(db, "spreadsheet_id='synthetic',worksheet_id='zero',worksheet_title='MASTER',binding_version=1"), true],
    ['wrong worksheet range', db => alterStored(db, "spreadsheet_id='synthetic',worksheet_id=-1,worksheet_title='MASTER',binding_version=1"), true],
    ...['none', 'composite', 'partial'].map(mode => ['fingerprint ' + mode, db => replaceFingerprintConstraint(db, mode)]),
  ]) {
    const dbfile = path.join(temporary, 'schema-' + label + '.db');
    v1(dbfile, [make('b')]).close();
    if (migrated) {
      const valid = open(dbfile);
      await valid.initialize();
      valid.close();
    }
    const edited = new Database(dbfile);
    corrupt(edited);
    const schema = edited.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all();
    const rows = edited.prepare('SELECT * FROM transactions').all();
    edited.close();
    const sqlite = open(dbfile);
    await assert.rejects(sqlite.initialize(), /schema could not be verified/, label);
    assert.equal(sqlite.isReady(), false, label);
    await assert.rejects(sqlite.claimTransaction(make('c'), identity), /not initialized/);
    const reopened = new Database(dbfile);
    assert.deepEqual(reopened.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all(), schema);
    assert.deepEqual(reopened.prepare('SELECT * FROM transactions').all(), rows);
    reopened.close();
  }
  console.log('PASS T02 R2 schema: malformed version/state/transaction shapes, global UNIQUE alternatives, trigger substitution and persisted invalid bindings fail closed and reopen unchanged');
}

function alterStored(db, assignments) {
  const trigger = db.prepare("SELECT sql FROM sqlite_schema WHERE name='destination_update_guard'").get().sql;
  db.exec('DROP TRIGGER destination_update_guard');
  db.exec('UPDATE transactions SET ' + assignments);
  db.exec(trigger);
}

function replaceFingerprintConstraint(db, mode) {
  const original = db.prepare("SELECT sql FROM sqlite_schema WHERE name='transactions'").get().sql;
  db.exec('ALTER TABLE transactions RENAME TO preceding');
  db.exec(original.replace('TEXT NOT NULL UNIQUE', 'TEXT NOT NULL'));
  db.exec('INSERT INTO transactions SELECT * FROM preceding');
  db.exec('DROP TABLE preceding');
  if (mode === 'composite') db.exec('CREATE UNIQUE INDEX misleading ON transactions(transaction_fingerprint,filter_profile)');
  if (mode === 'partial') db.exec("CREATE UNIQUE INDEX misleading ON transactions(transaction_fingerprint) WHERE export_status='pending'");
}

function strictProjection(result) {
  const out = project(result);
  const traces = {};
  for (const entry of out.trace) {
    const [kind, request] = entry;
    if (kind === 'sheets-get' && request.range.endsWith('!B1:E1')) continue;
    // Metadata awaits can shift acquisition relative to writer progress.
    // Preserve the complete FIFO trace and ordered occurrences of each acquire event.
    const key = kind.startsWith('sheets-') || (kind === 'sqlite' && request !== 'claimTransaction')
      ? 'fifo' : kind;
    (traces[key] ??= []).push(entry);
  }
  return { ...out, trace: traces };
}

async function strictWorkloads(temporary, reference, preceding) {
  for (const [name, mode, strategy, workload] of [
    ['fast-per-page', 'FAST', 'PER_PAGE', { profiles: 4 }],
    ['auto-batched', 'AUTO', 'BATCHED', { profiles: 4 }],
    ['legacy-batched', 'LEGACY', 'BATCHED', { profiles: 3 }],
    ['interrupted', 'FAST', 'PER_PAGE', { profiles: 4, interrupted: true }],
  ]) {
    const options = { mode, strategy, workload, traceSqlite: true, destinationStartup: true, strictRun: true };
    const control = await exercise(path.join(temporary, name + '-reference'), reference ?? current, options);
    const r1 = preceding && await exercise(path.join(temporary, name + '-r1'), preceding, { ...options, destinationScope: {} });
    const timing = [];
    for (let bits = 0; bits < 8; bits++) {
      const dir = path.join(temporary, name + '-strict-' + bits);
      const actual = await exercise(dir, current, { ...options, destinationScope: {} }, ...services(bits, dir));
      assert.deepEqual(strictProjection(actual), strictProjection(control), name + ' activation ' + bits);
      assert(actual.bindings.length > 0);
      assert(actual.bindings.every(row => row.worksheet_id === 0 && row.binding_version === 1));
      assert(actual.metadataReads > 0);
      if (r1) {
        assert.deepEqual(strictProjection(actual), strictProjection(r1), name + ' R1 unchanged business');
        assert.deepEqual(actual.bindings, r1.bindings);
      }
      timing.push({ bits, reads: actual.metadataReads, atBusinessTraceIndexes: actual.metadataTrace.map(call => call.beforeBusinessTraceIndex) });
      for (const file of ['performance-pages.csv', 'performance-export.csv', 'performance-cycles.csv']) {
        assert(csv(dir, file).every(row => !JSON.stringify(row).includes('PRIVATE_SHEET_ID')));
      }
    }
    console.log('PASS T02 R2 production START: ' + name + ' in all eight flag combinations');
    console.log('T02 R2 METADATA ' + name + ' ' + JSON.stringify(timing));
  }
  console.log(strictCompletion);
}

async function strictRecoveryAndFaults(temporary) {
  const base = { destinationStartup: true, destinationScope: {}, traceSqlite: true, startup: true };
  const scope = (label, options) => exercise(path.join(temporary, label), current, { ...base, ...options });
  const migrated = await scope('strict-bound-reopen', { boundPendingOnOpen: true });
  assert.equal(migrated.business.failure, undefined);
  assert.equal(migrated.business.rows[0].export_status, 'exported');
  assert(migrated.business.marker);
  assert.equal(migrated.bindings[0].worksheet_id, 0);
  for (const [label, options, state, rowStatus, updates] of [
    ['offline-bound-pending', { boundPendingOnOpen: true, destinationScope: { failMetadataAt: 2 } }, 'ERROR', 'pending', 0],
    ['metadata-stop', { destinationScope: { stopAtMetadata: 1 } }, 'IDLE', null, 0],
    ['startup-reconciliation-stop', { boundPendingOnOpen: true, destinationScope: { stopAtRecoveryRead: true } }, 'IDLE', 'pending', 0],
    ['pre-update-verification-stop', { boundPendingOnOpen: true, destinationScope: { stopAtMetadata: 4 } }, 'IDLE', 'pending', 0],
    ['startup-issued-ambiguous', { boundPendingOnOpen: true, writeFailure: 'ambiguous' }, 'HOLD', 'pending', 1],
    ['startup-status-failure', { boundPendingOnOpen: true, finalizeFailure: true }, 'HOLD', 'pending', 1],
    ['startup-marker-failure', { boundPendingOnOpen: true, markerFailure: true }, 'HOLD', 'exported', 1],
    ['startup-remote-match-failure', { boundPendingOnOpen: true, recoverRemoteMatch: true, finalizeFailure: true }, 'HOLD', 'pending', 0],
  ]) {
    const actual = await scope(label, options);
    assert.equal(actual.monitoringState, state, label);
    assert.equal(actual.business.rows[0]?.export_status ?? null, rowStatus, label);
    assert.equal(actual.business.trace.filter(([kind]) => kind === 'sheets-update').length, updates, label);
    assert.equal(actual.business.marker,
      options.recoverRemoteMatch ? actual.business.remote[0][2] : null, label);
  }
  console.log('PASS T02 R2 strict recovery: reopened bound pending, STOP during metadata/read/pre-update, ambiguity and status/marker/remote-match HOLD');
}

async function verifyProvenanceMutation(temporary) {
  const filename = path.join(current, 'services/sqlite-service.js');
  const actual = fs.readFileSync(filename, 'utf8');
  const mutant = actual.replace('(0, export_destination_1.assertVerifiedDestination)(destination);',
    '(0, export_destination_1.assertDestination)(destination);');
  assert.notEqual(mutant, actual);
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  isolated._compile(mutant, filename);
  const sqlite = new isolated.exports.SQLiteService({ getDatabasePath: () => path.join(temporary, 'provenance-mutant.db') }, true);
  await sqlite.initialize();
  try {
    await assert.rejects(assert.rejects(sqlite.claimTransaction(make('a'), { ...identity }), /verification/),
      /Missing expected rejection/);
    assert.equal(sqlite.getDb().prepare('SELECT COUNT(*) AS count FROM transactions').get().count, 1);
  } finally { sqlite.close(); }
  console.log('PASS T02 R2 behavioral mutation: shape-only claim writes fabricated identity and fails the provenance assertion');
}

function integrity() {
  const root = path.resolve(__dirname, '../../..');
  const source = fs.readFileSync(path.join(root, 'src/main/services/export-destination.ts'), 'utf8');
  verifyDestinationSource(root, source);
  assert.throws(() => verifyDestinationSource(root, source.replace('if (!verifiedDestinations.has(value))', 'if (false)')), /Unexpected export destination/);
  for (const [filename, from, to] of [
    ['sqlite-service.ts', 'if (this.requireDestination && destination) assertVerifiedDestination(destination);', 'if (destination) assertDestination(destination);'],
    ['database-migration.ts', "required('app_state', 'key',", "required('app_state', 'ignored',"],
    ['google-sheets-service.ts', 'logger.error(failure);', 'logger.error(String(error));'],
  ]) {
    const file = 'src/main/services/' + filename;
    const actual = fs.readFileSync(path.join(root, file), 'utf8');
    assert(actual.includes(from));
    assert.throws(() => verifyLifecycleCandidate(root, file, reviewed, actual.replace(from, to)), new RegExp('exact P2A-T02 ' + (filename === 'database-migration.ts' ? 'R3' : 'R2')));
  }
  const ipc = 'src/main/ipc-handlers.ts';
  const handler = fs.readFileSync(path.join(root, ipc), 'utf8');
  assert.throws(() => verifyLifecycleCandidate(root, ipc, 'd897b98f5f4d6633b32e148e65186a0669bacc05',
    handler.replace('services.sqliteService.assertPendingDestination(destination);', 'void destination;')), /exact P2A-T02 R2/);
  assert(baseline.startsWith('51e21d1'));
  console.log('PASS T02 R2 static mutations: provenance, coordinator admission, schema metadata and raw external error bypass rejected');
}

async function run(temporary, reference, preceding) {
  fs.mkdirSync(temporary, { recursive: true });
  integrity();
  await provenance(temporary);
  await verifyProvenanceMutation(temporary);
  await migrationIntegrity(temporary);
  await strictWorkloads(temporary, reference, preceding);
  await strictRecoveryAndFaults(temporary);
  await require('./configuration-tests')(temporary);
  console.log(completion);
}

module.exports = { run, completion, strictCompletion };
