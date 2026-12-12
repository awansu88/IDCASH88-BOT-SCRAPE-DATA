const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { approved, approvedTree } = require('./support/p2a-t04/integrity');
const { checkout, runScript } = require('./support/p2a-t03/reference');

const root = path.resolve(__dirname, '..');
const groups = ['configuration', 'transport', 'candidate-durability', 'causality', 'accounting', 'sensitive', 'source'];
const completed = group => 'P2A-T04 GROUP COMPLETE ' + group;
const final = 'P2A-T04 GOOGLE SHEETS CLIENT ISOLATION AND TRANSPORT SAFETY VALIDATION: SATISFIED';

function verifyResults(result) {
  assert(!result.error && result.status === 0, 'T04 candidate groups failed');
  const lines = result.stdout.split(/\r?\n/);
  for (const group of groups) assert(lines.includes(completed(group)), 'Missing mandatory group ' + group);
}

function checkoutT03(temporary) {
  const directory = path.join(temporary, 'approved-t03-r2');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('clone', '--shared', '--quiet', '--no-checkout', root, directory);
  git('-C', directory, 'checkout', '--quiet', '--detach', approved);
  assert.equal(git('-C', directory, 'rev-parse', 'HEAD'), approved);
  assert.equal(git('-C', directory, 'rev-parse', 'HEAD^{tree}'), approvedTree);
  assert.equal(git('-C', directory, 'status', '--porcelain', '--untracked-files=all'), '');
  assert(fs.readFileSync(path.join(root, 'package-lock.json')).equals(fs.readFileSync(path.join(directory, 'package-lock.json'))));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(directory, 'node_modules'), 'junction');
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.main.json'],
    { cwd: directory, stdio: 'inherit' });
  console.log('Verified approved T03 R2 ' + approved + ' tree ' + approvedTree);
  return directory;
}

async function candidate(temporary) {
  const t02 = checkout(temporary);
  await require('./support/p2a-t04/configuration-tests').run(temporary);
  console.log(completed('configuration'));
  await require('./support/p2a-t04/transport-tests').run(path.join(temporary, 'transport'));
  console.log(completed('transport'));
  await require('./support/p2a-t03/runtime-tests').run(t02);
  await require('./support/p2a-t03-r2/evidence-tests').run(temporary);
  console.log(completed('candidate-durability'));
  await require('./support/p2a-t03/parity').parity(temporary, t02);
  await require('./support/p2a-t03-r2/causal-tests')(temporary, t02);
  console.log(completed('causality'));
  await require('./support/p2a-t03-r2/metrics-tests')(temporary);
  console.log(completed('accounting'));
  await require('./support/p2a-t03-r2/sensitive-tests')(temporary);
  console.log(completed('sensitive'));
  require('./support/p2a-t04/source-checks')(root);
  console.log(completed('source'));
}

(async () => {
  assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-t04-formal-'));
  try {
    if (process.argv.includes('--candidate')) return await candidate(temporary);
    for (const missing of groups) {
      assert.throws(() => verifyResults({ status: 0, stdout: groups.filter(group => group !== missing).map(completed).join('\n') }),
        /Missing mandatory group/);
    }
    assert.throws(() => verifyResults({ status: 1, stdout: groups.map(completed).join('\n') }), /groups failed/);
    console.log('PASS T04 fail-closed formal marker checks, including missing configuration recovery');
    const reference = checkoutT03(temporary);
    await require('./support/p2a-t04/transport-tests').reproduce(reference);
    runScript(reference, ['scripts/verify-durable-export-r2.js'],
      ['P2A-T03 R2 DURABLE EVIDENCE INTEGRITY AND RECOVERY GATE VALIDATION: SATISFIED']);
    runScript(root, ['scripts/verify-page-performance.js', '--require-frozen', '--integration'],
      ['Formal three-way validation: SATISFIED']);
    const result = spawnSync(process.execPath, [__filename, '--candidate'],
      { cwd: root, env: process.env, encoding: 'utf8', timeout: 110_000 });
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    verifyResults(result);
    console.log(final);
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
