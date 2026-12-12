import { changeMarker, readMarker, type ResumeMarker } from './resume-marker';
import { LocalBackup } from './local-backup';
import { app, dialog, shell } from 'electron';
import path from 'path';
import fs from 'fs';
import { AppDirectoryManager } from './app-directory-manager';
import { SQLiteService } from './sqlite-service';
import { ConfigManager } from './config-manager';
import { GoogleSheetsService } from './google-sheets-service';
import { PlaywrightService } from './playwright-service';
import { MonitoringEngine } from './monitoring-engine';
import { getLogger } from './logger-service';
import { resolveChromium } from './browser-resolver';

/**
 * MaintenanceService (Iteration 12)
 *
 * Aggregates every read-only "operator" operation the Maintenance page
 * needs. Never modifies the SQLite schema. Never touches the monitoring
 * engine's state machine. VACUUM/ANALYZE run against the existing db
 * handle only after the engine reports it is not actively scanning.
 */
export interface DbHealth {
  ready: boolean;
  sqliteVersion: string;
  databasePath: string;
  databaseSize: number;
  totalTransactions: number;
  totalFingerprints: number;
  resumeMarker: string | null;
  resumeState: ResumeMarker['state'];
  lastVacuumAt: string | null;
  lastBackupAt: string | null;
  integrity: 'ok' | 'fail' | 'unknown';
  walSize: number;
}

export interface CleanupPreview {
  transactionsToDelete: number;
  cutoffDate: string;
}

export interface DiagnosticReport {
  timestamp: string;
  version: { app: string; electron: string; node: string; chrome: string };
  db: DbHealth;
  browser: {
    connected: boolean;
    embedded: boolean;
    path: string | null;
    // PATCH 13 — deployment diagnostics extensions
    source: 'bundled' | 'env-PLAYWRIGHT_BROWSERS_PATH' | 'platform-default-cache' | 'not-found';
    executable: string | null;
    version: string | null;
    playwrightVersion: string;
    buildMode: 'PORTABLE' | 'INSTALLED';
    bundleInfo: {
      playwrightVersion: string;
      chromiumRevision: string;
      browserVersion: string;
      browserSize: number | null;
      generatedAt: string | null;
      filesBundled: number | null;
    } | null;
  };
  googleSheets: { connected: boolean; spreadsheetTitle: string | null; worksheet: string | null };
  monitoring: { running: boolean; state: string; enabledProfiles: number };
  paths: { base: string; config: string; database: string; logs: string; backups: string };
}

const eligible = `process_date < ? AND export_status='exported' AND NOT EXISTS
  (SELECT 1 FROM export_snapshots WHERE fingerprint=transactions.transaction_fingerprint)`;

export class MaintenanceService {
  private metaPath: string;
  private restored = false;
  get restartRequired(): boolean { return this.restored; }

  constructor(
    private appDirManager: AppDirectoryManager,
    private sqliteService: SQLiteService,
    private configManager: ConfigManager,
    private googleSheetsService: GoogleSheetsService,
    private playwrightService: PlaywrightService,
    private monitoringEngine: MonitoringEngine
  ) {
    this.metaPath = path.join(this.appDirManager.getConfigDir(), 'maintenance-meta.json');
  }

  // ---------- meta helpers ----------
  private readMeta(): any {
    try { return JSON.parse(fs.readFileSync(this.metaPath, 'utf8')); } catch { return {}; }
  }
  private writeMeta(patch: any) {
    const cur = this.readMeta();
    fs.writeFileSync(this.metaPath, JSON.stringify({ ...cur, ...patch }, null, 2), 'utf8');
  }

  // ---------- health ----------
  async getDbHealth(): Promise<DbHealth> {
    const db = this.sqliteService.getDb();
    const dbPath = this.appDirManager.getDatabasePath();
    const meta = this.readMeta();
    let sqliteVersion = 'unknown';
    let integrity: DbHealth['integrity'] = 'unknown';
    let totalTransactions = 0;
    let totalFingerprints = 0;
    const marker = this.resumeState();

    if (db) {
      try { sqliteVersion = (db.prepare('SELECT sqlite_version() as v').get() as any).v; } catch {}
      try {
        const r = db.prepare('PRAGMA integrity_check').get() as any;
        integrity = (r && (r.integrity_check === 'ok')) ? 'ok' : 'fail';
      } catch { integrity = 'fail'; }
      try { totalTransactions = (db.prepare('SELECT COUNT(*) as c FROM transactions').get() as any).c || 0; } catch {}
      try { totalFingerprints = (db.prepare('SELECT COUNT(DISTINCT transaction_fingerprint) as c FROM transactions').get() as any).c || 0; } catch {}
    }

    let databaseSize = 0;
    try { databaseSize = fs.statSync(dbPath).size; } catch {}
    let walSize = 0;
    try { walSize = fs.statSync(dbPath + '-wal').size; } catch {}

    return {
      ready: this.sqliteService.isReady(),
      sqliteVersion,
      databasePath: dbPath,
      databaseSize,
      totalTransactions,
      totalFingerprints,
      resumeMarker: marker.state === 'confirmed' ? marker.keyId : null,
      resumeState: marker.state,
      lastVacuumAt: meta.lastVacuumAt || null,
      lastBackupAt: meta.lastBackupAt || null,
      integrity,
      walSize
    };
  }

  // ---------- optimization ----------
  async vacuum(): Promise<void> {
    if (this.monitoringEngine.getState() !== 'IDLE') {
      throw new Error('Cannot VACUUM while monitoring is actively scanning. Stop monitoring first.');
    }
    const db = this.sqliteService.getDb();
    if (!db) throw new Error('Database not initialized');
    db.exec('VACUUM');
    this.writeMeta({ lastVacuumAt: new Date().toISOString() });
    getLogger().success('SQLite VACUUM completed');
  }
  async analyze(): Promise<void> {
    const db = this.sqliteService.getDb();
    if (!db) throw new Error('Database not initialized');
    db.exec('ANALYZE');
    getLogger().success('SQLite ANALYZE completed');
  }
  async reindex(): Promise<void> {
    const db = this.sqliteService.getDb();
    if (!db) throw new Error('Database not initialized');
    db.exec('REINDEX');
    getLogger().success('SQLite REINDEX completed');
  }

  // ---------- cleanup ----------
  async cleanupPreview(daysToKeep: number): Promise<CleanupPreview> {
    const db = this.sqliteService.getDb();
    if (!db) throw new Error('Database not initialized');
    if (!Number.isSafeInteger(daysToKeep) || daysToKeep < 1) throw new Error('Invalid retention period');
    const cutoff = new Date(Date.now() - daysToKeep * 86_400_000);
    const cutoffStr = cutoff.toISOString().slice(0, 19).replace('T', ' ');
    const { count } = db.prepare(`SELECT COUNT(*) AS count FROM transactions WHERE ${eligible}`).get(cutoffStr) as { count: number };
    return { transactionsToDelete: count, cutoffDate: cutoffStr };
  }
  async cleanupExecute(daysToKeep: number): Promise<{ deleted: number }> {
    if (this.monitoringEngine.getState() !== 'IDLE') {
      throw new Error('Cannot clean up while monitoring is actively scanning.');
    }
    const db = this.sqliteService.getDb();
    if (!db) throw new Error('Database not initialized');
    if (!Number.isSafeInteger(daysToKeep) || daysToKeep < 1) throw new Error('Invalid retention period');
    const cutoff = new Date(Date.now() - daysToKeep * 86_400_000);
    const cutoffStr = cutoff.toISOString().slice(0, 19).replace('T', ' ');
    const res = db.prepare(`DELETE FROM transactions WHERE ${eligible}`).run(cutoffStr);
    return { deleted: Number(res.changes) };
  }

  // ---------- resume marker tools ----------
  private resumeDestination() {
    const config = this.configManager.loadOperationalConfiguration();
    const sheets = config.googleSheets;
    if (!sheets || sheets.worksheetName !== 'MASTER') throw new Error('Resume destination unavailable');
    return this.googleSheetsService.localDestination(sheets.spreadsheetId, config.credentialDigest ?? undefined);
  }

  private resumeState(): ResumeMarker {
    try { return readMarker(this.sqliteService.getDb(), this.resumeDestination()); }
    catch { return { state: 'unavailable' }; }
  }

  async getResumeMarker(): Promise<string | null> {
    const marker = this.resumeState();
    if (marker.state === 'invalid' || marker.state === 'unavailable') throw new Error('Resume marker ' + marker.state);
    return marker.state === 'confirmed' ? marker.keyId : null;
  }

  async setResumeMarker(keyId: string): Promise<void> {
    changeMarker(this.sqliteService.getDb(), this.resumeDestination(), { kind: 'set', keyId });
  }

  async resetResumeMarker(): Promise<void> {
    changeMarker(this.sqliteService.getDb(), this.resumeDestination(), { kind: 'reset' });
  }

  // ---------- backup / restore (folder-based) ----------
  private ts(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
  private copyRecursive(src: string, dst: string) {
    if (!fs.existsSync(src)) return;
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      for (const entry of fs.readdirSync(src)) this.copyRecursive(path.join(src, entry), path.join(dst, entry));
    } else {
      fs.copyFileSync(src, dst);
    }
  }
  async createBackup(mode: 'db-only' | 'full'): Promise<{ path: string }> {
    if (this.monitoringEngine.getState() !== 'IDLE' || !this.sqliteService.getDb?.()) {
      throw new Error('Backup requires idle monitoring and a compatible recovery database');
    }
    const result = await new LocalBackup(this.appDirManager, this.sqliteService, this.configManager)
      .create(mode, app.getVersion(), this.ts());
    try { this.writeMeta({ lastBackupAt: new Date().toISOString() }); } catch { /* Backup already published. */ }
    return result;
  }
  async restoreBackup(backupPath: string): Promise<void> {
    if (this.monitoringEngine.getState() !== 'IDLE' || !this.sqliteService.getDb?.()) {
      throw new Error('Restore requires idle monitoring and a compatible recovery database');
    }
    this.sqliteService.assertBackupRestoreSafe();
    try {
      await new LocalBackup(this.appDirManager, this.sqliteService, this.configManager).restore(backupPath);
    } finally {
      // A committed restore or incomplete rollback leaves the database closed.
      this.restored = !this.sqliteService.isReady();
    }
  }
  listBackups(): { name: string; path: string; createdAt: string; size: number }[] {
    const dir = this.appDirManager.getBackupsDir();
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(name => {
      if (name.startsWith(".")) return false;
      try { return fs.lstatSync(path.join(dir, name)).isDirectory(); } catch { return false; }
    }).map(name => {
      const p = path.join(dir, name);
      const s = fs.statSync(p);
      let manifestCreated = s.birthtime.toISOString();
      try {
        const m = JSON.parse(fs.readFileSync(path.join(p, 'manifest.json'), 'utf8'));
        if (m.createdAt) manifestCreated = m.createdAt;
      } catch {}
      return { name, path: p, createdAt: manifestCreated, size: this.dirSize(p) };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private dirSize(p: string): number {
    let total = 0;
    for (const entry of fs.readdirSync(p)) {
      const st = fs.statSync(path.join(p, entry));
      total += st.isDirectory() ? this.dirSize(path.join(p, entry)) : st.size;
    }
    return total;
  }

  // ---------- logs ----------
  async openLogsFolder(): Promise<void> { await shell.openPath(this.appDirManager.getLogsDir()); }
  async exportLogs(destinationDir: string): Promise<{ path: string }> {
    const dst = path.join(destinationDir, `Logs_${this.ts()}`);
    fs.mkdirSync(dst, { recursive: true });
    this.copyRecursive(this.appDirManager.getLogsDir(), dst);
    return { path: dst };
  }
  async clearLogs(): Promise<{ removed: number }> {
    const dir = this.appDirManager.getLogsDir();
    if (!fs.existsSync(dir)) return { removed: 0 };
    let n = 0;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      const s = fs.statSync(p);
      if (s.isFile() && (f.endsWith('.log') || f.endsWith('.log.gz'))) { fs.unlinkSync(p); n++; }
    }
    return { removed: n };
  }

  // ---------- diagnostic report ----------
  async diagnosticReport(): Promise<DiagnosticReport> {
    const db = await this.getDbHealth();
    // PATCH 13 — deployment diagnostics.
    const chromiumRes = resolveChromium();
    const bpath = chromiumRes.browsersPath || process.env.PLAYWRIGHT_BROWSERS_PATH || null;
    const embedded = chromiumRes.source === 'bundled';
    let playwrightVersion = 'unknown';
    try { playwrightVersion = require('playwright/package.json').version || 'unknown'; } catch {}
    // Load BUNDLE_INFO.json from the packaged resources tree when present.
    // Missing file is a legitimate state (source install, dev mode) — the
    // renderer displays "—" and no error is raised.
    const bundleInfoPath = chromiumRes.browsersPath
      ? path.join(chromiumRes.browsersPath, 'BUNDLE_INFO.json')
      : null;
    let bundleInfo: DiagnosticReport['browser']['bundleInfo'] = null;
    if (bundleInfoPath) {
      try {
        if (fs.existsSync(bundleInfoPath)) {
          const raw = JSON.parse(fs.readFileSync(bundleInfoPath, 'utf8'));
          bundleInfo = {
            playwrightVersion: String(raw.playwrightVersion ?? 'unknown'),
            chromiumRevision: String(raw.chromiumRevision ?? 'unknown'),
            browserVersion:   String(raw.browserVersion ?? 'unknown'),
            browserSize:      typeof raw.browserSize === 'number' ? raw.browserSize : null,
            generatedAt:      raw.generatedAt ? String(raw.generatedAt) : null,
            filesBundled:     typeof raw.filesBundled === 'number' ? raw.filesBundled : null,
          };
        }
      } catch { /* best-effort */ }
    }
    const committed = this.configManager.loadConfiguration();
    let googleTitle: string | null = null;
    let googleSheet: string | null = null;
    try {
      const gc = committed.googleSheets;
      googleTitle = gc?.spreadsheetTitle || null;
      googleSheet = gc?.worksheetName || null;
    } catch {}
    return {
      timestamp: new Date().toISOString(),
      version: {
        app: app.getVersion(),
        electron: process.versions.electron || '',
        node: process.versions.node || '',
        chrome: process.versions.chrome || ''
      },
      db,
      browser: {
        connected: (this.playwrightService as any).page != null,
        embedded,
        path: bpath,
        source: chromiumRes.source,
        executable: chromiumRes.executable,
        version: chromiumRes.version,
        playwrightVersion,
        buildMode: this.appDirManager.isPortableMode() ? 'PORTABLE' : 'INSTALLED',
        bundleInfo
      },
      googleSheets: {
        connected: !!googleTitle,
        spreadsheetTitle: googleTitle,
        worksheet: googleSheet
      },
      monitoring: {
        running: this.monitoringEngine.isMonitoring(),
        state: this.monitoringEngine.getState(),
        enabledProfiles: committed.filterProfiles.filter(p => p.enabled).length
      },
      paths: {
        base: this.appDirManager.getBaseDir(),
        config: this.appDirManager.getConfigDir(),
        database: this.appDirManager.getDatabasePath(),
        logs: this.appDirManager.getLogsDir(),
        backups: this.appDirManager.getBackupsDir()
      }
    };
  }
  async saveDiagnosticReport(destPath: string, format: 'txt' | 'json'): Promise<void> {
    const report = await this.diagnosticReport();
    if (format === 'json') {
      fs.writeFileSync(destPath, JSON.stringify(report, null, 2), 'utf8');
    } else {
      fs.writeFileSync(destPath, this.formatTxt(report), 'utf8');
    }
  }
  private formatTxt(r: DiagnosticReport): string {
    return [
      '============================================================',
      '  LIVE DEPOSIT MONITOR — Diagnostic Report',
      '============================================================',
      `  Generated  : ${r.timestamp}`,
      `  App        : v${r.version.app}`,
      `  Electron   : ${r.version.electron}`,
      `  Node       : ${r.version.node}`,
      `  Chromium   : ${r.version.chrome}`,
      '',
      '-- Database ------------------------------------------------',
      `  Ready         : ${r.db.ready}`,
      `  SQLite        : ${r.db.sqliteVersion}`,
      `  Path          : ${r.db.databasePath}`,
      `  Size          : ${r.db.databaseSize} bytes  (WAL ${r.db.walSize})`,
      `  Transactions  : ${r.db.totalTransactions}`,
      `  Fingerprints  : ${r.db.totalFingerprints}`,
      `  Resume Marker : ${r.db.resumeState}`,
      `  Last VACUUM   : ${r.db.lastVacuumAt || '—'}`,
      `  Last Backup   : ${r.db.lastBackupAt || '—'}`,
      `  Integrity     : ${r.db.integrity}`,
      '',
      '-- Browser -------------------------------------------------',
      `  Connected     : ${r.browser.connected}`,
      `  Source        : ${r.browser.source}`,
      `  Embedded      : ${r.browser.embedded}`,
      `  Build Mode    : ${r.browser.buildMode}`,
      `  Path          : ${r.browser.path || '(default: ms-playwright)'}`,
      `  Executable    : ${r.browser.executable || '—'}`,
      `  Chromium ver. : ${r.browser.version || '—'}`,
      `  Playwright    : ${r.browser.playwrightVersion}`,
      ...(r.browser.bundleInfo ? [
        `  Bundle Info   :`,
        `    generatedAt : ${r.browser.bundleInfo.generatedAt || '—'}`,
        `    revision    : ${r.browser.bundleInfo.chromiumRevision}`,
        `    version     : ${r.browser.bundleInfo.browserVersion}`,
        `    size        : ${r.browser.bundleInfo.browserSize !== null ? (r.browser.bundleInfo.browserSize / (1024 * 1024)).toFixed(1) + ' MB' : '—'}`,
        `    files       : ${r.browser.bundleInfo.filesBundled ?? '—'}`,
      ] : [`  Bundle Info   : (none — running from Playwright cache, not a portable build)`]),
      '',
      '-- Google Sheets -------------------------------------------',
      `  Connected     : ${r.googleSheets.connected}`,
      `  Spreadsheet   : ${r.googleSheets.spreadsheetTitle || '—'}`,
      `  Worksheet     : ${r.googleSheets.worksheet || '—'}`,
      '',
      '-- Monitoring ----------------------------------------------',
      `  Running       : ${r.monitoring.running}`,
      `  State         : ${r.monitoring.state}`,
      `  Enabled Prof. : ${r.monitoring.enabledProfiles}`,
      '',
      '-- Paths ---------------------------------------------------',
      `  Base          : ${r.paths.base}`,
      `  Config        : ${r.paths.config}`,
      `  Database      : ${r.paths.database}`,
      `  Logs          : ${r.paths.logs}`,
      `  Backups       : ${r.paths.backups}`,
      '============================================================',
      ''
    ].join('\n');
  }

  // ---------- retry queue ----------
  retryQueueStatus() {
    const stats = (this.monitoringEngine as any).exportStats || {};
    return {
      pending: stats.pendingQueueCount || 0,
      retry: stats.retryQueueCount || 0,
      failed: 0
    };
  }
}
