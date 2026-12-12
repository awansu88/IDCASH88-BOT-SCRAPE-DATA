# P2A-T04 R1 Sheets client isolation and configuration safety

Blueprint 1.2. The original PDF was unavailable in the Cloud workspace. Owner-authorized instructions, the tracker and approved records governed the work. The owner approved cumulative T03 R1/R2, the 13 T03 exceptions and the T03 R2 checkpoint for development. T03 remains 32 MET and 4 PARTIALLY MET, with 22/22 R2 correction checks.

## Baseline and source audit

Approved T03 R2 commit `99d4eeb197a49038f8888684f5786ea07fbd1ed6`, tree `fbd0b29f4a123580d2d44fe28912f315ee539d8b`, was the starting point. The previous preflight exercised the registered import handler and actual ConfigManager with isolated files. When the final Sheets save failed, reopening observed the new app and filter settings together with the old Sheets settings. The direct approved-reference connection test also exercised overlapping authentications: a delayed older authentication overwrote the newer client. The latter is evidence at the service boundary, where the test deliberately interleaves calls.

| Boundary | Prior behavior and T04 authority |
| --- | --- |
| START and runtime reload | START previously read Sheets configuration separately. The new startup reads one committed app/filter/Sheets snapshot, then authenticates the exact credential generation. Runtime app/filter reload reads a single committed snapshot at cycle boundaries. |
| Direct connections | The service prepares authenticated clients locally, checks metadata, numeric headers, the attempt generation, cancellation and pending destination before publishing. Late or failed candidates leave the previous client available. |
| Save, test and import IPC | The existing lifecycle exclusivity guards configuration handlers. The handlers validate the same byte buffer that will be staged and reject stale committed revisions. Numeric connection tests use isolated clients. Metadata is attached only to the corresponding spreadsheet and credential bytes. |
| Credential copy | The fixed-path copy helper was removed. A private immutable sidecar is staged from verified bytes and published through the configuration envelope. START verifies its digest again before authentication. |
| FIFO and durable writes | The existing recovery queue acquires the opaque destination/context association before durable recovery. The lease covers placement, reconciliation, send, acknowledgement and local settlement. The context selects the same client for each asynchronous step. |
| Header, placement and marker transport | Numeric GridRange addresses the verified worksheet, including ID zero. Headers use RAW in B1:E1. Placement checks unformatted data and bounded formula occupancy. Strict resume-marker reads use numeric column D. Durable transaction writes retain USER_ENTERED and B:E. Compatibility-only A1 helpers remain outside the strict durable path. |
| Reset, backup and restore | Relevant reset operations use the shared store and cannot clear Sheets settings through the registered handler when durable evidence would be invalidated. Legacy full backup and restore cannot handle active or incoming configuration generations and are guarded. Database-only backup behavior remains available. Full redesign is deferred to T05. |

Durable V3 storage, the fingerprint and V1 key, Created At and Process Date contracts, immutable snapshots, write-ahead intents and atomic local status/marker finalization remain intact. Option C and the mandatory Phase 7 controlled cutover remain in force.

## Option B commit and recovery

Three legacy files remain readable before enrollment. On first shared-store mutation the existing state is published as a baseline, followed by an installation fence. Future ordinary saves merge the selected component into the committed generation, and asynchronous handlers use a revision comparison before commit. The app remains a single writer under its Electron instance lock. A candidate import first validates its contents and reads and authenticates its source credential exactly once. The private sidecar is written with mode 0600 where supported, flushed and renamed in the same configuration directory. A checksummed envelope then names the credential path and digest and contains the complete settings. Publishing the envelope by one same-directory rename is the commit decision.

| Observation after reopening | Result |
| --- | --- |
| Valid old envelope or pre-enrollment legacy state, with staged files present | Select the old generation. Staged files carry no authority. |
| Valid new envelope and matching credential digest | Select all components of the new generation together. |
| Missing envelope after installation, invalid checksum or missing/mismatched credential | Block configuration reads and startup. |
| A post-publication error makes durability uncertain | Return an unresolved outcome and block the active manager. Fresh recovery verifies the visible generation before use. |

Crash-orphan staging files are removed after a verified read when possible. Existing credential sidecars are retained for admitted contexts and previous references. Linux tests use real child SIGKILL before staging, during a partial envelope write, before and after rename, after commit and during reopening. Each recovered generation was reopened twice. Post-publication error classification and malformed recovery evidence were also exercised. Credential files and the envelope are flushed before publication. The Linux directory is flushed after rename. Node does not provide a portable equivalent directory flush on Windows. Native Windows recovery and power-loss behavior remain unverified and mandatory before release.

## Transport and diagnostics

The installed Sheets client defaults `retry` on if it is omitted. The installed OAuth client also has a separate 401/403 refresh-and-replay path. For a write with retries disabled, the context obtains authentication headers and uses one installed transport request with retries and redirects disabled. A tested 401 never invoked the OAuth replay path. Durable acknowledgements require the exact spreadsheet, numeric grid filter, B:E range and row, column and cell counts. Formula occupancy and exact typed reconciliation protect against unexpected cells, duplicate keys, row shifts and ambiguous numeric IDs or date coercion. Empty and conflicting evidence preserves UNRESOLVED state. External edits, a true remote compare-and-set and arbitrary same-ID worksheet replacement remain outside these guarantees.

Existing diagnostics schemas, counters, flags and default OFF remain in force. Strict workloads exercised all eight activation states. Exact accounting and sensitive-output tests retained the approved T03 checks and exercised the new paths; isolated errors are categorized without returning credential bytes or transport internals. Installed-client review and synthetic fixtures are not evidence of production Sheets behavior. Live Sheets verification remains mandatory at T07 and before release.

Configuration publication writes one settings envelope and, when needed, one credential sidecar. Each publication flushes file data and, on Linux, its parent directory. Candidate credential parsing and header verification add no extra remote diagnostic calls. Startup and configuration reads validate the committed envelope and credential digest. The durable writer continues to read a full B:E evidence range for placement and recovery. No normal-monitoring overhead or Windows durability measurement was performed. Phase 3 and Phase 2C obligations remain open.

[Acceptance matrices](evidence/P2A-T04-R1/ASSESSMENT.md) · [Formal validation](evidence/P2A-T04-R1/formal.txt) · [Package regression](evidence/P2A-T04-R1/regression.txt) · [Candidate register](evidence/P2A-T04-R1/CANDIDATE-EXCEPTIONS.md)
