const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { checkpoint, tree } = require('./integrity');

const root = path.resolve(__dirname, '../../..');

function checkout(temporary) {
  const directory = path.join(temporary, 'approved-t02-r3');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('clone', '--shared', '--quiet', '--no-checkout', root, directory);
  git('-C', directory, 'checkout', '--quiet', '--detach', checkpoint);
  assert.equal(git('-C', directory, 'rev-parse', 'HEAD'), checkpoint);
  assert.equal(git('-C', directory, 'rev-parse', 'HEAD^{tree}'), tree);
  assert.equal(git('-C', directory, 'status', '--porcelain', '--untracked-files=all'), '');
  assert(fs.readFileSync(path.join(root, 'package-lock.json')).equals(fs.readFileSync(path.join(directory, 'package-lock.json'))));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(directory, 'node_modules'), 'junction');
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.main.json'],
    { cwd: directory, stdio: 'inherit' });
  console.log('Verified approved T02 R3 reference ' + checkpoint + ' tree ' + tree);
  return directory;
}

function runScript(cwd, args, requiredLines) {
  const result = spawnSync(process.execPath, args, { cwd, env: process.env, encoding: 'utf8', timeout: 180_000 });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  assert(!result.error && result.status === 0, 'Required validation process failed');
  const lines = result.stdout.split(/\r?\n/);
  for (const line of requiredLines) assert(lines.includes(line), 'Required validation marker missing: ' + line);
}

module.exports = { checkout, runScript };
