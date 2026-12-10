const assert = require('node:assert/strict');
const path = require('node:path');
const { current, exercise } = require('../../verify-page-performance');
const { MonitoringEngine } = require(path.join(current, 'services/monitoring-engine'));
const { GoogleSheetsService } = require(path.join(current, 'services/google-sheets-service'));
const { LegacyBrowserSourceAdapter } = require(path.join(current, 'sources/legacy-browser-source-adapter'));
const { MonitoringLifecycle } = require(path.join(current, 'services/monitoring-lifecycle'));

function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

function fixture() {
  const events = [];
  let pending = [];
  const row = { transactionFingerprint: '0123456789abcdef', userName: 'fixture-user', amount: 5, processDate: 'fixture-date' };
  const config = { monitoring: { pollingInterval: 120, sourceMode: 'LEGACY' }, features: {} };
  const sqlite = {
    getPendingExports: async () => pending,
    getPendingExportCount: async () => pending.length,
    updateExportStatus: async () => { events.push('finalize'); pending = []; },
    saveResumeMarker: async () => { events.push('marker'); },
    getResumeMarker: async () => null,
  };
  const sheets = new GoogleSheetsService({});
  sheets.currentConfig = { spreadsheetId: 'synthetic' };
  const values = {
    async get() { return { data: { values: [] } }; },
    async update() { events.push('update'); },
  };
  sheets.sheetsClient = { spreadsheets: { values } };
  const manager = { loadAppConfig: async () => config, loadGoogleSheetsConfig: async () => null };
  const engine = new MonitoringEngine({}, { getEnabledProfiles: () => [] }, {}, {}, sqlite, sheets, manager, {});
  engine.resolveResumeMarker = async () => {};
  engine.runMonitoringCycle = async () => {};
  engine.setStateChangeCallback(state => events.push(state));
  return { engine, events, values, manager, seed: () => { pending = [row]; } };
}

async function startupAndPoll() {
  const { engine, events, manager } = fixture();
  const startup = gate();
  manager.loadGoogleSheetsConfig = () => startup.promise;
  const start = engine.startMonitoring('https://fixture.invalid');
  const canceled = assert.rejects(start, /startup was stopped/);
  await Promise.resolve();
  assert.equal(engine.getState(), 'STARTING');
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  const stop = engine.stopMonitoring();
  const duplicate = engine.stopMonitoring();
  assert.equal(engine.getState(), 'STOPPING');
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  assert(!events.includes('IDLE'));
  startup.release(null);
  await Promise.all([stop, duplicate, canceled]);
  assert.equal(engine.getState(), 'IDLE');

  await engine.startMonitoring('https://fixture.invalid');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(engine.getState(), 'SLEEPING');
  await engine.stopMonitoring();
  assert.equal(engine.getState(), 'IDLE');
  console.log('PASS lifecycle: startup, duplicate START/STOP, canceled startup, restart gate and polling cancellation');
}

async function writerBoundary(where) {
  const { engine, events, values, seed } = fixture();
  const entered = gate();
  const release = gate();
  await engine.startMonitoring('https://fixture.invalid');
  seed();
  if (where === 'insertion') {
    values.get = async ({ range }) => {
      if (range.includes('!B')) {
        entered.release();
        await release.promise;
      }
      return { data: { values: [] } };
    };
  } else {
    values.update = async () => {
      events.push('update');
      entered.release();
      await release.promise;
      if (where === 'ambiguous') throw new Error('synthetic outcome unknown');
    };
  }
  const first = engine.recoverPendingExports({ force: true });
  const second = engine.recoverPendingExports({ force: true });
  await entered.promise;
  const exiting = where === 'exit';
  const stopping = engine.stopMonitoring(exiting);
  const duplicateExit = exiting ? engine.stopMonitoring(true) : Promise.resolve();
  const settled = where === 'ambiguous' ? assert.rejects(stopping, /hold/) : stopping;
  assert.equal(engine.getState(), 'STOPPING');
  assert.equal((await engine.recoverPendingExports()).skipped, 'STOPPED');
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  release.release();
  const [a, b] = await Promise.all([first, second, settled, duplicateExit]);
  assert.equal(b.skipped, 'STOPPED');
  if (where === 'insertion') {
    assert.equal(a.skipped, 'STOPPED');
    assert(!events.includes('update'));
  } else if (where === 'ambiguous') {
    assert.equal(a.failureClass, 'SHEETS_APPEND');
    assert.equal(engine.getState(), 'HOLD');
    assert(!events.includes('finalize'));
    await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /hold/);
  } else {
    assert.equal(a.reconciled, 1);
    assert(events.indexOf('finalize') < events.indexOf('IDLE'));
    assert(events.indexOf('marker') < events.indexOf('IDLE'));
  }
  console.log('PASS lifecycle: FIFO STOP and ' + where + ' write boundary');
}

async function acquisitionAndStaleCallback() {
  const { engine, events } = fixture();
  const entered = gate();
  const release = gate();
  let oldRequest;
  let claims = 0;
  engine.processTransaction = async () => { claims++; return 'ACCEPTED'; };
  const source = {
    async scan(request) {
      oldRequest = request;
      request.onScanStart();
      entered.release();
      await release.promise;
      assert(request.shouldStop());
      return { transactions: [], perPage: [], terminationReason: 'STOP_REQUESTED' };
    },
  };
  const profile = { name: 'synthetic', id: 'synthetic' };
  engine.config = { features: {}, monitoring: { exportStrategy: 'PER_PAGE' } };
  engine.runMonitoringCycle = () => engine.processFilter(profile, source);
  await engine.startMonitoring('https://fixture.invalid');
  await entered.promise;
  const stopping = engine.stopMonitoring();
  assert.equal(engine.getState(), 'STOPPING');
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  release.release();
  await stopping;
  engine.runMonitoringCycle = async () => {};
  await engine.startMonitoring('https://fixture.invalid');
  await new Promise(resolve => setImmediate(resolve));
  const count = events.length;
  assert(oldRequest.shouldStop());
  oldRequest.onScanStart();
  await oldRequest.onPage({ transactions: [{}] });
  assert.equal(events.length, count);
  assert.equal(claims, 0);
  await engine.stopMonitoring();
  console.log('PASS lifecycle: stopped acquisition joins and stale callbacks cannot acquire or publish');
}

async function backoff() {
  const { engine } = fixture();
  const entered = gate();
  const sleep = engine.sleep.bind(engine);
  engine.sleep = ms => {
    entered.release(ms);
    return sleep(ms);
  };
  engine.runMonitoringCycle = async () => { throw Object.assign(new Error('synthetic'), { terminationReason: 'HTTP_FAILURE' }); };
  await engine.startMonitoring('https://fixture.invalid');
  const originalDelay = await entered.promise;
  assert(originalDelay > 0);
  await engine.stopMonitoring();
  assert.equal(engine.getState(), 'IDLE');
  console.log('PASS lifecycle: STOP cancels existing retry backoff');
}

async function startupRecoveryAndOfflineStop() {
  const { engine, events, values, seed } = fixture();
  seed();
  const entered = gate();
  const release = gate();
  values.get = async () => {
    entered.release();
    await release.promise;
    return { data: { values: [] } };
  };
  const start = assert.rejects(engine.startMonitoring('https://fixture.invalid'), /startup was stopped/);
  await entered.promise;
  const stop = engine.stopMonitoring();
  assert.equal(engine.getState(), 'STOPPING');
  release.release();
  await Promise.all([start, stop]);
  assert(!events.includes('update'));

  const offline = fixture();
  offline.seed();
  offline.values.update = async () => { assert.fail('unexpected offline append'); };
  offline.engine.googleSheetsService.isConnected = () => false;
  await offline.engine.startMonitoring('https://fixture.invalid');
  await offline.engine.stopMonitoring();
  assert.equal(offline.engine.getState(), 'IDLE');
  assert.equal(await offline.engine.sqliteService.getPendingExportCount(), 1);
  console.log('PASS lifecycle: startup recovery joins and offline STOP leaves durable pending work');
}

async function legacyPreparation() {
  const entered = gate();
  const release = gate();
  let stopped = false;
  let search = 0;
  const service = {
    getPage: () => ({}),
    async applyFilter(_filter, options) {
      entered.release();
      await release.promise;
      if (!options.shouldStop()) search++;
    },
  };
  const adapter = new LegacyBrowserSourceAdapter(service, () => assert.fail('scanner started after STOP'));
  const active = adapter.scan({ filter: {}, maxPages: 2, shouldStop: () => stopped, onScanStart: assert.fail });
  await entered.promise;
  stopped = true;
  release.release();
  assert.equal((await active).terminationReason, 'STOP_REQUESTED');
  assert.equal(search, 0);
  console.log('PASS lifecycle: LEGACY preparation suppresses Search and scan after STOP');
}

async function coordinatorTimeout() {
  const coordinator = new MonitoringLifecycle();
  const run = coordinator.reserve();
  const task = gate();
  coordinator.track(run, task.promise);
  await assert.rejects(coordinator.stop(() => {}, () => assert.fail('unexpected settlement'), false, 5), /timed out/);
  assert(run.controller.signal.aborted);
  assert.throws(() => coordinator.reserve(), /hold/);
  task.release();
  await coordinator.stop(() => {}, () => {}, true);
  assert(coordinator.hold);
  assert.throws(() => coordinator.reserve(), /hold/);
  console.log('PASS lifecycle: bounded timeout HOLD, retained ownership and settled EXIT');
}

async function stopDuringExport(temporary) {
  const { createPagePerformance } = require(path.join(current, 'diagnostics/page-performance'));
  for (const strategy of ['PER_PAGE', 'BATCHED']) {
    const scenario = { strategy, stopDuringExport: true, traceSqlite: true };
    const control = await exercise(path.join(temporary, 'lifecycle-export-' + strategy + '-off'), current, scenario);
    const directory = path.join(temporary, 'lifecycle-export-' + strategy + '-fault');
    const page = createPagePerformance('1', directory, () => {});
    page.sink.armFlush = () => { throw new Error('synthetic telemetry scheduling failure'); };
    const fault = await exercise(directory, current, scenario, page);
    assert.deepEqual(fault.business, control.business);
    assert.equal(fault.business.failure, undefined);
    assert.equal(fault.business.trace.filter(([kind]) => kind === 'sheets-update').length, 1);
    assert.equal(fault.business.rows.length, strategy === 'PER_PAGE' ? 1 : 2);
    assert(fault.business.rows.every(row => row.export_status === 'exported'));
    assert(page.sink.accounting.dropped > 0);
  }
  console.log('PASS lifecycle: real PER_PAGE and BATCHED STOP boundaries preserve finalization with diagnostic failure');
}

module.exports = async temporary => {
  await startupAndPoll();
  for (const boundary of ['insertion', 'confirmed', 'ambiguous', 'exit']) await writerBoundary(boundary);
  await acquisitionAndStaleCallback();
  await backoff();
  await startupRecoveryAndOfflineStop();
  await legacyPreparation();
  await coordinatorTimeout();
  await stopDuringExport(temporary);
};

module.exports.fixture = fixture;
module.exports.gate = gate;
