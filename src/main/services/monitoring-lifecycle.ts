export class WriteAdmissionClosed extends Error {
  constructor() { super('Monitoring write admission is closed'); }
}

export interface WriteAdmission {
  check(): void;
  unresolved(): void;
}

interface MonitoringRun {
  controller: AbortController;
  task?: Promise<void>;
}

/** Synchronous reservations serialize ownership. Settlement never holds a lock. */
export class MonitoringLifecycle {
  private run?: MonitoringRun;
  private writes = new Set<Promise<unknown>>();
  private settlement?: Promise<void>;
  private closed = false;
  private held = false;
  private exiting = false;
  private exclusive = false;

  constructor(private readonly onHold: () => void = () => {}) {}

  get signal(): AbortSignal | undefined { return this.run?.controller.signal; }
  get stopping(): boolean { return Boolean(this.settlement); }
  get hold(): boolean { return this.held; }

  reserve(): MonitoringRun {
    if (this.run || this.writes.size || this.exclusive || this.stopping || this.held || this.exiting) {
      throw new Error('Monitoring lifecycle is busy or on hold');
    }
    this.closed = false;
    const run = { controller: new AbortController() };
    this.run = run;
    return run;
  }

  track(run: MonitoringRun, task: Promise<void>): Promise<void> {
    run.task = task.finally(() => {
      if (this.run === run) this.run = undefined;
    });
    return run.task;
  }

  async claimExclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.run || this.writes.size || this.exclusive || this.stopping || this.held || this.exiting) {
      throw new Error('Monitoring lifecycle must be settled first');
    }
    this.exclusive = true;
    try { return await operation(); }
    finally { this.exclusive = false; }
  }

  write<T>(operation: (admission: WriteAdmission) => Promise<T>): Promise<T> {
    const run = this.run;
    const admission = {
      check: () => {
        if (this.closed || this.held || this.exiting || this.exclusive || this.run !== run) throw new WriteAdmissionClosed();
      },
      unresolved: () => {
        this.held = true;
        this.closed = true;
        run?.controller.abort();
        this.onHold();
      },
    };
    const task = Promise.resolve().then(() => {
      admission.check();
      return operation(admission);
    });
    this.writes.add(task);
    const release = () => { this.writes.delete(task); };
    void task.then(release, release);
    return task;
  }

  stop(onStopping: () => void, onSettled: () => void, exit = false, timeoutMs = 15_000): Promise<void> {
    if (exit) this.exiting = true;
    if (this.settlement) return this.settlement;
    if (this.exclusive) return Promise.reject(new Error('Exclusive operation is active'));
    this.closed = true;
    const run = this.run;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.held = true;
        this.onHold();
        reject(new Error('Monitoring settlement timed out'));
      }, timeoutMs);
    });
    const tasks = [run?.task, ...this.writes];
    this.settlement = Promise.race([Promise.allSettled(tasks), deadline]).then(() => {
      onSettled();
    }).finally(() => {
      clearTimeout(timer);
      this.settlement = undefined;
    });
    run?.controller.abort();
    onStopping();
    return this.settlement;
  }
}
