import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Transaction } from '../../types/transaction';
import { formatDateTime } from '../../utils/date-utils';
import { assertVerifiedDestination, type ExportDestination } from './export-destination';

export type ExportPayload = [userId: string, amount: number, keyId: string, timestamp: string];
export type IntentState = 'PREPARED' | 'UNRESOLVED' | 'ACKNOWLEDGED' | 'NOT_SENT' | 'FINALIZED';
interface IntentRecord {
  id: string;
  first_row: number;
  last_row: number;
  state: IntentState;
}
export interface ExportIntent extends IntentRecord {
  rows: { fingerprint: string; payload: ExportPayload }[];
}

export class DurableExportHold extends Error {
  constructor() { super('Durable export requires reconciliation'); }
}

export function exportPayload(transaction: Transaction): ExportPayload {
  return canonicalExportPayload(transaction.transactionFingerprint, transaction.userName, transaction.amount, transaction.processDate);
}

export function canonicalExportPayload(fingerprint: string, userId: string, amount: number, timestamp: string): ExportPayload {
  if (!/^[a-f0-9]{40}$/.test(fingerprint) || !Number.isFinite(amount)
    || typeof userId !== 'string' || typeof timestamp !== 'string') {
    throw new Error('Invalid durable export payload');
  }
  return [userId, amount, fingerprint.slice(0, 8).toUpperCase(), timestamp];
}

function binding(destination: ExportDestination) {
  return [destination.spreadsheetId, destination.worksheetId, destination.worksheetTitle] as const;
}

export class DurableExportStore {
  constructor(private readonly db: Database.Database) {}

  snapshot(transaction: Transaction, destination: ExportDestination): void {
    assertVerifiedDestination(destination);
    this.db.prepare(`INSERT INTO export_snapshots
      (fingerprint, spreadsheet_id, worksheet_id, worksheet_title, key_version, payload)
      VALUES (?, ?, ?, ?, 1, ?)`).run(transaction.transactionFingerprint, ...binding(destination),
      JSON.stringify(exportPayload(transaction)));
  }

  hasHistoricalPending(): boolean {
    return Boolean(this.db.prepare(`SELECT 1 FROM transactions t
      WHERE t.export_status='pending' AND NOT EXISTS
      (SELECT 1 FROM export_snapshots s WHERE s.fingerprint=t.transaction_fingerprint)
      LIMIT 1`).get());
  }

  payloads(transactions: Transaction[], destination: ExportDestination): ExportIntent['rows'] {
    assertVerifiedDestination(destination);
    const get = this.db.prepare(`SELECT s.payload FROM export_snapshots s JOIN transactions t ON t.transaction_fingerprint=s.fingerprint
      WHERE s.fingerprint=? AND s.spreadsheet_id=? AND s.worksheet_id=? AND s.worksheet_title=? AND t.export_status='pending'`);
    return transactions.map(transaction => {
      const fingerprint = transaction.transactionFingerprint;
      const row = get.get(fingerprint, ...binding(destination)) as { payload: string } | undefined;
      if (!row) throw new DurableExportHold();
      return this.decode(fingerprint, row.payload);
    });
  }

  assertUnambiguousKeys(rows: ExportIntent['rows']): void {
    const collision = this.db.prepare(`SELECT 1 FROM transactions WHERE transaction_fingerprint>=?
      AND transaction_fingerprint<? AND transaction_fingerprint<>? LIMIT 1`);
    for (const { fingerprint } of rows) {
      const prefix = fingerprint.slice(0, 8);
      if (collision.get(prefix, prefix + 'g', fingerprint)) throw new DurableExportHold();
    }
  }

  private decode(fingerprint: string, serialized: string): ExportIntent['rows'][number] {
    const payload: unknown = JSON.parse(serialized);
    if (!Array.isArray(payload) || payload.length !== 4 || typeof payload[0] !== 'string'
      || !Number.isFinite(payload[1]) || !/^[a-f0-9]{40}$/.test(fingerprint)
      || payload[2] !== fingerprint.slice(0, 8).toUpperCase() || typeof payload[3] !== 'string'
      || JSON.stringify(payload) !== serialized) throw new DurableExportHold();
    return { fingerprint, payload: payload as ExportPayload };
  }

  active(destination: ExportDestination): ExportIntent | undefined {
    assertVerifiedDestination(destination);
    const rows = this.db.prepare(`SELECT id,first_row,last_row,state,spreadsheet_id,worksheet_id,worksheet_title
      FROM export_intents WHERE state IN ('PREPARED','UNRESOLVED','ACKNOWLEDGED')`).all() as
      (IntentRecord & { spreadsheet_id: string; worksheet_id: number; worksheet_title: string })[];
    if (!rows.length) return;
    const [record] = rows;
    if (rows.length !== 1 || record.spreadsheet_id !== destination.spreadsheetId
      || record.worksheet_id !== destination.worksheetId || record.worksheet_title !== destination.worksheetTitle) {
      throw new DurableExportHold();
    }
    return this.load(record);
  }

  private load(record: IntentRecord): ExportIntent {
    const rows = this.db.prepare(`SELECT r.target_row,r.fingerprint,s.payload
      FROM export_intent_rows r JOIN export_snapshots s ON s.fingerprint=r.fingerprint
      WHERE r.intent_id=? ORDER BY r.target_row`).all(record.id) as
      { target_row: number; fingerprint: string; payload: string }[];
    if (rows.length !== record.last_row - record.first_row + 1
      || rows.some((row, index) => row.target_row !== record.first_row + index)) throw new DurableExportHold();
    return { id: record.id, first_row: record.first_row, last_row: record.last_row, state: record.state,
      rows: rows.map(row => this.decode(row.fingerprint, row.payload)) };
  }

  prepare(destination: ExportDestination, startRow: number, transactions: Transaction[]): ExportIntent {
    return this.db.transaction(() => {
      if (this.hasHistoricalPending() || this.active(destination) || !transactions.length
        || !Number.isSafeInteger(startRow) || !Number.isSafeInteger(startRow + transactions.length - 1)) {
        throw new DurableExportHold();
      }
      const rows = this.payloads(transactions, destination);
      this.assertUnambiguousKeys(rows);
      const id = randomUUID();
      const lastRow = startRow + rows.length - 1;
      this.db.prepare(`INSERT INTO export_intents (id,spreadsheet_id,worksheet_id,worksheet_title,first_row,last_row,state)
        VALUES (?,?,?,?,?,?,'PREPARED')`).run(id, ...binding(destination), startRow, lastRow);
      const insert = this.db.prepare('INSERT INTO export_intent_rows (intent_id,fingerprint,target_row) VALUES (?,?,?)');
      rows.forEach((row, index) => insert.run(id, row.fingerprint, startRow + index));
      return { id, first_row: startRow, last_row: lastRow, state: 'PREPARED' as const, rows };
    }).immediate();
  }

  transition(id: string, state: 'UNRESOLVED' | 'NOT_SENT'): void {
    if (this.db.prepare(`UPDATE export_intents SET state=?, transitioned_at=CURRENT_TIMESTAMP
      WHERE id=? AND state='PREPARED'`).run(state, id).changes !== 1) throw new DurableExportHold();
  }

  acknowledge(id: string): void {
    if (this.db.prepare(`UPDATE export_intents SET state='ACKNOWLEDGED', transitioned_at=CURRENT_TIMESTAMP
      WHERE id=? AND state='UNRESOLVED'`).run(id).changes !== 1) throw new DurableExportHold();
  }

  finalize(id: string, destination: ExportDestination): void {
    assertVerifiedDestination(destination);
    this.db.transaction(() => {
      const record = this.db.prepare(`SELECT id,first_row,last_row,state FROM export_intents WHERE id=?
        AND spreadsheet_id=? AND worksheet_id=? AND worksheet_title=?`).get(id, ...binding(destination)) as IntentRecord | undefined;
      if (!record || !['FINALIZED', 'ACKNOWLEDGED'].includes(record.state)) throw new DurableExportHold();
      if (record.state === 'FINALIZED') return;
      const intent = this.load(record);
      const update = this.db.prepare(`UPDATE transactions SET export_status='exported',exported_at=?
        WHERE transaction_fingerprint=? AND export_status='pending'
        AND spreadsheet_id=? AND worksheet_id=? AND worksheet_title=? AND binding_version=1`);
      const now = formatDateTime(new Date());
      for (const row of intent.rows) {
        if (update.run(now, row.fingerprint, ...binding(destination)).changes !== 1) throw new DurableExportHold();
      }
      const marker = 'resume_marker:' + JSON.stringify([destination.bindingVersion, destination.spreadsheetId, destination.worksheetId]);
      this.db.prepare(`INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
        .run(marker, intent.rows[intent.rows.length - 1].payload[2], now);
      this.db.prepare("UPDATE export_intents SET state='FINALIZED', transitioned_at=CURRENT_TIMESTAMP WHERE id=?").run(id);
    }).immediate();
  }
}
