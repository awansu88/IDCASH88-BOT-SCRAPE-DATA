const assert = require('node:assert/strict');
const path = require('node:path');
const { exercise, current, csv } = require('../../verify-page-performance');
const { services, files } = require('../p1-t04/validation');

async function parity(temporary, approved) {
  const preceding = path.join(approved, 'dist/main/main');
  for (const remoteMatch of [false, true]) {
    const options = { destinationStartup: true, destinationScope: {}, startup: true,
      recoverRemoteMatch: remoteMatch, traceSqlite: true };
    const previous = await exercise(path.join(temporary, 'cutover-previous-' + remoteMatch), preceding,
      { ...options, boundPendingOnOpen: true });
    const candidate = await exercise(path.join(temporary, 'cutover-candidate-' + remoteMatch), current,
      { ...options, historicalBoundOnOpen: true, assertDurableRestartHold: true });
    assert.equal(previous.business.rows[0].export_status, 'exported');
    assert.equal(candidate.business.rows[0].export_status, 'pending');
    assert.equal(candidate.monitoringState, 'HOLD');
    assert.equal(candidate.business.marker, null);
    assert.deepEqual(candidate.bindings, previous.bindings);
    const { export_status, ...unchanged } = previous.business.rows[0];
    assert.deepEqual(candidate.business.rows[0], { ...unchanged, export_status: 'pending' });
    assert(!candidate.business.trace.some(([kind]) => ['sheets-update', 'durable-values-update'].includes(kind)));
  }
  const stopped = await exercise(path.join(temporary, 'strict-stop-issued'), current, {
    destinationScope: {}, destinationStartup: true, stopDuringExport: true, traceSqlite: true,
  });
  assert.equal(stopped.business.trace.filter(([kind]) => kind === 'durable-values-update').length, 1);
  assert(stopped.business.rows.some(row => row.export_status === 'exported'));
  assert.equal(stopped.monitoringState, 'IDLE');
  console.log('PASS T03 real strict STOP during issued request settled durable finalization');
  console.log('PASS T03 historical strict START HOLD with absent and present V1 key; previous assertions retained against approved T02');

  const fixtures = [
    { mode: 'FAST', strategy: 'PER_PAGE', profiles: 3 },
    { mode: 'AUTO', strategy: 'BATCHED', profiles: 3 },
    { mode: 'LEGACY', strategy: 'PER_PAGE', profiles: 1 },
    { mode: 'LEGACY', strategy: 'BATCHED', profiles: 3 },
  ];
  for (const fixture of fixtures) {
    const options = { ...fixture, destinationStartup: true, strictRun: true, destinationScope: {}, traceSqlite: true, workload: { profiles: fixture.profiles } };
    const name = fixture.mode + '-' + fixture.strategy;
    const reference = await exercise(path.join(temporary, name + '-approved'), preceding, options);
    assert.equal(reference.business.failure, undefined);
    assert(reference.business.rows.length > 0);
    for (let bits = 0; bits < 8; bits++) {
      const directory = path.join(temporary, name + '-' + bits);
      const candidate = await exercise(directory, current, options, ...services(bits, directory));
      assert.equal(candidate.business.failure, undefined);
      for (const field of ['rows', 'marker', 'remote']) {
        assert.deepEqual(candidate.business[field], reference.business[field], fixture.mode + ' ' + field);
      }
      assert.deepEqual(candidate.bindings, reference.bindings);
      const acquisitions = trace => trace.filter(([operation]) => ['post', 'get', 'body', 'snapshot'].includes(operation));
      assert.deepEqual(acquisitions(candidate.business.trace), acquisitions(reference.business.trace));
      const payloads = (trace, label, select) => trace.filter(([kind]) => kind === label).map(([, options]) => select(options));
      const actualBatches = payloads(candidate.business.trace, 'durable-values-update', event => event.requestBody.data[0].values);
      const baselineBatches = payloads(reference.business.trace, 'sheets-update', event => event.requestBody.values);
      if (fixture.profiles === 1 || fixture.strategy === 'BATCHED') assert.deepEqual(actualBatches, baselineBatches);
      else assert.deepEqual(actualBatches.flat(), baselineBatches.flat());
      for (const [index, file] of files.entries()) assert.equal(csv(directory, file).length > 0, Boolean(bits & (1 << index)));
    }
    console.log('PASS T03 approved-reference business parity and eight diagnostics states ' + fixture.mode + '/' + fixture.strategy);
  }
}

module.exports = { parity };
