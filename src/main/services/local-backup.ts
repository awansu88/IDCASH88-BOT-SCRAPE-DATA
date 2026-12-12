import fs from 'fs';
import path from 'path';
import { createHash, randomUUID } from 'crypto';
import Database from 'better-sqlite3';
import type { AppDirectoryManager } from './app-directory-manager';
import type { SQLiteService } from './sqlite-service';
import { ConfigManager, validateImportedSettings } from './config-manager';
import { decodeGeneration, digestConfigurationBytes as digest, encodeGeneration, generationFilename } from './configuration-generation';
import { DatabaseMigration } from './database-migration';
import { restoreJournal } from './restore-journal';

type Mode = 'db-only' | 'full';
type Settings = ReturnType<ConfigManager['loadOperationalConfiguration']> & { version: number };
const dbName = 'monitoring.db';

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Incompatible or incomplete local backup');
}

function read(file: string) {
  requireValid(fs.lstatSync(file).isFile());
  return fs.readFileSync(file);
}

function write(file: string, data: Buffer | string) {
  fs.writeFileSync(file, data, { flag: 'wx', mode: 0o600 });
}

function databaseHash(file: string) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    for (;;) {
      const count = fs.readSync(fd, buffer);
      if (!count) return hash.digest('hex');
      hash.update(buffer.subarray(0, count));
    }
  } finally { fs.closeSync(fd); }
}

function validate(value: Settings) {
  requireValid(value.version === 1 && value.appConfig && Array.isArray(value.filterProfiles));
  validateImportedSettings({ appConfig: value.appConfig, filterProfiles: value.filterProfiles,
    ...(value.googleSheets === null ? {} : { googleSheets: value.googleSheets }) });
  requireValid(value.googleSheets === null ? value.credentialDigest === null :
    value.googleSheets && /^[a-f0-9]{64}$/.test(value.credentialDigest ?? ''));
}

function credential(value: Settings, file: string) {
  const bytes = read(file);
  requireValid(digest(bytes) === value.credentialDigest);
  const key = JSON.parse(bytes.toString());
  requireValid(typeof key.private_key === 'string' && key.private_key && typeof key.client_email === 'string'
    && key.client_email && (!key.type || key.type === 'service_account')
    && (!value.googleSheets?.serviceAccountEmail || key.client_email === value.googleSheets.serviceAccountEmail));
  return bytes;
}

// Include only authoritative settings and their one referenced credential.
// A backup never supplies a filesystem path to read outside the archive.
function archiveConfiguration(manager: ConfigManager, folder?: string) {
  const value: Settings = { version: 1, ...manager.loadOperationalConfiguration() };
  if (folder) fs.mkdirSync(folder, { mode: 0o700 });
  if (value.googleSheets) {
    const file = value.googleSheets.credentialJsonPath;
    if (value.credentialDigest === null) value.credentialDigest = digest(read(file));
    const bytes = credential(value, file);
    value.googleSheets = { ...value.googleSheets, credentialJsonPath: 'credential.json' };
    if (folder) write(path.join(folder, 'credential.json'), bytes);
  }
  validate(value);
  const encoded = encodeGeneration(value);
  if (folder) {
    write(path.join(folder, generationFilename), encoded);
    write(path.join(folder, generationFilename + '.installed'), '1');
  }
  return { hash: digest(encoded), sheet: value.googleSheets?.spreadsheetId };
}

function stageConfiguration(folder: string, hash: string, target: string, live: string) {
  requireValid(fs.lstatSync(folder).isDirectory());
  const file = path.join(folder, generationFilename);
  const encoded = read(file);
  requireValid(digest(encoded) === hash && read(file + '.installed').toString() === '1');
  const value = decodeGeneration<Settings>(encoded);
  validate(value);
  // Keep local UI state, cache and unrelated files. Only the generation
  // and its fence are replaced. Never overlay arbitrary archive entries.
  fs.cpSync(live, target, { recursive: true, verbatimSymlinks: true, filter: source =>
    ![generationFilename, generationFilename + '.installed'].includes(path.relative(live, source)) });
  if (value.googleSheets) {
    requireValid(value.googleSheets.credentialJsonPath === 'credential.json');
    const name = 'configuration-credential-' + randomUUID() + '.json';
    write(path.join(target, name), credential(value, path.join(folder, 'credential.json')));
    value.googleSheets.credentialJsonPath = path.join(live, name);
  }
  write(path.join(target, generationFilename), encodeGeneration(value));
  write(path.join(target, generationFilename + '.installed'), '1');
  return value.googleSheets?.spreadsheetId;
}

async function checkDatabase(file: string, sheet?: string) {
  const db = new Database(file, { fileMustExist: true });
  try {
    requireValid(db.pragma('integrity_check', { simple: true }) === 'ok');
    requireValid(db.prepare('SELECT version FROM schema_version').get());
    await new DatabaseMigration(db).migrate();
    requireValid(!db.prepare('PRAGMA foreign_key_check').get());
    requireValid(!db.prepare(`SELECT 1 FROM transactions WHERE export_status='pending' GROUP BY spreadsheet_id
      HAVING count(DISTINCT worksheet_id) > 1 LIMIT 1`).get());
    requireValid(!db.prepare(`SELECT 1 FROM transactions WHERE export_status='pending'
      AND spreadsheet_id IS NOT NULL AND spreadsheet_id IS NOT ? LIMIT 1`).get(sheet ?? null));
    requireValid(db.pragma('journal_mode = DELETE', { simple: true }) === 'delete');
  } finally { db.close(); }
}

export class LocalBackup {
  constructor(private dirs: AppDirectoryManager, private sqlite: SQLiteService, private manager: ConfigManager) {}

  async create(mode: Mode, version: string, stamp: string) {
    requireValid(mode === 'full' || mode === 'db-only');
    const db = this.sqlite.getDb();
    requireValid(db);
    const base = this.dirs.getBackupsDir();
    const stage = fs.mkdtempSync(path.join(base, '.backup-'));
    try {
      const file = path.join(stage, dbName);
      await db.backup(file);
      const config = archiveConfiguration(this.manager, mode === 'full' ? path.join(stage, 'config') : undefined);
      await checkDatabase(file, config.sheet);
      if (mode === 'full') {
        fs.cpSync(this.dirs.getLogsDir(), path.join(stage, 'logs'), { recursive: true,
          filter: source => !fs.lstatSync(source).isSymbolicLink() });
      }
      const manifest = { format: 1, mode, version, createdAt: new Date().toISOString(),
        database: databaseHash(file), configuration: config.hash, contents: fs.readdirSync(stage) };
      write(path.join(stage, 'manifest.json'), JSON.stringify(manifest));
      const dst = path.join(base, 'Backup_' + stamp + '_' + randomUUID() + (mode === 'full' ? '_full' : '_db'));
      fs.renameSync(stage, dst);
      return { path: dst };
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }

  async restore(folder: string) {
    requireValid(fs.lstatSync(folder).isDirectory());
    const manifest = JSON.parse(read(path.join(folder, 'manifest.json')).toString());
    const full = manifest.mode === 'full';
    requireValid(full || manifest.mode === 'db-only');
    const legacy = manifest.format === undefined && !full && manifest.contents?.length === 1
      && manifest.contents[0] === dbName && typeof manifest.version === 'string' && typeof manifest.createdAt === 'string'
      && manifest.database === undefined && manifest.configuration === undefined;
    requireValid(legacy || (manifest.format === 1 && typeof manifest.version === 'string'
      && Number.isFinite(Date.parse(manifest.createdAt)) && Array.isArray(manifest.contents)
      && manifest.contents.includes(dbName) && manifest.contents.includes('config') === full
      && fs.existsSync(path.join(folder, 'config')) === full));
    const stage = fs.mkdtempSync(path.join(this.dirs.getBaseDir(), '.restore-stage-'));
    try {
      const file = path.join(stage, dbName);
      const source = path.join(folder, dbName);
      for (const suffix of ['-wal', '-shm', '-journal']) requireValid(!fs.existsSync(source + suffix));
      requireValid(fs.lstatSync(source).isFile());
      fs.copyFileSync(source, file, fs.constants.COPYFILE_EXCL);
      requireValid(legacy || databaseHash(file) === manifest.database);
      const target = path.join(stage, 'config');
      const current = archiveConfiguration(this.manager);
      if (!full && !legacy) requireValid(current.hash === manifest.configuration);
      const sheet = full ? stageConfiguration(path.join(folder, 'config'), manifest.configuration,
        target, this.dirs.getConfigDir()) : current.sheet;
      await checkDatabase(file, sheet);
      this.sqlite.assertBackupRestoreSafe();
      const journal = restoreJournal(this.dirs);
      this.sqlite.close();
      try { journal.install(file, full ? target : undefined); }
      catch (error) {
        journal.recover();
        await this.sqlite.initialize();
        throw error;
      }
    } finally {
      try { fs.rmSync(stage, { recursive: true, force: true }); } catch { /* Private, never authoritative. */ }
    }
  }
}
