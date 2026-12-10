const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { applyCandidate, canonical, historical } = require('../p1-t01-r2/integrity');
const { verifyIntegrationCandidate } = require('../p1-t04/integrity');
const { verifyExportCandidate } = require('../p1-t02/integrity');
const approved = 'cecabfaba1db5ead34b9e8e770becf0c26a788f9';
const ipc = 'src/main/ipc-handlers.ts';
const engine = 'src/main/services/monitoring-engine.ts';
const artifacts = {
  'src/main/services/monitoring-engine.ts': 'f713d74b071a9ff7df5756eade9de34ee1fa1405c3cf00802a88c8f34e685dd6',
  'src/main/services/google-sheets-service.ts': '0d2ede9c94a29863f81b371fa6243c0bf3b032288f64ef7666fb348d71f971e6',
  'src/main/services/pending-export-recovery.ts': 'd9ac54e1ba711276d9c33d4914902cc90ebfbb829cb4cb1798980f1cd7ae642d',
  'src/main/sources/legacy-browser-source-adapter.ts': 'e68394c5b4be281b92836edf0c1465540faee6bcb5ea1d54234abba2cca09c9b',
  [ipc]: '55f2a3cda9e703c342197703842f0f8589e6271360a48e1e61e69f3128502f52',
};

function hasLifecycleException(file) { return Object.hasOwn(artifacts, file); }

function verifyLifecycleCandidate(root, file, reference, actual, originalHash) {
  assert(hasLifecycleException(file), 'Unregistered lifecycle exception');
  const preceding = historical(root, approved, file);
  if (file === engine) verifyIntegrationCandidate(root, file, reference, preceding, originalHash);
  else if (file === ipc || file === 'src/main/sources/legacy-browser-source-adapter.ts') {
    assert.equal(reference, 'd897b98f5f4d6633b32e148e65186a0669bacc05');
    assert.equal(preceding, historical(root, reference, file));
  } else verifyExportCandidate(root, file, reference, preceding);
  const artifact = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(createHash('sha256').update(artifact).digest('hex'), artifacts[file]);
  assert(canonical(actual) === applyCandidate(file, preceding, artifact.toString()),
    'Unexpected protected source outside the exact P2A-T01 candidate');
}

module.exports = { hasLifecycleException, verifyLifecycleCandidate };
