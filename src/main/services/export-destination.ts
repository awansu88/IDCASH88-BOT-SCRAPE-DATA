export class DestinationAdmissionError extends Error {}

export interface ExportDestination {
  readonly spreadsheetId: string;
  readonly worksheetId: number;
  readonly worksheetTitle: 'MASTER';
  readonly bindingVersion: 1;
}

const verifiedDestinations = new WeakSet<ExportDestination>();

export function assertVerifiedDestination(value: ExportDestination): void {
  assertDestination(value);
  if (!verifiedDestinations.has(value)) throw new Error('Destination metadata verification is required');
}

export function assertDestination(value: ExportDestination): void {
  if (!value || typeof value.spreadsheetId !== 'string' || !value.spreadsheetId.trim()
    || !Number.isSafeInteger(value.worksheetId) || value.worksheetId < 0
    || value.worksheetTitle !== 'MASTER' || value.bindingVersion !== 1) {
    throw new Error('Unsupported export destination identity');
  }
}

export function discoverDestination(spreadsheetId: string, metadata: {
  spreadsheetId?: string | null;
  sheets?: Array<{ properties?: { title?: string | null; sheetId?: number | null } | null }> | null;
}): ExportDestination {
  if (metadata?.spreadsheetId !== spreadsheetId || !Array.isArray(metadata.sheets)) {
    throw new Error('Export destination metadata is unavailable or mismatched');
  }
  const masters = metadata.sheets.filter(sheet => sheet?.properties?.title === 'MASTER');
  if (masters.length !== 1) throw new Error('Required export worksheet is unavailable');
  const destination = {
    spreadsheetId, worksheetId: masters[0].properties?.sheetId as number,
    worksheetTitle: 'MASTER', bindingVersion: 1,
  } as const;
  assertDestination(destination);
  verifiedDestinations.add(destination);
  return Object.freeze(destination);
}

export function sameDestination(left: ExportDestination, right: ExportDestination): boolean {
  return left.spreadsheetId === right.spreadsheetId && left.worksheetId === right.worksheetId
    && left.worksheetTitle === right.worksheetTitle && left.bindingVersion === right.bindingVersion;
}
