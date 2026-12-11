const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const Database = require('better-sqlite3');
const { current } = require('../../verify-page-performance');
const { v1, make } = require('../p2a-t02/destination-tests');

const cases = [
  ['mandatory column', "ALTER TABLE transactions ADD COLUMN extra TEXT NOT NULL", "claim"],
  ['restrictive CHECK', 'ALTER TABLE transactions ADD CHECK (amount > 100)', 'claim'],
  ['extra UNIQUE', 'CREATE UNIQUE INDEX extra ON transactions(user_id)', 'duplicate user'],
  ['rejecting trigger', "CREATE TRIGGER extra BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT,'blocked'); END", 'claim'],
  ['modifying trigger', 'CREATE TRIGGER extra AFTER INSERT ON transactions BEGIN UPDATE transactions SET amount=99 WHERE id=NEW.id; END', 'claim'],
  ['metadata CHECK', "ALTER TABLE app_state ADD CHECK(value <> 'NEW')", 'marker'],
  ['metadata UNIQUE', 'CREATE UNIQUE INDEX extra ON app_state(value)', 'marker'],
  ['generated column', 'ALTER TABLE transactions ADD COLUMN extra TEXT GENERATED ALWAYS AS (user_id) VIRTUAL', 'claim'],
  ['additional table', 'CREATE TABLE unexpected (id INTEGER)', 'claim'],
  ['partial index', 'CREATE INDEX extra ON transactions(user_id) WHERE amount > 0', 'claim'],
  ['foreign key', 'ALTER TABLE transactions ADD FOREIGN KEY(user_id) REFERENCES app_state(key)', 'claim'],
  ['expression index', 'CREATE INDEX extra ON transactions(json_extract(user_id,\'$.name\'))', 'claim'],
];
// SQLite cannot add a standalone CHECK. Recreate only the empty isolated fixture
// with an additional declaration, retaining the original supported core schema.
function perturb(db, statement) {
  const check = /^ALTER TABLE (\w+) ADD ((?:CHECK|FOREIGN KEY).*)$/.exec(statement);
  if (!check) return db.exec(statement);
  const [, table, constraint] = check;
  const ddl = db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(table).sql;
  db.exec(`ALTER TABLE ${table} RENAME TO preceding`);
  db.exec(ddl.replace(/\)\s*$/, ', ' + constraint + ')'));
  db.exec(`INSERT INTO ${table} SELECT * FROM preceding; DROP TABLE preceding`);
}

function snapshot(db) {
  return {
    schema: db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY name').all(),
    data: ['transactions', 'app_state', 'schema_version'].map(table => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()),
  };
}

async function operation(sqlite, kind, discoverDestination) {
  const destination = discoverDestination('SYNTHETIC_R3', {
    spreadsheetId: 'SYNTHETIC_R3', sheets: [{ properties: { title: 'MASTER', sheetId: 0 } }],
  });
  if (kind === 'marker') {
    await sqlite.saveResumeMarker('NEW', destination);
    await sqlite.saveResumeMarker('NEW');
    return 'valid markers saved';
  }
  await sqlite.claimTransaction(make('a'), destination);
  if (kind === 'duplicate user') await sqlite.claimTransaction(make('b'), destination);
  const row = sqlite.getDb().prepare('SELECT amount FROM transactions ORDER BY id').get();
  return row.amount === 1 ? 'valid claim preserved' : 'valid claim changed';
}

function buildServices(dist) {
  require(path.join(dist, 'services/logger-service')).getLogger = () => ({
    info() {}, success() {}, warn() {}, error() {},
  });
  return { ...require(path.join(dist, 'services/sqlite-service')), ...require(path.join(dist, 'services/export-destination')) };
}

async function verifyCases(temporary, dist, reproduce = false) {
  const { SQLiteService, discoverDestination } = buildServices(dist);
  for (const [index, [label, ddl, kind]] of cases.entries()) {
    const filename = path.join(temporary, 'admission-' + index + '.db');
    const setup = v1(filename, []);
    perturb(setup, ddl);
    const before = snapshot(setup);
    setup.close();
    const sqlite = new SQLiteService({ getDatabasePath: () => filename }, true);
    if (reproduce) {
      try { await sqlite.initialize(); }
      catch { console.log('R2 ' + label + ': initialization rejected'); continue; }
      let effect;
      try { effect = await operation(sqlite, kind, discoverDestination); }
      catch { effect = 'valid operation rejected'; }
      finally { sqlite.close(); }
      console.log('R2 ' + label + ': initialization accepted; ' + effect);
    } else {
      await assert.rejects(sqlite.initialize(), /schema could not be verified/, label + ': incompatible schema admitted');
      assert.equal(sqlite.isReady(), false, label);
      await assert.rejects(operation(sqlite, 'claim', discoverDestination), /not initialized/);
      const reopened = new Database(filename);
      assert.deepEqual(snapshot(reopened), before);
      reopened.close();
      console.log('PASS R3 rejected ' + label + '; schema and rows preserved');
    }
  }
}

async function rejectExtraV2Trigger(temporary) {
  const { SQLiteService, discoverDestination } = buildServices(current);
  const filename = path.join(temporary, 'additional-v2-trigger.db');
  const sqlite = new SQLiteService({ getDatabasePath: () => filename }, true);
  await sqlite.initialize();
  await operation(sqlite, 'claim', discoverDestination);
  const db = sqlite.getDb();
  db.exec('CREATE TRIGGER extra AFTER INSERT ON transactions BEGIN UPDATE transactions SET amount=99 WHERE id=NEW.id; END');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE type='trigger'").get().count, 3);
  const before = snapshot(db);
  sqlite.close();
  await assert.rejects(sqlite.initialize(), /schema could not be verified/);
  assert.equal(sqlite.isReady(), false);
  await assert.rejects(operation(sqlite, 'claim', discoverDestination), /not initialized/);
  const reopened = new Database(filename);
  try { assert.deepEqual(snapshot(reopened), before); }
  finally { reopened.close(); }
  console.log('PASS R3 rejected extra V2 trigger with both required guards and a persisted claim; schema and rows preserved');
}

async function supported(temporary) {
  const { SQLiteService, discoverDestination } = buildServices(current);
  const filename = path.join(temporary, 'equivalent.db');
  const setup = v1(filename, [make('c', 'exported'), make('d')]);
  const ddl = setup.prepare("SELECT sql FROM sqlite_schema WHERE name='transactions'").get().sql;
  const historical = snapshot(setup).data[0];
  setup.exec('ALTER TABLE transactions RENAME TO preceding');
  setup.exec(ddl.replace('CREATE TABLE', 'create /* equivalent */ table')
    .replace('TEXT NOT NULL UNIQUE', 'TEXT NOT NULL')
    .replace(/\)\s*$/, ', UNIQUE (transaction_fingerprint) )'));
  setup.exec('INSERT INTO transactions SELECT * FROM preceding; DROP TABLE preceding');
  setup.exec('CREATE INDEX lookup ON transactions(user_id)');
  setup.close();

  const sqlite = new SQLiteService({ getDatabasePath: () => filename }, true);
  const verified = spreadsheetId => discoverDestination(spreadsheetId, {
    spreadsheetId, sheets: [{ properties: { title: 'MASTER', sheetId: 0 } }],
  });
  await sqlite.initialize();
  assert.equal(sqlite.isReady(), true);
  const db = sqlite.getDb();
  assert.equal(db.prepare('SELECT version FROM schema_version').get().version, 2);
  assert.deepEqual(db.prepare('SELECT * FROM transactions ORDER BY id').all().map(row => {
    const { spreadsheet_id, worksheet_id, worksheet_title, binding_version, ...original } = row;
    assert.deepEqual([spreadsheet_id, worksheet_id, worksheet_title, binding_version], [null, null, null, null]);
    return original;
  }), historical);
  assert.equal(await sqlite.claimTransaction(make('a'), verified('SYNTHETIC_A')), true);
  assert.equal(await sqlite.claimTransaction(make('a'), verified('SYNTHETIC_B')), false);
  assert.equal(db.prepare("SELECT worksheet_id FROM transactions WHERE binding_version=1").get().worksheet_id, 0);
  assert.throws(() => db.exec('UPDATE transactions SET worksheet_id=2 WHERE binding_version=1'), /immutable/);

  const trigger = db.prepare("SELECT sql FROM sqlite_schema WHERE name='destination_update_guard'").get().sql;
  db.exec('DROP TRIGGER destination_update_guard');
  db.exec(trigger.replace('CREATE TRIGGER', 'create /* equivalent */ trigger').replace('BEFORE UPDATE', 'before\n update'));
  const persisted = snapshot(db);
  sqlite.close();
  for (let iteration = 0; iteration < 2; iteration++) {
    await sqlite.initialize();
    assert.deepEqual(snapshot(sqlite.getDb()), persisted);
    sqlite.close();
  }
  console.log('PASS R3 supported V1/V2, equivalent DDL and trigger formatting, ordinary index, repeated reopen, global uniqueness, worksheet zero and immutable binding');
}

async function rollback(temporary) {
  const { DatabaseMigration } = require(path.join(current, 'services/database-migration'));
  const db = v1(path.join(temporary, 'transactional-rollback.db'), [make('c')]);
  const before = snapshot(db);
  const exec = db.exec.bind(db);
  let faultReached = false;
  db.exec = sql => {
    if (/CREATE TRIGGER destination_update_guard/.test(sql)) {
      assert(db.inTransaction);
      assert(db.pragma('table_xinfo(transactions)').some(column => column.name === 'worksheet_id'));
      faultReached = true;
      throw new Error('Synthetic second guard installation failure');
    }
    return exec(sql);
  };
  try {
    await assert.rejects(new DatabaseMigration(db).migrate(), /schema could not be verified|Synthetic second guard/);
    assert(faultReached);
    assert.deepEqual(snapshot(db), before);
  } finally { db.close(); }
  console.log('PASS R3 injected in-transaction fault after additive ALTER; original V1 schema and rows restored');
}

async function mutations(temporary) {
  const { reviewed } = require('../p1-t01-r2/integrity');
  const { verifyLifecycleCandidate } = require('./integrity');
  const root = path.resolve(__dirname, '../../..');
  const file = 'src/main/services/database-migration.ts';
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const check = 'this.verifyAdditionalSchema(version);';
  verifyLifecycleCandidate(root, file, reviewed, source);
  assert(source.includes(check));
  assert.throws(() => verifyLifecycleCandidate(root, file, reviewed, source.replace(check, 'void version;')), /exact P2A-T02 R3/);

  const filename = path.join(current, 'services/database-migration.js');
  const compiled = fs.readFileSync(filename, 'utf8');
  assert(compiled.includes(check));
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  isolated._compile(compiled.replace(check, 'void version;'), filename);
  const db = v1(path.join(temporary, 'admission-bypass.db'), []);
  const [, ddl] = cases.find(([label]) => label === 'restrictive CHECK');
  perturb(db, ddl);
  try {
    const migration = new isolated.exports.DatabaseMigration(db);
    await assert.rejects(assert.rejects(migration.migrate(), /Unsupported database constraints/), /Missing expected rejection/);
    assert.equal(db.prepare('SELECT version FROM schema_version').get().version, 2);
    const valid = make('a');
    assert.throws(() => db.prepare(`INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,
      process_date,filter_profile) VALUES (?,?,?,?,?,?)`).run(valid.transactionFingerprint, valid.userName,
      valid.accountNumber, valid.amount, valid.processDate, valid.filterProfile), /CHECK constraint failed/);
  } finally { db.close(); }
  console.log('PASS R3 static and behavioral bypass mutations; mutant accepted restricted V1, migrated to V2 and rejected a valid write');
}

const completion = 'P2A-T02 R3 REQUIRED SCHEMA CASES COMPLETED';

async function run(temporary) {
  fs.mkdirSync(temporary, { recursive: true });
  await verifyCases(temporary, current);
  await rejectExtraV2Trigger(temporary);
  await supported(temporary);
  await rollback(temporary);
  await mutations(temporary);
  console.log(completion);
}

module.exports = { run, completion };

if (require.main === module) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-r3-schema-'));
  const execution = process.argv.includes('--reproduce')
    ? verifyCases(temporary, path.resolve(process.argv[2]), true)
    : run(temporary);
  execution
    .catch(error => { console.error(error); process.exitCode = 1; })
    .finally(() => fs.rmSync(temporary, { recursive: true, force: true }));
}
