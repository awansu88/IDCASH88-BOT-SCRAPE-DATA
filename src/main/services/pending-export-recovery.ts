import { DurableExportHold } from './durable-export-store';
import { DestinationAdmissionError, type ExportDestination } from './export-destination';
import { WriteAdmissionClosed, type WriteAdmission } from './monitoring-lifecycle';
import { activeExport, endExportSpan, exportSpan } from '../diagnostics/export-performance';
import { observe } from '../diagnostics/page-performance';
import { GoogleSheetsService } from './google-sheets-service';
import { SQLiteService } from './sqlite-service';
import { getLogger } from './logger-service';

export type RecoveryFailureClass =
  | 'SHEETS_APPEND'
  | 'LOCAL_FINALIZATION';

export interface PendingRecoveryResult {
  pendingFound: number;
  alreadyRemote: number;
  appended: number;
  reconciled: number;
  remaining: number | null;
  skipped: 'RUNNING' | 'SHEETS_UNAVAILABLE' | 'BACKOFF' | 'STOPPED' | null;
  failureClass: RecoveryFailureClass | null;
}

/**
 * The sole owner of durable export retries. SQLite `pending` rows are read in
 * their database-defined process_date order; browser fingerprint caches and
 * scrape duplicate detection are deliberately not consulted.
 */
export class PendingExportRecovery {
  private inFlight: Promise<PendingRecoveryResult> | null = null;
  private consecutiveFailures = 0;
  private nextAttemptAt = 0;

  constructor(
    private sqliteService: SQLiteService,
    private googleSheetsService: GoogleSheetsService,
    private shouldStop: () => boolean = () => false,
    private now: () => number = Date.now,
  ) {}

  recover(options: { force?: boolean; batchSize?: number; admission?: WriteAdmission; destination?: ExportDestination } = {}): Promise<PendingRecoveryResult> {
    if (this.inFlight) {
      getLogger().info('[PENDING RECOVERY] skipped: recovery already running');
      return Promise.resolve(this.emptyResult('RUNNING'));
    }
    if (!options.force && this.now() < this.nextAttemptAt) {
      return this.pendingCountResult('BACKOFF');
    }

    const operation = this.drain(Math.max(1, options.batchSize || 1000), options.admission, options.destination);
    this.inFlight = operation;
    operation.finally(() => {
      if (this.inFlight === operation) this.inFlight = null;
    }).catch(() => undefined);
    return operation;
  }

  private async drain(batchSize: number, admission?: WriteAdmission, destination?: ExportDestination): Promise<PendingRecoveryResult> {
    if (this.sqliteService.usesDurableExport?.()) {
      if (!destination) throw new DurableExportHold();
      return this.googleSheetsService.withExportContext(destination,
        () => this.drainDurably(batchSize, admission, destination));
    }
    const startedAt = this.now();
    const logger = getLogger();
    if (this.shouldStop()) return this.pendingCountResult('STOPPED');
    if (!this.googleSheetsService.isConnected()) {
      logger.info('[PENDING RECOVERY] deferred: Google Sheets unavailable');
      return this.pendingCountResult('SHEETS_UNAVAILABLE');
    }
    if (destination) {
      await this.googleSheetsService.verifyDestination(destination);
      if (this.shouldStop()) return this.pendingCountResult('STOPPED');
    }
    const metric = activeExport.getStore();
    const pendingStarted = exportSpan(metric);
    let pending: Awaited<ReturnType<SQLiteService['getPendingExports']>>;
    try {
      pending = await (destination ? this.sqliteService.getPendingExports(destination) : this.sqliteService.getPendingExports());
    } finally {
      endExportSpan(metric, 'pending', pendingStarted);
    }
    if (metric) observe(() => { metric.pendingDepth = metric.selected = pending.length; });
    if (this.shouldStop()) return this.resultWithPending('STOPPED', pending.length);

    const result: PendingRecoveryResult = {
      pendingFound: pending.length, alreadyRemote: 0, appended: 0,
      reconciled: 0, remaining: pending.length, skipped: null, failureClass: null,
    };
    if (pending.length === 0) {
      this.resetBackoff();
      return result;
    }

    logger.info(`[PENDING RECOVERY] pending rows found=${pending.length}, batchSize=${batchSize}`);
    let remoteKeyIds: Set<string>;
    let latestRemoteKeyId: string | null;
    try {
      const remoteState = await this.googleSheetsService.getExportedKeyIdState(destination);
      remoteKeyIds = remoteState.keyIds;
      latestRemoteKeyId = remoteState.latestKeyId;
    } catch {
      result.failureClass = 'SHEETS_APPEND';
      this.scheduleBackoff();
      logger.warn('[PENDING RECOVERY] failure=SHEETS_APPEND stage=reconciliation-read');
      return result;
    }

    for (let offset = 0; offset < pending.length; offset += batchSize) {
      if (this.shouldStop()) {
        result.skipped = 'STOPPED';
        break;
      }
      const batch = pending.slice(offset, offset + batchSize);
      const alreadyRemote = batch.filter(t => remoteKeyIds.has(this.keyId(t.transactionFingerprint)));
      const missing = batch.filter(t => !remoteKeyIds.has(this.keyId(t.transactionFingerprint)));
      result.alreadyRemote += alreadyRemote.length;

      try {
        if (alreadyRemote.length > 0) {
          const finalizeStarted = exportSpan(metric);
          try {
            await this.sqliteService.updateExportStatus(
              alreadyRemote.map(t => t.transactionFingerprint), 'exported', ...(destination ? [destination] as const : [] as const)
            );
          } finally { endExportSpan(metric, 'finalize', finalizeStarted); }
          result.reconciled += alreadyRemote.length;
          // The last non-empty Sheet row is authoritative. Never infer a
          // latest marker from process_date ordering of pending SQLite rows.
          if (latestRemoteKeyId) {
            const markerStarted = exportSpan(metric);
            try { await this.sqliteService.saveResumeMarker(latestRemoteKeyId, ... (destination ? [destination] : [])); }
            finally { endExportSpan(metric, 'marker', markerStarted); }
          }
        }
      } catch {
        result.failureClass = 'LOCAL_FINALIZATION';
        this.scheduleBackoff();
        admission?.unresolved('REMOTE_MATCH_FINALIZATION');
        logger.error('[PENDING RECOVERY] failure=LOCAL_FINALIZATION stage=remote-reconciliation');
        break;
      }

      if (missing.length === 0) continue;
      if (this.shouldStop()) {
        result.skipped = 'STOPPED';
        break;
      }
      try {
        await this.googleSheetsService.appendTransactions(missing, admission, destination);
        result.appended += missing.length;
        for (const transaction of missing) {
          remoteKeyIds.add(this.keyId(transaction.transactionFingerprint));
        }
        // The initial Sheet snapshot is stale after this successful append.
        // Keep its row-order marker state current so a later already-remote
        // batch cannot regress the marker to the pre-append latest KEY_ID.
        latestRemoteKeyId = this.keyId(missing[missing.length - 1].transactionFingerprint);
      } catch (error) {
        if (error instanceof DestinationAdmissionError) throw error;
        if (error instanceof WriteAdmissionClosed) {
          result.skipped = 'STOPPED';
          break;
        }
        result.failureClass = 'SHEETS_APPEND';
        this.scheduleBackoff();
        logger.warn('[PENDING RECOVERY] failure=SHEETS_APPEND stage=batch-write');
        break;
      }

      let finalizationStage: 'EXPORT_STATUS' | 'RESUME_MARKER' = 'EXPORT_STATUS';
      try {
        const finalizeStarted = exportSpan(metric);
        try {
          await this.sqliteService.updateExportStatus(
            missing.map(t => t.transactionFingerprint), 'exported', ...(destination ? [destination] as const : [] as const)
          );
        } finally { endExportSpan(metric, 'finalize', finalizeStarted); }
        result.reconciled += missing.length;
        finalizationStage = 'RESUME_MARKER';
        const marker = this.keyId(missing[missing.length - 1].transactionFingerprint);
        const markerStarted = exportSpan(metric);
        try { await this.sqliteService.saveResumeMarker(marker, ...(destination ? [destination] : [])); }
        finally { endExportSpan(metric, 'marker', markerStarted); }
      } catch {
        result.failureClass = 'LOCAL_FINALIZATION';
        this.scheduleBackoff();
        admission?.unresolved(finalizationStage);
        logger.error('[PENDING RECOVERY] failure=LOCAL_FINALIZATION stage=post-append');
        break;
      }
    }

    const countStarted = exportSpan(metric);
    try { result.remaining = await this.sqliteService.getPendingExportCount(); }
    finally { endExportSpan(metric, 'pending', countStarted); }
    if (!result.failureClass && result.skipped !== 'STOPPED') this.resetBackoff();
    logger.info(
      `[PENDING RECOVERY] complete found=${result.pendingFound}, alreadyRemote=${result.alreadyRemote}, ` +
      `appended=${result.appended}, reconciled=${result.reconciled}, remaining=${result.remaining}, ` +
      `durationMs=${this.now() - startedAt}`
    );
    return result;
  }

  private async drainDurably(batchSize: number, admission: WriteAdmission | undefined,
    destination: ExportDestination): Promise<PendingRecoveryResult> {
    if (!admission) throw new DurableExportHold();
    if (this.shouldStop()) return this.pendingCountResult('STOPPED');
    if (!this.googleSheetsService.isConnected()) return this.pendingCountResult('SHEETS_UNAVAILABLE');
    const store = this.sqliteService.durableExport();
    const metric = activeExport.getStore();
    let result: PendingRecoveryResult = this.emptyResult(null);
    let unresolvedRecovery = false;
    let localFinalization = false;
    try {
      admission.check();
      this.sqliteService.assertHistoricalExportClear();
      const pendingStarted = exportSpan(metric);
      const pending = await this.sqliteService.getPendingExports(destination)
        .finally(() => endExportSpan(metric, 'pending', pendingStarted));
      result = this.resultWithPending(null, pending.length);
      result.pendingFound = pending.length;
      if (metric) observe(() => { metric.pendingDepth = metric.selected = pending.length; });
      const active = store.active(destination);
      const recovered = new Set<string>();
      if (active?.state === 'PREPARED') {
        admission.check();
        store.transition(active.id, 'NOT_SENT');
      } else if (active) {
        unresolvedRecovery = true;
        if (active.state === 'UNRESOLVED') {
          store.assertUnambiguousKeys(active.rows);
          await this.googleSheetsService.confirmDurableExport(destination, active);
          store.acknowledge(active.id);
        }
        localFinalization = true;
        const finalizeStarted = exportSpan(metric);
        try { store.finalize(active.id, destination); }
        finally { endExportSpan(metric, 'finalize', finalizeStarted); }
        localFinalization = false;
        unresolvedRecovery = false;
        active.rows.forEach(row => recovered.add(row.fingerprint));
        result.alreadyRemote = result.reconciled = active.rows.length;
      }
      const remaining = pending.filter(row => !recovered.has(row.transactionFingerprint));
      for (let offset = 0; offset < remaining.length; offset += batchSize) {
        admission.check();
        const batch = remaining.slice(offset, offset + batchSize);
        const payloadStarted = exportSpan(metric);
        const payload = store.payloads(batch, destination).map(row => row.payload);
        endExportSpan(metric, 'payload', payloadStarted);
        const startRow = await this.googleSheetsService.locateDurableExport(destination, payload);
        admission.check();
        const intent = store.prepare(destination, startRow, batch);
        let admitted = false;
        try {
          await this.googleSheetsService.sendDurableExport(destination, intent, () => {
            admission.check();
            store.transition(intent.id, 'UNRESOLVED');
            admitted = true;
          });
        } catch (error) {
          if (!admitted) store.transition(intent.id, 'NOT_SENT');
          if (admitted) throw new DurableExportHold();
          throw error;
        }
        result.appended += batch.length;
        const finalizeStarted = exportSpan(metric);
        localFinalization = true;
        try {
          store.acknowledge(intent.id);
          store.finalize(intent.id, destination);
        }
        catch { throw new DurableExportHold(); }
        finally { endExportSpan(metric, 'finalize', finalizeStarted); }
        localFinalization = false;
        result.reconciled += batch.length;
      }
      this.resetBackoff();
    } catch (error) {
      if (error instanceof WriteAdmissionClosed) result.skipped = 'STOPPED';
      else {
        if (error instanceof DurableExportHold || error instanceof DestinationAdmissionError || unresolvedRecovery) admission.unresolved();
        result.failureClass = localFinalization ? 'LOCAL_FINALIZATION' : 'SHEETS_APPEND';
        this.scheduleBackoff();
      }
    }
    const countStarted = exportSpan(metric);
    try { result.remaining = await this.sqliteService.getPendingExportCount(); }
    finally { endExportSpan(metric, 'pending', countStarted); }
    if (metric && metric.pendingDepth === null) observe(() => { metric.pendingDepth = result.remaining; });
    return result;
  }

  private keyId(fingerprint: string): string {
    // Frozen production identity: first eight uppercase SHA-1 characters.
    return fingerprint.substring(0, 8).toUpperCase();
  }

  private scheduleBackoff(): void {
    this.consecutiveFailures++;
    const delay = Math.min(60_000, 5_000 * (2 ** (this.consecutiveFailures - 1)));
    this.nextAttemptAt = this.now() + delay;
  }

  private resetBackoff(): void {
    this.consecutiveFailures = 0;
    this.nextAttemptAt = 0;
  }

  private async pendingCountResult(skipped: PendingRecoveryResult['skipped']): Promise<PendingRecoveryResult> {
    const metric = activeExport.getStore();
    const pendingStarted = exportSpan(metric);
    try {
      const count = await this.sqliteService.getPendingExportCount();
      if (metric) observe(() => { metric.pendingDepth = count; });
      return this.resultWithPending(skipped, count);
    } finally { endExportSpan(metric, 'pending', pendingStarted); }
  }

  private resultWithPending(
    skipped: PendingRecoveryResult['skipped'],
    remaining: number,
  ): PendingRecoveryResult {
    return {
      pendingFound: 0, alreadyRemote: 0, appended: 0, reconciled: 0,
      remaining, skipped, failureClass: null,
    };
  }

  private emptyResult(skipped: PendingRecoveryResult['skipped']): PendingRecoveryResult {
    return {
      pendingFound: 0, alreadyRemote: 0, appended: 0, reconciled: 0,
      remaining: null, skipped, failureClass: null,
    };
  }
}
