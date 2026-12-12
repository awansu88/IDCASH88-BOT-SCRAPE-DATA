const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { exercise, csv, current, privateError } = require('../../verify-page-performance');
const { createPagePerformance } = require(path.join(current, 'diagnostics/page-performance'));
const { createExportPerformance } = require(path.join(current, 'diagnostics/export-performance'));
const { createCyclePerformance, cpuValues, delayValues, rate, CycleSystemProbe } =
  require(path.join(current, 'diagnostics/cycle-performance'));

const filename = 'performance-cycles.csv';
const read = dir => csv(dir, filename);

function assertRecords(dir, scenario, business, page, exports) {
  const all = read(dir);
  assert(all.length > 0);
  assert.equal(all.length, new Set(all.map(row => row.record_id)).size);
  const cycle = all.find(row => row.record_type === 'CYCLE');
  assert(cycle);
  assert.match(cycle.run_id, /^[0-9a-f-]{36}(?:-\d+)?$/);
  assert.match(cycle.cycle_id, /^[0-9a-f-]{36}(?:-\d+)?$/);
  for (const row of all) {
    assert.equal(row.schema_version, '1');
    assert.equal(row.run_id, cycle.run_id);
    assert.equal(row.cycle_id, cycle.cycle_id);
    assert.match(row.timestamp, /^\d{4}-\d\d-\d\dT.*Z$/);
    assert.equal(row.worker_idle_ms, null);
    for (const [key, value] of Object.entries(row)) {
      if (key.endsWith('_ms') && value !== null) assert(Number.isFinite(+value) && +value >= 0, key);
    }
  }
  for (const key of ['rss_start_bytes', 'rss_end_bytes', 'heap_used_start_bytes', 'heap_used_end_bytes']) {
    assert(+cycle[key] > 0);
  }
  for (const key of ['process_cpu_user_ms','process_cpu_system_ms','cycle_recovery_ms','cycle_total_ms','event_loop_utilization']) {
    assert.notEqual(cycle[key], null);
  }
  if (+cycle.event_loop_delay_sample_count < 2) assert.equal(cycle.event_loop_delay_p95_ms, null);

  const profiles = all.filter(row => row.record_type === 'PROFILE');
  const workers = all.filter(row => row.record_type === 'WORKER');
  for (const row of [...csv(dir), ...csv(dir, 'performance-export.csv')]) {
    assert.equal(row.run_id, cycle.run_id);
    assert.equal(row.cycle_id, cycle.cycle_id);
    if (row.profile_id !== null) assert(profiles.some(p => p.profile_id === row.profile_id));
  }
  assert.equal(cycle.page_diagnostics_queued !== null, page);
  assert.equal(cycle.export_diagnostics_queued !== null, exports);

  if (scenario.emptyProfiles) {
    assert.equal(cycle.outcome, 'EMPTY');
    assert.equal(cycle.enabled_profile_count, '0');
    assert.equal(cycle.worker_count, '0');
    assert.equal(cycle.pages_processed, '0');
    assert.equal(cycle.statistics_ms, null);
  } else if (scenario.profileUnavailable) {
    assert.equal(cycle.outcome, 'UNAVAILABLE');
    assert.equal(cycle.applied_profile_count, '0');
    assert.equal(cycle.unavailable_profile_count, '1');
    assert.equal(profiles[0].outcome, 'UNAVAILABLE');
  } else if (scenario.status === 401) {
    assert.equal(cycle.outcome, 'SESSION_EXPIRED');
    assert.equal(profiles[0].outcome, 'SESSION_EXPIRED');
    assert(business.trace.some(event => event[0] === 'loop-state' && event[1] === 'PAUSED'));
  } else if (scenario.requestFailure) {
    assert.equal(cycle.outcome, 'HTTP_FAILURE');
    const poll = all.find(row => row.record_type === 'POLL');
    assert.equal(poll.outcome, 'BACKOFF');
    assert(business.trace.some(event => event[0] === 'sleep' && String(event[1]) === poll.poll_configured_ms));
  } else if (scenario.stopAfterCallback) {
    assert.equal(cycle.outcome, 'STOP_REQUESTED');
    assert.equal(profiles[0].outcome, 'STOP_REQUESTED');
  } else {
    assert.equal(cycle.outcome, 'COMPLETE');
    assert.equal(cycle.pending_depth, '0');
    const scans = business.trace.filter(([kind]) => kind === 'result').map(([, scan]) => scan);
    assert.equal(+cycle.parsed_count, scans.reduce((sum, scan) => sum + scan.transactions.length, 0));
    assert.equal(cycle.accepted_count, '2');
    assert.equal(cycle.marked_exported_count, '2');
    assert.equal(cycle.sheets_appended_count, '2');
    assert.equal(+cycle.pages_processed, scans.reduce((sum, scan) => sum + scan.perPage.length, 0));
    assert(+cycle.transactions_per_second > 0);
    if (scenario.loop) {
      const poll = all.find(row => row.record_type === 'POLL');
      assert.equal(poll.outcome, 'INTERVAL');
      assert(business.trace.some(event => event[0] === 'sleep' && String(event[1]) === poll.poll_configured_ms));
    }
    if (scenario.multiple) {
      assert.equal(workers.length, scenario.mode === 'LEGACY' ? 1 : 2);
      assert.equal(profiles.length, 3);
      const byAssignment = new Map(profiles.map(item => [item.assignment_index, item]));
      assert.equal(byAssignment.get('2').worker_id, byAssignment.get('3').worker_id);
      if (scenario.mode !== 'LEGACY') {
        assert.notEqual(byAssignment.get('1').worker_id, byAssignment.get('2').worker_id);
        assert(profiles.findIndex(item => item.assignment_index === '3') < profiles.findIndex(item => item.assignment_index === '1'));
        assert(+byAssignment.get('1').profile_active_ms > +byAssignment.get('3').profile_active_ms);
      }
      assert.notEqual(cycle.global_barrier_wait_ms, null);
      assert.notEqual(cycle.final_worker_to_barrier_ms, null);
      assert(workers.every(worker => worker.worker_wait_after_last_assignment_ms !== null));
    }
  }

  const text = fs.readFileSync(path.join(dir, filename), 'utf8');
  for (const secret of ['PRIVATE_PROFILE_ID', 'PRIVATE_PROFILE_DISPLAY', 'PRIVATE_PROFILE_TWO',
    'PRIVATE_SECOND', 'PRIVATE_THIRD', 'PRIVATE_SHEET_ID', 'PRIVATE_BUSINESS_ERROR', 'TEST_CSRF_TOKEN',
    'PRIVATE_COOKIE', 'PRIVATE_AUTHORIZATION', 'p1-panel.invalid', 'MASTER',
    ...business.rows.flatMap(row => [row.user_id, row.account_number, row.transaction_fingerprint,
      row.transaction_fingerprint.slice(0, 8).toUpperCase(), row.process_date])]) assert(!text.includes(secret));
  return { all, cycle };
}

async function parity(temporary, reference, referenceName = 'verified frozen') {
  const cases = [
    ['fast', { loop: true }],
    ['auto-two-worker-reuse', { mode: 'AUTO', multiple: true, cycleWorkDelay: 20, strategy: 'BATCHED' }],
    ['legacy-single', { mode: 'LEGACY', multiple: true, strategy: 'BATCHED' }],
    ['empty', { emptyProfiles: true }],
    ['unavailable', { profileUnavailable: true }],
    ['session-pause', { status: 401, loop: true }],
    ['retry-backoff', { requestFailure: true, loop: true }],
    ['cooperative-stop', { stopAfterCallback: true }],
  ];
  for (const [name, extra] of cases) {
    const scenario = { ...extra, traceSqlite: true };
    const offDir = path.join(temporary, 'cycle-' + name + '-off');
    const control = await exercise(offDir, current, scenario);
    assert.equal(read(offDir).length, 0);
    if (reference) {
      const prior = await exercise(path.join(temporary, 'cycle-' + name + '-prior'), reference, scenario);
      assert.deepEqual(control.business, prior.business, name + ' immediate or frozen reference');
    }
    for (let bits = 1; bits < 8; bits++) {
      const page = Boolean(bits & 1), exports = Boolean(bits & 2), cycles = Boolean(bits & 4);
      const dir = path.join(temporary, 'cycle-' + name + '-' + bits);
      const logs = [];
      const warn = message => logs.push(message);
      const p = createPagePerformance(page ? '1' : undefined, dir, warn);
      const e = createExportPerformance(exports ? '1' : undefined, dir, warn);
      const c = createCyclePerformance(cycles ? '1' : undefined, dir, warn);
      const result = await exercise(dir, current, scenario, p, e, c);
      assert.deepEqual(result.business, control.business, name + ' activation ' + bits);
      assert.equal(read(dir).length > 0, cycles);
      assert.equal(csv(dir, 'performance-export.csv').length > 0, exports);
      assert.equal(csv(dir).length > 0, page && !scenario.emptyProfiles && !scenario.profileUnavailable);
      assert.equal(logs.length, 0);
      if (cycles) {
        assertRecords(dir, scenario, result.business, page, exports);
        if (bits === 7 && name === 'auto-two-worker-reuse' && process.env.P1_CYCLE_SAMPLE_PATH) {
          fs.copyFileSync(path.join(dir, filename), process.env.P1_CYCLE_SAMPLE_PATH);
        }
      }
    }
    console.log(`PASS cycle activation: ${name} (eight combinations${reference ? ', ' + referenceName : ''})`);
  }
}

async function systemAndFaults(temporary) {
  assert.equal(createCyclePerformance('0', temporary, assert.fail), undefined);
  assert.equal(rate(5, 0), null);
  assert.equal(rate(5, null), null);
  assert.equal(rate(5, 100), 50);
  assert.deepEqual(cpuValues({ user: 125000, system: 25000 }, 100),
    { process_cpu_user_ms: 125, process_cpu_system_ms: 25, process_cpu_percent: 150 });
  assert.deepEqual(delayValues({ count: 1 }), {event_loop_delay_sample_count: 1});
  assert.deepEqual(delayValues({ count: 3, mean: 4e6, max: 8e6, percentile: p => { assert.equal(p, 95); return 6e6; } }),
    {event_loop_delay_sample_count: 3, event_loop_delay_mean_ms: 4, event_loop_delay_p95_ms: 6, event_loop_delay_max_ms: 8});
  const probe = new CycleSystemProbe();
  const end = probe.begin();
  assert(probe.active);
  const overlap = probe.begin();
  assert.equal(overlap(1).event_loop_delay_sample_count, undefined);
  await new Promise(resolve => setTimeout(resolve, 55));
  const sampled = end(55);
  assert.equal(probe.active, undefined);
  assert(sampled.rss_end_bytes > 0);
  assert(Number.isFinite(sampled.event_loop_utilization));
  const interrupted = probe.begin();
  probe.close();
  assert.equal(probe.active, undefined);
  assert.equal(interrupted(1).event_loop_delay_sample_count, undefined);
  console.log('PASS cycle system: CPU normalization, memory, event-loop units, percentiles, overlap, insufficient samples and cleanup');

  const restartDir = path.join(temporary, 'cycle-restart');
  const restart = createCyclePerformance('1', restartDir, assert.fail);
  const restartPage = createPagePerformance('1', restartDir, assert.fail);
  const restartExport = createExportPerformance('1', restartDir, assert.fail);
  const restartFixture = { restart: true, traceSqlite: true };
  const restarted = await exercise(restartDir, current, restartFixture, restartPage, restartExport, restart);
  assert.deepEqual(restarted.business, (await exercise(path.join(temporary, 'restart-off'), current, restartFixture)).business);
  const cycles = read(restartDir).filter(row => row.record_type === 'CYCLE');
  assert.equal(cycles.length, 2);
  assert.notEqual(cycles[0].run_id, cycles[1].run_id);
  for (const row of [...csv(restartDir), ...csv(restartDir, 'performance-export.csv')]) {
    if (row.cycle_id === null) {
      assert.equal(row.trigger, 'startup');
      assert(cycles.some(cycle => cycle.run_id === row.run_id));
    } else {
      assert(cycles.some(cycle => cycle.cycle_id === row.cycle_id && cycle.run_id === row.run_id));
    }
  }
  console.log('PASS cycle restart: fresh run IDs, matching stream attribution, startup outside a cycle');

  const logs = [];
  const messages = message => logs.push(message);
  const create = name => createCyclePerformance('1', path.join(temporary, name), messages);
  const sink = create('cycle-saturation').sink;
  const record = { serialize: () => '1\n' };
  for (let i = 0; i < 257; i++) sink.submit(record);
  assert.equal(sink.accounting.queued, 256);
  sink.discard();
  sink.discard();
  assert.equal(sink.dropped, 257);
  const serializer = create('cycle-serialization').sink;
  serializer.submit({ serialize() { throw privateError; } });
  assert.equal(serializer.dropped, 1);
  const brokenRotation = create('cycle-rotation').sink;
  const large = { serialize: () => 'x'.repeat(600_000) + '\n' };
  brokenRotation.rotate = async () => { throw privateError; };
  brokenRotation.submit(large);
  brokenRotation.submit(large);
  await brokenRotation.flush();
  assert.equal(brokenRotation.accounting.persisted, 1);
  assert.equal(brokenRotation.dropped, 1);

  const partial = create('cycle-partial').sink;
  const append = fs.promises.appendFile;
  let notify, resume;
  const entered = new Promise(resolve => { notify = resolve; });
  const continueWrite = new Promise(resolve => { resume = resolve; });
  fs.promises.appendFile = async (...args) => {
    notify();
    await continueWrite;
    await append(args[0], args[1].split('\n')[0] + '\n1\n', args[2]);
    throw privateError;
  };
  try {
    partial.submit(record);
    partial.submit(record);
    const writing = partial.flush();
    await entered;
    partial.submit(record);
    partial.discard();
    partial.discard();
    assert.equal(partial.accounting.inFlight, 2);
    resume();
    await writing;
    assert.deepEqual(partial.accounting, {
      persisted: 0, dropped: 1, uncertain: 2, suppressed: 0, queued: 0, inFlight: 0,
    });
  } finally { fs.promises.appendFile = append; }

  const dir = path.join(temporary, 'cycle-io');
  fs.writeFileSync(dir, '');
  for (const scenario of [{}, { manualFailure: true }, { sqliteFailure: true }]) {
    const suffix = Object.keys(scenario).join('-') || 'ok';
    const failure = create('cycle-io');
    failure.system.begin = () => { throw privateError; };
    const result = await exercise(path.join(temporary, 'cycle-fault-' + suffix), current, scenario, undefined, undefined, failure);
    const control = await exercise(path.join(temporary, 'cycle-control-' + suffix), current, scenario);
    assert.deepEqual(result.business, control.business);
    if (!scenario.manualFailure) assert(failure.sink.dropped > 0);
  }
  assert(logs.every(message => message === 'Cycle performance diagnostics skipped records or could not confirm writes.'));
  console.log('PASS cycle sink: saturation, serializer, rotation, partial in-flight write, idempotent discard and business/system fault isolation');
}

module.exports = { parity, systemAndFaults };
