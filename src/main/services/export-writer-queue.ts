import type { ExportDestination } from './export-destination';
import { WriteAdmissionClosed, type WriteAdmission } from './monitoring-lifecycle';
import { activeExport, type ExportMeasurement } from '../diagnostics/export-performance';
import { observe } from '../diagnostics/page-performance';
import { PendingExportRecovery, PendingRecoveryResult } from './pending-export-recovery';

export interface ExportDrainOptions {
  force?: boolean;
  batchSize?: number;
  destination?: ExportDestination;
}

/**
 * Serializes signals to drain SQLite's durable pending-export queue.
 *
 * This queue deliberately owns no transaction data. Every signal gets its own
 * recovery invocation and result, in FIFO order. Rejections are propagated to
 * their caller while the internal tail is repaired for the next signal.
 */
export class ExportWriterQueue {
  private tail: Promise<void> = Promise.resolve();

  constructor(private pendingExportRecovery: PendingExportRecovery) {}

  enqueue(options: ExportDrainOptions = {}, metric?: ExportMeasurement, admission?: WriteAdmission): Promise<PendingRecoveryResult> {
    const recoveryOptions = { ...options, ...(admission && { admission }) };
    const request = this.tail.then(() => {
      try { admission?.check(); } catch (error) {
        if (!(error instanceof WriteAdmissionClosed)) throw error;
        return { pendingFound: 0, alreadyRemote: 0, appended: 0, reconciled: 0,
          remaining: null, skipped: 'STOPPED' as const, failureClass: null };
      }
      if (!metric) return this.pendingExportRecovery.recover(recoveryOptions);
      observe(() => metric.begin());
      return activeExport.run(metric, () => this.pendingExportRecovery.recover(recoveryOptions));
    });
    this.tail = request.then(
      result => { if (metric) observe(() => metric.publish(result)); },
      () => { if (metric) observe(() => metric.publish()); },
    );
    return request;
  }
}
