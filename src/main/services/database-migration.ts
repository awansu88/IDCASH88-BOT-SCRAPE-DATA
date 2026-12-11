import Database from 'better-sqlite3';
import { getLogger } from './logger-service';

interface Migration {
  version: number;
  name: string;
  up: (db: Database.Database) => void;
}

const destinationColumns = ['spreadsheet_id', 'worksheet_id', 'worksheet_title', 'binding_version'];
const completeBinding = (prefix = '') => [
  `typeof(${prefix}spreadsheet_id) = 'text'`, `length(trim(${prefix}spreadsheet_id)) > 0`,
  `typeof(${prefix}worksheet_id) = 'integer'`, `${prefix}worksheet_id BETWEEN 0 AND 9007199254740991`,
  `${prefix}worksheet_title IS 'MASTER'`, `${prefix}binding_version IS 1`,
].join(' AND ');
const absentBinding = (prefix = '') => destinationColumns.map(column => `${prefix}${column} IS NULL`).join(' AND ');
const bindingTriggers = {
  destination_insert_guard: `CREATE TRIGGER destination_insert_guard BEFORE INSERT ON transactions
    WHEN NOT ((${absentBinding('NEW.')}) OR (${completeBinding('NEW.')}))
    BEGIN SELECT RAISE(ABORT, 'Invalid destination binding'); END`,
  destination_update_guard: `CREATE TRIGGER destination_update_guard BEFORE UPDATE OF ${destinationColumns.join(', ')} ON transactions
    WHEN NOT (
      (${destinationColumns.map(column => `NEW.${column} IS OLD.${column}`).join(' AND ')})
      OR (OLD.export_status = 'pending' AND NEW.export_status = 'pending'
        AND (${absentBinding('OLD.')}) AND (${completeBinding('NEW.')}))
    )
    BEGIN SELECT RAISE(ABORT, 'Destination binding is immutable'); END`,
};

export class DatabaseMigration {
  private migrations: Migration[] = [
    {
      version: 1,
      name: 'initial_schema',
      up: (db: Database.Database) => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_fingerprint TEXT NOT NULL UNIQUE,
            user_id TEXT NOT NULL,
            account_number TEXT NOT NULL,
            amount REAL NOT NULL,
            process_date TEXT NOT NULL,
            filter_profile TEXT NOT NULL,
            export_status TEXT NOT NULL DEFAULT 'pending',
            exported_at TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          
          CREATE INDEX IF NOT EXISTS idx_fingerprint ON transactions(transaction_fingerprint);
          CREATE INDEX IF NOT EXISTS idx_process_date ON transactions(process_date);
          CREATE INDEX IF NOT EXISTS idx_export_status ON transactions(export_status);
          CREATE INDEX IF NOT EXISTS idx_created_at ON transactions(created_at);
          
          CREATE TABLE IF NOT EXISTS app_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          
          CREATE TABLE IF NOT EXISTS schema_version (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
          
          INSERT OR IGNORE INTO schema_version (version) VALUES (1);
        `);
      }
    },
    {
      version: 2,
      name: 'transaction_destination_binding',
      up: db => {
        db.exec(`
          ALTER TABLE transactions ADD COLUMN spreadsheet_id TEXT;
          ALTER TABLE transactions ADD COLUMN worksheet_id INTEGER;
          ALTER TABLE transactions ADD COLUMN worksheet_title TEXT;
          ALTER TABLE transactions ADD COLUMN binding_version INTEGER;
        `);
        for (const sql of Object.values(bindingTriggers)) db.exec(sql);
      },
    },
  ];
  
  constructor(private db: Database.Database) {}
  
  async migrate(): Promise<void> {
    const logger = getLogger();
    const currentVersion = this.getCurrentVersion();
    logger.info(`Current database version: ${currentVersion}`);
    
    if (![0, 1, 2].includes(currentVersion)) throw new Error('Unsupported database schema version');
    if (currentVersion > 0) this.verifySchema(currentVersion);
    this.db.transaction(() => {
      for (const migration of this.migrations.filter(item => item.version > currentVersion)) {
        migration.up(this.db);
        this.db.prepare('UPDATE schema_version SET version = ?').run(migration.version);
      }
      this.verifySchema(2);
    })();
  }

  private verifySchema(version: number): void {
    const columns = this.db.pragma('table_info(transactions)') as { name: string; type: string; notnull: number; pk: number }[];
    const expected = { id: 'INTEGER', transaction_fingerprint: 'TEXT', user_id: 'TEXT',
      account_number: 'TEXT', amount: 'REAL', process_date: 'TEXT', filter_profile: 'TEXT',
      export_status: 'TEXT', exported_at: 'TEXT', created_at: 'TEXT' };
    const indexes = this.db.pragma('index_list(transactions)') as { name: string; unique: number; partial: number }[];
    const uniqueFingerprint = indexes.some(index => {
      if (!index.unique || index.partial) return false;
      const fields = this.db.prepare('SELECT name FROM pragma_index_info(?)').all(index.name) as { name: string }[];
      return fields.length === 1 && fields[0].name === 'transaction_fingerprint';
    });
    const hasTables = ['app_state', 'schema_version'].every(table => this.db.prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table));
    const legacy = Object.entries(expected).every(([name, type]) => columns.some(column =>
      column.name === name && column.type.toUpperCase() === type
      && (name === 'id' ? column.pk === 1 : name === 'exported_at' || column.notnull === 1)));
    const bindings = destinationColumns.every((name, index) => {
      const column = columns.find(item => item.name === name);
      return version === 1 ? !column : column && column.notnull === 0 && column.pk === 0
        && column.type.toUpperCase() === (index % 2 ? 'INTEGER' : 'TEXT');
    });
    if (!hasTables || !legacy || !uniqueFingerprint || !bindings) throw new Error('Unsupported destination migration schema');
    if (version === 2) {
      const actual = this.db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = ?");
      for (const [name, sql] of Object.entries(bindingTriggers)) {
        if ((actual.get(name) as { sql: string } | undefined)?.sql !== sql) throw new Error('Missing destination integrity guard');
      }
      if (this.db.prepare(`SELECT 1 FROM transactions WHERE NOT ((${absentBinding()}) OR (${completeBinding()})) LIMIT 1`).get()) {
        throw new Error('Invalid persisted destination binding');
      }
    }
  }

  private getCurrentVersion(): number {
    const tables = this.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    if (!tables.length) return 0;
    const versions = this.db.prepare('SELECT version FROM schema_version').all() as { version: number }[];
    if (versions.length !== 1 || versions[0].version === 0) throw new Error('Invalid database version metadata');
    return versions[0].version;
  }
}
