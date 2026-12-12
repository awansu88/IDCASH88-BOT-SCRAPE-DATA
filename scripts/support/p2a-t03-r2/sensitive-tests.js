const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const { current, exercise, csv } = require('../../verify-page-performance');
const { services } = require('../p1-t04/validation');

module.exports = async function sensitiveTests(directory) {
  const sentinels = ['SYNTH_EXPORT_PAYLOAD_USER', 'SYNTH_EXPORT_ACCOUNT', '876592514', 'SYNTH_EXPORT_DOCUMENT',
    '44ef90ba13122651959648d379ffa847476929af', '44EF90BA', 'SYNTH_EXTERNAL_STACK',
    'SYNTH_AUTHORIZATION', 'SYNTH_CREDENTIAL', 'SYNTH_NESTED_RESPONSE', 'SYNTH_SQL_EVIDENCE', 'PRIVATE_SHEET_ID'];
  const unsafe = Object.assign(new Error(sentinels.join('|')), { stack: sentinels[6],
    request: { headers: { authorization: sentinels[7] }, body: sentinels[0] },
    response: { data: { payload: sentinels[9], credential: sentinels[8] } } });
  const filename = path.join(current, 'ipc-handlers.js');
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  const handlers = new Map();
  const fallback = isolated.require.bind(isolated);
  isolated.require = name => name === 'electron'
    ? { ipcMain: { handle: (channel, callback) => handlers.set(channel, callback) }, dialog: {} } : fallback(name);
  isolated._compile(fs.readFileSync(filename, 'utf8'), filename);
  const logExports = require(path.join(current, 'services/logger-service'));
  const old = logExports.getLogger;
  const logDir = path.join(directory, 'serialized-r2');
  const logger = new logExports.LoggerService(logDir);
  const outputs = [];
  logger.subscribe(record => outputs.push(record));
  try {
    const { fixture } = require('./evidence-tests');
    const [, incompatible] = await fixture(directory, 'admission-sentinel',
      "UPDATE export_snapshots SET payload='SYNTH_EXPORT_PAYLOAD_USER|SYNTH_SQL_EVIDENCE'");
    logExports.getLogger = () => logger;
    try {
      await incompatible.initialize();
      assert.fail('Incompatible evidence admitted');
    } catch (error) {
      assert.equal(error.message, 'SQLite destination schema could not be verified');
      outputs.push(error.message);
    } finally { incompatible.close(); }

    for (const stage of ['grid', 'formula', 'send', 'ack', 'snapshot', 'intent', 'finalize', 'startup', 'reconciliation', 'historical']) {
      const dir = path.join(directory, 'sentinel-' + stage);
      const bits = 7;
      const result = await exercise(dir, current, {
        destinationStartup: true, strictRun: !['historical', 'reconciliation'].includes(stage),
        startup: ['historical', 'reconciliation'].includes(stage), destinationScope: {}, traceSqlite: true,
        historicalBoundOnOpen: stage === 'historical', boundPendingOnOpen: stage === 'reconciliation',
        r2StartupState: stage === 'reconciliation' ? 'UNRESOLVED' : undefined,
        r2Sentinel: { stage: stage === 'reconciliation' ? 'grid' : stage, error: unsafe }, testLogger: logger,
        configureDiagnostics(engine) {
          const start = engine.startMonitoring.bind(engine);
          isolated.exports.registerIPCHandlers({ monitoringEngine: engine, appDirManager: { getFilterOptionsCachePath: () => path.join(dir, "synthetic-cache") }, windowManager: { sendToRenderer() {} },
            maintenanceService: { cleanupExecute: async () => { throw unsafe; }, restoreBackup: async () => { throw unsafe; } },
            googleSheetsService: { verifyConfigurationDestination: async () => { throw unsafe; } } });
          const original = handlers.get('monitoring:start');
          engine.startMonitoring = async panel => {
            engine.startMonitoring = start;
            try {
              const result = await original(null, panel);
              if (!result.success) {
                outputs.push(result);
                throw new Error(result.error);
              }
            } finally { engine.startMonitoring = start; }
          };
        },
      }, ...services(bits, dir, message => logger.warn(message)));
      if (['startup', 'historical', 'reconciliation', 'send', 'ack'].includes(stage)) assert(result.business.failure);
      for (const name of fs.readdirSync(dir).filter(entry => entry.endsWith('.csv'))) outputs.push(csv(dir, name));
      if (stage === 'startup') {
        for (const kind of ['maintenance:cleanup-execute', 'maintenance:backup-restore', 'google:save-config']) {
          const response = await handlers.get(kind)(null, 'synthetic');
          assert.equal(response.success, false);
          outputs.push(response);
        }
      }
    }
  } finally { logExports.getLogger = old; await logger.close(); }
  for (const name of fs.readdirSync(logDir).filter(entry => entry.endsWith('.log'))) {
    outputs.push(fs.readFileSync(path.join(logDir, name), 'utf8'));
  }
  const serialized = JSON.stringify(outputs);
  assert(serialized.includes('Durable monitoring startup failed'));
  assert(serialized.includes('Database cleanup could not be completed safely'));
  assert(serialized.includes('Backup restore could not be completed safely'));
  for (const value of sentinels) assert(!serialized.includes(value), 'Sensitive value reached a published output');
  console.log('PASS R2 durable sensitive sentinels in serialized logs, renderer subscription, IPC and diagnostic CSV');
};
