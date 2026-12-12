const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { historical, canonical, applyCandidate } = require('../p1-t01-r2/integrity');
const prior = require('../p2a-t04/integrity');
const baseline = '0fffe63892a8ee9e8da82fd4fe313085db2a7e83';
const candidates = {
  "src/main/ipc-handlers.ts": "2641c4a8676dd609edbdade2b64337f66fdb63d595131429dc83c3ff4ac06d0c",
  "src/main/services/maintenance-service.ts": "2c9f87185c9660b1170234e124311a43b45940889e9aa321fee3c65a0b3cffda",
  "src/main/services/monitoring-engine.ts": "a4a3729790721efaab496e94381ed2b974cda6d25819ed71f97c558f31541dcd",
  "src/main/index.ts": "451d65a552acf4990a1da49703b3464d78c12f09059ee54171345e15b0581c4b"
};

function verifyLifecycleCandidate(root, file, reference, actual, expected) {
  if (!Object.hasOwn(candidates, file)) return prior.verifyLifecycleCandidate(root, file, reference, actual, expected);
  const before = historical(root, baseline, file);
  if (prior.hasLifecycleException(file)) prior.verifyLifecycleCandidate(root, file, reference, before, expected);
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), candidates[file]);
  assert.equal(canonical(actual), applyCandidate(file, before, patch.toString()), 'Unexpected protected source outside the exact P2A-T05 candidate');
}
module.exports = { ...prior, candidates, verifyLifecycleCandidate };
