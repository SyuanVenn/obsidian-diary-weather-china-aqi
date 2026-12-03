# P5.3 Independent QA & Reviewer Report (Attempt 1)

- **Verdict**: **FAIL**
- **Task**: `P5.3` (Attempt 1 — Independent QA / Reviewer)
- **Reviewed Candidate SHA**: `d19540f2a6e0219b5f6b3c4e1839dfef6cc98691`
- **Base SHA**: `91db16189ac0ca4852619522a15c25f8da4433fd`
- **Checkout**: `/tmp/diary-p53-qa` (detached, clean tracked tree)
- **Evidence Directory**: `/tmp/diary-p53-qa-evidence`

---

## 1. Diff Scope, Build, Bundle & Baseline Checks

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `git rev-parse HEAD` & `git status --short` | 0 | Clean detached HEAD at `d19540f2a6e0219b5f6b3c4e1839dfef6cc98691` | [repo-head.txt](file:///tmp/diary-p53-qa-evidence/repo-head.txt), [repo-status.txt](file:///tmp/diary-p53-qa-evidence/repo-status.txt) |
| `git diff --name-only 91db161..d19540f` | 0 | 21 allowlisted changed paths; zero AQI/API/requestQueue/schema/dependency edits | [diff-scope.txt](file:///tmp/diary-p53-qa-evidence/diff-scope.txt) |
| `git diff --check 91db161..d19540f` | 2 | Minor non-blocking: `test/main-batch.test.ts:666: new blank line at EOF.` (0 errors in `src/`/`docs/`) | [diff-check.txt](file:///tmp/diary-p53-qa-evidence/diff-check.txt) |
| `npm ci --offline` | 0 | PASS | [npm-ci.txt](file:///tmp/diary-p53-qa-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p53-qa-evidence/typecheck.txt) |
| `npm test` (default TZ) | 0 | **387/387 pass** (373 baseline preserved; 0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p53-qa-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **387/387 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p53-qa-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p53-qa-evidence/build.txt) |
| `sha256sum main.js` | 0 | `f091c50f337355599d732513db3d5550d03ac00de862c0b403da245c1806bb16` | [main.js.sha256](file:///tmp/diary-p53-qa-evidence/main.js.sha256) |
| Bundle requires / Node scan / Runtime deps | 0 / 1 / 0 | Only `require("obsidian")`; 0 Node runtime modules; 0 runtime dependencies | [bundle-requires.txt](file:///tmp/diary-p53-qa-evidence/bundle-requires.txt), [bundle-node-scan.txt](file:///tmp/diary-p53-qa-evidence/bundle-node-scan.txt), [runtime-deps.txt](file:///tmp/diary-p53-qa-evidence/runtime-deps.txt) |

---

## 2. Prior Accepted QA Suites on Candidate Checkout

| Suite | Default TZ (Exit) | LA TZ (Exit) | Result & Contract Adjudication |
|---|---:|---:|---|
| G4 `g4-e2e-corrected` | 0 | 0 | **8/8 PASS** — [g4-e2e-corrected.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/g4-e2e-corrected.txt) |
| P5.1 `p51-independent-qa` | 0 | 0 | **8/8 PASS** (explicit `runBatch()` API preserved with dry-run plan + revalidation) — [p51-independent-qa.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/p51-independent-qa.txt) |
| P5.2 `p52-independent-qa` (unmodified) | 1 | 1 | 5/6 pass; `QA-M6` failed because P5.3 `P52-NB1` intentionally replaces `"__circular__"` string sentinel with `null` / `"unsafe-frontmatter"` — [p52-independent-qa.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-independent-qa.txt) |
| P5.2 `p52-independent-qa-p53-adapted` | 0 | 0 | **6/6 PASS** (asserts `null` & `"unsafe-frontmatter"` for cycles; `.diff` preserved) — [p52-independent-qa-p53-adapted.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-independent-qa-p53-adapted.txt), [diff](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-independent-qa-p53-adapted.diff) |
| P5.2 `p52-edge-probes` (unmodified) | 1 | 1 | 3/4 pass; `Probe-4` expected 200-level nesting to return a string, whereas P5.3 `SNAPSHOT_MAX_DEPTH=64` intentionally fails closed with `null` — [p52-edge-probes.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-edge-probes.txt) |
| P5.2 `p52-edge-probes-p53-adapted` | 0 | 0 | **4/4 PASS** (`bigIntThrew=false`, `deep200Ok=false`, `deep15000StackThrew=false`; `.diff` preserved) — [p52-edge-probes-p53-adapted.txt](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-edge-probes-p53-adapted.txt), [diff](file:///tmp/diary-p53-qa-evidence/prior-suites/p52-edge-probes-p53-adapted.diff) |

---

## 3. Independent Adversarial Matrix & 1,000-Note Resource Results

New independent suites built without importing worker `test/*batch*.test.ts`:
- [p53-independent-qa.test.ts](file:///tmp/diary-p53-qa-evidence/independent/p53-independent-qa.test.ts): **3/4 pass, 1 fail (`QA-M3`)** — [p53-independent-qa.txt](file:///tmp/diary-p53-qa-evidence/independent/p53-independent-qa.txt) (exit 1 default + LA TZ).
- [p53-guard-probes.test.ts](file:///tmp/diary-p53-qa-evidence/independent/p53-guard-probes.test.ts): **2/4 pass, 2 fail (`PROBE-G2`, `PROBE-G3`)** — [p53-guard-probes.txt](file:///tmp/diary-p53-qa-evidence/independent/p53-guard-probes.txt) (exit 1 default + LA TZ).
- [p53-resources-and-stress.test.ts](file:///tmp/diary-p53-qa-evidence/independent/p53-resources-and-stress.test.ts): **2/2 pass** — [p53-resources-and-stress.txt](file:///tmp/diary-p53-qa-evidence/independent/p53-resources-and-stress.txt) (exit 0 default + LA TZ).

### Matrix Summary
1. **Dry-run preview & scope (`QA-M1`) — PASS**: Registered `fill-diary-folder` opens `BatchPreviewModal` with `0` `TestRequests`, `0` `defaultRequestQueue.run`, `0` `saveData`, `0` `processFrontMatter`, and `0` body reads across planning, pagination, filtering, selection toggling, and cancel. Verified strict folder/extension boundaries, legacy `0`/`false`/complex/text preservation, provenance OFF (foreign metadata untouched) vs ON (foreign metadata conflict + disabled checkbox), and pure local-date capability estimates.
2. **Frozen snapshots & untrusted selection (`QA-M2`) — PASS**: Mutating live `settings` or `savedLocations` does not mutate frozen `BatchPlan` snapshots; untrusted selection containing conflict/bogus rowIds cannot execute excluded files; double confirm / plan replay aborts; move-outside, rename, and same-path `TFile` replacement yield conflicts with zero blind writes.
3. **Per-file revalidation & guards (`QA-M3`, `PROBE-G1..G3`) — FAIL (`P53-B1`, `P53-B2`)**:
   - Mid-batch edit on 2nd note while 1st note is blocked in-flight fails closed on 2nd note's turn with 0 network calls; same-name city cache coordinate/timezone drift caught by `validateCityResolution` (`PROBE-G1`).
   - **Blocking gaps found**: `QA-M3` (`2` unplanned HTTP requests on metadata getter drift), `PROBE-G2` (`weather=1, air=1` unplanned requests after note edit during `geocodeCity` await), and `PROBE-G3` (`validateBatchCityResolution` silently overwriting `batchResolvedCities`).
4. **Progress UI, cancellation & locks (`QA-M4`) — PASS**: Batch-scoped cancel in `BatchProgressModal` (before start, queued behind manual slot, in-flight, between files, post-commit) leaves unrelated manual `fill-current-note` task alive to commit; early progress modal close is safe; `cancel-running-tasks` cancels all; reload blocks stale preview modal `onConfirm`.
5. **1,000-note bounded resources (`QA-R1`) — PASS** ([resource-measurements.json](file:///tmp/diary-p53-qa-evidence/resource-measurements.json)):
   - `concurrency=1`: 1,000/1,000 real commits (2,000 fields, 2,000 HTTP requests), `planDurationMs=235`, `executionDurationMs=2113`, `planRowsBytes=1,632,891` (`1,633` B/row, invariant to 4KB unrelated frontmatter & 1.2KB body), `peakActiveTasks=1`, `peakPendingTimers=1`, `peakQueueConcurrency=1`, `peakPreviewDomNodes=175`, `peakProgressDomNodes=11`, final leaks `0`.
   - `concurrency=2`: 1,000/1,000 real commits (2,000 fields, 2,000 HTTP requests), `planDurationMs=210`, `executionDurationMs=2018`, `peakActiveTasks=1`, `peakPendingTimers=2`, `peakQueueConcurrency=2`, `peakPreviewDomNodes=175`, `peakProgressDomNodes=11`, final leaks `0`.
   - Mid-batch cancel at 10 committed files: `committedFiles=10`, `processed=10`, `notStarted=990`, `0` dangling timers/tasks.
6. **`P52-NB1` bounded snapshot closure (`QA-R2`, `p52-adapted`) — PASS with non-blocking observations**: Depth 64, node 4096, char 262144, cycles, `BigInt`, `Symbol`, `Function`, `NaN`/`Infinity`/`-Infinity`, invalid `Date`, non-plain objects, and throwing accessors fail closed without sentinel collision; `AutoFillReadinessCoordinator` rejects malformed snapshots and recovers when valid facts arrive before deadline. See `P53-NB1`/`P53-NB2` below.
7. **UI XSS, privacy & docs (`QA-M1`, `PROBE-G4`) — PASS**: Untrusted city/path payloads render via plaintext DOM (`createEl`/`setText`) with zero `<script>`/`<img>`/`<svg>` injection; zero coordinates, URLs, SHA-256 hashes, generation IDs, or note body text in UI/logs; `README.md`, `PRD.md`, `docs/batch-fill.md`, `docs/auto-fill-readiness.md`, and `docs/task-lifecycle.md` accurately describe behavior and limits.

---

## 4. Blocking Findings

### `P53-B1` (High): `fillNote()` revalidation gaps allow unplanned Open-Meteo network requests on metadata getter drift and during `requires-lookup` geocoding await
- **Owning paths**: `src/core/noteProcessor.ts`, `src/core/batchRunner.ts`
- **Root cause**:
  1. `fillNote()` (`src/core/noteProcessor.ts:267-278`) invokes `batchGuard.validatePreRequest()` *before* reading `app.metadataCache.getFileCache(file)?.frontmatter` at line 277 and building `snapshot` (lines 345-352), and never validates the read `frontmatter` against `batchGuard` before calling `resolveCityLocation()`, `fetchWeather()`, and `fetchAirQuality()`.
  2. For `cityStatus === "requires-lookup"`, after awaiting `resolveCityLocation()` (`geocodeCity` + `cacheLocation`) at line 356, `fillNote()` proceeds directly to `fetchWeather()` (line 403) and `fetchAirQuality()` (line 428) without re-running `batchGuard.validatePreRequest()`.
- **Repro & Actual vs Expected**:
  - `QA-M3` (`p53-independent-qa.txt`): Drifting `getFileCache` between `validatePreRequest()` and `fillNote` line 277 (`2024-01-05` -> `2024-01-06`) sent **2 unplanned HTTP requests** (`forecast` + `air-quality` for `2024-01-06`) before failing at commit (`conflict=1, committed=0`).
  - `PROBE-G2` (`p53-guard-probes.txt`): Editing note frontmatter (`天气: "手写晴"`) while `geocodeCity("杭州")` was suspended sent **1 weather + 1 air-quality request** (`weather=1, air=1`) before failing at commit.
  - **Expected**: `0` unplanned network requests; `fillNote()` must validate the exact `frontmatter` it reads (and bind `NoteSnapshot` to the validated preview precondition) before any network call, and re-run `batchGuard.validatePreRequest()` after `resolveCityLocation()` before `fetchWeather`/`fetchAirQuality`.

### `P53-B2` (Medium): `validateBatchCityResolution()` blindly overwrites `batchResolvedCities` on `requires-lookup` alias mismatch
- **Owning path**: `src/core/batchPlanner.ts` (`validateBatchCityResolution`, lines 1020-1039)
- **Root cause**: When `precondition.cityStatus === "requires-lookup"`, `validateBatchCityResolution` neither checks `alias !== precondition.locationName` nor checks whether `batchResolvedCities.get(alias)` already maps to a different `cityIdentityKey` before executing `batchResolvedCities.set(alias, resolvedKey)`.
- **Repro & Actual vs Expected**: `PROBE-G3` (`p53-guard-probes.txt`) called `validateBatchCityResolution` with `rec1` (`providerId: 1`) then `rec2` (`providerId: 2`) for `"杭州"`; the second call returned `null` and overwrote `batchResolvedCities`. Expected non-null conflict rejection.

---

## 5. Non-Blocking Findings

- **`P53-NB1` (`src/core/boundedSnapshot.ts:140,179,252`)**: `Object.keys(obj).sort()` runs before checking `depth >= maxDepth` / `nodesVisited + keys.length > maxNodes`, and `JSON.stringify()` runs on strings/keys before checking `charCount + len + 2 > maxChars`. Stress tests (`200k` keys in `42.64ms`, `20M`-char string in `30.53ms`) still fail closed (`node-limit` / `size-limit`), but pre-checking budget before sort/stringify is recommended during rework to avoid unnecessary CPU/heap spikes on extreme inputs.
- **`P53-NB2` (`src/core/boundedSnapshot.ts:313`)**: `createBoundedFrontmatterSnapshot` calls `isPlainObject(frontmatter)` outside `try/catch`, so a hostile root `Proxy` with a throwing `getPrototypeOf` trap throws uncaught (`PROBE_BOUNDED_STRESS: proxyUncaught=Error: proxy proto boom`). Nested throwing Proxies are already caught at line 298, and Obsidian `metadataCache` provides parsed YAML objects, so practical risk is low; wrapping line 313 in `try/catch` closes this cleanly.
- **`P53-NB3` (`test/main-batch.test.ts:666`)**: Trailing blank line at EOF causes `git diff --check` exit 2 (zero whitespace errors in `src/` or `docs/`).

---

## 6. Limits

- Offline synthetic harness only (`SyntheticVault`, `FakeClock`, `TestRequests`, `test/stubs/obsidian.ts`). Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo endpoints were not executed.
- Mid-batch cancellation preserves and reports already-committed `processFrontMatter` transactions rather than rolling them back.
