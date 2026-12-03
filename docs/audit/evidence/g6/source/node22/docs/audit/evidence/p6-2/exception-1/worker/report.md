# P6.2 Exception Round 1 — Attempt 4 Worker Report

- **Task**: P6.2
- **Attempt**: 4
- **Automatic rework round**: 2 of 2 (unchanged; not a budget reset)
- **Manual exception round**: 1 of 1 (user-authorized)
- **Authorization**: `/tmp/diary-g02.Was4HG/integration/docs/audit/evidence/p6-2/exception-1/approval.md` (user reply: 可以，修复。)
- **Phase base**: `93d72232f961d9441c7ba59f50c548e0227625a3`
- **Rework base**: `f3fb5d0cda9e15b11ccb059cd19557b5ea4624ea`
- **Candidate SHA**: `b538cfdef004e14542362c472239cf0c9a5cec52`
- **Candidate tree SHA**: `75a73933f28f1bc3c2a7a96ba558d665c3be9399`
- **Branch**: `audit/p6-2-exception-1`
- **Worktree**: `/tmp/diary-p62-exception-1`
- **Evidence**: `/tmp/diary-p62-exception-1-evidence`
- **Status**: `CANDIDATE_READY` (never final PASS)

---

## 1. Scope and Result

The only authorized correction was the single blocking finding `P62-QA3-B1`: GitHub expression identifiers are case-insensitive, while `scripts/verify-release.mjs` matched only lowercase `secrets`, `github`, and `inputs`. The correction is limited to the two authorized tracked files:

- `scripts/verify-release.mjs`
- `test/release-tooling.test.mjs`

No documentation, workflow, runtime, existing TypeScript test, package, lockfile, metadata, LICENSE, version, author, or platform file was changed. The non-regular staged-asset `EISDIR` robustness gap (`P62-QA3-NB1`) was left unchanged because it is outside the authorized scope.

The finding is closed. The candidate accepts no uppercase or mixed-case secret, `github`, or `inputs` context reference in the guarded positions, while preserving quoted-literal filtering, bare `if` handling, safe `env` mappings, and the existing lowercase behavior.

---

## 2. Pre-Fix Regression Demonstration

Permanent regression tests were added before the source change:

- `P62-QA3-B1 regression: workflow security treats GitHub expression identifiers case-insensitively`
- `P62-QA3-B1 end-to-end: verifyWorkflowsInRepo rejects case-variant context references in real workflow YAML`

Before the fix, `node --test test/release-tooling.test.mjs` exited `1` with 13 prior tests passing and both new tests failing. The actual failure log is preserved at:

- `checks/prefix-new-tests.log`
- `checks/prefix-new-tests-exit.txt`

The first failure reproduced the reviewer's case: `${{ SECRETS.TOKEN }}` was accepted (`true !== false`). The end-to-end test reproduced acceptance of the same form through `verifyWorkflowsInRepo` on real YAML.

---

## 3. Correction

Two minimal case-insensitive flags were added:

1. `UNTRUSTED_RUN_EXPR_RE` now matches `inputs`, `github`, `event`, `head_ref`, and `ref_name` case-insensitively in run expressions.
2. The secrets identifier matcher in `exprReferencesSecrets` now matches `secrets` case-insensitively.

The matcher intentionally retains its existing single-quoted-literal stripping and its exemption for property names preceded by a dot (for example `github.event.secrets`). Bare `if` conditions, safe `env` mappings, and the run-only untrusted-interpolation guard are unchanged apart from identifier case. No parser replacement or semantic refactor was performed.

The source diff versus the rework base is 5 changed lines in `scripts/verify-release.mjs` and 109 added lines of regression tests in `test/release-tooling.test.mjs`.

---

## 4. Verification

### 4.1 Regression and existing coverage

- Post-fix tooling suite: 15/15 pass, 0 fail, 0 skipped (`checks/postfix-new-tests.log`).
- Node 26, default timezone: 393/393 TypeScript tests and 15/15 tooling tests pass (`checks/test-default.txt`).
- Node 26, `TZ=America/Los_Angeles`: 393/393 and 15/15 pass (`checks/test-la.txt`).
- Official Node v22.23.5 / npm 10.9.9, default and `America/Los_Angeles`: 393/393 and 15/15 pass in both timezones (`checks/node22-test-default.txt`, `checks/node22-test-la.txt`).
- All 393 pre-existing TypeScript tests and all 13 prior tooling tests remain present and passing; the two new regression tests raise the tooling count to 15.

The new tests cover lowercase, uppercase, and mixed case for bare context, dot, bracket, function, and nested-function forms in `run`, `env`, `with`, job `if`, and step `if`. They also assert that safe plain-English prose, quoted literals (`${{ 'SECRETS' }}`, doubled-quote forms), property names on other contexts (`github.event.secrets`), and safe env mappings using uppercase `GITHUB`/`INPUTS` remain accepted.

### 4.2 Build and metadata

- `npm run typecheck` exits `0` on Node 26 and Node 22.
- `npm run build` exits `0` on both runtimes; `main.js` SHA-256 is `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (367137 bytes), matching the required baseline.
- `npm run verify:release` exits `0` on both runtimes, including `verifyWorkflowsInRepo` over the shipped workflows.
- Manifest, version, MIT license text, copyright holder, and author are unchanged.

### 4.3 Probes on this checkout

All probe scripts were copied into this evidence directory with only import and output paths adapted; the precise diffs are preserved as `adversarial/adapted-diff-*.txt`. Harness exit `0` was not treated as success; each semantic result JSON was parsed.

| Probe set | Semantic result |
| --- | --- |
| Original 22 probes | 22/22 PASS |
| QA2 new 9 probes | 9/9 PASS |
| QA3 4 probes | 2 PASS, 2 known non-blocking adjudications (below) |
| Reviewer case probes 1–3 | 19/19 case variants now rejected |
| Reviewer end-to-end bypass probe | `ok:false` with secrets and untrusted-interpolation errors |
| New case probe (43 cases) | 43/43 expected outcomes |

The QA3 results are unchanged from the prior review: `Q3-F1` still reports the non-regular staged-asset `EISDIR`, which is fail-closed and outside the authorized scope; `Q3-F4` remains the previously adjudicated over-strict mixed-literal probe, and the probe reports no false positives. Neither is a new failure.

### 4.4 Shipped workflows and real-YAML end-to-end

- `verifyWorkflowsInRepo` returns `ok:true` for the actual repository workflows.
- Mutated disposable copies containing `${{ SECRETS.TOKEN }}`, `${{ Secrets.DEPLOY == '1' }}` in an `if`, `${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}`, or `${{ INPUTS.expected_sha }}` return `ok:false` through `verifyWorkflowsInRepo`.
- All destructive probes used disposable temporary fixtures only.

### 4.5 Frozen-SHA clean builds and online audit

- Clean git-archive build at `b538cfdef004e14542362c472239cf0c9a5cec52` with Node 26 exits `0`; `checks/build-clean-release-node26.txt`, `clean-release-node26/`.
- Clean git-archive build at the same SHA with Node v22.23.5 / npm 10.9.9 exits `0`; `checks/build-clean-release-node22.txt`, `clean-release-node22/`.
- `LICENSE`, `main.js`, `manifest.json`, `styles.css`, and `SHA256SUMS.txt` are byte-identical between the two clean builds; artifact hashes are the baseline values (`checks/clean-release-identical.txt`, `checks/clean-release-hashes.txt`).
- `verifyReleaseDir` returns `{ok:true, errors:[]}` for both directories.
- Online `npm audit --omit=dev` and `npm audit` both exit `0` with 0 vulnerabilities at `2026-12-03T06:00:32Z`.

### 4.6 Repository hygiene

- HEAD is the exact candidate SHA and the tree SHA is `75a73933f28f1bc3c2a7a96ba558d665c3be9399`; tracked and untracked status is empty.
- Diff versus the rework base contains exactly the two authorized files; `git diff --check` exits `0`.
- Zero protected paths differ from the phase base (`src/`, `manifest.json`, `versions.json`, `LICENSE`, `styles.css`, `package-lock.json`, `esbuild.config.mjs`, `docs/audit/`).

---

## 5. Per-Finding Closure

| Item | Status |
| --- | --- |
| `P62-QA3-B1` case-insensitive context identifiers | **CLOSED** |
| `P62-QA3-NB1` non-regular asset `EISDIR` | Unchanged; outside authorized scope; still fail-closed |
| `Q3-F4` mixed-literal probe | Unchanged; previously adjudicated not a contract violation; no false positives |

---

## 6. Gates and Actions Not Taken

- G6 (remote GitHub Actions and Sigstore) and G7 (real Obsidian devices, Vault, Sync, live Open-Meteo API) are **NOT_EXECUTED**. Unrun exit codes are `null`.
- No push, tag, publish, workflow dispatch, remote CI run, real Vault access, live weather API access, model/account change, system install, or self-dispatch was performed.
- The branch is committed and frozen at the candidate SHA. No further commits will be made.

---

## 7. Disposition

Status is `CANDIDATE_READY`. Root owns fresh independent review and integration. Per the exception contract, a further real failure would return `BLOCKED` with no additional automatic round.
