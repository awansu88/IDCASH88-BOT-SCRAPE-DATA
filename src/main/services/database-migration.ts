import { verifyDurableEvidence } from './durable-evidence-validation';
import Database from 'better-sqlite3';
import { intentIndexes, intentTables, intentTriggers } from './export-intent-schema';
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

const supportedTables = ['transactions', 'app_state', 'schema_version'] as const;
type SupportedTable = typeof supportedTables[number];

function schemaTokens(sql: string): string[] {
  // Tokenize SQLite DDL so comments and quoted literals cannot disguise constraints.
  const pattern = /--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|[a-z_][a-z_0-9]*|[^\s]/gi;
  return (sql.match(pattern) ?? []).filter(token => !token.startsWith('--') && !token.startsWith('/*'))
    .map(token => /^[a-z_]/i.test(token) ? token.toUpperCase() : token);
}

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
    {
      version: 3,
      name: 'snapshot_and_write_intent',
      up: db => {
        db.exec('ALTER TABLE transactions ADD COLUMN panel_created_at TEXT');
        for (const sql of Object.values({ ...intentTables, ...intentIndexes, ...intentTriggers })) db.exec(sql);
      },
    },
  ];
  
  constructor(private db: Database.Database) {}
  
  async migrate(): Promise<void> {
    const logger = getLogger();
    const currentVersion = this.getCurrentVersion();
    logger.info(`Current database version: ${currentVersion}`);
    
    if (![0, 1, 2, 3].includes(currentVersion)) throw new Error('Unsupported database schema version');
    if (currentVersion > 0 && currentVersion < 3) this.verifySchema(currentVersion);
    this.db.transaction(() => {
      for (const migration of this.migrations.filter(item => item.version > currentVersion)) {
        migration.up(this.db);
        this.db.prepare('UPDATE schema_version SET version = ?').run(migration.version);
        if (migration.version === 2) this.verifySchema(2);
      }
      this.verifySchema(3);
      verifyDurableEvidence(this.db);
    })();
  }

  private verifyAdditionalSchema(version: number): void {
    const tables = this.db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'")
      .all() as { name: string; sql: string }[];
    const addedTables = version === 3 ? Object.entries(intentTables) : [];
    if (tables.length !== supportedTables.length + addedTables.length
      || supportedTables.some(table => !tables.some(record => record.name === table))) {
      throw new Error('Unsupported database tables');
    }

    for (const [name, expected] of addedTables) {
      const actual = tables.find(table => table.name === name)?.sql;
      if (!actual || schemaTokens(actual).join(' ') !== schemaTokens(expected).join(' ')) {
        throw new Error('Unsupported export intent table');
      }
    }
    const indexes = this.db.prepare(`SELECT name, sql FROM sqlite_schema WHERE type='index' AND sql IS NOT NULL
      AND tbl_name IN ('export_snapshots','export_intents','export_intent_rows')`).all() as { name: string; sql: string }[];
    const expectedIndexes = version === 3 ? Object.entries(intentIndexes) : [];
    if (indexes.length !== expectedIndexes.length || expectedIndexes.some(([name, sql]) => !indexes.some(index =>
      index.name === name && schemaTokens(index.sql).join(' ') === schemaTokens(sql).join(' ')))) {
      throw new Error('Unsupported export intent indexes');
    }
    for (const { name, sql } of tables.filter(table => supportedTables.includes(table.name as SupportedTable))) {
      const tokens = schemaTokens(sql);
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (['CHECK', 'REFERENCES', 'FOREIGN', 'WITHOUT', 'STRICT', 'VIRTUAL'].includes(token)
          || (token === 'COLLATE' && tokens[i + 1] !== 'BINARY')
          || (token === 'CONFLICT' && tokens[i - 1] === 'ON' && tokens[i + 1] !== 'ABORT')) {
          throw new Error('Unsupported database constraints');
        }
      }
      this.verifyIndexes(name as SupportedTable);
    }

    const triggers = this.db.prepare("SELECT name, sql FROM sqlite_schema WHERE type='trigger'")
      .all() as { name: string; sql: string }[];
    const expected = version === 3 ? Object.entries({ ...bindingTriggers, ...intentTriggers })
      : version === 2 ? Object.entries(bindingTriggers) : [];
    if (triggers.length !== expected.length || expected.some(([name, sql]) => !triggers.some(trigger =>
      trigger.name === name && schemaTokens(trigger.sql).join(' ') === schemaTokens(sql).join(' ')))) {
      throw new Error('Unsupported database triggers');
    }
  }

  private verifyIndexes(table: SupportedTable): void {
    const indexes = this.db.prepare('SELECT name, origin, "unique", partial FROM pragma_index_list(?)')
      .all(table) as { name: string; origin: string; unique: number; partial: number }[];
    const columns = this.db.prepare('SELECT cid, name, coll FROM pragma_index_xinfo(?) WHERE key=1');
    for (const index of indexes) {
      const fields = columns.all(index.name) as { cid: number; name: string; coll: string }[];
      if (index.partial || !fields.length || fields.some(field => field.cid < 0 || field.coll !== 'BINARY')) {
        throw new Error('Unsupported database index');
      }
      if (!index.unique) continue;
      const allowedKey = table === 'transactions' ? 'transaction_fingerprint'
        : table === 'app_state' && index.origin === 'pk' ? 'key' : undefined;
      if (!allowedKey || fields.length !== 1 || fields[0].name !== allowedKey) {
        throw new Error('Unsupported database uniqueness constraint');
      }
    }
  }

  private verifySchema(version: number): void {
    type Column = { name: string; type: string; notnull: number; pk: number; dflt_value: string | null; hidden: number };
    const defaults = (value: string | null): string | null => {
      let text = value?.trim();
      while (text?.startsWith('(') && text.endsWith(')')) text = text.slice(1, -1).trim();
      if (text?.toUpperCase() === 'CURRENT_TIMESTAMP') return 'CURRENT_TIMESTAMP';
      return text ?? null;
    };
    const affinity = (declared: string): string => {
      const type = declared.toUpperCase();
      if (type.includes('INT')) return 'INTEGER';
      if (/CHAR|CLOB|TEXT/.test(type)) return 'TEXT';
      if (!type || type.includes('BLOB')) return 'BLOB';
      if (/REAL|FLOA|DOUB/.test(type)) return 'REAL';
      return 'NUMERIC';
    };
    const required = (table: string, primary: string,
      specification: Record<string, readonly [type: string, required: boolean, defaultValue?: string]>): Column[] => {
      const tableInfo = this.db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?")
        .get(table) as { sql: string } | undefined;
      const columns = this.db.prepare('SELECT * FROM pragma_table_xinfo(?)').all(table) as Column[];
      const primaryColumns = columns.filter(column => column.pk !== 0);
      if (!tableInfo || primaryColumns.length !== 1 || primaryColumns[0].name !== primary
        || !Object.entries(specification).every(([name, [type, notnull, defaultValue]]) => columns.some(column =>
          column.name === name && column.hidden === 0 && affinity(column.type) === type
          && (name !== primary || type !== 'INTEGER' || column.type.toUpperCase() === 'INTEGER')
          && (name === primary || Boolean(column.notnull) === notnull) && defaults(column.dflt_value) === (defaultValue ?? null)))) {
        throw new Error('Unsupported destination migration schema');
      }
      return columns;
    };
    this.verifyAdditionalSchema(version);
    const columns = required('transactions', 'id', {
      id: ['INTEGER', false], transaction_fingerprint: ['TEXT', true], user_id: ['TEXT', true],
      account_number: ['TEXT', true], amount: ['REAL', true], process_date: ['TEXT', true],
      filter_profile: ['TEXT', true], export_status: ['TEXT', true, "'pending'"],
      exported_at: ['TEXT', false], created_at: ['TEXT', true, 'CURRENT_TIMESTAMP'],
    });
    const state = required('app_state', 'key', {
      key: ['TEXT', false], value: ['TEXT', true], updated_at: ['TEXT', true, 'CURRENT_TIMESTAMP'],
    });
    const versions = required('schema_version', 'version', {
      version: ['INTEGER', false], applied_at: ['TEXT', true, 'CURRENT_TIMESTAMP'],
    });
    if (columns.length !== (version === 3 ? 15 : version === 2 ? 14 : 10) || state.length !== 3 || versions.length !== 2) {
      throw new Error('Unsupported additional database columns');
    }
    const appStateKey = this.db.prepare(`SELECT i.partial, x.name, x.coll
      FROM pragma_index_list('app_state') i, pragma_index_xinfo(i.name) x
      WHERE i.origin='pk' AND x.key=1`).all() as { partial: number; name: string; coll: string }[];
    if (appStateKey.length !== 1 || appStateKey[0].partial || appStateKey[0].name !== 'key' || appStateKey[0].coll !== 'BINARY') {
      throw new Error('Unsupported app state key');
    }
    const indexes = this.db.pragma('index_list(transactions)') as { name: string; unique: number; partial: number }[];
    const uniqueFingerprint = indexes.some(index => {
      if (!index.unique || index.partial) return false;
      const fields = this.db.prepare('SELECT name, coll FROM pragma_index_xinfo(?) WHERE key=1')
        .all(index.name) as { name: string; coll: string }[];
      return fields.length === 1 && fields[0].name === 'transaction_fingerprint' && fields[0].coll === 'BINARY';
    });
    const bindings = destinationColumns.every((name, index) => {
      const column = columns.find(item => item.name === name);
      return version === 1 ? !column : column && column.notnull === 0 && column.pk === 0
        && column.hidden === 0 && column.dflt_value === null
        && column.type.toUpperCase() === (index % 2 ? 'INTEGER' : 'TEXT');
    });
    if (indexes.some(index => (index as { origin?: string }).origin === 'pk') || !uniqueFingerprint || !bindings || this.getCurrentVersion() !== version) {
      throw new Error('Unsupported destination migration schema');
    }
    if (version === 3) {
      const panel = columns.find(column => column.name === 'panel_created_at');
      if (!panel || panel.type.toUpperCase() !== 'TEXT' || panel.hidden || panel.pk || panel.notnull || panel.dflt_value !== null) {
        throw new Error('Unsupported panel timestamp column');
      }
      if (['export_snapshots', 'export_intents', 'export_intent_rows'].some(table =>
        this.db.pragma('foreign_key_check(' + table + ')', { simple: true }) !== undefined)) {
        throw new Error('Invalid export intent references');
      }
    }
    if (version >= 2) {
      if (this.db.prepare(`SELECT 1 FROM transactions WHERE NOT ((${absentBinding()}) OR (${completeBinding()})) LIMIT 1`).get()) {
        throw new Error('Invalid persisted destination binding');
      }
    }
  }

  private getCurrentVersion(): number {
    const tables = this.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'").all();
    if (!tables.length) return 0;
    const versions = this.db.prepare('SELECT version FROM schema_version').all() as { version: number }[];
    if (versions.length !== 1 || versions[0].version === 0) throw new Error('Invalid database version metadata');
    return versions[0].version;
  }
}
