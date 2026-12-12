const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { google } = require('googleapis');
const { DefaultTransporter, GoogleAuth } = require('google-auth-library');
const { current } = require('../../verify-page-performance');
const { GoogleSheetsService } = require(path.join(current, 'services/google-sheets-service'));
const { fixture, open } = require('../p2a-t03/runtime-tests');

function deferred() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}
const headers = ['USER ID', 'AMOUNT', 'KEY_ID', 'TIME STAMP'];
const payload = ['000123', 4, '12345678', '2026-01-01 00:00:00'];
const config = (directory, generation, id = 'SYNTHETIC_DOCUMENT') => ({
  credentialJsonPath: path.join(directory, generation + '.json'), spreadsheetId: id,
});

function client(options = {}) {
  const calls = [];
  let metadataCount = 0;
  const api = { spreadsheets: {
    async get({ spreadsheetId }) {
      calls.push(['metadata', spreadsheetId]);
      const slide = options.replaceAt && ++metadataCount >= options.replaceAt;
      return { data: { spreadsheetId: options.wrongSpreadsheet ? 'WRONG_SYNTHETIC' : spreadsheetId,
        sheets: [{ properties: { title: 'MASTER', sheetId: slide ? 9 : (options.worksheet ?? 0) } }] } };
    },
    values: {
      async batchGetByDataFilter({ spreadsheetId, requestBody }) {
        const [filter] = requestBody.dataFilters;
        calls.push(['read', spreadsheetId, filter, requestBody.valueRenderOption]);
        const range = filter.gridRange;
        assert.equal(range.sheetId, options.worksheet ?? 0);
        let values = [];
        if (range.startRowIndex === 0) values = options.empty ? [] : [headers];
        else if (range.endRowIndex === undefined && options.rows) values = options.rows;
        const shown = options.readMismatch && range.startRowIndex > 0
          ? { gridRange: { ...range, sheetId: 9 } } : filter;
        return { data: { spreadsheetId, valueRanges: [{ dataFilters: options.multiFilter && range.startRowIndex > 0 ? [shown, shown] : [shown],
          valueRange: { values } }] } };
      },
      async batchUpdateByDataFilter({ spreadsheetId, requestBody }, transportOptions) {
        const [entry] = requestBody.data;
        const gridRange = entry.dataFilter.gridRange;
        calls.push(['write', spreadsheetId, gridRange, requestBody.valueInputOption, entry.values]);
        assert.deepEqual(transportOptions, { retry: false });
        if (options.blockWrite) { options.blockWrite.enter.release(); await options.blockWrite.resume.promise; }
        if (options.timeout || options.deletedAfterPlacement) throw new Error('SYNTHETIC_NESTED_REJECT');
        return { data: { spreadsheetId, responses: [options.incomplete ? {} : {
          dataFilter: entry.dataFilter, updatedRows: entry.values.length, updatedColumns: 4,
          updatedCells: options.wrongCount ? 3 : entry.values.length * 4,
          updatedRange: 'MASTER!B' + (gridRange.startRowIndex + 1) + ':E' + gridRange.endRowIndex,
        }] } };
      },
    },
  } };
  return { api, calls };
}

async function run(directory) {
  fs.mkdirSync(directory, { recursive: true });
  for (const name of ['old','new','bad','candidate','badMetadata']) {
    fs.writeFileSync(config(directory, name).credentialJsonPath,
      JSON.stringify({ client_email: name + '@example.invalid', private_key: 'SYNTHETIC_PRIVATE_' + name }));
  }
  const previousAuth = GoogleAuth.prototype.getClient;
  const previousSheets = google.sheets;
  const originalRequest = DefaultTransporter.prototype.request;
  const oldBarrier = deferred();
  const oldClient = client();
  const active = client();
  const candidate = client({ empty: true });
  const wrong = client({ wrongSpreadsheet: true });
  const byName = { old: oldClient, new: active, candidate, badMetadata: wrong };
  GoogleAuth.prototype.getClient = async function () {
    const name = this.jsonContent.client_email.split('@')[0];
    if (name === 'old') await oldBarrier.promise;
    if (name === 'bad') throw new Error('SYNTHETIC_PRIVATE_auth-failure');
    return { name, getUniverseDomain: async () => 'googleapis.com',
      getRequestHeaders: async () => ({ Authorization: 'SYNTHETIC_PRIVATE_AUTHORIZATION' }),
      request: async () => { throw new Error('Unexpected OAuth replay path'); } };
  };
  const authenticated = [];
  google.sheets = ({ auth }) => {
    authenticated.push(auth);
    return byName[auth.name].api;
  };
  try {
    const service = new GoogleSheetsService({});
    const older = service.connect(config(directory, 'old'));
    const stale = assert.rejects(older, /connection failed/);
    const selected = config(directory, 'new');
    const destination = await service.connect(selected);
    oldBarrier.release();
    await stale;
    assert.equal(destination.worksheetId, 0);
    assert.throws(() => service.assertCurrentDestination({ ...destination }), /context/);
    await assert.rejects(service.connect(config(directory, 'bad')), /connection failed/);
    await assert.rejects(service.connect(config(directory, 'badMetadata')), /connection failed/);
    await assert.rejects(service.connect(config(directory, 'new'), undefined, undefined,
      () => { throw new Error('SYNTHETIC_PENDING_DESTINATION'); }), /connection failed/);
    service.assertCurrentDestination(destination);

    assert.equal((await service.testConnection(config(directory, 'candidate').credentialJsonPath, destination.spreadsheetId)).success, true);
    assert.deepEqual(candidate.calls.find(call => call[0] === 'write').slice(2), [
      { sheetId: 0, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 1, endColumnIndex: 5 }, 'RAW', [headers],
    ]);
    service.assertCurrentDestination(destination);
    assert.equal(active.calls.filter(call => call[0] === 'write').length, 0);
    let wireRequests = 0;
    DefaultTransporter.prototype.request = async options => {
      wireRequests++;
      assert.equal(options.retry, false);
      assert.equal(options.maxRedirects, 0);
      assert.equal(options.headers.Authorization, 'SYNTHETIC_PRIVATE_AUTHORIZATION');
      throw Object.assign(new Error('SYNTHETIC_401'), { response: { status: 401 } });
    };
    await assert.rejects(authenticated.find(auth => auth.name === 'new')
      .request({ url: 'https://sheets.googleapis.com/', retry: false }), /SYNTHETIC_401/);
    assert.equal(wireRequests, 1);
    DefaultTransporter.prototype.request = originalRequest;
    console.log('PASS T04 installed auth adapter issues one transport attempt on rejected durable authorization');

    console.log('PASS T04 stale and failed connections cannot replace active context; isolated numeric RAW header test');

    const replacement = client({ empty: true, replaceAt: 2 });
    byName.candidate = replacement;
    const rejected = await service.testConnection(config(directory, 'candidate').credentialJsonPath, destination.spreadsheetId);
    assert.equal(rejected.success, false);
    assert.equal(replacement.calls.filter(call => call[0] === 'write').length, 0);

    const blockWrite = { enter: deferred(), resume: deferred() };
    const settled = client({ blockWrite });
    byName.new = settled;
    const activeSettings = config(directory, 'new');
    const owned = await service.connect(activeSettings);
    assert.throws(() => service.assertCurrentDestination(destination), /retired/);
    const intent = { first_row: 2, last_row: 2, rows: [{ payload }] };
    await assert.rejects(service.confirmDurableExport(destination, intent), /retired/);
    const operation = service.withExportContext(owned, async () => {
      const row = await service.locateDurableExport(owned, [payload]);
      assert.equal(row, 2);
      await service.sendDurableExport(owned, intent, () => {});
    });
    await blockWrite.enter.promise;
    await assert.rejects(service.connect(config(directory, 'new')), /still settling/);
    activeSettings.spreadsheetId = 'SYNTHETIC_MUTATED_OBJECT';
    blockWrite.resume.release();
    await operation;
    const write = settled.calls.find(call => call[0] === 'write');
    assert.deepEqual(write.slice(1), [owned.spreadsheetId,
      { sheetId: 0, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 1, endColumnIndex: 5 },
      'USER_ENTERED', [payload]]);
    assert(settled.calls.every(call => call[1] === owned.spreadsheetId));
    console.log('PASS T04 leased client remains owned across numeric placement, update and settlement');

    for (const [label, options, expected] of [
      ['read-range', { readMismatch: true }, 'read'],
      ['multiple-filters', { multiFilter: true }, 'read'],
      ['ack-incomplete', { incomplete: true }, 'write'],
      ['ack-contradictory', { wrongCount: true }, 'write'],
      ['timeout', { timeout: true }, 'write'],
      ['replaced', { replaceAt: 2 }, 'metadata'],
    ]) {
      byName.new = client(options);
      const context = await service.connect(config(directory, 'new'));
      await assert.rejects(service.withExportContext(context, async () => {
        await service.locateDurableExport(context, [payload]);
        await service.sendDurableExport(context, intent, () => {});
      }), /reconciliation|changed/);
      assert.equal(byName.new.calls.filter(call => call[0] === 'write').length, expected === 'write' ? 1 : 0);
      console.log('PASS T04 transport rejected ' + label);
    }
    const afterPlacement = {};
    byName.new = client(afterPlacement);
    const target = await service.connect(config(directory, 'new'));
    await assert.rejects(service.withExportContext(target, async () => {
      await service.locateDurableExport(target, [payload]);
      // The existing numeric target disappears after placement. The double
      // models an identically named replacement with a different numeric ID.
      afterPlacement.deletedAfterPlacement = true;
      await service.sendDurableExport(target, intent, () => {});
    }), /reconciliation/);
    const attempts = byName.new.calls.filter(call => call[0] === 'write');
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0][2].sheetId, 0);
    console.log('PASS T04 title replacement after placement does not redirect the numeric update');
  } finally {
    GoogleAuth.prototype.getClient = previousAuth;
    google.sheets = previousSheets;
    DefaultTransporter.prototype.request = originalRequest;
  }

  for (const [label, options] of [
    ['coerced-user', { remote: [[123, 4, '12345678', payload[3]]] }],
    ['coerced-key', { remote: [['000123', 4, 12345678, payload[3]]] }],
    ['coerced-date', { remote: [['000123', 4, '12345678', 46023]] }],
    ['duplicate', { remote: [payload, payload] }],
    ['shifted', { remote: [[], payload] }],
  ]) {
    const sqlite = await open(path.join(directory, label + '.db'));
    try {
      const remote = fixture(sqlite, options);
      const destination = await remote.sheets.verifyDestination();
      await assert.rejects(remote.sheets.confirmDurableExport(destination,
        { first_row: 2, last_row: 2, rows: [{ payload }] }), /requires reconciliation/);
      assert.equal(remote.sends(), 0);
    } finally { sqlite.close(); }
  }
  console.log('PASS T04 typed recovery rejects numeric-looking IDs, coerced dates, duplicate keys and shifted rows');
}

async function reproduce(reference) {
  const prior = path.join(reference, 'dist/main/main/services');
  require(path.join(prior, 'logger-service')).getLogger = () => ({ success() {} });
  const { GoogleSheetsService: PriorSheets } = require(path.join(prior, 'google-sheets-service'));
  const auth = GoogleAuth.prototype.getClient;
  const library = google.sheets;
  const barrier = deferred();
  GoogleAuth.prototype.getClient = async function () {
    if (this.keyFilename === 'synthetic-old') await barrier.promise;
    return { generation: this.keyFilename };
  };
  google.sheets = ({ auth }) => ({ generation: auth.generation });
  try {
    const service = new PriorSheets({});
    const old = service.connect({ credentialJsonPath: 'synthetic-old', spreadsheetId: 'SYNTHETIC_OLD' });
    await service.connect({ credentialJsonPath: 'synthetic-new', spreadsheetId: 'SYNTHETIC_NEW' });
    assert.equal(service.sheetsClient.generation, 'synthetic-new');
    barrier.release();
    await old;
    assert.equal(service.sheetsClient.generation, 'synthetic-old');
    console.log('REPRODUCED T03 R2 direct connection race: delayed older authentication replaced the newer client');
  } finally { GoogleAuth.prototype.getClient = auth; google.sheets = library; }
}

module.exports = { run, reproduce };
