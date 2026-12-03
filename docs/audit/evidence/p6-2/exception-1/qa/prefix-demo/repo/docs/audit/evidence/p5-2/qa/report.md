# P5.2 Independent QA & Reviewer Report (Attempt 1)

- **Verdict**: **PASS**
- **Task**: `P5.2` (Attempt 1, Independent QA + Reviewer)
- **Reviewed Candidate SHA**: `603bd71e874e9e0ff3e3d5ee25bf7a4c308ef080`
- **Base SHA**: `ec59eade361ea7b98553e0b2f73d9d98f1270d54`
- **Checkout**: `/tmp/diary-p52-qa` (detached, all tracked files unmodified)
- **Evidence Directory**: `/tmp/diary-p52-qa-evidence`

---

## 1. Diff, Allowlist & Baseline Preservation Audit

- **Changed files (13 total, all within allowlist)**:
  - `PRD.md`, `README.md`, `docs/auto-fill-readiness.md`, `docs/task-lifecycle.md`
  - `src/core/autoFillReadiness.ts`, `src/core/noteProcessor.ts`, `src/core/taskLifecycle.ts`, `src/main.ts`, `src/settings.ts`
  - `test/auto-fill-readiness.test.ts`, `test/harness/syntheticVault.ts`, `test/main-auto-fill.test.ts`, `test/main-lifecycle.test.ts`
- **Zero unauthorized changes**: `src/api/*`, `src/core/aqi.ts`, `src/core/cityCache.ts`, `src/core/provenance.ts`, `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, and `docs/audit/orchestration/STATE.json` are untouched. `git diff --check` exited `0`; `git status --short` is clean.
- **Legitimate P5.1 fixture adaptation (`test/main-lifecycle.test.ts:521-549`)**:
  - `duplicate create events keep file lock intact and cancelActiveTasks clears all timers` was minimally adapted from P5.1's fixed-delay expectation (`clock.pendingTimers() === 2`, auto-fill after 500ms without `metadataCache` event) to verify P5.2's deduplicated single readiness controller/timer (`clock.pendingTimers() === 1`, `getActiveTaskCount() === 1`), confirm 500ms without `metadataCache.changed` sends `0` requests, drive `vault.emitMetadataChanged(file)` + 500ms quiet window to dispatch `1` fill, and **preserve** the explicit `TFile` lock (`runFill(file, false, true) === "busy"`), `cancelActiveTasks() === 1`, timer cleanup (`0`), and no-late-write assertion.
  - All other 347 baseline assertions remain intact.

---

## 2. Build, Bundle & Regression Checks

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `npm ci --offline` | 0 | Clean install | [npm-ci.txt](file:///tmp/diary-p52-qa-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p52-qa-evidence/typecheck.txt) |
| `npm test` (default TZ) | 0 | **373/373 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p52-qa-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **373/373 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p52-qa-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS | [build.txt](file:///tmp/diary-p52-qa-evidence/build.txt) |
| `sha256sum main.js` | 0 | `3c52a11e8216cb29c51a87de8e3407f1df1f505fa94b3ff15df94a53d4f82d64` (exact match) | [main.js.sha256](file:///tmp/diary-p52-qa-evidence/main.js.sha256) |
| Bundle requires (`main.js`) | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p52-qa-evidence/bundle-requires.txt) |
| Bundle Node runtime scan | 1 | 0 Node runtime API matches | [bundle-node-scan.txt](file:///tmp/diary-p52-qa-evidence/bundle-node-scan.txt) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependencies | [runtime-deps.txt](file:///tmp/diary-p52-qa-evidence/runtime-deps.txt) |
| `git diff --check` | 0 | 0 whitespace/EOF errors | [diff-scope.txt](file:///tmp/diary-p52-qa-evidence/diff-scope.txt) |
| Prior G4 corrected E2E (default + LA TZ) | 0 | **8/8 pass** | [g4-e2e-corrected.txt](file:///tmp/diary-p52-qa-evidence/prior-suites/g4-e2e-corrected.txt) |
| Prior P4.2 acceptance (default + LA TZ) | 0 | **13/13 pass** | [acceptance.txt](file:///tmp/diary-p52-qa-evidence/prior-suites/acceptance.txt) |
| Prior P4.2 adversarial (default + LA TZ) | 0 | **7/7 pass** | [adversarial.txt](file:///tmp/diary-p52-qa-evidence/prior-suites/adversarial.txt) |
| Prior P5.1 independent QA (default + LA TZ) | 0 | **8/8 pass** (import paths adapted only) | [p51-independent-qa.txt](file:///tmp/diary-p52-qa-evidence/prior-suites/p51-independent-qa.txt) |
| Independent P5.2 adversarial QA (default + LA TZ) | 0 | **6/6 pass** | [p52-independent-qa.txt](file:///tmp/diary-p52-qa-evidence/independent/p52-independent-qa.txt) |
| Independent P5.2 edge probes (default + LA TZ) | 0 | **4/4 pass** | [p52-edge-probes.txt](file:///tmp/diary-p52-qa-evidence/independent/p52-edge-probes.txt) |
| Real Obsidian / Vault / Templater / live APIs | null | `NOT_EXECUTED` | — |

---

## 3. Independent Adversarial Matrix Verification

1. **Real post-create `metadataCache.changed` & isolation (`QA-M1`)**: Verified non-null `getFileCache` without post-create `"changed"` skips at `8000ms` with zero requests/writes; pre-create `"changed"` does not count; wrong `TFile` instance at the same path and other-file events do not trigger; unready file plus repeated body-only events never mark ready; metadata-cache lag (`eventCache` ready while `getFileCache` is `null`) does not dispatch from stale event cache; first valid event starts quiet window while later identical-frontmatter body-only events do not reset it.
2. **Slow templates, readiness facts, fallbacks, provenance, ambiguity, wake/network guards (`QA-M2`, `Probe-3`)**: Verified multi-step template past 3s (`date` first, placeholders, `city` later at 4.5s) succeeds after quiet window; invalid non-blank `dateKey`/`locationKey` types or placeholders never fall back to filename/`defaultCity`; blank `dateKey`/`locationKey` fall back safely with custom `dateFormat` (`YYYY年MM月DD日`) and YAML `Date`; corrupt/foreign/newer `provenanceKey` blocks readiness; readiness executes zero network/geocoding requests; ambiguous geocoding after valid readiness dispatch still skips; silent mutation at wake and mutation during network gate prevent stale writes.
3. **Timing bounds, storms, dedup, own-write non-retrigger (`QA-M3`, `Probe-1`)**: Verified default `1500ms`, clamping `500..5000ms`, absolute deadline `8000..15000ms` from initial `create`; exact boundary `quietAt === deadlineAt` dispatches while `quietAt > deadlineAt` skips at deadline; continuous change storms and duplicate `create` events collapse to 1 controller/timer and never extend `deadlineAt`; late events at/after deadline do not execute; `processFrontMatter` `"changed"` events and repeated `create` after completion never retrigger; newer event facts supersede stale snapshots.
4. **Directory boundaries, file lifecycle & identity (`QA-M4`)**: Verified empty/whitespace `diaryFolder` disables auto-fill (manual-only), invalid trailing slash is safely rejected by settings validation, `"/"` matches all `.md` and excludes `.txt`/`TFolder`, named folder excludes sibling prefixes and nested elsewhere; rename/delete/move outside during quiet aborts cleanly; same-path replacement (`fileB !== fileA`) aborts `fileA` and lets `fileB` fill cleanly; metadata-only `"changed"` on existing non-created note triggers zero auto-fills.
5. **P5.1 integration (`QA-M5`, `Probe-2`)**: Verified `onload`/`onunload` race while `loadData` awaits registers zero listeners; `unload()` detaches all 5 refs (`vault.create/delete/rename`, `metadataCache.changed/deleted`) via the right emitters; scheduler invalidation (`AutoFillReadinessCoordinator.invalidatePending`) cancels only auto-fill tasks without cancelling unrelated manual tasks; disabling `autoFillOnCreate`, `saveSettings()`, `saveCityChoice()`, and `rollbackCityCacheMigration()` immediately cancel pending readiness with zero resurrection on re-enable; `runBatch` counts remain intact with `emitChangedOnProcessFrontMatter = true`.
6. **In-place mutations, cycle/prototype-pollution safety & log privacy (`QA-M6`, `Probe-4`)**: Verified circular objects/arrays and `__proto__` own keys do not throw or pollute `Object.prototype`; in-place nested/provenance-namespace mutations are caught at wake; skip warnings never leak note body text, coordinates, or unresolved secret values; settings UI (`src/settings.ts:252-256`), `docs/auto-fill-readiness.md`, `README.md`, and `PRD.md` truthfully state bounded quiet observation limits without overclaiming third-party templater completion.

---

## 4. Non-Blocking Observations & Residual Limits

- **NB-1 (`src/core/autoFillReadiness.ts:141-179`)**: `serializeCanonicalValue` handles circular references (`WeakSet`) and prototype-polluting keys cleanly, but lacks an explicit recursion depth/node-budget cap (15,000-level synthetic nesting throws `RangeError`) and a `BigInt` guard (`JSON.stringify(BigInt)` throws `TypeError`). Standard Obsidian YAML frontmatter does not produce `BigInt` or 15,000-level nesting.
- **NB-2 (`src/core/autoFillReadiness.ts:499-511`, `docs/auto-fill-readiness.md:47`)**: Because Obsidian's `metadataCache.on("changed")` provides no pre-event diff on the very first event (`hasSeenMetadataChanged === false`), a body-only edit on a note that already had valid frontmatter at `create` starts the quiet window; subsequent identical-frontmatter events do not reset it.
- **NB-3 (`src/core/autoFillReadiness.ts:137-139`)**: `hasUnresolvedTemplateMarker` checks strings; unquoted YAML template syntax (e.g. `天气: {{weather}}`) parses as an object and is treated as non-writable complex user data by `noteProcessor.ts`.
- **Execution Limits**: Verified offline using `SyntheticVault`, `FakeClock`, `TestRequests`, and `test/stubs/obsidian.ts`. Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, third-party Templater plugin runtime, and live Open-Meteo APIs were not executed.
