# G4 / Independent Phase 4 Gate Report (Attempt 1)

- **Verdict**: **PASS**
- **Reviewed SHA**: `1e4b5ca972df19694859a79fc935b3bce751b863`
- **Phase 4 Baseline SHA** (G3 + REPAIR-004): `7720b60350d37ffc9618790e630b3151fe87fb03`
- **Worktree**: `/tmp/diary-g4-qa` (detached HEAD, clean, zero tracked edits)
- **Evidence Directory**: `/tmp/diary-g4-evidence`
- **Role**: Independent G4 QA / Reviewer (no tracked source, test, docs, STATE, QUEUE, commit, or dispatch edits; offline synthetic fixtures only).

---

## 1. Diff Scope, Build, Bundle & Regression Checks

| Check | Exit | Result | Evidence |
|---|---:|---|---|
| `git rev-parse HEAD && git status --short --branch` | 0 | Clean detached HEAD at `1e4b5ca972df19694859a79fc935b3bce751b863` | [repo-state.txt](file:///tmp/diary-g4-evidence/repo-state.txt) |
| Diff scope (`7720b60..HEAD` non-audit) | 0 | 24 files (`PRD.md`, `README.md`, `docs/provenance.md`, `src/...`, `test/...`); 0 forbidden paths (`aqi.ts`, `requestQueue.ts`, `package*.json`, `manifest.json`, `versions.json`, `scripts/` untouched); 0 non-audit diff vs `a91af30`; 0 non-audit whitespace errors | [diff-scope.txt](file:///tmp/diary-g4-evidence/diff-scope.txt), [forbidden-paths.txt](file:///tmp/diary-g4-evidence/forbidden-paths.txt), [diff-a91af30-non-audit.txt](file:///tmp/diary-g4-evidence/diff-a91af30-non-audit.txt), [diff-check-non-audit.txt](file:///tmp/diary-g4-evidence/diff-check-non-audit.txt) |
| `npm ci` | 0 | Clean install of 19 dev packages | [npm-ci.txt](file:///tmp/diary-g4-evidence/npm-ci.txt) |
| `npm run typecheck` | 0 | PASS | [typecheck.txt](file:///tmp/diary-g4-evidence/typecheck.txt) |
| `npm test` | 0 | **316/316 pass** (0 fail, 0 skipped) | [tests.txt](file:///tmp/diary-g4-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | 0 | **316/316 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-g4-evidence/tests-la.txt) |
| `npm run build` | 0 | PASS (`tsc -noEmit` + production `main.js`) | [build.txt](file:///tmp/diary-g4-evidence/build.txt) |
| `sha256sum main.js` | 0 | `a97d441bc6f568a569ff317b6aa6edc3a23c148ec2df5bbc432a70c793381997` | [main.js.sha256](file:///tmp/diary-g4-evidence/main.js.sha256) |
| Bundle import & runtime dep scans | 0 / 1 | Only `require("obsidian")`; zero `node:crypto`/`crypto`/Node API imports; `npm ls --omit=dev --depth=0` empty | [bundle-requires.txt](file:///tmp/diary-g4-evidence/bundle-requires.txt), [bundle-node-scan.txt](file:///tmp/diary-g4-evidence/bundle-node-scan.txt), [node-crypto-check.txt](file:///tmp/diary-g4-evidence/node-crypto-check.txt), [runtime-deps.txt](file:///tmp/diary-g4-evidence/runtime-deps.txt) |
| Baseline / G02 / G3 / REPAIR-003 / REPAIR-004 regressions | 0 | **191/191 pass** across 12 suites (`baseline`, `aqi-standards`, `write-safety`, `main-lock`, `main-settings`, `city-cache`, `request-queue`, `open-meteo`, `open-meteo-requests`, `settings-validation`, `settings-rollback-race`, `settings-version-race`) | [regressions.txt](file:///tmp/diary-g4-evidence/regressions.txt), [baseline-test-diff.txt](file:///tmp/diary-g4-evidence/baseline-test-diff.txt) |

---

## 2. Prior Independent QA Suites & Fixture Adjudication

All prior P4.2 and P4.3 independent suites were copied to `/tmp/diary-g4-evidence/prior-independent/` with only workspace import paths adapted to `/tmp/diary-g4-qa`, and executed in both default TZ and `TZ=America/Los_Angeles`:

| Suite | Default TZ (Exit) | LA TZ (Exit) | Result & Adjudication |
|---|---:|---:|---|
| P4.2 `acceptance` | 0 | 0 | **13/13 PASS** — [acceptance.txt](file:///tmp/diary-g4-evidence/prior-independent/acceptance.txt) |
| P4.2 `adversarial` | 0 | 0 | **7/7 PASS** — [adversarial.txt](file:///tmp/diary-g4-evidence/prior-independent/adversarial.txt) |
| P4.2 `rework-verification` (unmodified) | 1 | 1 | 17/18 pass; 1 expected pre-NB1 failure (`matchedAgainst.identity` mismatch) — [rework-verification.txt](file:///tmp/diary-g4-evidence/prior-independent/rework-verification.txt) |
| P4.2 `rework-verification-nb1-fixed` | 0 | 0 | **18/18 PASS** — [rework-verification-nb1-fixed.txt](file:///tmp/diary-g4-evidence/prior-independent/rework-verification-nb1-fixed.txt) |
| NB1 `semantic-coherence-probe` | 0 | 0 | **1/1 PASS** — [semantic-coherence-probe.txt](file:///tmp/diary-g4-evidence/prior-independent/semantic-coherence-probe.txt) |
| P4.3 `p43-independent` (unmodified) | 1 | 1 | 18/19 pass; 1 expected failure on `2b` (`'日期' !== 'D2'`) per approved 4.7.4(e)/T2 baseline restoration while `pendingRetryPatch` retains `D2` — [p43-independent.txt](file:///tmp/diary-g4-evidence/prior-independent/p43-independent.txt) |
| P4.3 `p43-independent-corrected` | 0 | 0 | **19/19 PASS** — [p43-independent-corrected.txt](file:///tmp/diary-g4-evidence/prior-independent/p43-independent-corrected.txt) |
| P4.3 `p43-qa2-adversarial` (unmodified) | 1 | 1 | 8/9 pass (`QA2-9` PASS); only `QA2-2` Case B differs because `s2` synchronously stages retry into `live` so calling `saveSettings()` without reassigning `dateKey` is a no-op save — [p43-qa2-adversarial.txt](file:///tmp/diary-g4-evidence/prior-independent/p43-qa2-adversarial.txt) |
| P4.3 `p43-qa2-adversarial-caseb-explicit` | 0 | 0 | **9/9 PASS** — [p43-qa2-adversarial-caseb-explicit.txt](file:///tmp/diary-g4-evidence/prior-independent/p43-qa2-adversarial-caseb-explicit.txt) |
| P4.3 `p43-qa3-adversarial` | 0 | 0 | **5/5 PASS** — [p43-qa3-adversarial.txt](file:///tmp/diary-g4-evidence/prior-independent/p43-qa3-adversarial.txt) |

---

## 3. New G4 Independent End-to-End Suite & Diagnosis

A new independent E2E suite ([g4-e2e.test.ts](file:///tmp/diary-g4-evidence/independent/g4-e2e.test.ts)) was developed to exercise real registered `addCommand` callbacks, `ProvenancePreviewModal` DOM controls, multi-day local-timezone timelines, upgrade/cancel/failure/retry/reload/rollback interactions, and leak checks:

1. **Async drain confirmation**: Unmodified [g4-e2e.test.ts](file:///tmp/diary-g4-evidence/independent/g4-e2e.test.ts) failed 5/7 ([root-g4-e2e.txt](file:///tmp/diary-g4-evidence/independent/root-g4-e2e.txt)) because fire-and-forget `checkCallback` executions await native `crypto.subtle.digest()`, which resolves on libuv/macrotask turns rather than pure `Promise.resolve()` microtasks. Yielding across `setImmediate` + `setTimeout(15)` in [g4-e2e-root-yield.test.ts](file:///tmp/diary-g4-evidence/independent/g4-e2e-root-yield.test.ts) moved the suite to 6/7 ([root-g4-yield.txt](file:///tmp/diary-g4-evidence/independent/root-g4-yield.txt)).
2. **Per-field removal contract confirmation (`G4-E2E-3`)**: In `G4-E2E-3`, `天气` had a leading whitespace edit (`" 晴（1~14℃）"`) while `AQI` (`"50（优）"`) remained untouched and plugin-owned. Per `previewProvenanceRemoval` (`src/core/provenanceActions.ts:1143-1163`), `weather` is excluded from removal candidates (`ownershipOf` returns `user` / `value-mismatch`), while `aqi` remains selectable, so `runRemovalPreview` returns `"previewed"` rather than whole-note `"skipped"`.
3. **Corrected E2E verification + `G4-E2E-8`**: [g4-e2e-corrected.test.ts](file:///tmp/diary-g4-evidence/independent/g4-e2e-corrected.test.ts) (exact diff preserved in [g4-e2e-corrected.diff](file:///tmp/diary-g4-evidence/independent/g4-e2e-corrected.diff)) explicitly proves:
   - `previewProvenanceRemoval` exposes ONLY `["aqi"]` (never edited `weather`);
   - Calling `removeProvenanceFields` with `{ weather: true }` fails closed with `"conflict"` and leaves `天气: " 晴（1~14℃）"` and its provenance untouched;
   - Confirming `{ aqi: true }` removes only `aqi` provenance while leaving `天气` user value, `weather` provenance, and `AQI` value intact; once `aqi` provenance is removed, `runRemovalPreview` returns `"skipped"`;
   - `G4-E2E-1..8` pass **8/8** in both default TZ ([g4-e2e-corrected.txt](file:///tmp/diary-g4-evidence/independent/g4-e2e-corrected.txt), exit 0) and `TZ=America/Los_Angeles` ([g4-e2e-corrected-la.txt](file:///tmp/diary-g4-evidence/independent/g4-e2e-corrected-la.txt), exit 0).

---

## 4. Phase 4 Obligations & Documentation Review

- **Provenance & Lifecycle (`src/core/provenance.ts`, `src/core/provenanceHash.ts`, `src/core/noteProcessor.ts`, `src/api/openMeteo.ts`)**: Per-field `value`/`valueSha256`, `date`, `location` (`identity = SHA-256(canonical(cityIdentityKey + timezone))`, no plaintext coords), `source` (`endpoint`, `dataset`, `model: null`, `sampleType`, `measurement: "model"`), `standard` (`HJ 633-2012`/`HJ 633-2026` or `null` for weather), `fetchedAt`, `state` (`forecast`/`provisional`/`historical-model`), `coverage`, `templateSha256`, `provenanceOrigin` (`observed`/`adopted-match`). `sha256HexPure` matches WebCrypto (`abc` vector verified).
- **Defaults & Legacy Protection (`src/settings.ts`, `src/core/settingsValidation.ts`)**: `provenanceEnabled`, `autoUpdateWeatherArchive`, `autoUpdateAqiArchive` all default `false`; AQI auto-update toggle is disabled in `DiaryWeatherSettingTab` (`src/settings.ts:228-236`) and has no execution path; legacy notes are never altered or inferred.
- **Explicit Actions & Concurrency (`src/core/provenanceActions.ts`, `src/ui/provenancePreviewModal.ts`, `src/main.ts`)**: Single-file adoption, 1-layer rollback (with `rollbackSuppressedAt`), and provenance removal (preserving field values and unknown keys) operate through registered commands + `ProvenancePreviewModal` preview/cancel/confirm, per-file `processing` lock, and `processFrontMatter` snapshot revalidation.
- **Config Schema & D9 (`src/core/settingsMigration.ts`, `src/main.ts`)**: `settingsSchemaVersion` (`0 -> 1`) is independent of `cityCacheVersion`, idempotent on reload, preserves unknown and `__proto__` own keys via `Object.defineProperty` + deep cloning, implements 4.7.4 serialized queue/barrier/retry/revert semantics, fails closed on future/invalid schema versions, and preserves D9 session-scoped city-cache rollback/reload behavior without durable rollback markers.
- **Documentation (`docs/provenance.md`, `README.md`, `PRD.md`)**: Accurately reflects CAMS instantaneous model estimates (non-official monitoring station AQI), weather `T-6` policy, defaults OFF, `adopted-match` original UNKNOWN semantics, D9 reload boundary, and unverified real-device/live-API/Sync limits.

---

## 5. Findings & Limits

- **Blocking findings**: None.
- **Non-blocking findings**: None.
- **Limits (unexecuted)**:
  - Real Obsidian desktop/mobile UI, property panel rendering, and real Vault file I/O were not executed (`DiaryWeatherSettingTab` UI wiring was verified by source inspection).
  - Live Open-Meteo weather, archive, air-quality, and geocoding APIs were not called; all network responses are synthetic.
  - Obsidian Sync conflict merging, byte-level YAML formatting preservation, and real `processFrontMatter` atomicity were not executed.
  - AQI archive availability/finalization policy remains unverified and disabled.
  - `npm audit` and remote CI workflows were not executed.
