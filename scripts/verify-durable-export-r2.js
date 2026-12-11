const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { checkout, runScript } = require('./support/p2a-t03/reference');

const root = path.resolve(__dirname, '..');
const groups = ['evidence', 'causal', 'metrics', 'sensitive', 'source'];
const preceding = 'P2A-T03 IMMUTABLE SNAPSHOT AND DURABLE WRITE INTENT VALIDATION: SATISFIED';
const marker = group => 'P2A-T03 R2 GROUP COMPLETE ' + group;
const final = 'P2A-T03 R2 DURABLE EVIDENCE INTEGRITY AND RECOVERY GATE VALIDATION: SATISFIED';

function requireGroups(result) {
  assert.equal(result.status, 0);
  assert(!result.error);
  const lines = result.stdout.split(/\r?\n/);
  for (const group of groups) assert(lines.includes(marker(group)), 'Missing mandatory group ' + group);
}

async function candidateGroups() {
  const reports = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-t03-r2-groups-'));
  try {
    const approved = checkout(reports);
    await require('./support/p2a-t03-r2/evidence-tests').run(reports);
    console.log(marker('evidence'));
    await require('./support/p2a-t03-r2/causal-tests')(reports, approved);
    console.log(marker('causal'));
    await require('./support/p2a-t03-r2/metrics-tests')(reports);
    console.log(marker('metrics'));
    await require('./support/p2a-t03-r2/sensitive-tests')(reports);
    console.log(marker('sensitive'));
    require('./support/p2a-t03-r2/source-checks')(root);
    console.log(marker('source'));
  } finally { fs.rmSync(reports, { recursive: true, force: true }); }
}

async function run() {
  assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');
  if (process.argv.includes('--candidate-groups')) return candidateGroups();
  for (const group of groups) {
    assert.throws(() => requireGroups({ status: 0, stdout: groups.filter(item => item !== group).map(marker).join('\n') }),
      /Missing mandatory group/);
  }
  assert.throws(() => requireGroups({ status: 1, stdout: groups.map(marker).join('\n') }));
  console.log('PASS R2 formal negatives refuse missing group evidence and failed child');
  runScript(root, ['scripts/verify-durable-export.js'], [preceding]);
  const result = spawnSync(process.execPath, [__filename, '--candidate-groups'],
    { cwd: root, env: process.env, encoding: 'utf8', timeout: 60_000 });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  requireGroups(result);
  console.log(final);
}

run().catch(error => { console.error(error); process.exitCode = 1; });
