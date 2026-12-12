import fs from 'fs';
import path from 'path';
import { createHash, randomUUID } from 'node:crypto';

export const generationFilename = 'configuration-generation.json';

export function digestConfigurationBytes(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export class ConfigurationIntegrityError extends Error {
  constructor() { super('Committed configuration could not be verified'); }
}

export class ConfigurationCommitUnknown extends Error {
  constructor() { super('Configuration commit outcome could not be verified'); }
}

export function readOptional(file: string): Buffer | undefined {
  try { return fs.readFileSync(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

function flushDirectory(directory: string): void {
  // Node cannot portably open and fsync a directory on Windows.
  if (process.platform === 'win32') return;
  const handle = fs.openSync(directory, 'r');
  try { fs.fsyncSync(handle); }
  finally { fs.closeSync(handle); }
}

export function publishConfigurationFile(file: string, bytes: Buffer): void {
  const directory = path.dirname(file);
  const stage = path.join(directory, '.configuration-stage-' + randomUUID());
  const fd = fs.openSync(stage, 'wx', 0o600);
  let renamed = false;
  try {
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(stage, file);
    renamed = true;
    flushDirectory(directory);
  } catch (error) {
    if (renamed) throw new ConfigurationCommitUnknown();
    let visible: Buffer | undefined;
    try { visible = readOptional(file); }
    catch { throw new ConfigurationCommitUnknown(); }
    if (visible?.equals(bytes)) throw new ConfigurationCommitUnknown();
    throw error;
  } finally {
    if (!renamed) {
      try { fs.unlinkSync(stage); } catch { /* Unpublished temporary files are never authoritative. */ }
    }
  }
}

export function encodeGeneration<T>(value: T): Buffer {
  const contents = JSON.stringify(value);
  return Buffer.from(JSON.stringify({ contents, checksum: digestConfigurationBytes(contents) }));
}

export function decodeGeneration<T>(bytes: Buffer): T {
  const { contents, checksum } = JSON.parse(bytes.toString('utf8'));
  if (typeof contents !== 'string' || checksum !== digestConfigurationBytes(contents)) throw new ConfigurationIntegrityError();
  return JSON.parse(contents) as T;
}
