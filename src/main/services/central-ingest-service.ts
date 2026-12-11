import type { ExportDestination } from './export-destination';
import { RawTransaction, Transaction } from '../../types/transaction';
import { FingerprintGenerator } from './fingerprint-generator';
import { SQLiteService } from './sqlite-service';
import { TransactionValidator } from './transaction-validator';
import { endSpan, startSpan, type PageMeasurement } from '../diagnostics/page-performance';

export type CentralIngestResult =
  | { status: 'ACCEPTED'; fingerprint: string; transaction: Transaction }
  | { status: 'DUPLICATE'; fingerprint: string }
  | { status: 'REJECTED'; errors: string[] };

/**
 * The single authoritative acceptance boundary for parsed transactions.
 * A returned ACCEPTED row has already been durably claimed in SQLite.
 */
export class CentralIngestService {
  constructor(
    private validator: TransactionValidator,
    private fingerprintGenerator: FingerprintGenerator,
    private sqliteService: SQLiteService,
  ) {}

  async ingest(raw: RawTransaction, filterProfileName: string, timing?: PageMeasurement, destination?: ExportDestination): Promise<CentralIngestResult> {
    const validation = this.validator.validate(raw);
    if (!validation.valid) {
      return { status: 'REJECTED', errors: validation.errors };
    }

    const fingerprintStarted = startSpan(timing);
    let fingerprint: string;
    try { fingerprint = this.fingerprintGenerator.generate(raw); }
    finally { endSpan(timing, 'fingerprint', fingerprintStarted); }
    const transaction: Transaction = {
      ...raw,
      transactionFingerprint: fingerprint,
      filterProfile: filterProfileName,
      exportStatus: 'pending',
    };

    const sqliteStarted = startSpan(timing);
    let claimed: boolean;
    try { claimed = await (destination ? this.sqliteService.claimTransaction(transaction, destination) : this.sqliteService.claimTransaction(transaction)); }
    finally { endSpan(timing, 'sqlite', sqliteStarted); }
    return claimed
      ? { status: 'ACCEPTED', fingerprint, transaction }
      : { status: 'DUPLICATE', fingerprint };
  }
}
