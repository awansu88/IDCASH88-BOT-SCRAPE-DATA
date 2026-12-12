const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { fixture, gate } = require('../p2a-t01/lifecycle-tests');

async function peerSettlement(cycle) {
  const { engine, events } = fixture();
  const peer = gate();
  const release = gate();
  const original = Object.freeze(new Error('synthetic primary worker failure'));
  const later = new Error('synthetic late worker failure');
  let workers = 0;
  const assignments = [];
  engine.filterManager.getEnabledProfiles = () => ['first', 'second', 'third'].map(name => ({ name }));
  engine.sourceAdapterOverride = { maxConcurrentScans: 2 };
  engine.processFilter = async filter => {
    assignments.push(filter.name);
    peer.release();
    await release.promise;
  };
  engine.cyclePerformance = { sink: { attempt: operation => operation() } };
  const measurement = {
    run: undefined, id: 'synthetic-cycle',
    worker() { if (++workers === 2) throw original; return {}; },
    finishWorker() { throw later; },
    startProfile() {}, finishProfile() {}, finish() {},
  };
  engine.cyclePerformance.id = () => 'synthetic-diagnostic-id';
  const failure = gate();
  engine.runMonitoringLoop = async () => {
    try { await (cycle ?? Object.getPrototypeOf(engine).runMonitoringCycle).call(engine, measurement); }
    catch (error) { failure.release(error); }
  };
  await engine.startMonitoring('https://fixture.invalid');
  await Promise.race([peer.promise, failure.promise.then(error => {
    throw new Error('Worker failed before controlled peer started', { cause: error });
  })]);
  await new Promise(resolve => setImmediate(resolve));
  const stop = engine.stopMonitoring();
  let stopped = false;
  void stop.then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  try {
    assert.equal(stopped, false, 'peer ownership released early');
    assert(!events.includes('IDLE'));
    await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
    await assert.rejects(engine.runExclusive(async () => {}), /settled/);
  } finally {
    release.release();
    await stop;
  }
  assert.equal(await failure.promise, original);
  assert.deepEqual(assignments, ['first']);
  assert.equal(engine.getState(), 'IDLE');
  console.log('PASS R2 settlement: unexpected worker rejection joins peer and preserves primary error despite late rejection');
}

async function finalization(stage, deadline = false, diagnosticFailure = false) {
  const { engine, events, seed, values } = fixture();
  if (stage === 'REMOTE_MATCH_FINALIZATION') {
    values.get = async () => ({ data: { values: [['01234567']] } });
  }
  let publicationFailures = 0;
  if (diagnosticFailure) {
    engine.exportPerformance = {
      id: () => 'synthetic-export',
      sink: { attempt: operation => operation() },
      enqueue: () => ({ publish() { publicationFailures++; throw new Error('synthetic publication fault'); } }),
    };
  }
  await engine.startMonitoring('https://fixture.invalid');
  seed();
  const entered = gate();
  const release = gate();
  const method = stage === 'RESUME_MARKER' ? 'saveResumeMarker' : 'updateExportStatus';
  engine.sqliteService[method] = async () => {
    entered.release();
    await release.promise;
    throw new Error('synthetic local failure');
  };
  const recovery = engine.recoverPendingExports({ force: true });
  await entered.promise;
  let stop;
  if (deadline) {
    await assert.rejects(engine.lifecycle.stop(() => {}, () => {}, false, 1), /timed out/);
  } else stop = assert.rejects(engine.stopMonitoring(), /hold/);
  release.release();
  assert.equal((await recovery).failureClass, 'LOCAL_FINALIZATION');
  if (stop) await stop;
  assert.equal(engine.getState(), 'HOLD');
  assert.deepEqual(engine.lifecycle.holdReasons, deadline ? ['DEADLINE', stage] : [stage]);
  assert.equal(await engine.sqliteService.getPendingExportCount(), stage === 'RESUME_MARKER' ? 0 : 1);
  assert.equal(events.filter(event => event === 'update').length, stage === 'REMOTE_MATCH_FINALIZATION' ? 0 : 1);
  assert(!events.includes('IDLE'));
  assert.equal((await engine.recoverPendingExports()).skipped, 'STOPPED');
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /hold/);
  await assert.rejects(engine.restartMonitoring(assert.fail), /HOLD/);
  if (diagnosticFailure) assert(publicationFailures > 0);
  console.log('PASS R2 settlement: acknowledged or existing remote update and failed ' + stage + (deadline ? ' after deadline' : ''));
}

async function restartAndExclusive() {
  const { engine } = fixture();
  const operation = gate();
  const exclusive = engine.runExclusive(() => operation.promise);
  await assert.rejects(engine.stopMonitoring(true), /Exclusive/);
  await assert.rejects(engine.stopMonitoring(true), /Exclusive/);
  await assert.rejects(engine.restartMonitoring(assert.fail), /blocked/);
  operation.release();
  await exclusive;
  await engine.startMonitoring('https://fixture.invalid');

  const entered = gate();
  const release = gate();
  engine.lifecycle.write(async () => { entered.release(); await release.promise; });
  await entered.promise;
  let relaunches = 0;
  const restart = engine.restartMonitoring(() => { relaunches++; });
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  await assert.rejects(engine.restartMonitoring(assert.fail), /blocked/);
  await assert.rejects(engine.stopMonitoring(true), /Restart/);
  const stop = engine.stopMonitoring();
  assert.equal(relaunches, 0);
  release.release();
  await Promise.all([restart, stop]);
  assert.equal(relaunches, 1);
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  await engine.stopMonitoring(true);
  const failed = fixture().engine;
  await assert.rejects(failed.restartMonitoring(() => { throw new Error('synthetic relaunch failure'); }), /relaunch failure/);
  await assert.rejects(failed.startMonitoring('https://fixture.invalid'), /busy/);
  console.log('PASS R2 settlement: clean exclusive EXIT rejection, atomic restart, competing STOP/EXIT and relaunch failure');
}

async function restartAfterWrite() {
  const { engine, events, seed, values } = fixture();
  await engine.startMonitoring('https://fixture.invalid');
  seed();
  const issued = gate();
  const acknowledgement = gate();
  const entered = gate();
  const marker = gate();
  values.update = async () => {
    issued.release();
    await acknowledgement.promise;
  };
  engine.sqliteService.saveResumeMarker = async () => {
    entered.release();
    await marker.promise;
    events.push('late marker');
  };
  const recovery = engine.recoverPendingExports({ force: true });
  await issued.promise;
  const restart = engine.restartMonitoring(() => events.push('relaunch'));
  acknowledgement.release();
  await entered.promise;
  assert(!events.includes('relaunch') && !events.includes('IDLE'));
  await assert.rejects(engine.startMonitoring('https://fixture.invalid'), /busy/);
  marker.release();
  await Promise.all([recovery, restart]);
  assert(events.indexOf('late marker') < events.indexOf('relaunch'));
  assert(events.includes('finalize'));
  console.log('PASS R2 settlement: restart joins issued update and gated local finalization before relaunch');
}

async function earlyBarrierMutation() {
  const { current } = require('../../verify-page-performance');
  const filename = path.join(current, 'services/monitoring-engine.js');
  const actual = fs.readFileSync(filename, 'utf8');
  const mutant = actual.replace('runWorker().catch(abortGroup)', 'runWorker()')
    .replace('await Promise.allSettled(schedulers)', 'await Promise.all(schedulers)');
  assert(mutant !== actual);
  const isolated = new Module(filename, module);
  isolated.filename = filename;
  isolated.paths = Module._nodeModulePaths(path.dirname(filename));
  isolated._compile(mutant, filename);
  await assert.rejects(peerSettlement(isolated.exports.MonitoringEngine.prototype.runMonitoringCycle), /peer ownership released early/);
  console.log('PASS R2 behavioral mutation: fail-fast barrier is rejected by peer ownership assertion');
}

module.exports = async () => {
  const deadline = setTimeout(() => { throw new Error('R2 settlement test did not reach its controlled gate'); }, 20_000);
  try {
    await peerSettlement();
    await earlyBarrierMutation();
    await finalization('EXPORT_STATUS', false, true);
    await finalization('RESUME_MARKER');
    await finalization('RESUME_MARKER', true);
    await finalization('REMOTE_MATCH_FINALIZATION');
    await restartAndExclusive();
    await restartAfterWrite();
  } finally { clearTimeout(deadline); }
};
