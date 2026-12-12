const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { applyCandidate, canonical, frozen, hash, historical, reviewed, verifyCandidate } =
  require('../p1-t01-r2/integrity');

const engine = 'src/main/services/monitoring-engine.ts';
const approvedR3 = '107c4c779f4e0badaa6b8ab8f98312cdecce0ea3';
const artifacts = Object.freeze({
  'src/main/services/monitoring-engine.ts': 'adbe7c684d6985a85e9fb9a69d837329a9351203e740da548511ef4b3b59ecbb',
  'src/main/services/google-sheets-service.ts': '3960a594d54c21d92308ba9db470b390eb61330cb3886c9e1b61d5b4da26e40f',
  'src/main/services/pending-export-recovery.ts': '1e8acabf10ff334d34ffa09e69e9361ad21c1de1633b814f3c77c2aa0fb91ea5',
});

function hasExportException(file) {
  return Object.hasOwn(artifacts, file);
}

function verifyExportCandidate(root, file, reference, actual, originalHash) {
  assert(hasExportException(file), `Unregistered export exception: ${file}`);
  const approved = historical(root, approvedR3, file);
  if (file === engine) {
    assert.equal(reference, frozen, 'Unauthorized engine source reference');
    assert.equal(originalHash, '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7');
    verifyCandidate(root, file, reference, approved, originalHash);
  } else {
    assert.equal(reference, reviewed, 'Unauthorized recovery/Sheets source reference');
    assert.equal(approved, historical(root, reference, file), `Approved R3 source mismatches original: ${file}`);
  }
  const patch = canonical(fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'), 'utf8'));
  assert.equal(hash(patch), artifacts[file], `Export candidate artifact changed: ${file}`);
  assert(canonical(actual) === applyCandidate(file, approved, patch), `Unexpected protected source outside the exact P1-T02 candidate: ${file}`);
}

module.exports = { hasExportException, verifyExportCandidate };
