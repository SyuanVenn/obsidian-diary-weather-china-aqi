# P5.1 Worker Delivery Report (Attempt 1)

- **Task**: `P5.1` (Attempt 1, Worker)
- **Status**: `CANDIDATE_READY` (for independent QA; never self-certifies final PASS)
- **Base SHA**: `646fde0a4dc3f90d933c52d7be00a47228364a90`
- **Candidate SHA**: `929951d2b6b5bca399fd2f25afe8635ed77efca4`
- **Branch / Worktree**: `audit/p5-1` at `/tmp/diary-p51-worker`
- **Evidence Directory**: `/tmp/diary-p51-evidence`

---

## Changed Paths (15 files, strictly allowlisted)

- `src/core/taskLifecycle.ts` (new): `TaskLifecycleManager`, `TaskToken`, `TaskCancelledError`, `createTaskToken`, `isCancelledError`, `currentEpochNowMs`.
- `src/api/requestQueue.ts`: entry `signal.aborted` guard before `readCache`, `stateEpoch` isolation across `resetState()`, `clearCache()` for cross-generation cache clearing without corrupting active physical slots or quota/circuit state, `cancelTimeout` hook clearing `withTimeout` timer while retaining physical slot until `settled`, and clearing `pumpTimer` when `waiting` becomes empty.
- `src/api/openMeteo.ts`: `OpenMeteoRequestOptions.signal?: RequestSignal` adapter and `withTimeout` timer cancellation hook (`cancelTimeout`) without early physical slot release.
- `src/core/noteProcessor.ts`: `FillDeps.token` support across `fillNote`, `resolveCityLocation`, and `autoUpdateWeatherNote`; cancellation checks at entry, after every `await` (geocode, `cacheLocation`, weather fetch, AQI fetch, SHA-256 provenance hashing), before `processFrontMatter`, and inside `processFrontMatter` callbacks immediately before any mutation; blocks `defaultCity` fallback and `writePending` on cancellation; reports actual written fields if cancellation occurs after transaction commit.
- `src/core/provenanceActions.ts`: `ProvenanceActionDeps.token` support across `previewLegacyAdoption`, `adoptLegacyFields`, `rollbackProvenanceFields`, `removeProvenanceFields`, `migrateNoteProvenance`, and `writeMigrationTransaction`; checks before/after async boundaries and inside `processFrontMatter` callbacks; preserves committed `written` fields on post-commit cancellation.
- `src/ui/provenancePreviewModal.ts`: `TaskToken` binding, cancellation listener cleanup on `onClose`, automatic modal close on cancel/unload, and click guard blocking stale confirm callbacks.
- `src/main.ts`: `TaskLifecycleManager` integration across `onload()`, `onunload()` (invalidating generation before cleanup, idempotent), `cancel-running-tasks` command + `cancelActiveTasks()`, manual fill/force/archive/provenance preview+confirm/migration, `runBatch` (returns `BatchResult` distinguishing `success`/`partial`/`failed`/`conflict`/`skipped`/`unchanged`/`cancelled`/`notStarted`), `handleFileCreated` / `autoFillCreatedFile` / `waitForMetadataCache` (using `token.sleep` + `currentEpochNowMs`), ownership-bound `TFile` locks (`stale` generation `finally` cannot unlock newer generation), and `cacheLocation` cancellation without affecting Phase 4 explicit settings/city/rollback intents.
- `docs/task-lifecycle.md` (new): exact P5.1 scope, cancellation guarantees, and physical I/O / P5.2 / P5.3 limits.
- `test/stubs/obsidian.ts`: minimal `Plugin.registerEvent` / `register` / `onunload` / `unload` and `Modal.onOpen` / `onClose` / `close` support.
- `test/harness/syntheticVault.ts`: `offref` and `listenerCount` support for `create` listeners.
- `test/request-queue.test.ts`: additional regressions for cache-hit abort and `resetState` stale physical settlement isolation.
- `test/task-lifecycle.test.ts` (new): generation invalidation, idempotent unload, `token.sleep` timer cleanup, child token propagation, rename-safe/generation-safe file lock, and listener cleanup.
- `test/note-cancellation.test.ts` (new): `fillNote` & `autoUpdateWeatherNote` cancellation at every async boundary, cache-hit entry, `defaultCity` fallback guard, `writePending` guard, inside-callback guard, and post-commit write reporting.
- `test/main-lifecycle.test.ts` (new): `onunload`/`unload` before timer/metadata/network/transaction, `onunload` during `onload`, fresh-instance & same-instance reload, stale `finally` lock protection, physical slot retention & cache isolation across reload, `cacheLocation` vs explicit settings intents, batch sleep/mid-fetch cancellation counts, duplicate `create` lock safety, and `cancel-running-tasks` command.
- `test/provenance-cancellation.test.ts` (new): stale modal confirm after `onunload`/reload, preview cancellation, `cancelActiveTasks()` closing open modal, hash/callback cancellation for adopt/rollback/removal/migration, and post-commit rollback reporting.

---

## Verification Results

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| Pre-fix baseline `npm test` | 0 | 316/316 pass | [tests-before.txt](file:///tmp/diary-p51-evidence/tests-before.txt) |
| Pre-fix failing behavioral reproduction (`npm test`) | 1 | 316 pass, 7 new regressions fail as expected | [tests-before-repro.txt](file:///tmp/diary-p51-evidence/tests-before-repro.txt) |
| `npm ci --offline` | 0 | Clean install (19 packages) | [npm-ci.txt](file:///tmp/diary-p51-evidence/npm-ci.txt), [npm-ci.exit](file:///tmp/diary-p51-evidence/npm-ci.exit) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p51-evidence/typecheck.txt), [typecheck.exit](file:///tmp/diary-p51-evidence/typecheck.exit) |
| `npm test` (default TZ) | 0 | **348/348 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p51-evidence/tests.txt), [tests.exit](file:///tmp/diary-p51-evidence/tests.exit) |
| `TZ=America/Los_Angeles npm test` | 0 | **348/348 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p51-evidence/tests-la.txt), [tests-la.exit](file:///tmp/diary-p51-evidence/tests-la.exit) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p51-evidence/build.txt), [build.exit](file:///tmp/diary-p51-evidence/build.exit) |
| `sha256sum main.js` | 0 | `0c0527d09b2a9e356379fc537f1f1dc9dd57bfd8bd5696ad5b6cb98e26c097db` | [main.js.sha256](file:///tmp/diary-p51-evidence/main.js.sha256) |
| Bundle requires (`main.js`) | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p51-evidence/bundle-requires.txt) |
| Bundle Node runtime scan (`main.js`) | 1 | 0 matches (exit 1 = clean) | [bundle-node-scan.txt](file:///tmp/diary-p51-evidence/bundle-node-scan.txt) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependencies | [runtime-deps.txt](file:///tmp/diary-p51-evidence/runtime-deps.txt) |
| Real Obsidian desktop/mobile, real Vault, live Open-Meteo APIs, Sync | null | `NOT_EXECUTED` (offline synthetic harness only) | — |

---

## Observable Contract Mapping

1. **Clause 1 (Central task lifetime, boundaries, file lock)**: `TaskLifecycleManager` + `TaskToken` shared across manual fill/force, archive update, auto-fill on create, batch, and provenance adopt/rollback/remove/migrate + modal callbacks. Generation + cancellation checked at entry, after every `await`, before queueing, before `cacheLocation` persistence, and inside `processFrontMatter` callbacks before any mutation. `TFile` identity mutex uses `Map<TFile, TaskToken>` so renames keep lock and old generation `finally` never unlocks a newer generation.
2. **Clause 2 (Cancel command/token, RequestQueue semantics)**: `cancel-running-tasks` command + `cancelActiveTasks()` + `TaskToken`. Cache-hit entry checks `signal.aborted` before `readCache`. `RequestQueue` retains active physical slot until `settled` without claiming physical `requestUrl` abort; `clearCache()` isolates cross-reload cache and `stateEpoch` protects `resetState()` from stale settlements.
3. **Clause 3 (`onunload` order, idempotency, modal/settings preservation, committed writes)**: `onunload()` / `cleanupLifecycle()` invalidates generation **before** cancelling tasks/timers/waits/modals/listeners and clearing queue cache; idempotent on repeated calls. Delayed modal `onConfirm` and `confirm*` reject stale generations. Queued automatic `cacheLocation` aborts on cancel/unload while Phase 4 explicit settings/city/rollback intents remain intact. Post-commit cancellations retain and report actual committed fields.
4. **Clause 4 (Normal behavior, batch accounting)**: All 316 baseline tests pass unchanged. `runBatch()` stops further files and inter-file sleep on cancel/unload and reports `success`, `partial`, `failed`, `conflict`, `skipped`, `unchanged`, `cancelled`, and `notStarted` truthfully.
5. **Clause 5 (Owned timers/listeners, reload isolation)**: Auto-fill delay + metadata poll timers use `token.sleep` + `currentEpochNowMs`; `create` listener detached via `offref` + guarded by `lifecycle.isLoaded()`; reload tests verify fresh & same instance isolation and zero leaked timers/listeners/waiters.

---

## Remaining Limits & Rollback

- **Remaining Limits**:
  - Obsidian's `requestUrl` cannot physically abort an in-flight HTTP request; cancelling an active request cancels only the logical task/waiter and timeout timer while retaining the concurrency slot until the underlying promise settles.
  - Template-completion readiness (`P5.2`) and batch dry-run UI / 1000-task resource bounds (`P5.3`) are intentionally out of scope for `P5.1`.
  - Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo APIs were not executed.
- **Rollback**:
  - Revert candidate commit `929951d2b6b5bca399fd2f25afe8635ed77efca4` back to base SHA `646fde0a4dc3f90d933c52d7be00a47228364a90` (`git reset --hard 646fde0a4dc3f90d933c52d7be00a47228364a90` or `git revert 929951d2b6b5bca399fd2f25afe8635ed77efca4` on branch `audit/p5-1`). No settings schema or vault data migration was added.
