# P4.3 Independent QA / Reviewer Report (Attempt 1)

- **Candidate SHA**: `ef02bb4918caf546e4ea978ad3fd127475f2e3f3`
- **Base SHA**: `05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a`
- **Checkout**: `/tmp/diary-p43-qa` (detached HEAD, clean, read-only wrt tracked files)
- **Evidence Directory**: `/tmp/diary-p43-qa-agy-retry-evidence`
- **Verdict**: **FAIL** (4 blocking defects confirmed by reproducible independent adversarial tests)

---

## 1. Repository, Scope, Build & Bundle Verification

| Check | Exit Code | Result | Evidence |
|---|---:|---|---|
| Git HEAD / status / diff scope | 0 | Detached HEAD at `ef02bb4918caf546e4ea978ad3fd127475f2e3f3`; 14 changed paths all in contract allowlist; zero forbidden path edits; zero whitespace errors | [repo-state.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/repo-state.txt), [diff-scope.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/diff-scope.txt), [forbidden-paths.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/forbidden-paths.txt), [diff-check.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/diff-check.txt) |
| `npm ci` | 0 | 19 packages installed (esbuild postinstall blocked by environment; build works) | [npm-ci.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/typecheck.txt) |
| `npm test` | 0 | 305/305 pass (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/tests.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/build.txt) |
| `sha256sum main.js` | 0 | `073cf827ea3428d72f40f4b4d66bad9748264a4e12b4f8a0ed8b56efece9e5ad` | [main.js.sha256](file:///tmp/diary-p43-qa-agy-retry-evidence/main.js.sha256) |
| Runtime requires in `main.js` | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/bundle-requires.txt) |
| `node:crypto` / `crypto` scan | 1 | No matches | [node-crypto-check.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/node-crypto-check.txt) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependencies | [runtime-deps.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/runtime-deps.txt) |

---

## 2. Independent P4.2 Suite Reruns & NB1 Fixture Audit

1. **Adapted P4.2 independent acceptance (13/13)** and **adversarial (7/7)**: both pass against `ef02bb4918caf546e4ea978ad3fd127475f2e3f3` ([acceptance.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/acceptance.txt), [adversarial.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/adversarial.txt)).
2. **Adapted P4.2 independent rework-verification (17/18, exit 1)**: original failure preserved in [rework-verification.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/rework-verification.txt). Independent inspection confirms line 635 of `rework-verification.test.ts` hardcodes `matchedAgainst.identity = "a".repeat(64)` (`IDENTITY`) on a record produced by `seedEligible()` whose `location.identity` is the real SHA-256 identity of Shanghai. Under closed NB1 validation (`src/core/provenance.ts:408`), `matchedAgainst.identity !== value.location.identity` must reject fail-closed.
3. **NB1-corrected copy (18/18, exit 0)**: changing only that fixture input (`identity: (record.location as AnyRecord).identity`, explicit diff in [rework-verification-nb1.diff](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/rework-verification-nb1.diff)) passes 18/18 ([rework-verification-nb1-fixed.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/rework-verification-nb1-fixed.txt)), while `p43-independent.test.ts` explicitly asserts that the mismatched `matchedAgainst.identity` is rejected (`isFieldProvenance === false`).
4. **Semantic coherence observation probe**: confirms NB1 cases (`archive+provisional`, `forecast+historical-model`, `observed+adopted markers`, mismatched `matchedAgainst`) now return `isFieldProvenance=false`, `read=invalid`, `ownership=user` ([semantic-coherence-probe.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/semantic-coherence-probe.txt)).

---

## 3. New Independent P4.3 Adversarial Findings (Blocking)

Suite: [p43-independent.test.ts](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/p43-independent.test.ts) → [p43-independent.txt](file:///tmp/diary-p43-qa-agy-retry-evidence/independent/p43-independent.txt) (13/19 pass, 6/19 fail across 4 distinct blocking defects).

### `P4.3-QA-B1` (Major): Concurrent `saveSettings()` or `saveCityChoice(..., false)` reverts an in-flight `saveCityChoice(..., setAsDefault=true)`'s `defaultCity`
- **Root Cause**: In `src/main.ts` (`projectPendingIntents`, lines 175–193), an in-flight `explicit-city` (`setAsDefault: true`) intent projects `defaultCity: "北京"` into `baseline`, even though `this.settings.defaultCity` remains `"上海"` until `publishCityChange()` runs after `saveData` completes. Any concurrent `saveSettings()` (editing an unrelated key such as `diaryFolder`) or `saveCityChoice(GUANGZHOU, false)` computes `computeSettingsPatch(this.settings, baseline)` (lines 1261, 1321), detects `this.settings.defaultCity ("上海") !== baseline.defaultCity ("北京")`, and writes `patch.defaultCity = "上海"`, silently reverting `"北京"` on disk and in `lastCommittedSettings`.
- **Repro**: `PROBE 2d` and `PROBE 2g` in `p43-independent.test.ts` — actual persisted `defaultCity === "上海"`, expected `"北京"`.
- **Contract Violation**: 4.7.4(a)/(c)/(d), item 2 ("no operation writes another's ownedKeys... defaultCity only if setAsDefault").

### `P4.3-QA-B2` (Major): `rollbackCityCacheMigration()` leaks outside `CITY_SYSTEM_KEYS` without registering `pendingIntents`, losing live reverts and failing on unrelated invalid drafts
- **Root Cause**: `rollbackCityCacheMigration()` (`src/main.ts:1139-1176`) calls `computeSettingsPatch(this.settings, baseline)` for non-cache keys and applies/validates/persists `next` without pushing an intent to `this.pendingIntents`.
  1. `PROBE 2e-1`: If an unsaved live draft `diaryFolder = "Draft1"` exists before `rollbackCityCacheMigration()` blocks on `saveData`, and the user reverts `live.diaryFolder = ""` and calls `saveSettings()`, `saveSettings()` projects `pendingIntents` (missing rollback's patch), sees `baseline.diaryFolder === "" === live.diaryFolder`, computes `{}` and leaves `"Draft1"` on disk instead of `""`.
  2. `PROBE 2e-2`: If an unrelated non-cache draft in `live` is invalid (`weatherKey = ""`), `rollbackCityCacheMigration()` fails `validateSettings(next)` and returns `false`, refusing to roll back the city cache.
- **Contract Violation**: 4.7.4(c), T1-4 ("R 只写缓存 ownedKeys；... 不写 dateKey").

### `P4.3-QA-B3` (Major): `previewLegacyAdoption()` captures `settingsVersion` and templates after `await hash`/`await fetch`, allowing stale adoption
- **Root Cause**: `previewLegacyAdoption()` (`src/core/provenanceActions.ts:272-440`) reads `frontmatter`, `dateISO`, `locationText`, and `cached` before `await buildProvenanceLocation` and `await fetchWeather`/`fetchAirQuality`, but reads `settings.weatherTemplate`, `settings.aqiTemplate`, and `deps.getSettingsVersion()` (line 426) **after** all awaits; `verifyAdoptionSnapshot()` (lines 442–485) also omits checking `settings.provenanceEnabled`.
- **Repro**: `PROBE 3d` — turning `provenanceEnabled = false`, changing `savedLocations["上海"].lat = 35.0`, and bumping `settingsVersion` `1 -> 2` while `fetchWeather` is awaiting causes `previewLegacyAdoption()` to return `status: "ready"` with `settingsVersion: 2` and stale pre-await `location.identity`, and `adoptLegacyFields()` returns `status: "adopted"` instead of `"conflict"`.
- **Contract Violation**: Contract item 3 ("Namespace/field/date/location/template/settings/file changes during fetch/hash/modal must block").

### `P4.3-QA-B4` (Major): Guarded provenance rollback does not guard current `date` or `location`/`identity`
- **Root Cause**: `previewProvenanceRollback()`, `rollbackPlans()`, `verifyNamespaceSnapshot()`, and `rollbackProvenanceFields()` (`src/core/provenanceActions.ts:659-851`) never compare `record.date` or `record.location` against the note's current date/location, nor snapshot them across preview → confirm.
- **Repro**: `PROBE 4c` — after `previewProvenanceRollback()`, changing frontmatter `日期` to `"2024-01-09"` and `地点` to `"北京"` (without modifying `天气` or `diary_weather_meta`) still lets `rollbackProvenanceFields()` return `status: "applied"` and overwrite `天气` with `2024-01-01`/`上海`'s `previous.value` (and `previewProvenanceRollback()` still returns `"ready"` afterwards).
- **Contract Violation**: Contract item 4 ("Guard field exact value/hash/record namespace/current date/identity/settings/file; ... Reject user edits/date/location/settings/file/namespace races") and `docs/provenance.md` §5 line 86.

---

## 4. Non-Blocking Observations & Unexecuted Limits

- **Non-blocking**:
  1. `runExplicitSettings()` (`src/main.ts:1360-1371`): on `saveData` failure with no newer edit, `recoverSystemKeys()` only restores `SETTINGS_SYSTEM_KEYS`, keeping user drafts in `live` `this.settings` (needed by `test/settings-migration.test.ts:374` for retry, while `lastCommittedSettings` and disk remain unchanged).
  2. `cacheLocation()` (`src/main.ts:1582-1587`): fallback to `cachedLocation(this.lastCommittedSettings, name)` returns the object directly rather than cloning.
- **Not Executed**: Real Obsidian desktop/mobile UI, real Vault, live Open-Meteo endpoints, Obsidian Sync conflict resolution, byte-level `processFrontMatter` atomicity, AQI archive finality, `npm audit`.
