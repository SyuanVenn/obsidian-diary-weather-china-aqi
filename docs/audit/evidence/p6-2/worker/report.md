# P6.2 attempt 1 — Worker Delivery Report

- **Task ID / Attempt**: `P6.2` / `attempt 1`
- **Role**: Worker (dependencies, CI, clean build provenance)
- **Worktree / Branch**: `/tmp/diary-p62-worker` / `audit/p6-2`
- **Base SHA**: `93d72232f961d9441c7ba59f50c548e0227625a3`
- **Candidate SHA**: `0ca03d442090f601199f121b03b396b3017b4583`
- **Status**: `CANDIDATE_READY` (`technical_status: LOCAL_WORKFLOWS_SCRIPTS_AUDIT_AND_CLEAN_BUILD_VERIFIED_REMOTE_CI_NOT_EXECUTED`)
- **Evidence Directory**: `/tmp/diary-p62-evidence`

---

## 1. Changed Files (11 Allowed Paths, 0 Protected Paths)

| File | Purpose |
| --- | --- |
| [.github/workflows/ci.yml](file:///tmp/diary-p62-worker/.github/workflows/ci.yml) | Non-publishing CI (`push`/`pull_request`/`workflow_dispatch`, strict `contents: read`, no `pull_request_target` or secrets, pinned 40-hex SHAs, Node `22`, `npm ci` -> `typecheck` -> `test` default+LA -> `build` -> `verify:release` -> `npm audit` -> clean staging artifact upload) |
| [.github/workflows/release-build.yml](file:///tmp/diary-p62-worker/.github/workflows/release-build.yml) | Manual `workflow_dispatch`-only release artifact preparation (`contents: read`, `id-token: write`, `attestations: write`, no `contents: write`, no secrets, no auto tag/release/push/publish, runs `actions/attest` on `main.js`, `manifest.json`, `styles.css`) |
| [scripts/verify-release.mjs](file:///tmp/diary-p62-worker/scripts/verify-release.mjs) | Fail-closed verifier for `LICENSE`, `manifest.json`, `package.json`, `package-lock.json`, `versions.json`, `src/types.ts` `PROVENANCE_WRITER*`, `styles.css`, `README.md`, `main.js` bundle purity (`require("obsidian")` only), workflow YAML security, and staged release directories |
| [scripts/build-release.mjs](file:///tmp/diary-p62-worker/scripts/build-release.mjs) | Clean-directory release builder from `git archive HEAD` into isolated temp dir (`npm ci`, `typecheck`, `test`, `build`, verify, emits `LICENSE`/`main.js`/`manifest.json`/`styles.css`/`SHA256SUMS.txt`/`provenance.json` with `cryptographicAttestation: false`) |
| [test/release-tooling.test.mjs](file:///tmp/diary-p62-worker/test/release-tooling.test.mjs) | 5 meaningful security & failure-path test suites covering bundle purity, metadata mismatches, workflow security, dirty tree / wrong SHA fail-closed, and staged release tampering |
| [package.json](file:///tmp/diary-p62-worker/package.json) | Added `verify:release`, `build:release`, and `&& node --test test/release-tooling.test.mjs` in `test`; no `dependencies` or `devDependencies` changes needed |
| [.gitignore](file:///tmp/diary-p62-worker/.gitignore) | Ignored `release/` clean build output directory |
| [docs/ci.md](file:///tmp/diary-p62-worker/docs/ci.md) | Documented separated CI vs manual release-build workflows, pinned Action SHAs, Node versions, online `npm audit` results/limitations, and G6 remote CI requirement |
| [docs/release-provenance.md](file:///tmp/diary-p62-worker/docs/release-provenance.md) | Documented clean-directory build, `esbuild.config.mjs` `external` vs bundle purity reasoning, local `provenance.json` non-attestation boundary, baseline reproducibility, and future tag rule (`0.1.0`, no `v` prefix) |
| [README.md](file:///tmp/diary-p62-worker/README.md) | Added brief `verify:release` / `build:release` links to `docs/ci.md` and `docs/release-provenance.md` and updated gate summary |
| [docs/release-checklist.md](file:///tmp/diary-p62-worker/docs/release-checklist.md) | Recorded P6.1 PASS status, P6.2 local deliverables & exact checksums/audit results, explicit `NOT_EXECUTED` status for remote CI (G6), and unexecuted real-device/Sync/Vault/live-API gates (G7) |

---

## 2. Official Action Pins (Retrieved `2026-12-03T03:47:56Z`)

| Action | Release Tag | Pinned 40-Hex Commit SHA | Evidence |
| --- | --- | --- | --- |
| `actions/checkout` | `v7.0.1` (`v7`) | `3d3c42e5aac5ba805825da76410c181273ba90b1` | [github_actions_pins.json](file:///tmp/diary-p62-evidence/sources/github_actions_pins.json) |
| `actions/setup-node` | `v7.2.0` (`v7`) | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | [github_actions_pins.json](file:///tmp/diary-p62-evidence/sources/github_actions_pins.json) |
| `actions/upload-artifact` | `v7.0.2` (`v7`) | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | [github_actions_pins.json](file:///tmp/diary-p62-evidence/sources/github_actions_pins.json) |
| `actions/attest` | `v4.2.2` (`v4`) | `1e69f48acb82d1966a394da916b4c1698aa569d6` | [github_actions_pins.json](file:///tmp/diary-p62-evidence/sources/github_actions_pins.json) |

---

## 3. Online Dependency Audit (`2026-12-03T03:56:18Z`, Node `v26.13.1`, npm `12.2.3`)

| Check | Exit Code | Vulnerabilities | Scope & Notes | Evidence |
| --- | --- | --- | --- | --- |
| `npm audit --omit=dev --json` | `0` | `0` (`info/low/moderate/high/critical = 0`) | `package.json` has `0` runtime `dependencies` | [npm-audit-prod-final.json](file:///tmp/diary-p62-evidence/audit/npm-audit-prod-final.json) |
| `npm audit --json` | `0` | `0` (`info/low/moderate/high/critical = 0`) | All `44` locked entries (`8` direct `devDependencies` + transitive/optional); `package-lock.json` SHA-256 `381963374cc8a3de72f0f180b30778ab321eb344ef9fdde64a75dea6a239b8b6` unchanged | [npm-audit-all-final.json](file:///tmp/diary-p62-evidence/audit/npm-audit-all-final.json) |
| `npm ls --all` | `0` | — | Resolved tree captured (`esbuild@0.25.12` postinstall blocked by `allowScripts` while `@esbuild/linux-x64` works) | [npm-ls-final.txt](file:///tmp/diary-p62-evidence/audit/npm-ls-final.txt) |

---

## 4. Clean-Directory Release Build & Checksums (`0ca03d442090f601199f121b03b396b3017b4583`)

Built from `git archive HEAD` in an isolated temporary directory (`npm ci` -> `typecheck` -> `test` -> `build` -> `verifyRepoRelease + verifyWorkflowsInRepo`), with zero raw paths in [provenance.json](file:///tmp/diary-p62-evidence/clean-release/provenance.json) and `cryptographicAttestation: false`:

| Artifact | Bytes | SHA-256 | Baseline Match |
| --- | --- | --- | --- |
| `main.js` | `367,137` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | Exact match with P6.1 baseline |
| `manifest.json` | `314` | `32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df` | Verified |
| `styles.css` | `2,507` | `7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1` | Verified |
| `LICENSE` | `1,066` | `20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788` | Verified |

---

## 5. Checks Summary & Acceptance Gaps

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| `git diff` / protected-paths / clean status | `0` | Clean tree at `0ca03d44`, 11 allowed paths, 0 protected edits | [git-diff-stat.txt](file:///tmp/diary-p62-evidence/checks/git-diff-stat.txt) |
| `npm ci` | `0` | Clean sandbox install succeeded | [final-npm-ci.txt](file:///tmp/diary-p62-evidence/checks/final-npm-ci.txt) |
| `npm run typecheck` | `0` | `tsc -noEmit -skipLibCheck` passed | [final-typecheck.txt](file:///tmp/diary-p62-evidence/checks/final-typecheck.txt) |
| `npm test` (default TZ) | `0` | `393/393` existing + `5/5` release-tooling suites passed | [final-test.txt](file:///tmp/diary-p62-evidence/checks/final-test.txt) |
| `TZ=America/Los_Angeles npm test` | `0` | `393/393` existing + `5/5` release-tooling suites passed | [final-test-la.txt](file:///tmp/diary-p62-evidence/checks/final-test-la.txt) |
| `npm run build` | `0` | Production `main.js` SHA-256 matches baseline | [final-build.txt](file:///tmp/diary-p62-evidence/checks/final-build.txt) |
| `npm run verify:release` (repo + staged dir) | `0` | Metadata, bundle purity, workflows, checksums verified | [final-verify-release-dir.json](file:///tmp/diary-p62-evidence/checks/final-verify-release-dir.json) |
| `uv run check_docs.py` | `0` | `8` docs, `58` internal links, `0` broken, `0` sensitive hits | [doc-links.txt](file:///tmp/diary-p62-evidence/checks/doc-links.txt) |
| Remote GitHub Actions CI (`G6`) & `actions/attest` | `null` | `NOT_EXECUTED` (no remote push/dispatch in worker scope) | — |
| Real Desktop/iOS/Android, Vault, Sync, Live API (`G7`) | `null` | `NOT_EXECUTED` (deferred to Phase 7 / G7) | — |

### Future Gates
1. **P6.2 Independent Review & Integration (Root)**: Fresh QA/review of `0ca03d442090f601199f121b03b396b3017b4583` and safe integration.
2. **G6 Remote CI Gate**: Push integrated commit and verify actual remote execution of `ci.yml` and `release-build.yml` (with official `actions/attest` provenance) on GitHub.
3. **Phase 7 / G7 (`READY_FOR_RELEASE`)**: Independent A01–A17 final audit, synthetic Vault drills, and Desktop (mandatory) + iOS/Android real-device sign-offs (`D-P6-4`).
4. **Post-READY Release (`D-P6-5`)**: Explicit maintainer authorization prior to tagging `0.1.0`, publishing GitHub Release assets (`main.js`, `manifest.json`, `styles.css`), or submitting to `community.obsidian.md`.
