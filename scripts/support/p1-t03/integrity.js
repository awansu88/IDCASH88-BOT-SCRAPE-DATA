const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { applyCandidate, canonical, hash, historical } = require('../p1-t01-r2/integrity');
const { verifyExportCandidate } = require('../p1-t02/integrity');

const engine = 'src/main/services/monitoring-engine.ts';
const approvedT02 = '6aab2af157bd4f97ea0c14912807d5f0fdbdf294';
const digest = '92272d156e7a5deb01db1ce9c0c7d6b19577ee274afd8034d1d2821913dbee3f';

function hasCycleException(file) { return file === engine; }

function verifyCycleCandidate(root, file, reference, actual, originalHash) {
  assert(hasCycleException(file), 'Unregistered cycle exception');
  const approved = historical(root, approvedT02, file);
  verifyExportCandidate(root, file, reference, approved, originalHash);
  const patch = canonical(fs.readFileSync(path.join(__dirname, 'monitoring-engine.ts.patch'), 'utf8'));
  assert.equal(hash(patch), digest, 'Cycle candidate artifact changed');
  assert(canonical(actual) === applyCandidate(file, approved, patch),
    'Unexpected protected source outside the exact P1-T03 candidate');
}

module.exports = { hasCycleException, verifyCycleCandidate };
