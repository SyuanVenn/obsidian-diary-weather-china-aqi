# P4.3 Independent QA / Reviewer Report (Attempt 2)

- **Reviewed Candidate SHA**: `c647871ecada69e43f8e665843b460483fb02b3c`
- **Rework Base SHA**: `ef02bb4918caf546e4ea978ad3fd127475f2e3f3`
- **Phase 4.2 Base SHA**: `05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a`
- **Checkout**: `/tmp/diary-p43-qa2` (detached HEAD, clean, read-only wrt tracked files)
- **Evidence Directory**: `/tmp/diary-p43-qa2-agy-evidence`
- **Verdict**: **FAIL** (All 6 Attempt-1 blocking probes and NB2 now pass, and `2b` line 433 is verified as a contract correction per 4.7.4(e)/T2; however, new adversarial testing of the `pendingRetryPatch` mechanism introduced in rework1 uncovered **1 new blocking regression `P4.3-QA2-B1`** in `src/main.ts`.)

---

## 1. Repository, Scope, Build & Bundle Verification

| Check | Exit Code | Result | Evidence |
|---|---:|---|---|
| Git HEAD / status / diff scope | 0 | Detached HEAD at `c647871ecada69e43f8e665843b460483fb02b3c`; clean working tree; 14 changed paths total (`05f8f96..c647871`, 5 in rework `ef02bb4..c647871`), all within allowlist; 0 forbidden path edits; baseline test files untouched; 0 whitespace errors | [repo-state.txt](file:///tmp/diary-p43-qa2-agy-evidence/repo-state.txt), [diff-scope.txt](file:///tmp/diary-p43-qa2-agy-evidence/diff-scope.txt), [forbidden-paths.txt](file:///tmp/diary-p43-qa2-agy-evidence/forbidden-paths.txt), [diff-check.txt](file:///tmp/diary-p43-qa2-agy-evidence/diff-check.txt) |
| `npm ci` | 0 | 19 dev packages installed (esbuild postinstall blocked by sandbox; production build succeeds) | [npm-ci.txt](file:///tmp/diary-p43-qa2-agy-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p43-qa2-agy-evidence/typecheck.txt) |
| `npm test` | 0 | **311/311 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p43-qa2-agy-evidence/tests.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p43-qa2-agy-evidence/build.txt) |
| `sha256sum main.js` | 0 | `f163936070c869a423fac7fef01a92a7daf8646c7398baec2bb0d1d6c587a63a` | [main.js.sha256](file:///tmp/diary-p43-qa2-agy-evidence/main.js.sha256) |
| Bundle `require()` check | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p43-qa2-agy-evidence/bundle-requires.txt) |
| `node:crypto` / `crypto` scan | 1 | Zero matches | [node-crypto-check.txt](file:///tmp/diary-p43-qa2-agy-evidence/node-crypto-check.txt) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependency tree | [runtime-deps.txt](file:///tmp/diary-p43-qa2-agy-evidence/runtime-deps.txt) |

---

## 2. Targeted Rework Verification (B1–B4, NB1/NB2 & `2b` Contract Proof)

### 2.1 Independent Reruns of Prior Suites
- **Adapted P4.2 acceptance (13/13)** and **adversarial (7/7)**: PASS ([acceptance.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/acceptance.txt), [adversarial.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/adversarial.txt)).
- **Adapted P4.2 rework-verification**: original 17/18 (expected NB1 failure on hardcoded `matchedAgainst.identity` in [rework-verification.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/rework-verification.txt)); NB1-corrected copy **18/18 pass** ([rework-verification-nb1-fixed.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/rework-verification-nb1-fixed.txt)).
- **Semantic coherence probe**: confirms NB1 cross-field semantic validation rejects `archive+provisional`, `forecast+historical-model`, `observed+adoption-markers`, and mismatched `matchedAgainst` ([semantic-coherence-probe.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/semantic-coherence-probe.txt)).
- **Original 19-case P4.3 independent suite** (adapted ONLY for `/tmp/diary-p43-qa2` imports): **18/19 pass, 1 fail** ([p43-independent-original.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-independent-original.txt)).
  - All 6 former blocking probes (`PROBE 2d`, `PROBE 2g`, `PROBE 2e-1`, `PROBE 2e-2`, `PROBE 3d`, `PROBE 4c`) **PASS**.
  - Only `2b` line 433 fails (`'日期' !== 'D2'`).

### 2.2 Independent Contract Proof for `2b` Line 433 (`P4.3-QA-NB1` / 4.7.4(e) & T2)
In `p43-independent.test.ts` test `2b` (lines 413–440):
1. `s1` stages `dateKey = "D1"` and blocks at `saveData` call 1.
2. While `s1` is pending, the user edits `dateKey = "D2"`, `weatherKey = "W2"` and queues `s2 = plugin.saveSettings()`.
3. `s1` fails (`call 1` throws): `live.dateKey` is `"D2"` !== `s1`'s staged `"D1"`, so `s1` retains `"D2"` and `"W2"`.
4. `s2` then executes (`s2` owns `dateKey` and `weatherKey` with staged values `"D2"` and `"W2"`) and fails (`call 2` throws) with **no newer user edit during `s2`'s failure window**.
5. Approved design [phase-4-provenance-draft.md](file:///tmp/diary-p43-qa2/docs/audit/designs/phase-4-provenance-draft.md) §4.7.4(e) (lines 530–532) and paper trace T2 (line 568) explicitly specify:
   - *"对 `T.ownedKeys` 中的每个键 `k`：若 `liveSettings[k]` 仍等于 `T` 为该键暂存的值（冻结副本深比较），把 `k` 恢复为 `T` 执行前的权威值；若不等（失败处理期间用户已写入更新的编辑），保留 live 的更新值，不覆盖，并把 `k` 标为待重试的显式意图。"*
   - *"若失败期间没有更新的同键编辑，则该 owned 键恢复为执行前值并如实报告失败，不会伪装成已保存。"*
6. Therefore, the Attempt-1 assertion at lines 433–434 (`plugin.settings.dateKey === "D2"` immediately after `s2` failed with no newer edit in `s2`'s window) reflected Attempt-1's pre-NB1 behavior and conflicted with 4.7.4(e)/T2.
7. A contract-conformant copy [p43-independent-corrected.test.ts](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-independent-corrected.test.ts) (explicit diff in [p43-independent-2b.diff](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-independent-2b.diff)) asserts `plugin.settings.dateKey === "日期"` / `weatherKey === "天气"` after `s2` fails, followed by `saveSettings()` persisting `"D2"` / `"W2"` to disk and updating `live`, and passes **19/19** ([p43-independent-corrected.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-independent-corrected.txt)).

### 2.3 Verification Summary for Attempt-1 Findings
- **`P4.3-QA-B1` (Resolved)**: `projectUserPatchBaseline()` separates live-derived patches from `explicit-city` projections (`PROBE 2d`, `PROBE 2g`, `QA2-3` pass).
- **`P4.3-QA-B2` (Resolved)**: `rollbackCityCacheMigration()` owns only `CITY_SYSTEM_KEYS`, registers valid pre-rollback non-cache drafts as an explicit-settings intent, and ignores unrelated invalid drafts (`PROBE 2e-1`, `PROBE 2e-2`, `QA2-4` pass).
- **`P4.3-QA-B3` (Resolved)**: `previewLegacyAdoption()` freezes `settingsVersion`, `provenanceEnabled`, templates, keys, city identity/timezone, and namespace before first `await` (`PROBE 3d`, `QA2-6` pass).
- **`P4.3-QA-B4` (Resolved)**: `previewProvenanceRollback()` and `rollbackProvenanceFields()` guard date (including `YAMLDate` and custom `dateFormat`), location/default-city fixation, same-name cache identity/timezone without geocoding, template, file identity, and settings (`PROBE 4c`, `QA2-7`, `QA2-8` pass).
- **`P4.3-QA-NB2` (Resolved)**: `cacheLocation()` clones `CityLocation` on live hits, `lastCommittedSettings` fallback, and fresh writes (`QA2-5` pass).

---

## 3. New Independent Adversarial Finding (Blocking)

New independent suite: [p43-qa2-adversarial.test.ts](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-qa2-adversarial.test.ts) → [p43-qa2-adversarial.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-qa2-adversarial.txt) and `TZ=America/Los_Angeles` run [p43-qa2-adversarial-la.txt](file:///tmp/diary-p43-qa2-agy-evidence/independent/p43-qa2-adversarial-la.txt) (**7/9 pass, 2/9 fail**).

### `P4.3-QA2-B1` (Major): `pendingRetryPatch` + `projectUserPatchBaseline()` / `publishExplicitSettings()` clobbers in-flight retry on unrelated save and desyncs `live` from disk/committed on explicit revert

- **Root Cause** (`src/main.ts`):
  1. When `recoverOwnedKeys()` restores `this.settings[key]` to `base[key]` (`"日期"`) and saves the staged value (`"D1"`) in `this.pendingRetryPatch`, a subsequent retry `s2 = plugin.saveSettings()` (or `saveCityChoice()`) creates an `intent.patch` with `{ dateKey: "D1" }` while `this.settings.dateKey` stays `"日期"` until `saveData` commits. However, `projectUserPatchBaseline()` (`src/main.ts:205-216`) projects `s2`'s retry `intent.patch` (`dateKey: "D1"`) into `patchBaseline`. Any concurrent unrelated `s3 = plugin.saveSettings()` (e.g. editing `diaryFolder = "日记"`) or `saveCityChoice(..., false)` sees `this.settings.dateKey ("日期") !== patchBaseline.dateKey ("D1")` and emits `s3.patch.dateKey = "日期"`, **silently reverting `s2`'s retried `"D1"` back to `"日期"` on disk and in `lastCommittedSettings`** (identical pattern to `P4.3-QA-B1`).
  2. Furthermore, `publishExplicitSettings()` (`src/main.ts:1599-1605`) and `runCityChoice()` (`src/main.ts:1658-1664`) only test `settingValueEqual(this.settings[typed], liveAtCall[typed])` without also checking `base[typed]` (unlike `publishCityChange()` lines 1738–1739), and `s2` publishes `"D1"` into `this.settings.dateKey` while `s3` is already pending with `"日期"`. When `s3` is an explicit revert keeping `live.dateKey === "日期"`, `s2` sets `this.settings.dateKey = "D1"` and `s3` skips updating `this.settings.dateKey` (`"D1" !== "日期"`). This leaves `this.settings.dateKey === "D1"` while disk and `lastCommittedSettings` have `"日期"`, causing the next `saveSettings()` to silently write `"D1"` back onto disk.
- **Repro**:
  - `QA2-9` (`p43-qa2-adversarial.txt`): Fail `s1` (`dateKey = "D1"`). Start retry `s2 = plugin.saveSettings()` (blocked at `saveData`). Edit unrelated `plugin.settings.diaryFolder = "日记"` and call `s3 = plugin.saveSettings()`. Release `saveData`. **Actual**: `disk` and `lastCommittedSettings` end with `dateKey === "日期"`, `plugin.settings.dateKey === "D1"`. **Expected**: `dateKey === "D1"` on disk, `lastCommittedSettings`, and `live`.
  - `QA2-2` Case B (`p43-qa2-adversarial.txt`): In the same blocked-retry window (`s2` retrying `"D1"`), call `s3 = plugin.saveSettings()` keeping `live.dateKey === "日期"`. **Actual**: `disk.writes[1].dateKey === "日期"`, `lastCommittedSettings.dateKey === "日期"`, but `plugin.settings.dateKey === "D1"` (so subsequent `saveSettings()` writes `"D1"` back to disk). **Expected**: `live`, `lastCommittedSettings`, and `disk` remain synchronized at `"日期"`.
- **Contract Violation**: 4.7.4(a)/(c)/(d)/(e) ("no operation writes another's ownedKeys", `lastCommittedSettings` / `live` / `pendingIntents` separation, retry persistence & explicit user revert).

---

## 4. Unexecuted Limits
- Real Obsidian desktop/mobile UI, property panel rendering, and real Vault file I/O.
- Live Open-Meteo weather, archive, air-quality, and geocoding endpoints.
- Obsidian Sync conflict merging, byte-level YAML formatting, and real `processFrontMatter` atomicity.
- AQI archive availability/finalization policy (remains disabled/unavailable).
- Remote CI and `npm audit`.
