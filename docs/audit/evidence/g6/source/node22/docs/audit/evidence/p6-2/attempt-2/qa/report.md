# P6.2 Fresh Independent Re-Review Report (Attempt 2 / Rework 1 of Max 2)

- **Task / Attempt / Rework**: `P6.2` / `attempt 2` / `rework round 1 of max 2` *(1 final rework round remains)*
- **Role**: Fresh Independent QA + Reviewer
- **Phase Base SHA**: `93d72232f961d9441c7ba59f50c548e0227625a3`
- **Rework Base SHA (Attempt 1)**: `0ca03d442090f601199f121b03b396b3017b4583`
- **Reviewed Candidate SHA**: `81104dfa61706a0fd6bf639307d189547165fc1d` (`tree`: `7120e0b67dcd448e4c95edc101146e3ad32d965e`)
- **Workspace (Read-only)**: `/tmp/diary-p62-qa2`
- **Evidence Directory**: `/tmp/diary-p62-qa2-evidence`
- **Technical Verdict**: `FAIL`
- **Overall Verdict**: `FAIL` *(separate from `G6` remote CI `NOT_EXECUTED` gap)*

---

## 1. Executive Summary

Independent verification on candidate `81104dfa61706a0fd6bf639307d189547165fc1d` confirmed substantial progress over Attempt 1:
- **Changed Scope**: Only the 9 allowed rework paths changed vs `0ca03d44` (11 vs `93d72232`); 0 protected paths modified (`src/`, `test/unit/`, `test/integration/`, `manifest.json`, `versions.json`, `LICENSE`, `package-lock.json`, `styles.css`, `esbuild.config.mjs`, `docs/audit/` untouched); `git diff --check` exited `0`; clean workspace.
- **Node 26 & Node 22 Parity**: `npm ci`, `npm run typecheck`, `npm test` (default & `TZ=America/Los_Angeles`, `393/393` TS + `9/9` tooling tests), `npm run build` (`main.js` SHA-256 `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`), `npm run verify:release`, and clean-archive `build-release.mjs` + `verify-release.mjs --release-dir` all passed on **both** Node `v26.13.1` / npm `12.2.3` and official SHA-256-verified Node `v22.23.5` / npm `10.9.9` (with child `node` `v22.23.5` confirmed).
- **Online Audit & Docs**: Online `npm audit --omit=dev --json` and `npm audit --json` (`2026-12-03T04:33:14Z`) exited `0` with `0` vulnerabilities across 0 runtime deps / 44 total locked entries. Doc-link scan (`13` product/release docs, `72` internal links) found `0` broken links and `0` sensitive path/token hits.
- **Original 22 Semantic Probes**: All `22/22` adapted original probes (`P1A`–`P5`, path-only diff in [orig_probes.diff](file:///tmp/diary-p62-qa2-evidence/adversarial/orig_probes.diff)) passed (`22 PASS, 0 FAIL`) in [orig_probe_results.json](file:///tmp/diary-p62-qa2-evidence/adversarial/orig_probe_results.json).

**However**, new independent adversarial boundary probes ([run_new_probes.mjs](file:///tmp/diary-p62-qa2-evidence/adversarial/run_new_probes.mjs), [new_probe_results.json](file:///tmp/diary-p62-qa2-evidence/adversarial/new_probe_results.json)) exposed **4 concrete new blocking defects** (`P62-QA2-F1`..`P62-QA2-F4`) on changed B1–B4 boundaries. Therefore, the candidate receives **`FAIL`** (1 final rework round remains before integration).

---

## 2. Per-Finding Closure Matrix (Attempt 1 -> Attempt 2)

| Prior Item | Original Probes | New Boundary Probes | Status |
| --- | --- | --- | --- |
| `P62-QA-B1` (outDir guard & staging) | `8/8 PASS` (`P1A`–`P1H`) | `3/4 PASS` (`N1A`–`N1C` PASS; `N1D-TOCTOU-OUTDIR-RACE` **FAIL**) | Reopened/New edge defect `P62-QA2-F3` |
| `P62-QA-B2` (skip provenance truthfulness) | `1/1 PASS` (`P2C`) | `N2A` PASS; `N2B` **FAIL** (contradictory skips/forged commands) | New boundary defect `P62-QA2-F2` |
| `P62-QA-B3` (releaseDir schema & assets) | `6/6 PASS` (`P3A`–`P3F`) | `N3B` PASS; `N3A-NULL-JSON-BYPASS` **FAIL**; `N2B` **FAIL** | New boundary defects `P62-QA2-F1`, `P62-QA2-F2` |
| `P62-QA-B4` (workflow security) | `4/4 PASS` (`P4A`–`P4D`) | `18/19` subcases PASS; `ci-tojson-secrets` **FAIL** | New boundary defect `P62-QA2-F4` |
| `Node 22` runtime & test glob | — | `PASS` on Node `v22.23.5` / npm `10.9.9` (`393` TS + `9` tooling) | **Closed** |
| `P62-QA-NB1`..`NB3`, `NB5` | — | Timestamps, cache flags, regex/unsigned limits, CLI/toplevel guards | **Closed** |

---

## 3. New Blocking Findings (Disposable Temp Fixtures Only)

| ID | Kind | Severity | Owned Paths | Summary |
| --- | --- | --- | --- | --- |
| `P62-QA2-F1` | `new` | `high` | `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **JSON `null` bypasses `verifyReleaseDir` and `verifyRepoRelease`** |
| `P62-QA2-F2` | `new` | `high` | `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **Forged unknown commands, conflicting duplicates, and contradictory `allowIncomplete` skips accepted** |
| `P62-QA2-F3` | `new` | `medium` | `scripts/build-release.mjs`, `test/release-tooling.test.mjs` | **`stageAndVerifyReleaseDir` skips `outDir` revalidation before backup+delete (TOCTOU race)** |
| `P62-QA2-F4` | `new` | `medium` | `scripts/verify-release.mjs`, `test/release-tooling.test.mjs` | **`verifyWorkflowSecurity` misses `${{ toJSON(secrets) }}` / `${{ secrets }}`** |

### Details & Reproductions

1. **`P62-QA2-F1` (High, New) — JSON `null` bypasses schema and metadata validation**
   - **Source**: [scripts/verify-release.mjs](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L40-L51), [L198-L264](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L198-L264), [L879-L899](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L879-L899)
   - **Repro (`N3A-NULL-JSON-BYPASS`)**: Replace `provenance.json` with literal `null`, or replace staged `manifest.json` with `null` (updating hashes), or replace repo `manifest.json` / `package.json` with `null`.
   - **Actual**: `readJson()` returns `null` without pushing an error when `JSON.parse` parses literal `null`; callers guard with `if (prov !== null)`, `if (stagedManifest)`, `if (manifest)`, `if (pkg)` and silently skip all schema, metadata, and cross-check validation, returning `ok: true`.
   - **Expected**: Distinguish parse errors from parsed values and reject `null` (or any non-plain-object) for `provenance.json`, `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.

2. **`P62-QA2-F2` (High, New) — Forged unknown commands, conflicting duplicates, and contradictory `allowIncomplete` skips**
   - **Source**: [scripts/verify-release.mjs](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L653-L752)
   - **Repro (`N2B-COMMANDS-AND-PARTIAL-CONSISTENCY`)**: Supply `provenance.json` with: (a) extra `{ command: "forged-unknown-check", exitCode: 0, durationMs: 1, status: "PASS" }`; (b) both `"npm ci"` PASS and `"npm ci --offline"` PASS; (c) under `allowIncomplete: true`, `"verifyRepoRelease + verifyWorkflowsInRepo"` PASS alongside `"verifyWorkflowsInRepo"` SKIPPED; or (d) under `allowIncomplete: true`, `verificationComplete: false, skippedSteps: ["npm test"], skips: { tests: true }` while `npm test` command entry claims `status: "PASS", exitCode: 0`.
   - **Actual**: `verifyReleaseDir` returned `ok: true` for all `4/4` cases.
   - **Expected**: Allowlist only recognized provenance command names, reject conflicting duplicate records for the same logical step, and enforce strict bidirectional consistency between `commands`, `skippedSteps`, `skips`, and `verificationComplete` in both strict and `allowIncomplete: true` modes.

3. **`P62-QA2-F3` (Medium, New) — Missing `outDir` revalidation before swap/delete in `stageAndVerifyReleaseDir`**
   - **Source**: [scripts/build-release.mjs](file:///tmp/diary-p62-qa2/scripts/build-release.mjs#L259-L281)
   - **Repro (`N1D-TOCTOU-OUTDIR-RACE`)**: Create a user sentinel file inside an initially-nonexistent `outDir` while `buildCleanRelease` is executing `npm ci` (via disposable `PATH` wrapper in temp dir).
   - **Actual**: `stageAndVerifyReleaseDir` only checks `!existingStat.isSymbolicLink() && existingStat.isDirectory()`, renames `outDir` to `backupDir`, swaps in the new build, and calls `rmSync(backupDir, { recursive: true, force: true })`, deleting the concurrently created user file and exiting `0`.
   - **Expected**: Re-run symlink-ancestor and non-empty `verifyReleaseDir(outDir, { allowIncomplete: true })` validation immediately before backing up/replacing `outDir` so unvalidated user files fail closed without deletion, and use collision-resistant temp backup naming.

4. **`P62-QA2-F4` (Medium, New) — `verifyWorkflowSecurity` misses `${{ toJSON(secrets) }}`**
   - **Source**: [scripts/verify-release.mjs](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L14-L16), [L370-L377](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L370-L377), [L503-L512](file:///tmp/diary-p62-qa2/scripts/verify-release.mjs#L503-L512)
   - **Repro (`N4-WORKFLOW-SECURITY-BOUNDARIES`)**: Add `- run: echo "${{ toJSON(secrets) }}"` to `ci.yml` and call `verifyWorkflowSecurity(..., "ci")`.
   - **Actual**: Returned `ok: true` because `SECRETS_CONTEXT_RE` (`/\\bsecrets\\s*(?:\\.|\\[)/`) only matches `.` or `[`.
   - **Expected**: Reject any `\bsecrets\b` reference inside `${{ ... }}` expressions across workflow fields (`run`, `env`, `with`, `if`, etc.) without false-positiving on prose such as step names.

---

## 4. Non-Blocking Observations

- **`P62-QA2-NB1` (Info)**: `verify-release.mjs --release-dir <dir>` CLI runs `verifyRepoRelease(opts.root)` and `verifyReleaseDir(opts.releaseDir)` independently without cross-checking `opts.root` metadata against the staged dir (`scripts/verify-release.mjs:953-965`).
- **`P62-QA2-NB2` (Info)**: `prov.lockfile.lockfileVersion < 2` does not additionally assert `Number.isInteger` (`scripts/verify-release.mjs:620`), though JSON parsing prevents `NaN`/`Infinity` from disk.

---

## 5. Independent Checks Summary

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| `git` SHA / tree / status / diff-check | `0` | Clean tree at `81104dfa`, 9 rework paths (11 vs `93d72232`), 0 protected edits | [git-diff-stat-rework.txt](file:///tmp/diary-p62-qa2-evidence/checks/git-diff-stat-rework.txt) |
| `npm ci`, `typecheck`, `npm test` (default & LA TZ) on Node `v26.13.1` | `0` | `393` TS + `9` tooling tests pass in both TZs (`0` fail, `0` skipped) | [test-default.txt](file:///tmp/diary-p62-qa2-evidence/checks/test-default.txt), [test-la.txt](file:///tmp/diary-p62-qa2-evidence/checks/test-la.txt) |
| `npm run build` & `npm run verify:release` on Node `v26.13.1` | `0` | `main.js` SHA-256 `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`, `requires=["obsidian"]` | [main.js.sha256](file:///tmp/diary-p62-qa2-evidence/checks/main.js.sha256), [verify-release.txt](file:///tmp/diary-p62-qa2-evidence/checks/verify-release.txt) |
| Clean archive `build-release.mjs --expected-sha 81104dfa...` + `verify-release.mjs` (Node `v26.13.1`) | `0` | Exact 6 staged files, matches baseline hash | [build-clean-release.txt](file:///tmp/diary-p62-qa2-evidence/checks/build-clean-release.txt), [verify-release-dir.json](file:///tmp/diary-p62-qa2-evidence/checks/verify-release-dir.json) |
| Official Node `v22.23.5` / npm `10.9.9` (`SHASUMS256.txt` verified): full suite + clean build | `0` | Child `node v22.23.5` verified; `393` TS + `9` tooling pass (default & LA TZ); clean build matches baseline hash | [node22-run.txt](file:///tmp/diary-p62-qa2-evidence/checks/node22-run.txt), [build-clean-release-node22.txt](file:///tmp/diary-p62-qa2-evidence/checks/build-clean-release-node22.txt) |
| Online `npm audit --omit=dev --json` & `npm audit --json` | `0` | `0` vulnerabilities (`2026-12-03T04:33:14Z` UTC, 0 runtime deps / 44 locked) | [npm-audit-prod.json](file:///tmp/diary-p62-qa2-evidence/audit/npm-audit-prod.json), [npm-audit-all.json](file:///tmp/diary-p62-qa2-evidence/audit/npm-audit-all.json) |
| Product/release doc links & sensitive scan | `0` | `13` docs, `72` internal links, `0` broken, `0` leaks | [doc-links.json](file:///tmp/diary-p62-qa2-evidence/checks/doc-links.json) |
| Adapted original 22 semantic probes (`P1A`–`P5`) | `0` | **`22/22` PASS** (path-only diff preserved) | [orig_probes.diff](file:///tmp/diary-p62-qa2-evidence/adversarial/orig_probes.diff), [orig_probe_results.json](file:///tmp/diary-p62-qa2-evidence/adversarial/orig_probe_results.json) |
| New adversarial boundary probes (`N1A`–`N4`) | `0` | `5` PASS, `4` FAIL (`P62-QA2-F1`..`F4`) | [new_probes.log](file:///tmp/diary-p62-qa2-evidence/adversarial/new_probes.log), [new_probe_results.json](file:///tmp/diary-p62-qa2-evidence/adversarial/new_probe_results.json) |
| Remote GitHub Actions CI (`G6`) & `actions/attest` | `null` | `NOT_EXECUTED` (no push/dispatch authorized) | — |
| Real Obsidian devices / Vault / Sync / live API (`G7`) | `null` | `NOT_EXECUTED` (Phase 7 / G7 scope) | — |

---

## 6. Remote CI Gap & Next Steps (Root Ownership)

- **G6 Remote CI Gap (`NOT_EXECUTED`)**: Local Node 22/Node 26 checks do not substitute for remote GitHub Actions execution or Sigstore `actions/attest`.
- **Next Step**: Root may dispatch **rework round 2 of max 2** (final rework round) on `scripts/verify-release.mjs`, `scripts/build-release.mjs`, and `test/release-tooling.test.mjs` to close `P62-QA2-F1`..`F4`, followed by fresh independent QA before safe integration and G6 execution.
