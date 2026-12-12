const assert = require('node:assert/strict');
const path = require('node:path');
const { current, exercise, privateError } = require('../../verify-page-performance');
const { CycleSystemProbe, createCyclePerformance } = require(path.join(current, 'diagnostics/cycle-performance'));
const { createPagePerformance } = require(path.join(current, 'diagnostics/page-performance'));
const { createExportPerformance } = require(path.join(current, 'diagnostics/export-performance'));

function fakeHistogram(fault) {
  let enabled = false;
  let disables = 0;
  const state = () => ({ enabled, disables });
  const histogram = {
    reset() { if (fault === 'reset') throw privateError; },
    enable() {
      if (fault === 'enable-before') throw privateError;
      enabled = true;
      if (fault === 'enable-after') throw privateError;
      return true;
    },
    disable() {
      disables++;
      if (fault === 'disable-always' || (fault === 'disable-once' && disables === 1)) throw privateError;
      enabled = false;
      return true;
    },
    get count() { if (fault === 'read') throw privateError; return 3; },
    mean: 4e6,
    max: 8e6,
    percentile() { if (fault === 'percentile') throw privateError; return 6e6; },
  };
  return { histogram, state };
}

module.exports = async function faultTests(temporary) {
  for (const fault of ['construction', 'reset', 'enable-before', 'enable-after', 'read', 'percentile',
    'disable-once', 'disable-always']) {
    const { histogram, state } = fakeHistogram(fault);
    let factories = 0;
    const probe = new CycleSystemProbe(() => {
      factories++;
      if (fault === 'construction') throw privateError;
      return histogram;
    });
    const result = probe.begin()(10);
    assert.equal(result.event_loop_delay_sample_count, undefined, fault);
    assert(result.rss_end_bytes > 0, fault);
    const failedDisable = fault.startsWith('disable');
    assert.equal(state().enabled, failedDisable, fault);
    assert.equal(state().disables, fault === 'construction' ? 0 : 1, fault);
    if (failedDisable) {
      assert.equal(probe.begin()(10).event_loop_delay_sample_count, undefined);
      assert.equal(factories, 1);
    }
    probe.close();
    probe.close();
    assert.equal(state().disables, failedDisable ? 2 : (fault === 'construction' ? 0 : 1), fault);
    assert.equal(state().enabled, fault === 'disable-always', fault);
    console.log('PASS histogram fault: ' + fault);
  }

  const { histogram, state } = fakeHistogram();
  const probe = new CycleSystemProbe(() => histogram);
  const first = probe.begin();
  const overlapping = probe.begin();
  const overlapResult = overlapping(10);
  assert.equal(overlapResult.event_loop_delay_sample_count, undefined);
  assert(overlapResult.rss_end_bytes > 0);
  assert.equal(state().enabled, true);
  probe.close();
  probe.close();
  assert.deepEqual(state(), { enabled: false, disables: 1 });
  assert.equal(first(10).event_loop_delay_sample_count, undefined);
  assert.equal(probe.begin()(10).event_loop_delay_sample_count, undefined);
  assert.equal(createCyclePerformance(undefined, temporary, assert.fail), undefined);
  console.log('PASS histogram overlap, close, repeated close, late completion and OFF activation');

  const noop = () => {};
  const controlDir = path.join(temporary, 't04-fault-control');
  const failure = { manualFailure: true, traceSqlite: true };
  const control = await exercise(controlDir, current, failure);
  const dir = path.join(temporary, 't04-fault-injected');
  const exports = createExportPerformance('1', dir, noop);
  const fallbackId = exports.id.bind(exports);
  let idCalls = 0;
  exports.id = () => {
    if (++idCalls > 1) throw privateError;
    return fallbackId();
  };
  const candidate = await exercise(dir, current, failure, undefined, exports);
  assert.deepEqual(candidate.business, control.business);
  assert.deepEqual(exports.sink.accounting,
    { persisted: 0, dropped: 0, uncertain: 0, suppressed: 1, queued: 0, inFlight: 0 });

  const cycleDir = path.join(temporary, 't04-cycle-id-fault');
  const page = createPagePerformance('1', cycleDir, noop);
  const cycle = createCyclePerformance('1', cycleDir, noop);
  cycle.id = () => { throw privateError; };
  const exercised = await exercise(cycleDir, current, { traceSqlite: true }, page, undefined, cycle);
  assert.deepEqual(exercised.business, (await exercise(path.join(temporary, 't04-cycle-control'),
    current, { traceSqlite: true })).business);
  assert(cycle.sink.accounting.suppressed > 0);
  assert.equal(cycle.sink.accounting.dropped, 0);
  assert.equal(page.sink.accounting.suppressed, 0);
  console.log('PASS observation accounting isolates export and nested cycle ID faults');

  const combinedDir = path.join(temporary, 't04-combined-pressure');
  const streams = [
    createPagePerformance('1', combinedDir, noop),
    createExportPerformance('1', combinedDir, noop),
    createCyclePerformance('1', combinedDir, noop),
  ];
  for (let i = 0; i < 257; i++) for (const { sink } of streams) sink.submit({ serialize: () => '1\n' });
  for (const { sink } of streams) {
    assert.equal(sink.accounting.queued, 256);
    assert.equal(sink.accounting.dropped, 1);
  }
  const [pageStream, exportStream, cycleStream] = streams;
  exportStream.sink.discard();
  exportStream.sink.discard();
  await Promise.all(streams.map(({ sink }) => sink.flush()));
  for (const stream of [pageStream, cycleStream]) assert.deepEqual(stream.sink.accounting,
    { persisted: 256, dropped: 1, uncertain: 0, suppressed: 0, queued: 0, inFlight: 0 });
  assert.equal(exportStream.sink.accounting.dropped, 257);
  console.log('PASS combined pressure: 768 queued records, independent discard and quiescent conservation');

  const jointFaultDir = path.join(temporary, 't04-histogram-and-business-fault');
  const jointFault = createCyclePerformance('1', jointFaultDir, noop);
  const broken = fakeHistogram('disable-always');
  jointFault.system = new CycleSystemProbe(() => broken.histogram);
  const businessFault = { callbackFailure: true, traceSqlite: true };
  const before = await exercise(path.join(temporary, 't04-business-fault-control'), current, businessFault);
  const after = await exercise(jointFaultDir, current, businessFault, undefined, undefined, jointFault);
  assert(before.business.failure);
  assert.deepEqual(after.business, before.business);
  jointFault.close();
  assert.deepEqual(broken.state(), { enabled: true, disables: 2 });
  console.log('PASS original business failure survives concurrent histogram cleanup failure');

};
