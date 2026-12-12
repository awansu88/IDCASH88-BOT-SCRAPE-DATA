import { ConfigurationCommitUnknown, digestConfigurationBytes } from './services/configuration-generation';
import { validateImportedSettings } from './services/config-manager';
import { ipcMain, dialog } from 'electron';
import { MonitoringEngine } from './services/monitoring-engine';
import { PlaywrightService } from './services/playwright-service';
import { GoogleSheetsService } from './services/google-sheets-service';
import { FilterManager } from './services/filter-manager';
import { ConfigManager } from './services/config-manager';
import { SQLiteService } from './services/sqlite-service';
import { AppDirectoryManager } from './services/app-directory-manager';
import { MaintenanceService } from './services/maintenance-service';
import { ResetService } from './services/reset-service';
import { WindowManager } from './window-manager';
import { getLogger } from './services/logger-service';

interface Services {
  monitoringEngine: MonitoringEngine;
  playwrightService: PlaywrightService;
  googleSheetsService: GoogleSheetsService;
  filterManager: FilterManager;
  configManager: ConfigManager;
  sqliteService: SQLiteService;
  appDirManager: AppDirectoryManager;
  maintenanceService: MaintenanceService;
  resetService: ResetService;
  windowManager: WindowManager;
}

export function registerIPCHandlers(services: Services) {
  const logger = getLogger();
  
  // Set up monitoring callbacks to broadcast to renderer
  services.monitoringEngine.setStateChangeCallback((state) => {
    services.windowManager.sendToRenderer('monitoring:state-changed', state);
  });
  
  services.monitoringEngine.setStatsUpdateCallback((stats) => {
    services.windowManager.sendToRenderer('monitoring:stats-updated', stats);
  });
  
  const exclusive = <Args extends unknown[], Result>(handler: (...args: Args) => Promise<Result>) =>
    async (...args: Args) => {
      if (services.maintenanceService?.restartRequired) {
        return { success: false, error: 'Restart required after database restore' };
      }
      try { return await services.monitoringEngine.runExclusive(() => handler(...args)); }
      catch (error: any) { return { success: false, error: error.message }; }
    };

  // Monitoring
  ipcMain.handle('monitoring:start', async (_, panelUrl: string) => {
    try {
      await services.monitoringEngine.startMonitoring(panelUrl);
      return { success: true };
    } catch (error: any) {
      logger.error('Failed to start monitoring', error);
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('monitoring:stop', async () => {
    try {
      await services.monitoringEngine.stopMonitoring();
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('monitoring:validate-prerun', async () => {
    try {
      const validation = await services.monitoringEngine.validatePreRunChecks();
      return { success: true, data: validation };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('monitoring:get-stats', async () => {
    try {
      return { success: true, data: services.monitoringEngine.getExportStats() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  // Browser
  ipcMain.handle('browser:launch', exclusive(async (_, panelUrl?: string) => {
    try {
      await services.playwrightService.launch(panelUrl);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  ipcMain.handle('browser:close', exclusive(async () => {
    try {
      await services.playwrightService.close();
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  ipcMain.handle('browser:check-login', async () => {
    try {
      const result = await services.playwrightService.validateSession();
      return { success: true, data: result };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  // Google Sheets
  ipcMain.handle('google:browse-credential', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select Google Service Account JSON',
        filters: [{ name: 'JSON Files', extensions: ['json'] }],
        properties: ['openFile']
      });
      
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, canceled: true };
      }
      
      return { success: true, data: result.filePaths[0] };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('google:save-config', exclusive(async (_, sourceCredPath: string, spreadsheetId: string) => {
    let failure = 'Export destination could not be verified.';
    try {
      const current = services.configManager.loadConfiguration();
      const credential = fs2.readFileSync(sourceCredPath) as Buffer;
      const destination = await services.googleSheetsService.verifyConfigurationDestination(credential, spreadsheetId);
      failure = 'Export destination is blocked by pending work.';
      services.sqliteService.assertConfigurationDestination(destination);
      failure = 'Google Sheets configuration could not be saved.';
      
      const config = {
        credentialJsonPath: sourceCredPath,
        spreadsheetId,
        worksheetName: 'MASTER' as const,
        serviceAccountEmail: '',
        spreadsheetTitle: null,
        isConnected: false,
        headersValidated: false,
        headersInitialized: false,
        lastConnectionTest: null,
        lastError: null
      };
      
      services.configManager.commitConfiguration({ googleSheets: config }, current.revision, credential);
      return { success: true };
    } catch (error) {
      if (error instanceof ConfigurationCommitUnknown) failure = error.message;
      logger.warn(failure);
      return { success: false, error: failure };
    }
  }));
  
  ipcMain.handle('google:test-connection', exclusive(async (_, credPath: string, spreadsheetId: string) => {
    try {
      const current = services.configManager.loadConfiguration();
      const credential = fs2.readFileSync(credPath) as Buffer;
      const result = await services.googleSheetsService.testConnection(credential, spreadsheetId,
        destination => services.sqliteService.assertConfigurationDestination(destination));
      
      if (result.success) {
        const config = current.googleSheets;
        if (config?.spreadsheetId === spreadsheetId
          && digestConfigurationBytes(credential) === digestConfigurationBytes(fs2.readFileSync(config.credentialJsonPath))) {
          config.isConnected = true;
          config.headersValidated = true;
          config.spreadsheetTitle = result.spreadsheetTitle || null;
          config.serviceAccountEmail = result.serviceAccountEmail || '';
          config.lastConnectionTest = new Date();
          config.lastError = null;
          services.configManager.commitConfiguration({ googleSheets: config }, current.revision, credential);
        }
      }
      
      return { success: true, data: result };
    } catch (error) {
      const failure = error instanceof ConfigurationCommitUnknown ? error.message : 'Google Sheets connection settings could not be updated.';
      logger.warn(failure);
      return { success: false, error: failure };
    }
  }));
  
  ipcMain.handle('google:load-config', async () => {
    try {
      const config = await services.configManager.loadGoogleSheetsConfig();
      return { success: true, data: config };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  // Filters
  ipcMain.handle('filters:get-all', async () => {
    try {
      return { success: true, data: await services.configManager.loadFilterProfiles() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('filters:create', exclusive(async (_, profile) => {
    try {
      const created = await services.filterManager.createProfile(profile);
      return { success: true, data: created };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  ipcMain.handle('filters:update', exclusive(async (_, id: string, updates) => {
    try {
      await services.filterManager.updateProfile(id, updates);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  ipcMain.handle('filters:delete', exclusive(async (_, id: string) => {
    try {
      await services.filterManager.deleteProfile(id);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  // Config
  ipcMain.handle('config:get-app', async () => {
    try {
      return { success: true, data: await services.configManager.loadAppConfig() };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });
  
  ipcMain.handle('config:save-app', exclusive(async (_, config) => {
    try {
      await services.configManager.saveAppConfig(config);
      // Propagate the diagnostic-logging toggle to the running logger so the
      // operator sees the effect immediately, without an app restart.
      try {
        const enabled = config?.features?.diagnosticLogging === true;
        getLogger().setDiagEnabled(enabled);
        getLogger().info(`Diagnostic Logging: ${enabled ? 'ENABLED' : 'disabled'} (via Settings save)`);
      } catch { /* logger not ready — will pick up on next boot */ }
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }));
  
  // Logs
  ipcMain.handle('logs:get-recent', async (_, limit?: number) => {
    try {
      return { success: true, data: getLogger().getRecent(limit) };
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  });

  // ==========================================================
  // Iteration 12 — Maintenance, Reset, Filter Options, Backup
  // ==========================================================
  const maint = services.maintenanceService;
  const reset = services.resetService;
  const wrap = (fn: () => Promise<any>) => async () => {
    try { return { success: true, data: await fn() }; }
    catch (error: any) { return { success: false, error: error.message }; }
  };
  const wrap1 = <T>(fn: (arg: T) => Promise<any>) => async (_: any, arg: T) => {
    try { return { success: true, data: await fn(arg) }; }
    catch (error: any) { return { success: false, error: error.message }; }
  };

  const durableMaintenance = <T>(message: string, fn: (arg: T) => Promise<unknown>) =>
    wrap1<T>(async arg => {
      try { return await fn(arg); }
      catch { throw new Error(message); }
    });

  // --- Maintenance ------------------------------------------
  ipcMain.handle('maintenance:db-health',        wrap(() => maint.getDbHealth()));
  ipcMain.handle('maintenance:vacuum',           exclusive(wrap(() => maint.vacuum())));
  ipcMain.handle('maintenance:analyze',          exclusive(wrap(() => maint.analyze())));
  ipcMain.handle('maintenance:reindex',          exclusive(wrap(() => maint.reindex())));
  ipcMain.handle('maintenance:cleanup-preview',  wrap1<number>(async (days) => maint.cleanupPreview(days)));
  ipcMain.handle('maintenance:cleanup-execute',  exclusive(durableMaintenance<number>('Database cleanup could not be completed safely.', days => maint.cleanupExecute(days))));
  ipcMain.handle('maintenance:resume-get',       wrap(() => maint.getResumeMarker()));
  ipcMain.handle('maintenance:resume-set',       exclusive(wrap1<string>(async (v) => maint.setResumeMarker(v))));
  ipcMain.handle('maintenance:resume-reset',     exclusive(wrap(() => maint.resetResumeMarker())));
  ipcMain.handle('maintenance:backup-list',      wrap(async () => maint.listBackups()));
  ipcMain.handle('maintenance:backup-create',    exclusive(durableMaintenance<'db-only' | 'full'>('Backup could not be completed safely.', mode => maint.createBackup(mode))));
  ipcMain.handle('maintenance:backup-restore',   exclusive(durableMaintenance<string>('Backup restore could not be completed safely.', backup => maint.restoreBackup(backup))));
  ipcMain.handle('maintenance:logs-open',        wrap(() => maint.openLogsFolder()));
  ipcMain.handle('maintenance:logs-clear',       exclusive(wrap(() => maint.clearLogs())));
  ipcMain.handle('maintenance:logs-export',      wrap(async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) throw new Error('Export canceled');
    return maint.exportLogs(res.filePaths[0]);
  }));
  ipcMain.handle('maintenance:diagnostic-report', wrap(() => maint.diagnosticReport()));
  ipcMain.handle('maintenance:diagnostic-save',  wrap1<{ format: 'txt' | 'json' }>(async ({ format }) => {
    const res = await dialog.showSaveDialog({
      defaultPath: `diagnostic-${new Date().toISOString().slice(0,10)}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }]
    });
    if (res.canceled || !res.filePath) throw new Error('Save canceled');
    await maint.saveDiagnosticReport(res.filePath, format);
    return { path: res.filePath };
  }));
  ipcMain.handle('maintenance:retry-queue',      wrap(async () => maint.retryQueueStatus()));

  // --- Reset ------------------------------------------------
  ipcMain.handle('reset:window-layout',   wrap(() => reset.resetWindowLayout()));
  ipcMain.handle('reset:ui-preferences',  wrap(() => reset.resetUiPreferences()));
  ipcMain.handle('reset:cached-metadata', wrap(() => reset.resetCachedMetadata()));
  ipcMain.handle('reset:panel-session',   exclusive(wrap(() => reset.resetPanelSession())));
  ipcMain.handle('reset:local-config',    exclusive(wrap(() => reset.resetLocalConfig())));
  ipcMain.handle('reset:full',            exclusive(wrap1<{ keepFilterProfiles: boolean; keepGoogleConfig: boolean }>(async (opts) => {
    if (!opts.keepGoogleConfig) services.sqliteService.assertBackupRestoreSafe();
    return reset.resetFull(opts);
  })));

  // --- Filter Options (Bank / Payment dropdowns) ------------
  const cachePath = services.appDirManager.getFilterOptionsCachePath();
  const fs2 = require('fs');
  // PATCH 12 — normalise both the LEGACY cache shape (string[]) and the
  // NEW shape ({value,label}[]) into {value,label}[] so the renderer only
  // ever sees one shape. Existing installations that had the old cache
  // format on disk continue to work without a manual refresh.
  const normaliseOptions = (raw: any): Array<{ value: string; label: string }> => {
    if (!Array.isArray(raw)) return [];
    const out: Array<{ value: string; label: string }> = [];
    for (const r of raw) {
      if (typeof r === 'string') {
        if (r) out.push({ value: r, label: r });
        continue;
      }
      if (r && typeof r === 'object' && ('value' in r || 'label' in r)) {
        const value = String(r.value ?? '');
        const label = String(r.label ?? r.value ?? '');
        if (value !== '' || label !== '') out.push({ value, label });
      }
    }
    return out;
  };
  ipcMain.handle('filter-options:read-cache', wrap(async () => {
    try {
      const raw = JSON.parse(fs2.readFileSync(cachePath, 'utf8'));
      return {
        payment: normaliseOptions(raw?.payment),
        bank:    normaliseOptions(raw?.bank),
        agent:   normaliseOptions(raw?.agent),
        lastRefreshed: raw?.lastRefreshed ?? null,
      };
    } catch {
      return { payment: [], bank: [], agent: [], lastRefreshed: null };
    }
  }));
  ipcMain.handle('filter-options:refresh', exclusive(wrap(async () => {
    const opts = await services.playwrightService.readFilterOptions();
    const payload = { ...opts, lastRefreshed: new Date().toISOString() };
    fs2.writeFileSync(cachePath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  })));

  // --- Configuration Management ----------------------------
  ipcMain.handle('config:export', wrap(async () => {
    const res = await dialog.showSaveDialog({
      defaultPath: `configuration-${new Date().toISOString().slice(0,10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePath) throw new Error('Export canceled');
    const { appConfig, filterProfiles, googleSheets } = services.configManager.loadConfiguration();
    const payload = { exportedAt: new Date().toISOString(), appConfig, filterProfiles, googleSheets };
    fs2.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { path: res.filePath };
  }));
  ipcMain.handle('config:import', exclusive(wrap(async () => {
    const res = await dialog.showOpenDialog({
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    });
    if (res.canceled || !res.filePaths[0]) throw new Error('Import canceled');
    let failure = 'Configuration import could not be read.';
    try {
      const payload: unknown = JSON.parse(fs2.readFileSync(res.filePaths[0], 'utf8'));
      // Existing exports represent an unconfigured Sheets component as null.
      if (payload && typeof payload === 'object' && 'googleSheets' in payload && payload.googleSheets === null) {
        delete payload.googleSheets;
      }
      validateImportedSettings(payload);
      const current = services.configManager.loadConfiguration();
      const { appConfig, filterProfiles, googleSheets } = payload;
      let credential: Buffer | undefined;
      if (googleSheets) {
        failure = 'Imported export destination could not be verified.';
        const { credentialJsonPath, spreadsheetId } = googleSheets;
        credential = fs2.readFileSync(credentialJsonPath) as Buffer;
        const destination = await services.googleSheetsService.verifyConfigurationDestination(credential, spreadsheetId);
        failure = 'Imported export destination is blocked by pending work.';
        services.sqliteService.assertConfigurationDestination(destination);
      }
      failure = 'Configuration import persistence failed.';
      services.configManager.commitConfiguration({
        ...(appConfig && { appConfig: services.configManager.prepareAppConfig(appConfig) }), ...(filterProfiles && { filterProfiles }),
        ...(googleSheets && { googleSheets: { ...googleSheets, worksheetName: 'MASTER', isConnected: false,
          headersValidated: false, headersInitialized: false, serviceAccountEmail: '',
          spreadsheetTitle: null, lastConnectionTest: null, lastError: null } }),
      }, current.revision, credential);
      if (filterProfiles) services.filterManager.useCommittedProfiles(filterProfiles);
    } catch (error) {
      if (error instanceof ConfigurationCommitUnknown) failure = error.message;
      logger.warn(failure);
      throw new Error(failure);
    }
    return { imported: true };
  })));

  logger.info('IPC handlers registered');

  // App-level ops
  ipcMain.handle('app:restart', async () => {
    try {
      const { app: electronApp } = require('electron');
      await services.monitoringEngine.restartMonitoring(() => {
        electronApp.relaunch();
        electronApp.quit();
      });
      return { success: true };
    } catch (error: any) { return { success: false, error: error.message }; }
  });
}
