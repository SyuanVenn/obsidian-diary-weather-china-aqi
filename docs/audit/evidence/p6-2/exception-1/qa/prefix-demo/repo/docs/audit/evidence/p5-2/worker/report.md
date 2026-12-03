# P5.2 Worker Delivery Report (Attempt 1)

- **Task**: `P5.2` (Attempt 1, Worker)
- **Status**: `CANDIDATE_READY` (for independent QA; never self-certifies final PASS)
- **Base SHA**: `ec59eade361ea7b98553e0b2f73d9d98f1270d54`
- **Candidate SHA**: `603bd71e874e9e0ff3e3d5ee25bf7a4c308ef080`
- **Branch / Worktree**: `audit/p5-2` at `/tmp/diary-p52-worker`
- **Evidence Directory**: `/tmp/diary-p52-evidence`

---

## Changed Paths (13 files, strictly allowlisted)

- `src/core/autoFillReadiness.ts` (new): `AutoFillReadinessCoordinator`, `assessNoteAutoFillReadiness`, `canonicalFrontmatterSnapshot`, `clampAutoFillQuietWindowMs`, `computeAutoFillAbsoluteDeadlineMs`, `normalizeDiaryFolderPath`, `isEligibleAutoFillPath`, `hasUnresolvedTemplateMarker`, `describeAutoFillSkipReason`, and bounded timing constants (`AUTO_FILL_QUIET_MIN_MS = 500`, `AUTO_FILL_QUIET_MAX_MS = 5000`, `AUTO_FILL_DEFAULT_QUIET_MS = 1500`, `AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS = 8000`, `AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS = 15000`, `AUTO_FILL_ABSOLUTE_DEADLINE_MULTIPLIER = 3`).
- `src/core/noteProcessor.ts`: exported existing pure helpers `parseDateValue` and `resolveFilenameDate` without changing API, rendering, or provenance semantics.
- `src/core/taskLifecycle.ts`: added `TaskToken.scheduleTimeout(fn, ms)` owned-timer adapter so readiness timers are automatically cleared on task cancel/dispose or plugin unload.
- `src/main.ts`: replaced fixed delay + `waitForMetadataCache` polling with `AutoFillReadinessCoordinator`; registered `metadataCache.on("changed" | "deleted")` and `vault.on("create" | "delete" | "rename")` early in `onload()`, detached idempotently in `cleanupLifecycle()`; invalidated pending readiness in `saveSettings()`, `saveCityChoice()`, and `rollbackCityCacheMigration()`; preserved P5.1 `TaskLifecycleManager`, `TFile` locks, `RequestQueue`, and Phase 4 settings intent / provenance / user-data guards.
- `src/settings.ts`: updated only the existing `autoFillDelayMs` UI label/description to truthfully explain bounded quiet-window observation and limits (persisted key, default `1500`, and range `500..5000` unchanged).
- `docs/auto-fill-readiness.md` (new): exact P5.2 readiness contract, timing constants, deduplication, boundaries, and explicit limits.
- `docs/task-lifecycle.md`: updated auto-fill lifecycle summary and P5.2 completion / P5.3 deferral consistency.
- `README.md` / `PRD.md`: updated automatic-create fill documentation and limits truthfully.
- `test/harness/syntheticVault.ts`: added `metadataCache.on("changed" | "deleted")`, `metadataCache.offref`, `vault.on("delete" | "rename")`, `emitMetadataChanged`, `emitMetadataDeleted`, `emitDelete`, `emitRename`, `metadataListenerCount`, optional `emitChangedOnProcessFrontMatter`, and `setFileCacheOverride` / `undefined` frontmatter support.
- `test/main-lifecycle.test.ts`: minimal adaptation of the P5.1 duplicate-create test (`duplicate create events keep file lock intact and cancelActiveTasks clears all timers`) for P5.2 dedup (`pendingTimers() === 1`) and `metadataCache.changed` + quiet window driving while preserving explicit `TFile` lock `"busy"` check, `cancelActiveTasks()`, and no-late-write protections; added `metadataListenerCount("changed") === 0` assertion on `onunload()`.
- `test/auto-fill-readiness.test.ts` (new): pure helper tests, `TaskToken.scheduleTimeout` cleanup tests, implicit in-place mutation catch at wake, and 1000-note bounded controller/timer resource test.
- `test/main-auto-fill.test.ts` (new): end-to-end `DiaryWeatherPlugin` behavioral regressions using `FakeClock`, `SyntheticVault`, `TestRequests`, and `deferred`.

---

## Pre-Fix Baseline Reproduction & Fixture Adaptation

- **Pre-fix failing regression run** ([tests-before.txt](file:///tmp/diary-p52-evidence/tests-before.txt)): `npm run typecheck` exited `0`; `npm test` ran `360` tests with `351` passing (all `348` P5.1 baseline tests + 3 P5.2 boundary assertions) and **`9` new P5.2 behavioral regression tests failing** against the old fixed-delay + cache-polling code.
- **Legitimately superseded P5.1 fixture adaptation** (`test/main-lifecycle.test.ts`):
  - `duplicate create events keep file lock intact and cancelActiveTasks clears all timers`: Under P5.1 fixed-delay, two `emitCreate(file)` calls created 2 timers (`clock.pendingTimers() === 2`) and dispatched after 500ms without a `metadataCache` `"changed"` event. Under P5.2, duplicate `create` collapses to `1` controller/timer (`clock.pendingTimers() === 1`), advancing 500ms without `"changed"` sends `0` requests, emitting `metadataCache` `"changed"` + advancing `500ms` dispatches `1` fill holding the `TFile` lock (`runFill(file, false, true)` returns `"busy"`), and `cancelActiveTasks()` clears everything with zero late writes.
  - All other 347 baseline assertions (including all manual fill, data-protection, provenance, settings-intent, and G4 assertions) remain unchanged.

---

## Verification Results

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| Pre-fix failing behavioral reproduction (`npm test`) | 1 | 351 pass, **9 new P5.2 regressions fail** (`typecheck` 0) | [tests-before.txt](file:///tmp/diary-p52-evidence/tests-before.txt) |
| `npm ci --offline` | 0 | Clean install (19 dev packages) | [npm-ci.txt](file:///tmp/diary-p52-evidence/npm-ci.txt), [npm-ci.exit](file:///tmp/diary-p52-evidence/npm-ci.exit) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p52-evidence/typecheck.txt), [typecheck.exit](file:///tmp/diary-p52-evidence/typecheck.exit) |
| `npm test` (default TZ) | 0 | **373/373 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p52-evidence/tests.txt), [tests.exit](file:///tmp/diary-p52-evidence/tests.exit) |
| `TZ=America/Los_Angeles npm test` | 0 | **373/373 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p52-evidence/tests-la.txt), [tests-la.exit](file:///tmp/diary-p52-evidence/tests-la.exit) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p52-evidence/build.txt), [build.exit](file:///tmp/diary-p52-evidence/build.exit) |
| `sha256sum main.js` | 0 | `3c52a11e8216cb29c51a87de8e3407f1df1f505fa94b3ff15df94a53d4f82d64  main.js` | [main.js.sha256](file:///tmp/diary-p52-evidence/main.js.sha256) |
| Bundle requires (`main.js`) | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p52-evidence/bundle-requires.txt) |
| Bundle Node runtime scan (`main.js`) | 1 | 0 matches (exit 1 = clean) | [bundle-node-scan.txt](file:///tmp/diary-p52-evidence/bundle-node-scan.txt), [bundle-node-scan.exit](file:///tmp/diary-p52-evidence/bundle-node-scan.exit) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependency tree | [runtime-deps.txt](file:///tmp/diary-p52-evidence/runtime-deps.txt), [runtime-deps.exit](file:///tmp/diary-p52-evidence/runtime-deps.exit) |
| `git diff --check` | 0 | 0 whitespace / EOF errors | — |
| Real Obsidian desktop/mobile, real Vault, Templater plugin, live Open-Meteo APIs | null | `NOT_EXECUTED` (offline synthetic harness only) | — |

---

## Acceptance Mapping

1. **Requirement 1 (`metadataCache.on("changed")` readiness, early registration, missing event/cache timeout)**: `onload()` registers `metadataCache.on("changed" | "deleted")` alongside `vault.on("create" | "delete" | "rename")`. `AutoFillReadinessCoordinator` requires at least one `"changed"` event for the created `TFile`; non-null `getFileCache` without `"changed"` times out at `deadlineAt` and skips. Verified by `test/main-auto-fill.test.ts` and `test/auto-fill-readiness.test.ts`.
2. **Requirement 2 (Exact readiness facts, safe fallbacks, unresolved templates/invalid types, no network for readiness, limits documented)**: `assessNoteAutoFillReadiness` reuses `parseDateValue`, `resolveFilenameDate`, `isFieldBlank`, `readProvenance`, and `isForbiddenObjectKey`, never falling back to filename/defaultCity when `dateKey`/`locationKey` holds unresolved template syntax or invalid types, never calling geocoding/network during readiness, and handling multi-event slow template writes. Limits explicitly documented in `src/settings.ts`, `docs/auto-fill-readiness.md`, `README.md`, and `PRD.md`.
3. **Requirement 3 (`autoFillDelayMs` quiet window, bounded deadline, deep stability, dispatch revalidation & callback guards)**: `autoFillDelayMs` (`1500`, `500..5000`) drives the quiet window, bounded by `clamp(quietMs * 3, 8000, 15000)` from initial `create`. Deep canonical serialization (`canonicalFrontmatterSnapshot`) detects nested/in-place mutations across events and at wake time; dispatch synchronously revalidates latest cache, file identity/path/basename, folder, settingsVersion, configDigest, `autoFillOnCreate`, and lifecycle before `runFill()`'s `NoteSnapshot` + `processFrontMatter` guards.
4. **Requirement 4 (Storm deduplication, weak/bounded completed history, no own-write retrigger, out-of-scope isolation)**: Per-`TFile` `pending` map deduplicates duplicate `create` storms without extending `deadlineAt`; per-generation `WeakSet<TFile>` prevents duplicate fills or own-write `processFrontMatter` `"changed"` rescheduling without whole-vault scans; single timer per pending entry via `TaskToken.scheduleTimeout()`.
5. **Requirement 5 (Directory/extension boundaries, rename/delete/replace/move, ambiguous city skip)**: `isEligibleAutoFillPath` enforces normalized folder + `.md` extension (empty=manual-only, `/` root intact, sibling prefix excluded). Rename, delete, path replacement, and move outside folder prevent stale writes. Ambiguous cities still skip without silent first-candidate selection.
6. **Requirement 6 (P5.1 generation/cancel/unload/reload & config invalidation)**: `cancelActiveTasks()`, `onunload()`/`unload()`, disabling `autoFillOnCreate`, `saveSettings()`, `saveCityChoice()`, and `rollbackCityCacheMigration()` immediately cancel pending readiness controllers and clear timers/listeners with zero resurrection on re-enable or reload. Metadata changes on existing notes alone never auto-fill.

---

## Remaining Limits, Scope Out & Rollback

- **Scoped Out (Explicitly Deferred to P5.3)**: Batch dry-run preview UI, extended batch progress UI, and 1000-task batch scheduling bounds (`runBatch` remains P5.1 behavior).
- **Remaining Limits**:
  - Quiet stability is a bounded observation over `metadataCache` updates and does not guarantee completion of arbitrary third-party template plugins; slow/incomplete templates skip cleanly and can be retried manually.
  - Real Obsidian desktop/mobile UI, real Vault I/O, third-party Templater runtime, Obsidian Sync, and live Open-Meteo APIs were not executed.
- **Rollback**:
  - Revert commit `603bd71e874e9e0ff3e3d5ee25bf7a4c308ef080` back to `ec59eade361ea7b98553e0b2f73d9d98f1270d54` on branch `audit/p5-2`. No settings schema or vault data migration was added.
