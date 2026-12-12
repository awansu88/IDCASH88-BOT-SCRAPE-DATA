import { resolveMarker } from './resume-marker';
import { ConfigurationIntegrityError } from './configuration-generation';
import type { ExportDestination } from './export-destination';
import { MonitoringLifecycle, WriteAdmissionClosed } from './monitoring-lifecycle';
import { cycleClock, cycleFailure, type CycleMeasurement, type CyclePerformance, type ProfileObservation } from '../diagnostics/cycle-performance';
import type { ExportCorrelation, ExportPerformance, ExportTrigger } from '../diagnostics/export-performance';
import { Transaction, RawTransaction } from '../../types/transaction';
import { FilterProfile } from '../../types/filter-profile';
import { MonitoringState, ExportStats, PreRunValidation, PreRunCheck } from '../../types/monitoring';
import { PlaywrightService } from './playwright-service';
import { FilterManager } from './filter-manager';
import { TransactionValidator } from './transaction-validator';
import { FingerprintGenerator } from './fingerprint-generator';
import { SQLiteService } from './sqlite-service';
import { GoogleSheetsService } from './google-sheets-service';
import { ConfigManager } from './config-manager';
import { getLogger } from './logger-service';
import { profileTag, diagnosticCode, diagnosticCount, diagnosticError } from '../../utils/safe-diagnostics';
import { AppConfig } from '../../types/config';
import { PendingExportRecovery, PendingRecoveryResult } from './pending-export-recovery';
import type { SourceAdapter, SourceScanRequest } from '../sources/source-adapter';
import { endSpan, observe, pageProfile, startSpan, type PageMeasurement,
  type PagePerformance, type ProfilePerformance } from '../diagnostics/page-performance';
import { LegacyBrowserSourceAdapter } from '../sources/legacy-browser-source-adapter';
import { FastHttpSourcePool } from '../sources/fast-http-source-pool';
import { SourceModeSelector } from '../sources/source-mode-selector';
import { normalizeSourceMode } from '../../types/source-mode';
import { CentralIngestService } from './central-ingest-service';
import { ExportDrainOptions, ExportWriterQueue } from './export-writer-queue';
import { MonitoringCycleSourceError, MonitoringFailurePolicy } from './monitoring-failure-policy';
import type { SourceMode } from '../../types/source-mode';
import { normalizeExportStrategy } from '../../types/export-strategy';

interface ConcurrentScanCapability { readonly maxConcurrentScans: number; }
type TransactionOutcome = 'ACCEPTED' | 'DUPLICATE' | 'REJECTED';

function sourceConcurrency(source: SourceAdapter): number {
  const advertised = (source as SourceAdapter & Partial<ConcurrentScanCapability>).maxConcurrentScans;
  return advertised === 2 ? 2 : 1;
}

export class MonitoringEngine {
  private state: MonitoringState = 'IDLE';
  private readonly lifecycle = new MonitoringLifecycle(() => {
    this.isRunning = false;
    this.setState('HOLD');
  });
  private isRunning: boolean = false;
  private cachedFingerprints: Set<string> = new Set();
  private bufferFingerprints: Set<string> = new Set();
  private processedInCycle: Set<string> = new Set();
  private buffer: Transaction[] = [];
  private pendingExportRecovery: PendingExportRecovery;
  private exportWriterQueue: ExportWriterQueue;
  private sourceAdapterOverride?: SourceAdapter;
  private sourceModeSelector?: SourceModeSelector;
  private centralIngestService: CentralIngestService;
  private failurePolicy = new MonitoringFailurePolicy();
  private pauseReason: string | null = null;
  private performanceRun?: string;
  /**
   * Strict startup compares the destination cache with Sheets after durable
   * settlement. A conflict blocks startup without replacing either marker.
   */
  private destination?: ExportDestination;
  private resumeMarker: string | null = null;
  private exportStats: ExportStats = {
    pendingQueueCount: 0,
    retryQueueCount: 0,
    successfulExportsToday: 0,
    lastExportTime: null,
    lastExportCount: 0,
    loadedFingerprints: 0,
    storedTransactions: 0,
    transactionsScanned: 0,
    newTransactions: 0,
    duplicatesSkipped: 0,
    rejectedTransactions: 0,
    manualDateMode: true,
    initialSyncMode: false,
    duplicateDetection: true,
    sqliteConnected: false,
    googleSheetsConnected: false,
    unavailableProfiles: []
  };
  // Per-cycle counters for the pipeline audit log. Reset at the top of
  // every runMonitoringCycle. Persisted counters (successfulExportsToday,
  // storedTransactions, loadedFingerprints) live in `exportStats`.
  //
  // NOTE: business filtering (Status / Done / Deposit Type / Agent /
  // Include & Exclude keywords) is applied by the browser BEFORE any row
  // becomes visible in the deposit table. The backend does not repeat
  // those decisions, so there is no separate "filter-match" counter.
  private cycleCounters = {
    parsed: 0,           // rows returned by HTMLMapper as valid transactions
    validated: 0,        // passed Essential Field Check
    duplicates: 0,       // rejected by isDuplicate / processedInCycle
    rejected: 0,         // failed Essential Field Check
    fingerprintsCreated: 0,
    buffered: 0,
    sqliteInserted: 0,
    sheetsAppended: 0,
    markedExported: 0
  };
  private config: AppConfig | null = null;
  private panelUrl: string = '';
  private onStateChange?: (state: MonitoringState) => void;
  private onStatsUpdate?: (stats: ExportStats) => void;
  
  constructor(
    private playwrightService: PlaywrightService,
    private filterManager: FilterManager,
    private validator: TransactionValidator,
    private fingerprintGen: FingerprintGenerator,
    private sqliteService: SQLiteService,
    private googleSheetsService: GoogleSheetsService,
    private configManager: ConfigManager,
    sourceAdapter?: SourceAdapter,
    private readonly pagePerformance?: PagePerformance,
    private readonly exportPerformance?: ExportPerformance,
    private readonly cyclePerformance?: CyclePerformance,
    private readonly enforceDestination = false,
  ) {
    this.sourceAdapterOverride = sourceAdapter;
    if (!sourceAdapter) {
      const legacySource = new LegacyBrowserSourceAdapter(playwrightService);
      const fastSource = new FastHttpSourcePool(playwrightService);
      this.sourceModeSelector = new SourceModeSelector(legacySource, fastSource, playwrightService);
    }
    this.centralIngestService = new CentralIngestService(validator, fingerprintGen, sqliteService);
    this.pendingExportRecovery = new PendingExportRecovery(
      sqliteService,
      googleSheetsService,
      () => !this.isRunning,
    );
    this.exportWriterQueue = new ExportWriterQueue(this.pendingExportRecovery);
  }
  
  setStateChangeCallback(cb: (state: MonitoringState) => void): void {
    this.onStateChange = cb;
  }
  
  setStatsUpdateCallback(cb: (stats: ExportStats) => void): void {
    this.onStatsUpdate = cb;
  }
  
  async initialize(): Promise<void> {
    const logger = getLogger();
    logger.info('Initializing Monitoring Engine...');
    
    const committed = this.configManager.loadConfiguration?.();
    this.config = committed ? committed.appConfig : await this.configManager.loadAppConfig();
    if (committed) this.filterManager.useCommittedProfiles(committed.filterProfiles);
    else await this.filterManager.loadProfiles();
    
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    this.cachedFingerprints = await this.sqliteService.loadFingerprints(thirtyDaysAgo);
    
    const pendingCount = await this.sqliteService.getPendingExportCount();
    if (pendingCount > 0) {
      logger.info(`Found ${pendingCount} durable pending export(s) in SQLite`);
    }
    
    // Load the Resume Marker from SQLite. Cross-check with Google Sheets
    // happens later in startMonitoring() once the Sheets client is
    // connected — SQLite is only a fast local cache; Sheets is the
    // production source of truth.
    this.resumeMarker = this.enforceDestination ? null : await this.sqliteService.getResumeMarker();
    if (this.resumeMarker) {
      logger.info('Resume Marker loaded from SQLite');
    } else {
      logger.info('Resume Marker: none in SQLite (fresh install or first run).');
    }
    
    // Prime the live dashboard stats with the initial persisted counters.
    this.exportStats.loadedFingerprints = this.cachedFingerprints.size;
    this.exportStats.storedTransactions = await this.sqliteService.getStoredTransactionCount();
    this.exportStats.sqliteConnected = this.sqliteService.isReady();
    this.exportStats.googleSheetsConnected = this.googleSheetsService.isConnected();
    this.exportStats.manualDateMode = this.config?.features.manualDateMode !== false;
    this.exportStats.initialSyncMode = this.config?.features.initialSyncMode === true;
    this.exportStats.retryQueueCount = pendingCount;
    if (this.onStatsUpdate) this.onStatsUpdate({ ...this.exportStats });
    
    logger.success(`Monitoring Engine initialized (fingerprints=${this.cachedFingerprints.size}, stored=${this.exportStats.storedTransactions}, pending=${pendingCount})`);
  }
  
  async validatePreRunChecks(): Promise<PreRunValidation> {
    const checks: PreRunCheck[] = [];
    const committed = this.configManager.loadConfiguration?.();
    this.config = committed ? committed.appConfig : await this.configManager.loadAppConfig();
    
    checks.push({
      name: 'Browser Ready', status: this.playwrightService.isReady(),
      icon: '🌐', error: 'Browser not opened. Click "Open Browser".'
    });
    
    const session = await this.playwrightService.validateSession();
    checks.push({
      name: 'Manual Login Completed', status: session.ok,
      icon: '👤',
      error: session.reason || 'Not logged in. Please login manually.'
    });
    if (session.ok) {
      getLogger().success('Manual login validated');
    } else {
      getLogger().warn('Login validation failed');
    }

    const requestedMode = normalizeSourceMode(this.config?.monitoring.sourceMode);
    if (!this.sourceAdapterOverride && requestedMode === 'FAST') {
      const readiness = this.sourceModeSelector!.getFastReadiness();
      checks.push({
        name: 'FAST Transport Ready', status: readiness.ready, icon: '⚡',
        error: `FAST transport unavailable: ${readiness.reason}`
      });
    }
    
    checks.push({
      name: 'SQLite Initialized', status: this.sqliteService.isReady(),
      icon: '💾', error: 'Database not initialized.'
    });
    
    const googleConfig = committed ? committed.googleSheets : await this.configManager.loadGoogleSheetsConfig();
    
    checks.push({
      name: 'Google Credential Loaded',
      status: googleConfig !== null && googleConfig.credentialJsonPath !== '',
      icon: '🔑', error: 'Google credential not configured.'
    });
    
    checks.push({
      name: 'Spreadsheet Found', status: googleConfig?.isConnected === true,
      icon: '📊', error: 'Spreadsheet not accessible.'
    });
    
    checks.push({
      name: 'Worksheet MASTER Found', status: googleConfig?.worksheetName === 'MASTER',
      icon: '📄', error: 'Worksheet "MASTER" not found.'
    });
    
    checks.push({
      name: 'Worksheet Headers Valid', status: googleConfig?.headersValidated === true,
      icon: '📋', error: 'Worksheet headers invalid.'
    });
    
    const enabledProfiles = committed ? committed.filterProfiles.filter(profile => profile.enabled) : this.filterManager.getEnabledProfiles();
    checks.push({
      name: 'Filter Profiles Available', status: enabledProfiles.length > 0,
      icon: '🎯', error: 'No enabled filter profiles.'
    });
    
    const allPassed = checks.every(c => c.status);
    return { passed: allPassed, checks, canStartMonitoring: allPassed };
  }
  
  async startMonitoring(panelUrl: string): Promise<void> {
    if (this.enforceDestination && !this.sqliteService.isReady()) throw new Error('Restart required after database restore');
    const run = this.lifecycle.reserve();
    let startupComplete!: () => void;
    let startupFailed!: (error: unknown) => void;
    const startup = new Promise<void>((resolve, reject) => {
      startupComplete = resolve;
      startupFailed = reject;
    });
    const task = Promise.resolve().then(() => this.executeRun(panelUrl, run.controller.signal, startupComplete))
      .catch(error => {
        this.isRunning = false;
        this.setState('ERROR');
        getLogger().error('Monitoring run failed', this.safeError(error));
        if (this.enforceDestination) {
          throw new Error(this.lifecycle.hold ? 'Monitoring startup is on hold'
            : run.controller.signal.aborted ? 'Monitoring startup was stopped' : 'Durable monitoring startup failed');
        }
        throw error;
      });
    void this.lifecycle.track(run, task).catch(startupFailed);
    return startup;
  }

  private async executeRun(panelUrl: string, signal: AbortSignal, ready: () => void): Promise<void> {
    if (signal.aborted) {
      throw new Error('Monitoring startup was stopped');
    }
    this.destination = undefined;
    this.panelUrl = panelUrl;
    this.isRunning = true;
    const diagnostics = this.pagePerformance ?? this.exportPerformance ?? this.cyclePerformance;
    if (diagnostics) {
      this.performanceRun = observe(() => diagnostics.id());
      if (!this.performanceRun) {
        this.pagePerformance?.sink.suppress();
        this.exportPerformance?.sink.suppress();
        this.cyclePerformance?.sink.suppress();
      }
    }
    this.pauseReason = null;
    this.failurePolicy.reset();

    this.setState('STARTING');
    getLogger().info('Starting monitoring...');
    if (normalizeExportStrategy(this.config?.monitoring.exportStrategy) === 'PER_PAGE') {
      getLogger().info('[EXPORT STRATEGY] PER_PAGE — durable export drain after each scanned page');
    }

    const committed = this.configManager.loadOperationalConfiguration?.();
    if (committed) {
      this.config = committed.appConfig;
      this.filterManager.useCommittedProfiles(committed.filterProfiles);
    }
    const googleConfig = committed ? committed.googleSheets : await this.configManager.loadGoogleSheetsConfig();
    if (signal.aborted) throw new Error('Monitoring startup was stopped');
    const connected = googleConfig ? await this.googleSheetsService.connect(googleConfig, signal, committed?.credentialDigest,
      this.enforceDestination ? destination => this.sqliteService.assertPendingDestination(destination) : undefined) : undefined;
    
    if (signal.aborted) throw new Error('Monitoring startup was stopped');
    if (this.enforceDestination) {
      if (!googleConfig) throw new Error('A verified export destination is required');
      const verified = connected ?? await this.googleSheetsService.verifyDestination(undefined, true);
      if (signal.aborted) throw new Error('Monitoring startup was stopped');
      this.sqliteService.assertPendingDestination(verified);
      this.destination = verified;
      this.resumeMarker = null;
    }
    if (signal.aborted) throw new Error('Monitoring startup was stopped');
    // Finish durable startup work before synchronizing a marker from Sheets.
    const startupCorrelation = this.exportPerformance ? { run: this.performanceRun } : undefined;
    if (this.destination) {
      const result = await this.recoverPendingExports({ force: true }, 'startup', startupCorrelation);
      if (signal.aborted) throw new Error('Monitoring startup was stopped');
      if (result.failureClass || result.skipped || result.remaining !== 0
        || this.sqliteService.durableExport().hasHistoricalPending()
        || this.sqliteService.durableExport().active(this.destination)) {
        throw new Error('Durable startup recovery did not settle');
      }
    }
    await this.resolveResumeMarker(signal);
    if (signal.aborted) throw new Error('Monitoring startup was stopped');

    if (!this.destination) {
      await this.recoverPendingExports({ force: true }, 'startup', startupCorrelation);
    }
    if (signal.aborted) throw new Error('Monitoring startup was stopped');
    ready();
    if (!signal.aborted) await this.runMonitoringLoop();
  }

  /**
   * Reconcile the SQLite Resume Marker with Google Sheets column D.
   *
   * Compatibility mode only:
   *   • Sheets NOT connected  → keep SQLite marker as-is (offline start).
   *   • Sheets EMPTY          → clear the SQLite marker so we scan every
   *                             transaction (nothing to resume from).
   *   • Sheets ≠ SQLite       → Sheets wins. Overwrite SQLite marker and
   *                             use the Sheets value going forward.
   *   • Sheets === SQLite     → happy path. Continue with the SQLite value.
   */
  private async resolveResumeMarker(signal?: AbortSignal): Promise<void> {
    if (this.enforceDestination) {
      const destination = this.destination;
      if (!destination) throw new Error('Resume destination unavailable');
      this.resumeMarker = await resolveMarker(this.sqliteService.getDb(), destination,
        async () => {
          const remote = await this.googleSheetsService.readResumeMarker(destination);
          if (signal?.aborted) throw new Error('Monitoring startup was stopped');
          return remote;
        });
      return;
    }
    const logger = getLogger();
    if (!this.googleSheetsService.isConnected()) {
      logger.info(
        '\n========== RESUME MARKER ==========\n' +
        `  Source           : SQLite (Sheets not connected)\n` +
        `  Loaded KEY_ID    : ${this.resumeMarker ? 'present' : 'none'}\n` +
        `  Sync Result      : SKIPPED (offline start)\n` +
        `  Resume Ready     : true\n` +
        '===================================='
      );
      return;
    }
    const sheetsKeyId = await this.googleSheetsService.getLatestExportedKeyId(this.destination);
    let source = 'SQLite';
    let syncResult = 'IN_SYNC';
    if (sheetsKeyId && sheetsKeyId !== this.resumeMarker) {
      source = 'Google Sheets';
      syncResult = this.resumeMarker
        ? 'RESYNCED (SQLite present → Sheets present)'
        : 'RESYNCED (SQLite absent → Sheets present)';
      this.resumeMarker = sheetsKeyId;
      await this.sqliteService.saveResumeMarker(sheetsKeyId, ...(this.destination ? [this.destination] : []));
    } else if (!sheetsKeyId && this.resumeMarker && !this.enforceDestination) {
      source = 'Google Sheets';
      syncResult = 'RESYNCED (SQLite present → Sheets empty) — full scan next cycle';
      this.resumeMarker = null;
      // Wipe the stale marker so subsequent runs don't stop early.
      await this.sqliteService.saveResumeMarker('');
    } else if (!sheetsKeyId) {
      source = 'Google Sheets';
      syncResult = this.enforceDestination ? 'REMOTE KEY_ID UNAVAILABLE OR EMPTY' : 'EMPTY (nothing exported yet)';
    }
    logger.info(
      '\n========== RESUME MARKER ==========\n' +
      `  Source           : ${source}\n` +
      `  Loaded KEY_ID    : ${this.resumeMarker ? 'present' : 'none'}\n` +
      `  Sync Result      : ${syncResult}\n` +
      `  Resume Ready     : true\n` +
      '===================================='
    );
  }
  
  async stopMonitoring(exit = false): Promise<void> {
    try {
      await this.lifecycle.stop(() => {
        this.isRunning = false;
        this.pauseReason = null;
        this.setState('STOPPING');
      }, () => this.setState('IDLE', true), exit);
      if (!exit && this.lifecycle.hold) throw new Error('Monitoring is on hold after an unresolved operation');
    } catch (error) {
      if (this.lifecycle.hold) this.setState('HOLD');
      throw error;
    }
  }

  restartMonitoring(quit: () => void): Promise<void> {
    return this.lifecycle.restart(() => {
      this.isRunning = false;
      this.pauseReason = null;
      this.setState('STOPPING');
    }, () => this.setState('IDLE', true), quit);
  }

  runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    return this.lifecycle.claimExclusive(operation);
  }

  private async runMonitoringLoop(): Promise<void> {
    while (this.isRunning && !this.lifecycle.signal?.aborted) {
      const measurement = this.beginCycleObservation();
      try {
        await this.runMonitoringCycle(measurement ?? null);
        this.failurePolicy.reset();
        
        if (this.isRunning) {
          this.setState('SLEEPING');
          const interval = this.config?.monitoring.pollingInterval || 2;
          const poll = measurement && this.cyclePerformance?.sink.attempt(() => ({
            start: performance.now(), time: new Date().toISOString(),
          }));
          try { await this.sleep(interval * 1000); }
          finally { if (poll) this.cyclePerformance?.sink.attempt(() => measurement.poll(poll.start, poll.time, interval * 1000, 'INTERVAL')); }
        }
      } catch (error) {
        if (this.lifecycle.signal?.aborted) break;
        const context = error as { requestedMode?: SourceMode; effectiveMode?: SourceMode; filterName?: string; rowsHandedOff?: number };
        const policyFailure = await this.normalizeRuntimeControlFailure(error);
        if (this.lifecycle.signal?.aborted) break;
        const decision = this.failurePolicy.decide(policyFailure, context);
        const modeFields = `requested=${diagnosticCode(context.requestedMode)} effective=${diagnosticCode(context.effectiveMode)}`;
        const sourceFields = context.filterName
          ? ` profileTag=${profileTag(context.filterName)} rowsHandedOff=${diagnosticCount(context.rowsHandedOff)}` : '';
        if (decision.action === 'PAUSE') {
          this.pauseReason = decision.reason;
          this.isRunning = false;
          this.setState('PAUSED');
          getLogger().error(
            `[MONITORING FAILURE] action=PAUSE reason=${diagnosticCode(decision.reason)} ${modeFields}${sourceFields}. ` +
            'Fix the condition (login manually if required), then click Start again.',
            this.safeError(error),
          );
          break;
        }
        this.setState('ERROR');
        getLogger().error(
          `[MONITORING FAILURE] action=RETRY reason=${diagnosticCode(decision.reason)} consecutive=${decision.consecutiveFailures} ` +
          `retryInMs=${decision.retryInMs} ${modeFields}${sourceFields}`,
          this.safeError(error),
        );
        if (this.isRunning) {
          const poll = measurement && this.cyclePerformance?.sink.attempt(() => ({
            start: performance.now(), time: new Date().toISOString(),
          }));
          try { await this.sleep(decision.retryInMs!); }
          finally { if (poll) this.cyclePerformance?.sink.attempt(() => measurement.poll(poll.start, poll.time, decision.retryInMs!, 'BACKOFF')); }
        }
      }
    }
    
    if (this.state !== 'PAUSED') this.setState('IDLE');
  }

  /**
   * Runtime filter controls disappear both when the browser session expires and
   * during recoverable page transitions. Ask the existing session validator to
   * distinguish those cases without changing the failure policy's global rules.
   */
  private async normalizeRuntimeControlFailure(error: unknown): Promise<unknown> {
    const candidate = error as {
      terminationReason?: unknown;
      code?: unknown;
      requestedMode?: SourceMode;
      effectiveMode?: SourceMode;
      filterName?: unknown;
      rowsHandedOff?: unknown;
    } | null;
    const reason = typeof candidate?.terminationReason === 'string'
      ? candidate.terminationReason
      : typeof candidate?.code === 'string' ? candidate.code : undefined;
    if (reason !== 'RUNTIME_CONTROL_UNAVAILABLE') return error;

    try {
      const session = await this.playwrightService.validateSession();
      if (session.ok) return error;

      return Object.assign(new Error('Monitoring session is no longer valid.'), {
        name: 'MonitoringCycleSourceError',
        isCycleFatal: true,
        terminationReason: 'SESSION_EXPIRED',
        requestedMode: candidate?.requestedMode,
        effectiveMode: candidate?.effectiveMode,
        filterName: typeof candidate?.filterName === 'string' ? candidate.filterName : undefined,
        rowsHandedOff: typeof candidate?.rowsHandedOff === 'number' ? candidate.rowsHandedOff : undefined,
      });
    } catch {
      return error;
    }
  }
  
  private beginCycleObservation(): CycleMeasurement | undefined {
    const service = this.cyclePerformance;
    if (!service) return undefined;
    const ids = this.pagePerformance ?? this.exportPerformance ?? service;
    return service.sink.attempt(() => service.begin({ run: this.performanceRun, cycle: ids.id() }));
  }

  private async runMonitoringCycle(measurement: CycleMeasurement | null | undefined = this.beginCycleObservation()): Promise<void> {
    const start = Date.now();
    let observedCounters: typeof this.cycleCounters | undefined;
    let outcome: ReturnType<typeof cycleFailure> = 'ERROR';
    try {
      this.processedInCycle.clear();

      // Reload config at the top of every cycle so Settings changes
      // (maxPageScan, initialSyncMode, manualDateMode, batchSize, etc.) take
      // effect on the NEXT cycle without requiring an app restart. This fixes
      // both Bug #2 (maxPageScan ignored after Settings change) and Bug #4
      // (Initial Sync OFF didn't restore incremental monitoring).
      try {
        const settings = this.configManager.loadConfiguration?.();
        this.config = settings ? settings.appConfig : await this.configManager.loadAppConfig();
        if (settings) this.filterManager.useCommittedProfiles(settings.filterProfiles);
        getLogger().info(
          `Config reloaded: maxPageScan=${this.config.monitoring.maxPageScan}, ` +
          `initialSyncMode=${this.config.features.initialSyncMode === true}, ` +
          `manualDateMode=${this.config.features.manualDateMode !== false}, ` +
          `batchSize=${this.config.monitoring.batchSize}`
        );
      } catch (e: any) {
        if (e instanceof ConfigurationIntegrityError) throw e;
        getLogger().warn('Config reload failed — using previous in-memory config.', this.safeError(e));
      }

      if (this.lifecycle.signal?.aborted) {
        outcome = 'STOP_REQUESTED';
        return;
      }

      // Resolve once and retain the exact source for the entire cycle. Injected
      // adapters remain fixed for Phase 2–9 fixtures and never construct FAST.
      const sourceStarted = cycleClock(measurement);
      const selection = this.sourceAdapterOverride
        ? { requestedMode: 'LEGACY' as const, effectiveMode: 'LEGACY' as const,
            source: this.sourceAdapterOverride, reason: 'INJECTED' }
        : this.sourceModeSelector!.selectForCycle(this.config?.monitoring.sourceMode);
      if (measurement) observe(() => {
        measurement.span('source_selection_ms', sourceStarted);
        measurement.selected(selection.requestedMode, selection.effectiveMode,
          normalizeExportStrategy(this.config?.monitoring.exportStrategy));
      });
      const cycleSource = selection.source;
      const concurrency = sourceConcurrency(cycleSource);
      getLogger().info(`[SOURCE MODE] requested=${diagnosticCode(selection.requestedMode)} effective=${diagnosticCode(selection.effectiveMode)} reason=${diagnosticCode(selection.reason)} concurrency=${concurrency}`);

      // One cycle-triggered attempt only; failures are retained in SQLite and
      // bounded backoff prevents API hammering on subsequent polling cycles.
      const diagnostics = this.pagePerformance;
      const correlationSource = diagnostics ?? this.exportPerformance;
      const run = measurement ? measurement.run : this.performanceRun;
      const cycle = measurement?.id ?? (correlationSource && run ? observe(() => correlationSource.id()) : undefined);
      if (run && !cycle) {
        this.pagePerformance?.sink.suppress();
        this.exportPerformance?.sink.suppress();
      }
      const cycleCorrelation = this.exportPerformance ? { run, cycle } : undefined;
      const recoveryStarted = cycleClock(measurement);
      try {
        const recovery = await this.recoverPendingExports({}, 'cycle', cycleCorrelation);
        if (measurement) observe(() => measurement.recovered(recovery.appended, recovery.reconciled, recovery.remaining));
      } finally { if (measurement) observe(() => measurement.span('cycle_recovery_ms', recoveryStarted)); }

      if (this.lifecycle.signal?.aborted) {
        outcome = 'STOP_REQUESTED';
        return;
      }

      // Reset per-cycle counters (persisted counters unaffected).
      this.cycleCounters = {
        parsed: 0, validated: 0, duplicates: 0, rejected: 0,
        fingerprintsCreated: 0, buffered: 0, sqliteInserted: 0,
        sheetsAppended: 0, markedExported: 0
      };

      observedCounters = this.cycleCounters;
      this.setState('LOADING_FILTERS');
      const filters = this.filterManager.getEnabledProfiles();
      if (measurement) observe(() => measurement.profiles(filters.length));

      if (filters.length === 0) {
        outcome = 'EMPTY';
        return;
      }

      // [FILTER PROFILE] per-cycle availability tracking. Populated by the
      // per-filter catch below when applyFilter() throws a soft
      // `isProfileUnavailable` error. Never triggers a fallback; used only
      // for the operator-facing status log and the dashboard status card.
      const unavailableByIndex: Array<string | undefined> = new Array(filters.length);
      let appliedProfileCount = 0;

      // Every polling cycle always starts from Page 1 (iter-9 directive).
      // Adaptive scanning by Process Date has been removed — the panel is
      // ordered by Created At and Process Date is non-monotonic, so no
      // scan-ordering decision can be trusted based on it. The single
      // scan-termination signal is "first fully duplicated page" and is
      // driven by fingerprint + SQLite alone (see PageScanner.setDuplicateCheck).
      const initialSyncMode = this.config?.features.initialSyncMode === true;
      if (initialSyncMode) {
        getLogger().info('Initial Sync Mode ACTIVE — duplicate-page stop disabled; scan up to maxPageScan pages.');
      } else {
        getLogger().info('Incremental monitoring — scan stops at the first page where every row is already in SQLite.');
      }

      const batched = diagnostics && normalizeExportStrategy(this.config?.monitoring.exportStrategy) !== 'PER_PAGE';
      let nextFilterIndex = 0;
      let groupAbortRequested = false;
      let fatalError: { error: unknown } | undefined;
      const abortGroup = (error: unknown) => {
        groupAbortRequested = true;
        fatalError ??= { error };
      };
      const runWorker = async (): Promise<void> => {
        const worker = measurement && this.cyclePerformance?.sink.attempt(() => measurement.worker());
        try {
          while (this.isRunning && !groupAbortRequested) {
            const index = nextFilterIndex++;
            if (index >= filters.length) return;
            const filter = filters[index];
            let profileMeasurement: ProfileObservation | undefined;
            let profileOutcome: 'COMPLETE' | 'UNAVAILABLE' | 'ERROR' = 'ERROR';
            try {
              const profile = diagnostics && run && cycle
                ? diagnostics.sink.attempt(() => diagnostics.profile(run, cycle, batched === true)) : undefined;
              const correlation = this.exportPerformance && cycleCorrelation
                ? profile?.correlation ?? { ...cycleCorrelation, profile: this.exportPerformance!.sink.attempt(() => this.exportPerformance!.id()) }
                : undefined;
              if (measurement && worker) this.cyclePerformance?.sink.attempt(() => {
                profileMeasurement = measurement.startProfile(worker, index,
                  profile?.correlation.profile ?? correlation?.profile ?? this.cyclePerformance!.id());
              });
              await this.processFilter(filter, cycleSource, () => groupAbortRequested, profile, correlation, profileMeasurement);
              appliedProfileCount++;
              profileOutcome = 'COMPLETE';
            } catch (error: any) {
              if (profileMeasurement) observe(() => { profileMeasurement!.outcome = cycleFailure(error); });
              if (error && error.isProfileUnavailable) {
                profileOutcome = 'UNAVAILABLE';
                if (profileMeasurement) profileMeasurement.outcome = 'UNAVAILABLE';
                unavailableByIndex[index] = filter.name;
                getLogger().warn(
                  `[FILTER PROFILE] ${profileTag(filter.name)} — NOT AVAILABLE, SKIPPED. Continuing with remaining enabled profiles...`
                );
                continue;
              }
              // A concurrent acquisition error is cycle-fatal: request peer stop,
              // settle every already-running filter, and start no queued filter.
              if (error?.isCycleFatal || concurrency > 1) {
                abortGroup(error);
                getLogger().error(`Cycle aborted (fatal): ${profileTag(filter.name)}`, this.safeError(error));
                return;
              }
              getLogger().error(`Filter error: ${profileTag(filter.name)}`, this.safeError(error));
            } finally {
              if (measurement) this.cyclePerformance?.sink.attempt(() => measurement.finishProfile(worker ?? undefined, profileMeasurement, profileOutcome));
            }
          }
        } finally {
          if (measurement) this.cyclePerformance?.sink.attempt(() => measurement.finishWorker(worker ?? undefined));
        }
      };
      const schedulers: Promise<void>[] = [];
      const dispatchStarted = cycleClock(measurement);
      if (measurement && dispatchStarted !== undefined) observe(() => measurement.dispatchWorkers(dispatchStarted));
      for (let worker = 0; worker < concurrency; worker++) schedulers.push(runWorker().catch(abortGroup));
      const barrierStarted = cycleClock(measurement);
      await Promise.allSettled(schedulers);
      if (measurement) observe(() => measurement.barrier(barrierStarted));
      if (fatalError) {
        const { error } = fatalError;
        if (error && typeof error === 'object') observe(() => Object.assign(error, {
          requestedMode: selection.requestedMode,
          effectiveMode: selection.effectiveMode,
        }));
        throw error;
      }

      const unavailableProfileNames = unavailableByIndex.filter((name): name is string => name !== undefined);

      // When every enabled profile in this cycle was unavailable, emit the
      // operator-required "no profile available" status. No fallback is
      // ever performed; the loop simply sleeps and retries next tick.
      const enabledCount = filters.length;
      if (enabledCount > 0 && appliedProfileCount === 0 && unavailableProfileNames.length === enabledCount) {
        getLogger().warn(
          '\n[FILTER PROFILE]\n' +
          '  No enabled payment profile is currently available.\n' +
          '  Monitoring skipped.\n' +
          '  Waiting for next polling cycle...'
        );
      }
      this.exportStats.unavailableProfiles = [...unavailableProfileNames];

      if (this.buffer.length > 0) {
        const exportStarted = cycleClock(measurement);
        try { await this.exportBuffer('batch_end', cycleCorrelation); }
        finally { if (measurement) observe(() => measurement.span('end_cycle_export_ms', exportStarted)); }
      }

      const statsStarted = cycleClock(measurement);
      try { await this.updateExportStats(measurement ?? undefined); }
      finally { if (measurement) observe(() => measurement.span('statistics_ms', statsStarted)); }

      // === PIPELINE AUDIT (operator-requested per-cycle log block) ===
      // Emits a plain-text summary of every stage's SUCCESS/FAILED count so
      // future production troubleshooting can happen without code changes.
      const c = this.cycleCounters;
      const parsedGE = c.parsed;
      const sheetsStatus = this.googleSheetsService.isConnected() ? 'connected' : 'DISCONNECTED (rows persisted to SQLite only)';
      getLogger().info(
        '\n========== PIPELINE AUDIT (this cycle) ==========\n' +
        `  Transactions Parsed              : ${parsedGE}\n` +
        `  Essential Field Check            : ${c.validated} passed, ${c.rejected} rejected\n` +
        `  Fingerprints Created             : ${c.fingerprintsCreated}\n` +
        `  Duplicates Skipped               : ${c.duplicates}\n` +
        `  Transactions Buffered            : ${c.buffered}\n` +
        `  SQLite Records Inserted          : ${c.sqliteInserted}\n` +
        `  Google Sheets Batch Appended     : ${c.sheetsAppended}\n` +
        `  Transactions Marked Exported     : ${c.markedExported}\n` +
        `  Google Sheets Connection         : ${sheetsStatus}\n` +
        `  Diagnostic Logging               : ${getLogger().isDiagEnabled() ? 'ENABLED' : 'disabled'}\n` +
        `  Fingerprints Loaded (init)       : ${this.exportStats.loadedFingerprints}\n` +
        `  Stored Transactions (SQLite)     : ${this.exportStats.storedTransactions}\n` +
        `  Export Queue (SQLite pending)    : ${this.exportStats.retryQueueCount}\n` +
        '===================================================='
      );

      // Explicit pipeline invariant check — the equation the operator requested:
      //   parsed = sqlite_inserted + duplicates_skipped + rejected
      //   sqlite_inserted = sheets_appended = marked_exported  (when Sheets connected)
      if (parsedGE > 0) {
        const equation = c.sqliteInserted + c.duplicates + c.rejected;
        if (equation !== parsedGE) {
          getLogger().warn(
            `Pipeline invariant deviation: parsed=${parsedGE} but ` +
            `(sqliteInserted=${c.sqliteInserted} + duplicates=${c.duplicates} + rejected=${c.rejected})=${equation}. ` +
            `Investigate silent-drop between stages.`
          );
        }
        if (this.googleSheetsService.isConnected() && c.sheetsAppended !== c.sqliteInserted) {
          getLogger().warn(
            `Sheets append count mismatch: sqliteInserted=${c.sqliteInserted}, sheetsAppended=${c.sheetsAppended}. ` +
            `Some persisted transactions did not reach Google Sheets.`
          );
        }
      }

      getLogger().success(`Monitoring cycle completed in ${Date.now() - start}ms`);
      outcome = !this.isRunning ? 'STOP_REQUESTED'
        : appliedProfileCount === 0 && unavailableProfileNames.length === enabledCount ? 'UNAVAILABLE' : 'COMPLETE';
    } catch (error) {
      if (measurement) outcome = observe(() => cycleFailure(error)) ?? 'ERROR';
      throw error;
    } finally {
      if (measurement) this.cyclePerformance?.sink.attempt(() => measurement.finish(outcome, observedCounters,
        this.pagePerformance?.sink.accounting, this.exportPerformance?.sink.accounting));
    }
  }
  
  private async processFilter(
    filter: FilterProfile,
    source: SourceAdapter = this.sourceAdapterOverride!,
    groupShouldStop: () => boolean = () => false,
    diagnostics?: ProfilePerformance,
    correlation?: ExportCorrelation,
    profileMeasurement?: ProfileObservation,
  ): Promise<void> {
    const filterStartedAt = Date.now();
    // Propagate the manual-date preference from config into the service.
    // Default: true (reliability > automation, per production directive).
    const manualDateMode = this.config?.features.manualDateMode !== false;
    
    // The source receives the cooperative cancellation signal and the
    // duplicate detector — the ONLY duplicate scan-termination signal.
    // Uses fingerprint + SQLite + the current in-cycle cache. When a full
    // page returns nothing new, the scanner stops. The engine still
    // receives every parsed row and runs the full pipeline (Essential
    // Field Check → fingerprint → dedup → buffer). Skipped in Initial
    // Sync Mode where every row is new by definition.
    const initialSyncMode = this.config?.features.initialSyncMode === true;
    const duplicateCheck = (raw: RawTransaction): boolean => {
        const timing = diagnostics?.current;
      const started = startSpan(timing);
      let fp: string;
      try { fp = this.fingerprintGen.generate(raw); }
      finally { endSpan(timing, 'fingerprint', started); }
        return this.processedInCycle.has(fp) || this.isDuplicate(fp);
    };
    
    const maxPages = this.config?.monitoring.maxPageScan || 10;
    const perPage = normalizeExportStrategy(this.config?.monitoring.exportStrategy) === 'PER_PAGE';
    let bufferedThisFilter = 0;
    const signal = this.lifecycle.signal;
    const ownsGeneration = () => this.lifecycle.signal === signal && !signal?.aborted;
    const request: SourceScanRequest = {
      filter,
      manualDateMode,
      maxPages,
      initialSyncMode,
      shouldStop: () => !ownsGeneration() || !this.isRunning || groupShouldStop(),
      duplicateCheck,
      // Preserve Legacy lifecycle ordering: source preparation (including
      // filter application) must succeed before the scan state is exposed.
      onScanStart: () => { if (ownsGeneration()) this.setState('SCANNING_PAGE'); },
      onPage: perPage ? async page => {
        if (!ownsGeneration()) return;
        let accepted = 0;
        for (const raw of page.transactions) {
          if (!this.isRunning) break;
          if (await this.processTransaction(raw, filter, true, diagnostics?.current) === 'ACCEPTED') accepted++;
        }
        bufferedThisFilter += accepted;
        if (accepted > 0) {
          const trigger = correlation && (diagnostics?.current?.correlation ??
            { ...correlation, page: this.exportPerformance!.sink.attempt(() => this.exportPerformance!.id()) });
          await this.drainDurablePending('per_page', trigger);
        }
      } : undefined,
    };
    let result: Awaited<ReturnType<SourceAdapter['scan']>>;
    try {
      result = diagnostics ? await pageProfile.run(diagnostics, () => source.scan(request)) : await source.scan(request);
      if (profileMeasurement) observe(() => {
        profileMeasurement.pages = result.perPage.length;
        profileMeasurement.outcome = cycleFailure(result);
      });

      // PATCH 12 — Process every collected transaction FIRST, regardless of
      // termination reason. Losing already-scanned rows because the pager
      // couldn't advance past the actual last page is the exact production
      // bug this patch fixes. `navigationFailure` remains reserved for
      // genuine DOM/browser failures (see PageScanner classification).
      if (!perPage) {
        for (const raw of result.transactions) {
          if (!this.isRunning) break;
          if (await this.processTransaction(raw, filter, false, diagnostics && observe(() => diagnostics.nextBatchedRow()), correlation) === 'ACCEPTED') bufferedThisFilter++;
        }
      }

    } finally {
      if (diagnostics) observe(() => diagnostics.publish());
    }

    // PATCH 12 — Pagination Summary. Emitted once per filter after every
    // collected row has been handed off to the pipeline, so the operator
    // can distinguish End Of Pagination from a real navigation failure and
    // see exactly how many rows survived to the export buffer.
    const parsedThisFilter = result.perPage.reduce((sum, page) => sum + page.rowsParsed, 0);
    const rejectedThisFilter = result.perPage.reduce((sum, page) => sum + page.rowsRejected, 0);
    const duplicateThisFilter = result.perPage.reduce((sum, page) => sum + page.duplicate, 0);
    getLogger().info(
      '\n========== PAGINATION SUMMARY ==========\n' +
      `  Profile Tag           : ${profileTag(filter.name)}\n` +
      `  Configured Max Page   : ${result.configuredMaxPage}\n` +
      `  Available Pages       : ${result.terminationReason === 'END_OF_PAGINATION' ? String(result.lastPageScanned) : `(not fully explored, stopped at ${result.lastPageScanned})`}\n` +
      `  Pages Scanned         : ${result.perPage.length}\n` +
      `  Termination Reason    : ${diagnosticCode(result.terminationReason)}\n` +
      `  Transactions Buffered : ${result.transactions.length}\n` +
      `  Transactions Exported : ${bufferedThisFilter} (queued — actual Sheets append reported in pipeline audit)\n` +
      `  Rows Parsed / Rejected : ${parsedThisFilter} / ${rejectedThisFilter}\n` +
      `  Rows New / Duplicate   : ${parsedThisFilter - duplicateThisFilter} / ${duplicateThisFilter}\n` +
      `  Total Filter Time      : ${Date.now() - filterStartedAt}ms\n` +
      '========================================'
    );
    
    // AFTER the collected buffer is processed, decide whether the cycle
    // must abort. Only a real navigation/browser failure aborts the cycle;
    // END_OF_PAGINATION / MAX_SCAN_REACHED / FULL_DUPLICATE_PAGE /
    // STOP_REQUESTED are all normal terminations.
    if (result.navigationFailure) {
      getLogger().warn(
        `Filter "${profileTag(filter.name)}" ended with ${diagnosticCode(result.terminationReason)} — ` +
        `${result.transactions.length} row(s) already handed off to the pipeline before abort.`
      );
      throw new MonitoringCycleSourceError(
        result.terminationReason, filter.name, result.transactions.length,
      );
    }
  }
  
  private async processTransaction(
    raw: RawTransaction,
    filter: FilterProfile,
    suppressBatchTrigger = false,
    timing?: PageMeasurement,
    correlation?: ExportCorrelation,
  ): Promise<TransactionOutcome> {
    this.cycleCounters.parsed++;
    
    this.setState('VALIDATING');
    let result: Awaited<ReturnType<CentralIngestService['ingest']>>;
    try {
      if (this.enforceDestination && (!this.destination || !this.googleSheetsService.isConnected())) {
        throw new Error('A verified export destination is required');
      }
      if (this.destination) this.googleSheetsService.assertCurrentDestination(this.destination);
      result = this.destination ? await this.centralIngestService.ingest(raw, filter.name, timing, this.destination)
        : timing ? await this.centralIngestService.ingest(raw, filter.name, timing)
        : await this.centralIngestService.ingest(raw, filter.name);
    } catch (error) {
      if (timing) observe(() => timing.processingFailed());
      throw error;
    }
    if (timing) observe(() => timing.ingest(result.status));

    if (result.status === 'REJECTED') {
      this.cycleCounters.rejected++;
      getLogger().diag(
        [
          '========================',
          'ESSENTIAL FIELD CHECK',
          '========================',
          `Profile Tag: ${profileTag(filter.name)}`,
          '--------------------------------',
          `Transaction #${this.cycleCounters.parsed}`,
          `Result  : REJECTED`,
          `Reason  : ${result.errors.join(', ')}`,
          '--------------------------------'
        ].join('\n')
      );
      return 'REJECTED';
    }
    this.cycleCounters.validated++;
    getLogger().diag(`Transaction validated: essential fields present`);
    this.cycleCounters.fingerprintsCreated++;

    if (result.status === 'DUPLICATE') {
      this.processedInCycle.add(result.fingerprint);
      this.cachedFingerprints.add(result.fingerprint);
      getLogger().diag(`SQLite-confirmed duplicate: ${result.fingerprint.slice(0, 12)}…`);
      this.cycleCounters.duplicates++;
      return 'DUPLICATE';
    }

    this.setState('BUFFERING');
    this.buffer.push(result.transaction);
    this.bufferFingerprints.add(result.fingerprint);
    this.processedInCycle.add(result.fingerprint);
    this.cachedFingerprints.add(result.fingerprint);
    this.cycleCounters.sqliteInserted++;
    this.cycleCounters.buffered++;
    this.exportStats.newTransactions++;
    
    getLogger().diag(`Buffered new transaction (buffer size: ${this.buffer.length})`);
    
    const batchSize = this.config?.monitoring.batchSize || 1000;
    if (!suppressBatchTrigger && this.buffer.length >= batchSize) {
      await this.exportBuffer('batch_threshold', correlation && (timing?.correlation ?? correlation));
    }
    return 'ACCEPTED';
  }
  
  private isDuplicate(fingerprint: string): boolean {
    return this.cachedFingerprints.has(fingerprint) || this.bufferFingerprints.has(fingerprint);
  }
  
  /**
   * Clear the volatile accepted-row tracker, then hand already-durable
   * pending work to the existing single recovery owner.
   */
  private async exportBuffer(trigger: ExportTrigger = 'batch_end', correlation?: ExportCorrelation): Promise<void> {
    if (this.buffer.length === 0) return;
    await this.drainDurablePending(trigger, correlation);
  }

  /** Signal the sole durable writer even when another worker cleared the volatile buffer. */
  private async drainDurablePending(trigger: ExportTrigger, correlation?: ExportCorrelation): Promise<void> {
    this.setState('EXPORTING');
    this.buffer = [];
    this.bufferFingerprints.clear();
    const result = await this.recoverPendingExports({}, trigger, correlation);
    this.cycleCounters.sheetsAppended += result.appended;
    this.cycleCounters.markedExported += result.reconciled;
    if (result.reconciled > 0) {
      this.exportStats.lastExportTime = new Date();
      this.exportStats.lastExportCount = result.reconciled;
    }
  }
  
  private async updateExportStats(measurement?: CycleMeasurement): Promise<void> {
    this.exportStats.pendingQueueCount = this.buffer.length;
    this.exportStats.retryQueueCount = await this.sqliteService.getPendingExportCount();
    if (measurement) observe(() => measurement.backlog(this.exportStats.retryQueueCount));
    this.exportStats.successfulExportsToday = await this.sqliteService.getTodayExportCount();
    this.exportStats.storedTransactions = await this.sqliteService.getStoredTransactionCount();
    this.exportStats.loadedFingerprints = this.cachedFingerprints.size;
    this.exportStats.sqliteConnected = this.sqliteService.isReady();
    this.exportStats.googleSheetsConnected = this.googleSheetsService.isConnected();
    this.exportStats.manualDateMode = this.config?.features.manualDateMode !== false;
    this.exportStats.initialSyncMode = this.config?.features.initialSyncMode === true;
    // Roll cycle counters into the running-today counters.
    this.exportStats.transactionsScanned = this.cycleCounters.parsed;
    this.exportStats.duplicatesSkipped = this.cycleCounters.duplicates;
    this.exportStats.rejectedTransactions = this.cycleCounters.rejected;
    // newTransactions is incremented per-buffer inside processTransaction.
    
    if (this.onStatsUpdate) {
      this.onStatsUpdate({ ...this.exportStats });
    }
  }
  
  getExportStats(): ExportStats { return { ...this.exportStats }; }
  getState(): MonitoringState { return this.state; }
  isMonitoring(): boolean { return this.isRunning; }

  /** Testable/manual lifecycle hook; all drain requests share one FIFO writer queue. */
  async recoverPendingExports(options: ExportDrainOptions = {}, trigger: ExportTrigger = 'manual',
    correlation?: ExportCorrelation): Promise<PendingRecoveryResult> {
    if (this.enforceDestination && !this.destination) throw new Error('A verified export destination is required');
    const destination = this.destination;
    const diagnostics = this.exportPerformance;
    const metric = diagnostics?.sink.attempt(() => diagnostics.enqueue(trigger, correlation ?? { run: this.performanceRun }));
    try {
      return await this.lifecycle.write(async admission => {
        const result = await this.exportWriterQueue.enqueue({
          force: options.force,
          ...(destination && { destination }),
          batchSize: options.batchSize ?? this.config?.monitoring.batchSize ?? 1000,
        }, metric, admission);
        if (result.remaining !== null) this.exportStats.retryQueueCount = result.remaining;
        if (result.reconciled > 0) this.resumeMarker = await this.sqliteService.getResumeMarker(...(destination ? [destination] : []));
        return result;
      });
    } catch (error) {
      if (!(error instanceof WriteAdmissionClosed)) throw error;
      if (metric) observe(() => metric.publish());
      return { pendingFound: 0, alreadyRemote: 0, appended: 0, reconciled: 0,
        remaining: null, skipped: 'STOPPED', failureClass: null };
    }
  }

  private setState(newState: MonitoringState, settled = false): void {
    if (this.lifecycle.hold) newState = 'HOLD';
    else if (!settled && this.lifecycle.stopping) newState = 'STOPPING';
    this.state = newState;
    if (this.onStateChange) observe(() => this.onStateChange?.(newState));
  }

  private sleep(ms: number): Promise<void> {
    const signal = this.lifecycle.signal;
    if (signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      signal?.addEventListener('abort', finish, { once: true });
    });
  }

  /** Keep operator diagnostics useful without copying arbitrary error payloads or URLs into logs. */
  private safeError(error: unknown): Error {
    return diagnosticError(error);
  }
}
