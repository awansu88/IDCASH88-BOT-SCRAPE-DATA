export const intentTables = {
  export_snapshots: `CREATE TABLE export_snapshots (
    fingerprint TEXT NOT NULL PRIMARY KEY REFERENCES transactions(transaction_fingerprint),
    spreadsheet_id TEXT NOT NULL,
    worksheet_id INTEGER NOT NULL CHECK (worksheet_id >= 0),
    worksheet_title TEXT NOT NULL CHECK (worksheet_title = 'MASTER'),
    key_version INTEGER NOT NULL CHECK (key_version = 1),
    payload TEXT NOT NULL
  )`,
  export_intents: `CREATE TABLE export_intents (
    id TEXT NOT NULL PRIMARY KEY,
    spreadsheet_id TEXT NOT NULL,
    worksheet_id INTEGER NOT NULL CHECK (worksheet_id >= 0),
    worksheet_title TEXT NOT NULL CHECK (worksheet_title = 'MASTER'),
    first_row INTEGER NOT NULL CHECK (first_row >= 2),
    last_row INTEGER NOT NULL CHECK (last_row >= first_row),
    state TEXT NOT NULL CHECK (state IN ('PREPARED', 'UNRESOLVED', 'ACKNOWLEDGED', 'NOT_SENT', 'FINALIZED')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    transitioned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  export_intent_rows: `CREATE TABLE export_intent_rows (
    intent_id TEXT NOT NULL REFERENCES export_intents(id),
    fingerprint TEXT NOT NULL REFERENCES export_snapshots(fingerprint),
    target_row INTEGER NOT NULL CHECK (target_row >= 2),
    PRIMARY KEY (intent_id, target_row),
    UNIQUE (intent_id, fingerprint)
  )`,
};

export const intentIndexes = {
  export_intents_active: `CREATE UNIQUE INDEX export_intents_active ON export_intents(spreadsheet_id, worksheet_id)
    WHERE state IN ('PREPARED', 'UNRESOLVED', 'ACKNOWLEDGED')`,
};

export const intentTriggers = {
  panel_created_at_immutable: `CREATE TRIGGER panel_created_at_immutable BEFORE UPDATE OF panel_created_at ON transactions
    WHEN NEW.panel_created_at IS NOT OLD.panel_created_at
    BEGIN SELECT RAISE(ABORT, 'Panel timestamp is immutable'); END`,
  protected_transaction_delete: `CREATE TRIGGER protected_transaction_delete BEFORE DELETE ON transactions
    WHEN OLD.export_status='pending' OR EXISTS (SELECT 1 FROM export_snapshots WHERE fingerprint=OLD.transaction_fingerprint)
    BEGIN SELECT RAISE(ABORT, 'Transaction has protected export evidence'); END`,
  snapshot_update_guard: `CREATE TRIGGER snapshot_update_guard BEFORE UPDATE ON export_snapshots
    BEGIN SELECT RAISE(ABORT, 'Export snapshot is immutable'); END`,
  snapshot_delete_guard: `CREATE TRIGGER snapshot_delete_guard BEFORE DELETE ON export_snapshots
    BEGIN SELECT RAISE(ABORT, 'Export snapshot is immutable'); END`,
  intent_update_guard: `CREATE TRIGGER intent_update_guard BEFORE UPDATE ON export_intents
    WHEN NEW.id IS NOT OLD.id OR NEW.spreadsheet_id IS NOT OLD.spreadsheet_id OR NEW.worksheet_id IS NOT OLD.worksheet_id
      OR NEW.worksheet_title IS NOT OLD.worksheet_title OR NEW.first_row IS NOT OLD.first_row
      OR NEW.last_row IS NOT OLD.last_row OR NEW.created_at IS NOT OLD.created_at
      OR NOT ((OLD.state='PREPARED' AND NEW.state IN ('UNRESOLVED','NOT_SENT'))
        OR (OLD.state='UNRESOLVED' AND NEW.state='ACKNOWLEDGED')
        OR (OLD.state='ACKNOWLEDGED' AND NEW.state='FINALIZED'))
    BEGIN SELECT RAISE(ABORT, 'Invalid export intent transition'); END`,
  intent_delete_guard: `CREATE TRIGGER intent_delete_guard BEFORE DELETE ON export_intents
    BEGIN SELECT RAISE(ABORT, 'Export intent is immutable'); END`,
  intent_row_insert_guard: `CREATE TRIGGER intent_row_insert_guard BEFORE INSERT ON export_intent_rows
    WHEN NOT EXISTS (SELECT 1 FROM export_intents i JOIN export_snapshots s ON s.fingerprint=NEW.fingerprint
      WHERE i.id=NEW.intent_id AND i.state='PREPARED' AND NEW.target_row BETWEEN i.first_row AND i.last_row
      AND i.spreadsheet_id=s.spreadsheet_id AND i.worksheet_id=s.worksheet_id AND i.worksheet_title=s.worksheet_title)
    BEGIN SELECT RAISE(ABORT, 'Invalid export intent membership'); END`,
  intent_row_update_guard: `CREATE TRIGGER intent_row_update_guard BEFORE UPDATE ON export_intent_rows
    BEGIN SELECT RAISE(ABORT, 'Export intent membership is immutable'); END`,
  intent_row_delete_guard: `CREATE TRIGGER intent_row_delete_guard BEFORE DELETE ON export_intent_rows
    BEGIN SELECT RAISE(ABORT, 'Export intent membership is immutable'); END`,
};
