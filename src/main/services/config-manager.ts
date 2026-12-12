import fs from 'fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { AppConfig } from '../../types/config';
import { FilterProfile } from '../../types/filter-profile';
import { GoogleSheetsConfig } from '../../types/google-sheets';
import { AppDirectoryManager } from './app-directory-manager';
import { DEFAULT_CONFIG } from '../../utils/constants';
import {
  ConfigurationIntegrityError, ConfigurationCommitUnknown, decodeGeneration, digestConfigurationBytes, encodeGeneration, generationFilename,
  publishConfigurationFile, readOptional,
} from './configuration-generation';

interface ConfigurationValues {
  appConfig: AppConfig;
  filterProfiles: FilterProfile[];
  googleSheets: GoogleSheetsConfig | null;
}
interface Generation extends ConfigurationValues {
  version: 1;
  credentialDigest: string | null;
}

export type ConfigurationChanges = Partial<ConfigurationValues>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function validateImportedSettings(changes: unknown): asserts changes is ConfigurationChanges {
  if (!isRecord(changes)) throw new ConfigurationIntegrityError();
  const { appConfig, filterProfiles, googleSheets } = changes;
  if (appConfig !== undefined && (!isRecord(appConfig) ||
    !['monitoring', 'features', 'browser', 'database', 'logging'].every(key => isRecord(appConfig[key])))) {
    throw new ConfigurationIntegrityError();
  }
  if (isRecord(appConfig)) {
    for (const [section, defaults] of Object.entries(DEFAULT_CONFIG)) {
      const actual = appConfig[section] as Record<string, unknown>;
      for (const [field, fallback] of Object.entries(defaults)) {
        if (actual[field] === undefined) continue; // Earlier releases may omit newly added optional keys.
        if (typeof actual[field] !== typeof fallback || (typeof fallback === 'number' && !Number.isFinite(actual[field]))) {
          throw new ConfigurationIntegrityError();
        }
      }
    }
    const monitoring = appConfig.monitoring as Record<string, unknown>;
    if ((monitoring.sourceMode !== undefined && !['AUTO', 'FAST', 'LEGACY'].includes(String(monitoring.sourceMode)))
      || (monitoring.exportStrategy !== undefined && !['PER_PAGE', 'BATCHED'].includes(String(monitoring.exportStrategy)))
      || (appConfig.panelUrl !== undefined && typeof appConfig.panelUrl !== 'string')) {
      throw new ConfigurationIntegrityError();
    }
  }
  if (filterProfiles !== undefined && (!Array.isArray(filterProfiles) || !filterProfiles.every(profile =>
    isRecord(profile) && typeof profile.id === 'string' && typeof profile.name === 'string'
    && typeof profile.enabled === 'boolean' && Number.isFinite(profile.priority))
    || new Set(filterProfiles.map(profile => profile.id)).size !== filterProfiles.length)) {
    throw new ConfigurationIntegrityError();
  }
  if (googleSheets !== undefined && (!isRecord(googleSheets)
    || typeof googleSheets.spreadsheetId !== 'string' || !googleSheets.spreadsheetId.trim()
    || typeof googleSheets.credentialJsonPath !== 'string' || !googleSheets.credentialJsonPath.trim()
    || (googleSheets.worksheetName !== undefined && googleSheets.worksheetName !== 'MASTER'))) {
    throw new ConfigurationIntegrityError();
  }
}

export class ConfigManager {
  private uncertain = false;
  private stagesChecked = false;

  constructor(private appDirManager: AppDirectoryManager) {}

  private get generationPath(): string {
    return path.join(path.dirname(this.appDirManager.getGoogleSheetsConfigPath()), generationFilename);
  }

  private cleanInterruptedStages(): void {
    if (this.stagesChecked) return;
    this.stagesChecked = true;
    const directory = path.dirname(this.generationPath);
    try {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isFile() && /^\.configuration-stage-[0-9a-f-]{36}$/.test(entry.name)) {
          try { fs.unlinkSync(path.join(directory, entry.name)); } catch { /* Private and never authoritative. */ }
        }
      }
    } catch { /* No staging directory on a fresh installation. */ }
  }

  private current(): { value: Generation; revision: string } {
    if (this.uncertain) throw new ConfigurationIntegrityError();
    try {
      const bytes = readOptional(this.generationPath);
      const fence = readOptional(this.generationPath + '.installed');
      if (fence && fence.toString() !== '1') throw new ConfigurationIntegrityError();
      if (bytes) {
        const value = decodeGeneration<Generation>(bytes);
        if (value.version !== 1 || !isRecord(value.appConfig) || !Array.isArray(value.filterProfiles)
          || !Object.prototype.hasOwnProperty.call(value, 'googleSheets')) throw new ConfigurationIntegrityError();
        validateImportedSettings({
          appConfig: value.appConfig, filterProfiles: value.filterProfiles,
          ...(value.googleSheets === null ? {} : { googleSheets: value.googleSheets }),
        });
        if (value.credentialDigest !== null) {
          if (typeof value.credentialDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.credentialDigest)
            || !value.googleSheets || path.dirname(value.googleSheets.credentialJsonPath) !== path.dirname(this.generationPath)
            || !/^configuration-credential-[0-9a-f-]{36}\.json$/.test(path.basename(value.googleSheets.credentialJsonPath))
            || digestConfigurationBytes(fs.readFileSync(value.googleSheets.credentialJsonPath)) !== value.credentialDigest) {
            throw new ConfigurationIntegrityError();
          }
        }
        this.cleanInterruptedStages();
        return { value, revision: digestConfigurationBytes(bytes) };
      }

      if (fence) throw new ConfigurationIntegrityError();
      const read = <T>(filename: string, fallback: T): T => {
        const legacy = readOptional(filename);
        try { return legacy ? JSON.parse(legacy.toString('utf8')) as T : fallback; }
        catch { return fallback; }
      };
      const value: Generation = { version: 1, credentialDigest: null,
        appConfig: read(this.appDirManager.getAppConfigPath(), { version: '1.0.0', ...DEFAULT_CONFIG }),
        filterProfiles: read(this.appDirManager.getFilterProfilesPath(), []),
        googleSheets: read(this.appDirManager.getGoogleSheetsConfigPath(), null),
      };
      this.cleanInterruptedStages();
      return { value, revision: digestConfigurationBytes(JSON.stringify(value)) };
    } catch {
      throw new ConfigurationIntegrityError();
    }
  }

  loadConfiguration(): ConfigurationValues & { revision: string } {
    const { value, revision } = this.current();
    const { appConfig, filterProfiles, googleSheets } = value;
    if (googleSheets?.lastConnectionTest) googleSheets.lastConnectionTest = new Date(googleSheets.lastConnectionTest);
    return { appConfig, filterProfiles, googleSheets, revision };
  }

  prepareAppConfig(config: AppConfig): AppConfig {
    return {
      ...config,
      version: config.version ?? '1.0.0',
      monitoring: { ...DEFAULT_CONFIG.monitoring, ...config.monitoring },
      browser: { ...DEFAULT_CONFIG.browser, ...config.browser },
      database: { ...DEFAULT_CONFIG.database, ...config.database },
      logging: { ...DEFAULT_CONFIG.logging, ...config.logging },
      features: { ...DEFAULT_CONFIG.features, ...config.features },
    };
  }

  loadOperationalConfiguration(): ConfigurationValues & { credentialDigest: string | null } {
    const { value } = this.current();
    const { appConfig, filterProfiles, googleSheets, credentialDigest } = value;
    return { appConfig, filterProfiles, googleSheets, credentialDigest };
  }

  commitConfiguration(changes: ConfigurationChanges, expectedRevision?: string, verifiedCredential?: Buffer): void {
    try { this.commit(changes, expectedRevision, verifiedCredential); }
    catch (error) {
      if (error instanceof ConfigurationCommitUnknown) {
        this.uncertain = true;
        throw error;
      }
      if (error instanceof ConfigurationIntegrityError) throw error;
      throw new Error('Configuration could not be committed');
    }
  }

  private commit(changes: ConfigurationChanges, expectedRevision?: string, verifiedCredential?: Buffer): void {
    const { value, revision } = this.current();
    if (expectedRevision !== undefined && revision !== expectedRevision) throw new Error('Configuration changed before commit');
    const next: Generation = { ...value, ...changes };
    if (!verifiedCredential && changes.googleSheets && changes.googleSheets.credentialJsonPath !== value.googleSheets?.credentialJsonPath) {
      throw new ConfigurationIntegrityError();
    }
    validateImportedSettings({
      appConfig: next.appConfig, filterProfiles: next.filterProfiles,
      ...(next.googleSheets === null ? {} : { googleSheets: next.googleSheets }),
    });
    if (!verifiedCredential && next.googleSheets && value.credentialDigest === null) {
      // Seal the existing legacy credential on enrollment, even for a subset save.
      verifiedCredential = fs.readFileSync(next.googleSheets.credentialJsonPath);
      const legacy = JSON.parse(verifiedCredential.toString('utf8'));
      if (typeof legacy.client_email !== 'string' || typeof legacy.private_key !== 'string'
        || !legacy.client_email || !legacy.private_key || (legacy.type !== undefined && legacy.type !== 'service_account')) {
        throw new ConfigurationIntegrityError();
      }
    }
    if (verifiedCredential) {
      if (!next.googleSheets) throw new ConfigurationIntegrityError();
      const digest = digestConfigurationBytes(verifiedCredential);
      const prior = value.credentialDigest === digest ? value.googleSheets?.credentialJsonPath : undefined;
      const target = prior ?? path.join(path.dirname(this.generationPath), 'configuration-credential-' + randomUUID() + '.json');
      if (!prior) publishConfigurationFile(target, verifiedCredential);
      next.credentialDigest = digest;
      next.googleSheets = { ...next.googleSheets, credentialJsonPath: target };
    } else if (changes.googleSheets === null) {
      next.credentialDigest = null;
    }
    if (!readOptional(this.generationPath + '.installed')) {
      // Establish the previous generation before installing the fail-closed fence.
      publishConfigurationFile(this.generationPath, encodeGeneration(value));
      publishConfigurationFile(this.generationPath + '.installed', Buffer.from('1'));
    }
    publishConfigurationFile(this.generationPath, encodeGeneration(next));
  }

  assertLegacyConfigurationRestoreSafe(): void {
    this.current();
    if (readOptional(this.generationPath)) throw new Error('Configuration restore requires a compatible recovery procedure');
  }

  async loadAppConfig(): Promise<AppConfig> {
    const appConfig = this.loadConfiguration().appConfig;
    const legacy = this.appDirManager.getAppConfigPath();
    if (!readOptional(this.generationPath) && !readOptional(legacy)) {
      publishConfigurationFile(legacy, Buffer.from(JSON.stringify(appConfig, null, 2)));
    }
    return appConfig;
  }
  async loadFilterProfiles(): Promise<FilterProfile[]> { return this.loadConfiguration().filterProfiles; }
  async loadGoogleSheetsConfig(): Promise<GoogleSheetsConfig | null> { return this.loadConfiguration().googleSheets; }
  async saveAppConfig(appConfig: AppConfig): Promise<void> { this.commitConfiguration({ appConfig }); }
  async saveFilterProfiles(filterProfiles: FilterProfile[]): Promise<void> { this.commitConfiguration({ filterProfiles }); }
  async saveGoogleSheetsConfig(googleSheets: GoogleSheetsConfig): Promise<void> { this.commitConfiguration({ googleSheets }); }
}
