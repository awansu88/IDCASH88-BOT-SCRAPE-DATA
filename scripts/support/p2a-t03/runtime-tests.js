const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dist = path.resolve(__dirname, '../../../dist/main/main');
require(path.join(dist, 'services/logger-service')).getLogger = () => ({ info() {}, success() {}, warn() {}, error() {} });
const { SQLiteService } = require(path.join(dist, 'services/sqlite-service'));
const { GoogleSheetsService } = require(path.join(dist, 'services/google-sheets-service'));
const { PendingExportRecovery } = require(path.join(dist, 'services/pending-export-recovery'));
const { WriteAdmissionClosed } = require(path.join(dist, 'services/monitoring-lifecycle'));
const { discoverDestination } = require(path.join(dist, 'services/export-destination'));
const spreadsheetId = 'SYNTHETIC_T03';
const metadata = sheetId => ({ spreadsheetId, sheets: [{ properties: { title: 'MASTER', sheetId } }] });
const a = discoverDestination(spreadsheetId, metadata(0));
const b = discoverDestination(spreadsheetId, metadata(2));
const make = (character, createdAt = '2026-01-02 20:00:00') => ({
  userName: 'synthetic-user', amount: 25, processDate: '2026-01-01 10:00:00', createdAt,
  accountNumber: 'synthetic-account', filterProfile: 'synthetic-profile', exportStatus: 'pending',
  transactionFingerprint: character.repeat(40),
});

async function open(filename) {
  const sqlite = new SQLiteService({ getDatabasePath: () => filename }, true);
  await sqlite.initialize();
  return sqlite;
}

function fixture(sqlite, options = {}) {
  const remote = options.remote ?? [];
  const sheets = new GoogleSheetsService({});
  sheets.currentConfig = { spreadsheetId };
  let metadataCalls = 0;
  let sends = 0;
  let holds = 0;
  let checks = 0;
  const admission = { check() {
    if (++checks === options.closeAdmissionAt) throw new WriteAdmissionClosed();
  }, unresolved() { holds++; } };
  sheets.sheetsClient = { spreadsheets: {
    get: async () => ({ data: metadata(metadataCalls++ ? (options.sheetId ?? 0) : 0) }),
    values: {
      async batchGetByDataFilter({ requestBody }) {
        if (options.readError) throw new Error('synthetic read error');
        const [{ gridRange }] = requestBody.dataFilters;
        const values = remote.slice(gridRange.startRowIndex - 1,
          gridRange.endRowIndex === undefined ? undefined : gridRange.endRowIndex - 1);
        if (options.formulaEvaluatesEmpty && requestBody.valueRenderOption === 'UNFORMATTED_VALUE') {
          values[0] = [''];
        }
        return { data: { spreadsheetId, valueRanges: [{ dataFilters: requestBody.dataFilters, valueRange: { values } }] } };
      },
      async batchUpdateByDataFilter({ requestBody }, transport) {
        sends++;
        const [request] = requestBody.data;
        const { gridRange } = request.dataFilter;
        assert.equal(requestBody.valueInputOption, 'USER_ENTERED');
        assert.deepEqual(transport, { retry: false });
        assert.equal(gridRange.sheetId, 0);
        assert.equal(gridRange.startColumnIndex, 1);
        assert.equal(gridRange.endColumnIndex, 5);
        assert.equal(sqlite.getDb().prepare('SELECT state FROM export_intents ORDER BY rowid DESC LIMIT 1').get().state, 'UNRESOLVED');
        if (options.timeout) throw new Error('synthetic ambiguous disconnect');
        const visible = options.partial ? request.values.slice(0, 1) : request.values;
        visible.forEach((row, index) => { remote[gridRange.startRowIndex - 1 + index] = row; });
        if (options.ackError || options.partial) return { data: { spreadsheetId, responses: [{}] } };
        return { data: { spreadsheetId, responses: [{
          dataFilter: request.dataFilter, updatedRows: request.values.length, updatedColumns: 4,
          updatedCells: request.values.length * 4, updatedRange: 'MASTER!B' + (gridRange.startRowIndex + 1) + ':E' + gridRange.endRowIndex,
        }] } };
      },
    },
  } };
  const Recovery = options.Recovery ?? PendingExportRecovery;
  const recovery = new Recovery(sqlite, sheets);
  let context;
  return { remote, sheets, async recover() {
    context ??= await sheets.verifyDestination();
    return recovery.recover({ force: true, destination: context, admission });
  },
    sends: () => sends, holds: () => holds };
}

function historicalV2(filename) {
  const { v1 } = require('../p2a-t02/destination-tests');
  return v1(filename, [make('a'), { ...make('b'), exportStatus: 'exported' }, make('e')]);
}

async function child(flag, filename) {
  const sqlite = await open(filename);
  if (flag === '--historical-mutation') {
    const source = fs.readFileSync(path.join(dist, 'services/durable-export-store.js'), 'utf8');
    assert(source.includes('hasHistoricalPending() {'));
    const Module = require('node:module');
    const file = path.join(dist, 'services/durable-export-store.js');
    const isolated = new Module(file, module);
    isolated.filename = file;
    isolated.paths = Module._nodeModulePaths(path.dirname(file));
    isolated._compile(source.replace('hasHistoricalPending() {', 'hasHistoricalPending() { return false;'), file);
    const store = new isolated.exports.DurableExportStore(sqlite.getDb());
    assert.throws(() => assert.equal(store.hasHistoricalPending(), true), /false !== true/);
    sqlite.close();
    return;
  }
  const store = sqlite.durableExport();
  const intent = store.prepare(a, 2, await sqlite.getPendingExports(a));
  if (flag === '--child-admitted') store.transition(intent.id, 'UNRESOLVED');
  process.kill(process.pid, 'SIGKILL');
}

async function run(approved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't03-runtime-'));
  try {
    const file = path.join(dir, 'fresh.db');
    let sqlite = await open(file);
    assert.equal(await sqlite.claimTransaction(make('a'), a), true);
    assert.equal(await sqlite.claimTransaction(make('a', 'different'), b), false);
    let db = sqlite.getDb();
    const before = db.prepare('SELECT panel_created_at, created_at FROM transactions').get();
    assert.equal(before.panel_created_at, make('a').createdAt);
    assert.notEqual(before.created_at, before.panel_created_at);
    assert.throws(() => db.exec("UPDATE export_snapshots SET payload='[]'"), /immutable/);
    assert.throws(() => db.exec("DELETE FROM transactions WHERE export_status='pending'"), /protected/);
    sqlite.close();
    sqlite = await open(file);
    assert.deepEqual(sqlite.getDb().prepare('SELECT panel_created_at, created_at FROM transactions').get(), before);
    assert.equal(await sqlite.claimTransaction(make('b', ''), a), true);
    sqlite.getDb().exec(`CREATE TEMP TRIGGER synthetic_snapshot_fault BEFORE INSERT ON export_snapshots
      BEGIN SELECT RAISE(ABORT,'synthetic snapshot fault'); END`);
    await assert.rejects(sqlite.claimTransaction(make('e'), a), /synthetic snapshot fault/);
    assert.equal(sqlite.getDb().prepare('SELECT 1 FROM transactions WHERE transaction_fingerprint=?').get('e'.repeat(40)), undefined);
    sqlite.getDb().exec('DROP TRIGGER synthetic_snapshot_fault');
    assert.throws(() => sqlite.assertBackupRestoreSafe(), /requires reconciliation/);
    const newExport = fixture(sqlite);
    assert.equal((await newExport.recover()).reconciled, 2);
    assert.deepEqual(newExport.remote, ['a', 'b'].map(letter => [make(letter).userName,
      make(letter).amount, letter.toUpperCase().repeat(8), make(letter).processDate]));
    db = sqlite.getDb();
    assert.equal(db.prepare('SELECT panel_created_at FROM transactions WHERE transaction_fingerprint=?').get('b'.repeat(40)).panel_created_at, null);
    const id = db.prepare("SELECT id FROM export_intents WHERE state='FINALIZED'").get().id;
    sqlite.durableExport().finalize(id, a);
    assert.equal(await sqlite.getResumeMarker(a), 'BBBBBBBB');
    assert.equal(await sqlite.getResumeMarker(b), null);
    assert.throws(() => db.exec('UPDATE export_intent_rows SET target_row=3'), /immutable/);
    sqlite.close();
    console.log('PASS T03 immutable metadata and typed B:E, numeric worksheet zero, atomic finalization and repeat');

    const historicalFile = path.join(dir, 'historical.db');
    const old = historicalV2(historicalFile);
    if (approved) {
      const approvedDist = path.join(approved, 'dist/main/main/services');
      require(path.join(approvedDist, 'logger-service')).getLogger = () => ({ info() {} });
      const { DatabaseMigration } = require(path.join(approvedDist, 'database-migration'));
      await new DatabaseMigration(old).migrate();
      old.prepare("UPDATE transactions SET spreadsheet_id=?,worksheet_id=0,worksheet_title='MASTER',binding_version=1 WHERE transaction_fingerprint=?")
        .run(spreadsheetId, 'a'.repeat(40));
      assert.equal(old.prepare('SELECT version FROM schema_version').get().version, 2);
    }
    old.close();
    sqlite = await open(historicalFile);
    const oldRows = sqlite.getDb().prepare('SELECT * FROM transactions ORDER BY id').all();
    if (!approved) sqlite.assignLegacyDestination({ approved: true, verifiedDestination: a, fingerprints: ['a'.repeat(40)] });
    await sqlite.claimTransaction(make('c'), a);
    sqlite.close();
    sqlite = await open(historicalFile);
    for (const remote of [[], [['wrong', 15, 'AAAAAAAA', 'wrong']], [['synthetic-user', 25, 'AAAAAAAA', make('a').processDate]]]) {
      const historical = fixture(sqlite, { remote });
      assert.equal((await historical.recover()).failureClass, 'SHEETS_APPEND');
      assert.equal(historical.holds(), 1);
      assert.equal(historical.sends(), 0);
      assert.equal(await sqlite.getResumeMarker(a), null);
    }
    assert.throws(() => sqlite.assertPendingDestination(b), /unresolved or different/);
    assert.throws(() => sqlite.assertPendingDestination(a), /unresolved or different/);
    assert.deepEqual(sqlite.getDb().prepare("SELECT * FROM transactions WHERE export_status='exported'").get(), oldRows[1]);
    sqlite.close();
    const mutant = spawnSync(process.execPath, [__filename, '--historical-mutation', historicalFile], { env: process.env, encoding: 'utf8' });
    assert.equal(mutant.status, 0, mutant.stderr);
    console.log('PASS T03 historical absent, colliding and conflicting key HOLD after reopen, mixed/unbound blocking, historical exported preservation and behavioral bypass');

    for (const [mode, expected] of [['--child-prepared', 'PREPARED'], ['--child-admitted', 'UNRESOLVED']]) {
      const crashFile = path.join(dir, expected + '.db');
      sqlite = await open(crashFile);
      await sqlite.claimTransaction(make('d'), a);
      sqlite.close();
      const dead = spawnSync(process.execPath, [__filename, mode, crashFile], { env: process.env, encoding: 'utf8' });
      assert.equal(dead.signal, 'SIGKILL', dead.stderr);
      sqlite = await open(crashFile);
      assert.equal(sqlite.durableExport().active(a).state, expected);
      const afterCrash = fixture(sqlite);
      await afterCrash.recover();
      assert.equal(afterCrash.sends(), expected === 'PREPARED' ? 1 : 0);
      assert.equal(afterCrash.holds(), expected === 'PREPARED' ? 0 : 1);
      if (expected === 'UNRESOLVED') {
        afterCrash.remote.push(['synthetic-user', 25, 'DDDDDDDD', make('d').processDate]);
        const late = await afterCrash.recover();
        assert.equal(late.alreadyRemote, 1);
        assert.equal(afterCrash.sends(), 0);
      }
      sqlite.close();
    }
    console.log('PASS T03 real SIGKILL before and after send boundary, conservative empty read and late exact recovery');

    sqlite = await open(path.join(dir, 'before-intent.db'));
    await sqlite.claimTransaction(make('a'), a);
    sqlite.getDb().exec(`CREATE TEMP TRIGGER intent_fault BEFORE INSERT ON export_intents
      BEGIN SELECT RAISE(ABORT,'synthetic intent fault'); END`);
    const beforeIntent = fixture(sqlite);
    await beforeIntent.recover();
    assert.equal(beforeIntent.sends(), 0);
    assert.equal(sqlite.durableExport().active(a), undefined);
    sqlite.getDb().exec('DROP TRIGGER intent_fault');
    const beforeAdmission = fixture(sqlite, { closeAdmissionAt: 4 });
    assert.equal((await beforeAdmission.recover()).skipped, 'STOPPED');
    assert.equal(beforeAdmission.sends(), 0);
    assert.equal(sqlite.getDb().prepare("SELECT state FROM export_intents").get().state, 'NOT_SENT');
    assert.equal((await fixture(sqlite).recover()).reconciled, 1);
    sqlite.close();

    sqlite = await open(path.join(dir, 'send-boundary-mutant.db'));
    await sqlite.claimTransaction(make('a'), a);
    const filename = path.join(dist, 'services/pending-export-recovery.js');
    const compiled = fs.readFileSync(filename, 'utf8');
    const admissionBoundary = "store.transition(intent.id, 'UNRESOLVED');";
    assert(compiled.includes(admissionBoundary));
    const Module = require('node:module');
    const mutantRecovery = new Module(filename, module);
    mutantRecovery.filename = filename;
    mutantRecovery.paths = Module._nodeModulePaths(path.dirname(filename));
    mutantRecovery._compile(compiled.replace(admissionBoundary, 'void intent;'), filename);
    const attempted = fixture(sqlite, { Recovery: mutantRecovery.exports.PendingExportRecovery });
    const outcome = await attempted.recover();
    assert.throws(() => assert.equal(outcome.reconciled, 1), /0 !== 1/);
    assert.equal(attempted.sends(), 1);
    assert.equal(sqlite.durableExport().active(a).state, 'PREPARED');
    sqlite.close();
    console.log('PASS T03 failed intent persistence, STOP before admission and behavioral pre-send mutation');

    for (const [label, remote] of [
      ['occupied', [[null, 15]]], ['key-collision', [['other', 15, 'AAAAAAAA']]], ['formula', [['', null, null, '=1']]]
    ]) {
      sqlite = await open(path.join(dir, label + '.db'));
      await sqlite.claimTransaction(make('a'), a);
      const unsafe = fixture(sqlite, { remote, formulaEvaluatesEmpty: label === 'formula' });
      await unsafe.recover();
      assert.equal(unsafe.holds(), 1);
      assert.equal(unsafe.sends(), 0);
      sqlite.close();
    }

    sqlite = await open(path.join(dir, 'local-collision.db'));
    await sqlite.claimTransaction(make('a'), a);
    await sqlite.claimTransaction({ ...make('a'), transactionFingerprint: 'a'.repeat(8) + '9'.repeat(32) }, a);
    const collision = fixture(sqlite);
    await collision.recover();
    assert.equal(collision.sends(), 0);
    assert.equal(collision.holds(), 1);
    sqlite.close();

    for (const [label, stage] of [['status', 'UPDATE ON transactions'], ['marker', 'INSERT ON app_state']]) {
      const filename = path.join(dir, 'fault-after-ack-' + label + '.db');
      sqlite = await open(filename);
      await sqlite.claimTransaction(make('a'), a);
      sqlite.getDb().exec(`CREATE TEMP TRIGGER settle_fault BEFORE ${stage}
        BEGIN SELECT RAISE(ABORT,'synthetic finalization failure'); END`);
      const attempt = fixture(sqlite);
      await attempt.recover();
      assert.equal(attempt.sends(), 1);
      assert.equal(attempt.holds(), 1);
      assert.equal(await sqlite.getPendingExportCount(), 1);
      assert.equal(await sqlite.getResumeMarker(a), null);
      assert.equal(sqlite.durableExport().active(a).state, 'ACKNOWLEDGED');
      sqlite.close();
      sqlite = await open(filename);
      const after = fixture(sqlite, { remote: attempt.remote });
      assert.equal((await after.recover()).reconciled, 1);
      assert.equal(after.sends(), 0);
      assert.equal(await sqlite.getResumeMarker(a), 'AAAAAAAA');
      sqlite.close();
    }
    console.log('PASS T03 admission and settlement: occupied/formula cells, V1 collisions, atomic snapshot and finalization faults, restore guard');

    for (const options of [{ timeout: true }, { partial: true }, { ackError: true }, { sheetId: 2 }]) {
      sqlite = await open(path.join(dir, 'fault-' + Object.keys(options)[0] + '.db'));
      await sqlite.claimTransaction(make('a'), a);
      await sqlite.claimTransaction(make('b'), a);
      const failure = fixture(sqlite, options);
      const primary = await failure.recover();
      assert.equal(primary.failureClass, 'SHEETS_APPEND');
      assert.equal(await sqlite.getPendingExportCount(), 2);
      assert.equal(await sqlite.getResumeMarker(a), null);
      assert.equal(failure.holds(), 1);
      assert.equal(failure.sends(), options.sheetId ? 0 : 1);
      if (options.partial) {
        await failure.recover();
        assert.equal(failure.sends(), 1);
        assert.equal(await sqlite.getPendingExportCount(), 2);
      }
      sqlite.close();
    }
    console.log('PASS T03 timeout, partial write, incomplete acknowledgement and recreated worksheet safety');

    if (approved) {
      const approvedDist = path.join(approved, 'dist/main/main/services');
      const preceding = require(path.join(approvedDist, 'database-migration'));
      const { DatabaseMigration } = require(path.join(dist, 'services/database-migration'));
      const rollbackDb = historicalV2(path.join(dir, 'v3-rollback.db'));
      await new preceding.DatabaseMigration(rollbackDb).migrate();
      const schema = () => rollbackDb.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all();
      const rows = () => rollbackDb.prepare('SELECT * FROM transactions ORDER BY id').all();
      const original = { schema: schema(), rows: rows() };
      const exec = rollbackDb.exec.bind(rollbackDb);
      let injected = false;
      rollbackDb.exec = statement => {
        if (statement.startsWith('CREATE TABLE export_intents')) {
          assert(rollbackDb.inTransaction);
          assert(rollbackDb.prepare("SELECT 1 FROM sqlite_schema WHERE name='export_snapshots'").get());
          injected = true;
          throw new Error('synthetic migration fault after snapshot table');
        }
        return exec(statement);
      };
      await assert.rejects(new DatabaseMigration(rollbackDb).migrate(), /synthetic migration fault/);
      assert(injected);
      assert.deepEqual({ schema: schema(), rows: rows() }, original);
      assert.equal(rollbackDb.prepare('SELECT version FROM schema_version').get().version, 2);
      rollbackDb.close();
      console.log('PASS T03 transactional V3 migration rollback after additive ALTER and snapshot table');
    }

    const incompatible = path.join(dir, 'incompatible-v3.db');
    sqlite = await open(incompatible);
    await sqlite.claimTransaction(make('a'), a);
    sqlite.getDb().exec('DROP TRIGGER intent_update_guard');
    sqlite.close();
    const beforeReject = fs.readFileSync(incompatible);
    await assert.rejects(sqlite.initialize(), /schema could not be verified/);
    assert.equal(sqlite.isReady(), false);
    assert.deepEqual(fs.readFileSync(incompatible), beforeReject);
    console.log('PASS T03 V3 schema guard removal rejected and database preserved');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { run, open, make, fixture, a };
if (require.main === module) {
  const execution = process.argv[2]?.startsWith('--') ? child(process.argv[2], process.argv[3]) : run(process.argv[2]);
  execution.catch(error => { console.error(error); process.exitCode = 1; });
}
