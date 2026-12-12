const assert = require('node:assert/strict');
const path = require('node:path');
const { exercise, current } = require('../../verify-page-performance');

module.exports = async function causalTests(temporary, approved) {
  for (const profiles of [1, 2]) {
    const base = { mode: profiles === 1 ? 'LEGACY' : 'FAST', strategy: 'PER_PAGE', workload: { profiles },
      destinationStartup: true, strictRun: true, destinationScope: {}, causal: true };
    const reference = await exercise(path.join(temporary, 'causal-ref-' + profiles), path.join(approved, 'dist/main/main'), base);
    const candidate = await exercise(path.join(temporary, 'causal-current-' + profiles), current, base);
    function verify(actual) {
      assert.equal(actual.business.failure, undefined);
      const trace = actual.business.trace.filter(([event]) => event.startsWith('causal-'));
      const index = (type, worker, page) => trace.findIndex(item => item[0] === type && item[1] === worker && item[2] === page);
      for (let worker = 0; worker < profiles; worker++) {
        for (const page of [1, 2]) {
          const admitted = index('causal-trigger', worker, page);
          const settled = index('causal-settled', worker, page);
          const completed = index('causal-page-end', worker, page);
          assert(index('causal-page-start', worker, page) >= 0);
          assert(admitted > index('causal-page-start', worker, page) && settled > admitted && completed > settled);
          assert.equal(trace[admitted][3], 'per_page');
          if (page === 1) assert(index('causal-page-start', worker, 2) > completed);
        }
      }
      if (profiles > 1) {
        assert(index('causal-page-start', 1, 1) > index('causal-page-end', 0, 1));
      }
      return trace;
    }
    verify(reference);
    const trace = verify(candidate);
    for (const field of ['rows', 'remote', 'marker']) assert.deepEqual(candidate.business[field], reference.business[field]);
    assert.deepEqual(candidate.bindings, reference.bindings);
    const placement = (actual, kind) => actual.business.trace.filter(([label]) => label === kind).map(([, value]) =>
      kind === 'sheets-update' ? [value.range, value.requestBody.values] : [
        'MASTER!B' + (value.requestBody.data[0].dataFilter.gridRange.startRowIndex + 1) + ':E'
          + value.requestBody.data[0].dataFilter.gridRange.endRowIndex, value.requestBody.data[0].values]);
    if (profiles === 1) assert.deepEqual(placement(candidate, 'durable-values-update'), placement(reference, 'sheets-update'));
    console.log('PASS R2 causal PER_PAGE with ' + profiles + ' worker(s) ' + JSON.stringify(trace));
  }
};
