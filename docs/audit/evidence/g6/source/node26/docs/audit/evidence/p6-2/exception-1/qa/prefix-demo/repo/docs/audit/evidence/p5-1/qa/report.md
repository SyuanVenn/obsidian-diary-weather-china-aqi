# P5.1 Independent QA & Review Report (Attempt 1)

- **Task**: `P5.1` (Attempt 1 — Independent QA / Reviewer)
- **Verdict**: **PASS**
- **Reviewed SHA**: `929951d2b6b5bca399fd2f25afe8635ed77efca4`
- **Base SHA**: `646fde0a4dc3f90d933c52d7be00a47228364a90`
- **Checkout**: `/tmp/diary-p51-qa` (detached HEAD, tracked tree unmodified/read-only)
- **Evidence Directory**: `/tmp/diary-p51-qa-evidence`

---

## 1. Diff Scope, Build, Bundle & Regression Checks

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `git rev-parse HEAD && git status --short --branch` | 0 | Clean detached HEAD at `929951d2b6b5bca399fd2f25afe8635ed77efca4` | [repo-state.txt](file:///tmp/diary-p51-qa-evidence/repo-state.txt) |
| `git diff --name-status 646fde0..HEAD` | 0 | 15 allowlisted files only (`docs/task-lifecycle.md`, `src/core/taskLifecycle.ts`, `src/main.ts`, `src/core/noteProcessor.ts`, `src/core/provenanceActions.ts`, `src/ui/provenancePreviewModal.ts`, `src/api/openMeteo.ts`, `src/api/requestQueue.ts`, `test/*`) | [diff-scope.txt](file:///tmp/diary-p51-qa-evidence/diff-scope.txt), [diff-stat.txt](file:///tmp/diary-p51-qa-evidence/diff-stat.txt), [diff-src.patch](file:///tmp/diary-p51-qa-evidence/diff-src.patch) |
| `git diff --check 646fde0..HEAD` | 2 | Minor non-blocking: `test/main-lifecycle.test.ts:559: new blank line at EOF.` (0 errors in `src/` or `docs/`) | [diff-check.txt](file:///tmp/diary-p51-qa-evidence/diff-check.txt) |
| `npm ci --offline` | 0 | Clean install of 19 dev packages | [npm-ci.txt](file:///tmp/diary-p51-qa-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p51-qa-evidence/typecheck.txt) |
| `npm test` (default TZ) | 0 | **348/348 pass** (316 baseline preserved + 32 P5.1 tests; 0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p51-qa-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **348/348 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p51-qa-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p51-qa-evidence/build.txt) |
| `sha256sum main.js` | 0 | `0c0527d09b2a9e356379fc537f1f1dc9dd57bfd8bd5696ad5b6cb98e26c097db` | [main.js.sha256](file:///tmp/diary-p51-qa-evidence/main.js.sha256) |
| Bundle requires & Node runtime scan | 0 / 1 | Only `require("obsidian")`; 0 Node runtime APIs; `npm ls --omit=dev --depth=0` empty | [bundle-requires.txt](file:///tmp/diary-p51-qa-evidence/bundle-requires.txt), [bundle-node-scan.txt](file:///tmp/diary-p51-qa-evidence/bundle-node-scan.txt), [runtime-deps.txt](file:///tmp/diary-p51-qa-evidence/runtime-deps.txt) |
| Baseline / G02 / G3 / REPAIR-003 / REPAIR-004 suites | 0 | **193/193 pass** across 12 suites | [regressions.txt](file:///tmp/diary-p51-qa-evidence/regressions.txt) |

---

## 2. Prior Accepted QA Suites Against Candidate Checkout

All prior representative suites were copied to `/tmp/diary-p51-qa-evidence/prior-suites/` with only import paths adapted to `/tmp/diary-p51-qa`, and run in both default TZ and `TZ=America/Los_Angeles`:

| Suite | Default TZ (Exit) | LA TZ (Exit) | Result & Adjudication |
|---|---:|---:|---|
| G4 `g4-e2e-corrected` | 0 | 0 | **8/8 PASS** — [g4-e2e-corrected.txt](file:///tmp/diary-p51-qa-evidence/prior-suites/g4-e2e-corrected.txt) |
| P4.2 `acceptance` | 0 | 0 | **13/13 PASS** — [acceptance.txt](file:///tmp/diary-p51-qa-evidence/prior-suites/acceptance.txt) |
| P4.2 `adversarial` | 0 | 0 | **7/7 PASS** — [adversarial.txt](file:///tmp/diary-p51-qa-evidence/prior-suites/adversarial.txt) |
| P4.3 `p43-qa3-adversarial` (unmodified) | 1 | 1 | 4/5 pass; 1 expected P5.1 contract distinction in `QA3-5`: calling `opened[0].onCancel?.()` now cancels `modalToken`, so re-invoking `opened[0].onConfirm(["weather"])` on the already-cancelled session is intentionally blocked — [p43-qa3-adversarial.txt](file:///tmp/diary-p51-qa-evidence/prior-suites/p43-qa3-adversarial.txt) |
| P4.3 `p43-qa3-adversarial-p51-adapted` | 0 | 0 | **5/5 PASS** (verifies cancelled session blocks `onConfirm`, and freshly reopened modal confirms cleanly) — [p43-qa3-adversarial-p51-adapted.txt](file:///tmp/diary-p51-qa-evidence/prior-suites/p43-qa3-adversarial-p51-adapted.txt), [diff](file:///tmp/diary-p51-qa-evidence/prior-suites/p43-qa3-adversarial-p51-adapted.diff) |

---

## 3. New Independent P5.1 Adversarial Verification

A new independent 8-test adversarial suite ([p51-independent-qa.test.ts](file:///tmp/diary-p51-qa-evidence/independent/p51-independent-qa.test.ts)) was written without importing any worker test files, passing **8/8** in both default TZ ([p51-independent-qa.txt](file:///tmp/diary-p51-qa-evidence/independent/p51-independent-qa.txt), exit 0) and `TZ=America/Los_Angeles` ([p51-independent-qa-la.txt](file:///tmp/diary-p51-qa-evidence/independent/p51-independent-qa-la.txt), exit 0):

1. **QA-1 (`fillNote` every async boundary & fallback/cache guards)**: Cancelled before start, on `RequestQueue` cache-hit, while queued behind `maxConcurrency=1` (zero dispatch), during `geocodeCity`, during `cacheLocation`, during `fetchWeather` (including error-after-cancel), between `fetchWeather` and `fetchAirQuality`, during `fetchAirQuality`, across all 5 native WebCrypto provenance hashing awaits, and inside a deferred `processFrontMatter` callback before mutation. Verified zero `defaultCity` fallback writes and zero partial writes. Verified post-commit cancel retains `status: "success"` and actual `updated` fields.
2. **QA-2 (`autoUpdateWeatherNote` boundaries & `writePending`)**: Cancelled during `cityIdentityDigest`, `templateSha256`, `buildFieldProvenance`, archive fetch error (blocking `writePending`), and inside `writePending`'s deferred `processFrontMatter` callback; verified non-cancelled failure writes metadata-only `pending` truthfully and post-commit cancel retains actual `updated` / `pendingRecorded` state.
3. **QA-3 (`RequestQueue` honest physical slot accounting & epoch isolation)**: Two hung physical requests cancelled -> logical callers reject immediately and both `15_000ms` `withTimeout` timers are cleared (`clock.pendingTimers() === 0`), while physical slots remain held (`maxConcurrency=2` blocks 3rd/4th requests). Settling one hung request with HTTP 500 opens only 1 slot and does not trip `circuitFailureThreshold=1` or populate cache. Verified shared same-key dedup waiters (cancelling 1 leaves the other live; cancelling all skips late cache write), cache-hit abort, and `resetState()` `stateEpoch` isolation against late failures/slots.
4. **QA-4 (All registered commands, `create` + metadata poll cancellation, idempotent unload)**: Verified `fill-current-note`, `force-refresh-current-note`, `update-current-note-archived-weather`, and `cancel-running-tasks` (disabled when idle, cancels in-flight task when active); verified `create` auto-fill initial delay and `waitForMetadataCache` polling timers clean immediately on cancel; verified repeated `onunload()`/`unload()`/`onunload()` idempotency, `create` listener detachment, and post-unload `emitCreate` creating 0 tasks/timers.
5. **QA-5 (Same-instance & fresh-instance reload, `TFile` lock ownership, `onload` abort)**: Gen 1 holds `TFile` lock on deferred `processFrontMatter`; `onunload()` -> `onload()` (Gen 2) acquires lock on same file and renames it; Gen 1 settles and its `finally` fails to release Gen 2's lock (`runArchiveUpdate` returns `"busy"`); retained Gen 1 modal button/`onConfirm` produces zero writes after Gen 2 reload; fresh Instance 2 cannot hit Instance 1's cleared `RequestQueue` cache; `onunload()` during suspended `loadData()` aborts `onload()` cleanly with 0 commands/listeners.
6. **QA-6 (Provenance actions & modal close)**: Verified `previewLegacyAdoption`, `adoptLegacyFields`, `rollbackProvenanceFields`, `removeProvenanceFields`, `migrateNoteProvenance`, and `writeMigrationTransaction` pre-callback cancellation and post-commit retention; verified `cancelActiveTasks()` closes open `ProvenancePreviewModal`.
7. **QA-7 & QA-8 (`runBatch` partial/post-commit accounting & explicit settings intent preservation)**: Verified `BatchResult` (`total=4, success=1, partial=1, cancelled=1, notStarted=1`) and post-commit batch cancel (`total=4, success=2, cancelled=0, notStarted=2`) with 0 dangling timers; verified explicit `saveSettings` and `saveCityChoice` intents still commit after task cancellation and `onunload()`, while cancelled automatic `cacheLocation` returns `null` immediately without writing to disk.

---

## 4. Code & Documentation Audit Summary

- `src/core/taskLifecycle.ts`: Clean `TaskLifecycleManager` / `TaskToken` design; `invalidateAndUnload()` invalidates `loaded = false` and `activeGeneration = 0` before cancelling tasks and running cleanup hooks; `releaseFileLock(file, token)` enforces `fileLocks.get(file) === token`.
- `src/api/requestQueue.ts` & `src/api/openMeteo.ts`: `signal.aborted` checked before `readCache`; `cancelTimeout` clears `withTimeout` timers without releasing physical `active` slots until `settled`; `finishSuccess`/`finishFailure` guard against `job.done` and `job.epoch !== this.stateEpoch`; `clearCache()` preserves physical slot accounting on unload.
- `src/core/noteProcessor.ts`, `src/core/provenanceActions.ts`, `src/ui/provenancePreviewModal.ts`, `src/main.ts`: Every `await` boundary and `processFrontMatter` callback entry is guarded; post-commit cancellation avoids clobbering `committed` results; `docs/task-lifecycle.md` matches actual behavior and explicitly states physical `requestUrl` slot retention, non-rollback of committed transactions, P5.2/P5.3 deferrals, and offline synthetic limits.

---

## 5. Findings & Limits

- **Blocking findings**: None.
- **Non-blocking findings**:
  - `NB-P51-1` (minor): `git diff --check` exits 2 on a trailing blank line at EOF in `test/main-lifecycle.test.ts:559` (zero whitespace errors in `src/` or `docs/`).
- **Limits (not executed)**:
  - Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo APIs were not executed.
  - P5.2 template readiness debounce and P5.3 dry-run UI / 1000-task bounds remain out of scope for P5.1.
