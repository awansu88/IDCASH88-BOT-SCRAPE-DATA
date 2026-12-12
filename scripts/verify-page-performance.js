/** Isolated P1-T01 regression and optional repeatable three-way benchmark. */
const assert = require('node:assert/strict');
const { AsyncLocalStorage } = require('node:async_hooks');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { load } = require('cheerio');
const { spawnSync } = require('node:child_process');
const { buildFrozen, compareParity, verifyBuild } = require('./support/p1-t01-r3/frozen-baseline');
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
const noLog = () => ({ ...Object.fromEntries(['info', 'warn', 'error', 'debug', 'diag', 'success'].map(key => [key, () => {}])),
  isDiagEnabled: () => false });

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

function csv(dir, filename = 'performance-pages.csv') {
  const location = path.join(dir, filename);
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

async function exercise(directory, dist, scenario = {}, performanceService, exportService, cycleService) {
  require(path.join(dist, 'services/logger-service')).getLogger = scenario.testLogger ? () => scenario.testLogger : noLog;
  const { MonitoringEngine } = require(path.join(dist, 'services/monitoring-engine'));
  const { FingerprintGenerator } = require(path.join(dist, 'services/fingerprint-generator'));
  const { TransactionValidator } = require(path.join(dist, 'services/transaction-validator'));
  const { SQLiteService } = require(path.join(dist, 'services/sqlite-service'));
  const { GoogleSheetsService } = require(path.join(dist, 'services/google-sheets-service'));
  const { LegacyBrowserSourceAdapter } = require(path.join(dist, 'sources/legacy-browser-source-adapter'));
  const { PageScanner } = require(path.join(dist, 'services/page-scanner'));
  const { RawHttpHtmlParser } = require(path.join(dist, 'sources/raw-http-html-parser'));
  fs.mkdirSync(directory, { recursive: true });
  const sqlite = new SQLiteService({ getDatabasePath: () => path.join(directory, 'fixture.db') }, Boolean(scenario.destinationScope));
  await sqlite.initialize();
  const workloadContext = scenario.workload ? new AsyncLocalStorage() : undefined;
  let workloadCycle = 0;
  const trace = [];
  const remote = [];
  let requestedStop;
  const sheets = new GoogleSheetsService({});
  sheets.currentConfig = { spreadsheetId: 'PRIVATE_SHEET_ID' };
  let metadataReads = 0;
  const metadataTrace = [];
  sheets.sheetsClient = { spreadsheets: {
    async get() {
      const options = scenario.destinationScope;
      const nth = ++metadataReads;
      metadataTrace.push({ beforeBusinessTraceIndex: trace.length, call: nth });
      if (scenario.destinationScope?.stopAtMetadata === nth) requestedStop ??= engine.stopMonitoring();
      if (nth === options?.failMetadataAt) throw options.metadataError ?? privateError;
      return { data: { spreadsheetId: options?.spreadsheetId ?? 'PRIVATE_SHEET_ID', sheets: [
        { properties: { title: options?.title ?? 'MASTER', sheetId: nth >= (options?.replaceAt ?? Infinity)
          || (options?.replaceAfterUpdate && remote.length > 0) ? 42 : 0 } },
      ] } };
    }, values: {
    async get(options) {
      trace.push(['sheets-get', options]);
      if (options.range.endsWith('!B1:E1')) return { data: { values: [['USER ID','AMOUNT','KEY_ID','TIME STAMP']] } };
      const key = options.range.includes('!D');
      if (key && scenario.destinationScope?.stopAtRecoveryRead
        && options.valueRenderOption === 'UNFORMATTED_VALUE'
        && trace.some(([kind, method]) => kind === 'sqlite' && method === 'getPendingExports')) {
        requestedStop ??= engine.stopMonitoring();
      }
      if (scenario.workload?.sheetRows !== undefined) return { data: { values: scenario.workload.sheetRows } };
      if (scenario.readFailure && key) throw privateError;
      if (scenario.remoteRows !== undefined) return { data: { values: Array.from({ length: scenario.remoteRows },
        (_, i) => i % 2 ? ['SYNTHETIC_CELL'] : ['SYNTHETIC_CELL', 'EXTRA_CELL']) } };
      return { data: { values: remote.map(row => [row[options.range.includes('!D') ? 2 : 0]]) } };
    },
    async batchGetByDataFilter(options) {
      if (scenario.r2StopOnRecoveryRead && options.requestBody.dataFilters[0].gridRange.startRowIndex > 0) requestedStop ??= engine.stopMonitoring();
      if (scenario.r2StartupReadFailure) throw privateError;
      if (options.requestBody.dataFilters[0].gridRange.startRowIndex > 0
        && scenario.r2Sentinel?.stage === (options.requestBody.valueRenderOption === 'FORMULA' ? 'formula' : 'grid')) {
        throw scenario.r2Sentinel.error;
      }
      const [filter] = options.requestBody.dataFilters;
      const range = filter.gridRange;
      assert.equal(range.sheetId, 0);
      let values;
      if (range.startRowIndex === 0 && range.endRowIndex === 1) {
        values = [['USER ID','AMOUNT','KEY_ID','TIME STAMP']];
      } else if (range.startColumnIndex === 3 && range.endColumnIndex === 4) {
        values = remote.map(row => [row[2]]);
      } else {
        assert.equal(range.startColumnIndex, 1);
        assert.equal(range.endColumnIndex, 5);
        values = remote.slice(range.startRowIndex - 1, range.endRowIndex === undefined ? undefined : range.endRowIndex - 1);
      }
      trace.push(['durable-values-read', options]);
      return { data: { spreadsheetId: options.spreadsheetId, valueRanges: [{ dataFilters: [filter],
        valueRange: { values } }] } };
    },
    async batchUpdateByDataFilter(options) {
      trace.push(['durable-values-update', options]);
      if (scenario.r2Sentinel?.stage === 'send') throw scenario.r2Sentinel.error;
      if (scenario.r2Sentinel?.stage === 'ack') return { data: { response: scenario.r2Sentinel.error } };
      const [request] = options.requestBody.data;
      const { gridRange } = request.dataFilter;
      assert.equal(gridRange.sheetId, 0);
      assert.equal(options.requestBody.valueInputOption, 'USER_ENTERED');
      request.values.forEach((row, index) => { remote[gridRange.startRowIndex - 1 + index] = row; });
      if (scenario.stopDuringExport) requestedStop ??= engine.stopMonitoring();
      return { data: { spreadsheetId: options.spreadsheetId, responses: [{
        dataFilter: request.dataFilter, updatedRows: request.values.length, updatedColumns: 4,
        updatedCells: request.values.length * 4,
        updatedRange: 'MASTER!B' + (gridRange.startRowIndex + 1) + ':E' + gridRange.endRowIndex,
      }] } };
    },
    async update(options) {
      trace.push(['sheets-update', options]);
      if (scenario.writeFailure === 'before') throw privateError;
      remote.push(...options.requestBody.values);
      if (scenario.destinationScope?.assertExclusive) await assert.rejects(engine.runExclusive(async () => {}), /settled/);
      if (scenario.stopDuringExport) requestedStop ??= engine.stopMonitoring();
      if (scenario.writeFailure === 'ambiguous') throw privateError;
    },
  } } };
  const pages = scenario.pages || [first, second];
  const fixturePage = index => {
    const contents = pages[index];
    if (!workloadContext || !contents) return contents;
    const prefix = `_${workloadCycle}_${workloadContext.getStore()}_`;
    return contents.replace(/TEST_ACCOUNT_/g, 'TEST_ACCOUNT' + prefix)
      .replace(/Synthetic User/g, 'Synthetic User' + prefix);
  };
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
        if (scenario.workload?.latencyMs) await new Promise(resolve => setTimeout(resolve, scenario.workload.latencyMs));
        return fixturePage(index) + '<!-- PRIVATE_AUTHORIZATION PRIVATE_COOKIE -->';
      },
    };
  }
  const session = { getPage: () => browserPage, getRequestContext: () => http, validateSession: async () => ({ ok: true }) };
  const fingerprint = new FingerprintGenerator();
  const strategy = scenario.strategy || 'PER_PAGE';
  const settings = { features: { initialSyncMode: scenario.initialSync === true }, monitoring: {
    sourceMode: scenario.mode || 'FAST', exportStrategy: strategy, maxPageScan: 5, batchSize: scenario.batchSize || 1000,
  } };
  if (scenario.traceSqlite) {
    for (const method of ['getPendingExports', 'getPendingExportCount', 'updateExportStatus', 'saveResumeMarker', 'claimTransaction']) {
      const original = sqlite[method].bind(sqlite);
      sqlite[method] = (...args) => {
        trace.push(['sqlite', method, args]);
        if (scenario.finalizeFailure && method === 'updateExportStatus') throw privateError;
        if (scenario.markerFailure && method === 'saveResumeMarker') throw privateError;
        return original(...args);
      };
    }
  }
  const profiles = scenario.workload
    ? Array.from({ length: scenario.workload.profiles }, (_, i) => ({ ...profile, id: 'fixture-' + i, name: 'fixture-' + i }))
    : scenario.emptyProfiles ? [] : scenario.multiple
    ? [profile, { ...profile, id: 'PRIVATE_PROFILE_TWO', name: 'PRIVATE_SECOND' },
      { ...profile, id: 'PRIVATE_PROFILE_THREE', name: 'PRIVATE_THIRD' }] : [profile];
  if (scenario.destinationStartup) sheets.connect = async () => {};
  const engine = new MonitoringEngine(session, { getEnabledProfiles: () => profiles },
    new TransactionValidator(), fingerprint, sqlite, sheets, { loadAppConfig: async () => settings, loadGoogleSheetsConfig: async () => scenario.destinationStartup ? sheets.currentConfig : null },
    undefined, performanceService, exportService, cycleService, Boolean(scenario.destinationScope));
  if (scenario.workload || scenario.multiple || scenario.profileUnavailable || scenario.cycleWorkDelay) {
    const processFilter = engine.processFilter.bind(engine);
    let releaseFirst;
    const thirdSettled = new Promise(resolve => { releaseFirst = resolve; });
    engine.processFilter = async (filter, ...args) => {
      const index = profiles.indexOf(filter);
      trace.push(['profile-start', index]);
      try {
        if (scenario.profileUnavailable) throw Object.assign(new Error('PRIVATE_PROFILE_FAILURE'), { isProfileUnavailable: true });
        if (scenario.multiple && scenario.mode !== 'LEGACY' && index === 0) await thirdSettled;
        if (scenario.cycleWorkDelay) await new Promise(resolve => setTimeout(resolve, scenario.cycleWorkDelay));
        if (scenario.workload?.interrupted && index === 1) await thirdSettled;
        return await (workloadContext ? workloadContext.run(index, () => processFilter(filter, ...args))
          : processFilter(filter, ...args));
      } finally {
        trace.push(['profile-end', index]);
        if (index === 2) {
          if (scenario.workload?.interrupted) setImmediate(releaseFirst);
          else releaseFirst();
        }
      }
    };
  }
  if (scenario.loop) {
    engine.sleep = async milliseconds => {
      trace.push(['sleep', milliseconds]);
      engine.isRunning = false;
    };
  }
  if (scenario.sqliteFailure) sqlite.claimTransaction = async () => { throw privateError; };
  const pageContext = new AsyncLocalStorage();
  let releaseFirstPage;
  const firstPageComplete = new Promise(resolve => { releaseFirstPage = resolve; });
  if (scenario.causal) {
    const drain = engine.drainDurablePending.bind(engine);
    engine.drainDurablePending = async (trigger, correlation) => {
      trace.push(['causal-trigger', ...pageContext.getStore(), trigger]);
      const result = await drain(trigger, correlation);
      trace.push(['causal-settled', ...pageContext.getStore(), trigger]);
      return result;
    };
  }
  const selector = engine.sourceModeSelector;
  const select = selector.selectForCycle.bind(selector);
  selector.selectForCycle = input => {
    const selection = select(input);
    trace.push(['selection', selection.requestedMode, selection.effectiveMode]);
    let adapter = selection.source;
    if (selection.effectiveMode === 'LEGACY') {
      const page = {
        url: () => `${panel}?page=${legacyIndex + 1}`,
        content: async () => { trace.push(['snapshot', legacyIndex]); return fixturePage(legacyIndex); },
      };
      const scanner = new PageScanner(page);
      scanner.getActivePageFromDom = async () => legacyIndex + 1;
      scanner.hasNextPage = async () => legacyIndex + 1 < pages.length;
      scanner.navigateAndVerify = async () => { legacyIndex++; };
      adapter = new LegacyBrowserSourceAdapter({ getPage: () => page, applyFilter: async () => { legacyIndex = 0; } }, () => scanner);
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
            if (scenario.callbackFailure || (scenario.workload?.interrupted && workloadContext.getStore() === 2
              && page.pageNumber === 2)) throw privateError;
            if (scenario.causal) {
              const worker = workloadContext.getStore();
              if (worker !== 0) await firstPageComplete;
              trace.push(['causal-page-start', worker, page.pageNumber]);
              await pageContext.run([worker, page.pageNumber], () => request.onPage(page));
              trace.push(['causal-page-end', worker, page.pageNumber]);
              if (worker === 0 && page.pageNumber === 1) releaseFirstPage();
            } else await request.onPage(page);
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
    if (scenario.seedRemote) {
      const raw = new RawHttpHtmlParser().parse(first).transactions[0];
      const fp = fingerprint.generate(raw);
      await sqlite.claimTransaction({ ...raw, transactionFingerprint: fp, filterProfile: 'seed', exportStatus: 'pending' });
      remote.push([raw.userName, raw.amount, fp.slice(0, 8).toUpperCase(), raw.processDate]);
    }
    if (scenario.boundPendingOnOpen || scenario.historicalBoundOnOpen) {
      const raw = new RawHttpHtmlParser().parse(first).transactions[0];
      const verified = await sheets.verifyDestination();
      if (scenario.historicalBoundOnOpen) {
        sqlite.getDb().prepare(`INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,
          process_date,filter_profile,spreadsheet_id,worksheet_id,worksheet_title,binding_version) VALUES (?,?,?,?,?,?,?,?,?,?)`)
          .run(fingerprint.generate(raw), raw.userName, raw.accountNumber, raw.amount, raw.processDate,
            'seed', verified.spreadsheetId, verified.worksheetId, verified.worksheetTitle, verified.bindingVersion);
      } else {
        await sqlite.claimTransaction({ ...raw, transactionFingerprint: fingerprint.generate(raw),
          filterProfile: 'seed', exportStatus: 'pending' }, verified);
      }
      if (scenario.r2StartupState) {
        const store = sqlite.durableExport();
        const intent = store.prepare(verified, 2, await sqlite.getPendingExports(verified));
        if (scenario.r2StartupState !== 'PREPARED') store.transition(intent.id, 'UNRESOLVED');
        if (scenario.r2StartupState === 'ACKNOWLEDGED') store.acknowledge(intent.id);
      }
      if (scenario.r2SkippedStartup) {
        sqlite.durableExport().prepare(verified, 2, await sqlite.getPendingExports(verified));
        sheets.isConnected = () => false;
        sheets.getLatestExportedKeyId = async () => 'SYNTHETIC';
        sheets.readResumeMarker = async () => {
          trace.push(['forbidden-marker-read']);
          return { state: 'confirmed', keyId: 'ABCDEF01' };
        };
        const resolve = engine.resolveResumeMarker.bind(engine);
        engine.resolveResumeMarker = async () => {
          sheets.isConnected = () => true;
          await resolve();
        };
      }
      sqlite.close();
      await sqlite.initialize();
      if (scenario.r2ExistingMarker) await sqlite.saveResumeMarker(scenario.r2ExistingMarker, verified);
      if (scenario.recoverRemoteMatch) remote.push([raw.userName, raw.amount,
        fingerprint.generate(raw).slice(0, 8).toUpperCase(), raw.processDate]);
    }
    engine.isRunning = true;
    const service = performanceService ?? exportService ?? cycleService;
    if (service) engine.performanceRun = service.id();
    const services = [performanceService, exportService, cycleService].filter(Boolean);
    const counts = () => services.map(service => service.sink.accounting);
    if (scenario.r2Sentinel?.stage === 'startup') {
      engine.recoverPendingExports = async () => { throw scenario.r2Sentinel.error; };
    }
    for (const [stage, table] of [['snapshot', 'export_snapshots'], ['intent', 'export_intents'], ['finalize', 'app_state']]) {
      if (scenario.r2Sentinel?.stage === stage) {
        const message = scenario.r2Sentinel.error.message.replace(/'/g, "''");
        sqlite.getDb().exec(`CREATE TEMP TRIGGER sentinel_${stage} BEFORE INSERT ON ${table}
          BEGIN SELECT RAISE(ABORT,'${message}'); END`);
      }
    }
    scenario.configureDiagnostics?.(engine);
    const snapshots = [];
    const sampleResources = scenario.workload?.sampleIntervalMs;
    const sampler = sampleResources && setInterval(() => {
      snapshots.push({ cycle: workloadCycle, memory: process.memoryUsage(), sinks: counts() });
    }, sampleResources);
    const cpuStart = scenario.workload && process.cpuUsage();
    const memoryStart = scenario.workload && process.memoryUsage();
    const start = performance.now();
    let failure;
    try {
      if (scenario.destinationScope && !scenario.destinationStartup) engine.destination = await sheets.verifyDestination();
      if (scenario.legacyAtStartup) {
        sqlite.getDb().prepare(`INSERT INTO transactions(transaction_fingerprint,user_id,account_number,amount,
          process_date,filter_profile) VALUES (?,?,?,?,?,?)`).run('a'.repeat(40), 'synthetic', 'synthetic', 1, 'synthetic', 'synthetic');
        sqlite.close();
        await sqlite.initialize();
      }
      if (scenario.stopDuringExport || scenario.strictRun) {
        engine.isRunning = false;
        const joined = new Promise((resolve, reject) => {
          engine.runMonitoringLoop = async () => {
            try { await engine.runMonitoringCycle(); resolve(); }
            catch (error) { reject(error); throw error; }
          };
        });
        await engine.startMonitoring(panel);
        await joined;
        if (scenario.stopDuringExport && !requestedStop) throw new Error('Expected an active export to request STOP');
        await (requestedStop ?? engine.stopMonitoring());
      } else if (scenario.restart) {
        engine.isRunning = false;
        engine.runMonitoringLoop = async () => {};
        for (let i = 0; i < 2; i++) {
          await engine.startMonitoring(panel);
          await engine.runMonitoringCycle();
          await engine.stopMonitoring();
        }
      } else if (scenario.startup) {
        engine.isRunning = false;
        engine.runMonitoringLoop = async () => {};
        await engine.startMonitoring(panel);
      } else if (scenario.manualFailure) {
        sqlite.getPendingExports = async () => { throw privateError; };
        await engine.recoverPendingExports();
      } else {
        if (scenario.loop) {
          await engine.runMonitoringLoop();
          trace.push(['loop-state', engine.getState()]);
        } else {
          const cycles = scenario.workload?.cycles ?? 1;
          for (workloadCycle = 0; workloadCycle < cycles; workloadCycle++) await engine.runMonitoringCycle();
        }
        if (scenario.retry) {
          await engine.recoverPendingExports();
          await engine.recoverPendingExports({ force: true });
        }
      }
    }
    catch (error) {
      if (scenario.traceSqlite && error instanceof TypeError) throw error;
      if (error === privateError) failure = 'same-business-error';
      else failure = error.terminationReason || error.name;
    } finally {
      if (sampler) clearInterval(sampler);
      if (requestedStop) await requestedStop.catch(() => {});
    }
    if (scenario.assertDurableRestartHold) {
      assert.equal(engine.getState(), 'HOLD');
      await assert.rejects(engine.stopMonitoring(), /hold/i);
      await assert.rejects(engine.startMonitoring(panel), /hold/i);
      assert.equal(engine.getState(), 'HOLD');
    }
    const processingMs = performance.now() - start;
    const during = counts();
    const resource = cpuStart && { cpu: process.cpuUsage(cpuStart), memoryStart, memoryEnd: process.memoryUsage() };
    const flushStart = performance.now();
    for (const { sink } of services) {
      await sink.flush();
      if (sink.accounting.queued) await sink.flush();
    }
    const flushMs = performance.now() - flushStart;
    return { business: { trace, remote, rows: rowState(sqlite), marker: await sqlite.getResumeMarker(engine.destination), failure },
      metadataReads, metadataTrace, monitoringState: engine.getState(), bindings: scenario.destinationScope && sqlite.getDb().prepare(
        'SELECT spreadsheet_id, worksheet_id, worksheet_title, binding_version FROM transactions ORDER BY rowid').all(),
      processingMs, flushMs, during, after: counts(), resource, snapshots };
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
    const old = baseline && await exercise(path.join(temporary, name, 'frozen'), baseline, scenario);
    compareParity(name, on.business, off.business, old ? old.business : undefined);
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
  assert.equal(sink.accounting.queued, 2);
  await sink.flush();
  assert.deepEqual(sink.accounting, { persisted: 2, dropped: 0, uncertain: 0, suppressed: 0, queued: 0, inFlight: 0 });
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
  assert.equal(sink.accounting.persisted, 2 + 4 * 256);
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
  sink.submit({ serialize: () => 'x'.repeat(1024 * 1024) });
  assert.equal(sink.dropped, 4 * (300 - 256) + 2);
  sink.submit(padded);
  const before = fs.statSync(path.join(rotation, 'performance-pages.csv')).size;
  sink.discard();
  assert.equal(sink.dropped, 4 * (300 - 256) + 3);
  sink.discard();
  assert.equal(sink.dropped, 4 * (300 - 256) + 3);
  sink.submit(padded);
  assert.equal(sink.dropped, 4 * (300 - 256) + 4);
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
    assert.deepEqual(faulty.accounting, {
      persisted: 0, dropped: fault === 'append' ? 0 : 1, uncertain: fault === 'append' ? 1 : 0,
      suppressed: 0, queued: 0, inFlight: 0,
    }, fault);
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
  assert(warnings.every(message => message === 'Page performance diagnostics skipped records or could not confirm writes.'));
  assert.equal(diag.observe(() => { throw privateError; }), undefined);
  await inFlightAccounting(temporary, padded);
  console.log('PASS accounting: persisted, queued, oversized, stopped, idempotent discard, uncertain append, rotation and in-flight shutdown');

  console.log('PASS sink: correlation, CSV, saturation, byte limit, rotations, discard, observation/serialization/filesystem faults and original SQLite error');
}

async function inFlightAccounting(temporary, record) {
  const io = fs.promises;
  const originalAppend = io.appendFile;
  for (const outcome of ['success', 'failure']) {
    let enter, settle;
    const entered = new Promise(resolve => { enter = resolve; });
    const completion = new Promise((resolve, reject) => { settle = outcome === 'success' ? resolve : reject; });
    io.appendFile = async () => { enter(); return completion; };
    try {
      const sink = new diag.PagePerformanceSink(path.join(temporary, 'in-flight-' + outcome), () => {});
      sink.submit(record);
      const writing = sink.flush();
      await entered;
      assert.equal(sink.accounting.inFlight, 1);
      sink.submit(record);
      sink.discard();
      sink.discard();
      assert.equal(sink.dropped, 1);
      assert.equal(sink.accounting.inFlight, 1);
      settle(privateError);
      await writing;
      assert.deepEqual(sink.accounting, {
        persisted: Number(outcome === 'success'), dropped: 1, uncertain: Number(outcome === 'failure'),
        suppressed: 0, queued: 0, inFlight: 0,
      });
      sink.drop(Number.MAX_SAFE_INTEGER);
      sink.drop();
      assert.equal(sink.dropped, Number.MAX_SAFE_INTEGER);
    } finally { io.appendFile = originalAppend; }
  }

  // A completed append before a later rotation failure remains confirmed;
  // only the record that never reached an append is a known drop.
  const sink = new diag.PagePerformanceSink(path.join(temporary, 'mid-batch-rotation'), () => {});
  sink.rotate = async () => { throw privateError; };
  const large = { serialize: () => 'x'.repeat(600_000) + '\n' };
  sink.submit(large);
  sink.submit(large);
  await sink.flush();
  assert.deepEqual(sink.accounting, { persisted: 1, dropped: 1, uncertain: 0, suppressed: 0, queued: 0, inFlight: 0 });

  const partialDir = path.join(temporary, 'partial-write');
  const partial = new diag.PagePerformanceSink(partialDir, () => {});
  io.appendFile = async (file, content, options) => {
    await originalAppend(file, content.slice(0, content.indexOf('\n', content.indexOf('\n') + 1) + 1), options);
    throw privateError;
  };
  try {
    partial.submit(record);
    partial.submit(record);
    await partial.flush();
    assert.equal(fs.readFileSync(path.join(partialDir, 'performance-pages.csv'), 'utf8').split('\n').length, 3);
    assert.deepEqual(partial.accounting, { persisted: 0, dropped: 0, uncertain: 2, suppressed: 0, queued: 0, inFlight: 0 });
  } finally { io.appendFile = originalAppend; }

  const service = new diag.PagePerformance(sink);
  const profileTiming = service.profile(service.id(), service.id(), true);
  for (let i = 0; i < 257; i++) {
    profileTiming.begin('FAST', i + 1);
    profileTiming.finish('CONTINUE');
  }
  assert.equal(sink.accounting.suppressed, 1);
  profileTiming.publish();
  assert.equal(sink.dropped, 257);
}

function formalGateTests(temporary) {
  const blockedBuild = path.join(temporary, 'missing-dist');
  const run = checkout => spawnSync(process.execPath, [__filename, '--require-frozen'], {
    encoding: 'utf8', timeout: 15_000,
    env: { ...process.env, P1_FROZEN_CHECKOUT: checkout, P1_FROZEN_DIST: current },
  });
  for (const [checkout, pattern] of [
    ['', /P1_FROZEN_CHECKOUT is required/],
    [blockedBuild, /Frozen checkout path is missing/],
    [root, /Unexpected frozen commit/],
  ]) {
    const result = run(checkout);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, pattern);
    assert(!result.stdout.includes('PASS parity:'));
  }
  assert.throws(() => verifyBuild(blockedBuild), /Frozen build is missing/);
  assert.throws(() => compareParity('synthetic mismatch', { marker: 'candidate' },
    { marker: 'candidate' }, { marker: 'frozen' }), /synthetic mismatch frozen\/ON/);
  console.log('PASS formal gate negatives: missing configuration, invalid checkout, wrong provenance, missing modules and deliberate parity mismatch');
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

module.exports = { exercise, csv, current, profile, privateError, inFlightAccounting };

if (require.main === module) (async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'idcash88-p1-r2-'));
  try {
    const lifecycleMode = process.argv.includes('--p2a-t01');
    const destinationMode = process.argv.includes('--p2a-t02');
    const destinationR2 = process.argv.includes('--p2a-t02-r2');
    const destinationR3 = process.argv.includes('--p2a-t02-r3');
    if (destinationR3) assert(destinationR2, 'P2A-T02 R3 requires the complete R2 gate');
    if (destinationR2) assert(destinationMode, 'P2A-T02 R2 requires the complete destination gate');
    if (destinationMode) {
      assert(lifecycleMode, 'P2A-T02 requires the complete P2A-T01 gate');
      const { checkout, runScript } = require('./support/p2a-t03/reference');
      const approved = checkout(temporary);
      const markers = ['P2A-T02 DESTINATION AND MIGRATION VALIDATION: SATISFIED'];
      if (destinationR2) markers.push('P2A-T02 R2 PRODUCTION-STRICT AND HARDENING VALIDATION: SATISFIED');
      if (destinationR3) markers.push('P2A-T02 R3 SUPPORTED-SCHEMA ADMISSION VALIDATION: SATISFIED');
      runScript(approved, ['scripts/verify-page-performance.js', ...process.argv.slice(2)], markers);
      return;
    }
    if (lifecycleMode) {
      assert(process.argv.includes('--require-frozen') && process.argv.includes('--integration'),
        'P2A-T01 requires formal frozen and mandatory integrated validation');
    }
    if (process.argv.includes('--require-frozen')) {
      assert(!process.argv.includes('--benchmark'), 'Benchmark and formal validation are separate modes');
      const baseline = buildFrozen(process.env.P1_FROZEN_CHECKOUT, temporary, root);
      console.log('Validation mode: FORMAL THREE-WAY');
      await parity(temporary, baseline);
      await require('./support/p1-t02/export-tests').parity(temporary, baseline);
      await require('./support/p1-t03/cycle-tests').parity(temporary, baseline);
      if (process.argv.includes('--integration')) {
        const { buildCheckpoint, integrated } = require('./support/p1-t04/validation');
        const approved = buildCheckpoint(process.env.P1_T03_CHECKOUT, temporary);
        const incremental = path.join(temporary, 'incremental');
        await require('./support/p1-t03/cycle-tests').parity(incremental, approved, 'verified P1-T03');
        await integrated(temporary, baseline, approved);
        if (process.argv.includes('--p2a-t01')) {
          const phaseOne = buildCheckpoint(process.env.P1_T04_R2_CHECKOUT, temporary, 'T04-R2');
          await integrated(path.join(temporary, 'phase-one-comparison'), baseline, phaseOne);
        }
        if (process.argv.includes('--r2')) {
          const review = buildCheckpoint(process.env.P1_T04_R1_CHECKOUT, temporary, 'T04-R1');
          await integrated(path.join(temporary, 'r1-comparison'), baseline, review);
        }
      }
      if (lifecycleMode) {
        console.log('FORMAL FROZEN BUSINESS PARITY: SATISFIED');
        require('./support/p1-t01-r2/mutations')(root, temporary);
        require('./support/p1-t02/mutations')(root);
        require('./support/p2a-t01-r2/formal-negatives')();
        const { requireCompletion } = require('./support/p2a-t01-r2/formal-gate');
        const safetyArgs = [path.join(__dirname, 'verify-cycle-performance.js')];
        const safety = spawnSync(process.execPath, safetyArgs, {
          env: process.env, encoding: 'utf8', timeout: 90_000,
        });
        process.stdout.write(safety.stdout ?? '');
        process.stderr.write(safety.stderr ?? '');
        requireCompletion(safety);
        console.log('P2A-T01 SAFETY VALIDATION: SATISFIED');
      } else console.log('Formal three-way validation: SATISFIED');
    } else if (process.argv.includes('--benchmark')) await benchmark(temporary, process.env.P1_FROZEN_DIST);
    else {
      console.log('Validation mode: TWO-WAY');
      console.log('Frozen baseline comparison: NOT EXECUTED');
      console.log('Formal three-way validation: NOT SATISFIED');
      formalGateTests(temporary);
      require('./support/p1-t01-r2/mutations')(root, temporary);
      await parity(temporary);
      await sinkTests(temporary);
    }
  } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
