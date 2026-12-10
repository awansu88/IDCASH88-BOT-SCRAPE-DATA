const assert = require('node:assert/strict');

const completion = 'P2A-T01 REQUIRED CASES COMPLETED';

function requireCompletion(result) {
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Required lifecycle/diagnostics/integrity execution failed');
  assert(result.stdout?.split(/\r?\n/).includes(completion), 'Required task validation did not complete');
}

module.exports = { completion, requireCompletion };
