import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { ScanTerminationReason } from '../sources/source-adapter';

const columns = [
  'schema_version', 'timestamp', 'run_id', 'cycle_id', 'profile_id', 'page_id', 'page_number',
  'source_mode', 'http_elapsed_ms', 'body_read_ms', 'parse_ms', 'fingerprint_ms',
  'sqlite_ingest_ms', 'callback_ms', 'page_total_ms', 'accepted_count', 'rejected_count',
  'duplicate_count', 'scan_duplicate_count', 'outcome',
] as const;
const header = columns.join(',') + '\n';
const queueLimit = 256;
const flushIntervalMs = 250;
const maxFileBytes = 1024 * 1024;
const rotatedFiles = 2;

export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  const text = typeof value === 'number' ? String(value) : value;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

type Span = 'http' | 'body' | 'parse' | 'fingerprint' | 'sqlite' | 'callback';
type Outcome = ScanTerminationReason | 'CONTINUE' | 'ERROR';
type IngestOutcome = 'ACCEPTED' | 'REJECTED' | 'DUPLICATE';
type Mode = 'FAST' | 'LEGACY';
type Correlation = { run: string; cycle: string; profile: string; page: string };

export class PageMeasurement {
  private readonly started = performance.now();
  private readonly timestamp = new Date().toISOString();
  private readonly durations: Partial<Record<Span, number>> = {};
  private total: number | null = null;
  private outcome: Outcome = 'ERROR';
  private parserRejected: number | null = null;
  private scanDuplicates: number | null = null;
  private accepted: number | null = null;
  private ingestRejected = 0;
  private ingestDuplicates: number | null = null;

  constructor(private readonly ids: Correlation, private readonly mode: Mode,
    private readonly number: number) {}

  get correlation(): Readonly<Correlation> { return this.ids; }

  start(): number {
    return performance.now();
  }

  end(span: Span, start: number): void {
    const duration = performance.now() - start;
    if (Number.isFinite(duration) && duration >= 0) {
      this.durations[span] = (this.durations[span] ?? 0) + duration;
    }
  }

  trusted(rejected: number, duplicates: number | null, empty: boolean): void {
    this.parserRejected = rejected;
    this.scanDuplicates = duplicates;
    if (empty) this.accepted = this.ingestDuplicates = 0;
  }

  ingest(outcome: IngestOutcome): void {
    this.accepted = (this.accepted ?? 0) + Number(outcome === 'ACCEPTED');
    this.ingestRejected += Number(outcome === 'REJECTED');
    this.ingestDuplicates = (this.ingestDuplicates ?? 0) + Number(outcome === 'DUPLICATE');
  }

  processingFailed(): void {
    this.outcome = 'ERROR';
  }

  finish(outcome: Outcome): void {
    this.outcome = outcome;
    const duration = performance.now() - this.started;
    if (Number.isFinite(duration) && duration >= 0) this.total = duration;
  }

  serialize(): string {
    const { run, cycle, profile, page } = this.ids;
    const ms = (value: number | null | undefined) => value == null ? null : Number(value.toFixed(3));
    return [
      1, this.timestamp, run, cycle, profile, page, this.number, this.mode,
      ms(this.durations.http), ms(this.durations.body), ms(this.durations.parse),
      ms(this.durations.fingerprint), ms(this.durations.sqlite), ms(this.durations.callback),
      ms(this.total), this.accepted, this.parserRejected === null ? null : this.parserRejected + this.ingestRejected,
      this.ingestDuplicates, this.scanDuplicates, this.outcome,
    ].map(csvCell).join(',') + '\n';
  }
}

/** Observation failures never replace a return value or an exception from business code. */
export function observe<T>(operation: () => T): T | undefined {
  try { return operation(); } catch { return undefined; }
}

/** Independent streams share the same bounded asynchronous writer and accounting. */
export class PerformanceCsvSink {
  private queue: Array<{ line: string; lineBytes: number }> = [];
  private readonly headerBytes: number;
  private timer?: NodeJS.Timeout;
  private writing?: Promise<void>;
  private stopped = false;
  private bytes: number | undefined;
  private discardedCount = 0;
  private persistedCount = 0;
  private uncertainCount = 0;
  private suppressedCount = 0;
  private inFlight = 0;
  private nextWarning = 0;

  constructor(private readonly directory: string, private readonly warn: (message: string) => void,
    private readonly filename: string, private readonly header: string, private readonly warning: string) {
    this.headerBytes = Buffer.byteLength(header);
  }

  drop(count = 1): void {
    if (!Number.isSafeInteger(count) || count <= 0) return;
    this.discardedCount = Math.min(Number.MAX_SAFE_INTEGER, this.discardedCount + count);
    this.warnLoss();
  }

  /** Count failed observation attempts before a complete record was created. */
  suppress(): void {
    this.suppressedCount = Math.min(Number.MAX_SAFE_INTEGER, this.suppressedCount + 1);
    this.warnLoss();
  }

  attempt<T>(operation: () => T): T | undefined {
    try { return operation(); } catch {
      this.suppress();
      return undefined;
    }
  }

  private warnLoss(): void {
    const now = observe(() => performance.now());
    if (now !== undefined && now >= this.nextWarning) {
      this.nextWarning = now + 60_000;
      observe(() => this.warn(this.warning));
    }
  }

  /** Records known to have been rejected or discarded; excludes uncertain writes and skipped observations. */
  get dropped(): number { return this.discardedCount; }

  get accounting() {
    return {
      persisted: this.persistedCount,
      dropped: this.dropped,
      uncertain: this.uncertainCount,
      suppressed: this.suppressedCount,
      queued: this.queue.length,
      inFlight: this.inFlight,
    };
  }

  submit(page: { serialize(): string }): void {
    if (this.stopped) {
      this.drop();
      return;
    }
    if (this.queue.length >= queueLimit) {
      this.drop();
      return;
    }
    try {
      const line = page.serialize();
      const lineBytes = Buffer.byteLength(line);
      if (lineBytes > maxFileBytes - this.headerBytes) {
        this.drop();
        return;
      }
      this.queue.push({ line, lineBytes });
    } catch {
      this.drop();
      return;
    }
    if (!this.timer && !this.writing) this.scheduleFlush();
  }

  private scheduleFlush(): void {
    try { this.armFlush(); } catch {
      // The sink already owns queued records. Discard them once if scheduling fails.
      this.discard();
    }
  }

  private armFlush(): void {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, flushIntervalMs);
    this.timer.unref();
  }

  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.writing) return this.writing;
    if (this.stopped || !this.queue.length) return Promise.resolve();
    const pending = this.queue;
    this.queue = [];
    this.inFlight = pending.length;
    this.writing = this.write(pending).catch(() => {
      this.discard();
    }).finally(() => {
      // Any remaining rows never reached an append attempt.
      this.drop(this.inFlight);
      this.inFlight = 0;
      this.writing = undefined;
      if (!this.stopped && this.queue.length && !this.timer) this.scheduleFlush();
    });
    return this.writing;
  }

  discard(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const discarded = this.queue.length;
    this.queue = [];
    this.drop(discarded);
  }

  private file(index = 0): string {
    return path.join(this.directory, index ? `${this.filename}.${index}.csv` : `${this.filename}.csv`);
  }

  private async renameIfPresent(from: string, to: string): Promise<void> {
    try { await fs.rename(from, to); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async rotate(): Promise<void> {
    await fs.rm(this.file(rotatedFiles), { force: true });
    for (let index = rotatedFiles; index > 0; index--) {
      await this.renameIfPresent(this.file(index - 1), this.file(index));
    }
    this.bytes = 0;
  }

  private async append(batch: string, count: number): Promise<void> {
    try {
      await fs.appendFile(this.file(), batch, { mode: 0o600 });
      this.persistedCount = Math.min(Number.MAX_SAFE_INTEGER, this.persistedCount + count);
    } catch (error) {
      // Failure does not reveal whether none, some, or all rows reached disk.
      this.uncertainCount = Math.min(Number.MAX_SAFE_INTEGER, this.uncertainCount + count);
      this.warnLoss();
      throw error;
    } finally {
      this.inFlight -= count;
    }
  }

  private async write(lines: typeof this.queue): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true });
    if (this.bytes === undefined) {
      try {
        const file = await fs.open(this.file(), 'r');
        try {
          this.bytes = (await file.stat()).size;
          if (this.bytes) {
            const first = Buffer.alloc(this.headerBytes);
            const last = Buffer.alloc(1);
            await file.read(first, 0, first.length, 0);
            await file.read(last, 0, 1, this.bytes - 1);
            if (first.toString() !== this.header || last[0] !== 10) this.bytes = maxFileBytes;
          }
        } finally { await file.close(); }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        this.bytes = 0;
      }
    }
    let batch = '';
    let batchBytes = 0;
    let batchCount = 0;
    for (const { line, lineBytes } of lines) {
      if (this.stopped) return;
      const prefixBytes = this.bytes === 0 && !batch ? this.headerBytes : 0;
      if (this.bytes + batchBytes + prefixBytes + lineBytes > maxFileBytes) {
        if (batchCount) await this.append(batch, batchCount);
        if (this.stopped) return;
        await this.rotate();
        if (this.stopped) return;
        batch = '';
        batchBytes = 0;
        batchCount = 0;
      }
      if (this.bytes === 0 && !batch) {
        batch = this.header;
        batchBytes = this.headerBytes;
      }
      batch += line;
      batchBytes += lineBytes;
      batchCount++;
    }
    if (batchCount && !this.stopped) {
      await this.append(batch, batchCount);
      this.bytes += batchBytes;
    }
  }
}

export class PagePerformanceSink extends PerformanceCsvSink {
  constructor(directory: string, warn: (message: string) => void) {
    super(directory, warn, 'performance-pages', header, 'Page performance diagnostics skipped records or could not confirm writes.');
  }
}

export const pageProfile = new AsyncLocalStorage<ProfilePerformance>();

export class PagePerformance {
  private readonly namespace = randomUUID();
  private sequence = 0;

  constructor(readonly sink: PagePerformanceSink) {}

  id(): string {
    return `${this.namespace}-${++this.sequence}`;
  }

  profile(run: string, cycle: string, batched: boolean): ProfilePerformance {
    return new ProfilePerformance(this, run, cycle, this.id(), batched);
  }
}

export class ProfilePerformance {
  current?: PageMeasurement;
  private readonly batchedPages: Array<{ page: PageMeasurement; rows: number }> = [];
  private currentRows = 0;
  private batchedUnavailable = false;
  private ingestPage = 0;
  private ingestOffset = 0;

  constructor(private readonly service: PagePerformance, private readonly run: string,
    private readonly cycle: string, private readonly profile: string, private readonly batched: boolean) {}

  get correlation() { return { run: this.run, cycle: this.cycle, profile: this.profile }; }

  begin(mode: Mode, number: number): void {
    this.current = undefined;
    this.currentRows = 0;
    if (this.batched && (this.batchedUnavailable || this.batchedPages.length >= queueLimit)) {
      this.service.sink.suppress();
      return;
    }
    this.current = observe(() => new PageMeasurement({
      run: this.run, cycle: this.cycle, profile: this.profile, page: this.service.id(),
    }, mode, number));
    if (!this.current) {
      // An omitted page could contribute rows. Keep earlier associations,
      // but never guess which later pages own the remaining aggregate rows.
      this.batchedUnavailable = true;
      this.service.sink.suppress();
    }
  }

  trusted(rows: number, rejected: number, duplicates: number | null): void {
    this.currentRows = rows;
    this.current?.trusted(rejected, duplicates, rows === 0);
  }

  // Both sources append trusted pages to the aggregate in page/row order.
  // Use that order to associate later BATCHED ingest without per-row storage.
  nextBatchedRow(): PageMeasurement | undefined {
    while (this.ingestPage < this.batchedPages.length) {
      const current = this.batchedPages[this.ingestPage];
      if (this.ingestOffset < current.rows) {
        this.ingestOffset++;
        return current.page;
      }
      this.ingestPage++;
      this.ingestOffset = 0;
    }
    return undefined;
  }

  finish(outcome: Outcome): void {
    const page = this.current;
    this.current = undefined;
    if (!page) return;
    const completed = observe(() => { page.finish(outcome); return true; });
    if (!completed) {
      this.batchedUnavailable = true;
      this.service.sink.drop();
      return;
    }
    if (!this.batched) {
      this.service.sink.submit(page);
      return;
    }
    try {
      this.batchedPages.push({ page, rows: this.currentRows });
    } catch {
      this.batchedUnavailable = true;
      this.service.sink.drop();
    }
  }

  publish(): void {
    for (const { page } of this.batchedPages) this.service.sink.submit(page);
    this.batchedPages.length = 0;
    this.ingestPage = 0;
    this.ingestOffset = 0;
  }
}

export function startSpan(page?: PageMeasurement): number | undefined {
  return page && observe(() => page.start());
}

export function endSpan(page: PageMeasurement | undefined, span: Span, started: number | undefined): void {
  if (page && started !== undefined) observe(() => page.end(span, started));
}

export function createPagePerformance(setting: string | undefined, directory: string,
  warn: (message: string) => void): PagePerformance | undefined {
  return setting === '1' ? observe(() => new PagePerformance(new PagePerformanceSink(directory, warn))) : undefined;
}
