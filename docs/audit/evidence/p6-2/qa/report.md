# P6.2 Independent QA & Reviewer Report (Attempt 1)

- **Task / Attempt**: `P6.2` / `attempt 1`
- **Role**: Independent QA + Reviewer
- **Base SHA**: `93d72232f961d9441c7ba59f50c548e0227625a3`
- **Reviewed Candidate SHA**: `0ca03d442090f601199f121b03b396b3017b4583` (`tree`: `603a10f9086c7e315906f9f651cc1ab1765b8ea0`)
- **Workspace (Read-only)**: `/tmp/diary-p62-qa`
- **Evidence Directory**: `/tmp/diary-p62-qa-evidence`
- **Technical Verdict**: `FAIL`
- **Overall Verdict**: `FAIL` *(separate from `G6` remote CI `NOT_EXECUTED` gap)*

---

## 1. Executive Summary

Independent inspection and execution against candidate `0ca03d442090f601199f121b03b396b3017b4583` verified that:
- Only the 11 allowed paths were changed vs `93d72232f961d9441c7ba59f50c548e0227625a3`, with 0 protected-path edits (`src/`, `test/unit/`, `test/integration/`, `manifest.json`, `versions.json`, `LICENSE`, `package-lock.json`, `styles.css`, `esbuild.config.mjs`, `docs/audit/` untouched).
- All 4 third-party GitHub Action SHAs in `.github/workflows/ci.yml` and `.github/workflows/release-build.yml` resolve identically to official upstream tags (`v7.0.1`, `v7.2.0`, `v7.0.2`, `v4.2.2`), all workflow inputs exist in their `action.yml` metadata (`runs.using: node24`), `ci.yml` enforces `contents: read` with no `pull_request_target` or secrets, and `release-build.yml` is `workflow_dispatch`-only with `contents: read`, `id-token: write`, and `attestations: write` solely for `actions/attest` (no `contents: write`, no auto tag/release/push).
- `npm ci`, `npm run typecheck`, `npm test` (default & `TZ=America/Los_Angeles`, `393` TS + `5` tooling tests), `npm run build` (`main.js` SHA-256 `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`), `npm run verify:release`, clean-archive `build-release.mjs` into `/tmp/diary-p62-qa-evidence/clean-release`, online `npm audit --omit=dev --json` and `npm audit --json` (`0` vulnerabilities at `2026-12-03T04:03:35Z` UTC), and `63` internal doc links all passed.

**However**, independent adversarial probing ([run_probes.mjs](file:///tmp/diary-p62-qa-evidence/adversarial/run_probes.mjs), [probe_results.json](file:///tmp/diary-p62-qa-evidence/adversarial/probe_results.json)) exposed **4 concrete blocking code defects** (`P62-QA-B1`..`P62-QA-B4`) in `scripts/build-release.mjs` and `scripts/verify-release.mjs`. Because these are reproducible local implementation defects, the candidate receives **`FAIL`** (independent of the `G6` remote CI authorization gap).

---

## 2. Blocking Findings

| ID | Severity | Owned Paths | Summary |
| --- | --- | --- | --- |
| `P62-QA-B1` | `critical` | `scripts/build-release.mjs`, `test/release-tooling.test.mjs` | **Unguarded `rmSync(outDir, { recursive: true, force: true })` destroys unsafe output targets** |
| `P62-QA-B2` | `high` | `scripts/build-release.mjs`, `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **Untruthful provenance under `--skip-workflows` and silent omissions under `--skip-tests`** |
| `P62-QA-B3` | `high` | `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **`verifyReleaseDir` accepts duplicate checksum lines, spoofed `provenance.json`, and tampered staged assets** |
| `P62-QA-B4` | `medium` | `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **`verifyWorkflowSecurity` bypassed by YAML array `on: [push, pull_request_target]` and `secrets['TOKEN']`** |

### Details & Reproductions (Disposable Temp Fixtures Only)

1. **`P62-QA-B1` (Critical) — Destructive `outDir` without path safety guards**
   - **Source**: [scripts/build-release.mjs](file:///tmp/diary-p62-qa/scripts/build-release.mjs#L94-L96), [L187-L188](file:///tmp/diary-p62-qa/scripts/build-release.mjs#L187-L188), [L278-L293](file:///tmp/diary-p62-qa/scripts/build-release.mjs#L278-L293)
   - **Observed in Probes `P1A`–`P1G`**:
     - `P1A` (`outDir: repoDir`): wiped `.git/` and `src/`.
     - `P1B` (`CLI --out-dir ""` with `cwd=repoDir`): `"" ?? ...` stayed `""`, `resolve("")` resolved to `cwd`, and wiped `.git/` and `src/`.
     - `P1C` (`outDir: parentOfRepo`): wiped the parent directory, sibling `user-sentinel.txt`, and `repoDir` itself.
     - `P1D` (`outDir: repoDir/.git`): destroyed `.git/HEAD` and repo history.
     - `P1E` (`outDir: repoDir/src`): deleted tracked `src/main.ts`.
     - `P1F` (`outDir: preexistingUserDir`): wiped arbitrary preexisting user files (`2026-12-03.md`).
     - `P1G` (`outDir: symlink` and `join(symlink, "nested")`): replaced the symlink directly, and via `symlink/nested` wiped `realTarget/nested/sentinel-nested.txt`.
   - **Expected**: Reject empty/flag-like `--out-dir`, `repoDir`, ancestors of `repoDir`, `/`, `os.homedir()`, `.git` (or paths inside `.git`), tracked repo subdirectories, symlinks and paths traversing symlinks (`lstatSync` + `realpathSync`), and non-empty directories containing non-release user files; stage and verify in an isolated temp directory before replacing a valid prior release directory.

2. **`P62-QA-B2` (High) — Untruthful `--skip-workflows` / `--skip-tests` provenance**
   - **Source**: [scripts/build-release.mjs](file:///tmp/diary-p62-qa/scripts/build-release.mjs#L155-L185), [L212-L260](file:///tmp/diary-p62-qa/scripts/build-release.mjs#L212-L260); [scripts/verify-release.mjs](file:///tmp/diary-p62-qa/scripts/verify-release.mjs#L499-L535)
   - **Observed in Probe `P2C`**: Passing `{ skipTests: true, skipWorkflows: true }` wrote `{"command": "verifyRepoRelease + verifyWorkflowsInRepo", "exitCode": 0, "status": "PASS"}` into `provenance.json` despite skipping `verifyWorkflowsInRepo`, silently omitted `npm test` with no explicit skip/unverified marker, and passed `verifyReleaseDir`.
   - **Expected**: Record `verifyRepoRelease` and `verifyWorkflowsInRepo` separately with `status: "SKIPPED", exitCode: null` when skipped, record explicit `skippedTests`/`skippedWorkflows` (or `verificationComplete: false`) in `provenance.json`, and have `verifyReleaseDir` reject incomplete/skipped provenance for release verification.

3. **`P62-QA-B3` (High) — `verifyReleaseDir` spoofing, duplicate checksums, and staged asset tampering bypasses**
   - **Source**: [scripts/verify-release.mjs](file:///tmp/diary-p62-qa/scripts/verify-release.mjs#L465-L545)
   - **Observed in Probes `P3C`, `P3E`, `P3F`**:
     - `P3C`: Accepted duplicate lines for the same file in `SHA256SUMS.txt`.
     - `P3E`: Accepted `6/6` spoofed `provenance.json` edits (invalid `source.treeSha`, `attestationType: "sigstore-verified"`, mismatched `pluginMetadata.version: "9.9.9"`, deleted `environment`, failing `commands` entry `exitCode: 1`, extra `artifacts["secret.key"]`).
     - `P3F`: Accepted `4/4` tampered staged assets with recomputed hashes (malformed `{broken json` in `manifest.json`, mismatched `manifest.json` `id`/`version` vs `provenance.json`, empty `styles.css`, non-MIT `LICENSE`).
   - **Expected**: Reject duplicate `SHA256SUMS.txt` entries, validate full `provenance.json` schema and command pass status, validate staged `manifest.json`/`LICENSE`/non-empty `styles.css`, and cross-check staged `manifest.json` & `LICENSE` against `provenance.json.pluginMetadata`.

4. **`P62-QA-B4` (Medium) — `verifyWorkflowSecurity` YAML array trigger and bracket secret bypasses**
   - **Source**: [scripts/verify-release.mjs](file:///tmp/diary-p62-qa/scripts/verify-release.mjs#L312-L345), [L395-L400](file:///tmp/diary-p62-qa/scripts/verify-release.mjs#L395-L400)
   - **Observed in Probes `P4A`, `P4B`**: `verifyWorkflowSecurity` returned `ok: true` for `on: [push, pull_request_target]` in `ci` mode and for `${{ secrets['TOKEN'] }}`.
   - **Expected**: Normalize/check `on` across array, scalar string, and mapping forms, and detect bracketed `secrets[...]` and untrusted GitHub expression interpolations (`github.event.*`, `github.head_ref`) in `run:` steps.

---

## 3. Non-Blocking Findings

- **`P62-QA-NB1` (Info)**: [docs/ci.md](file:///tmp/diary-p62-qa/docs/ci.md#L38-L42) and [docs/release-checklist.md](file:///tmp/diary-p62-qa/docs/release-checklist.md#L44) cite `2026-12-03T03:46:18Z` (worker initial audit) rather than `2026-12-03T03:56:18Z` (worker post-commit audit).
- **`P62-QA-NB2` (Info)**: [ci.yml](file:///tmp/diary-p62-qa/.github/workflows/ci.yml#L29-L30) and [release-build.yml](file:///tmp/diary-p62-qa/.github/workflows/release-build.yml#L33-L34) both specify `cache: "npm"` and `package-manager-cache: false`; `package-manager-cache: false` is a no-op when `cache` is explicitly set.
- **`P62-QA-NB3` (Info)**: `verifyBundleContent` regex checks have zero false positives on `main.js` and catch direct patterns, but do not prove absence of arbitrary obfuscated/computed code (documented limitation).
- **`P62-QA-NB4` (Info)**: Local Node `22` execution is `NOT_VERIFIED` (`npm exec --package=node@22` resolved `/usr/bin/node` `v26.13.1`; system installation prohibited). Static API review is compatible with Node 22; pinned actions use `node24` (GitHub-hosted runner `>= v2.327.1`).
- **`P62-QA-NB5` (Info)**: `parseCliArgs` does not reject flag-like values (e.g. `--out-dir --skip-tests`) and `buildCleanRelease` does not assert `git rev-parse --show-toplevel` equals `realpathSync(repoDir)`.

---

## 4. Independent Checks Summary

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| `git status` / `diff --stat` / `diff --check` | `0` | Clean tree at `0ca03d44`, 11 allowed paths, 0 protected edits | [git-diff-stat.txt](file:///tmp/diary-p62-qa-evidence/checks/git-diff-stat.txt) |
| Official GitHub Action SHAs & `action.yml` | `0` | All 4 SHAs/tags & inputs verified (`2026-12-03T04:01:47Z`) | [action_tags_ls_remote.txt](file:///tmp/diary-p62-qa-evidence/sources/action_tags_ls_remote.txt), [fetch_summary.json](file:///tmp/diary-p62-qa-evidence/sources/fetch_summary.json) |
| `npm ci` | `0` | Clean install in sandbox | [npm-ci.txt](file:///tmp/diary-p62-qa-evidence/checks/npm-ci.txt) |
| `npm run typecheck` | `0` | `tsc -noEmit -skipLibCheck` passed | [typecheck.txt](file:///tmp/diary-p62-qa-evidence/checks/typecheck.txt) |
| `npm test` (default & `TZ=America/Los_Angeles`) | `0` | `393` TS + `5` tooling tests passed in both TZs | [test-default.txt](file:///tmp/diary-p62-qa-evidence/checks/test-default.txt), [test-la.txt](file:///tmp/diary-p62-qa-evidence/checks/test-la.txt) |
| `npm run build` & `sha256sum main.js` | `0` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | [main.js.sha256](file:///tmp/diary-p62-qa-evidence/checks/main.js.sha256) |
| `npm run verify:release` | `0` | Repo metadata, bundle purity, workflows passed | [verify-release.txt](file:///tmp/diary-p62-qa-evidence/checks/verify-release.txt) |
| Clean archive `build-release.mjs` + `verify-release.mjs --release-dir` | `0` | Built into QA evidence dir; matched baseline `main.js` hash | [build-clean-release.txt](file:///tmp/diary-p62-qa-evidence/checks/build-clean-release.txt), [verify-release-dir.json](file:///tmp/diary-p62-qa-evidence/checks/verify-release-dir.json) |
| Online `npm audit --omit=dev --json` & `npm audit --json` | `0` | `0` vulns (`2026-12-03T04:03:35Z` UTC, 0 prod deps / 44 total) | [npm-audit-prod.json](file:///tmp/diary-p62-qa-evidence/audit/npm-audit-prod.json), [npm-audit-all.json](file:///tmp/diary-p62-qa-evidence/audit/npm-audit-all.json) |
| Doc link & sensitive-string scan | `0` | `12` docs, `63` internal links, `0` broken, `0` leaks | [doc-links.json](file:///tmp/diary-p62-qa-evidence/checks/doc-links.json) |
| Independent adversarial probes | `0` | `10` PASS, `12` FAIL/FAIL_DESTRUCTIVE (`P62-QA-B1`..`B4`) | [probes.log](file:///tmp/diary-p62-qa-evidence/adversarial/probes.log), [probe_results.json](file:///tmp/diary-p62-qa-evidence/adversarial/probe_results.json) |
| Local Node 22 runtime | `null` | `NOT_VERIFIED` (host only has `v26.13.1`) | — |
| Remote GitHub Actions CI (`G6`) & `actions/attest` | `null` | `NOT_EXECUTED` (no push/dispatch authorized) | — |
| Real devices / Vault / Sync / live API (`G7`) | `null` | `NOT_EXECUTED` (Phase 7 / G7 scope) | — |

---

## 5. Next Steps (Root Ownership)

1. Commission targeted rework (max 2 rounds) on `scripts/build-release.mjs`, `scripts/verify-release.mjs`, and `test/release-tooling.test.mjs` to close `P62-QA-B1`–`P62-QA-B4`.
2. Run fresh independent QA on the reworked candidate before safe integration.
3. Preserve `G6` remote CI gate (`ci.yml` + `release-build.yml` actual run URL / SHA / status) and `Phase 7 / G7` real-device sign-offs before `READY_FOR_RELEASE`.
