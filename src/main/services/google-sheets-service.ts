import { parseMarker, type ResumeMarker } from './resume-marker';
import { digestConfigurationBytes } from './configuration-generation';
import { DurableExportHold, type ExportIntent, type ExportPayload } from './durable-export-store';
import { DestinationAdmissionError, discoverDestination, sameDestination, type ExportDestination } from './export-destination';
import type { WriteAdmission } from './monitoring-lifecycle';
import { randomUUID } from 'node:crypto';
import { activeExport, endExportSpan, exportSpan } from '../diagnostics/export-performance';
import { observe } from '../diagnostics/page-performance';
import { google } from 'googleapis';
import { DefaultTransporter, GoogleAuth } from 'google-auth-library';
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

interface SheetsContext {
  readonly client: any;
  readonly destination: ExportDestination;
  readonly generation: number;
  readonly credentialGeneration: string;
}

export class GoogleSheetsService {
  private sheetsClient: any = null;
  private currentConfig: GoogleSheetsConfig | null = null;
  private telemetryId?: string;
  private context?: SheetsContext;
  private generation = 0;
  private connectionAttempt = 0;
  private operations = 0;
  private credentialGeneration = '';

  private async authenticate(credential: Buffer): Promise<any> {
    const credentials = JSON.parse(credential.toString('utf8'));
    if (typeof credentials.client_email !== 'string' || typeof credentials.private_key !== 'string'
      || !credentials.client_email || !credentials.private_key) throw new Error('Invalid service account credentials');
    if (credentials.type !== undefined && credentials.type !== 'service_account') {
      throw new Error('Unsupported service account credentials');
    }
    const auth = await new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] }).getClient();
    const transport = new DefaultTransporter();
    const client = Object.create(auth);
    client.getUniverseDomain = async () => auth.universeDomain || 'googleapis.com';
    client.request = async (options: Parameters<typeof auth.request>[0]) => {
      if (options.retry !== false) return auth.request(options);
      // OAuth clients have a separate 401/403 replay path. Authenticate the
      // request first, then use one transport invocation without redirects.
      const headers = await auth.getRequestHeaders(options.url?.toString());
      return transport.request({ ...options, headers: { ...options.headers, ...headers }, retry: false, maxRedirects: 0 });
    };
    return google.sheets({ version: 'v4', auth: client });
  }

  private requireContext(destination: ExportDestination): SheetsContext {
    const context = this.context;
    if (!context || context.destination !== destination || context.generation !== this.generation
      || context.client !== this.sheetsClient) throw new DestinationAdmissionError('Export client context is unavailable or retired');
    return context;
  }

  private async inspectDestination(sheets: any, spreadsheetId: string): Promise<ExportDestination> {
    try {
      const response = await sheets.spreadsheets.get({
        spreadsheetId, fields: 'spreadsheetId,sheets(properties(sheetId,title))',
      });
      return discoverDestination(spreadsheetId, response.data);
    } catch { throw new DestinationAdmissionError('Export destination could not be verified'); }
  }

  async verifyConfigurationDestination(credential: Buffer | string, spreadsheetId: string): Promise<ExportDestination> {
    try {
      const client = await this.authenticate(typeof credential === 'string' ? fs.readFileSync(credential) : credential);
      return await this.inspectDestination(client, spreadsheetId);
    } catch { throw new Error('Configured export destination could not be verified'); }
  }

  async verifyDestination(expected?: ExportDestination, verifyHeaders = false): Promise<ExportDestination> {
    const current = expected && this.requireContext(expected);
    const client = current ? current.client : this.sheetsClient;
    const spreadsheetId = current ? current.destination.spreadsheetId : this.currentConfig?.spreadsheetId;
    const generation = this.generation;
    if (!client || !spreadsheetId) throw new DestinationAdmissionError('Export destination unavailable');
    const verified = await this.inspectDestination(client, spreadsheetId);
    if (verifyHeaders && !(await this.validateHeaders(client, verified)).valid) {
      throw new DestinationAdmissionError('Export worksheet header contract could not be verified');
    }
    if (client !== this.sheetsClient || generation !== this.generation
      || (expected && !sameDestination(expected, verified))) {
      throw new DestinationAdmissionError('Export destination changed');
    }
    if (current) return current.destination;
    if (this.context && sameDestination(this.context.destination, verified)) return this.context.destination;
    if (this.operations) throw new DestinationAdmissionError('Export context is still settling');
    this.context = Object.freeze({ client, destination: verified, generation, credentialGeneration: this.credentialGeneration });
    return verified;
  }

  assertCurrentDestination(expected?: ExportDestination): void {
    if (expected) this.requireContext(expected);
  }

  async withExportContext<T>(destination: ExportDestination, operation: () => Promise<T>): Promise<T> {
    this.requireContext(destination);
    this.operations++;
    try { return await operation(); }
    finally { this.operations--; }
  }

  private telemetryDestination(): string {
    return this.telemetryId ??= randomUUID();
  }
  
  constructor(_appDirManager: AppDirectoryManager) {}

  async testConnection(credentialPath: string | Buffer, spreadsheetId: string, checkDestination?: (destination: ExportDestination) => void): Promise<ConnectionTestResult> {
    const logger = getLogger();
    let failure = 'Credential could not be read or authenticated.';
    
    try {
      logger.info('Testing Google Sheets connection...');
      
      const credential = Buffer.isBuffer(credentialPath) ? credentialPath : fs.readFileSync(credentialPath);
      const serviceAccountEmail = JSON.parse(credential.toString('utf8')).client_email as string;
      const sheets = await this.authenticate(credential);

      failure = 'Export destination metadata could not be verified.';
      const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId });
      const destination = discoverDestination(spreadsheetId, spreadsheet.data);
      const spreadsheetTitle = spreadsheet.data.properties?.title || 'Unknown';
      if (checkDestination) {
        failure = 'Export destination is blocked by pending work.';
        checkDestination(destination);
      }
      failure = 'Export worksheet headers could not be validated.';
      const headerValidation = await this.validateHeaders(sheets, destination);
      
      if (headerValidation.empty) {
        failure = 'Export worksheet header initialization failed.';
        await this.initializeHeaders(sheets, destination);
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
  
  private async headerValues(client: any, destination: ExportDestination): Promise<unknown[]> {
    const gridRange = { sheetId: destination.worksheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 1, endColumnIndex: 5 };
    const response = await client.spreadsheets.values.batchGetByDataFilter({
      spreadsheetId: destination.spreadsheetId,
      requestBody: { dataFilters: [{ gridRange }], valueRenderOption: 'FORMULA' },
    });
    const { data } = response;
    const range = data?.valueRanges?.[0];
    if (data?.spreadsheetId !== destination.spreadsheetId || data.valueRanges?.length !== 1
      || range.dataFilters?.length !== 1 || !this.matchesGrid(range.dataFilters[0].gridRange, gridRange)
      || !range.valueRange || (range.valueRange.values !== undefined &&
        (!Array.isArray(range.valueRange.values) || range.valueRange.values.length > 1
          || (range.valueRange.values.length === 1 && !Array.isArray(range.valueRange.values[0]))))) {
      throw new DestinationAdmissionError('Export worksheet headers could not be verified');
    }
    return range.valueRange.values?.[0] ?? [];
  }

  private async validateHeaders(client: any, destination: ExportDestination): Promise<HeaderValidationResult> {
    const headers = await this.headerValues(client, destination);
    if (!headers.length || headers.every(cell => cell === '')) {
      return { valid: false, empty: true, message: 'Empty worksheet. Will initialize.' };
    }
    const valid = Object.values(EXPECTED_HEADERS).every((value, index) =>
      typeof headers[index] === 'string' && headers[index].trim() === value);
    return { valid, empty: false, message: valid ? 'Headers valid' : 'Invalid headers.' };
  }

  private async initializeHeaders(client: any, destination: ExportDestination): Promise<void> {
    const latest = await this.inspectDestination(client, destination.spreadsheetId);
    if (!sameDestination(destination, latest)) throw new DestinationAdmissionError('Export destination changed');
    const gridRange = { sheetId: destination.worksheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 1, endColumnIndex: 5 };
    const { data } = await client.spreadsheets.values.batchUpdateByDataFilter({
      spreadsheetId: destination.spreadsheetId,
      requestBody: { valueInputOption: 'RAW', data: [{ dataFilter: { gridRange }, values: [Object.values(EXPECTED_HEADERS)] }] },
    }, { retry: false });
    const ack = data?.responses?.[0];
    if (data?.spreadsheetId !== destination.spreadsheetId || data.responses?.length !== 1
      || !this.matchesGrid(ack?.dataFilter?.gridRange, gridRange)
      || ack.updatedRows !== 1 || ack.updatedColumns !== 4 || ack.updatedCells !== 4 || ack.updatedRange !== 'MASTER!B1:E1') {
      throw new DestinationAdmissionError('Export worksheet header initialization could not be confirmed');
    }
  }

  async connect(config: GoogleSheetsConfig, signal?: AbortSignal, expectedCredential?: string | null,
    checkDestination?: (destination: ExportDestination) => void): Promise<ExportDestination> {
    if (this.operations) throw new DestinationAdmissionError('Export context is still settling');
    const attempt = ++this.connectionAttempt;
    const selected = { ...config };
    const assertAttempt = () => {
      if (signal?.aborted || this.operations || attempt !== this.connectionAttempt) {
        throw new DestinationAdmissionError('Export connection attempt is stale');
      }
    };
    try {
      assertAttempt();
      const credential = fs.readFileSync(selected.credentialJsonPath);
      const digest = digestConfigurationBytes(credential);
      if (expectedCredential && digest !== expectedCredential) {
        throw new DestinationAdmissionError('Committed credential generation changed');
      }
      const spreadsheetId = selected.spreadsheetId;
      const candidate = await this.authenticate(credential);
      assertAttempt();
      const destination = await this.inspectDestination(candidate, spreadsheetId);
      assertAttempt();
      if (!(await this.validateHeaders(candidate, destination)).valid) {
        throw new DestinationAdmissionError('Export connection is stale or unusable');
      }
      assertAttempt();
      checkDestination?.(destination);
      this.sheetsClient = candidate;
      this.currentConfig = selected;
      this.credentialGeneration = digest;
      this.context = Object.freeze({ client: candidate, destination, generation: ++this.generation,
        credentialGeneration: this.credentialGeneration });
      this.telemetryId = undefined;
      return destination;
    } catch { throw new DestinationAdmissionError('Export client connection failed'); }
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
   * An empty column is distinct from a failed read or malformed KEY_ID.
   */
  async readResumeMarker(destination: ExportDestination): Promise<ResumeMarker> {
    try {
      return await this.withExportContext(destination, async (): Promise<ResumeMarker> => {
        const rows = await this.readExportGrid(destination, 2, 'FORMATTED_VALUE', 'key', undefined, true);
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i].length > 1) return { state: 'invalid' };
          if (rows[i].length && rows[i][0] !== '') return parseMarker(rows[i][0]);
        }
        return { state: 'missing' };
      });
    } catch { return { state: 'unavailable' }; }
  }

  localDestination(spreadsheetId: string, credentialDigest?: string): ExportDestination {
    const context = this.context;
    if (!context || !credentialDigest || context.credentialGeneration !== credentialDigest
      || context.destination.spreadsheetId !== spreadsheetId) throw new Error('Verified resume destination unavailable');
    return this.requireContext(context.destination).destination;
  }

  async getLatestExportedKeyId(destination?: ExportDestination): Promise<string | null> {
    if (destination) {
      try {
        return await this.withExportContext(destination, async () => {
          const rows = await this.readExportGrid(destination, 2, 'FORMATTED_VALUE', 'key', undefined, true);
          for (let index = rows.length - 1; index >= 0; index--) {
            const value = rows[index]?.[0];
            if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
          }
          return null;
        });
      } catch {
        getLogger().warn('Failed to read latest KEY_ID from verified worksheet');
        return null;
      }
    }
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
    render: 'FORMULA' | 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE', phase: 'key' | 'insertion', lastRow?: number, markerOnly = false): Promise<unknown[][]> {
    const { client } = this.requireContext(destination);
    const gridRange = this.exportGrid(destination, firstRow, lastRow);
    if (markerOnly) {
      gridRange.startColumnIndex = 3;
      gridRange.endColumnIndex = 4;
    }
    const metric = activeExport.getStore();
    const started = exportSpan(metric);
    try {
      if (metric) observe(() => metric.invoke(phase, this.telemetryDestination()));
      const response = await client.spreadsheets.values.batchGetByDataFilter({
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
    const { client } = this.requireContext(destination);
    const gridRange = this.exportGrid(destination, intent.first_row, intent.last_row);
    const rows = intent.rows.map(row => row.payload);
    const metric = activeExport.getStore();
    admit();
    const started = exportSpan(metric);
    try {
      if (metric) observe(() => metric.invoke('write', this.telemetryDestination(), rows));
      const { data } = await client.spreadsheets.values.batchUpdateByDataFilter({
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
