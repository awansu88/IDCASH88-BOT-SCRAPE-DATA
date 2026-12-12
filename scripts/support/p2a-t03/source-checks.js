const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { frozen, reviewed } = require('../p1-t01-r2/integrity');
const { checkpoint, correctionBase, verifyLifecycleCandidate } = require('../p2a-t06/integrity');
const r1 = require('./integrity');

const hash = data => createHash('sha256').update(data).digest('hex');

module.exports = function sourceChecks(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const patches = git('ls-tree', '-r', '--name-only', checkpoint, '--', 'scripts/support')
    .toString().trim().split('\n').filter(file => file.endsWith('.patch'));
  assert.equal(patches.length, 30);
  for (const file of patches) assert(fs.readFileSync(path.join(root, file)).equals(git('show', checkpoint + ':' + file)), file);
  for (const [file, sha256] of [
    ['src/main/services/monitoring-lifecycle.ts', 'ceacfee3e76ad8ef51752a4bd06788ff7c1c46ea9c30048b5397644029a9e593'],
    ['src/main/services/export-destination.ts', 'f556b9450a493d8f5ddc464bd861758923a097dcf8cfd531422a1f2f508cbbb9'],
    ['package-lock.json', 'a025641cdad37a87638aff8c1dde8d317a50b61fdcc49df400149a8e9b2d12b4'],
  ]) assert.equal(hash(fs.readFileSync(path.join(root, file))), sha256, file);

  for (const [name, text, change] of [
    ['monitoring-engine', 'if (recoverBeforeMarker)', 'if (false)'],
    ['pending-export-recovery', "store.transition(intent.id, 'UNRESOLVED');", 'void intent;'],
    ['pending-export-recovery', 'this.sqliteService.assertHistoricalExportClear();', 'void this.sqliteService;'],
    ['pending-export-recovery', 'await this.googleSheetsService.confirmDurableExport(destination, active);', 'void destination;'],
    ['google-sheets-service', '!payload.every((value, cell) => remote[cell] === value)', 'false'],
    ['google-sheets-service', 'sheetId: destination.worksheetId', 'sheetId: 0'],
    ['sqlite-service', 'this.durableExport().snapshot(transaction, destination);', 'void destination;'],
    ['maintenance-service', 'this.sqliteService.assertBackupRestoreSafe();', 'void this.sqliteService;'],
    ['database-migration', 'this.verifySchema(3);', 'void 3;'],
  ]) {
    const file = 'src/main/services/' + name + '.ts';
    const reference = name === 'monitoring-engine' ? frozen : reviewed;
    const originalHash = name === 'monitoring-engine' ? '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7' : undefined;
    const historicalMarker = text === 'if (recoverBeforeMarker)';
    const source = historicalMarker ? git('show', correctionBase + ':' + file).toString()
      : fs.readFileSync(path.join(root, file), 'utf8');
    const verify = historicalMarker ? r1.verifyLifecycleCandidate : verifyLifecycleCandidate;
    assert(source.includes(text));
    verify(root, file, reference, source, originalHash);
    assert.throws(() => verify(root, file, reference, source.replace(text, change), originalHash), /exact P2A-T0[3456]/);
  }
  console.log('PASS T03 source chains, 30 approved patch bytes, two protected modules and the lockfile');
};
