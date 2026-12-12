const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { spawnSync } = require('node:child_process');
const { current } = require('../../verify-page-performance');
const { ConfigManager } = require(path.join(current, 'services/config-manager'));
const { FilterManager } = require(path.join(current, 'services/filter-manager'));
const { MonitoringLifecycle } = require(path.join(current, 'services/monitoring-lifecycle'));
const { discoverDestination } = require(path.join(current, 'services/export-destination'));
const file = 'configuration-generation.json';
const credential = label => Buffer.from(JSON.stringify({ client_email: 'synthetic-' + label + '@example.invalid', private_key: 'SYNTHETIC_PRIVATE_' + label }));
const sheet = (directory, label) => ({ spreadsheetId: 'SYNTHETIC_' + label, worksheetName: 'MASTER',
  credentialJsonPath: path.join(directory, label + '.json') });
const profiles = label => [{ id: label, name: label, enabled: true, priority: 1 }];
const makeManager = directory => new ConfigManager({
  getAppConfigPath: () => path.join(directory, 'app.config.json'),
  getFilterProfilesPath: () => path.join(directory, 'filter-profiles.json'),
  getGoogleSheetsConfigPath: () => path.join(directory, 'google-sheets.json'),
});

function change(manager, directory, label) {
  return { appConfig: { ...manager.loadConfiguration().appConfig, panelUrl: label },
    filterProfiles: profiles(label), googleSheets: sheet(directory, label) };
}

function assertGeneration(manager, label) {
  const current = manager.loadConfiguration();
  assert.equal(current.appConfig.panelUrl, label);
  assert.equal(current.filterProfiles[0].id, label);
  assert.equal(current.googleSheets.spreadsheetId, 'SYNTHETIC_' + label);
  assert.deepEqual(fs.readFileSync(current.googleSheets.credentialJsonPath), credential(label));
}

function createInitial(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const manager = makeManager(directory);
  manager.commitConfiguration(change(manager, directory, 'OLD'), undefined, credential('OLD'));
  return manager;
}

function injectCrash(directory, stage) {
  const target = path.join(directory, file);
  const write = fs.writeFileSync;
  const rename = fs.renameSync;
  const read = fs.readFileSync;
  const kill = () => process.kill(process.pid, 'SIGKILL');
  if (stage === 'before-stage') kill();
  if (stage === 'recover') {
    fs.readFileSync = (name, ...args) => {
      const value = read(name, ...args);
      if (name === target) kill();
      return value;
    };
    makeManager(directory).loadConfiguration();
  }
  fs.writeFileSync = (name, data, ...args) => {
    if (stage === 'during-stage' && Buffer.isBuffer(data) && data.includes(Buffer.from('checksum'))) {
      write(name, data.subarray(0, 20), ...args);
      kill();
    }
    return write(name, data, ...args);
  };
  fs.renameSync = (from, to) => {
    if (to === target && stage === 'before-publication') kill();
    const result = rename(from, to);
    if (to === target && stage === 'at-publication') kill();
    return result;
  };
  const manager = makeManager(directory);
  manager.commitConfiguration(change(manager, directory, 'NEW'), undefined, credential('NEW'));
  if (stage === 'after-commit') kill();
  throw new Error('Crash hook was not reached');
}

async function handlerTests(directory) {
  const manager = createInitial(directory);
  const lifecycle = new MonitoringLifecycle();
  const handlers = new Map();
  const input = path.join(directory, 'import.json');
  const source = path.join(directory, 'NEW.json');
  require(path.join(current, 'services/logger-service')).getLogger = () => ({ info() {}, warn() {}, error() {} });
  const filename = path.join(current, 'ipc-handlers.js');
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  const get = isolated.require.bind(isolated);
  isolated.require = name => name === 'electron'
    ? { ipcMain: { handle: (key, handler) => handlers.set(key, handler) },
      dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [input] }) } } : get(name);
  isolated._compile(fs.readFileSync(filename, 'utf8'), filename);
  const identity = discoverDestination('SYNTHETIC_NEW', {
    spreadsheetId: 'SYNTHETIC_NEW', sheets: [{ properties: { title: 'MASTER', sheetId: 0 } }],
  });
  let verifying;
  let candidateTests = 0;
  let rejectDestination = false;
  let guardCalls = 0;
  const filters = new FilterManager(manager);
  isolated.exports.registerIPCHandlers({
    monitoringEngine: { setStateChangeCallback() {}, setStatsUpdateCallback() {}, runExclusive: fn => lifecycle.claimExclusive(fn) },
    appDirManager: { getFilterOptionsCachePath: () => path.join(directory, 'cache') },
    configManager: manager, filterManager: filters, sqliteService: { assertConfigurationDestination() { guardCalls++; if (rejectDestination) throw new Error('SYNTHETIC_DURABLE_HOLD'); } },
    googleSheetsService: { async verifyConfigurationDestination(bytes) {
      assert.deepEqual(bytes, credential('NEW'));
      if (verifying) await verifying;
      fs.writeFileSync(source, credential('MUTATED'));
      return identity;
    }, async testConnection(bytes, id, admission) {
      candidateTests++;
      admission(identity);
      assert.equal(id, identity.spreadsheetId);
      assert(Buffer.isBuffer(bytes));
      return { success: true, spreadsheetTitle: 'Synthetic title', serviceAccountEmail: 'synthetic@example.invalid' };
    } },
  });
  const run = () => handlers.get('config:import')();
  const prepare = () => {
    fs.writeFileSync(source, credential('NEW'));
    fs.writeFileSync(input, JSON.stringify(change(manager, directory, 'NEW')));
  };

  prepare();
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (to === path.join(directory, file)) throw new Error('synthetic publication failure');
    return rename(from, to);
  };
  try { assert.equal((await run()).success, false); }
  finally { fs.renameSync = rename; }
  assertGeneration(makeManager(directory), 'OLD');

  prepare();
  const writeFile = fs.writeFileSync;
  fs.writeFileSync = (filename, contents, ...args) => {
    if (Buffer.isBuffer(contents) && contents.equals(credential('NEW'))) throw new Error('SYNTHETIC_CREDENTIAL_STAGE_FAULT');
    return writeFile(filename, contents, ...args);
  };
  try {
    const reply = await run();
    assert.equal(reply.success, false);
    assert(!JSON.stringify(reply).includes('SYNTHETIC_CREDENTIAL_STAGE_FAULT'));
  } finally { fs.writeFileSync = writeFile; }
  assertGeneration(makeManager(directory), 'OLD');

  prepare();
  let resolve;
  verifying = new Promise(done => { resolve = done; });
  const pending = run();
  await Promise.resolve();
  await Promise.resolve();
  const competing = handlers.get('google:save-config')(null, source, 'SYNTHETIC_NEW');
  assert.equal((await competing).success, false);
  const committed = manager.loadConfiguration();
  const ordinary = { ...committed.appConfig, panelUrl: 'ORDINARY' };
  await manager.saveAppConfig(ordinary);
  resolve();
  assert.equal((await pending).success, false);
  assert.equal(manager.loadConfiguration().appConfig.panelUrl, 'ORDINARY');
  assert.equal(manager.loadConfiguration().filterProfiles[0].id, 'OLD');

  verifying = undefined;
  prepare();
  assert.equal((await run()).success, true);
  assertGeneration(makeManager(directory), 'NEW');
  assert.deepEqual(fs.readFileSync(source), credential('MUTATED'));
  fs.writeFileSync(input, JSON.stringify({ filterProfiles: profiles('ONLY_FILTER') }));
  assert.equal((await run()).success, true);
  assert.equal(manager.loadConfiguration().appConfig.panelUrl, 'NEW');
  assert.equal(manager.loadConfiguration().googleSheets.spreadsheetId, 'SYNTHETIC_NEW');
  assert.equal(filters.getAllProfiles()[0].id, 'ONLY_FILTER');
  fs.writeFileSync(input, JSON.stringify({ appConfig: {}, filterProfiles: profiles('REJECT') }));
  assert.equal((await run()).success, false);
  assert.equal(manager.loadConfiguration().filterProfiles[0].id, 'ONLY_FILTER');
  const test = () => handlers.get('google:test-connection')(null, source, identity.spreadsheetId);
  assert.equal((await test()).success, true);
  assert.equal(manager.loadConfiguration().googleSheets.isConnected, false);
  fs.writeFileSync(source, credential('NEW'));
  assert.equal((await test()).success, true);
  assert.equal(manager.loadConfiguration().googleSheets.isConnected, true);
  rejectDestination = true;
  const same = manager.loadConfiguration().revision;
  assert.equal((await test()).success, false);
  assert.equal(manager.loadConfiguration().revision, same);
  rejectDestination = false;
  const runOwner = lifecycle.reserve();
  let finishRun;
  lifecycle.track(runOwner, new Promise(resolve => { finishRun = resolve; }));
  const stages = ['active', 'FIFO recovery', 'metadata', 'reconciliation', 'placement', 'PREPARED', 'issued write',
    'acknowledgement', 'export status', 'marker'];
  for (const stage of stages) {
    await lifecycle.write(async admission => {
      admission.check();
      const before = manager.loadConfiguration().revision;
      const calls = [guardCalls, candidateTests];
      for (const operation of [run, test, () => handlers.get('google:save-config')(null, source, identity.spreadsheetId)]) {
        assert.equal((await operation()).success, false, stage);
      }
      assert.equal(manager.loadConfiguration().revision, before);
      assert.deepEqual([guardCalls, candidateTests], calls);
    });
  }
  const stopping = lifecycle.stop(() => {}, () => {});
  assert.equal((await run()).success, false);
  finishRun();
  await stopping;
  lifecycle.reserve();
  await lifecycle.write(async admission => admission.unresolved());
  assert.equal((await test()).success, false);
  console.log('PASS T04 actual configuration handlers denied under active, staged writer ownership, STOP settlement and HOLD; candidate metadata matched credential bytes');
  assert(guardCalls >= 2);
  assert.throws(() => manager.assertLegacyConfigurationRestoreSafe(), /compatible recovery/);
  const { MaintenanceService } = require(path.join(current, 'services/maintenance-service'));
  const archive = path.join(directory, 'incoming-backup');
  fs.mkdirSync(archive);
  fs.writeFileSync(path.join(archive, 'manifest.json'), JSON.stringify({ mode: 'full' }));
  const maintenance = new MaintenanceService({ getConfigDir: () => directory }, {
    assertBackupRestoreSafe() {},
  }, manager, {}, {}, { getState: () => 'IDLE' });
  await assert.rejects(maintenance.createBackup('full'), /compatible recovery/);
  await assert.rejects(maintenance.restoreBackup(archive), /compatible recovery/);
  assert.equal(manager.loadConfiguration().revision, same);
  console.log('PASS T04 real mixed import IPC, failure preservation, verified credential bytes, subset import and stale revision rejection');
}

async function run(temporary) {
  const directory = path.join(temporary, 'cfg-handler');
  await handlerTests(directory);
  for (const [stage, selection] of [
    ['before-stage', 'OLD'], ['during-stage', 'OLD'], ['before-publication', 'OLD'],
    ['at-publication', 'NEW'], ['after-commit', 'NEW'], ['recover', 'OLD'],
  ]) {
    const target = path.join(temporary, 'cfg-' + stage);
    createInitial(target);
    const child = spawnSync(process.execPath, [__filename, stage, target], { env: process.env, encoding: 'utf8', timeout: 15_000 });
    assert.equal(child.signal, 'SIGKILL', child.stderr);
    assertGeneration(makeManager(target), selection);
    assertGeneration(makeManager(target), selection);
    console.log('PASS T04 actual SIGKILL ' + stage + ' recovered ' + selection + ' generation twice');
  }

  for (const mode of ['missing', 'malformed', 'mismatched-credential']) {
    const target = path.join(temporary, 'cfg-invalid-' + mode);
    const manager = createInitial(target);
    if (mode === 'missing') fs.unlinkSync(path.join(target, file));
    if (mode === 'malformed') fs.writeFileSync(path.join(target, file), '{"contents":"truncated"}');
    if (mode === 'mismatched-credential') fs.writeFileSync(manager.loadConfiguration().googleSheets.credentialJsonPath, credential('WRONG'));
    assert.throws(() => makeManager(target).loadConfiguration(), /could not be verified/);
  }
  const uncertain = path.join(temporary, 'config-commit-uncertain');
  const manager = createInitial(uncertain);
  const publish = fs.renameSync;
  fs.renameSync = (from, to) => {
    publish(from, to);
    if (to === path.join(uncertain, file)) throw new Error('synthetic post-publication fault');
  };
  try {
    assert.throws(() => manager.commitConfiguration(change(manager, uncertain, 'NEW'), undefined, credential('NEW')),
      /commit outcome could not be verified/);
  } finally { fs.renameSync = publish; }
  assert.throws(() => manager.loadConfiguration(), /could not be verified/);
  assertGeneration(makeManager(uncertain), 'NEW');

  const corrupt = path.join(temporary, 'config-mutated-publication');
  const altered = createInitial(corrupt);
  const persistence = require(path.join(current, 'services/configuration-generation'));
  const atomic = persistence.publishConfigurationFile;
  persistence.publishConfigurationFile = (target, bytes) => {
    if (target.endsWith(file)) {
      fs.writeFileSync(target, bytes.subarray(0, 30));
      throw new Error('synthetic failure during unsafe direct publication');
    }
    return atomic(target, bytes);
  };
  try {
    assert.throws(() => altered.commitConfiguration(change(altered, corrupt, 'NEW'), undefined, credential('NEW')));
    assert.throws(() => assertGeneration(makeManager(corrupt), 'OLD'), /could not be verified/);
  } finally { persistence.publishConfigurationFile = atomic; }
  console.log('PASS T04 malformed evidence blocked, post-publication fault classified unresolved, unsafe publication mutant fails preservation');
}

module.exports = { run };
if (require.main === module) {
  if (process.argv[2]) injectCrash(process.argv[3], process.argv[2]);
  else {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 't04-config-tests-'));
    run(temporary).catch(error => { console.error(error); process.exitCode = 1; })
      .finally(() => fs.rmSync(temporary, { recursive: true, force: true }));
  }
}
