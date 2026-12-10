const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { current, exercise, privateError } = require('../../verify-page-performance');
const { files, services } = require('../p1-t04/validation');
const { createPagePerformance } = require(path.join(current, 'diagnostics/page-performance'));

async function pressure(temporary) {
  const directory = path.join(temporary, 't04-r2-pressure');
  const sinks = services(7, directory, () => {}).map(service => service.sink);
  const original = fs.promises.appendFile;
  const gates = files.map(() => {
    let entered, release;
    const ready = new Promise(resolve => { entered = resolve; });
    const blocked = new Promise(resolve => { release = resolve; });
    return { ready, blocked, entered, release };
  });
  fs.promises.appendFile = async (file, text, options) => {
    const index = files.indexOf(path.basename(file));
    if (index < 0 || path.dirname(file) !== directory) return original(file, text, options);
    const gate = gates[index];
    gate.entered();
    await gate.blocked;
    if (index === 1) {
      await original(file, text.slice(0, text.indexOf('\n', text.indexOf('\n') + 1) + 1), options);
      throw privateError;
    }
    return original(file, text, options);
  };
  const writes = [];
  const row = { serialize: () => 'ü,1\n' };
  try {
    for (const sink of sinks) {
      for (let i = 0; i < 256; i++) sink.submit(row);
      writes.push(sink.flush());
    }
    await Promise.all(gates.map(gate => gate.ready));
    for (const sink of sinks) {
      for (let i = 0; i < 257; i++) sink.submit(row);
      assert.equal(sink.accounting.inFlight, 256);
      assert.equal(sink.accounting.queued, 256);
      assert.equal(sink.accounting.dropped, 1);
    }
    sinks[0].discard();
    sinks[0].discard();
    assert.equal(sinks[0].accounting.inFlight, 256);
    assert.equal(sinks[2].accounting.queued, 256);
  } finally {
    gates.forEach(gate => gate.release());
    await Promise.all(writes);
    fs.promises.appendFile = original;
  }
  await sinks[2].flush();
  for (let i = 0; i < sinks.length; i++) {
    const accounting = sinks[i].accounting;
    assert.equal(accounting.persisted + accounting.dropped + accounting.uncertain, 513);
    assert.equal(accounting.queued + accounting.inFlight + accounting.suppressed, 0);
    assert.equal(accounting.uncertain, i === 1 ? 256 : 0);
    assert.equal(accounting.persisted, [256, 0, 512][i]);
  }
  console.log('PASS R2 pressure: 768 queued and 768 in-flight, independent discard, partial append and late completion');
}

async function batched(temporary) {
  const create = name => createPagePerformance('1', path.join(temporary, name), () => {});
  const service = create('t04-r2-batched');
  const profile = service.profile(service.id(), service.id(), true);
  const add = number => {
    profile.begin('FAST', number);
    profile.trusted(1, 0, 0);
    profile.finish('END_OF_PAGINATION');
  };
  add(1);
  const push = profile.batchedPages.push;
  profile.batchedPages.push = () => { throw privateError; };
  add(2);
  profile.batchedPages.push = push;
  add(3);
  assert(profile.nextBatchedRow());
  assert.equal(profile.nextBatchedRow(), undefined);
  profile.publish();
  profile.publish();
  await service.sink.flush();
  assert.deepEqual(service.sink.accounting,
    { persisted: 1, dropped: 1, uncertain: 0, suppressed: 1, queued: 0, inFlight: 0 });

  const failedSink = create('t04-r2-schedule').sink;
  failedSink.armFlush = () => { throw privateError; };
  failedSink.submit({ serialize: () => '1\n' });
  await failedSink.flush();
  failedSink.discard();
  assert.deepEqual(failedSink.accounting,
    { persisted: 0, dropped: 1, uncertain: 0, suppressed: 0, queued: 0, inFlight: 0 });
  console.log('PASS R2 BATCHED association prefix and exactly-once drop after flush scheduling failure');
}

async function batchedPublication(temporary) {
  const create = name => createPagePerformance('1', path.join(temporary, 't04-r2-batched-' + name), () => {});
  const prepare = (service, number, operation) => {
    const profile = service.profile(service.id(), service.id(), true);
    for (let i = 0; i < number; i++) {
      profile.begin('FAST', i + 1);
      profile.trusted(1, 0, 0);
      if (profile.current) operation?.(profile.current, i);
      profile.finish('END_OF_PAGINATION');
    }
    return profile;
  };

  const completion = create('completion');
  const gap = prepare(completion, 3, (page, index) => {
    if (index === 1) page.finish = () => { throw privateError; };
  });
  assert(gap.nextBatchedRow());
  assert.equal(gap.nextBatchedRow(), undefined);
  gap.publish();
  await completion.sink.flush();
  assert.equal(completion.sink.accounting.persisted, 1);
  assert.equal(completion.sink.accounting.dropped, 1);
  assert.equal(completion.sink.accounting.suppressed, 1);

  const saturation = create('saturation');
  const full = prepare(saturation, 257, (page, index) => {
    if (index === 0) page.serialize = () => { throw privateError; };
  });
  for (let i = 0; i < 255; i++) saturation.sink.submit({ serialize: () => '1\n' });
  full.publish();
  await saturation.sink.flush();
  assert.equal(saturation.sink.accounting.persisted, 256);
  assert.equal(saturation.sink.accounting.dropped, 255);
  assert.equal(saturation.sink.accounting.suppressed, 1);

  const rotation = create('rotation');
  rotation.sink.rotate = async () => { throw privateError; };
  prepare(rotation, 2, page => {
    page.serialize = () => 'a'.repeat(600_000) + '\n';
  }).publish();
  await rotation.sink.flush();
  assert.equal(rotation.sink.accounting.persisted, 1);
  assert.equal(rotation.sink.accounting.dropped, 1);

  const partial = create('partial');
  const append = fs.promises.appendFile;
  fs.promises.appendFile = async (file, contents, options) => {
    const breakAfterHeader = contents.indexOf('\n') + 1;
    await append(file, contents.slice(0, breakAfterHeader), options);
    throw privateError;
  };
  try {
    prepare(partial, 2).publish();
    await partial.sink.flush();
  } finally { fs.promises.appendFile = append; }
  assert.equal(partial.sink.accounting.uncertain, 2);
  assert.equal(partial.sink.accounting.dropped, 0);

  const directory = path.join(temporary, 't04-r2-batched-business');
  const fixture = { strategy: 'BATCHED', sqliteFailure: true, traceSqlite: true };
  const diagnostic = createPagePerformance('1', directory, () => {});
  const before = await exercise(path.join(temporary, 't04-r2-batched-control'), current, fixture);
  const after = await exercise(directory, current, fixture, diagnostic);
  assert(before.business.failure);
  assert.deepEqual(after.business, before.business);
  assert(diagnostic.sink.accounting.persisted > 0);
  console.log('PASS R2 BATCHED completion, saturation, serialization, rotation, partial append and interrupted business parity');
}

async function identityFaults(temporary) {
  const cases = [
    ['run', 7, 0, 'startMonitoring', { restart: true }, [1, 1, 1]],
    ['cycle', 7, 0, 'beginCycleObservation', {}, [0, 0, 1]],
    ['page-profile', 7, 0, 'PagePerformance.profile', {}, [1, 0, 0]],
    ['page', 7, 0, 'ProfilePerformance.begin', {}, [1, 0, 0]],
    ['export', 7, 1, 'enqueue', {}, [0, 1, 0]],
    ['worker', 7, 2, 'worker', {}, [0, 0, 1]],
    ['cycle-record', 7, 2, 'emit', {}, [0, 0, 1]],
    ['fallback-profile', 6, 1, 'runWorker', {}, [0, 1, 0]],
    ['fallback-page', 6, 1, 'onPage', {}, [0, 1, 0]],
  ];
  for (const [name, flags, source, caller, fixture, counts] of cases) {
    const directory = path.join(temporary, 't04-r2-id-' + name);
    const diagnostics = services(flags, directory, () => {});
    let injections = 0;
    const configureDiagnostics = () => {
      const service = diagnostics[source];
      const original = service.id.bind(service);
      service.id = () => {
        const stack = new Error().stack.split('\n');
        if (!injections && stack.slice(2).some(frame => frame.includes(caller))) {
          injections++;
          throw privateError;
        }
        return original();
      };
    };
    const before = await exercise(path.join(temporary, 't04-r2-id-control-' + name), current, fixture);
    const after = await exercise(directory, current, { ...fixture, configureDiagnostics }, ...diagnostics);
    assert.equal(injections, 1, name);
    assert.deepEqual(after.business, before.business, name);
    assert.deepEqual(diagnostics.map(service => service?.sink.accounting.suppressed ?? 0), counts, name);
    assert(diagnostics.every(service => !service || service.sink.accounting.dropped === 0));
    console.log('PASS R2 identity: ' + name);
  }

  const directory = path.join(temporary, 't04-r2-poll');
  const diagnostics = services(4, directory, () => {});
  const { sink } = diagnostics[2];
  const attempt = sink.attempt.bind(sink);
  let injections = 0;
  sink.attempt = operation => {
    if (operation.toString().includes('start: performance.now(), time: new Date().toISOString()')) {
      injections++;
      return attempt(() => { throw privateError; });
    }
    return attempt(operation);
  };
  const fixture = { loop: true };
  const before = await exercise(path.join(temporary, 't04-r2-poll-control'), current, fixture);
  const after = await exercise(directory, current, fixture, ...diagnostics);
  assert.equal(injections, 1);
  assert.deepEqual(after.business, before.business);
  assert.equal(sink.accounting.suppressed, 1);
  assert.equal(sink.accounting.dropped, 0);
  console.log('PASS R2 identity: poll observation');
}

module.exports = async temporary => {
  await identityFaults(temporary);
  await batched(temporary);
  await batchedPublication(temporary);
  await pressure(temporary);
};
