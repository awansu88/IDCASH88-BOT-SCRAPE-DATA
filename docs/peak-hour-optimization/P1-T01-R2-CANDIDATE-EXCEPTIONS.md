# CANDIDATE — P1-T01 R2

**TECHNICAL REVIEW: PENDING**  
**OWNER APPROVAL: PENDING**

Option C authorizes this approach. This register records the proposed changes for individual review. Future changes require separate authorization.

## Protection inventory

| Original assertion and reference | Original scope and intent | R2 treatment |
| --- | --- | --- |
| [Hotfix 13H K–L](../../scripts/verify-hotfix13h-paused-renderer-state.js#L46), pre-13H `d897b98f5f4d6633b32e148e65186a0669bacc05` | Change-set restrictions for engine, failure policy, IPC, preload, sources, lockfiles and schema. Package dependencies compared with that commit. | Original change-set and dependency assertions preserved verbatim. |
| [Hotfix 13H reviewed hashes](../../scripts/verify-hotfix13h-paused-renderer-state.js#L55), six canonical SHA-256 literals | Entire monitoring engine, FAST adapter, failure policy, raw parser, deposit resolver and shared parser. Freeze reviewed backend while verifying renderer pause synchronization. | Verify that historical engine and FAST source from `19c31146655e15b4597d4c66dde920e95f14631a` first reproduces each original digest, apply the exact patches, then compare the entire resulting files. Other four literal checks and all pause assertions unchanged. |
| [Sensitive logging](../../scripts/verify-sensitive-logging.js#L161), `d63b003cc8cafe634ff86e9c4fc46edebf003917` | Ten whole files. Also protects the shared parser from `function amount(` to the diagnostics boundary and failure policy from `const PAUSE_REASONS` onward. Protects source around existing redaction and no-change checks, with CRLF normalization only. | FAST adapter and central ingest require exact patches. Eight whole-file and both protected-region comparisons retain their original reference and implementation. Executed redaction and safe debugging assertions unchanged. |
| [Phase 5 parser parity](../../scripts/verify-phase5-parser-parity.js#L157), six canonical SHA-256 literals | Shared parser, resolver, layouts, HTML mapper, raw parser and fingerprint generator. Also checks source wiring and absence of remote APIs. | No touched hashed file. LEGACY scanner times the existing mapper call, which includes its DOM snapshot. FAST times the existing raw parser invocation in its caller. Entire verifier unchanged. |
| [Phase 10 configuration guards](../../scripts/verify-phase10-source-mode.js#L174) and [Hotfix 13C ownership and packaging guards](../../scripts/verify-hotfix13c-export-per-page.js#L210) | Source-mode wiring, writer ownership, SQLite schema, payload and dependency guards. Phase 10 uses HEAD for its existing dependency check. | No adaptation. Existing scope and references retained. |

## Exact candidate changes

| File and location | Exact patch and immutable inputs | Purpose and contract | Evidence |
| --- | --- | --- | --- |
| [Monitoring engine](../../src/main/services/monitoring-engine.ts#L246), [worker scope](../../src/main/services/monitoring-engine.ts#L492), [profile work](../../src/main/services/monitoring-engine.ts#L610), [ingest](../../src/main/services/monitoring-engine.ts#L718) | [monitoring-engine.ts.patch](../../scripts/support/p1-t01-r2/monitoring-engine.ts.patch), pinned `19c3114…` source and original 13H digest. | Add optional performance dependency and run/cycle/profile scope. Time existing duplicate fingerprint generation, forward page timing to existing ingest, associate BATCHED rows in original order, report existing ingest result or error. Fixtures retain callback presence and order, source selection, duplicate results, awaited drain and batch triggers. | Engine mutation cases for export trigger and unrelated diagnostics-named statement. Three-way profile and export trace comparison. |
| [FAST adapter](../../src/main/sources/fast-http-source-adapter.ts#L103) | [fast-http-source-adapter.ts.patch](../../scripts/support/p1-t01-r2/fast-http-source-adapter.ts.patch), pinned `19c3114…` plus original 13H digest, and separately reviewed `d63b003…` whole file. | Add a page scope, acquisition/parser/body and existing callback timers. Capture existing trusted counts and exit reason. Keeps original GET/POST dispatch, authorization preparation, one body read, one parse, original URL and pagination checks, original awaited callback and thrown errors. | Mutation cases for termination, callback await, 401 classification, raw URL logging, changed and missing timing hunks. First POST, sequential GET and request/response handling covered by legacy regressions and parity. |
| [Central ingest](../../src/main/services/central-ingest-service.ts#L22) | [central-ingest-service.ts.patch](../../scripts/support/p1-t01-r2/central-ingest-service.ts.patch), reviewed `d63b003…` whole file. | Add optional timing around the same fingerprint invocation and awaited UNIQUE claim. Validation, transaction construction, return values, claim and error propagation remain at their original boundaries. A total callback span cannot distinguish fingerprint and claim without measuring them at this call site. | Mutation of identity at the UNIQUE claim is rejected. Three-way actual SQLite results and Sheets logical payload compared. |

[Candidate verifier](../../scripts/support/p1-t01-r2/integrity.js) pins allowed file/reference pairs. It loads historical source through Git, validates the original 13H hash when applicable, checks the identity of the static patch artifact, validates its one-file target, applies it to an isolated temporary copy, and compares the full normalized output. It has no runtime regeneration or bypass. Original verifier modifications are visible with `git diff -- scripts/verify-hotfix13h-paused-renderer-state.js scripts/verify-sensitive-logging.js`. Each linked patch is the exact protected-source diff. Indented FAST/LEGACY blocks can also be reviewed with `git diff -w`.

[Mutation fixtures](../../scripts/support/p1-t01-r2/mutations.js) use temporary or in-memory inputs. The Phase 5/13H parser mutation is detected by its original unchanged hash, outside the adapted assertions. Additional tests reject unauthorized and unavailable history plus missing, malformed and changed patch artifacts. File- and region-level scopes remain distinct. The equivalent guards do not prove runtime behavior by themselves. Synthetic parity and existing regression results are reported separately.

## Original-to-candidate verifier diff

```diff
diff --git a/scripts/verify-hotfix13h-paused-renderer-state.js b/scripts/verify-hotfix13h-paused-renderer-state.js
index 991d375..c0fbe47 100644
--- a/scripts/verify-hotfix13h-paused-renderer-state.js
+++ b/scripts/verify-hotfix13h-paused-renderer-state.js
@@ -3,6 +3,7 @@ const assert = require('assert');
 const fs = require('fs');
 const path = require('path');
 const { execFileSync } = require('child_process');
+const { frozen, hasException, verifyCandidate } = require('./support/p1-t01-r2/integrity');
 
 const ROOT = path.resolve(__dirname, '..');
 const BASE = 'd897b98f5f4d6633b32e148e65186a0669bacc05';
@@ -62,8 +63,10 @@ const phase2Baselines = {
   "src/main/sources/deposit-page-parser.ts": "384fb9d3c9607ca52bf2d750ff35fbda5ada1f1fcfd0e31635fee744fdb44f8d"
 };
 for (const [file, expected] of Object.entries(phase2Baselines)) {
-  assert.strictEqual(require('crypto').createHash('sha256').update(
-    fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), expected);
+  const actual = fs.readFileSync(path.join(ROOT, file), 'utf8');
+  if (hasException(file)) verifyCandidate(ROOT, file, frozen, actual, expected);
+  else assert.strictEqual(require('crypto').createHash('sha256').update(
+    actual.replace(/\r\n/g, '\n')).digest('hex'), expected);
 }
 assert(!changed.some(file => !phase2Baselines[file] && (frozenBackend.includes(file) ||
   (file.startsWith('src/main/sources/') && file !== 'src/main/sources/deposit-table-layouts.ts'))));
diff --git a/scripts/verify-sensitive-logging.js b/scripts/verify-sensitive-logging.js
index c26d235..070ece7 100644
--- a/scripts/verify-sensitive-logging.js
+++ b/scripts/verify-sensitive-logging.js
@@ -158,6 +158,7 @@ async function fastCases(){
     assert.strictEqual(result.terminationReason,scenario==='valid'?'MAX_SCAN_REACHED':scenario==='login'?'SESSION_EXPIRED':'UNSAFE_RESPONSE');check();
   }
 }
+const { hasException, verifyCandidate } = require('./support/p1-t01-r2/integrity');
 // Ignore only checkout newline conversion; every other source byte remains protected.
 const normalizeNewlines=source=>source.replace(/\r\n/g,'\n');
 function assertProtected(actual,expected,message){
@@ -174,8 +175,11 @@ function assertProtected(actual,expected,message){
   for(const file of ['src/main/sources/deposit-column-resolver.ts','src/main/sources/deposit-table-layouts.ts',
     'src/main/services/fingerprint-generator.ts','src/main/services/central-ingest-service.ts','src/main/services/sqlite-service.ts',
     'src/main/services/database-migration.ts','src/main/services/google-sheets-service.ts','src/main/services/pending-export-recovery.ts',
-    'src/main/sources/raw-http-html-parser.ts','src/main/sources/fast-http-source-adapter.ts'])
-    assertProtected(fs.readFileSync(path.join(root,file),'utf8'),baseline(file),'protected implementation changed: '+file);
+    'src/main/sources/raw-http-html-parser.ts','src/main/sources/fast-http-source-adapter.ts']) {
+    const actual=fs.readFileSync(path.join(root,file),'utf8');
+    if (hasException(file)) verifyCandidate(root,file,reviewed,actual);
+    else assertProtected(actual,baseline(file),'protected implementation changed: '+file);
+  }
   const parserFile='src/main/sources/deposit-page-parser.ts';
   const pureBody=source=>source.slice(source.indexOf('function amount('),source.indexOf('/** Allowlisted structural diagnostics'));
   assertProtected(pureBody(fs.readFileSync(path.join(root,parserFile),'utf8')),pureBody(baseline(parserFile)));
```
