const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const service = name => require('../dist/main/main/services/' + name);
const handlers = new Map();
require.cache[require.resolve('electron')] = { exports: {
  app: { getVersion: () => '1.0.0' }, ipcMain: { handle: (key, fn) => handlers.set(key, fn) },
} };
service('logger-service').getLogger = () => ({ info() {}, success() {}, warn() {}, error() {} });
const { AppDirectoryManager } = service('app-directory-manager');
const { SQLiteService } = service('sqlite-service');
const { ConfigManager } = service('config-manager');
const { MaintenanceService } = service('maintenance-service');
const { MonitoringLifecycle } = service('monitoring-lifecycle');
const { restoreJournal } = service('restore-journal');
const { discoverDestination } = service('export-destination');
const { registerIPCHandlers } = require('../dist/main/main/ipc-handlers');
const call = (name, arg) => handlers.get(name)(null, arg);
const root = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'maintenance-'));
process.env.PORTABLE_EXECUTABLE_DIR = root;
const dirs = new AppDirectoryManager();
const sqlite = new SQLiteService(dirs, true);
const config = new ConfigManager(dirs);
const lifecycle = new MonitoringLifecycle();
const engine = { getState: () => 'IDLE', setStateChangeCallback() {}, setStatsUpdateCallback() {},
  runExclusive: fn => lifecycle.claimExclusive(fn) };
const destination = discoverDestination('synthetic', { spreadsheetId: 'synthetic', sheets: [{ properties: { title: 'MASTER', sheetId: 0 } }] });
const maintenance = new MaintenanceService(dirs, sqlite, config, { localDestination: () => destination }, {}, engine);
registerIPCHandlers({ monitoringEngine: engine, maintenanceService: maintenance, configManager: config, appDirManager: dirs });

async function run() {
  const { verifyLifecycleCandidate } = require('./support/p2a-t06/integrity');
  const index = 'src/main/index.ts';
  const source = fs.readFileSync(path.join(__dirname, '..', index), 'utf8');
  verifyLifecycleCandidate(path.resolve(__dirname, '..'), index, 'a45323b775ce6a416c1c6459c18053a95333c6dc', source);
  assert.throws(() => verifyLifecycleCandidate(path.resolve(__dirname, '..'), index, 'a45323b775ce6a416c1c6459c18053a95333c6dc',
    source.replace('restoreJournal(appDirManager).recover();', '')), /exact P2A-T05/);
  if (process.argv[3] === 'migration') {
    const db = new (require('better-sqlite3'))(dirs.getDatabasePath());
    const migration = new (service('database-migration').DatabaseMigration)(db);
    const upgrade = migration.migrations[2].up;
    migration.migrations[2].up = connection => {
      upgrade(connection);
      assert(connection.inTransaction);
      process.kill(process.pid, 'SIGKILL');
    };
    await migration.migrate();
    throw new Error('Missing migration interruption');
  }
  if (process.argv[3] === 'rollback') {
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (from === dirs.getConfigDir()) process.kill(process.pid, 'SIGKILL');
    };
    restoreJournal(dirs).recover();
    throw new Error('Missing rollback interruption');
  }
  await sqlite.initialize();
  if (process.argv[2]) {
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to === dirs.getConfigDir()) process.kill(process.pid, 'SIGKILL');
    };
    await maintenance.restoreBackup(process.argv[3]);
    throw new Error('Missing interruption');
  }
  config.commitConfiguration({ googleSheets: { spreadsheetId: 'synthetic', worksheetName: 'MASTER',
    credentialJsonPath: 'unused' } }, undefined, Buffer.from('{"client_email":"fixture","private_key":"synthetic"}'));
  await require('./support/p2a-t06/marker-tests')(sqlite, destination, maintenance, call);
  const backup = sqlite.getDb().backup;
  sqlite.getDb().backup = async () => { throw new Error('injected'); };
  try {
    assert.equal((await call('maintenance:backup-create', 'full')).success, false);
    assert.deepEqual(fs.readdirSync(dirs.getBackupsDir()), []);
  } finally { sqlite.getDb().backup = backup; }
  const active = lifecycle.reserve();
  for (const name of ['backup-create', 'backup-restore', 'cleanup-execute', 'vacuum', 'analyze', 'reindex', 'resume-reset']) {
    assert.equal((await call('maintenance:' + name, 'full')).success, false);
  }
  await lifecycle.track(active, Promise.resolve());
  const creating = call('maintenance:backup-create', 'full');
  assert.throws(() => lifecycle.reserve());
  assert.equal((await call('config:save-app', {})).success, false);
  const result = await creating;
  assert(result.success, result.error);
  const full = result.data.path;
  const dbOnly = (await maintenance.createBackup('db-only')).path;
  await maintenance.setResumeMarker('ABCDEF01');
  const changed = { ...config.loadConfiguration().appConfig, panelUrl: 'changed' };
  config.commitConfiguration({ appConfig: changed });
  await assert.rejects(maintenance.restoreBackup(dbOnly));
  const original = config.loadConfiguration().revision;
  const unchanged = async () => {
    assert.equal(await maintenance.getResumeMarker(), 'ABCDEF01');
    assert.equal(config.loadConfiguration().revision, original);
  };
  const key = path.join(full, 'config', 'credential.json');
  const bytes = fs.readFileSync(key);
  fs.writeFileSync(key, 'bad');
  await assert.rejects(maintenance.restoreBackup(full));
  fs.writeFileSync(key, bytes);
  await unchanged();
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (to === dirs.getConfigDir() && path.basename(from) === 'config') throw new Error('injected');
    rename(from, to);
  };
  try { await assert.rejects(maintenance.restoreBackup(full), /injected/); }
  finally { fs.renameSync = rename; }
  await unchanged();
  sqlite.close();
  const child = spawnSync(process.execPath, [__filename, root, full], { timeout: 15000, encoding: 'utf8' });
  assert.equal(child.signal, 'SIGKILL', child.stderr);
  // A second crash after moving the replacement config leaves a nonempty
  // discard directory. Startup recreates config before replaying the journal.
  const rollback = spawnSync(process.execPath, [__filename, root, 'rollback'], { timeout: 15000, encoding: 'utf8' });
  assert.equal(rollback.signal, 'SIGKILL', rollback.stderr);
  restoreJournal(new AppDirectoryManager()).recover();
  restoreJournal(dirs).recover();
  await sqlite.initialize();
  await unchanged();
  await maintenance.restoreBackup(full);
  assert(!sqlite.isReady());
  assert.match((await call('config:save-app', changed)).error, /Restart required/);
  await sqlite.initialize();
  assert.equal(await maintenance.getResumeMarker(), null);
  assert.notEqual(config.loadConfiguration().appConfig.panelUrl, 'changed');
  const legacy = path.join(root, 'legacy');
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy, 'manifest.json'), JSON.stringify({ mode: 'db-only',
    version: '1.0.0', contents: ['monitoring.db'], createdAt: new Date().toISOString() }));
  const dbFile = path.join(legacy, 'monitoring.db');
  fs.writeFileSync(dbFile, 'bad database');
  await assert.rejects(maintenance.restoreBackup(legacy));
  const db = new (require('better-sqlite3'))(dbFile + '.new');
  new (service('database-migration').DatabaseMigration)(db).migrations[0].up(db);
  db.exec('UPDATE schema_version SET version=99');
  await db.backup(dbFile + '.future');
  fs.renameSync(dbFile + '.future', dbFile);
  await assert.rejects(maintenance.restoreBackup(legacy));
  assert(sqlite.isReady());
  db.exec('UPDATE schema_version SET version=1');
  const migrationRoot = path.join(root, 'migration');
  process.env.PORTABLE_EXECUTABLE_DIR = migrationRoot;
  const historical = new AppDirectoryManager();
  process.env.PORTABLE_EXECUTABLE_DIR = root;
  db.exec("INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,process_date,filter_profile) VALUES ('legacy','u','n',1,'2000-01-01','p')");
  await db.backup(historical.getDatabasePath());
  db.exec('DELETE FROM transactions');
  db.close();
  const crash = spawnSync(process.execPath, [__filename, migrationRoot, 'migration'], { timeout: 15000, encoding: 'utf8' });
  assert.equal(crash.signal, 'SIGKILL', crash.stderr);
  const recovered = new (require('better-sqlite3'))(historical.getDatabasePath());
  try {
    const version = () => recovered.prepare('SELECT version FROM schema_version').pluck().get();
    assert.equal(version(), 1);
    const prior = recovered.prepare('SELECT * FROM transactions').get();
    assert.equal(prior.transaction_fingerprint, 'legacy');
    await new (service('database-migration').DatabaseMigration)(recovered).migrate();
    assert.equal(version(), 3);
    const row = recovered.prepare('SELECT * FROM transactions').get();
    for (const key of Object.keys(prior)) assert.equal(row[key], prior[key]);
    assert.equal(row.spreadsheet_id, null);
    assert.equal(row.export_status, 'pending');
  } finally { recovered.close(); }
  fs.renameSync(dbFile + '.new', dbFile);
  await maintenance.restoreBackup(legacy);
  await sqlite.initialize();
  assert.equal(sqlite.getDb().prepare('SELECT version FROM schema_version').get().version, 3);
  // Recreate the IPC services after the restore restart boundary.
  const current = new MaintenanceService(dirs, sqlite, config, { localDestination: () => destination }, {}, engine);
  registerIPCHandlers({ monitoringEngine: engine, maintenanceService: current, configManager: config, appDirManager: dirs });
  const run = lifecycle.reserve();
  const transaction = { userName: 'fixture', exportStatus: 'pending', accountNumber: '0', amount: 1, processDate: '2001-01-01 00:00:00',
    createdAt: '2001-01-01 00:00:00', filterProfile: 'test', transactionFingerprint: 'a'.repeat(40) };
  await sqlite.claimTransaction(transaction, destination);
  transaction.amount = 999;
  const intent = sqlite.durableExport().prepare(destination, 2, await sqlite.getPendingExports(destination));
  assert.deepEqual(intent.rows[0].payload, ['fixture', 1, 'AAAAAAAA', '2001-01-01 00:00:00']);
  const snapshotBytes = () => sqlite.getDb().prepare('SELECT payload FROM export_snapshots').pluck().get();
  const frozen = snapshotBytes();
  const revision = config.loadConfiguration().revision;
  async function blocked() {
    for (const channel of ['google:save-config', 'google:test-connection', 'config:import',
      'maintenance:resume-reset', 'maintenance:backup-create', 'maintenance:backup-restore']) {
      assert.match((await call(channel, full)).error, /lifecycle must be settled/, channel);
    }
    assert.equal(config.loadConfiguration().revision, revision);
    assert.equal(snapshotBytes(), frozen);
  }
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  const write = lifecycle.write(async admission => {
    entered();
    await gate;
    assert.throws(() => admission.check(), /closed/);
    throw new Error('synthetic worker rejection');
  });
  const worker = assert.rejects(lifecycle.track(run, write), /synthetic worker rejection/);
  await started;
  await blocked();
  let settled = false;
  const stop = lifecycle.stop(() => {}, () => { settled = true; });
  assert(run.controller.signal.aborted);
  await blocked();
  assert(!settled);
  release();
  await Promise.all([worker, stop]);
  assert(settled);
  assert.equal((await call('maintenance:resume-reset')).success, false);
  for (const state of ['PREPARED', 'UNRESOLVED']) {
    if (state === 'UNRESOLVED') sqlite.durableExport().transition(intent.id, state);
    if (state === 'UNRESOLVED') {
      const active = lifecycle.reserve();
      const task = lifecycle.track(active, new Promise(resolve => {
        active.controller.signal.addEventListener('abort', resolve, { once: true });
      }));
      let quit = false;
      const restart = lifecycle.restart(() => {}, () => {}, () => { quit = true; });
      assert.throws(() => lifecycle.reserve());
      await Promise.all([restart, task]);
      assert(quit);
      sqlite.close();
      await sqlite.initialize();
      assert.equal(snapshotBytes(), frozen);
      assert.equal(sqlite.getDb().prepare('SELECT state FROM export_intents').pluck().get(), state);
      assert.equal((await sqlite.getPendingExports(destination)).length, 1);
    }
    const evidence = () => ['app_state','transactions','export_snapshots','export_intents','export_intent_rows']
      .map(table => sqlite.getDb().prepare('SELECT * FROM ' + table).all());
    const before = evidence();
    await assert.rejects(maintenance.setResumeMarker('ABCDEF01'), /Unresolved/);
    await assert.rejects(maintenance.resetResumeMarker(), /Unresolved/);
    assert.deepEqual(evidence(), before);
  }
  sqlite.getDb().exec(`INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,process_date,filter_profile,export_status)
    VALUES ('old','u','n',1,'2000-01-01','p','exported'),('pending','u','n',1,'2000-01-01','p','pending')`);
  assert.equal((await maintenance.cleanupPreview(30)).transactionsToDelete, 1);
  await assert.rejects(maintenance.cleanupExecute(-1));
  sqlite.getDb().exec("CREATE TEMP TRIGGER reject_cleanup BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT,'injected'); END");
  await assert.rejects(maintenance.cleanupExecute(30), /injected/);
  sqlite.getDb().exec('DROP TRIGGER reject_cleanup');
  assert.equal((await maintenance.cleanupExecute(30)).deleted, 1);
  await assert.rejects(maintenance.restoreBackup(full));
  const snapshot = (await maintenance.createBackup('full')).path;
  const saved = new (require('better-sqlite3'))(path.join(snapshot, 'monitoring.db'), { readonly: true });
  for (const table of ['transactions','export_snapshots','export_intents','export_intent_rows']) {
    const query = 'SELECT * FROM ' + table;
    assert.deepEqual(saved.prepare(query).all(), sqlite.getDb().prepare(query).all());
    assert.equal(saved.prepare(query).all().length, table === 'transactions' ? 2 : 1);
  }
  // Restore into a fresh installation and confirm that the archive is
  // self-contained even when the local credential path changes.
  process.env.PORTABLE_EXECUTABLE_DIR = path.join(root, 'other');
  const other = new AppDirectoryManager();
  const restored = new SQLiteService(other, true);
  const settings = new ConfigManager(other);
  await restored.initialize();
  try {
    const service = new MaintenanceService(other, restored, settings, { localDestination: () => destination }, {}, engine);
    await service.restoreBackup(snapshot);
    await restored.initialize();
    const credential = settings.loadConfiguration().googleSheets.credentialJsonPath;
    assert.equal(path.dirname(credential), other.getConfigDir());
    assert.deepEqual(fs.readFileSync(credential), bytes);
    for (const table of ['transactions','export_snapshots','export_intents','export_intent_rows']) {
      const query = 'SELECT * FROM ' + table;
      assert.deepEqual(restored.getDb().prepare(query).all(), saved.prepare(query).all());
    }
    // A synthetic acknowledgement exercises only the local commit boundary.
    const store = restored.durableExport();
    assert.throws(() => store.finalize(intent.id, destination));
    store.acknowledge(intent.id);
    const db = restored.getDb();
    db.exec("CREATE TEMP TRIGGER interrupt_marker BEFORE INSERT ON app_state BEGIN SELECT RAISE(ABORT,'marker fault'); END");
    assert.throws(() => store.finalize(intent.id, destination), /marker fault/);
    assert.equal(db.prepare('SELECT state FROM export_intents').pluck().get(), 'ACKNOWLEDGED');
    assert.equal(db.prepare("SELECT count(*) FROM transactions WHERE export_status='pending'").pluck().get(), 2);
    assert.equal(await service.getResumeMarker(), null);
    restored.close();
    await restored.initialize();
    for (let i = 0; i < 2; i++) restored.durableExport().finalize(intent.id, destination);
    assert.equal(await service.getResumeMarker(), 'AAAAAAAA');
    assert.equal(restored.getDb().prepare('SELECT payload FROM export_snapshots').pluck().get(), frozen);
    assert.deepEqual(restored.getDb().prepare("SELECT transaction_fingerprint FROM transactions WHERE export_status='pending'").pluck().all(), ['pending']);
  } finally {
    restored.close();
    saved.close();
  }
  await require('./support/p2a-t07/issued-write')(root);
  console.log('PASS T07 interrupted migration and rollback, STOP, restart, restored evidence and atomic marker retry');
  console.log('PASS maintenance ownership, WAL backup, protected cleanup, failed restore, SIGKILL recovery, full restore and v1 migration');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  sqlite.close();
  if (!process.argv[2]) fs.rmSync(root, { recursive: true, force: true });
});
