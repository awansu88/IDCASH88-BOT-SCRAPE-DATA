import type Database from 'better-sqlite3';
import { canonicalExportPayload, DurableExportHold } from './durable-export-store';

/** Verify persisted evidence at admission, within the migration transaction. */
export function verifyDurableEvidence(db: Database.Database): void {
  const snapshots = db.prepare(`SELECT s.fingerprint,s.payload,t.user_id,t.amount,t.process_date
    FROM export_snapshots s JOIN transactions t ON t.transaction_fingerprint=s.fingerprint
    WHERE s.spreadsheet_id IS t.spreadsheet_id AND s.worksheet_id IS t.worksheet_id
      AND s.worksheet_title IS t.worksheet_title AND t.binding_version IS 1 AND s.key_version IS 1`);
  let checked = 0;
  for (const entry of snapshots.iterate()) {
    const row = entry as { fingerprint: string; payload: string; user_id: string; amount: number; process_date: string };
    const payload = canonicalExportPayload(row.fingerprint, row.user_id, row.amount, row.process_date);
    if (typeof row.payload !== 'string' || JSON.stringify(payload) !== row.payload) throw new DurableExportHold();
    checked++;
  }
  const { count } = db.prepare('SELECT count(*) AS count FROM export_snapshots').get() as { count: number };
  if (checked !== count) throw new DurableExportHold();

  const active = "('PREPARED','UNRESOLVED','ACKNOWLEDGED')";
  const invalidIntent = db.prepare(`SELECT i.id FROM export_intents i
    LEFT JOIN export_intent_rows r ON r.intent_id=i.id
    LEFT JOIN export_snapshots s ON s.fingerprint=r.fingerprint
    LEFT JOIN transactions t ON t.transaction_fingerprint=r.fingerprint
    GROUP BY i.id
    HAVING typeof(i.id)<>'text' OR length(i.id)=0 OR typeof(i.first_row)<>'integer'
       OR typeof(i.last_row)<>'integer' OR i.last_row>9007199254740991
       OR count(r.fingerprint)<>i.last_row-i.first_row+1
       OR min(r.target_row)<>i.first_row OR max(r.target_row)<>i.last_row
       OR sum(CASE WHEN typeof(r.target_row)<>'integer'
         OR s.spreadsheet_id IS NOT i.spreadsheet_id OR s.worksheet_id IS NOT i.worksheet_id
         OR s.worksheet_title IS NOT i.worksheet_title
         OR (i.state IN ${active} AND t.export_status IS NOT 'pending')
         OR (i.state='FINALIZED' AND (t.export_status IS NOT 'exported'
           OR typeof(t.exported_at)<>'text' OR length(t.exported_at)=0)) THEN 1 ELSE 0 END)>0
    LIMIT 1`).get();
  const duplicateOwners = db.prepare(`SELECT 1 FROM export_intents WHERE state IN ${active} LIMIT 1 OFFSET 1`).get();
  const invalidHistory = db.prepare(`WITH finalized AS (
      SELECT r.fingerprint,count(*) AS owners FROM export_intent_rows r
      JOIN export_intents i ON i.id=r.intent_id WHERE i.state='FINALIZED' GROUP BY r.fingerprint
    )
    SELECT 1 FROM export_snapshots s JOIN transactions t ON t.transaction_fingerprint=s.fingerprint
    LEFT JOIN finalized f ON f.fingerprint=s.fingerprint
    WHERE NOT ((t.export_status='pending' AND f.owners IS NULL AND t.exported_at IS NULL)
      OR (t.export_status='exported' AND f.owners IS 1)) LIMIT 1`).get();
  if (invalidIntent || duplicateOwners || invalidHistory) throw new DurableExportHold();
}
