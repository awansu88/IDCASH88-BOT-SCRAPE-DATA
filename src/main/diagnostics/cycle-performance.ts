import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance, type IntervalHistogram } from 'node:perf_hooks';
import type { SourceMode } from '../../types/source-mode';
import type { ExportCorrelation } from './export-performance';
import type { ScanTerminationReason } from '../sources/source-adapter';
import { csvCell, observe, PerformanceCsvSink } from './page-performance';

const columns = [
  'schema_version', 'timestamp', 'record_id', 'record_type', 'run_id', 'cycle_id', 'profile_id',
  'worker_id', 'assignment_index', 'requested_source_mode', 'effective_source_mode', 'export_strategy', 'outcome',
  'cycle_total_ms', 'cycle_recovery_ms', 'source_selection_ms', 'profile_dispatch_ms', 'profile_active_ms',
  'worker_active_ms', 'worker_idle_ms', 'worker_between_assignments_ms', 'worker_wait_after_last_assignment_ms',
  'global_barrier_wait_ms', 'final_worker_to_barrier_ms', 'end_cycle_export_ms', 'statistics_ms',
  'poll_wait_ms', 'poll_configured_ms', 'enabled_profile_count', 'applied_profile_count', 'unavailable_profile_count',
  'worker_count', 'pages_processed', 'parsed_count', 'accepted_count', 'rejected_count', 'duplicate_count',
  'sheets_appended_count', 'marked_exported_count', 'pending_depth', 'transactions_per_second', 'pages_per_second',
  'cycle_start_appended_count', 'cycle_start_reconciled_count',
  'process_cpu_user_ms', 'process_cpu_system_ms', 'process_cpu_percent', 'rss_start_bytes', 'rss_end_bytes',
  'heap_used_start_bytes', 'heap_used_end_bytes', 'heap_total_end_bytes', 'external_memory_end_bytes',
  'event_loop_delay_mean_ms', 'event_loop_delay_p95_ms', 'event_loop_delay_max_ms',
  'event_loop_delay_sample_count', 'event_loop_utilization',
  'page_diagnostics_queued', 'page_diagnostics_inflight', 'page_diagnostics_dropped',
  'page_diagnostics_uncertain', 'page_diagnostics_suppressed',
  'export_diagnostics_queued', 'export_diagnostics_inflight', 'export_diagnostics_dropped',
  'export_diagnostics_uncertain', 'export_diagnostics_suppressed',
] as const;

type Column = typeof columns[number];
type Values = Partial<Record<Column, string | number | null>>;
type Type = 'CYCLE' | 'PROFILE' | 'WORKER' | 'POLL';
type Outcome = ScanTerminationReason | 'COMPLETE' | 'EMPTY' | 'UNAVAILABLE' | 'PROFILE_ERROR' | 'ERROR' | 'INTERVAL' | 'BACKOFF';
const termination = new Set<unknown>([
  'END_OF_PAGINATION', 'MAX_SCAN_REACHED', 'FULL_DUPLICATE_PAGE', 'STOP_REQUESTED',
  'NAVIGATION_FAILURE', 'BROWSER_FAILURE', 'HTTP_FAILURE', 'SESSION_EXPIRED', 'UNSAFE_RESPONSE',
]);
export function cycleFailure(error: unknown): Outcome {
  const reason = (error as { terminationReason?: unknown } | null)?.terminationReason;
  if (termination.has(reason)) return reason as ScanTerminationReason;
  return 'ERROR';
}

interface CycleCounters {
  parsed: number;
  sqliteInserted: number;
  rejected: number;
  duplicates: number;
  sheetsAppended: number;
  markedExported: number;
}
type Accounting = PerformanceCsvSink['accounting'];
type Span = 'cycle_recovery_ms' | 'source_selection_ms' | 'end_cycle_export_ms' | 'statistics_ms' | 'global_barrier_wait_ms';
const delayResolutionMs = 10;

export function elapsed(start: number | undefined, end = performance.now()): number | null {
  return start !== undefined && Number.isFinite(end - start) && end >= start ? end - start : null;
}

export function rate(count: number | null, duration: number | null): number | null {
  return count !== null && duration !== null && duration > 0 ? count * 1000 / duration : null;
}

export function delayValues(histogram: Pick<IntervalHistogram, 'count' | 'mean' | 'max' | 'percentile'>): Values {
  const count = histogram.count;
  if (!Number.isSafeInteger(count) || count < 0) return {};
  if (count < 2) return { event_loop_delay_sample_count: count };
  return {
    event_loop_delay_sample_count: count,
    event_loop_delay_mean_ms: histogram.mean / 1e6,
    event_loop_delay_p95_ms: histogram.percentile(95) / 1e6,
    event_loop_delay_max_ms: histogram.max / 1e6,
  };
}

export function cpuValues(cpu: NodeJS.CpuUsage, duration: number | null): Values {
  const user = cpu.user / 1000;
  const system = cpu.system / 1000;
  return { process_cpu_user_ms: user, process_cpu_system_ms: system,
    process_cpu_percent: duration !== null && duration > 0 ? (user + system) * 100 / duration : null };
}

type DelayHistogram = Pick<IntervalHistogram, 'enable' | 'disable' | 'reset' | 'count' | 'mean' | 'max' | 'percentile'>;

/** One delay histogram per service, with exclusive ownership and bounded cleanup. */
export class CycleSystemProbe {
  private histogram?: DelayHistogram;
  private active?: object;
  private mayBeEnabled = false;
  private quarantined = false;
  private closed = false;

  constructor(private readonly createHistogram: () => DelayHistogram =
    () => monitorEventLoopDelay({ resolution: delayResolutionMs })) {}

  begin(): (duration: number | null) => Values {
    const memory = observe(() => process.memoryUsage());
    const cpu = observe(() => process.cpuUsage());
    const loop = observe(() => performance.eventLoopUtilization());
    const token = {};
    if (!this.closed && !this.active && !this.quarantined) {
      try {
        this.histogram ??= this.createHistogram();
        this.histogram.reset();
        // An injected enable may activate the monitor and then throw.
        this.mayBeEnabled = true;
        this.histogram.enable();
        this.active = token;
      } catch {
        if (this.histogram) this.disableHistogram();
      }
    }
    return duration => {
      const delay = this.active === token ? this.release() : undefined;
      const end = observe(() => process.memoryUsage());
      const spent = cpu && observe(() => process.cpuUsage(cpu));
      const utilization = loop && observe(() => performance.eventLoopUtilization(loop).utilization);
      return {
        ...delay, ...(spent && cpuValues(spent, duration)),
        rss_start_bytes: memory?.rss, rss_end_bytes: end?.rss,
        heap_used_start_bytes: memory?.heapUsed, heap_used_end_bytes: end?.heapUsed,
        heap_total_end_bytes: end?.heapTotal, external_memory_end_bytes: end?.external,
        event_loop_utilization: utilization,
      };
    };
  }

  private release(): Values | undefined {
    const histogram = this.histogram;
    const delay = histogram && observe(() => delayValues(histogram));
    return this.disableHistogram() ? delay : undefined;
  }

  private disableHistogram(): boolean {
    try {
      this.histogram?.disable();
      this.mayBeEnabled = false;
      return true;
    } catch {
      this.quarantined = true;
      return false;
    } finally {
      this.active = undefined;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    // A failed observation cleanup gets one final attempt at close.
    if (this.mayBeEnabled) this.disableHistogram();
  }
}

export interface ProfileObservation {
  start: number;
  timestamp: string;
  index: number;
  id?: string;
  pages?: number;
  outcome?: Outcome;
}
interface WorkerObservation {
  id: string;
  timestamp: string;
  active: number;
  gap: number;
  previous?: number;
  ended?: number;
}

export class CycleMeasurement {
  private readonly start = performance.now();
  private readonly timestamp = new Date().toISOString();
  private readonly collectSystem?: (duration: number | null) => Values;
  private readonly spans: Values = {};
  private modes: Values = {};
  private workers: WorkerObservation[] = [];
  private dispatch?: number;
  private enabled?: number;
  private applied = 0;
  private unavailable = 0;
  private errors = 0;
  private pages = 0;
  private incompletePages = false;
  private depth?: number;
  private recovery: Values = {};

  constructor(private readonly service: CyclePerformance, readonly run: string | undefined, readonly id: string) {
    this.collectSystem = observe(() => service.system.begin());
  }

  selected(requested: SourceMode, effective: 'FAST' | 'LEGACY', strategy: 'PER_PAGE' | 'BATCHED'): void {
    this.modes = { requested_source_mode: requested, effective_source_mode: effective, export_strategy: strategy };
  }

  span(field: Span, start?: number): void { this.spans[field] = elapsed(start); }

  recovered(appended: number, reconciled: number, depth: number | null): void {
    this.recovery = { cycle_start_appended_count: appended, cycle_start_reconciled_count: reconciled };
    if (depth !== null) this.depth = depth;
  }

  backlog(depth: number): void { this.depth = depth; }
  profiles(count: number): void { this.enabled = count; }
  dispatchWorkers(start: number): void { this.dispatch = start; }

  worker(): WorkerObservation {
    const worker = { id: this.service.id(), timestamp: new Date().toISOString(), active: 0, gap: 0 };
    this.workers.push(worker);
    return worker;
  }

  startProfile(worker: WorkerObservation, index: number, id?: string): ProfileObservation {
    const start = performance.now();
    if (worker.previous !== undefined) worker.gap += start - worker.previous;
    return { start, timestamp: new Date().toISOString(), index, id };
  }

  finishProfile(worker: WorkerObservation | undefined, profile: ProfileObservation | undefined,
    outcome: 'COMPLETE' | 'UNAVAILABLE' | 'ERROR'): void {
    if (outcome === 'COMPLETE') this.applied++;
    else if (outcome === 'UNAVAILABLE') this.unavailable++;
    else this.errors++;
    if (profile?.pages !== undefined) this.pages += profile.pages;
    else if (outcome !== 'UNAVAILABLE') this.incompletePages = true;
    if (!worker || !profile) return;
    const end = performance.now();
    const duration = elapsed(profile.start, end);
    worker.active += duration ?? 0;
    worker.previous = end;
    this.emit('PROFILE', profile.timestamp, {
      worker_id: worker.id, profile_id: profile.id, assignment_index: profile.index + 1,
      profile_dispatch_ms: elapsed(this.dispatch, profile.start), profile_active_ms: duration,
      pages_processed: profile.pages, outcome: profile.outcome ?? outcome,
    });
  }

  finishWorker(worker?: WorkerObservation): void {
    if (worker) worker.ended = performance.now();
  }

  barrier(start?: number): void {
    const end = performance.now();
    this.spans.global_barrier_wait_ms = elapsed(start, end);
    let finalWorker: number | undefined;
    const complete = this.workers.every(worker => worker.ended !== undefined);
    for (const worker of this.workers) {
      if (worker.ended === undefined) {
        this.incompletePages = true;
        continue;
      }
      finalWorker = Math.max(finalWorker ?? worker.ended, worker.ended);
      this.emit('WORKER', worker.timestamp, {
        worker_id: worker.id, outcome: 'COMPLETE', worker_active_ms: worker.active,
        worker_between_assignments_ms: worker.gap,
        worker_wait_after_last_assignment_ms: elapsed(worker.ended, end),
      });
    }
    this.spans.final_worker_to_barrier_ms = complete ? elapsed(finalWorker, end) : null;
  }

  finish(outcome: Outcome, counters: CycleCounters | undefined,
    page: Accounting | undefined, exports: Accounting | undefined): void {
    const duration = elapsed(this.start);
    const system = this.collectSystem && observe(() => this.collectSystem!(duration));
    const pages = this.enabled === undefined || this.incompletePages ? null : this.pages;
    this.emit('CYCLE', this.timestamp, {
      ...this.spans, ...system, ...this.recovery, cycle_total_ms: duration,
      outcome: outcome === 'COMPLETE' && this.errors ? 'PROFILE_ERROR' : outcome,
      enabled_profile_count: this.enabled,
      applied_profile_count: this.enabled === undefined ? undefined : this.applied,
      unavailable_profile_count: this.enabled === undefined ? undefined : this.unavailable,
      worker_count: this.enabled === undefined ? undefined : this.workers.length,
      pages_processed: pages, parsed_count: counters?.parsed, accepted_count: counters?.sqliteInserted,
      rejected_count: counters?.rejected, duplicate_count: counters?.duplicates,
      sheets_appended_count: counters?.sheetsAppended, marked_exported_count: counters?.markedExported,
      pending_depth: this.depth, transactions_per_second: rate(counters?.sqliteInserted ?? null, duration),
      pages_per_second: rate(pages, duration),
      page_diagnostics_queued: page?.queued, page_diagnostics_inflight: page?.inFlight,
      page_diagnostics_dropped: page?.dropped, page_diagnostics_uncertain: page?.uncertain,
      page_diagnostics_suppressed: page?.suppressed,
      export_diagnostics_queued: exports?.queued, export_diagnostics_inflight: exports?.inFlight,
      export_diagnostics_dropped: exports?.dropped, export_diagnostics_uncertain: exports?.uncertain,
      export_diagnostics_suppressed: exports?.suppressed,
    });
  }

  poll(start: number, timestamp: string, configured: number, outcome: 'INTERVAL' | 'BACKOFF'): void {
    this.emit('POLL', timestamp, { outcome, poll_wait_ms: elapsed(start), poll_configured_ms: configured });
  }

  private emit(type: Type, timestamp: string, fields: Values): void {
    const record = this.service.sink.attempt((): Values => ({
      ...this.modes, ...fields, schema_version: 1, timestamp,
      record_id: this.service.id(), record_type: type, run_id: this.run, cycle_id: this.id,
    }));
    if (!record) return;
    this.service.sink.submit({ serialize: () => columns.map(field => {
      const value = record[field];
      return csvCell(typeof value === 'number' ? (Number.isFinite(value) ? Number(value.toFixed(3)) : null) : value ?? null);
    }).join(',') + '\n' });
  }
}

export class CyclePerformance {
  constructor(readonly sink: PerformanceCsvSink, readonly system = new CycleSystemProbe()) {}
  id(): string { return randomUUID(); }
  begin(correlation: ExportCorrelation): CycleMeasurement {
    return new CycleMeasurement(this, correlation.run, correlation.cycle ?? this.id());
  }
  close(): void {
    try { this.system.close(); } finally { this.sink.discard(); }
  }
}

export function cycleClock(enabled: unknown): number | undefined {
  return enabled ? observe(() => performance.now()) : undefined;
}

export function createCyclePerformance(setting: string | undefined, directory: string,
  warn: (message: string) => void): CyclePerformance | undefined {
  return setting === '1' ? observe(() => new CyclePerformance(new PerformanceCsvSink(directory, warn,
    'performance-cycles', columns.join(',') + '\n', 'Cycle performance diagnostics skipped records or could not confirm writes.'))) : undefined;
}
