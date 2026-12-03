# P5.3 Targeted Rework 1 Report

- **Status**: `CANDIDATE_READY`
- **Branch**: `audit/p5-3-r1`
- **Candidate SHA**: `1503719cdca0d2d42608e3e2c616489eb4beeb00`
- **Base SHA**: `d19540f2a6e0219b5f6b3c4e1839dfef6cc98691`
- **Worktree**: `/tmp/diary-p53-r1`
- **Evidence Directory**: `/tmp/diary-p53-r1-evidence`

## 1. Per-Finding Resolution

| Finding | Severity | Status | Summary of Fix |
|---|---|---|---|
| `P53-B1` | high | `resolved` | `fillNote()` (`src/core/noteProcessor.ts`) now reads `app.metadataCache.getFileCache(file)?.frontmatter` once, passes that exact value to `batchGuard.validatePreRequest(rawFrontmatter)` and captures/validates `captured` fields via `batchGuard.validateFrontmatter(captured)` before any request; re-checks `batchGuard.validatePreRequest()` and `validateCityResolution()` after `await geocodeCity()` before `deps.cacheLocation()` (preventing stale cache mutation), again after `await resolveCityLocation()` before `fetchWeather`/`fetchAirQuality`, and independently before `fetchAirQuality()` when `fetchWeather()` ran. `batchRunner.ts` no longer returns `null` when `rowToken.isCancelled()` or `!lifecycle.isGenerationCurrent(plan.generation)`. |
| `P53-B2` | medium | `resolved` | `validateBatchCityResolution()` (`src/core/batchPlanner.ts`) now rejects `alias !== precondition.locationName` for all `cityStatus` values (`cached` and `requires-lookup`), stores a SHA-256 full city identity (`cityIdentityKey(record)` + `record.timezone`) per alias in `batchResolvedCities`, rejects subsequent conflicting identity or timezone without overwriting, remains idempotent for identical alias+identity+timezone, and keeps distinct aliases independent. `revalidateBatchRowPrecondition()` compares `batchResolvedCities` against the same full identity+timezone. |
| `P53-NB1` | low | `resolved` | `createBoundedValueSnapshot()` (`src/core/boundedSnapshot.ts`) now checks `charCount + str.length + 2 > maxChars` / `frame.key.length + 3` before `JSON.stringify()`, checks array char lower bound before frame expansion, uses bounded prefix enumeration (`for..in` + `hasOwn`) stopping at `maxNodes - nodesVisited` / `depth >= maxDepth` / char lower bound before `keys.sort()`, and clarifies UTF-16 code units vs byte counts in doc comments and `test/batch-resources.test.ts` (using actual `Buffer.byteLength(..., "utf8")` for `plan.rows` and `plan.summary`). |
| `P53-NB2` | low | `resolved` | `createBoundedFrontmatterSnapshot()` (`src/core/boundedSnapshot.ts`) wraps `isPlainObject(frontmatter)` in `try/catch`, failing closed without throwing on root Proxy `getPrototypeOf`/accessor traps. |
| `P53-NB3` | trivial | `resolved` | Removed trailing EOF blank line in `test/main-batch.test.ts`; `git diff --check 91db16189ac0ca4852619522a15c25f8da4433fd` exits `0`. |

## 2. Changed Files

- `docs/batch-fill.md`
- `src/core/batchPlanner.ts`
- `src/core/batchRunner.ts`
- `src/core/boundedSnapshot.ts`
- `src/core/noteProcessor.ts`
- `test/auto-fill-readiness.test.ts`
- `test/batch-planner.test.ts`
- `test/batch-resources.test.ts`
- `test/batch-runner.test.ts`
- `test/main-batch.test.ts`

## 3. Before vs After Verification

| Check | Before (Base / Regressions) | After (Candidate `1503719`) | Evidence |
|---|---:|---:|---|
| `npm ci --offline` | exit 0 | exit 0 | [npm-ci.txt](file:///tmp/diary-p53-r1-evidence/npm-ci.txt) |
| `npm run typecheck` | — | exit 0 | [typecheck.txt](file:///tmp/diary-p53-r1-evidence/typecheck.txt) |
| `npm test` (default TZ) | baseline 387/387 pass; with new regressions 387/390 pass (3 fail) | **390/390 pass** (0 fail, 0 skipped) | [tests-before.txt](file:///tmp/diary-p53-r1-evidence/tests-before.txt), [tests-regressions-before-fix.txt](file:///tmp/diary-p53-r1-evidence/tests-regressions-before-fix.txt), [tests.txt](file:///tmp/diary-p53-r1-evidence/tests.txt) |
| `TZ=America/Los_Angeles npm test` | — | **390/390 pass** (0 fail, 0 skipped) | [tests-la.txt](file:///tmp/diary-p53-r1-evidence/tests-la.txt) |
| `npm run build` | — | exit 0; `main.js` sha256 `72f64707d03e3a2daa55c5a4c373e140ec97fa5ebaca47beaff8243239f8945a` | [build.txt](file:///tmp/diary-p53-r1-evidence/build.txt), [main.js.sha256](file:///tmp/diary-p53-r1-evidence/main.js.sha256) |
| Bundle requires / Node scan / Runtime deps | — | Only `require("obsidian")`, 0 Node modules (grep exit 1), 0 runtime deps | [bundle-requires.txt](file:///tmp/diary-p53-r1-evidence/bundle-requires.txt), [bundle-node-scan.exit](file:///tmp/diary-p53-r1-evidence/bundle-node-scan.exit), [runtime-deps.txt](file:///tmp/diary-p53-r1-evidence/runtime-deps.txt) |
| `git diff --check 91db161..HEAD` | — | exit 0 | [diff-check.txt](file:///tmp/diary-p53-r1-evidence/diff-check.txt) |
| Independent `p53-independent-qa` (def / LA) | exit 1 (`QA-M3` fail: 2 calls) | **exit 0 (4/4 pass in def & LA)** (`PROBE_GAP_OBS calls=0`) | [p53-independent-qa-before.txt](file:///tmp/diary-p53-r1-evidence/p53-independent-qa-before.txt), [p53-independent-qa-after.txt](file:///tmp/diary-p53-r1-evidence/p53-independent-qa-after.txt) |
| Independent `p53-guard-probes` (def / LA) | exit 1 (`PROBE-G2`, `PROBE-G3` fail) | **exit 0 (4/4 pass in def & LA)** (`PROBE_G2 weather=0 air=0`) | [p53-guard-probes-before.txt](file:///tmp/diary-p53-r1-evidence/p53-guard-probes-before.txt), [p53-guard-probes-after.txt](file:///tmp/diary-p53-r1-evidence/p53-guard-probes-after.txt) |
| Independent `p53-resources-and-stress` (def / LA) | exit 0 (with `proxyUncaught=Error: proxy proto boom`) | **exit 0 (2/2 pass in def & LA)** (`proxyUncaught=none`, `long20MMs=0.04`) | [p53-resources-and-stress-before.txt](file:///tmp/diary-p53-r1-evidence/p53-resources-and-stress-before.txt), [p53-resources-and-stress-after.txt](file:///tmp/diary-p53-r1-evidence/p53-resources-and-stress-after.txt) |
| Prior suites (`g4`, `p51`, `p52-adapted`, `p52-edge-adapted`) | — | **All exit 0 in both def & LA TZ** (8/8, 8/8, 6/6, 4/4) | [prior-repro](file:///tmp/diary-p53-r1-evidence/prior-repro) |

## 4. Limits & Rollback

- **Limits**: Offline synthetic verification only (`SyntheticVault`, `FakeClock`, `TestRequests`, `test/stubs/obsidian.ts`). Real Obsidian desktop/mobile UI, real Vault I/O, Obsidian Sync, and live Open-Meteo APIs were not executed. Mid-batch cancellation preserves already-committed transactions without rollback.
- **Rollback**: `git reset --hard d19540f2a6e0219b5f6b3c4e1839dfef6cc98691` on branch `audit/p5-3-r1`.
