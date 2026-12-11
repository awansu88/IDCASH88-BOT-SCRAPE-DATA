# P2A-T02 R2 destination binding and migration hardening

Blueprint 1.2. The owner accepted the R1 independent verdict of CORRECTION REQUIRED and authorized R2 only. R1 implementation and its nine candidate exceptions remain pending approval. Sixteen approved patches, T01 lifecycle ownership, F14 deferred work and the qualified Phase 1 performance exception remain intact. The original Blueprint PDF was unavailable. The authorized instructions and existing repository reports governed this change.

## Verified references

Frozen main was `19c31146655e15b4597d4c66dde920e95f14631a` at tree `58b355a026fccead350b50e462471c02aeff599a`. The Phase 1 checkpoint was `cecabfaba1db5ead34b9e8e770becf0c26a788f9` at tree `5a8c6be0d85f0dea55f12d0109cd35bc54d938c4`. Approved T01 R2 was `a45323b775ce6a416c1c6459c18053a95333c6dc` at tree `4a22602bb381c2ed459fcc5035160111ebfd933a`. The clean authorized correction baseline was `51e21d1016419c8e39b494109ce44a4c2c04934f` at tree `c80d3fc492aac7eb41505495707f19c68ab86cd4`. Origin and the review branch matched, and PR #24 was open and draft. [Tracker](DEVELOPMENT-TRACKER.md)

## Verified acceptance boundary

The normal path is Sheets metadata discovery, immutable versioned destination, monitoring context, central ingest, and the SQLite claim. Strict SQLite now checks the existing runtime provenance registry before preparing or executing the durable claim. Only an identity produced by successful metadata discovery passes. A cloned, frozen copy or reconstructed value cannot pass solely by matching fields. Persisted identities remain ordinary durable values. Worksheet zero remains valid. The version, exact spreadsheet ID, numeric worksheet ID, required title, atomic insert and existing global fingerprint conflict handling remain intact. Historical compatibility fixtures continue to run without production strict options, while the production composition is protected by the exact source verifier.

The in-memory shape-only mutant admitted the fabricated identity and failed the same rejection assertion. Static checks separately reject edits to strict composition, provenance, source history, migration and destination gates. The R1 destination module and the approved lifecycle coordinator remain byte-identical.

## Supported schema and migration

Initialization inspects the actual tables and column metadata, including SQLite affinity, primary keys, nullability and required defaults. The app-state key requires a sole binary primary key. Version metadata is singular and supported, and the resulting shapes match the claimed version. The transaction fingerprint must have a global, nonpartial, single-key binary UNIQUE index. The verifier checks both trigger definitions and validated stored destination rows, independently of column affinity.

Version 2 still introduces four nullable destination columns and the same two triggers in the existing additive transaction. The verifier rejects malformed or partial bindings, unsupported versions, invalid worksheet IDs and contradictory schema. It keeps unknown historical bindings all-null. The persisted integrity query searches for the first row that is neither entirely unbound nor a supported complete identity. Worst case is a transaction-table scan at initialization. Existing version 2 is checked once before the migration transaction and again at its end. There is no per-claim table scan. Numeric SQLite affinity can coerce input to its stored type. Validation uses stored type and range alongside the stricter runtime provenance check.

Isolated SQLite fixtures include missing and malformed metadata tables, inconsistent versions, non-global uniqueness alternatives, missing or substituted triggers and corrupted destination rows. They compare database contents before and after failed initialization, verify the service remains closed, and verify that a new claim is rejected. R1 transactional rollback, reopen, unchanged timestamps, assignment rollback and idempotence remain covered. An actual process kill during migration was not simulated. Older binaries could bypass these application-level guards and are unsupported against the migrated database. No destructive down migration or production procedure was executed. A future migration requires a verified restorable original backup and explicitly reviewed legacy-pending disposition. Comprehensive maintenance and backup validation remains T05.

## Configuration and failure outputs

Save, connection test and import keep the same lifecycle-exclusive admission. The actual registered handlers were exercised with synthetic external services. Pending conflicts reject before headers, credential copy or configuration persistence. Connection testing validates the document and numeric worksheet, calls the pending guard, then reads or initializes B1:E1. The tests establish that denied requests issue no header update and persist none of the selected configuration files. Import checks the prospective destination before app, filter or Sheets persistence. Import persistence after successful admission is still sequential. Credential/configuration file transactionality and complete client isolation remain T04 work.

Destination-related failures emit static classifications for metadata, pending work, read/write headers, credentials and configuration persistence. Internal writer failures retain their existing business behavior, including ambiguity and post-append HOLD. Tests capture actual serialized logger files and the renderer-facing subscription records, as well as failed IPC replies and diagnostics CSVs in OFF and ON states. Synthetic spreadsheet ID, sheet ID, title, message, stack, nested URL, authorization, credentials and response content remain absent from the recorded output. Complete live renderer and Google behavior were outside this isolated study.

## Production-strict and formal evidence

Strict workloads start through the real engine START entry point with synthetic authentication and API doubles, real verified metadata discovery and strict SQLite. FAST PER_PAGE, AUTO BATCHED, LEGACY BATCHED and interrupted FAST execute all eight diagnostic flag combinations. The projection preserves the ordered FIFO and each ordered acquisition event class, exact transactions, fingerprints, Sheets payloads and placement, export status and marker. Metadata awaits can shift independent acquisition events relative to writer progress, so cross-class scheduling is compared by event ownership instead of total event order. The explicit startup header check and added destination arguments are separated from the original projection. Metadata counts and ordered positions remain retained. The synthetic fixture produced 15 metadata calls for FAST, five each for AUTO and LEGACY, and nine for the interrupted fixture, per activation state. These are operation counts, without timing or production overhead claims.

Strict recovery reopened previously bound pending rows, blocked unsafe legacy work, preserved acknowledged finalization, and exercised STOP during identity verification and reconciliation. Ambiguous update, failed status or marker, and remote-match finalization retain prior HOLD behavior. The standalone T01 suite still covers unexpected worker joining. A combined exceptional-worker rejection under strict destination mode was not separately injected. Native Electron sequencing, Windows runtime and actual remote write application remain unverified.

Run the isolated package regression with `timeout 300s xvfb-run -a npm test`. With clean pinned checkouts supplied as `P1_FROZEN_CHECKOUT`, `P1_T03_CHECKOUT`, `P1_T04_R2_CHECKOUT`, `P2A_T01_R2_CHECKOUT` and `P2A_T02_R1_CHECKOUT`, run:

```sh
timeout 270s xvfb-run -a npm run validate:page-performance -- --integration --p2a-t01 --p2a-t02 --p2a-t02-r2
```

The task-specific gate verifies fresh archived reference builds and compares unchanged strict behavior with R1 and T01 reference outputs. It independently checks the strict START and hardening completion markers after the existing T01 gate. Missing reference, incorrect mode, missing execution and failed assertions are rejected. References share the existing dependency install with an unchanged lockfile. Final source and test hashes identify the executed candidate.

## Retained dependencies and handoff

F15-02 remains mandatory for T03/T04/T07. The final Sheets update is still A1-based, with an external worksheet replacement window after the numeric metadata check. F15-04 remains T05 maintenance safety. F15-05 remains T06 typed marker resolution. F15-08 remains mandatory Phase 3 revalidation. T01 AC-17 and F14-07 through F14-09 retain their documented scope and future gates. Phase 1 remains qualified, with diagnostics OFF, P1-02 open, P1-21 partial and AC-28 unmet against the 5% target. Full F14/F15 approval, durable write intents and crash-safe recovery remain pending.

Four exact R2 corrective artifacts chain through applicable historical, T01 and T02 R1 protections. See the [assessment](evidence/P2A-T02-R2/ASSESSMENT.md), [sanitized formal execution](evidence/P2A-T02-R2/formal-parity.txt) and [publication preflight](evidence/P2A-T02-R2/PUBLICATION-PREFLIGHT.md). Independent review is the next authorized decision point.
