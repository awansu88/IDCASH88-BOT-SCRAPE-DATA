import { DurableExportHold, type ExportIntent, type ExportPayload } from './durable-export-store';
import { DestinationAdmissionError, discoverDestination, sameDestination, type ExportDestination } from './export-destination';
import type { WriteAdmission } from './monitoring-lifecycle';
import { randomUUID } from 'node:crypto';
import { activeExport, endExportSpan, exportSpan } from '../diagnostics/export-performance';
import { observe } from '../diagnostics/page-performance';
import { google } from 'googleapis';
import { GoogleAuth } from 'google-auth-library';
import fs from 'fs';
import { Transaction } from '../../types/transaction';
import { GoogleSheetsConfig, ConnectionTestResult, HeaderValidationResult } from '../../types/google-sheets';
import { AppDirectoryManager } from './app-directory-manager';
import { getLogger } from './logger-service';
import { WORKSHEET_NAME, EXPECTED_HEADERS, COLUMN } from '../../utils/constants';

/**
 * Result of a Google Sheets export, used by MonitoringEngine to log the
 * destination range and advance the Resume Marker.
 */
export interface ExportResult {
  startRow: number;
  endRow: number;
  rowsWritten: number;
  destinationRange: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  worksheetName: string;
}

export interface ExportedKeyIdState {
  keyIds: Set<string>;
  latestKeyId: string | null;
}

export class GoogleSheetsService {
  private sheetsClient: any = null;
  private currentConfig: GoogleSheetsConfig | null = null;
  private telemetryId?: string;
  private verifiedDestination?: ExportDestination;

  private async inspectDestination(sheets: any, spreadsheetId: string): Promise<ExportDestination> {
    try {
      const response = await sheets.spreadsheets.get({
        spreadsheetId, fields: 'spreadsheetId,sheets(properties(sheetId,title))',
      });
      return discoverDestination(spreadsheetId, response.data);
    } catch { throw new DestinationAdmissionError('Export destination could not be verified'); }
  }

  async verifyConfigurationDestination(credentialPath: string, spreadsheetId: string): Promise<ExportDestination> {
    const auth = new GoogleAuth({ keyFile: credentialPath, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    try {
      const client = google.sheets({ version: 'v4', auth: await auth.getClient() as any });
      return await this.inspectDestination(client, spreadsheetId);
    } catch { throw new Error('Configured export destination could not be verified'); }
  }

  async verifyDestination(expected?: ExportDestination, verifyHeaders = false): Promise<ExportDestination> {
    const client = this.sheetsClient;
    const spreadsheetId = this.currentConfig?.spreadsheetId;
    try {
      if (!client || !spreadsheetId) throw new DestinationAdmissionError('Export destination unavailable');
      const verified = await this.inspectDestination(client, spreadsheetId);
      if (verifyHeaders && !(await this.validateHeaders(client, spreadsheetId)).valid) {
        throw new DestinationAdmissionError('Export worksheet header contract could not be verified');
      }
      if (client !== this.sheetsClient || spreadsheetId !== this.currentConfig?.spreadsheetId
        || (expected && !sameDestination(expected, verified))) {
        throw new DestinationAdmissionError('Export destination changed');
      }
      this.verifiedDestination = verified;
      return verified;
    } catch (error) {
      if (client === this.sheetsClient) this.verifiedDestination = undefined;
      throw error;
    }
  }

  assertCurrentDestination(expected?: ExportDestination): void {
    if (expected && (!this.verifiedDestination || !sameDestination(expected, this.verifiedDestination)
      || this.currentConfig?.spreadsheetId !== expected.spreadsheetId)) {
      throw new DestinationAdmissionError('Export destination changed');
    }
  }

  private telemetryDestination(): string {
    return this.telemetryId ??= randomUUID();
  }
  
  constructor(private appDirManager: AppDirectoryManager) {}
  
  async saveCredentialFile(sourcePath: string): Promise<string> {
    if (!fs.existsSync(sourcePath)) {
      throw new Error('Credential file not found');
    }
    
    try {
      const content = fs.readFileSync(sourcePath, 'utf8');
      const json = JSON.parse(content);
      
      if (!json.client_email || !json.private_key) {
        throw new Error('Invalid service account JSON. Missing required fields.');
      }
    } catch (error: any) {
      if (error.message.includes('Missing required fields')) throw error;
      throw new Error('Invalid JSON format.');
    }
    
    const destPath = this.appDirManager.getCredentialFilePath();
    fs.copyFileSync(sourcePath, destPath);
    getLogger().info('Credential copied');
    
    return destPath;
  }
  
  async testConnection(credentialPath: string, spreadsheetId: string, checkDestination?: (destination: ExportDestination) => void): Promise<ConnectionTestResult> {
    const logger = getLogger();
    let failure = 'Credential could not be read or authenticated.';
    
    try {
      logger.info('Testing Google Sheets connection...');
      
      if (!fs.existsSync(credentialPath)) {
        throw new Error('Credential file not found.');
      }
      
      let credentialJson: any;
      try {
        credentialJson = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
      } catch {
        throw new Error('Invalid JSON format.');
      }
      
      if (!credentialJson.client_email || !credentialJson.private_key) {
        throw new Error('Invalid service account JSON.');
      }
      
      const serviceAccountEmail = credentialJson.client_email;
      
      const auth = new GoogleAuth({
        keyFile: credentialPath,
        scopes: ['https://www.googleapis.com/auth/spreadsheets']
      });
      
      const authClient = await auth.getClient();
      const sheets = google.sheets({ version: 'v4', auth: authClient as any });
      
      failure = 'Export destination metadata could not be verified.';
      const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId });
      const destination = discoverDestination(spreadsheetId, spreadsheet.data);
      const spreadsheetTitle = spreadsheet.data.properties?.title || 'Unknown';
      if (checkDestination) {
        failure = 'Export destination is blocked by pending work.';
        checkDestination(destination);
      }
      failure = 'Export worksheet headers could not be validated.';
      const headerValidation = await this.validateHeaders(sheets, spreadsheetId);
      
      if (headerValidation.empty) {
        failure = 'Export worksheet header initialization failed.';
        await this.initializeHeaders(sheets, spreadsheetId);
        return {
          success: true, serviceAccountEmail, spreadsheetTitle,
          worksheetName: WORKSHEET_NAME,
          message: 'Connection successful. Headers initialized.',
          headersInitialized: true
        };
      }
      
      if (!headerValidation.valid) {
        throw new Error(headerValidation.message);
      }
      
      logger.success('Connection test successful');
      
      return {
        success: true, serviceAccountEmail, spreadsheetTitle,
        worksheetName: WORKSHEET_NAME,
        message: 'Connection successful. Worksheet format valid.',
        headersInitialized: false
      };
      
    } catch {
      logger.error(failure);
      return { success: false, message: failure, error: failure };
    }
  }
  
  private async validateHeaders(sheets: any, spreadsheetId: string): Promise<HeaderValidationResult> {
    try {
      const response = await sheets.spreadsheets.values.get({
        spreadsheetId, range: `${WORKSHEET_NAME}!B1:E1`
      });
      
      const headers = response.data.values?.[0] || [];
      
      if (headers.length === 0) {
        return { valid: false, empty: true, message: 'Empty worksheet. Will initialize.' };
      }
      
      const expected = Object.values(EXPECTED_HEADERS);
      const errors: string[] = [];
      
      expected.forEach((exp, i) => {
        const actual = headers[i]?.trim() || '';
        if (actual !== exp) {
          const col = String.fromCharCode(66 + i);
          errors.push(`Column ${col}: Expected "${exp}"`);
        }
      });
      
      if (errors.length > 0) {
        return { valid: false, empty: false, errors, message: 'Invalid headers. ' + errors.join('. ') };
      }
      
      return { valid: true, empty: false, message: 'Headers valid' };
    } catch {
      return { valid: false, empty: false, message: 'Export worksheet header read failed.' };
    }
  }
  
  private async initializeHeaders(sheets: any, spreadsheetId: string): Promise<void> {
    getLogger().info('Initializing headers...');
    
    // Only write header labels into columns B..E — the operator-owned
    // ArrayFormula cells in A, F and I must never be touched by the app.
    const headerRow = ['USER ID', 'AMOUNT', 'KEY_ID', 'TIME STAMP'];
    
    await sheets.spreadsheets.values.update({
      spreadsheetId, range: `${WORKSHEET_NAME}!B1:E1`,
      valueInputOption: 'RAW', requestBody: { values: [headerRow] }
    });
    
    getLogger().success('Headers initialized');
  }
  
  async connect(config: GoogleSheetsConfig): Promise<void> {
    const auth = new GoogleAuth({
      keyFile: config.credentialJsonPath,
      scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });
    
    const authClient = await auth.getClient().catch(() => { throw new DestinationAdmissionError('Export client connection failed'); });
    this.sheetsClient = google.sheets({ version: 'v4', auth: authClient as any });
    this.currentConfig = { ...config };
    this.verifiedDestination = undefined;
    this.telemetryId = undefined;
    
    getLogger().success('Google Sheets connected');
  }
  
  /**
   * Determine the first empty row in Column B (USER ID) — the ONE and only
   * signal the exporter uses to place new rows. ArrayFormula outputs in
   * columns A/F/I are ignored entirely, so historical drift (previous
   * append behaviour placing rows at 503 or 50001) cannot recur.
   *
   * The scan reads B2:B (unbounded), walks the returned array top-down,
   * and returns the 1-based row of the first empty cell. When the range
   * contains no empty cells (fully packed), returns `2 + values.length`.
   */
  async findInsertionRow(): Promise<number> {
    if (!this.sheetsClient || !this.currentConfig) {
      throw new Error('Google Sheets client not initialized');
    }
    const metric = activeExport.getStore();
    const started = exportSpan(metric);
    let response;
    if (metric) observe(() => metric.invoke('insertion', this.telemetryDestination()));
    try {
      response = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.currentConfig.spreadsheetId,
        range: `${WORKSHEET_NAME}!${COLUMN.USER_ID}2:${COLUMN.USER_ID}`,
        // Ensure we see raw values, not formatted ones — an empty cell must
        // report as an empty string (or missing), not as the ArrayFormula
        // spillover from column A.
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
    } catch (error) {
      if (metric) observe(() => metric.failed('insertion'));
      throw error;
    } finally { endExportSpan(metric, 'insertion', started); }
    if (metric) observe(() => metric.read('insertion', response.data.values));
    const values: any[][] = response.data.values || [];
    for (let i = 0; i < values.length; i++) {
      const cell = values[i]?.[0];
      if (cell === undefined || cell === null || String(cell).trim() === '') {
        return 2 + i;
      }
    }
    return 2 + values.length;
  }
  
  /**
   * Read the newest KEY_ID (short fingerprint) from Column D of the MASTER
   * worksheet. Google Sheets is the production source of truth — this is
   * called at startup and after Sheets writes to keep the SQLite Resume
   * Marker in sync.
   *
   * Returns null when column D holds only the header row (or is empty).
   */
  async getLatestExportedKeyId(destination?: ExportDestination): Promise<string | null> {
    this.assertCurrentDestination(destination);
    if (!this.sheetsClient || !this.currentConfig) return null;
    try {
      const response = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.currentConfig.spreadsheetId,
        range: `${WORKSHEET_NAME}!${COLUMN.KEY_ID}2:${COLUMN.KEY_ID}`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
      const values: any[][] = response.data.values || [];
      // Walk bottom-up; the newest export sits at the largest row index.
      for (let i = values.length - 1; i >= 0; i--) {
        const cell = values[i]?.[0];
        if (cell !== undefined && cell !== null && String(cell).trim() !== '') {
          return String(cell).trim();
        }
      }
      return null;
    } catch {
      getLogger().warn('Failed to read latest KEY_ID from Sheets');
      return null;
    }
  }

  /**
   * Read MASTER column D once for pending-export reconciliation. Values are
   * normalized to the frozen eight-character uppercase KEY_ID contract.
   * Unlike the resume-marker convenience read, failures are surfaced so a
   * recovery drain cannot mistake an unavailable read for an empty Sheet.
   */
  async getExportedKeyIdState(destination?: ExportDestination): Promise<ExportedKeyIdState> {
    this.assertCurrentDestination(destination);
    if (!this.sheetsClient || !this.currentConfig) {
      throw new Error('Google Sheets client not initialized');
    }
    const metric = activeExport.getStore();
    const started = exportSpan(metric);
    let response;
    if (metric) observe(() => metric.invoke('key', this.telemetryDestination()));
    try {
      response = await this.sheetsClient.spreadsheets.values.get({
        spreadsheetId: this.currentConfig.spreadsheetId,
        range: `${WORKSHEET_NAME}!${COLUMN.KEY_ID}2:${COLUMN.KEY_ID}`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
    } catch (error) {
      if (metric) observe(() => metric.failed('key'));
      throw error;
    } finally { endExportSpan(metric, 'key', started); }
    if (metric) observe(() => metric.read('key', response.data.values));
    const ids = new Set<string>();
    let latestKeyId: string | null = null;
    for (const row of response.data.values || []) {
      const value = row?.[0];
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        latestKeyId = String(value).trim().toUpperCase();
        ids.add(latestKeyId);
      }
    }
    return { keyIds: ids, latestKeyId };
  }
  
  /**
   * Append a batch of transactions to the MASTER worksheet.
   *
   * Placement is decided by findInsertionRow() (Column B scan only). The
   * write range is strictly B..E so the operator-owned ArrayFormula cells
   * in A, F and I are never touched. Returns an ExportResult carrying the
   * destination range so the caller (MonitoringEngine) can log the export
   * block and advance the Resume Marker.
   */
  private exportGrid(destination: ExportDestination, firstRow: number, lastRow?: number) {
    return { sheetId: destination.worksheetId, startRowIndex: firstRow - 1,
      ...(lastRow !== undefined && { endRowIndex: lastRow }), startColumnIndex: 1, endColumnIndex: 5 };
  }

  private async readExportGrid(destination: ExportDestination, firstRow: number,
    render: 'FORMULA' | 'UNFORMATTED_VALUE', phase: 'key' | 'insertion', lastRow?: number): Promise<unknown[][]> {
    this.assertCurrentDestination(destination);
    const gridRange = this.exportGrid(destination, firstRow, lastRow);
    const metric = activeExport.getStore();
    const started = exportSpan(metric);
    try {
      if (metric) observe(() => metric.invoke(phase, this.telemetryDestination()));
      const response = await this.sheetsClient.spreadsheets.values.batchGetByDataFilter({
        spreadsheetId: destination.spreadsheetId,
        requestBody: { dataFilters: [{ gridRange }], valueRenderOption: render },
      });
      const matches = response.data?.valueRanges;
      if (response.data?.spreadsheetId !== destination.spreadsheetId || matches?.length !== 1
        || matches[0].dataFilters?.length !== 1
        || !this.matchesGrid(matches[0].dataFilters[0].gridRange, gridRange)
        || !matches[0].valueRange) throw new DurableExportHold();
      const rows = matches[0].valueRange.values ?? [];
      if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row))) throw new DurableExportHold();
      if (metric) observe(() => metric.read(phase, rows));
      return rows;
    } catch (error) {
      if (metric) observe(() => metric.failed(phase));
      if (error instanceof DurableExportHold) throw error;
      throw new Error('Durable worksheet read failed');
    } finally { endExportSpan(metric, phase, started); }
  }

  private async verifyDurableDestination(destination: ExportDestination): Promise<void> {
    const metric = activeExport.getStore();
    const started = exportSpan(metric);
    try {
      if (metric) observe(() => metric.invoke('validation', this.telemetryDestination()));
      await this.verifyDestination(destination);
    } catch (error) {
      if (metric) observe(() => metric.failed('validation'));
      throw error;
    } finally { endExportSpan(metric, 'validation', started); }
  }

  private matchesGrid(actual: Record<string, unknown> | undefined, expected: ReturnType<GoogleSheetsService['exportGrid']>) {
    return actual && Object.entries(expected).every(([key, value]) => actual[key] === value)
      && Object.keys(actual).every(key => Object.prototype.hasOwnProperty.call(expected, key));
  }

  async locateDurableExport(destination: ExportDestination, payloads: readonly ExportPayload[]): Promise<number> {
    await this.verifyDurableDestination(destination);
    const rows = await this.readExportGrid(destination, 2, 'UNFORMATTED_VALUE', 'insertion');
    const keys = new Set(payloads.map(row => row[2]));
    if (keys.size !== payloads.length || rows.some(row => keys.has(String(row[2] ?? '').trim().toUpperCase()))) {
      throw new DurableExportHold();
    }
    const isEmpty = (cell: unknown) => cell === undefined || cell === null || cell === '';
    const found = rows.findIndex(row => isEmpty(row[0]) || String(row[0]).trim() === '');
    const index = found < 0 ? rows.length : found;
    const firstRow = index + 2;
    const target = await this.readExportGrid(destination, firstRow, 'FORMULA', 'insertion', firstRow + payloads.length - 1);
    if (target.some(row => row.some(cell => !isEmpty(cell)))) throw new DurableExportHold();
    return firstRow;
  }

  async confirmDurableExport(destination: ExportDestination, intent: ExportIntent): Promise<void> {
    await this.verifyDurableDestination(destination);
    const rows = await this.readExportGrid(destination, 2, 'UNFORMATTED_VALUE', 'key');
    const keys = new Map<string, number>();
    for (const row of rows) {
      const key = String(row[2] ?? '').trim().toUpperCase();
      keys.set(key, (keys.get(key) ?? 0) + 1);
    }
    for (const [index, { payload }] of intent.rows.entries()) {
      const remote = rows[intent.first_row - 2 + index];
      if (keys.get(payload[2]) !== 1 || remote?.length !== payload.length
        || !payload.every((value, cell) => remote[cell] === value)) throw new DurableExportHold();
    }
  }

  async sendDurableExport(destination: ExportDestination, intent: ExportIntent, admit: () => void): Promise<void> {
    this.assertCurrentDestination(destination);
    const gridRange = this.exportGrid(destination, intent.first_row, intent.last_row);
    const rows = intent.rows.map(row => row.payload);
    const metric = activeExport.getStore();
    admit();
    const started = exportSpan(metric);
    try {
      if (metric) observe(() => metric.invoke('write', this.telemetryDestination(), rows));
      const { data } = await this.sheetsClient.spreadsheets.values.batchUpdateByDataFilter({
        spreadsheetId: destination.spreadsheetId,
        requestBody: { valueInputOption: 'USER_ENTERED', data: [{ dataFilter: { gridRange }, values: rows }] },
      }, { retry: false });
      const acknowledgement = data?.responses?.[0];
      if (data?.spreadsheetId !== destination.spreadsheetId || data.responses?.length !== 1
        || !this.matchesGrid(acknowledgement?.dataFilter?.gridRange, gridRange)
        || acknowledgement.updatedRows !== rows.length || acknowledgement.updatedColumns !== 4
        || acknowledgement.updatedCells !== rows.length * 4
        || acknowledgement.updatedRange !== `MASTER!B${intent.first_row}:E${intent.last_row}`) throw new DurableExportHold();
    } catch (error) {
      if (metric) observe(() => metric.failed('write'));
      throw new DurableExportHold();
    } finally { endExportSpan(metric, 'write', started); }
  }

  async appendTransactions(transactions: Transaction[], admission?: WriteAdmission, destination?: ExportDestination): Promise<ExportResult> {
    if (!this.sheetsClient || !this.currentConfig) {
      throw new Error('Google Sheets client not initialized');
    }
    if (transactions.length === 0) {
      throw new Error('appendTransactions called with empty batch');
    }
    
    const logger = getLogger();
    this.assertCurrentDestination(destination);
    const client = this.sheetsClient;
    const spreadsheetId = this.currentConfig.spreadsheetId;
    const startRow = await this.findInsertionRow();
    if (destination) {
      admission?.check();
      await this.verifyDestination(destination);
    }
    this.assertCurrentDestination(destination);
    if (destination && (client !== this.sheetsClient || spreadsheetId !== this.currentConfig.spreadsheetId)) {
      throw new DestinationAdmissionError('Export client changed before update');
    }
    const metric = activeExport.getStore();
    const payloadStarted = exportSpan(metric);
    const endRow = startRow + transactions.length - 1;
    const destinationRange = `${WORKSHEET_NAME}!${COLUMN.USER_ID}${startRow}:${COLUMN.TIME_STAMP}${endRow}`;
    let rows: ReturnType<GoogleSheetsService['formatRow']>[];
    try {
      rows = transactions.map(t => this.formatRow(t));
    } finally { endExportSpan(metric, 'payload', payloadStarted); }
    
    logger.info(`[SHEETS EXPORT] rows=${transactions.length} startRow=${startRow} endRow=${endRow}`);

    admission?.check();
    try {
      const writeStarted = exportSpan(metric);
      if (metric) observe(() => metric.invoke('write', this.telemetryDestination(), rows));
      try {
        await client.spreadsheets.values.update({
          spreadsheetId,
          range: destinationRange,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: rows }
        });
      } catch (error) {
        admission?.unresolved();
        if (metric) observe(() => metric.failed('write'));
        throw error;
      } finally { endExportSpan(metric, 'write', writeStarted); }
      logger.info(`[SHEETS EXPORT] Export Result : SUCCESS`);
    } catch (error: any) {
      logger.error('[SHEETS EXPORT] Export Result : FAILED');
      throw error;
    }

    getLogger().success(`Exported ${transactions.length} transactions`);
    return {
      startRow, endRow,
      rowsWritten: transactions.length,
      destinationRange,
      spreadsheetId: this.currentConfig.spreadsheetId,
      spreadsheetTitle: this.currentConfig.spreadsheetTitle || '',
      worksheetName: WORKSHEET_NAME,
    };
  }
  
  /**
   * Row layout for Columns B..E only. Columns A, F, and I are permanent
   * ArrayFormulas and MUST NOT be included in the update payload.
   *
   *   B → USER ID    (userName)
   *   C → AMOUNT     (numeric)
   *   D → KEY_ID     (short fingerprint — Resume Marker source)
   *   E → TIME STAMP (createdAt — the panel's Created Date, used for
   *                    operator-side reconciliation with the deposit
   *                    panel which is sorted by Created At. Falls back
   *                    to processDate on older data that lacks a
   *                    createdAt field.)
   *
   * Fingerprint inputs remain unchanged; TIME STAMP is purely operational.
   */
  private formatRow(t: Transaction): any[] {
    return [
      t.userName,
      t.amount,
      t.transactionFingerprint.substring(0, 8).toUpperCase(),
      t.createdAt || t.processDate,
    ];
  }
  
  isConnected(): boolean {
    return this.sheetsClient !== null && this.currentConfig !== null;
  }
}
