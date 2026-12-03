# P5.3 Independent QA & Reviewer Report (Attempt 2 / Rework 1)

- **Verdict**: **FAIL**
- **Task**: `P5.3` (Attempt 2 — Fresh Independent QA / Reviewer on Rework 1)
- **Reviewed Candidate SHA**: `1503719cdca0d2d42608e3e2c616489eb4beeb00`
- **Original Base SHA**: `91db16189ac0ca4852619522a15c25f8da4433fd`
- **Rework 1 Base SHA**: `d19540f2a6e0219b5f6b3c4e1839dfef6cc98691`
- **Checkout**: `/tmp/diary-p53-qa2` (detached, clean tracked tree)
- **Evidence Directory**: `/tmp/diary-p53-qa2-evidence`

---

## 1. Diff Scope, Build, Bundle & Repository Baseline Checks

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `git rev-parse HEAD` & `git status --short` | 0 | Clean detached HEAD at `1503719cdca0d2d42608e3e2c616489eb4beeb00` | [repo-head.txt](file:///tmp/diary-p53-qa2-evidence/repo-head.txt), [repo-status.txt](file:///tmp/diary-p53-qa2-evidence/repo-status.txt) |
| `git diff --name-only` (`91db161..1503719` & `d19540f..1503719`) | 0 | 21 allowlisted paths (full phase); 10 allowlisted paths (rework 1) | [diff-scope-full.txt](file:///tmp/diary-p53-qa2-evidence/diff-scope-full.txt), [diff-scope-r1.txt](file:///tmp/diary-p53-qa2-evidence/diff-scope-r1.txt), [rework-r1.diff](file:///tmp/diary-p53-qa2-evidence/rework-r1.diff) |
| `git diff --check 91db161..1503719` | 0 | **PASS** (`P53-NB3` EOF blank line fixed; 0 whitespace errors) | [diff-check.txt](file:///tmp/diary-p53-qa2-evidence/diff-check.txt) |
| `npm ci --offline` | 0 | **PASS** | [npm-ci.txt](file:///tmp/diary-p53-qa2-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | **PASS** | [typecheck.txt](file:///tmp/diary-p53-qa2-evidence/typecheck.txt) |
| `npm test` (default TZ) | 0 | **390/390 PASS** (387 prior baseline retained + 3 rework regressions; 0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p53-qa2-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **390/390 PASS** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p53-qa2-evidence/tests-la.txt) |
| `npm run build` | 0 | **PASS** (`tsc -noEmit` + `main.js`) | [build.txt](file:///tmp/diary-p53-qa2-evidence/build.txt) |
| `sha256sum main.js` | 0 | `72f64707d03e3a2daa55c5a4c373e140ec97fa5ebaca47beaff8243239f8945a` | [main.js.sha256](file:///tmp/diary-p53-qa2-evidence/main.js.sha256) |
| Bundle requires / Node scan / Runtime deps | 0 / 1 / 0 | Only `require("obsidian")`; 0 Node runtime requires; 0 `Buffer` in `src/`; 0 runtime deps | [bundle-requires.txt](file:///tmp/diary-p53-qa2-evidence/bundle-requires.txt), [bundle-node-scan.txt](file:///tmp/diary-p53-qa2-evidence/bundle-node-scan.txt), [runtime-deps.txt](file:///tmp/diary-p53-qa2-evidence/runtime-deps.txt) |

---

## 2. Prior & Original Independent Suites (Import-Adapted Only)

All original sources from `/tmp/diary-p53-qa-evidence` were preserved untouched and copied with import-path-only adaptations (diffs saved alongside each file):

| Suite | Default TZ (Exit) | LA TZ (Exit) | Result & Notes |
|---|---:|---:|---|
| `g4-e2e-corrected` | 0 | 0 | **8/8 PASS** — [g4-e2e-corrected.txt](file:///tmp/diary-p53-qa2-evidence/prior-suites/g4-e2e-corrected.txt), [diff](file:///tmp/diary-p53-qa2-evidence/prior-suites/g4-e2e-corrected.test.ts.diff) |
| `p51-independent-qa` | 0 | 0 | **8/8 PASS** — [p51-independent-qa.txt](file:///tmp/diary-p53-qa2-evidence/prior-suites/p51-independent-qa.txt), [diff](file:///tmp/diary-p53-qa2-evidence/prior-suites/p51-independent-qa.test.ts.diff) |
| `p52-independent-qa-p53-adapted` | 0 | 0 | **6/6 PASS** — [p52-independent-qa-p53-adapted.txt](file:///tmp/diary-p53-qa2-evidence/prior-suites/p52-independent-qa-p53-adapted.txt), [diff](file:///tmp/diary-p53-qa2-evidence/prior-suites/p52-independent-qa-p53-adapted.test.ts.diff) |
| `p52-edge-probes-p53-adapted` | 0 | 0 | **4/4 PASS** — [p52-edge-probes-p53-adapted.txt](file:///tmp/diary-p53-qa2-evidence/prior-suites/p52-edge-probes-p53-adapted.txt), [diff](file:///tmp/diary-p53-qa2-evidence/prior-suites/p52-edge-probes-p53-adapted.test.ts.diff) |
| `p53-independent-qa` | 0 | 0 | **4/4 PASS** (`QA-M3` now passes: `calls=0`, `conflict=1`, `committed=0`) — [p53-independent-qa.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-independent-qa.txt), [diff](file:///tmp/diary-p53-qa2-evidence/independent/p53-independent-qa.test.ts.diff) |
| `p53-guard-probes` | 0 | 0 | **4/4 PASS** (`PROBE-G1..G4` pass: `PROBE_G1 calls=0`, `PROBE_G2 geo=1 weather=0 air=0`) — [p53-guard-probes.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-guard-probes.txt), [diff](file:///tmp/diary-p53-qa2-evidence/independent/p53-guard-probes.test.ts.diff) |
| `p53-resources-and-stress` | 0 | 0 | **2/2 PASS** (1,000 writable commits at pool=1 & pool=2; mid-batch cancel 10/990; `proxyUncaught=none`) — [p53-resources-and-stress.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-resources-and-stress.txt), [diff](file:///tmp/diary-p53-qa2-evidence/independent/p53-resources-and-stress.test.ts.diff) |

### 1,000-Note Resource Measurements (`QA-R1` on `1503719`)
Source: [resource-measurements.json](file:///tmp/diary-p53-qa2-evidence/resource-measurements.json)
- **`concurrency=1`**: `committedFiles=1000`, `committedFields=2000`, `planDurationMs=236`, `executionDurationMs=2323`, `planRowsBytes=1632891` (actual UTF-8 bytes), `avgRowBytes=1633`, `peakActiveTasks=1`, `peakPendingTimers=1`, `peakQueueConcurrency=1`, `peakPreviewDomNodes=175`, `peakProgressDomNodes=11`, `httpRequestsExecuted=2000`, `finalActiveTasks=0`, `finalPendingTimers=0`, `finalOpenModals=0`.
- **`concurrency=2`**: `committedFiles=1000`, `committedFields=2000`, `planDurationMs=203`, `executionDurationMs=2277`, `planRowsBytes=1632891`, `avgRowBytes=1633`, `peakActiveTasks=1`, `peakPendingTimers=2`, `peakQueueConcurrency=2`, `peakPreviewDomNodes=175`, `peakProgressDomNodes=11`, `httpRequestsExecuted=2000`, `finalActiveTasks=0`, `finalPendingTimers=0`, `finalOpenModals=0`.
- **`midBatchCancel1000`**: `committedFiles=10`, `processed=10`, `notStarted=990`.

---

## 3. New Independent Adversarial Suite & Per-Finding Closure

Suite: [p53-rework1-adversarial.test.ts](file:///tmp/diary-p53-qa2-evidence/independent/p53-rework1-adversarial.test.ts) — **5/10 PASS, 5 FAIL** (exit 1 in both default TZ [p53-rework1-adversarial.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-rework1-adversarial.txt) and LA TZ [p53-rework1-adversarial-la.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-rework1-adversarial-la.txt)).

| Prior Finding | Status | Independent Verification |
|---|---|---|
| `P53-B1` (High) | **CLOSED** | `QA-M3`, `PROBE-G1`, `PROBE-G2`, and `ADV-B1` pass: getter drift inside `fillNote` capture, in-place nested provenance mutation during `fetchWeather` await, external cache tampering during `cacheLocation` await, drift during async `deps.hash` await, and cancelled `BatchNoteGuard` all fail closed with 0 unplanned requests/cache writes; non-batch `fillNote` (`resolveCityLocation` `postCache`/`effectiveRecord` branch) verified unaffected. |
| `P53-B2` (Medium) | **CLOSED** | `PROBE-G3` and `ADV-B2` pass: `validateBatchCityResolution` rejects alias mismatches for both `cached` and `requires-lookup`, records SHA-256 `cityIdentityKey + timezone` in `batchResolvedCities`, rejects independent `providerId`/`lat`/`timezone` conflicts without overwriting, stays idempotent on identical repeats, keeps separate aliases independent, and catches external cache tampering before/after awaits. |
| `P53-NB1` (Low) | **CLOSED** | `QA-R2` (`sparse10MMs=0.08ms`, `wide200kMs=28.78ms`, `long20MMs=0.05ms`) and `ADV-NB1` pass: bounded `for..in` prefix enumeration stops at `maxNodes`/`maxChars` without reading high-index getters or sorting 200k keys; string/key/array budgets checked before `JSON.stringify`/frame expansion; canonical form preserved; UTF-16 code units vs UTF-8 bytes clarified and zero `Buffer` runtime usage verified. |
| `P53-NB2` (Low) | **OPEN (`P53-R1-B1`)** | `ADV-NB2a` (`createBoundedFrontmatterSnapshot`) passes, **but `ADV-NB2b`, `ADV-NB2c`, `ADV-NB2d`, `ADV-NB2f`, and `ADV-NB2g` fail with uncaught exceptions** in `src/core/autoFillReadiness.ts` and `src/core/batchPlanner.ts`. |
| `P53-NB3` (Trivial) | **CLOSED** | `git diff --check 91db161..1503719` exits `0`. |

---

## 4. Residual Blocking Finding (`P53-R1-B1`)

### `P53-R1-B1` (Medium): Root/nested `Proxy` traps and throwing metadata/field getters still escape uncaught in `autoFillReadiness.ts` and `batchPlanner.ts`
- **Owning paths**:
  - `src/core/autoFillReadiness.ts` (`isPlainObject` line 76, `assessNoteAutoFillReadiness` lines 189 & 199–288, `handleMetadataChanged` lines 461–467, `onTimerWake` lines 600–609)
  - `src/core/batchPlanner.ts` (`isPlainObject` line 179, `assessBatchRow` lines 352–353, 368, 385–505, and `revalidateBatchRowFrontmatter` lines 894–924)
- **Root cause**:
  1. `assessNoteAutoFillReadiness()` calls `isPlainObject(cache.frontmatter)` (line 189, which invokes `Object.getPrototypeOf` outside `try/catch`) *before* `createBoundedFrontmatterSnapshot(cache.frontmatter)` (line 192), and subsequently reads `frontmatter[key]` / `readProvenance(frontmatter, ...)` (lines 199–288) outside `try/catch`. `AutoFillReadinessCoordinator.handleMetadataChanged()` and `onTimerWake()` also access `getFileCache()` / `cache?.frontmatter` and call `assessNoteAutoFillReadiness()` without `try/catch`, letting exceptions escape metadata event handlers and timers.
  2. `assessBatchRow()` reads `app.metadataCache.getFileCache(file)` and `cache?.frontmatter` (lines 352–353), calls unguarded `isPlainObject(rawFrontmatter)` (line 368), and reads `frontmatter[key]` via `compactFieldSnapshot` / lines 400–419 / `readProvenance` / `boundedValueDigest` outside `try/catch`. (`revalidateBatchRowFrontmatter` lines 894–924 likewise read `frontmatter[key]` outside `try/catch` when given a dynamic object/Proxy.)
- **Repro & Actual vs Expected** ([p53-rework1-adversarial.txt](file:///tmp/diary-p53-qa2-evidence/independent/p53-rework1-adversarial.txt)):
  - `ADV-NB2b` & `ADV-NB2c`: Root `Proxy` with throwing `getPrototypeOf` trap throws uncaught `Error: root proto boom` from `assessNoteAutoFillReadiness` and `AutoFillReadinessCoordinator.handleMetadataChanged`.
  - `ADV-NB2d`: `cache` with throwing `frontmatter` getter throws uncaught `Error: cache.frontmatter getter boom` from `planBatchFill` / `assessBatchRow`.
  - `ADV-NB2f` & `ADV-NB2g`: Field getter throwing on 2nd read (after `createBoundedFrontmatterSnapshot` succeeded on 1st read) throws uncaught `Error: second date getter boom` / `Error: planner second date getter boom` from `assessNoteAutoFillReadiness` and `compactFieldSnapshot` / `assessBatchRow`.
  - **Expected**: All `getFileCache` / `cache.frontmatter` reads, `isPlainObject` checks, and field extractions in `autoFillReadiness.ts` and `batchPlanner.ts` fail closed cleanly (`not-ready` / `"unsafe-frontmatter"` in readiness; `conflict` / `"unsafe-frontmatter"` row in planner; non-null conflict in revalidator) with zero uncaught exceptions.

---

## 5. Limits

- Offline synthetic verification only (`SyntheticVault`, `FakeClock`, `TestRequests`, `test/stubs/obsidian.ts`). Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo endpoints were not executed.
- Mid-batch cancellation preserves and reports already-committed `processFrontMatter` transactions rather than rolling them back.
