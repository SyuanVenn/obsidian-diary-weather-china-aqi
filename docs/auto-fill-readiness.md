# Auto-Fill Readiness & Bounded Debounce (Phase 5.2)

This document defines the metadata-driven automatic-create readiness contract introduced in **Phase 5.2** (`src/core/autoFillReadiness.ts`, integrated in `src/main.ts`).

## Scope & Limits

- **Covered in P5.2**:
  - Event-driven readiness via Obsidian's `metadataCache.on("changed", ...)` and `vault.on("create" | "delete" | "rename", ...)` / `metadataCache.on("deleted", ...)` registered early in `onload()`.
  - Exact readiness assessment using `dateFormat`, `dateKey`, `locationKey`, `weatherKey`, `aqiKey`, `provenanceKey`, and legitimate filename / `defaultCity` fallbacks.
  - Bounded quiet/stability window (`autoFillDelayMs`, clamped to `500..5000` ms, default `1500` ms) and bounded absolute deadline from initial `create`.
  - Per-`TFile` / per-generation deduplication of `create` and `changed` storms, plus non-retriggering on own `processFrontMatter` writes.
  - Strict normalized folder + `.md` boundary enforcement, rename/delete/replacement/move-outside protection, and lifecycle/cancellation/reload invalidation.
- **Explicit Limits (Not Guaranteed)**:
  - **No guarantee of arbitrary third-party templater completion**: Quiet stability is a bounded observation over `metadataCache` updates. It cannot inspect or predict future writes from external plugins (no Templater API dependency). If a template writes slower than the absolute deadline or leaves placeholders/invalid values, auto-fill skips with a warning and allows manual retry (`fill-current-note`).
  - **Offline synthetic verification only**: Verified against `SyntheticVault`, `FakeClock`, `TestRequests`, and `test/stubs/obsidian.ts`. Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and third-party Templater plugins were not executed.
- **Out of Scope**:
  - Batch dry-run preview UI, extended progress UI, and 1000-task batch scheduling bounds are documented separately in **Phase 5.3** ([docs/batch-fill.md](batch-fill.md)).

## Timing Constants & Bounded Semantics

- `AUTO_FILL_QUIET_MIN_MS = 500`, `AUTO_FILL_QUIET_MAX_MS = 5000`, `AUTO_FILL_DEFAULT_QUIET_MS = 1500`: `autoFillDelayMs` persists with the same schema/range and is interpreted as the **quiet stability window** after the latest relevant Frontmatter change.
- `AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS = 8000`, `AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS = 15000`, `AUTO_FILL_ABSOLUTE_DEADLINE_MULTIPLIER = 3`:
  - Absolute deadline from initial `create` = `clamp(quietMs * 3, 8000, 15000)` ms.
  - Each pending `TFile` uses at most **one** owned single-shot timer via `TaskToken.scheduleTimeout()`.
  - Relevant Frontmatter updates reset the quiet window timer, **never extending the absolute deadline**.
  - If a full `quietWindowMs` cannot complete before `deadlineAt`, or if Frontmatter never stabilizes/becomes ready before `deadlineAt`, the controller times out and skips with zero network calls and zero writes.

## Exact Readiness Facts (`assessNoteAutoFillReadiness`)

Readiness uses **no network or geocoding** and requires **all** of the following:

1. **Actual `metadataCache` `"changed"` event**: A non-null `getFileCache(file)` without at least one observed `"changed"` event for that newly created `TFile` never triggers dispatch and times out at `deadlineAt`.
2. **Valid Frontmatter metadata object**: `cache` and `cache.frontmatter` must be present (`missing-frontmatter` when absent/`null`/`undefined`) and a safe, bounded plain object (`unsafe-frontmatter` if non-plain, Proxy/getter throws, reread drift occurs, or snapshot bounds are exceeded).
3. **Date fact**:
   - If `frontmatter[dateKey]` is non-blank: must not match unresolved template markers (`{{`, `}}`, `<%`, `%>`, `${`) and must parse via `parseDateValue()` (`YYYY-MM-DD`, `ISO_8601`, or valid `Date`). Invalid/unresolved `dateKey` **never** falls back to `file.basename`.
   - If `frontmatter[dateKey]` is blank/absent: `file.basename` must strictly parse under `settings.dateFormat`.
4. **Location fact**:
   - If `frontmatter[locationKey]` is non-blank: must be a string (not number/boolean/array/object), non-empty after trim, free of unresolved template markers, and not a forbidden object key (`__proto__`, `constructor`, `prototype`). Invalid/unresolved `locationKey` **never** falls back to `defaultCity`.
   - If `frontmatter[locationKey]` is blank/absent: `settings.defaultCity.trim()` must be non-empty, free of template markers, and not a forbidden key.
   - Ambiguous or uncached cities still pass readiness as text and use existing `fillNote` skip/manual-selection semantics after dispatch (never silently picking the first geocoding candidate).
5. **Target & Provenance fields**:
   - `weatherKey` and `aqiKey` must not contain unresolved template markers.
   - If both `weatherKey` and `aqiKey` are already non-blank (and non-template), readiness reports `already-filled` and skips with zero network/writes after quiet stability.
   - When `provenanceEnabled` is `true`, `provenanceKey` must not contain unresolved template markers or foreign/corrupted/unsupported-version provenance structure.
6. **Deep Bounded Canonical Stability & Dispatch Revalidation**:
   - Frontmatter snapshots are serialized deeply and iteratively via the shared bounded serializer (`src/core/boundedSnapshot.ts`: `SNAPSHOT_MAX_DEPTH = 64`, `SNAPSHOT_MAX_NODES = 4096`, `SNAPSHOT_MAX_CHARS = 262_144`), failing closed without throwing on cycles, deep nesting, `BigInt`, non-finite numbers, invalid `Date`, or unsupported values, detecting nested and in-place mutations across events and revalidating `app.metadataCache.getFileCache(file)` at wake time.
   - The first post-create `"changed"` event has no pre-event diff in Obsidian. If the note already has valid readiness facts, this first event starts the quiet window even if the edit only changed the body. Later events with identical Frontmatter do not reset that window; events for other files never dispatch the pending note. This remains bounded observation, not proof that a third-party template has finished.
   - At dispatch, file identity (`TFile` object identity, `initialPath`, `initialBasename`), normalized folder membership, `extension === "md"`, `settingsVersion`, `autoFillOnCreate`, `settingsIssues`, config digest, and `TaskToken` / generation validity are revalidated synchronously right before `runFill()`, preserving existing `NoteSnapshot` and `processFrontMatter` callback guards.

## Deduplication, Boundaries & Lifecycle

- **Directory & File Boundaries**: Empty `diaryFolder` disables auto-fill (manual-only); `"/"` matches all `.md` files; named folders match `normalizePath(file.path).startsWith("${folder}/")`, excluding sibling-prefix folders (e.g. `日记-备份/`) and non-`.md` files.
- **Duplicate Storms & Weak History**: Pending controllers are keyed by `TFile` identity (`Map<TFile, PendingAutoFillEntry>`). Duplicate `create` events do not create extra controllers/timers and never extend `deadlineAt`. Dispatched/already-filled files are recorded in a per-generation `WeakSet<TFile>` (bounded, GC-friendly, no whole-vault scan), preventing duplicate triggers or rescheduling from own `processFrontMatter` `"changed"` events.
- **Rename / Delete / Replace / Move**: Renaming, deleting, replacing at the same path with a new `TFile`, or moving outside `diaryFolder` cancels/aborts the old pending context with zero stale writes.
- **Cancel / Config Change / Unload / Reload**: `cancelActiveTasks()`, disabling `autoFillOnCreate`, `saveSettings()`, `saveCityChoice()`, `rollbackCityCacheMigration()`, and `onunload()`/`unload()` immediately cancel pending controllers, clear timers, and detach listeners with no resurrection on re-enable or reload.

## Complex YAML template values

Unquoted template syntax such as `天气: {{weather}}` can parse as a complex YAML value. Such values remain protected user data and are never overwritten or inferred as plugin output. Readiness marker detection applies to strings; after the template resolves to ordinary text, the normal metadata-event and stable-fact checks apply.
