# P2A-T02 R3 supported-schema admission hardening

Blueprint 1.2. The owner accepted R2's historical CONDITIONAL PASS as the basis for this correction. Final implementation approval remains pending. F15-11, AC-28, R2-C04 and R2-C06 are met in the scope exercised here.

## Reproduction and change

The authorized R2 baseline was `f2172f2f0a3cbfde060d6a4431a4577b54490d42` with tree `2fedf6636ad318f309808570331de296c95847e9`. All nine original isolated fixtures were admitted by its compiled SQLite service. Seven then rejected a valid claim or marker operation, and an additional trigger silently changed a valid claim amount. The tested generated column was admitted and left the claim unchanged. [R2 reproduction](evidence/P2A-T02-R3/r2-reproduction.txt)

`src/main/services/database-migration.ts` checks the three supported tables for complete V1/V2 column structure, disallowed table constraints, index properties and required trigger token sequences. Supported simple nonunique lookup indexes and exercised equivalent declarations remain admissible. The version-2 migration still adds the same four columns in one transaction. The existing SQLite service rejects initialization with a sanitized classification and refuses claims until ready. No per-claim schema queries were added. [Exact R3 patch](../../scripts/support/p2a-t02-r3/database-migration.ts.patch)

The focused suite covers a V2 fixture with both required guards and an additional harmful trigger, exact schema and row preservation, an injected failure after the additive ALTER inside the migration transaction, repeated reopen, and fingerprint uniqueness across verified destinations. The executable bypass mutant admitted a restrictive schema, advanced it to V2 and refused a valid write. [Formal execution](evidence/P2A-T02-R3/formal-parity.txt)

## Validation and approval boundaries

The original 31 criteria, 24 R2 correction checks and 12 R3 checks are recorded in the acceptance assessment. All 29 prior patches matched their original bytes, both protected source digests matched, and the lockfile was unchanged. The sole new R3 source exception is pending review and approval, alongside the 13 existing T02 R1/R2 candidates. [Assessment](evidence/P2A-T02-R3/ASSESSMENT.md) · [Executed hashes](evidence/P2A-T02-R3/executed-candidate.sha256) · [Package regression](evidence/P2A-T02-R3/regression.txt)

Migration admission adds schema inventory reads and index metadata reads per table during initialization. V1 checks occur before migration and again against V2 within the transaction. Initialization cost is **NOT MEASURED** and is mandatory for Phase 3 assessment. The equivalent DDL coverage is limited to the exercised declarations and formatting. The injected rollback shows SQLite transaction behavior in-process. Actual process-interrupted migration remains unverified for T07.

R2-C10 / F15-07 remains partially met for T04/T07 and R2-C14 / F15-06 remains partially met for T07. Full F14 and F15 acceptance remain pending. F14-07 is mandatory at T03/T07, F14-08 at T07, and F14-09 requires correction and validation. T01 AC-17 remains partial for T07. F15-02 remains mandatory at T03/T04/T07, F15-04 at T05, F15-05 at T06 and F15-08 in Phase 3. Phase 1 retains owner-approved qualified completion with P1-02 open, P1-21 partial, P1-T04 AC-28 unmet, a diagnostics overhead target of at most 5% and diagnostics default OFF.

Independent review and owner approval remain pending in Draft PR #24. P2A-T03 and all subsequent tasks, production migration, merge, release and deployment remain unauthorized. [Publication preflight](evidence/P2A-T02-R3/PUBLICATION-PREFLIGHT.md)
