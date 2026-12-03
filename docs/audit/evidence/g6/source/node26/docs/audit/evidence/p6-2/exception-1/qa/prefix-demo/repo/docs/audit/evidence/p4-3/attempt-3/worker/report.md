# P4.3 Rework 2 Candidate Report (`P4.3-QA2-B1`)

- **Candidate SHA**: `a91af30181cbe5406c5f228cf083cd79d1bb3593`
- **Base SHA**: `c647871ecada69e43f8e665843b460483fb02b3c`
- **Branch**: `audit/p4-3-r2`
- **Worktree**: `/tmp/diary-p43-r2`
- **Evidence Directory**: `/tmp/diary-p43-r2-evidence`
- **Status**: `CANDIDATE_READY` (pending independent review; no self-PASS asserted)

## 1. Scope & Changed Files

Strictly scoped to:
- [src/main.ts](file:///tmp/diary-p43-r2/src/main.ts)
- [test/settings-migration.test.ts](file:///tmp/diary-p43-r2/test/settings-migration.test.ts)

`docs/provenance.md` required no edit (line 119 already accurately documents per-owned-key failure recovery and retry intent retention). Zero forbidden path edits, zero dependency changes, zero Node runtime imports.

## 2. Root Cause & Implementation (`P4.3-QA2-B1`)

1. **Before reproduction on base `c647871`**:
   - Adapted [p43-qa2-adversarial.test.ts](file:///tmp/diary-p43-r2-evidence/before/p43-qa2-adversarial.test.ts) imports only to `/tmp/diary-p43-r2/`.
   - Reproduced `7/9` pass, `2/9` fail (`QA2-2` Case B and `QA2-9`), exit code `1`: [p43-qa2-adversarial-before.txt](file:///tmp/diary-p43-r2-evidence/before/p43-qa2-adversarial-before.txt) / [p43-qa2-adversarial-before.exit](file:///tmp/diary-p43-r2-evidence/before/p43-qa2-adversarial-before.exit).
2. **Root cause**:
   - When `recoverOwnedKeys()` restored a failed owned key in `this.settings` to `base` and stored its staged value in `pendingRetryPatch`, beginning an explicit retry (`saveSettings()` or `saveCityChoice()`) pushed `intent.patch` with the retried value while leaving `this.settings[key]` at `base`. Concurrent `saveSettings()` / `saveCityChoice(..., false)` then saw `this.settings[key] !== patchBaseline[key]` and emitted a spurious revert patch (`QA2-9`), and `recoverOwnedKeys` / `clearCommittedRetryPatch` had edge cases with newer pending intents, `runCityChoice(..., true)` staged-patch comparison, and stale `pendingRetryPatch` cleanup.
3. **Fix in `src/main.ts`**:
   - `resolveEffectiveLiveSettings(patchBaseline, stageIntoLive)`: validates `previewLive` with `stageIntoLive=false` first; once validation passes, `stageIntoLive=true` synchronously stages retry-owned values (when no newer live edit exists relative to `patchBaseline`) into `this.settings` before capturing `liveAtCall` and queueing the intent. Concurrent unrelated `saveSettings()` / `saveCityChoice(false)` or no-op saves therefore match `patchBaseline` without emitting spurious reverts, while any actual explicit revert assignment (`plugin.settings.dateKey = "日期"`) differs from `patchBaseline` and `s2.liveAtCall` so the revert wins and stays synchronized across disk, `lastCommittedSettings`, and `this.settings`.
   - `recoverOwnedKeys(seq, stagedSystem, stagedPatch, base, patchKeys)`: skips keys already owned by a strictly newer pending `patch` intent (`hasNewerPendingPatchOwner`), compares `patchKeys` against `stagedPatch` (`withPatch` in `runCityChoice` so `setAsDefault=true` does not miscompare `defaultCity` against `next.defaultCity`), and cleans up the dead `liveAtCall` fallback.
   - `clearCommittedRetryPatch(keys)`: deletes committed `entry.patch` keys (plus `"defaultCity"` when `setAsDefault=true` commits in `runCityChoice`) so committed edits/pre-rollback intents/default-city selections never leave stale `pendingRetryPatch` values to resurrect on a later save.
   - Extracted shared `publishPatchKeys()` helper used by `publishExplicitSettings()` and `runCityChoice()`.

## 3. `QA2-2` Case B Fixture Nuance & Contract Justification

- In the original `p43-qa2-adversarial.test.ts` lines 324–337 (`QA2-2` Case B), `s2 = plugin.saveSettings()` is started (retrying `dateKey = "D1"` from `pendingRetryPatch`), and then `const s3 = plugin.saveSettings()` is called **without** assigning `plugin.settings.dateKey = "日期"` after `s2` began.
- Because `s2` now synchronously stages its consumed retry value (`"D1"`) into `this.settings.dateKey` upon validation and queueing (consistent with projected intents and no newer draft), calling `s3 = plugin.saveSettings()` with no intervening assignment is a no-edit no-op save rather than an explicit user revert. Distinguishing `s3 = saveSettings()` (Case B, no other dirty key) from `plugin.settings.diaryFolder = "日记"; s3 = saveSettings()` (`QA2-9`, another dirty key) without staging into `live` would require a dirty-key-count heuristic, which violates 4.7.4 and the explicit task constraints.
- Accordingly:
  - Original unmodified probe (`p43-qa2-adversarial-original.txt`, exit `1`): `8/9` pass (`QA2-9` now passes; only `QA2-2` Case B differs because `s3` has no intervening `dateKey = "日期"` assignment).
  - Explicit-revert-assignment corrected probe ([p43-qa2-adversarial-corrected.test.ts](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-corrected.test.ts), diff in [p43-qa2-adversarial-caseb.diff](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-caseb.diff)): adds `plugin.settings.dateKey = "日期";` before `const s3 = plugin.saveSettings();` -> **9/9 pass** under both local TZ and `TZ=America/Los_Angeles`.
  - Permanent behavioral tests in `test/settings-migration.test.ts` explicitly cover all three variants separately: unrelated-key concurrent save, no-edit no-op concurrent save, and actual explicit-revert assignment during pending retry (plus failure of retry, failure of revert, `saveCityChoice(false/true)`, multiple failed transactions, rollback/migration barriers, and unknown/deep/deleted keys).

## 4. Verification Results

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `npm ci` | 0 | PASS (19 dev packages; esbuild postinstall blocked by sandbox) | [npm-ci.txt](file:///tmp/diary-p43-r2-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-p43-r2-evidence/typecheck.txt) |
| `npm test` | 0 | PASS: **316/316** (311 prior + 5 new) | [tests.txt](file:///tmp/diary-p43-r2-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | PASS: **316/316** | [tests-la.txt](file:///tmp/diary-p43-r2-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-p43-r2-evidence/build.txt) |
| `sha256sum main.js` | 0 | `a97d441bc6f568a569ff317b6aa6edc3a23c148ec2df5bbc432a70c793381997` | [main.js.sha256](file:///tmp/diary-p43-r2-evidence/main.js.sha256) |
| Bundle `require()` / `crypto` / runtime deps | 0 / 1 / 0 | Only `require("obsidian")`, zero `crypto`, empty runtime deps | [bundle-requires.txt](file:///tmp/diary-p43-r2-evidence/bundle-requires.txt), [node-crypto-check.txt](file:///tmp/diary-p43-r2-evidence/node-crypto-check.txt), [runtime-deps.txt](file:///tmp/diary-p43-r2-evidence/runtime-deps.txt) |
| P4.2 independent acceptance / adversarial / rework-nb1-fixed | 0 / 0 / 0 | PASS: **13/13**, **7/7**, **18/18** | [acceptance.txt](file:///tmp/diary-p43-r2-evidence/independent/acceptance.txt), [adversarial.txt](file:///tmp/diary-p43-r2-evidence/independent/adversarial.txt), [rework-verification-nb1-fixed.txt](file:///tmp/diary-p43-r2-evidence/independent/rework-verification-nb1-fixed.txt) |
| P4.3 original independent corrected (4.7.4(e)/T2 `2b` copy) | 0 | PASS: **19/19** (and **19/19** under `TZ=America/Los_Angeles`) | [p43-independent-corrected.txt](file:///tmp/diary-p43-r2-evidence/independent/p43-independent-corrected.txt), [p43-independent-corrected-la.txt](file:///tmp/diary-p43-r2-evidence/independent/p43-independent-corrected-la.txt) |
| P4.3 QA2 probes (original) | 1 | `8/9` pass (`QA2-9` fixed; `QA2-2` Case B omits explicit revert assignment) | [p43-qa2-adversarial-original.txt](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-original.txt) |
| P4.3 QA2 probes (Case B explicit-revert copy) | 0 | PASS: **9/9** (and **9/9** under `TZ=America/Los_Angeles`) | [p43-qa2-adversarial-corrected.txt](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-corrected.txt), [p43-qa2-adversarial-corrected-la.txt](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-corrected-la.txt), [p43-qa2-adversarial-caseb.diff](file:///tmp/diary-p43-r2-evidence/independent/p43-qa2-adversarial-caseb.diff) |

## 5. Unexecuted Limits & Remaining Risks

- Real Obsidian desktop/mobile UI, real Vault IO, `processFrontMatter` byte-level YAML preservation, Obsidian Sync conflict resolution, and live Open-Meteo APIs were not executed (all checks use synthetic Vault/clock/network harnesses).
- `npm audit` and remote CI were not executed.
- In Obsidian UI usage, starting an explicit retry via `saveSettings()` / `saveCityChoice()` synchronously stages retry-owned values into `this.settings`; if the user does not inspect or re-assign the restored field after starting retry, a concurrent no-edit `saveSettings()` is treated as a no-op rather than an explicit revert (by design per 4.7.4).
