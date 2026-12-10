const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { buildFrozen } = require('./support/p1-t01-r3/frozen-baseline');
const { files, services, buildCheckpoint } = require('./support/p1-t04/validation');
const { current, csv, exercise } = require('./verify-page-performance');

const root = path.resolve(__dirname, '..');
const exportModule = require(path.join(current, 'diagnostics/export-performance'));
const matched = Boolean(process.env.P1_T04_R1_CHECKOUT);
const states = ['FROZEN', 'OFF', 'PAGE', 'EXPORT', 'PAGE_EXPORT', 'CYCLE', 'PAGE_CYCLE', 'EXPORT_CYCLE', 'ALL'];
const flags = Object.fromEntries(states.slice(1).map((name, bits) => [name, bits]));
const extended = process.env.P1_T04_EXTENDED === '1';
const warmups = extended ? 0 : 3;
const repetitions = extended ? 1 : 11;
const basic = { profiles: 1 };
const core = { profiles: 4 };
const workloads = extended ? [
  ['extended-per-page', 'FAST', 'PER_PAGE',
    { ...core, cycles: 84, latencyMs: 90, sampleIntervalMs: 1000, sheetRows: Array.from({ length: 1000 }, () => ['TEST_REMOTE_CELL']) },
    ['FROZEN', 'OFF', 'ALL']],
  ['extended-batched', 'FAST', 'BATCHED', { ...core, cycles: 24, latencyMs: 90, sampleIntervalMs: 1000 },
    ['FROZEN', 'OFF', 'ALL']],
] : [
  ['local', 'FAST', 'PER_PAGE', basic, states.slice(0, 2).concat('ALL')],
  ['fast-per-page', 'FAST', 'PER_PAGE', core, states],
  ['fast-batched', 'FAST', 'BATCHED', core, ['FROZEN', 'OFF', 'ALL']],
  ['legacy-batched', 'LEGACY', 'BATCHED', core, ['FROZEN', 'OFF', 'ALL']],
  ['sustained', 'FAST', 'PER_PAGE', { ...core, cycles: 6, latencyMs: 35 }, ['FROZEN', 'OFF', 'ALL']],
  ...[0, 1000, 10000, 33000, 50000, 100000].map(size => [
    'sheets-' + size, 'FAST', 'PER_PAGE',
    { ...basic, sheetRows: Array.from({ length: size }, () => ['TEST_REMOTE_CELL']) },
    ['FROZEN', 'OFF', 'EXPORT', 'ALL'],
  ]),
];

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
function describe(values) {
  const mid = median(values);
  return { count: values.length, median: mid, min: Math.min(...values), max: Math.max(...values),
    mad: median(values.map(value => Math.abs(value - mid))) };
}

const compareStates = selections => matched && !extended ? [...selections, 'R1_OFF', 'R1_ALL',
  ...(selections.includes('EXPORT') && !selections.includes('PAGE') ? ['R1_EXPORT'] : [])] : selections;

async function benchmark(temporary, frozen, destination, r1) {
  for (const [name, mode, strategy, workload, originalSelections] of workloads) {
    const selections = compareStates(originalSelections);
    const scenario = { mode, strategy, workload, traceSqlite: true };
    let reference;
    for (let round = -warmups; round < repetitions; round++) {
      for (let offset = 0; offset < selections.length; offset++) {
        const state = selections[(round + warmups + offset) % selections.length];
        const directory = path.join(temporary, name + '-' + round + '-' + state);
        const prior = state.startsWith('R1_');
        const build = prior ? r1 : state === 'FROZEN' ? frozen : current;
        const diagnostics = services(flags[prior ? state.slice(3) : state] ?? 0, directory, undefined, build);
        const probe = monitorEventLoopDelay({ resolution: 10 });
        const utilization = performance.eventLoopUtilization();
        probe.enable();
        const begin = performance.now();
        const result = await exercise(directory, build, scenario, ...diagnostics);
        const workloadMs = performance.now() - begin;
        probe.disable();
        const eventLoop = {
          utilization: performance.eventLoopUtilization(utilization).utilization,
          samples: probe.count,
          p95Ms: probe.count > 1 ? probe.percentile(95) / 1e6 : null,
        };
        const { business, processingMs, flushMs, during, after, resource } = result;
        assert.equal(business.failure, undefined);
        const cycles = workload.cycles ?? 1;
        assert.equal(business.rows.length, workload.profiles * cycles * 2);
        if (!reference) reference = business;
        // FAST workers can legitimately interleave. Use ordered output for single-worker fixtures.
        if (workload.profiles === 1 || mode === 'LEGACY') assert.deepEqual(business, reference);
        else {
          assert.deepEqual(business.rows.map(row => row.transaction_fingerprint).sort(),
            reference.rows.map(row => row.transaction_fingerprint).sort());
          assert(business.rows.every(row => row.export_status === reference.rows[0].export_status));
          assert.deepEqual([...business.remote].sort(), [...reference.remote].sort());
        }
        for (const counter of after) {
          assert(counter.persisted > 0);
          assert.equal(counter.dropped + counter.uncertain + counter.suppressed + counter.queued + counter.inFlight, 0);
        }
        if ((name === 'sustained' || extended) && (state === 'ALL' || state === 'R1_ALL')) assert(during.every(counter => counter.persisted > 0));
        const cycleRows = csv(directory, files[2]);
        const active = cycleRows.filter(row => row.record_type === 'CYCLE');
        const workers = cycleRows.filter(row => row.record_type === 'WORKER');
        const profiles = cycleRows.filter(row => row.record_type === 'PROFILE');
        const countEvents = kind => business.trace.filter(event => event[0] === kind).length;
        const pages = business.trace.filter(event => event[0] === 'result')
          .reduce((count, [, result]) => count + result.perPage.length, 0);
        const sample = { workload: name, mode, strategy, profiles: workload.profiles, cycles, pages,
          transactions: business.rows.length, remoteRows: workload.sheetRows?.length ?? null,
          syntheticLatencyMsPerFastBody: workload.latencyMs ?? 0, state, round, offset, warmup: round < 0,
          processingMs, finalFlushMs: flushMs, processingPlusFinalFlushMs: processingMs + flushMs, workloadMs,
          pagesPerSecond: pages * 1000 / processingMs, transactionsPerSecond: business.rows.length * 1000 / processingMs,
          sheetReads: countEvents('sheets-get'), sheetWrites: countEvents('sheets-update'), sqlCallsTraced: countEvents('sqlite'),
          writeCells: business.trace.filter(event => event[0] === 'sheets-update')
            .reduce((total, [, request]) => total + request.requestBody.values.length * 4, 0),
          eventLoop, resource, snapshots: result.snapshots, diagnostics: diagnostics.flatMap((service, index) => service ? [
            { file: files[index], bytes: fs.statSync(path.join(directory, files[index])).size,
              atProcessingEnd: during.shift(), afterFlush: after.shift() },
          ] : []),
          cycleMs: active.map(row => +row.cycle_total_ms),
          pendingDepth: active.map(row => row.pending_depth === null ? null : +row.pending_depth),
          profileMs: profiles.map(row => +row.profile_active_ms),
          workerActiveMs: workers.map(row => +row.worker_active_ms),
          workerPostCompletionMs: workers.map(row => +row.worker_wait_after_last_assignment_ms),
        };
        fs.appendFileSync(destination, JSON.stringify(sample) + '\n');
        fs.rmSync(directory, { recursive: true, force: true });
      }
    }
    console.log('Measured ' + name + ' in ' + selections.length + ' states with ' + repetitions + ' repetitions each');
  }
}

async function returnedCells(temporary, destination) {
  for (const size of [0, 1000, 10000, 33000, 50000, 100000]) {
    const values = Array.from({ length: size }, () => ['TEST_REMOTE_CELL']);
    const metric = new exportModule.ExportMeasurement('fixture', 'manual', {}, undefined);
    const samplesMs = [];
    for (let round = -warmups; round < repetitions; round++) {
      const before = performance.now();
      for (let i = 0; i < 80; i++) metric.read('key', values);
      const average = (performance.now() - before) / 80;
      if (round >= 0) samplesMs.push(average);
    }

    let observedLengthReads = 0;
    const row = new Proxy(['TEST_REMOTE_CELL'], { get(array, key, receiver) {
      if (key === 'length') observedLengthReads++;
      return Reflect.get(array, key, receiver);
    } });
    const parityValues = Array(size).fill(row);
    const off = path.join(temporary, 'cell-off-' + size);
    const on = path.join(temporary, 'cell-on-' + size);
    const fixture = { workload: { profiles: 1, sheetRows: parityValues } };
    const offResult = await exercise(off, current, fixture);
    const offLengthReads = observedLengthReads;
    const onResult = await exercise(on, current, fixture, ...services(2, on));
    const onLengthReads = observedLengthReads - offLengthReads;
    assert.deepEqual(onResult.business, offResult.business);
    assert.equal(offLengthReads, 0);
    const reads = offResult.business.trace.filter(event => event[0] === 'sheets-get').length;
    assert.equal(onLengthReads, size * reads);
    fs.appendFileSync(destination, JSON.stringify({ size, offLengthReads, onLengthReads, reads,
      measuredInvocationsPerSample: 80, samplesMs, isolatedMsPerTraversal: describe(samplesMs) }) + '\n');
  }
}

async function main() {
  const output = process.argv[2];
  assert(output, 'Pass an empty output directory');
  fs.mkdirSync(output, { recursive: true });
  const raw = path.join(output, 'benchmark-samples.jsonl');
  const cell = path.join(output, 'returned-cell-counting.jsonl');
  assert(!fs.existsSync(raw) && !fs.existsSync(cell), 'Benchmark output already exists');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-bench-t04-'));
  try {
    const frozen = buildFrozen(process.env.P1_FROZEN_CHECKOUT, temporary, root);
    const prior = matched ? buildCheckpoint(process.env.P1_T04_R1_CHECKOUT, temporary, 'T04-R1') : undefined;
    await benchmark(temporary, frozen, raw, prior);
    if (!extended) await returnedCells(temporary, cell);
    const samples = fs.readFileSync(raw, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(row => !row.warmup);
    const groups = {};
    for (const [name, , , , originalSelections] of workloads) {
      const selections = compareStates(originalSelections);
      const rows = state => samples.filter(sample => sample.workload === name && sample.state === state);
      const summaries = Object.fromEntries(selections.map(state => [state, Object.fromEntries(
        ['processingMs', 'finalFlushMs', 'processingPlusFinalFlushMs', 'workloadMs'].map(metric =>
          [metric, describe(rows(state).map(row => row[metric]))]),
      )]));
      const compare = (state, baseline) => {
        const a = rows(state), b = rows(baseline);
        const medianDeltaMs = summaries[state].processingMs.median - summaries[baseline].processingMs.median;
        return { medianDeltaMs, percent: 100 * medianDeltaMs / summaries[baseline].processingMs.median,
          matchedDeltaMs: describe(a.map((row, i) => row.processingMs - b[i].processingMs)),
          matchedPercent: describe(a.map((row, i) => (row.processingMs / b[i].processingMs - 1) * 100)) };
      };
      groups[name] = { summaries, disabled: compare('OFF', 'FROZEN'), enabled: compare('ALL', 'OFF'),
        combined: compare('ALL', 'FROZEN'),
        ...(matched && !extended ? { r1Enabled: compare('R1_ALL', 'R1_OFF'), r2VersusR1On: compare('ALL', 'R1_ALL'),
          r2VersusR1Off: compare('OFF', 'R1_OFF') } : {}),
        activationVsOff: Object.fromEntries(selections.slice(2).map(state => [state, compare(state, 'OFF')])) };
    }
    fs.writeFileSync(path.join(output, 'benchmark-summary.json'),
      JSON.stringify({ versions: process.versions, availableParallelism: os.availableParallelism(),
        warmups, repetitions, groups }, null, 2) + '\n');
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
