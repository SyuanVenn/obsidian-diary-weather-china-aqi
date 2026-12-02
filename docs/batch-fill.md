# Batch Preview, Revalidation & Bounded Execution (Phase 5.3)

This document defines the dry-run batch planning, preview/confirm UI, per-file revalidation, progress/cancellation UI, and bounded resource contract introduced in **Phase 5.3** (`src/core/batchPlanner.ts`, `src/core/batchRunner.ts`, `src/core/boundedSnapshot.ts`, `src/ui/batchPreviewModal.ts`, `src/ui/batchProgressModal.ts`, and `src/main.ts`).

## Scope & Limits

- **Covered in P5.3**:
  - User command `fill-diary-folder` opens a **read-only dry-run preview modal** (`BatchPreviewModal`) before any network request or Frontmatter write occurs.
  - Strictly preserves folder + date-named `.md` diary filtering (empty `diaryFolder` remains manual-only; `"/"` matches root + nested `.md`; named folders exclude sibling prefixes and non-`.md` files; non-date filenames are excluded and disclosed in preview rather than widened to non-diary notes).
  - Default normal fill (non-force): preserves existing text, `0`, `false`, complex user-owned objects, and legacy fields without bulk force-overwrite, bulk adoption, or bulk archive update.
  - Discloses default-location completion side effects (`defaultCity` filling blank `locationKey`) and provenance metadata writes (`provenanceKey` when `provenanceEnabled` is `true`; untouched when `false`).
  - Separates cached cities (with pure local-date capability checks) from uncached cities (`requires-lookup`), clearly marking request counts as estimates rather than exact guarantees.
  - Per-file execution-time revalidation against frozen compact plan snapshots (`BatchRowPrecondition`) before the first request and **inside** the `processFrontMatter` callback under the per-file `TFile` identity lock.
  - Real progress modal (`BatchProgressModal`) with batch-scoped Cancel button (`batchToken` + child tokens only, leaving unrelated manual tasks intact), honest committed file/field counts, and bounded O(1) DOM updates.
  - Shared iterative bounded snapshot serializer (`src/core/boundedSnapshot.ts`) closing `P52-NB1` across both `autoFillReadiness.ts` and `batchPlanner.ts`.
- **Explicit Limits**:
  - **No rollback of already-committed writes**: Cancelling mid-batch immediately stops queued/sleeping work and rejects logical in-flight callers while preserving already-committed transactions and reporting exact `committedFiles`/`committedFields`.
  - **Offline synthetic verification only**: Verified against `SyntheticVault`, `FakeClock`, `TestRequests`, and `test/stubs/obsidian.ts`. Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo APIs were not executed.

## Bounded Resource Constants

- `src/core/boundedSnapshot.ts`:
  - `SNAPSHOT_MAX_DEPTH = 64`
  - `SNAPSHOT_MAX_NODES = 4096`
  - `SNAPSHOT_MAX_CHARS = 262_144` (UTF-16 code units via JS `string.length`, ~256 KiB for ASCII)
  - Iterative explicit-stack traversal with pre-budget checks before key sorting/`JSON.stringify` and guarded root/nested `Proxy` handling; cycles, `BigInt`, `Symbol`, `Function`, `NaN`/`Infinity`/`-Infinity`, invalid `Date`, non-plain objects, and over-budget inputs fail closed (`ok: false`, `canonical: null`) without throwing `RangeError`/`TypeError` or returning matching sentinels.
- `src/core/batchPlanner.ts`:
  - `BATCH_PLAN_YIELD_CHUNK_SIZE = 50`: cooperatively yields to the event loop during planning so UI cancel/unload remains responsive across 1,000+ notes.
  - Compact per-row facts and SHA-256 field digests (`O(rowcount)`), never cloning whole Frontmatter objects or reading Markdown bodies.
- `src/core/batchRunner.ts`:
  - `DEFAULT_BATCH_CONCURRENCY = 1`, `MAX_BATCH_CONCURRENCY = 2`, `DEFAULT_BATCH_DELAY_MS = 500`: fixed small worker pool (sequential default) with at most 1 active `TaskToken` child and 1 timer per worker, preserving `RequestQueue` concurrency/cache limits.
- `src/ui/batchPreviewModal.ts` & `src/ui/batchProgressModal.ts`:
  - `BATCH_PREVIEW_PAGE_SIZE = 25`: paginated DOM rendering constructs only the active page's rows (never 1,000 hidden rows), using plaintext DOM nodes only (`createEl`/`setText`) with zero coordinates, raw URLs, credentials, hashes, or generation IDs.
  - `BatchProgressModal` updates ~11–15 fixed DOM nodes in place via `setText()`.

## Revalidation & Concurrency Guarantees

1. **Before execution (`revalidateBatchRowPrecondition`)**: Verifies generation/token validity, `settingsVersion` & `configDigest`, `TFile` object identity (`getAbstractFileByPath(path) === file`), normalized folder membership, bounded Frontmatter validity, compact snapshots (`rawDigest`) of `dateKey`/`locationKey`/`weatherKey`/`aqiKey`/`provenanceKey` (catching leading/trailing whitespace and empty-string vs blank changes), and known cached city identity (`cityIdentityKey` + `timezone`).
2. **Per-request & post-await revalidation (`fillNote` + `BatchNoteGuard`)**: Validates the exact `frontmatter` object read into `NoteSnapshot` before the first request, re-validates before automatic city cache writes (`cacheLocation`), re-validates after `resolveCityLocation()` before weather/AQI requests, re-validates independently before `fetchAirQuality()` if `fetchWeather()` ran, and enforces `validateBatchCityResolution` alias + full identity (`cityIdentityKey` + `timezone`) immutability across `requires-lookup` and `cached` cities.
3. **Inside `processFrontMatter` (`BatchNoteGuard`)**: Re-checks `token.isCancelled()`, `TFile` identity, `settingsVersion`, live `fm` bounded snapshot, live field snapshots against frozen preview preconditions, and restricts writes strictly to planned `allowedWriteKeys`.
4. **Programmatic Compatibility API (`runBatch`)**: Retained for explicit programmatic/test invocation; executes the same dry-run planner + per-file revalidation without bypassing UI for the registered user command `fill-diary-folder`.
