const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { historical, canonical, applyCandidate } = require('../p1-t01-r2/integrity');
const prior = require('../p2a-t05/integrity');
const baseline = '4166f7900be5772cc72959bc30cd28a7e5e58720';
const candidates = {
  "src/main/services/maintenance-service.ts": "44d78b12b7e83b600cc25b8882360b427571cf0b58877491fcdf04af741b0a02",
  "src/main/services/monitoring-engine.ts": "0a7ff624d65e69c4d02170e374e25315f40d0f51706403ac4cbe43c7b46c1b88",
  "src/main/services/google-sheets-service.ts": "a5e3de643a8f3385e5854687f5f4c46c42e6a9fa350e39bd91d56bcecac9e226"
};

function verifyLifecycleCandidate(root, file, reference, actual, expected) {
  if (!Object.hasOwn(candidates, file)) return prior.verifyLifecycleCandidate(root, file, reference, actual, expected);
  const before = historical(root, baseline, file);
  prior.verifyLifecycleCandidate(root, file, reference, before, expected);
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), candidates[file]);
  assert.equal(canonical(actual), applyCandidate(file, before, patch.toString()), 'Unexpected protected source outside the exact P2A-T06 candidate');
}
module.exports = { ...prior, candidates, verifyLifecycleCandidate };
