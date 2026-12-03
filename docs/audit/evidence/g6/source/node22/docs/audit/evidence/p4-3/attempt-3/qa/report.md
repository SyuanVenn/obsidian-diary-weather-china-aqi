# P4.3 Independent QA / Reviewer Report (Attempt 3 — Final Rework Verification)

- **Reviewed Candidate SHA**: `a91af30181cbe5406c5f228cf083cd79d1bb3593`
- **Rework 2 Base SHA**: `c647871ecada69e43f8e665843b460483fb02b3c`
- **Phase 4.2 Base SHA**: `05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a`
- **Checkout**: `/tmp/diary-p43-qa3` (detached HEAD, clean, zero tracked edits)
- **Evidence Directory**: `/tmp/diary-p43-qa3-agy-evidence`
- **Verdict**: **PASS** (all checks executed against `a91af30181cbe5406c5f228cf083cd79d1bb3593`; former `P4.3-QA2-B1` and all prior `B1–B4` / `NB1` / `NB2` findings are verified resolved with zero new regressions in local TZ and `TZ=America/Los_Angeles`).

---

## 1. Repository, Scope, Build & Bundle Verification

| Check | Exit Code | Result | Evidence |
|---|---:|---|---|
| Git HEAD / status / diff scope | 0 | Detached HEAD at `a91af30181cbe5406c5f228cf083cd79d1bb3593`; clean working tree; 14 paths total (`05f8f96..a91af30`) and strictly 2 paths in rework2 (`c647871..a91af30`: `src/main.ts`, `test/settings-migration.test.ts`); 0 forbidden paths; 0 whitespace errors | [repo-state.txt](file:///tmp/diary-p43-qa3-agy-evidence/repo-state.txt), [diff-scope.txt](file:///tmp/diary-p43-qa3-agy-evidence/diff-scope.txt), [r2-diff-scope.txt](file:///tmp/diary-p43-qa3-agy-evidence/r2-diff-scope.txt), [forbidden-paths.txt](file:///tmp/diary-p43-qa3-agy-evidence/forbidden-paths.txt), [diff-check.txt](file:///tmp/diary-p43-qa3-agy-evidence/diff-check.txt) |
| `npm ci` | 0 | 19 dev packages installed (esbuild postinstall blocked by sandbox allowScripts; production bundle succeeds) | [npm-ci.txt](file:///tmp/diary-p43-qa3-agy-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p43-qa3-agy-evidence/typecheck.txt) |
| `npm test` | 0 | **316/316 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-p43-qa3-agy-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **316/316 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p43-qa3-agy-evidence/build.txt) |
| `sha256sum main.js` | 0 | `a97d441bc6f568a569ff317b6aa6edc3a23c148ec2df5bbc432a70c793381997` | [main.js.sha256](file:///tmp/diary-p43-qa3-agy-evidence/main.js.sha256) |
| Bundle `require()` check | 0 | Only `require("obsidian")` | [bundle-requires.txt](file:///tmp/diary-p43-qa3-agy-evidence/bundle-requires.txt) |
| `node:crypto` / `crypto` scan | 1 | Zero matches | [node-crypto-check.txt](file:///tmp/diary-p43-qa3-agy-evidence/node-crypto-check.txt) |
| `npm ls --omit=dev --depth=0` | 0 | Empty runtime dependency tree | [runtime-deps.txt](file:///tmp/diary-p43-qa3-agy-evidence/runtime-deps.txt) |

---

## 2. Independent Reruns & Fixture Adjudication

All prior independent suites were adapted solely for `/tmp/diary-p43-qa3` imports and executed in both default TZ and `TZ=America/Los_Angeles`:

| Suite | Default TZ (Exit) | LA TZ (Exit) | Result & Evidence |
|---|---:|---:|---|
| P4.2 acceptance (13) | 0 | 0 | **13/13 PASS** — [acceptance.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/acceptance.txt), [acceptance-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/acceptance-la.txt) |
| P4.2 adversarial (7) | 0 | 0 | **7/7 PASS** — [adversarial.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/adversarial.txt), [adversarial-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/adversarial-la.txt) |
| P4.2 rework-verification (unmodified 18) | 1 | 1 | 17/18 pass; 1 expected pre-NB1 fixture failure (`matchedAgainst.identity` mismatch) — [rework-verification.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/rework-verification.txt) |
| P4.2 rework-verification (NB1-fixed 18) | 0 | 0 | **18/18 PASS** — [rework-verification-nb1-fixed.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/rework-verification-nb1-fixed.txt), [rework-verification-nb1-fixed-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/rework-verification-nb1-fixed-la.txt) |
| NB1 semantic coherence probe | 0 | 0 | **PASS** — [semantic-coherence-probe.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/semantic-coherence-probe.txt), [semantic-coherence-probe-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/semantic-coherence-probe-la.txt) |
| P4.3 original independent (unmodified 19) | 1 | 1 | 18/19 pass; only `2b` line 433 (`'日期' !== 'D2'`) — [p43-independent.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-independent.txt) |
| P4.3 independent (contract-corrected 19) | 0 | 0 | **19/19 PASS** — [p43-independent-corrected.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-independent-corrected.txt), [p43-independent-corrected-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-independent-corrected-la.txt), [p43-independent-2b.diff](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-independent-2b.diff) |
| P4.3 QA2 probes (unmodified 9) | 1 | 1 | **8/9 pass** (`QA2-9` RESOLVED; only `QA2-2` Case B differs) — [p43-qa2-adversarial.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial.txt), [p43-qa2-adversarial-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial-la.txt) |
| P4.3 QA2 probes (Case B explicit-revert 9) | 0 | 0 | **9/9 PASS** — [p43-qa2-adversarial-caseb-explicit.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial-caseb-explicit.txt), [p43-qa2-adversarial-caseb-explicit-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial-caseb-explicit-la.txt), [p43-qa2-adversarial-caseb.diff](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial-caseb.diff) |
| **NEW QA3 adversarial probes (5)** | 0 | 0 | **5/5 PASS** — [p43-qa3-adversarial.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa3-adversarial.txt), [p43-qa3-adversarial-la.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa3-adversarial-la.txt) |

### Adjudication of `QA2-2` Case B
- **Original unmodified failure**: Preserved in [p43-qa2-adversarial.txt](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial.txt) (exit 1, `'D1' !== '日期'`).
- **Contract review**: In `src/main.ts`, `resolveEffectiveLiveSettings(patchBaseline, false)` validates the draft first without mutating `this.settings` or `pendingRetryPatch`. Only after validation passes does `resolveEffectiveLiveSettings(patchBaseline, true)` synchronously stage retry-owned values into `this.settings` before capturing `liveAtCall` and queueing the retry intent (`s2` or `c2`).
  - Why this is 4.7.4-compliant: While `s2` is in-flight, `this.settings` and `patchBaseline` agree on the staged retry value (`"D1"`), without any dirty-key-count heuristic. If the user calls `saveSettings()` without modifying `dateKey`, it is a no-op save that preserves `s2`'s retry (alongside `QA2-9` unrelated saves and `saveCityChoice(false)`). If the user actually assigns `plugin.settings.dateKey = "日期"` (explicit revert), `this.settings.dateKey !== patchBaseline.dateKey`, `pendingRetryPatch.dateKey` is cleared, `s3.patch` emits `{ dateKey: "日期" }`, `s2` skips overwriting `this.settings.dateKey` (`liveAtCall.dateKey !== this.settings.dateKey`), and disk, `lastCommittedSettings`, and `this.settings` all remain synchronized at `"日期"`. If `s2` fails without newer edits, `recoverOwnedKeys()` restores `this.settings.dateKey` back to `"日期"` and retains `"D1"` in `pendingRetryPatch`.
- **Exact diff**: [p43-qa2-adversarial-caseb.diff](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa2-adversarial-caseb.diff) adds `plugin.settings.dateKey = "日期";` before `const s3 = plugin.saveSettings();`.

---

## 3. Finding Status & New QA3 Adversarial Coverage

- **`P4.3-QA-B1`..`B4`, `P4.3-QA-NB1`/`2b`, `P4.3-QA-NB2`, `P4.2-QA2-NB1`**: All remain **RESOLVED** with zero regressions.
- **`P4.3-QA2-B1`**: **RESOLVED** in `a91af30` (`resolveEffectiveLiveSettings`, `recoverOwnedKeys` with `hasNewerPendingPatchOwner` + `stagedPatch` comparison, `clearCommittedRetryPatch`, and `publishPatchKeys`).

New independent probes in [p43-qa3-adversarial.test.ts](file:///tmp/diary-p43-qa3-agy-evidence/independent/p43-qa3-adversarial.test.ts) additionally verified:
1. **QA3-1 (Invalid draft staging guard)**: Invalid `saveSettings()` (empty `weatherKey`, deleted required `aqiKey`) and invalid `saveCityChoice()` return `false` without staging `pendingRetryPatch.dateKey` into `live` and without clearing `pendingRetryPatch`; fixing the draft then commits `D1`.
2. **QA3-2 (Newer pending owner & unrelated commit)**: Failing `s1` while newer `s2` owns `dateKey` and unsaved `D3` exists in `live` does not overwrite `D3` or set stale `pendingRetryPatch`; failing retry `s2` followed by unrelated `s3` (`diaryFolder`) preserves `pendingRetryPatch.dateKey = "D1"` for `s4`.
3. **QA3-3 (`defaultCity` retry isolation)**: Failed `defaultCity = "广州"` followed by failing `saveCityChoice(BEIJING, true)` and queued `saveCityChoice(SHENZHEN, true)` ends cleanly at `"深圳"` with `pendingRetryPatch.defaultCity` cleared; concurrent explicit `defaultCity = "深圳"` beats `saveCityChoice(BEIJING, true)`; `saveCityChoice(BEIJING, false)` retries `"广州"` cleanly.
4. **QA3-4 (Multi-key partial explicit revert, unsaved revert, rollback `preIntent` failure)**: Reverting only `dateKey` while `weatherKey = "W1"` is also retrying keeps `weatherKey = "W1"` and `dateKey = "日期"`; unsaved live revert during `s2` survives `s2` commit; `rollbackCityCacheMigration()` `preIntent` failure preserves newer `D2` in `pendingRetryPatch` and fails barrier atomically.
5. **QA3-5 (Real registered command callbacks, Modal UI, reference isolation)**: Mutating live `savedLocations` / `unknownNested` does not mutate `lastCommittedSettings`; real `addCommand` `checkCallback` entries for adoption, rollback, and removal drive `ProvenancePreviewModal` cancel (zero writes), partial selection (`weather` only), archive update -> rollback -> auto-update suppression (`"skipped"`), and provenance removal keeping field values intact.

---

## 4. Remaining Unexecuted Limits

- Real Obsidian desktop/mobile UI, property panel rendering, and real Vault file I/O were not executed.
- Live Open-Meteo weather, archive, air-quality, and geocoding endpoints were not called; all network responses are synthetic.
- Obsidian Sync conflict merging, byte-level YAML formatting preservation, and real `processFrontMatter` atomicity were not executed.
- AQI archive availability/finalization policy remains unverified and disabled.
- Remote CI and `npm audit` were not executed.
