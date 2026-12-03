# P6.2 Attempt 3 / Final Targeted Rework 2 Report

- **Task / Attempt / Rework**: `P6.2` / `attempt 3` / `rework round 2 of max 2`
- **Status**: `CANDIDATE_READY` *(not final `PASS`; awaits fresh independent QA, safe integration, `G6` remote CI, and Phase 7 / `G7`)*
- **Branch / Workspace**: `audit/p6-2-r2` at `/tmp/diary-p62-r2`
- **Evidence Directory**: `/tmp/diary-p62-r2-evidence`
- **Rework 2 Base SHA**: `81104dfa61706a0fd6bf639307d189547165fc1d`
- **Frozen Candidate SHA**: `f3fb5d0cda9e15b11ccb059cd19557b5ea4624ea` (`tree`: `029b91a31026d8086c77a1c17905ffb64d8e1e1e`)

## 1. Changed Scope

Only the 4 allowed paths changed relative to `81104dfa`:
- [scripts/verify-release.mjs](file:///tmp/diary-p62-r2/scripts/verify-release.mjs)
- [scripts/build-release.mjs](file:///tmp/diary-p62-r2/scripts/build-release.mjs)
- [test/release-tooling.test.mjs](file:///tmp/diary-p62-r2/test/release-tooling.test.mjs)
- [docs/release-provenance.md](file:///tmp/diary-p62-r2/docs/release-provenance.md)

Zero protected paths (`src/`, `test/unit/`, `test/integration/`, `package.json`, `package-lock.json`, `.github/workflows/`, `manifest.json`, `versions.json`, `LICENSE`, `styles.css`, `esbuild.config.mjs`, `docs/audit/`) were modified vs `81104dfa` (only the 11 phase-allowed paths differ vs `93d72232`).

## 2. Pre-Fix Reproduction & Per-Finding Closure

1. **Pre-fix baseline on `81104dfa`**:
   - Adapted QA2 harnesses ([orig_probes.diff](file:///tmp/diary-p62-r2-evidence/adversarial/orig_probes.diff), [new_probes.diff](file:///tmp/diary-p62-r2-evidence/adversarial/new_probes.diff)): `22/22` original probes passed; `5/9` new probes passed and `4/9` failed (`N1D-TOCTOU-OUTDIR-RACE`, `N2B-COMMANDS-AND-PARTIAL-CONSISTENCY`, `N3A-NULL-JSON-BYPASS`, `N4-WORKFLOW-SECURITY-BOUNDARIES`) in [pre_fix_new_probe_results.json](file:///tmp/diary-p62-r2-evidence/adversarial/pre_fix_new_probe_results.json).
   - Permanent F1–F4 regressions added to [test/release-tooling.test.mjs](file:///tmp/diary-p62-r2/test/release-tooling.test.mjs) failed `4/13` before fixes ([pre-fix-regression-tests.txt](file:///tmp/diary-p62-r2-evidence/checks/pre-fix-regression-tests.txt)).
2. **Closure**:
   - **`P62-QA2-F1` (High) — Closed**: Replaced `readJson` with `readJsonObject` in [scripts/verify-release.mjs](file:///tmp/diary-p62-r2/scripts/verify-release.mjs) so missing files, parse errors, JSON `null`, arrays, booleans, numbers, and strings fail closed at read time across `provenance.json`, staged `manifest.json`, and repo `manifest.json` / `package.json` / `package-lock.json` / `versions.json`.
   - **`P62-QA2-F2` (High) — Closed**: Added `CANONICAL_PROVENANCE_COMMANDS` allowlist, normalized `npm ci` / `npm ci --offline` as one `install` step rejecting duplicates/conflicts, rejected collisions between combined `verifyRepoRelease + verifyWorkflowsInRepo` and split entries, enforced `Number.isInteger(lockfileVersion) >= 2`, and enforced strict bidirectional consistency across `commands`, `skippedSteps`, `skips`, legacy `skippedTests`/`skippedWorkflows`, and `verificationComplete` in both strict and `allowIncomplete` modes.
   - **`P62-QA2-F3` (Medium) — Closed**: Re-validated `outDir` via `validateOutDirPath` (ancestor symlink check, canonical repo check, git/source overlap, and non-empty `verifyReleaseDir` check) both before staging and immediately before backup/swap in [scripts/build-release.mjs](file:///tmp/diary-p62-r2/scripts/build-release.mjs). Replaced timestamped backup paths with exclusive `mkdtempSync('.diary-release-backup-')` containers, snapshotted validated prior files/hashes, and added `assertBackupUnchangedAndValidRelease` revalidation before deleting backup content (preserving backup and failing if changed). Documented portable Node.js userspace race limits in [docs/release-provenance.md](file:///tmp/diary-p62-r2/docs/release-provenance.md).
   - **`P62-QA2-F4` (Medium) — Closed**: Added `extractWorkflowExpressions` and `exprReferencesSecrets` in [scripts/verify-release.mjs](file:///tmp/diary-p62-r2/scripts/verify-release.mjs) to reject any `secrets` context identifier inside `${{ ... }}` across all YAML scalar/key fields (`run`, `env`, `with`, `if`, nested fields) and bare job/step `if` conditions, while avoiding false positives on ordinary prose outside expressions or single-quoted string literals and preserving safe `env` mappings of untrusted `github.event` context.

## 3. Validation Summary (Frozen Candidate `f3fb5d0c`)

| Check | Environment | Exit Code | Result | Evidence |
| --- | --- | --- | --- | --- |
| `npm run typecheck`, `npm test` (default & LA TZ), `npm run build`, `npm run verify:release` | Node `v26.13.1` / npm `12.2.3` | `0` | `393` TS + `13` tooling tests PASS in both TZs; `main.js` SHA-256 `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | [node26-test-default.txt](file:///tmp/diary-p62-r2-evidence/checks/node26-test-default.txt), [node26-test-la.txt](file:///tmp/diary-p62-r2-evidence/checks/node26-test-la.txt) |
| `npm ci`, `typecheck`, `npm test` (default & LA TZ), `npm run build`, `npm run verify:release` | Official Node `v22.23.5` / npm `10.9.9` (child `v22.23.5` verified) | `0` | `393` TS + `13` tooling tests PASS in both TZs; `main.js` SHA-256 matches baseline | [node22-run.txt](file:///tmp/diary-p62-r2-evidence/checks/node22-run.txt), [node22-test-default.txt](file:///tmp/diary-p62-r2-evidence/checks/node22-test-default.txt) |
| Clean archive `build-release.mjs --expected-sha f3fb5d0c...` + `verify-release.mjs` | Node `v26.13.1` | `0` | Exact `f3fb5d0c` clean build PASS, `provenance.json` truthful & complete | [clean-release-node26/provenance.json](file:///tmp/diary-p62-r2-evidence/clean-release-node26/provenance.json), [verify-release-dir-node26.json](file:///tmp/diary-p62-r2-evidence/checks/verify-release-dir-node26.json) |
| Clean archive `build-release.mjs --expected-sha f3fb5d0c... --offline` + `verify-release.mjs` | Official Node `v22.23.5` | `0` | Exact `f3fb5d0c` clean build PASS, `provenance.json` truthful & complete | [clean-release-node22/provenance.json](file:///tmp/diary-p62-r2-evidence/clean-release-node22/provenance.json), [verify-release-dir-node22.json](file:///tmp/diary-p62-r2-evidence/checks/verify-release-dir-node22.json) |
| Adapted QA2 semantic probes (`22` orig + `9` new) | Node `v26.13.1` & Node `v22.23.5` | `0` | **`22/22` orig PASS + `9/9` new PASS** on both Node 26 and Node 22 | [orig_probe_results.json](file:///tmp/diary-p62-r2-evidence/adversarial/orig_probe_results.json), [new_probe_results.json](file:///tmp/diary-p62-r2-evidence/adversarial/new_probe_results.json), [new_probe_results_node22.json](file:///tmp/diary-p62-r2-evidence/adversarial/new_probe_results_node22.json) |
| Online `npm audit --omit=dev --json` & `npm audit --json` & `npm ls --all` | Online `2026-12-03T04:51:18Z` | `0` | `0` vulnerabilities across runtime & all 44 locked entries | [npm-audit-prod.json](file:///tmp/diary-p62-r2-evidence/audit/npm-audit-prod.json), [npm-audit-all.json](file:///tmp/diary-p62-r2-evidence/audit/npm-audit-all.json) |
| Doc links & sensitive-path scan + `git diff --check` | `uv run python` / `git` | `0` | `13` docs, `72` links, `0` broken, `0` leaks, `0` diff-check issues | [doc-links.json](file:///tmp/diary-p62-r2-evidence/checks/doc-links.json) |
| Remote GitHub Actions CI (`G6`) & `actions/attest` | — | `null` | `NOT_EXECUTED` (no push/dispatch authorized) | — |
| Real Obsidian devices / Vault / Sync / live API (`G7`) | — | `null` | `NOT_EXECUTED` (Phase 7 / `G7`) | — |

## 4. Known Limits

- Local `provenance.json` is unsigned local JSON metadata (`cryptographicAttestation: false`), not cryptographic or Sigstore proof (`G6`).
- `verifyBundleContent` relies on static regex scanning and cannot prove absence of arbitrary obfuscated runtime expressions.
- Portable Node.js userspace checks close deterministic pre-swap and during-build races and revalidate backups before cleanup, but cannot eliminate arbitrary sub-millisecond kernel TOCTOU races without OS-level directory-fd pinning and `renameat2(RENAME_NOREPLACE)`.
- All destructive and race tests ran exclusively on disposable `mkdtempSync` fixtures.
