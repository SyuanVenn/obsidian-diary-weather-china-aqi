# REPAIR-003 — Deferred city cache migration backup/version invariants

- Task: repair G3 NB-1 (deferred legacy `savedLocations` migration bypassed by a same-session city selection)
- Worker branch: `audit/repair-003`
- Base SHA: `f0cda85869c6ca1e249f947b93a61122d3f4f6b0`
- Candidate SHA: `b665a3044e9ee55bb210437599bda4581ada2afe`
- Worktree: `/tmp/diary-repair003-worker`
- Status: **CANDIDATE_READY** (worker does not self-approve; independent QA required)
- Scope: `src/main.ts`, `test/city-cache.test.ts`, `test/main-settings.test.ts` only. No notes, AQI, queue, templates, scheduling or docs changes.

## 1. Reproduction (before)

Input `data.json`: `dateKey: ""` + legacy `savedLocations` for 上海. Load defers migration, so
`cityCacheVersion=0`, no backup and no write. After the user fixes `dateKey` and `saveSettings()`,
selecting 北京 (`saveCityChoice`) used to:

- force `cityCacheVersion=1` with `cityCacheBackup=null`;
- leave 上海 out of `cityAliases`;
- prevent any later automatic migration after reload;
- still leave 上海 readable through the `savedLocations` fallback, but `rollbackCityCacheMigration()` returned `false`.

New regression tests were added first and run against the unmodified base:

```
test/city-cache.test.ts
  ✖ same-session settings fix migrates before a city selection (NB-1)
  ✖ a settings save after the fix completes the deferred migration
  ✖ deferred migration keeps conflicting mappings and reports them
  ✖ a failed deferred-migration write keeps the legacy cache recoverable
  ✖ concurrent deferred save and city selection never persist a backup-less version 1
test/main-settings.test.ts
  ✖ settings writes preserve unknown top-level keys
```

Before log: `/tmp/diary-repair003-evidence/tests-before.txt`
(exit 1 — 164 tests, 158 pass, 6 fail; pre-existing suite stayed green.)

## 2. Fix

`src/main.ts`:

- `prepareCityCacheMigration()` computes `planCityMigration()` against the exact snapshot that is
  about to be written by `saveSettings()`, `saveCityChoice()`, `cacheLocation()` persistence, or a
  queued snapshot. Invalid settings are still rejected before this point, so a broken `data.json`
  is never rewritten while deferred.
- The migrated output is persisted in the same write as the fixed setting / city selection, so a
  same-session `saveSettings()` or city selection now completes the deferred migration.
- `publishCityMigration()` merges only missing records/aliases/backup/version into live settings and
  still-queued snapshots after a successful disk write. It never overwrites newer concurrent values
  (no stale write-back). The migration's `savedLocations` mirror is left untouched.
- `mergeSettingsData()` now preserves unknown top-level settings keys via `defineProperty` (safe for
  `__proto__`/`constructor` names) instead of silently dropping them on the next save.
- `rollbackCityCacheMigration()` sets an in-memory suppression flag so a rollback is not immediately
  undone by the next `saveSettings()`/selection in the same session.

`src/core/cityCache.ts` was not changed: `planCityMigration()` already produced the pre-migration
snapshot, conflict handling and idempotency; the wiring was the defect.

## 3. Invariants covered

| Requirement | Evidence |
| --- | --- |
| Same-session fix + save/select migrates | NB-1 test; save-only test |
| Backup contains the original legacy cache | `cityCacheBackup.savedLocations === raw.savedLocations` |
| Conflicting mapping not overwritten, reported | conflict test + `getCityCacheMigrationConflicts()` |
| Consecutive runs idempotent | second save/reload test (no rewrite, identical backup) |
| Persist failure keeps old data recoverable | failure test: no blocked write, live/disk stay version 0, retry persists once |
| Concurrent settings save / cache write | both orderings: every `version=1` snapshot carries backup; no city lost |
| Legacy cache / unknown settings preserved | `resolveCachedCity("上海")` after reload/rollback; unknown-key test |
| Normal load migration and explicit rollback still work | existing tests unchanged and green |
| Rollback not immediately re-migrated | suppression test after rollback |

FAILED writes throw before publish, so in-memory settings remain unmigrated and the on-disk
`data.json` is unchanged. A later successful save retries deterministically and writes the same
snapshot.

## 4. Validation (synthetic data only; no live Open-Meteo/Vault)

| Command | Exit | Result | Log |
| --- | --- | --- | --- |
| `npm ci` | 0 | 19 packages; esbuild postinstall blocked by npm allowScripts (does not affect test/build) | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` clean | `typecheck.txt` |
| `npm test` | 0 | 165 tests / 165 pass / 0 fail | `tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production success | `build.txt` |
| `sha256sum main.js` | 0 | `4a7c110bf42d9bf28468e537d2d4265a62b537eb92edb559662d5687250cd39d` | `main.js.sha256` |
| `git diff --check` | 0 | no whitespace errors | `diff-check.txt` |

Test suite was repeated three times (`tests-repeat-1..3.txt`), all green, no flakiness observed.
The pre-fix suite log is `tests-before.txt`.

## 5. Compatibility and data migration

- The persisted schema is unchanged. `cityCacheVersion` is only promoted to 1 together with a
  `cityCacheBackup` whenever legacy migration is actually performed.
- The legacy `savedLocations` mirror is never rewritten by migration, so old readers and
  `resolveCachedCity()` fallback keep working.
- Explicit user city selection still wins over a conflicting legacy alias (the legacy record is
  retained under its identity key and in the backup).
- Unknown top-level settings keys are now round-tripped; Phase 4 schemaVersion work can formalize
  this.

## 6. Rollback

- Code: `git revert b665a3044e9ee55bb210437599bda4581ada2afe` (or reset the candidate branch to the
  base SHA) restores the previous wiring. No persisted data shape was introduced, so reverting is
  data-compatible; a `cityCacheVersion=1` file written by this fix remains valid for the old code.
- User-facing `rollbackCityCacheMigration()` still restores the pre-migration snapshot as before.

## 7. Residual risks / decisions for upstream

- Rollback suppression is session-scoped. Persisting a rollback marker is a schema decision left to
  Phase 4's `schemaVersion` work (pre-existing behavior after reload is unchanged).
- Conflict reporting and rollback still have no settings-UI entry (G3 NB-2); this task only wired
  and tested the underlying behavior.
- No real Obsidian instance, real Vault, mobile device, or live API was used; all tests use
  synthetic vault/response fixtures.

## 8. Changed files

- `src/main.ts`
- `test/city-cache.test.ts`
- `test/main-settings.test.ts`
