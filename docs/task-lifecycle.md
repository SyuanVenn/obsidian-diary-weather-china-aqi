# Task Lifecycle & Cancellation (Phase 5.1)

This document defines the unified task lifetime and cancellation contract introduced in **Phase 5.1**.

## Scope

- **Covered in P5.1**:
  - Centralized `TaskLifecycleManager` and composable `TaskToken` (`src/core/taskLifecycle.ts`) shared across:
    - Manual single-note fill and force-refresh (`fill-current-note`, `force-refresh-current-note`)
    - Manual weather archive update (`update-current-note-archived-weather`)
    - Batch folder dry-run preview/confirm and execution (`fill-diary-folder`, `BatchPreviewModal`, `BatchProgressModal`, `runBatch`, see [docs/batch-fill.md](batch-fill.md))
    - Automatic note-create fill (`create` event → `metadataCache` `"changed"` readiness + bounded quiet window → `runFill`, see [docs/auto-fill-readiness.md](auto-fill-readiness.md))
    - Provenance preview/confirm and migration actions (`adopt-legacy-provenance-current-note`, `rollback-provenance-current-note`, `remove-provenance-current-note`, `ProvenancePreviewModal`, `migrateNoteProvenance`)
  - Minimal cancellation control: command `cancel-running-tasks` and `DiaryWeatherPlugin.cancelActiveTasks()`, plus batch-scoped cancel inside `BatchProgressModal` (cancels only the batch token and its children without cancelling unrelated manual tasks).
  - Idempotent `onunload()` / `unload()` cleanup: invalidates the active generation **before** cancelling owned tasks, timers, metadata readiness controllers, batch delays, open `ProvenancePreviewModal`/`BatchPreviewModal`/`BatchProgressModal` sessions/callbacks, `vault`/`metadataCache` listeners, and clearing `RequestQueue` response cache.
- **Added in P5.2 / P5.3**:
  - Metadata-driven automatic-create readiness (`metadataCache.on("changed")` + bounded quiet stability window + bounded absolute deadline + duplicate-event coordination) is implemented in `P5.2` ([docs/auto-fill-readiness.md](auto-fill-readiness.md)).
  - Batch dry-run preview UI, progress/cancel UI, execution-time snapshot revalidation, and bounded 1000-task scheduling + shared bounded snapshot hardening are implemented in `P5.3` ([docs/batch-fill.md](batch-fill.md)).

## Cancellation & Generation Guarantees

1. **Generation + Token Guards**:
   - Every task captures a `TaskToken` bound to the current plugin `generation` before its first `await`.
   - Cancellation is checked at entry, after every `await` boundary (geocoding, `cacheLocation`, weather fetch, AQI fetch, SHA-256 provenance hashing), before entering `app.fileManager.processFrontMatter`, and **inside** the `processFrontMatter` callback immediately before any field or provenance mutation.
   - `TaskToken` implements `RequestSignal`, so `RequestQueue.run()` rejects cancelled callers before reading cache (`cache-hit` included), queueing, or dispatching.
   - Late error paths (`autoUpdateWeatherNote`'s `writePending` fallback and `fillNote`'s default-city completion) never bypass cancellation to write `pending` or fallback location fields.
2. **Ownership-Bound Per-File Mutex**:
   - File locks remain keyed by `TFile` object identity (surviving note renames while leaving replacement paths independent).
   - `TaskLifecycleManager` tracks `Map<TFile, TaskToken>`, and `releaseFileLock(file, token)` releases only if `fileLocks.get(file) === token`. A stale `finally` block from an unloaded or superseded generation cannot unlock a newer generation's active task.
3. **Settings Intent Preservation**:
   - Task cancellation and `onunload()` only cancel automatic `cacheLocation` background writes (before `saveData`). Explicit Phase 4 settings intents (`saveSettings`, `saveCityChoice`, `rollbackCityCacheMigration`) remain independent and are never discarded by task cancellation or generation changes.
4. **Modals & Delayed Callbacks**:
   - `ProvenancePreviewModal` binds to a session `TaskToken` and records preview `generation`. Calling `cancelActiveTasks()`, `onunload()`, or reloading invalidates the token, closes open modals, and blocks stale `onConfirm` callbacks from writing.
5. **Global `RequestQueue` Isolation**:
   - `onunload()` calls `defaultRequestQueue.clearCache()` to prevent stale response cache from leaking across reloads without wiping active physical slot accounting or rate-limit/circuit state.
   - `RequestQueue.resetState()` increments `stateEpoch` and marks prior jobs done so late physical settlements from a previous epoch cannot decrement new-epoch concurrency slots or mutate new-epoch cache/circuit state.

## Physical I/O & Execution Limits

- **No Physical Abort of `requestUrl`**: Obsidian's `requestUrl` API does not support `AbortController`. Cancelling an already-dispatched request immediately rejects the logical caller (`OpenMeteoError("cancelled")` / `"cancelled"` status) and clears its `withTimeout` timer, **while retaining the physical concurrency slot in `RequestQueue` until the underlying `requestUrl` promise settles**. Late physical responses never populate `RequestQueue` cache or trigger new-generation writes.
- **No Rollback of Already-Committed Writes**: Cancellation cannot undo an already-committed `processFrontMatter` transaction. If cancellation occurs after a transaction has committed, `fillNote`, `autoUpdateWeatherNote`, `provenanceActions`, and `runBatch` retain and report the actual committed field updates and completed counts (`success`/`partial`/`failed`/`cancelled`/`notStarted`).
- **Offline Synthetic Verification Only**: All tests run offline against `SyntheticVault`, `FakeClock`, `TestRequests`, and `test/stubs/obsidian.ts`. Real Obsidian desktop/mobile UI, real Vault file I/O, Obsidian Sync merging, and live Open-Meteo network calls were not executed.
