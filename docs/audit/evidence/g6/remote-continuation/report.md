# G6 — Independent Phase 6 Gate (remote CI continuation, attempt 1)

- **Task**: G6
- **Reviewed SHA**: `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`
- **Reviewed tree**: `abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- **Technical verdict**: **PASS**
- **Overall G6 verdict**: **PASS**
- **Previous blocker**: `G6-RCI-1` (actual remote CI absent) — **CLOSED**
- **Release status**: **NOT_READY** — G7 device/Vault/Sync/live-API gates remain pending. This report does not claim release readiness.
- **Worktree**: `/tmp/diary-g6-qa`, detached and read-only. No tracked edits, commits, rework, dispatch, merge, tag, or publish were performed. Evidence written only to `/tmp/diary-g6-remote-evidence`.

## 1. Scope and method

The prior independent local gate (evidence retained at `/tmp/diary-g6-evidence/`) recorded technical **PASS** on every Phase 6 local clause and overall **BLOCKED** solely on `G6-RCI-1`: no actual remote CI run existed for the candidate. The maintainer then authorized a bounded non-main push and draft PR, and completed GitHub CLI login. This continuation observes the resulting remote run read-only and re-adjudicates the gate on actual evidence.

No same-SHA local test matrix was repeated merely to satisfy the remote authorization. All new facts below come from the GitHub REST API, `gh run view/watch`, read-only `git ls-remote`, and the downloaded run artifacts. Authentication was used read-only; no token, credential, or auth-config contents were read or printed.

## 2. Remote CI run

| Field | Value |
|---|---|
| Run ID | `47052895744` |
| URL | https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744 |
| Workflow | `CI` (`.github/workflows/ci.yml`, workflow id `439265767`) |
| Event | `pull_request` |
| Head SHA | `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` |
| Head branch | `audit/g6-ci-candidate` |
| Attempt | 1 |
| Status / conclusion | `completed` / **`success`** |
| Runner | GitHub Actions, `ubuntu-latest` |
| Runtime | Node `v22.23.5`, npm `10.9.9` |
| Created / updated | 2026-12-03T06:48:41Z / 2026-12-03T06:52:14Z |

The workflow file fetched from the pushed SHA is byte-identical to the reviewed local `.github/workflows/ci.yml` (SHA-256 `6968573e…e21d38`). Bounded `gh run watch --interval 30 --exit-status` returned exit 0.

### Steps (all success; no substantive step skipped)

| # | Step | Result |
|---|---|---|
| 1 | Set up job | success |
| 2 | Checkout repository | success |
| 3 | Setup Node.js | success |
| 4 | Install dependencies cleanly (`npm ci`) | success |
| 5 | Typecheck | success |
| 6 | Run tests (default timezone) | success |
| 7 | Run tests (America/Los_Angeles timezone) | success |
| 8 | Build production bundle | success |
| 9 | Verify release metadata, bundle purity, and workflows | success |
| 10 | Dependency audit (production dependencies) | success |
| 11 | Dependency audit (all dependencies) | success |
| 12 | Clean archive build and stage CI artifacts | success |
| 13 | Upload CI build artifacts | success |
| 25–27 | Post steps / Complete job | success |

### Observed results

- Tests: `# tests 393 / # pass 393 / # fail 0` and `# tests 15 / # pass 15 / # fail 0`, in **both** default and `America/Los_Angeles` timezones.
- Audit: genuine online `npm ci`, `npm audit --omit=dev`, and `npm audit` each reported **0 vulnerabilities**.
- Verify: `PASS: verified diary-weather-china-aqi@0.1.0, main.js sha256=16cf06b4…56b6 (367137 bytes), requires=["obsidian"]`.
- Clean build: `PASS: clean release built from 4b316070…b4004 -> main.js sha256=16cf06b4…56b6`.

A secret-pattern scan of the 686,540-byte run log found no token/private-key patterns; the checkout token appears only as `token: ***`.

## 3. Source provenance and tree equality

The CI ran on the `pull_request` synthetic merge ref, not on the head commit. The distinction is recorded rather than obscured:

| Object | Commit | Parents | Tree |
|---|---|---|---|
| Reviewed head | `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` | `c762da9…` | `abee9256c8a22b6e9ebc09820b1bba5cac38125d` |
| PR merge ref | `4b3160704b54f42746dae2437f8bd9e57b2d4004` | `0721ae9…` (main), `5d459ef…` (head) | `abee9256c8a22b6e9ebc09820b1bba5cac38125d` |
| Remote main | `0721ae91332eb3cc5d62cd08d3c635298497ff7a` | `cfd9038…` | `68216ffb…` |

The merge commit is a **different commit** from the reviewed head, but its tree is **exactly** the reviewed tree. The generated `provenance.json` is truthful about this: `source.commitSha = 4b31607…`, `source.treeSha = abee9256…`, `workingTreeClean = true`, `expectedShaVerified = false` (expected for a `pull_request` run without an `expected_sha` input). Traceability is therefore established by tree equality, not by pretending the merge commit is the head commit.

Remote `main` was unchanged at `0721ae9…` before and after the run. PR #1 remained `OPEN`, `isDraft=true`, `mergedAt=null`, `mergeStateStatus=CLEAN`.

## 4. Artifacts

| Field | Value |
|---|---|
| Artifact | `plugin-ci-artifacts`, id `15693372988`, 80,116 bytes, not expired |
| API digest | `sha256:2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8` |
| Independently downloaded zip SHA-256 | `2f8814e7…7ad8` — **match** |
| Files | exactly 6: `main.js`, `manifest.json`, `styles.css`, `LICENSE`, `provenance.json`, `SHA256SUMS.txt` |

GitHub exposes this as **one bundled artifact** (`total_count = 1`): the upload step listed six paths and zipped them into a single archive; it is not six separate artifacts.

| File | SHA-256 | Bytes | vs reviewed tree |
|---|---|---|---|
| `main.js` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | 367,137 | exact baseline match |
| `manifest.json` | `32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df` | 314 | equal |
| `styles.css` | `7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1` | 2,507 | equal |
| `LICENSE` | `20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788` | 1,066 | equal |
| `provenance.json` | `cffbd4bd8717ed23d15c46b8e239f2206f5c2f912bc4a21fdb79eead71633d66` | — | generated |
| `SHA256SUMS.txt` | `aaae59f3525a48a7b59143d44065fd62f6e0a565c9055d52003b1cdd463a5b04` | — | lists all four assets |

`package-lock.json` SHA-256 (`3819633…b8b6`) in provenance matches the reviewed tree. The project's own `verifyReleaseDir` run against the downloaded six-file directory returned `{"ok": true, "errors": []}`. The combined CLI form exits 1 only because a clean checkout has no generated repo-root `main.js`; that harness limitation is recorded, not hidden.

## 5. Acceptance mapping — all original Phase 6 clauses

Local columns are carried forward by reference to the prior independent evidence (`/tmp/diary-g6-evidence/verdict.json`), unchanged. Remote columns are new.

| Clause | Local | Remote | Basis |
|---|---|---|---|
| P6-1 / A14 — privacy & data flow | PASS | NOT_APPLICABLE | Static source/doc facts; CI adds no privacy evidence. |
| P6-2 / A15 — attribution, license, manifest, Python policy | PASS | NOT_APPLICABLE | Static facts; artifact manifest/LICENSE match reviewed tree. |
| P6-3 / A16 — CI chain, least privilege, pins, PR isolation, separate release workflow, audit | PASS | **PASS** | ci.yml actually ran on `5d459ef`: npm ci → typecheck → tests → build → verify → audit (prod/all) → clean build → upload; `contents: read`; full 40-hex Action pins; no secrets; release-build.yml separate and not auto-run. |
| P6-4 / A17 — clean build, SHA256, lockfile, Node version, bundle purity | PASS | **PASS** | Remote clean git-archive build from tree `abee9256`; main.js `16cf06b4…`; lockfile hash exact; Node v22.23.5/npm 10.9.9; verifier PASS. |
| P6-5 / A17 — release assets, version, license, checklist | PASS | **PASS** | Six-file artifact; four asset hashes equal reviewed tree; version 0.1.0 consistent; no tag/Release. Sigstore optional NOT_EXECUTED. |
| Phase 6 — **CI truly runs and passes** | NOT_APPLICABLE | **PASS (was BLOCKED)** | Run 47052895744, head `5d459ef`, conclusion success, all steps green. **G6-RCI-1 closed.** |
| Phase 6 — dependency risks recorded | PASS | **PASS** | Online CI audit 0 vulnerabilities (prod and all), consistent with prior Node 22/26 audits. |
| Phase 6 — documents accurate | PASS | NOT_APPLICABLE | Static accuracy retained; CI provenance wording is truthful. |
| Phase 6 — release artifacts traceable | PASS | **PASS** | Artifact digest, per-file hashes, baseline main.js and tree equality tie the build to reviewed source. Sigstore optional NOT_EXECUTED. |
| Phase 6 — mobile/device not claimed tested | PASS | G7_PENDING | No untested-platform claim; G7 remains separate and mandatory. |

## 6. Checks and exits

All remote checks exited as recorded; detailed per-check evidence is in `checks/remote-checks-summary.txt` and `verdict.json.checks`. Summary:

| Check | Exit | Result |
|---|---|---|
| Read-only git identity | 0 | clean detached `5d459ef`, tree `abee9256` |
| Remote main unchanged | 0 | `0721ae9` before and after |
| PR draft/unmerged | 0 | OPEN, draft, not merged |
| CI run completed success | 0 | `completed` / `success`, attempt 1 |
| CI step coverage | 0 | all 13 substantive steps success |
| Remote test counts | 0 | 393 + 15 pass, 0 fail, both TZs |
| Online audit | 0 | 0 vulnerabilities in all invocations |
| `verify:release` | 0 | PASS, baseline hash |
| Clean archive build | 0 | PASS, baseline hash |
| Artifact digest | 0 | API and downloaded zip hash match |
| File hashes vs reviewed tree | 0 | all four assets exact |
| `verifyReleaseDir` on download | 0 | `ok: true`, no errors |
| Provenance tree equality | 0 | head and merge trees both `abee9256` |
| release-build / Sigstore | 0 | NOT_EXECUTED (recorded) |
| Log secret scan | 1 (no matches) | no secrets found |

## 7. Findings

**Blocking findings: none.** `G6-RCI-1` is closed with actual run evidence. There was no failure, so no operational-vs-code failure classification was required; the run succeeded on attempt 1.

Non-blocking observations:

1. An unrelated Cloudflare Workers and Pages GitHub App created a queued check suite with 0 check runs on the head SHA before the CI run. It is not a Phase 6 workflow and does not affect the result; PR merge state is `CLEAN`.
2. `provenance.json` records the synthetic merge commit (`4b31607…`) with `expectedShaVerified=false`. This is truthful and expected for a `pull_request` run; tree equality preserves traceability.
3. The combined `verify-release` CLI needs a built repo-root `main.js`; the release-directory verifier itself passes on the downloaded files. This is a harness limitation, not a product defect.

## 8. Not executed / limits

- **Manual `release-build.yml` and `actions/attest` Sigstore: NOT_EXECUTED.** Only the CI workflow/run exists; the attestations API returns 404. The original contract requires Sigstore only where claimed; no claim is made and none is fabricated. Its absence is not an original hard-gate failure.
- **G7: NOT_STARTED_PENDING.** Real Obsidian desktop/iOS/Android, real Vault, Sync, live Open-Meteo API, and privacy/permission sign-off remain a separate mandatory gate. G6 PASS does not waive or satisfy it.
- `provenance.json` is unsigned local-build metadata; it is not proof against whole-directory rewrite.
- This remote run used Node v22.23.5 only; Node 26 coverage remains the prior local evidence by reference.
- No tag, GitHub Release, marketplace submission, or publication was performed; PR #1 remains an open draft, and merging is a maintainer decision.

## 9. Remaining human/external actions

1. Maintainer decides whether to merge, keep, or abandon draft PR #1.
2. If a cryptographic attestation is desired, manually run `release-build.yml` with `expected_sha` on an approved ref and record the Sigstore attestation.
3. Execute G7 real-device/Vault/Sync/live-API acceptance before any release claim.
4. Do not tag or publish until G7 and final release approval.

## 10. Evidence index

`verdict.json`; `checks/remote-checks-summary.txt`; `run/run-api.json`, `run/run-view-early.json`, `run/run-view-final.json`, `run/run-jobs-api.json`, `run/run-watch.txt`, `run/all-runs.json`, `run/workflows.json`; `pr/pr-view.json`, `pr/pr-view-final.json`; `refs/ls-remote.txt`, `refs/ls-remote-postrun.txt`; `workflows/ci.yml`, `workflows/release-build.yml`; `logs/run-log.txt`, `logs/test-counts.txt`, `logs/audit-results.txt`, `logs/key-lines.txt`; `artifacts/artifacts-list.json`, `artifacts/zip/plugin-ci-artifacts.zip`, `artifacts/downloaded/plugin-ci-artifacts/`, `artifacts/verify-release-dir.json`; `provenance/` (head, merge, main commit objects and refs); `checks/check-suites.json`, `checks/check-runs.json`.

*Stop after delivery. No code rework, commit, push, merge, tag, release, or publish was performed.*
