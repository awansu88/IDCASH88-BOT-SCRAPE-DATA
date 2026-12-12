import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { PendingRecoveryResult } from '../services/pending-export-recovery';
import { csvCell, observe, PerformanceCsvSink } from './page-performance';

const columns = [
  'schema_version', 'timestamp', 'run_id', 'cycle_id', 'profile_id', 'page_id', 'export_id',
  'destination_id', 'trigger', 'operation_type', 'queue_wait_ms', 'pending_depth', 'pending_read_ms',
  'recovery_total_ms', 'key_id_read_ms', 'insertion_read_ms', 'validation_ms', 'payload_prepare_ms',
  'sheets_write_ms', 'local_finalize_ms', 'resume_marker_ms', 'export_total_ms', 'logical_api_operations',
  'logical_read_operations', 'logical_write_operations', 'failed_api_operations', 'key_id_operations',
  'insertion_operations', 'validation_operations', 'header_operations', 'key_id_returned_cells',
  'insertion_returned_cells', 'validation_returned_cells', 'other_returned_cells', 'total_returned_cells',
  'attempted_write_cells', 'pending_selected_count', 'already_remote_count', 'reconciled_count', 'attempted_export_count',
  'confirmed_export_count', 'outcome',
];

export type ExportTrigger = 'startup' | 'cycle' | 'per_page' | 'batch_threshold' | 'batch_end' | 'manual';
export type ExportCorrelation = { run?: string; cycle?: string; profile?: string; page?: string };
type Span = 'pending' | 'key' | 'insertion' | 'payload' | 'write' | 'finalize' | 'marker' | 'validation';
type Read = 'key' | 'insertion';
export const activeExport = new AsyncLocalStorage<ExportMeasurement>();

function cells(values: unknown): number {
  if (!Array.isArray(values)) return 0;
  let count = 0;
  for (const row of values) if (Array.isArray(row)) count += row.length;
  return count;
}

export class ExportMeasurement {
  private readonly queuedAt = performance.now();
  private readonly timestamp = new Date().toISOString();
  private began?: number;
  private readonly spans: Partial<Record<Span, number>> = {};
  private readonly counts = { key: 0, insertion: 0, validation: 0, write: 0, failed: 0 };
  private readonly returned: Partial<Record<Read, number>> = {};
  private failedReads = 0;
  private destination?: string;
  private mixed = false;
  private attemptedRows = 0;
  private attemptedCells = 0;
  pendingDepth: number | null = null;
  selected: number | null = null;

  constructor(private readonly id: string, private readonly trigger: ExportTrigger,
    private readonly correlation: ExportCorrelation, private readonly sink: PerformanceCsvSink) {}

  begin(): void { this.began = performance.now(); }

  end(span: Span, started: number): void {
    this.spans[span] = (this.spans[span] ?? 0) + (performance.now() - started);
  }

  invoke(kind: Read | 'write' | 'validation', destination: string, rows?: unknown[][]): void {
    this.counts[kind]++;
    this.mixed ||= this.destination !== undefined && this.destination !== destination;
    this.destination = destination;
    if (rows) {
      this.attemptedRows += rows.length;
      this.attemptedCells += cells(rows);
    }
  }

  read(kind: Read, values: unknown): void {
    this.returned[kind] = (this.returned[kind] ?? 0) + cells(values);
  }

  failed(kind: Read | 'write' | 'validation'): void {
    this.counts.failed++;
    if (kind === 'key' || kind === 'insertion') this.failedReads++;
  }

  publish(result?: PendingRecoveryResult): void {
    const record = this.sink.attempt(() => this.record(result));
    if (record) this.sink.submit(record);
  }

  private record(result?: PendingRecoveryResult): { serialize(): string } {
    const ended = performance.now();
    const ms = (value?: number) => value === undefined ? null : Number(value.toFixed(3));
    const reads = this.counts.key + this.counts.insertion + this.counts.validation;
    const { run, cycle, profile, page } = this.correlation;
    const outcome = result
      ? result.failureClass ?? result.skipped ?? (result.pendingFound === 0 ? 'EMPTY' : 'COMPLETE')
      : 'ERROR';
    const values = [
      1, this.timestamp, run ?? null, cycle ?? null, profile ?? null, page ?? null,
      this.id, this.mixed ? null : this.destination ?? null, this.trigger,
      this.trigger === 'per_page' || this.trigger.startsWith('batch_') ? 'export' : 'recovery',
      ms(this.began === undefined ? undefined : this.began - this.queuedAt),
      this.pendingDepth, ms(this.spans.pending),
      ms(this.began === undefined ? undefined : ended - this.began),
      ms(this.spans.key), ms(this.spans.insertion), ms(this.spans.validation), ms(this.spans.payload),
      ms(this.spans.write), ms(this.spans.finalize), ms(this.spans.marker), ms(ended - this.queuedAt),
      reads + this.counts.write, reads, this.counts.write, this.counts.failed,
      this.counts.key, this.counts.insertion, this.counts.validation, 0,
      this.returned.key ?? null, this.returned.insertion ?? null, null, null,
      this.failedReads ? null : (this.returned.key ?? 0) + (this.returned.insertion ?? 0),
      this.attemptedCells, this.selected, result?.alreadyRemote ?? null, result?.reconciled ?? null, this.attemptedRows, result?.appended ?? null,
      outcome,
    ];
    return { serialize: () => values.map(csvCell).join(',') + '\n' };
  }
}

export function exportSpan(metric?: ExportMeasurement): number | undefined {
  return metric && observe(() => performance.now());
}

export function endExportSpan(metric: ExportMeasurement | undefined, span: Span, start: number | undefined): void {
  if (metric && start !== undefined) observe(() => metric.end(span, start));
}

export class ExportPerformance {
  constructor(readonly sink: PerformanceCsvSink) {}

  id(): string { return randomUUID(); }

  enqueue(trigger: ExportTrigger, correlation: ExportCorrelation): ExportMeasurement {
    return new ExportMeasurement(this.id(), trigger, correlation, this.sink);
  }
}

export function createExportPerformance(setting: string | undefined, directory: string,
  warn: (message: string) => void): ExportPerformance | undefined {
  return setting === '1' ? observe(() => new ExportPerformance(new PerformanceCsvSink(directory, warn,
    'performance-export', columns.join(',') + '\n', 'Export performance diagnostics skipped records or could not confirm writes.'))) : undefined;
}
