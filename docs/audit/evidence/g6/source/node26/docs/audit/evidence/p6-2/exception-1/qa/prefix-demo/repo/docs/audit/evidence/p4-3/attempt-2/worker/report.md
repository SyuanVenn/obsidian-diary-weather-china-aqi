# P4.3 Targeted Rework 1 Report (Worker)

- **Status**: `CANDIDATE_READY` (not final `PASS`; awaiting independent QA & human gates)
- **Branch**: `audit/p4-3-r1`
- **Candidate SHA**: `c647871ecada69e43f8e665843b460483fb02b3c`
- **Rework Base SHA**: `ef02bb4918caf546e4ea978ad3fd127475f2e3f3`
- **Phase 4.2 Base SHA**: `05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a`
- **Worktree**: `/tmp/diary-p43-r1`
- **Evidence Directory**: `/tmp/diary-p43-r1-evidence`

---

## 1. Initial Reproduction Against Rework Base (`ef02bb49`)

- Original independent suite `/tmp/diary-p43-qa-agy-retry-evidence/independent/p43-independent.test.ts` was preserved untouched; a copy with imports adapted ONLY to `/tmp/diary-p43-r1` was built in `/tmp/diary-p43-r1-evidence/independent/`.
- Baseline repo suite before edits: `305/305` pass ([tests-before.txt](file:///tmp/diary-p43-r1-evidence/tests-before.txt), exit `0`).
- Independent suite before edits: `13/19` pass, `6/19` fail ([p43-independent-before.txt](file:///tmp/diary-p43-r1-evidence/p43-independent-before.txt)), reproducing all six failures (`PROBE 2d`, `PROBE 2g`, `PROBE 2e-1`, `PROBE 2e-2`, `PROBE 3d`, `PROBE 4c`).

---

## 2. Findings Resolution Status

| Finding ID | Status | Scope & Fix Summary |
|---|---|---|
| `P4.3-QA-B1` | **RESOLVED** | Separated `projectUserPatchBaseline()` (replaying only live-derived `patch` intents) from `projectPendingIntents()` (full cache + `defaultCity` projection for migration/rollback checks) in [src/main.ts](file:///tmp/diary-p43-r1/src/main.ts). Concurrent `saveSettings()` or `saveCityChoice(..., false)` no longer falsely sees an un-published `setAsDefault: true` city selection as a user revert of `defaultCity`, while newer explicit user edits and later explicit reverts still emit real patches. |
| `P4.3-QA-B2` | **RESOLVED** | `rollbackCityCacheMigration()` in [src/main.ts](file:///tmp/diary-p43-r1/src/main.ts) now owns `CITY_SYSTEM_KEYS` only. Valid pre-rollback non-cache drafts are filtered via `filterValidUserPatch()` and registered as their own immutable `explicit-settings` intent in `pendingIntents` prior to advancing `barrierEpochIssued` and enqueuing the cache-only rollback barrier; unrelated invalid live drafts neither block cache rollback nor get persisted, and later live reverts during a pending barrier win cleanly. |
| `P4.3-QA-B3` | **RESOLVED** | `previewLegacyAdoption()` in [src/core/provenanceActions.ts](file:///tmp/diary-p43-r1/src/core/provenanceActions.ts) synchronously snapshots `settingsVersion`, `provenanceEnabled`, templates, setting keys, file identity, date, location, cached city identity, and namespace canonical JSON before the first `await`, renders with the frozen templates, revalidates after awaits, and `verifyAdoptionSnapshot()` enforces `provenanceEnabled`, setting keys, and same-name cache identity/timezone at both pre-check and synchronous `processFrontMatter` commit. |
| `P4.3-QA-B4` | **RESOLVED** | Added `noteLocationMatchesRecord()`, `validateRollbackRecordContext()`, `verifyRollbackSnapshot()`, and `YAMLDate` UTC-date alignment (`parseDateValue`) in [src/core/provenanceActions.ts](file:///tmp/diary-p43-r1/src/core/provenanceActions.ts). Both `previewProvenanceRollback()` and `rollbackProvenanceFields()` validate current date, location (with default-city fixation when frontmatter location is fixed), same-name cached city identity/timezone (no geocoding), template hash, file identity, settings version/keys, `provenanceEnabled`, namespace canonical JSON, and exact field values. |
| `P4.3-QA-NB1` | **RESOLVED** | Replaced `recoverSystemKeys()` on `runExplicitSettings()`/`runCityChoice()` `saveData` failure with `recoverOwnedKeys()` per approved 4.7.4(e)/T2 in [src/main.ts](file:///tmp/diary-p43-r1/src/main.ts): owned staged keys with no newer live edit during the failure window revert to their pre-execution authoritative baseline in `live` while recording an explicit `pendingRetryPatch` for retry via `saveSettings()`/`saveCityChoice()`; newer live edits made during the failure window are retained and supersede `pendingRetryPatch`. Updated P4.3 author test in [test/settings-migration.test.ts](file:///tmp/diary-p43-r1/test/settings-migration.test.ts) (with justification and new 4.7.4(e) regression coverage); all pre-existing 190 baseline tests (including [test/city-cache.test.ts](file:///tmp/diary-p43-r1/test/city-cache.test.ts)) remain untouched and passing. |
| `P4.3-QA-NB2` | **RESOLVED** | `cacheLocation()` fallback in [src/main.ts](file:///tmp/diary-p43-r1/src/main.ts) now returns `cloneSettingValue(existing)` so mutating the returned `CityLocation` cannot mutate `lastCommittedSettings`. |

---

## 3. Changed Paths (Rework Commit `c647871e`) & Full P4.3 Scope

Rework commit paths (5 files):
- [src/main.ts](file:///tmp/diary-p43-r1/src/main.ts)
- [src/core/provenanceActions.ts](file:///tmp/diary-p43-r1/src/core/provenanceActions.ts)
- [test/settings-migration.test.ts](file:///tmp/diary-p43-r1/test/settings-migration.test.ts)
- [test/provenance-actions.test.ts](file:///tmp/diary-p43-r1/test/provenance-actions.test.ts)
- [docs/provenance.md](file:///tmp/diary-p43-r1/docs/provenance.md)

Full P4.3 diff vs `05f8f96e` (14 paths, all within contract allowlist, `0` forbidden paths in [forbidden-paths.txt](file:///tmp/diary-p43-r1-evidence/forbidden-paths.txt), `0` whitespace errors in [diff-check.txt](file:///tmp/diary-p43-r1-evidence/diff-check.txt)):
`PRD.md`, `README.md`, `docs/provenance.md`, `src/core/provenance.ts`, `src/core/provenanceActions.ts`, `src/core/settingsMigration.ts`, `src/core/settingsValidation.ts`, `src/main.ts`, `src/settings.ts`, `src/ui/provenancePreviewModal.ts`, `test/provenance-actions.test.ts`, `test/provenance-migration.test.ts`, `test/provenance.test.ts`, `test/settings-migration.test.ts`.

---

## 4. Verification Results Against `c647871e`

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `npm ci` | `0` | 19 dev packages installed (esbuild postinstall blocked by sandbox; production build works) | [npm-ci.txt](file:///tmp/diary-p43-r1-evidence/npm-ci.txt) |
| `npm run typecheck` | `0` | PASS | [typecheck.txt](file:///tmp/diary-p43-r1-evidence/typecheck.txt) |
| `npm test` | `0` | **311/311 pass** (`0` fail, `0` skipped) | [tests.txt](file:///tmp/diary-p43-r1-evidence/tests.txt) |
| `npm run build` | `0` | PASS (`tsc -noEmit` + `main.js` bundle) | [build.txt](file:///tmp/diary-p43-r1-evidence/build.txt) |
| `sha256sum main.js` | `0` | `f163936070c869a423fac7fef01a92a7daf8646c7398baec2bb0d1d6c587a63a` | [main.js.sha256](file:///tmp/diary-p43-r1-evidence/main.js.sha256) |
| Bundle `require()` check | `0` | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p43-r1-evidence/bundle-requires.txt) |
| Node `crypto` scan | `1` | Zero matches | [node-crypto-check.txt](file:///tmp/diary-p43-r1-evidence/node-crypto-check.txt) |
| `npm ls --omit=dev --depth=0` | `0` | Empty runtime dependencies | [runtime-deps.txt](file:///tmp/diary-p43-r1-evidence/runtime-deps.txt) |
| P4.2 independent `acceptance` | `0` | **13/13 pass** | [acceptance.txt](file:///tmp/diary-p43-r1-evidence/independent/acceptance.txt) |
| P4.2 independent `adversarial` | `0` | **7/7 pass** | [adversarial.txt](file:///tmp/diary-p43-r1-evidence/independent/adversarial.txt) |
| P4.2 independent `rework-verification-nb1-fixed` | `0` | **18/18 pass** (known P4.2-QA2-NB1 `matchedAgainst.identity` fixture justification preserved) | [rework-verification-nb1-fixed.txt](file:///tmp/diary-p43-r1-evidence/independent/rework-verification-nb1-fixed.txt) |
| P4.2 `semantic-coherence-probe` | `0` | **1/1 pass** | [semantic-coherence-probe.txt](file:///tmp/diary-p43-r1-evidence/independent/semantic-coherence-probe.txt) |
| P4.3 independent `p43-independent` (unmodified assertions) | `1` | **18/19 pass**: all 6 blocking PROBEs (`2d`, `2g`, `2e-1`, `2e-2`, `3d`, `4c`) **PASS**. Only `2b` line 433 (`'日期' !== 'D2'`) fails because fixing `P4.3-QA-NB1` per approved 4.7.4(e)/T2 restores `s2`'s owned staged keys (`dateKey`, `weatherKey`) in `live` when `s2` fails with no newer edit during `s2`'s failure window (while `pendingRetryPatch` still retries `D2`/`W2` on `saveSettings()`). | [p43-independent.txt](file:///tmp/diary-p43-r1-evidence/independent/p43-independent.txt) |

---

## 5. Acceptance Mapping (E1–E11 & F3–F5 / F8–F14)

- **E1–E11** (legacy adoption, preview/confirm/cancel, adopted-match markers & strict NB1 coherence, zero implicit adoption, guarded rollback & removal, file lock, schema migration & unknown-key preservation): **PASS (synthetic)** via [test/provenance-actions.test.ts](file:///tmp/diary-p43-r1/test/provenance-actions.test.ts), [test/provenance-migration.test.ts](file:///tmp/diary-p43-r1/test/provenance-migration.test.ts), and independent suites.
- **F3–F5, F8–F14** (settings schema 0→1 migration, dangerous/unknown key preservation, deferred conflict publication after commit, 4.7.4 serialized queue/projection/barrier epoch/owned-key recovery & retry, D9 session-scoped rollback/reload boundary): **PASS (synthetic)** via [test/settings-migration.test.ts](file:///tmp/diary-p43-r1/test/settings-migration.test.ts), [test/settings-rollback-race.test.ts](file:///tmp/diary-p43-r1/test/settings-rollback-race.test.ts), [test/settings-version-race.test.ts](file:///tmp/diary-p43-r1/test/settings-version-race.test.ts), and [test/city-cache.test.ts](file:///tmp/diary-p43-r1/test/city-cache.test.ts).

---

## 6. Rollback, Unexecuted Limits & Remaining Human Gates

- **Rollback**: `git revert c647871ecada69e43f8e665843b460483fb02b3c` reverts rework1 to `ef02bb49`; resetting `audit/p4-3-r1` to `05f8f96e` drops all P4.3 changes and restores reviewed P4.2.
- **Unexecuted Limits**: Real Obsidian desktop/mobile UI rendering and property panel interaction, real Vault file I/O, live Open-Meteo endpoints, Obsidian Sync conflict behavior, byte-level `processFrontMatter` atomicity, AQI archive finality, and `npm audit` were not executed (all tests use synthetic Vault/clock/network stubs).
- **Remaining Human Gates**:
  1. Independent QA review of `c647871ecada69e43f8e665843b460483fb02b3c` (including confirming `p43-independent.test.ts` `2b` vs `P4.3-QA-NB1` 4.7.4(e) expectation).
  2. Manual verification in real Obsidian Vault / UI when ready for release sign-off.
