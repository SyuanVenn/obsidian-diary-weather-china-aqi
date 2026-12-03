# P6.2 Attempt 2 / Targeted Rework Round 1 Report

- **Status**: `CANDIDATE_READY` *(local candidate ready for fresh independent QA; remote CI `G6` remains `NOT_EXECUTED`)*
- **Attempt / Rework**: `attempt 2` / `rework round 1 of max 2`
- **Base SHA (Attempt 1)**: `0ca03d442090f601199f121b03b396b3017b4583` (`P6.1 base`: `93d72232f961d9441c7ba59f50c548e0227625a3`)
- **Frozen Candidate SHA**: `81104dfa61706a0fd6bf639307d189547165fc1d` (`tree`: `7120e0b67dcd448e4c95edc101146e3ad32d965e`)
- **Branch / Worktree**: `audit/p6-2-r1` / `/tmp/diary-p62-r1`
- **Evidence Directory**: `/tmp/diary-p62-r1-evidence`

## 1. Per-Finding Before / After Summary

1. **`P62-QA-B1` (Critical) + `P62-QA-NB5` (`scripts/build-release.mjs`, `test/release-tooling.test.mjs`)**
   - **Before**: Unconditional `rmSync(outDir, { recursive: true, force: true })` wiped `repoDir`, `.git`, `src/`, ancestors, user files, and symlink targets (`7/7` destructive failures in probes `P1A`–`P1G`); CLI accepted `--out-dir ""` and `--out-dir --skip-tests`; `repoDir` did not assert canonical `git rev-parse --show-toplevel`.
   - **After**: Added `readCliOptionValue` (rejects empty/whitespace/flag-like/missing CLI values), `validateRepoDir` (asserts real non-symlink canonical directory equal to `git rev-parse --show-toplevel`), and `validateOutDirBeforeBuild` BEFORE any build or destructive operation (rejects empty/whitespace `outDir`, symlink paths/ancestors via `lstatSync`, `/`, `os.homedir()`, `repoDir`/ancestors, `.git`/gitdir, `.obsidian`/`node_modules`, tracked files/dirs, and non-empty non-release user directories). Staging now writes and validates in a fresh sibling temp directory (`stageAndVerifyReleaseDir`) and atomically swaps via `renameSync` with rollback on error, preserving prior validated outputs and sentinels (`P1A`–`P1H` all `PASS`).

2. **`P62-QA-B2` (High) (`scripts/build-release.mjs`, `scripts/verify-release.mjs`, `test/release-tooling.test.mjs`)**
   - **Before**: `--skip-workflows` wrote `{"command": "verifyRepoRelease + verifyWorkflowsInRepo", "exitCode": 0, "status": "PASS"}` into `provenance.json`; `--skip-tests` silently omitted `npm test`; `verifyReleaseDir` returned `ok: true`.
   - **After**: `buildCleanRelease` records `verifyRepoRelease` and `verifyWorkflowsInRepo` separately, emits `status: "SKIPPED", exitCode: null` for skipped steps, sets `verificationComplete: false` and explicit `skippedSteps` / `skips`, and `verifyReleaseDir` rejects incomplete/skipped provenance by default (`allowIncomplete: false`). Unused `--skip-workflows` CLI flag removed from `verify-release.mjs` (`P2C` `PASS`).

3. **`P62-QA-B3` (High) (`scripts/verify-release.mjs`, `test/release-tooling.test.mjs`)**
   - **Before**: `verifyReleaseDir` accepted duplicate `SHA256SUMS.txt` entries (`P3C`), `6/6` spoofed `provenance.json` mutations (`P3E`), and `4/4` malformed/mismatched staged assets with updated hashes (`P3F`).
   - **After**: `verifyReleaseDir` rejects duplicate `SHA256SUMS.txt` lines, enforces full `provenance.json` schema (`schemaVersion === 1`, `attestationType === "local-build-metadata-only"`, `cryptographicAttestation === false`, 40-hex `commitSha`/`treeSha`, `environment`, `lockfile`, `pluginMetadata`, required passing `commands`, exact 4 `artifacts` keys/bytes/hashes), validates staged `manifest.json`, canonical MIT `LICENSE` + author match, non-empty `styles.css`, and bundle purity (`P3A`–`P3F` all `PASS`).

4. **`P62-QA-B4` (Medium) (`scripts/verify-release.mjs`, `test/release-tooling.test.mjs`)**
   - **Before**: `verifyWorkflowSecurity` passed `on: [push, pull_request_target]` (`P4A`) and `${{ secrets['TOKEN'] }}` (`P4B`).
   - **After**: `extractTriggerNames` normalizes mapping/array/scalar `on` triggers, enforces CI trigger allowlist `[push, pull_request, workflow_dispatch]` and `release-build` `workflow_dispatch`-only, rejects `secrets.` / `secrets[...]` across YAML scalars, blocks untrusted `github.event.*`/`github.head_ref`/`inputs.*` interpolations in `run:` steps while preserving safe `env:` mappings, and blocks YAML merge keys (`<<`) / aliased permission escalations (`P4A`–`P4D` all `PASS`).

5. **Minor & Node 22 Findings (`NB1`–`NB4`, `package.json`, workflows, docs)**
   - **`NB1`**: Updated audit timestamps in `docs/ci.md` and `docs/release-checklist.md` to actual online audit `2026-12-03T04:18:46Z`.
   - **`NB2`**: Removed redundant `package-manager-cache: false` from `ci.yml` (`cache: "npm"`), and removed `cache: "npm"` from elevated `release-build.yml` (`package-manager-cache: false`).
   - **`NB3` & Unsigned Local Limit**: Documented static regex bundle check limits and unsigned local `provenance.json` authenticity limit in `docs/release-provenance.md`.
   - **`Node 22` (`v22.23.5` / `npm 10.9.9`)**: Verified with temporary official binary (`SHASUMS256.txt` verified, no system install). Caught and fixed `package.json` `"test"` script (`node --test ".test-dist/**/*.cjs"`) after `node --test .test-dist` failed on Node 22 (`MODULE_NOT_FOUND`); all `393` TS + `9` tooling tests now pass on both Node `v22.23.5` and Node `v26.13.1`.

## 2. Final Verification Summary (`81104dfa61706a0fd6bf639307d189547165fc1d`)

- `git diff --name-only 0ca03d442090f601199f121b03b396b3017b4583..81104dfa61706a0fd6bf639307d189547165fc1d`: 9 allowed files only; 0 protected paths changed; `git diff --check` exited `0`; clean workspace.
- `npm ci`, `npm run typecheck`, `npm test` (default TZ & `TZ=America/Los_Angeles` on Node `v26.13.1`, plus Node `v22.23.5`): `393/393` TS + `9/9` tooling tests `PASS` (`0` fail, `0` skipped).
- `npm run build` & clean-archive `build-release.mjs` (`--expected-sha 81104dfa61706a0fd6bf639307d189547165fc1d`) & `verify-release.mjs --release-dir`: `PASS`, `main.js` SHA-256 = `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (exact match with P6.1 baseline, `367137` bytes, `requires=["obsidian"]`).
- Original reviewer probe re-run (`run_probes_after.mjs`, import/output path adapted only): `TOTAL=22 PASS=22 FAIL=0` (vs pre-fix `10 PASS, 12 FAIL/FAIL_DESTRUCTIVE`).
- Online `npm audit --omit=dev --json` & `npm audit --json` (`2026-12-03T04:18:46Z`): exit `0`, `0` vulnerabilities across 0 runtime deps / 44 locked entries.
- Internal doc links (`13` docs, `72` links): `0` broken links.
- **Not Executed**: Remote GitHub Actions CI (`G6`) and Phase 7 / `G7` real-device / Vault / Sync / live Open-Meteo API tests remain `NOT_EXECUTED`.
