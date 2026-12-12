import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type { AppDirectoryManager } from './app-directory-manager';

// A directory rename commits the pair. Until then every moved original
// remains in the journal. Recovery can itself be interrupted and repeated.
export function restoreJournal(dirs: AppDirectoryManager) {
  const root = path.join(dirs.getBaseDir(), '.restore-pending');
  const database = dirs.getDatabasePath();
  const config = dirs.getConfigDir();
  const oldDb = path.join(root, 'original.db');
  const oldConfig = path.join(root, 'original-config');

  function retire() {
    const retired = root + '-retired-' + randomUUID();
    fs.renameSync(root, retired);
    try { fs.rmSync(retired, { recursive: true }); } catch { /* Never replay retired journals. */ }
  }

  function recover() {
    if (!fs.existsSync(root)) return;
    if (!fs.lstatSync(root).isDirectory()) throw new Error('Invalid restore journal');
    if (fs.existsSync(oldConfig)) {
      // Startup recreates config even if a previous replay already moved it aside.
      if (fs.existsSync(config)) fs.renameSync(config, path.join(root, 'discard-config-' + randomUUID()));
      fs.renameSync(oldConfig, config);
    }
    if (fs.existsSync(oldDb)) {
      if (fs.existsSync(database)) fs.renameSync(database, path.join(root, 'discard.db'));
      fs.renameSync(oldDb, database);
    }
    retire();
  }

  function install(candidate: string, settings?: string) {
    for (const suffix of ['-wal', '-shm', '-journal']) {
      if (fs.existsSync(database + suffix)) throw new Error('Database sidecars still active');
    }
    fs.mkdirSync(root, { mode: 0o700 });
    fs.renameSync(database, oldDb);
    fs.renameSync(candidate, database);
    if (settings) {
      fs.renameSync(config, oldConfig);
      fs.renameSync(settings, config);
    }
    retire();
  }
  return { recover, install };
}
