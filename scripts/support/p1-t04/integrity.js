const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const { hasCycleException, verifyCycleCandidate } = require('../p1-t03/integrity');

const approvedT03 = '86e26d47d1ee130384129b423b523b7b8bf34e77';
const digest = 'a386f93c7241f328142483716555451bfb631a109e087a2f21bc6d30aa870d94';

function verifyIntegrationCandidate(root, file, reference, actual, originalHash) {
  assert(hasCycleException(file), 'Unregistered integration exception');
  const approved = historical(root, approvedT03, file);
  verifyCycleCandidate(root, file, reference, approved, originalHash);
  const patch = readFileSync(path.join(__dirname, 'monitoring-engine.ts.patch'));
  assert.equal(createHash('sha256').update(patch).digest('hex'), digest, 'Integration candidate artifact changed');
  assert.equal(canonical(actual) === applyCandidate(file, approved, patch.toString('utf8')), true,
    'Unexpected protected source outside the exact P1-T04 candidate');
}

module.exports = { hasCycleException, verifyIntegrationCandidate };
