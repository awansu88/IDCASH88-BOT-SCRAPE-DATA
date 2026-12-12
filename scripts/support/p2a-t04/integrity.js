const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { canonical, historical, applyCandidate } = require('../p1-t01-r2/integrity');
const prior = require('../p2a-t03-r2/integrity');
const approved = '99d4eeb197a49038f8888684f5786ea07fbd1ed6';
const approvedTree = 'fbd0b29f4a123580d2d44fe28912f315ee539d8b';
const hash = data => createHash('sha256').update(data).digest('hex');
const patches = {
  "src/main/ipc-handlers.ts": "b219c8f532945f12c2a6fd7d1cf4b7bd0ee94678da1351d124af96ce4f021bd1",
  "src/main/services/config-manager.ts": "34725d0e44e826207928f4ec34406f8ff47ee91ddeb3f9c357b1f20e5ce81a14",
  "src/main/services/filter-manager.ts": "4a2bf5448845684b893d2c572f7a7f04f824e8be91abab1a6f1596e1f7b74092",
  "src/main/services/google-sheets-service.ts": "49f12c587e70aac42056326b8b23409366435eba69393cc4b4fff21f606c6029",
  "src/main/services/maintenance-service.ts": "0e42970c3e57c701824da28f742f32a19d7ad1192e2abc0fb88d1e40d4fe506a",
  "src/main/services/monitoring-engine.ts": "b98f1163586ff5fd0b4881f2b0ee2f8118904f599a781938f43ad2e431797d76",
  "src/main/services/pending-export-recovery.ts": "43ceb579d4ae194685dc3f1603d06ea71b9b8df341f9f349a4493ab17eafaf23",
  "src/main/services/reset-service.ts": "f03560b591efc01aed4a9b6b25ef241626a7f9489f0c00e1c64893df61d5bad7",
  "src/main/services/sqlite-service.ts": "ff4dc85600ec5a4c8c6c50a8c7cb1efb1de2c0197c6645fb50ca83d76643780d"
};
const parentDigests = {
  "src/main/ipc-handlers.ts": "471b76f3d7cef3c1b89777748f7fd1c907da094f5dbb3e941b2df11fe9931b49",
  "src/main/services/config-manager.ts": "d5ba94d40aa04d957c27bac47b82fdc127cc9a07c7c78e6affea677af0173ea3",
  "src/main/services/filter-manager.ts": "6e71d49e08d197b0613b4284106eae7aa58a13595fb459c625e2fc07aa1c5905",
  "src/main/services/google-sheets-service.ts": "6d6cc5424e5b9246267e1d3faabf5b16e71727cae38e3389fd99de37f07b4e6b",
  "src/main/services/maintenance-service.ts": "6b2d0092aaf1d71541d3b893d2c9547b91a35e656131f94195b4a5d567a7fe47",
  "src/main/services/monitoring-engine.ts": "edbfce13aab4bb2d5216e161d1c391b1ec6a2b113f238c33bee33559c864077c",
  "src/main/services/pending-export-recovery.ts": "37d8eaf6de85d6b4ee6d30075add1e627e133f31622f728d04d8caeb14055cb5",
  "src/main/services/reset-service.ts": "0d3654c8d1d9106cee538e76fdaad518ab33bb335d4829dd30a7de6b5eafbb3e",
  "src/main/services/sqlite-service.ts": "8948838aaab6ee4b5eb52039c35ac116572a2059c3bcb490402a3d736321a101"
};

function verifyLifecycleCandidate(root, file, reference, actual, expected) {
  if (!Object.hasOwn(patches, file)) return prior.verifyLifecycleCandidate(root, file, reference, actual, expected);
  const preceding = historical(root, approved, file);
  assert.equal(hash(preceding), parentDigests[file]);
  if (prior.hasLifecycleException(file) || Object.hasOwn(prior.patches, file)) {
    prior.verifyLifecycleCandidate(root, file, reference, preceding, expected);
  }
  const patch = fs.readFileSync(path.join(__dirname, path.basename(file) + '.patch'));
  assert.equal(hash(patch), patches[file]);
  assert.equal(canonical(actual), applyCandidate(file, preceding, patch.toString()),
    'Unexpected protected source outside the exact P2A-T04 candidate');
}
const hasLifecycleException = file => Object.hasOwn(patches, file) || prior.hasLifecycleException(file);
module.exports = { ...prior, approved, approvedTree, patches, hasLifecycleException, verifyLifecycleCandidate };
