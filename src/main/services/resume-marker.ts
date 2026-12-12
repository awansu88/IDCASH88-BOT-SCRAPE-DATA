import type Database from 'better-sqlite3';
import { assertVerifiedDestination, type ExportDestination } from './export-destination';
import { verifyDurableEvidence } from './durable-evidence-validation';

export type ResumeMarker =
  | { state: 'confirmed'; keyId: string }
  | { state: 'missing' | 'invalid' | 'unavailable' };

export function parseMarker(value: unknown): ResumeMarker {
  return typeof value === 'string' && /^[0-9A-F]{8}$/.test(value)
    ? { state: 'confirmed', keyId: value } : { state: 'invalid' };
}

function storageKey(destination: ExportDestination): string {
  assertVerifiedDestination(destination);
  return 'resume_marker:' + JSON.stringify([destination.bindingVersion, destination.spreadsheetId, destination.worksheetId]);
}

export function readMarker(db: Database.Database | null, destination: ExportDestination): ResumeMarker {
  if (!db) return { state: 'unavailable' };
  try {
    const row = db.prepare('SELECT value, length(CAST(value AS BLOB)) bytes FROM app_state WHERE key=?')
      .get(storageKey(destination)) as { value: unknown; bytes: number } | undefined;
    if (!row) return { state: 'missing' };
    return row.bytes === 8 ? parseMarker(row.value) : { state: 'invalid' };
  } catch { return { state: 'unavailable' }; }
}

// Hold the writer lock across evidence checks, mutation and readback.
export function changeMarker(db: Database.Database | null, destination: ExportDestination,
  action: { kind: 'reset' } | { kind: 'set' | 'seed'; keyId: string }): void {
  if (!db) throw new Error('Resume storage unavailable');
  const key = storageKey(destination);
  if (action.kind !== 'reset' && parseMarker(action.keyId).state !== 'confirmed') {
    throw new Error('Expected eight uppercase hexadecimal characters');
  }
  db.transaction(() => {
    if (db.prepare(`SELECT 1 FROM transactions WHERE export_status IS NOT 'exported'
      UNION ALL SELECT 1 FROM export_intents WHERE state NOT IN ('FINALIZED','NOT_SENT') LIMIT 1`).get()) {
      throw new Error('Unresolved export evidence blocks resume changes');
    }
    verifyDurableEvidence(db);
    if (action.kind === 'reset') {
      db.prepare('DELETE FROM app_state WHERE key=?').run(key);
    } else {
      const conflict = action.kind === 'seed' ? '' :
        ' ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP';
      db.prepare('INSERT INTO app_state(key,value) VALUES(?,?)' + conflict).run(key, action.keyId);
    }
    const result = readMarker(db, destination);
    if (action.kind === 'reset' ? result.state !== 'missing'
      : result.state !== 'confirmed' || result.keyId !== action.keyId) throw new Error('Resume change failed');
  }).immediate();
}

export async function resolveMarker(db: Database.Database | null, destination: ExportDestination,
  fetchRemote: () => Promise<ResumeMarker>): Promise<string | null> {
  const local = readMarker(db, destination);
  if (local.state === 'invalid' || local.state === 'unavailable') throw new Error('Local resume marker ' + local.state);
  const remote = await fetchRemote();
  if (remote.state === 'invalid' || remote.state === 'unavailable') throw new Error('Remote resume marker ' + remote.state);
  const current = readMarker(db, destination);
  if (current.state !== local.state || (current.state === 'confirmed' &&
    (local.state !== 'confirmed' || current.keyId !== local.keyId))) throw new Error('Local resume marker changed');
  if (local.state === 'confirmed') {
    if (remote.state !== 'confirmed' || local.keyId !== remote.keyId) throw new Error('Resume marker conflict');
    return local.keyId;
  }
  if (remote.state !== 'confirmed') return null;
  changeMarker(db, destination, { kind: 'seed', keyId: remote.keyId });
  return remote.keyId;
}
