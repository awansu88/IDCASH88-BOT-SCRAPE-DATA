const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { google } = require('googleapis');
const { GoogleAuth } = require('google-auth-library');
const { current, exercise } = require('../../verify-page-performance');
const { services } = require('../p1-t04/validation');
const { make, v1 } = require('../p2a-t02/destination-tests');
const { SQLiteService } = require(path.join(current, 'services/sqlite-service'));
const { GoogleSheetsService } = require(path.join(current, 'services/google-sheets-service'));
const { MonitoringLifecycle } = require(path.join(current, 'services/monitoring-lifecycle'));

const sentinel = ['SYNTHETIC_PRIVATE_DOCUMENT', '918273645', 'SYNTHETIC_PRIVATE_TITLE', 'SYNTHETIC_PRIVATE_URL',
  'SYNTHETIC_PRIVATE_AUTH', 'SYNTHETIC_PRIVATE_CREDENTIAL', 'SYNTHETIC_PRIVATE_RESPONSE', 'SYNTHETIC_PRIVATE_STACK'];
const unsafe = Object.assign(new Error(sentinel.join('|')), {
  stack: sentinel[7], config: { url: sentinel[3], authorization: sentinel[4], credential: sentinel[5] },
  response: { data: sentinel[6] },
});

module.exports = async temporary => {
  const servicesLogger = require(path.join(current, 'services/logger-service'));
  const originalLogger = servicesLogger.getLogger;
  const logDir = path.join(temporary, 'serialized-logs');
  const logger = new servicesLogger.LoggerService(logDir);
  servicesLogger.getLogger = () => logger;
  const broadcasts = [];
  logger.subscribe(entry => broadcasts.push(entry));
  const filename = path.join(current, 'ipc-handlers.js');
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  const handlers = new Map();
  const importFile = path.join(temporary, 'import.json');
  const credential = path.join(temporary, 'synthetic.json');
  const installedCredential = path.join(temporary, 'installed-synthetic.json');
  fs.writeFileSync(credential, JSON.stringify({ client_email: 'synthetic@example.invalid', private_key: 'synthetic' }));
  const requireFromIPC = isolated.require.bind(isolated);
  isolated.require = name => name === 'electron' ? {
    ipcMain: { handle: (channel, callback) => handlers.set(channel, callback) },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [importFile] }) },
  } : requireFromIPC(name);
  isolated._compile(fs.readFileSync(filename, 'utf8'), filename);

  const realSheets = google.sheets;
  const realAuth = GoogleAuth.prototype.getClient;
  const lifecycle = new MonitoringLifecycle();
  let selected = sentinel[0];
  let worksheet = 0;
  let mode = 'ok';
  const events = [];
  const metadata = async ({ spreadsheetId }) => {
    events.push('metadata');
    if (mode === 'metadata failure') throw unsafe;
    return { data: { spreadsheetId, properties: { title: sentinel[2] }, sheets: [
      { properties: { sheetId: mode === 'malformed' ? sentinel[1] : worksheet, title: 'MASTER' } },
    ] } };
  };
  const client = { spreadsheets: { get: metadata, values: {
    async get() { events.push('header read'); if (mode === 'header read failure') throw unsafe; return { data: { values: [] } }; },
    async update() { events.push('header write'); if (mode === 'header write failure') throw unsafe; },
  } } };
  google.sheets = () => client;
  GoogleAuth.prototype.getClient = async () => ({});
  const dbfile = path.join(temporary, 'ipc-configuration.db');
  v1(dbfile, [make('f')]).close();
  const sqlite = new SQLiteService({ getDatabasePath: () => dbfile }, true);
  const sheets = new GoogleSheetsService({ getCredentialFilePath: () => installedCredential });
  const config = { spreadsheetId: sentinel[0], credentialJsonPath: credential };
  isolated.exports.registerIPCHandlers({
    monitoringEngine: { setStateChangeCallback() {}, setStatsUpdateCallback() {},
      runExclusive: operation => lifecycle.claimExclusive(operation) },
    sqliteService: sqlite, appDirManager: { getFilterOptionsCachePath: () => path.join(temporary, 'cache.json') },
    configManager: {
      async loadGoogleSheetsConfig() { return { ...config }; },
      async saveGoogleSheetsConfig() { events.push('save sheets'); if (mode === 'save failure') throw unsafe; },
      async saveAppConfig() { events.push('save app'); },
      async saveFilterProfiles() { events.push('save filters'); },
    },
    googleSheetsService: sheets,
  });
  const failurePayloads = [];
  const request = async (kind, allowed) => {
    const channels = { save: 'google:save-config', test: 'google:test-connection', import: 'config:import' };
    fs.writeFileSync(importFile, JSON.stringify({
      appConfig: {}, filterProfiles: [], googleSheets: { credentialJsonPath: credential, spreadsheetId: selected },
    }));
    events.length = 0;
    const result = await handlers.get(channels[kind])(null, credential, selected);
    assert.equal(result.success === true && result.data?.success !== false, allowed, kind + ' ' + mode);
    if (!allowed) failurePayloads.push(result);
    return [...events];
  };

  try {
    await sqlite.initialize();
    const destination = await sheets.verifyConfigurationDestination(credential, sentinel[0]);
    for (const kind of ['save', 'test', 'import']) assert.deepEqual(await request(kind, false), ['metadata']);
    sqlite.assignLegacyDestination({ approved: true, verifiedDestination: destination, fingerprints: ['f'.repeat(40)] });
    assert.equal(await sqlite.claimTransaction(make('e'), destination), true);
    for (const kind of ['save', 'test', 'import']) {
      selected = sentinel[0];
      worksheet = 0;
      const accepted = await request(kind, true);
      assert.equal(accepted[0], 'metadata');
      if (kind === 'test') assert.deepEqual(accepted.slice(0, 3), ['metadata', 'header read', 'header write']);
      for (const [document, id] of [[sentinel[0], Number(sentinel[1])], ['SYNTHETIC_ALTERNATE', 0]]) {
        selected = document;
        worksheet = id;
        assert.deepEqual(await request(kind, false), ['metadata']);
      }
      selected = sentinel[0];
      worksheet = 0;
      for (const fault of ['metadata failure', 'malformed']) {
        mode = fault;
        assert.deepEqual(await request(kind, false), ['metadata']);
      }
      mode = 'ok';
    }
    await sqlite.updateExportStatus(['e'.repeat(40), 'f'.repeat(40)], 'exported', destination);
    for (const fault of ['header read failure', 'header write failure', 'save failure']) {
      mode = fault;
      const failed = await request('test', false);
      assert(failed.includes('header read'));
      if (fault !== 'save failure') assert(!failed.includes('save sheets'));
    }
    mode = 'ok';
    selected = 'SYNTHETIC_ALTERNATE';
    for (const kind of ['save', 'test', 'import']) await request(kind, true);
    const run = lifecycle.reserve();
    let finish;
    lifecycle.track(run, new Promise(resolve => { finish = resolve; }));
    for (const kind of ['save', 'test', 'import']) assert.deepEqual(await request(kind, false), []);
    const stopped = lifecycle.stop(() => {}, () => {});
    finish();
    await stopped;
    lifecycle.reserve();
    await lifecycle.write(async admission => admission.unresolved());
    for (const kind of ['save', 'test', 'import']) assert.deepEqual(await request(kind, false), []);
    assert.equal(sqlite.getDb().prepare('SELECT worksheet_id FROM transactions').get().worksheet_id, 0);
    for (const bits of [0, 7]) {
      const sample = path.join(temporary, 'sentinel-export-' + bits);
      const result = await exercise(sample, current, {
        destinationStartup: true, strictRun: true, traceSqlite: true, testLogger: logger,
        destinationScope: { failMetadataAt: 3, metadataError: unsafe },
      }, ...services(bits, sample, message => logger.warn(message)));
      assert(result.business.failure);
      assert.equal(result.business.trace.filter(([kind]) => kind === 'sheets-update').length, 0);
      for (const name of fs.readdirSync(sample).filter(file => file.endsWith('.csv'))) {
        const text = fs.readFileSync(path.join(sample, name), 'utf8');
        for (const value of sentinel) assert(!text.includes(value), 'Sensitive output reached diagnostic CSV');
      }
    }
    const serialized = JSON.stringify({ broadcasts, failurePayloads });
    for (const value of sentinel) assert(!serialized.includes(value), 'Sensitive output reached renderer log or failure payload');
    assert(serialized.includes('initialization failed') && serialized.includes('metadata could not be verified'));
  } finally {
    sqlite.close();
    google.sheets = realSheets;
    GoogleAuth.prototype.getClient = realAuth;
    servicesLogger.getLogger = originalLogger;
    await logger.close();
  }
  for (const name of fs.readdirSync(logDir).filter(file => file.endsWith('.log'))) {
    const text = fs.readFileSync(path.join(logDir, name), 'utf8');
    for (const value of sentinel) assert(!text.includes(value), 'Sensitive output reached a serialized log');
  }
  console.log('PASS T02 R2 actual save/test/import IPC: metadata then pending guard, denied header writes, accepted repeat, active and HOLD rejection');
  console.log('PASS T02 R2 sensitive sentinel: real logger files, renderer subscription records and failed IPC replies');
};
