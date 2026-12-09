/** Isolated P1-T01 regression and optional repeatable three-way benchmark. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { load } = require('cheerio');
const root = path.resolve(__dirname, '..');
const current = path.join(root, 'dist/main/main');
const diag = require(path.join(current, 'diagnostics/page-performance'));
const { SELECTORS } = require('../dist/main/utils/selector-repository');
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const first = fixture('hotfix13d/live-post-page1-sanitized.html');
const second = fixture('hotfix13d/live-post-page2-final-sanitized.html');
const unsafe = fixture('phase4/unknown-layout.html');
const panel = 'https://p1-panel.invalid/deposit/transactions';
const profile = { id: 'PRIVATE_PROFILE_ID', name: 'PRIVATE_PROFILE_DISPLAY', enabled: true, priority: 1 };
const privateError = new Error('PRIVATE_BUSINESS_ERROR');
const noLog = () => Object.fromEntries(['info', 'warn', 'error', 'debug', 'diag', 'success'].map(key => [key, () => {}]));

function fakePage() {
  const form = { formEntries: [['_token', 'TEST_CSRF_TOKEN']],
    getAttribute: key => key === 'method' ? 'POST' : key === 'action' ? '/deposit/transactions' : null };
  const field = (name, value, options) => ({ tagName: options ? 'SELECT' : 'INPUT', value, options,
    closest: () => form, getAttribute: key => key === 'name' ? name : key === 'type' ? 'text' : null });
  const fields = {
    [SELECTORS.FILTER.DEPOSIT_STATUS]: field('deposit_status', 'Approve', [{ value: 'Approve', textContent: 'Approve' }]),
    [SELECTORS.FILTER.DATE_FROM]: field('deposit_process_date_from', '2026-09-08'),
    [SELECTORS.FILTER.DATE_TO]: field('deposit_process_date_to', '2026-09-09'),
  };
  return {
    url: () => panel,
    async evaluate(fn, arg) {
      const saved = ['document', 'FormData', 'navigator'].map(name => [name, Object.getOwnPropertyDescriptor(global, name)]);
      const set = (name, value) => Object.defineProperty(global, name, { configurable: true, writable: true, value });
      set('document', { querySelector: selector => fields[selector] || null });
      set('FormData', class { constructor(target) { this.target = target; } entries() { return this.target.formEntries.values(); } });
      set('navigator', { userAgent: 'PRIVATE_BROWSER_UA', languages: ['en'] });
      try { return fn(arg); }
      finally {
        for (const [name, descriptor] of saved) {
          if (descriptor) Object.defineProperty(global, name, descriptor);
          else delete global[name];
        }
      }
    },
  };
}

function csv(dir) {
  const location = path.join(dir, 'performance-pages.csv');
  if (!fs.existsSync(location)) return [];
  const [header, ...lines] = fs.readFileSync(location, 'utf8').trimEnd().split('\n');
  const columns = header.split(',');
  return lines.map(line => {
    const fields = line.split(',');
    assert.equal(fields.length, columns.length);
    return Object.fromEntries(columns.map((column, index) => [column, fields[index] || null]));
  });
}
function rowState(sqlite) {
  return sqlite.getDb().prepare(`SELECT transaction_fingerprint, user_id, account_number, amount,
    process_date, filter_profile, export_status FROM transactions ORDER BY rowid`).all();
}

async function exercise(directory, dist, scenario = {}, performanceService) {
  require(path.join(dist, 'services/logger-service')).getLogger = noLog;
  const { MonitoringEngine } = require(path.join(dist, 'services/monitoring-engine'));
  const { FingerprintGenerator } = require(path.join(dist, 'services/fingerprint-generator'));
  const { TransactionValidator } = require(path.join(dist, 'services/transaction-validator'));
  const { SQLiteService } = require(path.join(dist, 'services/sqlite-service'));
  const { GoogleSheetsService } = require(path.join(dist, 'services/google-sheets-service'));
  const { LegacyBrowserSourceAdapter } = require(path.join(dist, 'sources/legacy-browser-source-adapter'));
  const { PageScanner } = require(path.join(dist, 'services/page-scanner'));
  const { RawHttpHtmlParser } = require(path.join(dist, 'sources/raw-http-html-parser'));
  fs.mkdirSync(directory, { recursive: true });
  const sqlite = new SQLiteService({ getDatabasePath: () => path.join(directory, 'fixture.db') });
  await sqlite.initialize();
  const trace = [];
  const remote = [];
  const sheets = new GoogleSheetsService({});
  sheets.currentConfig = { spreadsheetId: 'PRIVATE_SHEET_ID' };
  sheets.sheetsClient = { spreadsheets: { values: {
    async get(options) {
      trace.push(['sheets-get', options]);
      return { data: { values: remote.map(row => [row[options.range.includes('!D') ? 2 : 0]]) } };
    },
    async update(options) {
      trace.push(['sheets-update', options]);
      remote.push(...options.requestBody.values);
    },
  } } };
  const pages = scenario.pages || [first, second];
  let legacyIndex = 0;
  const browserPage = fakePage();
  const http = {
    async post(url, options) { trace.push(['post', url, options]); return respond(0); },
    async get(url) { trace.push(['get', url]); return respond(Number(new URL(url).searchParams.get('page')) - 1); },
  };
  function respond(index) {
    if (scenario.requestFailure) throw privateError;
    return {
      status: () => scenario.status || 200,
      url: () => index ? `${panel}?page=${index + 1}` : panel,
      async text() {
        trace.push(['body', index]);
        if (scenario.bodyFailure) throw privateError;
        return pages[index] + '<!-- PRIVATE_AUTHORIZATION PRIVATE_COOKIE -->';
      },
    };
  }
  const session = { getPage: () => browserPage, getRequestContext: () => http, validateSession: async () => ({ ok: true }) };
  const fingerprint = new FingerprintGenerator();
  const strategy = scenario.strategy || 'PER_PAGE';
  const settings = { features: { initialSyncMode: scenario.initialSync === true }, monitoring: {
    sourceMode: scenario.mode || 'FAST', exportStrategy: strategy, maxPageScan: 5, batchSize: 1000,
  } };
  const engine = new MonitoringEngine(session, { getEnabledProfiles: () => [profile] },
    new TransactionValidator(), fingerprint, sqlite, sheets, { loadAppConfig: async () => settings },
    undefined, performanceService);
  if (scenario.sqliteFailure) sqlite.claimTransaction = async () => { throw privateError; };
  const selector = engine.sourceModeSelector;
  const select = selector.selectForCycle.bind(selector);
  selector.selectForCycle = input => {
    const selection = select(input);
    trace.push(['selection', selection.requestedMode, selection.effectiveMode]);
    let adapter = selection.source;
    if (selection.effectiveMode === 'LEGACY') {
      const page = {
        url: () => `${panel}?page=${legacyIndex + 1}`,
        content: async () => { trace.push(['snapshot', legacyIndex]); return pages[legacyIndex]; },
      };
      const scanner = new PageScanner(page);
      scanner.getActivePageFromDom = async () => legacyIndex + 1;
      scanner.hasNextPage = async () => legacyIndex + 1 < pages.length;
      scanner.navigateAndVerify = async () => { legacyIndex++; };
      adapter = new LegacyBrowserSourceAdapter({ getPage: () => page, applyFilter: async () => {} }, () => scanner);
    }
    return { ...selection, source: {
      maxConcurrentScans: adapter.maxConcurrentScans,
      async scan(request) {
        const result = await adapter.scan({
          ...request,
          duplicateCheck: raw => {
            const duplicate = request.duplicateCheck(raw);
            trace.push(['duplicate', raw.userName, duplicate]);
            return duplicate;
          },
          onPage: request.onPage ? async page => {
            trace.push(['callback-start', page.pageNumber]);
            if (scenario.callbackFailure) throw privateError;
            await request.onPage(page);
            trace.push(['callback-end', page.pageNumber]);
            if (scenario.stopAfterCallback) engine.isRunning = false;
          } : undefined,
        });
        trace.push(['result', result]);
        return result;
      },
    } };
  };

  try {
    if (scenario.seed) {
      const raw = new RawHttpHtmlParser().parse(first).transactions[0];
      await sqlite.claimTransaction({ ...raw, transactionFingerprint: fingerprint.generate(raw),
        filterProfile: 'seed', exportStatus: 'exported' });
      engine.cachedFingerprints.add(fingerprint.generate(raw));
    }
    engine.isRunning = true;
    if (performanceService) engine.performanceRun = performanceService.id();
    const start = performance.now();
    let failure;
    try { await engine.runMonitoringCycle(); }
    catch (error) {
      if (error === privateError) failure = 'same-business-error';
      else failure = error.terminationReason || error.name;
    }
    const processingMs = performance.now() - start;
    const flushStart = performance.now();
    if (performanceService) await performanceService.sink.flush();
    const flushMs = performance.now() - flushStart;
    return { business: { trace, remote, rows: rowState(sqlite), marker: await sqlite.getResumeMarker(), failure },
      processingMs, flushMs };
  } finally {
    sqlite.close();
  }
}

function checkRecords(records, type, strategy) {
  assert(records.length > 0);
  const ids = new Set();
  for (const row of records) {
    assert.equal(row.schema_version, '1');
    assert.match(row.timestamp, /^\d{4}-\d\d-\d\dT.*Z$/);
    for (const field of ['run_id', 'cycle_id', 'profile_id', 'page_id']) {
      assert.match(row[field], /^[0-9a-f-]{36}-\d+$/);
    }
    assert(!ids.has(row.page_id));
    ids.add(row.page_id);
    assert.equal(row.source_mode, type);
    for (const [key, value] of Object.entries(row)) {
      if (key.endsWith('_ms') && value !== null) assert(Number.isFinite(+value) && +value >= 0, key);
    }
    assert.notEqual(row.page_total_ms, null);
    if (type === 'LEGACY') assert.equal(row.http_elapsed_ms, null);
    if (strategy === 'BATCHED') assert.equal(row.callback_ms, null);
  }
}

async function parity(temporary, baseline) {
  const cases = [
    ['fast-per-page', {}],
    ['fast-batched-nonmonotonic', { strategy: 'BATCHED', pages: [
      first.replaceAll('2026-09-08', '2026-09-10'), second,
    ] }],
    ['legacy-per-page', { mode: 'LEGACY' }],
    ['legacy-batched-unsafe', { mode: 'LEGACY', strategy: 'BATCHED', pages: [first, unsafe] }],
    ['auto-session', { mode: 'AUTO', status: 401 }],
    ['fast-duplicates', { seed: true }],
    ['initial-sync-duplicates', { seed: true, initialSync: true }],
    ['request-failure', { requestFailure: true }],
    ['body-failure', { bodyFailure: true }],
    ['sqlite-failure', { sqliteFailure: true }],
    ['callback-failure', { callbackFailure: true }],
    ['cooperative-stop', { stopAfterCallback: true }],
    ['trusted-empty', { pages: [fixture('phase4/empty.html')] }],
  ];
  for (const [name, scenario] of cases) {
    const offDir = path.join(temporary, name, 'off');
    const onDir = path.join(temporary, name, 'on');
    const off = await exercise(offDir, current, scenario, diag.createPagePerformance(undefined, offDir, assert.fail));
    const on = await exercise(onDir, current, scenario, diag.createPagePerformance('1', onDir, assert.fail));
    assert.deepEqual(on.business, off.business, name + ' candidate OFF/ON');
    if (baseline) {
      const old = await exercise(path.join(temporary, name, 'frozen'), baseline, scenario);
      assert.deepEqual(on.business, old.business, name + ' frozen/ON');
    }
    assert.equal(csv(offDir).length, 0);
    const records = csv(onDir);
    checkRecords(records, scenario.mode === 'LEGACY' ? 'LEGACY' : 'FAST', scenario.strategy);
    if (name === 'fast-per-page') {
      assert.equal(records.length, 2);
      assert.equal(on.business.remote.length, 2);
      assert.match(on.business.marker, /^[0-9A-F]{8}$/);
      assert(on.business.rows.every(row => row.export_status === 'exported'));
      for (const row of records) {
        for (const column of ['http_elapsed_ms','body_read_ms','parse_ms','fingerprint_ms','sqlite_ingest_ms','callback_ms']) {
          assert.notEqual(row[column], null);
        }
        assert.equal(row.accepted_count, '1');
      }
      const text = fs.readFileSync(path.join(onDir, 'performance-pages.csv'), 'utf8');
      const deposit = on.business.rows[0];
      for (const secret of [deposit.user_id, deposit.account_number, String(deposit.amount), deposit.process_date,
        deposit.transaction_fingerprint, deposit.transaction_fingerprint.slice(0, 8).toUpperCase(),
        profile.name, profile.id, panel, 'TEST_CSRF_TOKEN', 'PRIVATE_BROWSER_UA', 'PRIVATE_SHEET_ID',
        'PRIVATE_AUTHORIZATION', 'PRIVATE_COOKIE', 'PRIVATE_BUSINESS_ERROR', '<table']) assert(!text.includes(secret));
      if (process.env.P1_SAMPLE_PATH) fs.copyFileSync(path.join(onDir, 'performance-pages.csv'), process.env.P1_SAMPLE_PATH);
    }
    if (name === 'fast-batched-nonmonotonic') {
      assert.equal(records.length, 2);
      assert(records.every(row => row.callback_ms === null && row.accepted_count === '1' && row.sqlite_ingest_ms !== null));
    }
    if (name === 'auto-session') {
      assert.equal(records[0].outcome, 'SESSION_EXPIRED');
      assert.equal(records[0].parse_ms, null);
    }
    if (name === 'fast-duplicates') assert.equal(records[0].outcome, 'FULL_DUPLICATE_PAGE');
    if (name === 'initial-sync-duplicates') assert.equal(records[0].scan_duplicate_count, null);
    if (name === 'body-failure') {
      assert.notEqual(records[0].body_read_ms, null);
      assert.equal(records[0].parse_ms, null);
    }
    if (name === 'cooperative-stop') assert.equal(records[0].outcome, 'STOP_REQUESTED');
    if (name === 'trusted-empty') assert.equal(records[0].accepted_count, '0');
    if (name === 'callback-failure') {
      assert.equal(on.business.failure, 'same-business-error');
      assert.equal(records[0].outcome, 'ERROR');
      assert.notEqual(records[0].callback_ms, null);
    }
    if (name === 'sqlite-failure') {
      assert.equal(on.business.failure, 'same-business-error');
      assert.equal(records[0].outcome, 'ERROR');
      assert.notEqual(records[0].sqlite_ingest_ms, null);
    }
    console.log(`PASS parity: ${name} (${baseline ? 'frozen / OFF / ON' : 'OFF / ON'})`);
  }
}

async function sinkTests(temporary) {
  assert.equal(diag.csvCell('a,"\n'), '"a,""\n"');
  assert.equal(diag.csvCell(null), '');
  assert.equal(diag.createPagePerformance('true', temporary, assert.fail), undefined);
  const sample = new diag.PageMeasurement({ run: 'run', cycle: 'cycle', profile: 'profile', page: 'page' }, 'FAST', 1);
  const oldWallClock = Date.now;
  const spanStarted = sample.start();
  try {
    Date.now = () => -1_000_000_000_000;
    sample.end('http', spanStarted);
    sample.finish('HTTP_FAILURE');
  } finally { Date.now = oldWallClock; }
  const measuredHttp = Number(sample.serialize().split(',')[8]);
  assert(measuredHttp >= 0 && measuredHttp < 1000, 'elapsed timing ignores a wall-clock jump');
  const warnings = [];
  const warn = message => warnings.push(message);
  const rotation = path.join(temporary, 'rotation');
  fs.mkdirSync(rotation);
  const sink = new diag.PagePerformanceSink(rotation, warn);
  const service = new diag.PagePerformance(sink);
  const run = service.id(), cycle = service.id();
  const one = service.profile(run, cycle, false);
  const two = service.profile(run, cycle, false);
  await Promise.all([one, two].map(async profileTiming => {
    await diag.pageProfile.run(profileTiming, async () => {
      profileTiming.begin('FAST', 1);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(diag.pageProfile.getStore(), profileTiming);
      profileTiming.finish(profileTiming === one ? 'HTTP_FAILURE' : 'END_OF_PAGINATION');
    });
  }));
  await sink.flush();
  const written = csv(rotation);
  assert.equal(written.length, 2);
  assert.equal(written[0].cycle_id, written[1].cycle_id);
  assert.notEqual(written[0].profile_id, written[1].profile_id);
  assert.deepEqual(new Set(written.map(row => row.outcome)), new Set(['HTTP_FAILURE','END_OF_PAGINATION']));

  const line = fs.readFileSync(path.join(rotation, 'performance-pages.csv'), 'utf8').split('\n')[1] + '\n';
  const padded = { serialize: () => line.trimEnd() + ' '.repeat(8192) + '\n' };
  for (let round = 0; round < 4; round++) {
    await Promise.all(Array.from({ length: 300 }, async () => { sink.submit(padded); }));
    await sink.flush();
  }
  assert.equal(sink.dropped, 4 * (300 - 256));
  assert.deepEqual(fs.readdirSync(rotation).sort(), [
    'performance-pages.1.csv','performance-pages.2.csv','performance-pages.csv',
  ]);
  for (const name of fs.readdirSync(rotation)) {
    assert(fs.statSync(path.join(rotation, name)).size <= 1024 * 1024);
    assert(fs.readFileSync(path.join(rotation, name), 'utf8').startsWith('schema_version,timestamp'));
  }
  sink.submit({ serialize() { throw privateError; } });
  assert.equal(sink.dropped, 4 * (300 - 256) + 1);
  assert.equal(warnings.length, 1, 'warning rate is bounded during saturation');
  sink.submit(padded);
  const before = fs.statSync(path.join(rotation, 'performance-pages.csv')).size;
  sink.discard();
  await sink.flush();
  assert.equal(fs.statSync(path.join(rotation, 'performance-pages.csv')).size, before);

  for (const fault of ['directory', 'append', 'rotation']) {
    const target = path.join(temporary, fault + '-sink');
    const faulty = new diag.PagePerformanceSink(target, warn);
    if (fault === 'directory') fs.writeFileSync(target, 'not a directory');
    else fs.mkdirSync(target);
    if (fault === 'append') {
      // Simulate the file becoming a directory after the cached size was read.
      faulty.bytes = 1;
      fs.mkdirSync(path.join(target, 'performance-pages.csv'));
    }
    if (fault === 'rotation') {
      fs.writeFileSync(path.join(target, 'performance-pages.csv'), 'invalid old file');
      fs.mkdirSync(path.join(target, 'performance-pages.2.csv'));
    }
    const on = new diag.PagePerformance(faulty);
    const failing = await exercise(path.join(temporary, fault + '-business'), current, { sqliteFailure: true }, on);
    assert.equal(failing.business.failure, 'same-business-error');
    assert(faulty.dropped > 0, fault);
    assert.equal(failing.business.rows.length, 0);
  }
  const blocked = path.join(temporary, 'successful-business-with-fault');
  fs.writeFileSync(blocked, '');
  const failedSink = new diag.PagePerformanceSink(blocked, warn);
  const successful = await exercise(path.join(temporary, 'successful-fault-test'), current, {}, new diag.PagePerformance(failedSink));
  const control = await exercise(path.join(temporary, 'successful-fault-control'), current);
  assert.deepEqual(successful.business, control.business);
  assert(failedSink.dropped > 0);
  const brokenObservation = new diag.PagePerformance(new diag.PagePerformanceSink(temporary, warn));
  brokenObservation.profile = () => { throw privateError; };
  const observed = await exercise(path.join(temporary, 'observation-fault'), current, {}, brokenObservation);
  assert.deepEqual(observed.business, control.business);
  assert(warnings.every(message => message === 'Page performance diagnostics lost records or were disabled.'));
  assert.equal(diag.observe(() => { throw privateError; }), undefined);
  console.log('PASS sink: correlation, CSV, saturation, byte limit, rotations, discard, observation/serialization/filesystem faults and original SQLite error');
}

async function benchmark(temporary, baseline) {
  assert(baseline, 'Set P1_FROZEN_DIST to a build of the pinned frozen checkout');
  const mode = ['frozen', 'off', 'on'];
  const samples = { frozen: [], off: [], on: [] };
  // Amplify within the production engine using 20 fixture rows, with a fresh
  // initialized database and isolated filesystem for each repetition.
  const html = fixture('deposit-dom/layout-18h-16b.html');
  const $ = load(html);
  $('.pagination').remove();
  const scenario = { pages: [$.html()], initialSync: true };
  for (let round = -3; round < 11; round++) {
    for (let offset = 0; offset < mode.length; offset++) {
      const state = mode[(round + 3 + offset) % mode.length];
      const dir = path.join(temporary, `bench-${round}-${state}`);
      const service = state === 'on' ? diag.createPagePerformance('1', dir, assert.fail) : undefined;
      const result = await exercise(dir, state === 'frozen' ? baseline : current, scenario, service);
      assert.equal(result.business.rows.length, 20);
      if (service) assert.equal(csv(dir).length, 1);
      if (round >= 0) samples[state].push([result.processingMs, result.flushMs]);
    }
  }
  console.log('P1_BENCHMARK ' + JSON.stringify(samples));
}

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-p1-r2-'));
  try {
    const baseline = process.env.P1_FROZEN_DIST;
    if (process.argv.includes('--benchmark')) await benchmark(temporary, baseline);
    else {
      require('./support/p1-t01-r2/mutations')(root, temporary);
      await parity(temporary, baseline);
      await sinkTests(temporary);
    }
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
