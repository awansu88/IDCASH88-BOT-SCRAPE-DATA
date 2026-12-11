const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { frozen, reviewed } = require('../p1-t01-r2/integrity');
const { verifyLifecycleCandidate } = require('../p2a-t03-r2/integrity');

module.exports = function mutations(root) {
  const services = 'src/main/services/';
  for (const [name, reference, before, after] of [
    ['google-sheets-service', reviewed, "valueInputOption: 'USER_ENTERED'", "valueInputOption: 'RAW'"],
    ['pending-export-recovery', reviewed, "this.sqliteService.saveResumeMarker(marker, ...(destination ? [destination] : []))", "this.sqliteService.saveResumeMarker('WRONG', ...(destination ? [destination] : []))"],
    ['pending-export-recovery', reviewed, 'await this.googleSheetsService.appendTransactions(missing, admission, destination);', 'void this.googleSheetsService.appendTransactions(missing, admission, destination);'],
    ['google-sheets-service', reviewed, 'metric.failed(\'write\')', 'metric.failed(\'key\')'],
    ['monitoring-engine', frozen, "'per_page', trigger", "'batch_end', trigger"],
  ]) {
    const file = services + name + '.ts';
    const actual = readFileSync(path.join(root, file), 'utf8');
    const expected = reference === frozen ? '7c0c61f9c33062a9c4e30e373d34ef09318add6f910adbb467792a458c63e1d7' : undefined;
    assert(actual.includes(before));
    const verify = verifyLifecycleCandidate;
    verify(root, file, reference, actual, expected);
    assert.throws(() => verify(root, file, reference, actual.replace(before, after), expected),
      /Unexpected protected source outside the exact P2A-T0[123](?: R2)? candidate/);
  }
  console.log('PASS export integrity: 5 mutations rejected (payload, marker, await, API failure category, trigger)');
};
