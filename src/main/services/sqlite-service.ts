import { assertDestination, assertVerifiedDestination, type ExportDestination } from './export-destination';
import Database from 'better-sqlite3';
import { Transaction } from '../../types/transaction';
import { AppDirectoryManager } from './app-directory-manager';
import { DurableExportHold, DurableExportStore } from './durable-export-store';
import { DatabaseMigration } from './database-migration';
import { getLogger } from './logger-service';
import { formatDateTime } from '../../utils/date-utils';

export class SQLiteService {
  private db: Database.Database | null = null;
  private claimTransactionStatement: Database.Statement | null = null;
  private pendingExportCountStatement: Database.Statement | null = null;
  
  constructor(private appDirManager: AppDirectoryManager, private readonly requireDestination = false) {}
  
  async initialize(): Promise<void> {
    const logger = getLogger();
    const dbPath = this.appDirManager.getDatabasePath();
    logger.info(`Initializing SQLite database at: ${dbPath}`);
    
    this.claimTransactionStatement = null;
    this.pendingExportCountStatement = null;
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    
    const migration = new DatabaseMigration(this.db);
    try { await migration.migrate(); }
    catch { this.close(); throw new Error('SQLite destination schema could not be verified'); }
    
    logger.success('SQLite database initialized');
  }
  
  async loadFingerprints(dateThreshold?: Date): Promise<Set<string>> {
    if (!this.db) throw new Error('Database not initialized');
    
    let query = 'SELECT transaction_fingerprint FROM transactions';
    const params: any[] = [];
    
    if (dateThreshold) {
      query += ' WHERE process_date >= ?';
      params.push(formatDateTime(dateThreshold));
    }
    
    const results = this.db.prepare(query).all(...params) as { transaction_fingerprint: string }[];
    const fingerprints = new Set(results.map(r => r.transaction_fingerprint));
    getLogger().info(`Loaded ${fingerprints.size} fingerprints`);
    
    return fingerprints;
  }
  
  async getLatestProcessDate(): Promise<string | null> {
    if (!this.db) throw new Error('Database not initialized');
    
    const result = this.db.prepare(
      'SELECT process_date FROM transactions ORDER BY process_date DESC LIMIT 1'
    ).get() as { process_date: string } | undefined;
    
    return result?.process_date || null;
  }
  
  async insertTransactions(transactions: Transaction[]): Promise<void> {
    if (this.requireDestination) throw new Error('Use atomic destination-bound ingestion');
    if (!this.db) throw new Error('Database not initialized');
    
    const insertStmt = this.db.prepare(`
      INSERT OR IGNORE INTO transactions (
        transaction_fingerprint, user_id, account_number, amount,
        process_date, filter_profile, export_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    const insertMany = this.db.transaction((txns: Transaction[]) => {
      for (const txn of txns) {
        insertStmt.run(
          txn.transactionFingerprint,
          txn.userName,
          txn.accountNumber,
          txn.amount,
          txn.processDate,
          txn.filterProfile,
          txn.exportStatus,
          formatDateTime(new Date())
        );
      }
    });
    
    insertMany(transactions);
    getLogger().info(`Inserted ${transactions.length} transactions`);
  }

  /**
   * Atomically claims a fingerprint for one transaction. The UNIQUE
   * constraint is the dedupe authority; conflicts preserve the first row.
   */
  async claimTransaction(transaction: Transaction, destination?: ExportDestination): Promise<boolean> {
    if (!this.db) throw new Error('Database not initialized');

    if (this.requireDestination && !destination) throw new Error('A verified export destination is required');
    if (this.requireDestination && destination) assertVerifiedDestination(destination);
    else if (destination) assertDestination(destination);
    if (!this.claimTransactionStatement) {
      this.claimTransactionStatement = this.db.prepare(`
      INSERT INTO transactions (
        transaction_fingerprint, user_id, account_number, amount,
        process_date, filter_profile, export_status, created_at,
        spreadsheet_id, worksheet_id, worksheet_title, binding_version, panel_created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(transaction_fingerprint) DO NOTHING
    `);
    }
    const statement = this.claimTransactionStatement;
    const accept = () => {
      const result = statement.run(
        transaction.transactionFingerprint,
        transaction.userName,
        transaction.accountNumber,
        transaction.amount,
        transaction.processDate,
        transaction.filterProfile,
        transaction.exportStatus,
        formatDateTime(new Date()),
        destination?.spreadsheetId ?? null, destination?.worksheetId ?? null,
        destination?.worksheetTitle ?? null, destination?.bindingVersion ?? null, transaction.createdAt || null
      );
      if (result.changes && this.requireDestination && destination && transaction.exportStatus === 'pending') {
        this.durableExport().snapshot(transaction, destination);
      }
      return result.changes === 1;
    };
    return this.requireDestination ? this.db.transaction(accept)() : accept();
  }
  
  usesDurableExport(): boolean { return this.requireDestination; }

  durableExport(): DurableExportStore {
    if (!this.db) throw new Error('Database not initialized');
    return new DurableExportStore(this.db);
  }

  assertBackupRestoreSafe(): void {
    if (!this.requireDestination) return;
    if (!this.db || this.db.prepare(`SELECT 1 FROM transactions WHERE export_status='pending'
      UNION ALL SELECT 1 FROM export_snapshots LIMIT 1`).get()) throw new DurableExportHold();
  }

  assertHistoricalExportClear(): void {
    if (this.requireDestination && this.durableExport().hasHistoricalPending()) throw new DurableExportHold();
  }

  assertConfigurationDestination(destination: ExportDestination): void {
    this.assertPendingDestination(destination);
    if (this.durableExport().hasHistoricalPending() || this.durableExport().active(destination)) {
      throw new DurableExportHold();
    }
  }

  assertPendingDestination(destination: ExportDestination): void {
    assertDestination(destination);
    if (!this.db) throw new Error('Database not initialized');
    if (this.db.prepare(`SELECT 1 FROM transactions WHERE export_status='pending'
      AND NOT (spreadsheet_id IS ? AND worksheet_id IS ? AND worksheet_title IS ? AND binding_version IS ?) LIMIT 1`)
      .get(destination.spreadsheetId, destination.worksheetId, destination.worksheetTitle, destination.bindingVersion)) {
      throw new Error('Pending export destination is unresolved or different');
    }
  }

  assignLegacyDestination(decision: {
    approved: true; verifiedDestination: ExportDestination; fingerprints: readonly string[];
  }): void {
    const db = this.db;
    if (!db) throw new Error('Database not initialized');
    const { approved, verifiedDestination: destination, fingerprints } = decision;
    if (approved !== true || !fingerprints.length || new Set(fingerprints).size !== fingerprints.length
      || fingerprints.some(fingerprint => !/^[a-f0-9]{40}$/.test(fingerprint))) {
      throw new Error('Explicit legacy assignment decision is required');
    }
    assertVerifiedDestination(destination);
    const fields = [destination.spreadsheetId, destination.worksheetId, destination.worksheetTitle, destination.bindingVersion];
    db.transaction(() => {
      const update = db.prepare(`UPDATE transactions SET spreadsheet_id=?, worksheet_id=?, worksheet_title=?, binding_version=?
        WHERE transaction_fingerprint=? AND export_status='pending' AND binding_version IS NULL`);
      const same = db.prepare(`SELECT 1 FROM transactions WHERE transaction_fingerprint=? AND export_status='pending'
        AND spreadsheet_id IS ? AND worksheet_id IS ? AND worksheet_title IS ? AND binding_version IS ?`);
      for (const fingerprint of fingerprints) {
        if (!update.run(...fields, fingerprint).changes && !same.get(fingerprint, ...fields)) {
          throw new Error('Legacy assignment contains an ineligible or conflicting transaction');
        }
      }
    })();
  }

  async updateExportStatus(fingerprints: string[], status: 'pending' | 'exported' | 'failed', destination?: ExportDestination): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');
    if (this.requireDestination) throw new DurableExportHold();
    if (destination) assertDestination(destination);
    const updateStmt = this.db.prepare(`
      UPDATE transactions SET export_status = ?, exported_at = ?
      WHERE transaction_fingerprint = ? ${destination
        ? 'AND spreadsheet_id = ? AND worksheet_id = ? AND worksheet_title = ? AND binding_version = ?'
        : 'AND binding_version IS NULL'}
    `);
    
    const updateMany = this.db.transaction((fps: string[]) => {
      const exportedAt = status === 'exported' ? formatDateTime(new Date()) : null;
      for (const fp of fps) {
        const fields = destination ? [destination.spreadsheetId, destination.worksheetId,
          destination.worksheetTitle, destination.bindingVersion] : [];
        const updated = updateStmt.run(status, exportedAt, fp, ...fields);
        if (destination && updated.changes !== 1) throw new Error('Finalization destination does not match durable claim');
      }
    });
    
    updateMany(fingerprints);
    getLogger().info(`Updated ${fingerprints.length} to status: ${status}`);
  }
  
  async getPendingExports(destination?: ExportDestination): Promise<Transaction[]> {
    if (this.requireDestination && !destination) throw new Error('A verified export destination is required');
    if (!this.db) throw new Error('Database not initialized');
    
    if (destination) this.assertPendingDestination(destination);
    const results = this.db.prepare(`SELECT * FROM transactions WHERE export_status = 'pending'
      ${destination ? 'AND spreadsheet_id IS ? AND worksheet_id IS ? AND worksheet_title IS ? AND binding_version IS ?' : ''}
      ORDER BY process_date ASC`).all(...(destination ? [destination.spreadsheetId, destination.worksheetId,
        destination.worksheetTitle, destination.bindingVersion] : [])) as any[];

    return results.map(r => this.mapToTransaction(r));
  }

  async getPendingExportCount(): Promise<number> {
    if (!this.db) throw new Error('Database not initialized');
    if (!this.pendingExportCountStatement) {
      this.pendingExportCountStatement = this.db.prepare(
        "SELECT COUNT(*) AS count FROM transactions WHERE export_status = 'pending'"
      );
    }
    const result = this.pendingExportCountStatement.get() as { count: number };
    return result.count;
  }
  
  async getTodayExportCount(): Promise<number> {
    if (!this.db) throw new Error('Database not initialized');
    
    const today = new Date().toISOString().split('T')[0];
    const result = this.db.prepare(
      `SELECT COUNT(*) as count FROM transactions 
       WHERE export_status = 'exported' AND DATE(exported_at) = ?`
    ).get(today) as { count: number };
    
    return result.count;
  }
  
  /**
   * Total rows currently persisted in the transactions table. Used by the
   * Dashboard "Stored Transactions" counter.
   */
  async getStoredTransactionCount(): Promise<number> {
    if (!this.db) return 0;
    const result = this.db.prepare('SELECT COUNT(*) as count FROM transactions').get() as { count: number };
    return result.count;
  }

  /**
   * Resume Marker — the KEY_ID (short fingerprint) of the newest transaction
   * that was successfully exported to Google Sheets. Persisted in the
   * `app_state` table so the app can resume without duplicates or gaps
   * after restart or crash. Google Sheets remains the production source of
   * truth; SQLite is a fast local cache for resume + crash recovery.
   *
   * The marker is only ever advanced AFTER the Sheets append + Mark-Exported
   * steps have succeeded (see MonitoringEngine.exportBuffer).
   */
  async saveResumeMarker(keyId: string, destination?: ExportDestination): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');
    this.db.prepare(
      `INSERT INTO app_state(key, value, updated_at) VALUES(?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(this.markerKey(destination), keyId, formatDateTime(new Date()));
  }

  async getResumeMarker(destination?: ExportDestination): Promise<string | null> {
    if (!this.db) return null;
    const row = this.db.prepare(
      `SELECT value FROM app_state WHERE key = ?`
    ).get(this.markerKey(destination)) as { value: string } | undefined;
    return row?.value ?? null;
  }

  private markerKey(destination?: ExportDestination): string {
    if (!destination) return 'resume_marker';
    assertDestination(destination);
    return 'resume_marker:' + JSON.stringify([destination.bindingVersion, destination.spreadsheetId, destination.worksheetId]);
  }

  async cleanupOldRecords(daysToKeep: number): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');
    
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);
    
    const result = this.db.prepare(
      'DELETE FROM transactions WHERE created_at < ?'
    ).run(formatDateTime(cutoffDate));
    
    getLogger().info(`Cleaned up ${result.changes} old records`);
  }
  
  async vacuum(): Promise<void> {
    if (!this.db) throw new Error('Database not initialized');
    this.db.prepare('VACUUM').run();
  }

  /**
   * Read-only accessor exposed for MaintenanceService (iteration 12).
   * Do NOT use this from the monitoring engine or scraping pipeline —
   * schema access continues to flow through the typed methods above.
   */
  getDb(): Database.Database | null {
    return this.db;
  }

  isReady(): boolean {
    return this.db !== null;
  }
  
  close(): void {
    this.claimTransactionStatement = null;
    this.pendingExportCountStatement = null;
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
  
  private mapToTransaction(row: any): Transaction {
    return {
      userName: row.user_id,
      bank: '',
      accountName: '',
      accountNumber: row.account_number,
      amount: row.amount,
      status: 'Approved',
      done: 'Yes',
      depositType: '',
      agent: '',
      processDate: row.process_date,
      // Durable export selects Process Date independently of captured panel metadata.
      createdAt: this.requireDestination ? row.panel_created_at ?? '' : '',
      transactionFingerprint: row.transaction_fingerprint,
      filterProfile: row.filter_profile,
      exportStatus: row.export_status
    };
  }
}
