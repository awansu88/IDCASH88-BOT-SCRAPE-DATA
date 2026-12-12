const assert = require('node:assert/strict');
const service = name => require('../../../dist/main/main/services/' + name);
const { readMarker, resolveMarker } = service('resume-marker');
const { discoverDestination } = service('export-destination');
const { GoogleSheetsService } = service('google-sheets-service');

module.exports = async function markerTests(sqlite, destination, maintenance, call) {
  const db = sqlite.getDb();
  const other = discoverDestination('synthetic', { spreadsheetId: 'synthetic',
    sheets: [{ properties: { title: 'MASTER', sheetId: 1 } }] });
  await sqlite.saveResumeMarker('LEGACY');
  await sqlite.saveResumeMarker('11223344', other);
  const local = () => readMarker(db, destination);
  const resolve = value => resolveMarker(db, destination, async () => value);
  const confirmed = { state: 'confirmed', keyId: 'ABCDEF01' };
  assert.equal(local().state, 'missing');
  assert.equal(readMarker(null, destination).state, 'unavailable');
  assert.equal(readMarker(db, { ...destination }).state, 'unavailable');
  assert.equal(await resolve({ state: 'missing' }), null);
  assert.equal(await resolve(confirmed), confirmed.keyId);
  assert.deepEqual(local(), confirmed);
  assert.equal(await resolve(confirmed), confirmed.keyId);
  for (const remote of [{ state: 'unavailable' }, { state: 'missing' }, { state: 'invalid' },
    { state: 'confirmed', keyId: '12345678' }]) {
    await assert.rejects(resolve(remote));
    assert.deepEqual(local(), confirmed);
  }
  await assert.rejects(resolveMarker(db, destination, async () => {
    await sqlite.saveResumeMarker('AA001122', destination);
    return confirmed;
  }), /changed/);
  assert.equal(local().keyId, 'AA001122');
  for (const invalid of ['', ' ', 'abcdef01', '123456789', 'ABCDEFX1', 'ABCDEF01\n', 12345678, null, {}]) {
    assert.equal((await call('maintenance:resume-set', invalid)).success, false);
    assert.equal(local().keyId, 'AA001122');
  }
  for (const invalid of ['bad', 'ABCDEF01\0hidden', Buffer.from('ABCDEF01')]) {
    await sqlite.saveResumeMarker(invalid, destination);
    assert.equal((await maintenance.getDbHealth()).resumeState, 'invalid');
    await assert.rejects(resolve(confirmed), /invalid/);
    assert.equal(local().state, 'invalid');
  }
  assert.equal((await call('maintenance:resume-set', confirmed.keyId)).success, true);
  assert.deepEqual(local(), confirmed);
  db.exec(`CREATE TEMP TRIGGER interrupt_marker AFTER DELETE ON app_state
    BEGIN SELECT RAISE(ABORT,'interrupted'); END`);
  await assert.rejects(maintenance.resetResumeMarker(), /interrupted/);
  db.exec('DROP TRIGGER interrupt_marker');
  assert.deepEqual(local(), confirmed);
  assert.equal((await call('maintenance:resume-reset')).success, true);
  assert.equal(local().state, 'missing');
  assert.equal(await sqlite.getResumeMarker(other), '11223344');
  assert.equal(await sqlite.getResumeMarker(), 'LEGACY');

  const sheets = new GoogleSheetsService({});
  assert.equal((await sheets.readResumeMarker(destination)).state, 'unavailable');
  sheets.sheetsClient = {};
  sheets.context = { destination, generation: sheets.generation, client: sheets.sheetsClient, credentialGeneration: 'fixture' };
  assert.equal(sheets.localDestination('synthetic', 'fixture'), destination);
  assert.throws(() => sheets.localDestination('other', 'fixture'));
  assert.throws(() => sheets.localDestination('synthetic', 'changed'));
  for (const [rows, state] of [[[], 'missing'], [[[confirmed.keyId], ['bad']], 'invalid'],
    [[[confirmed.keyId], []], 'confirmed'], [[[12345678]], 'invalid']]) {
    sheets.readExportGrid = async () => rows;
    assert.equal((await sheets.readResumeMarker(destination)).state, state);
  }
  sheets.readExportGrid = async () => { throw new Error('synthetic'); };
  assert.equal((await sheets.readResumeMarker(destination)).state, 'unavailable');
  console.log('PASS T06 scoped markers, legacy isolation, conflicts, invalid inputs, rollback and unavailable reads');
};
