# P6.2 Exception Round 1 — Fresh Independent QA+Reviewer Report

| Field | Value |
| --- | --- |
| Task | P6.2, attempt 4 |
| Automatic rework round | 2 of 2 (exhausted; not reset) |
| Manual exception round | 1 of 1 (user-authorized) |
| Reviewed SHA | `b538cfdef004e14542362c472239cf0c9a5cec52` |
| Reviewed tree | `75a73933f28f1bc3c2a7a96ba558d665c3be9399` |
| Rework base | `f3fb5d0cda9e15b11ccb059cd19557b5ea4624ea` |
| Phase base | `93d72232f961d9441c7ba59f50c548e0227625a3` |
| Branch | `audit/p6-2-exception-1` (frozen at candidate; 0 commits after) |
| Review checkout | `/tmp/diary-p62-exception-1-qa` (detached, read-only tracked tree) |
| Evidence | `/tmp/diary-p62-exception-1-qa-evidence` |
| Technical verdict | **PASS** |
| Overall verdict | **PASS** with remote-CI gap (`PASS_WITH_REMOTE_CI_GAP`) |
| Root integration | PENDING root safe integration / formal acceptance |

This is a fresh independent review, not the implementer (`9256b0e5`) and not root. Worker and prior-review claims were read as input only; the conclusions below come from independently executed checks on the exact candidate.

---

## 1. What changed and whether it is authorized

Diff versus `f3fb5d0` contains exactly the two allowed tracked paths:

- `scripts/verify-release.mjs` — 5 changed lines: one explanatory comment, the `/i` flag on `UNTRUSTED_RUN_EXPR_RE`, and the `/gi` flag on the secrets-identifier matcher in `exprReferencesSecrets`. No parser replacement, no tokenizer, no semantic refactor.
- `test/release-tooling.test.mjs` — 109 insertions, 0 deletions, one appended hunk; the 13 prior tooling assertions are untouched and remain green.

Nothing else changed this round: workflows, docs/README, `src/`, manifest/package/lock/versions, `esbuild.config.mjs`, LICENSE, styles, and `docs/audit/` are all unchanged versus the rework base, and there are zero protected-path changes versus the phase base. `git diff --check` is clean, status is empty after all runs, and `refs/heads/audit/p6-2-exception-1` equals the candidate.

## 2. P62-QA3-B1 closure — independent evidence

The finding was: GitHub expression identifiers are case-insensitive, but the verifier matched only lowercase `secrets`, `github`, and `inputs`, so uppercase/mixed-case secret interpolation and untrusted `github`/`inputs` interpolation passed both `verifyWorkflowSecurity` and `verifyWorkflowsInRepo`.

On this checkout:

- The prior reviewer's three case probes, path-adapted only, now reject **19/19** variants: `SECRETS.TOKEN`, `Secrets.Token`, `SECRETS['TOKEN']`, `toJSON(SECRETS)`, uppercase `GITHUB.EVENT.*`, `GITHUB.HEAD_REF`, `GITHUB.REF_NAME`, `INPUTS.*`, and mixed forms.
- The prior end-to-end mutation returns `ok:false` with both `ci must not reference repository secrets.` and `Unsafe direct expression interpolation ... pass untrusted inputs/context via env.`, with `injected=true`.
- A new matrix of **92 checks passes 92/92**:
  - 54/54 must-reject synthetic workflow cases, covering uppercase/mixed case for secrets/github/inputs in bare and braced `if` at job and step level, `run`/`env`/`with`, dot and bracket access, spacing, single/double quotes, `toJSON`/`toJson`/`format`/`contains` nested calls, folded (`>`) and literal (`|`) YAML scalars, escaped double-quoted scalars, job-level env, key scalars, and the `release-build.yml` kind.
  - 30/30 safe controls accepted: quoted literals and doubled-quote literals, plain prose in `run` and `name`, property names on other contexts (`github.event.secrets`, `inputs.secrets`, `steps.SECRETS...`, `env.SECRETS`, `vars.secrets`) in `env`/`with`/`if`, safe env mappings of `GITHUB.EVENT.*` and `Inputs.expected_sha`, safe `run` references (`steps.*.outputs`, `env.*`, `event_name`), and the formally adjudicated mixed-literal `if`.
  - The shipped workflows still return `ok:true`; six disposable YAML mutations return `ok:false`; an unmutated disposable copy returns `ok:true`.
- **Pre-fix differential in the same disposable tree:** with only `scripts/verify-release.mjs` reverted to `f3fb5d0`, both new permanent regression tests fail (2 tests, 0 pass, 2 fail) and the matrix fails 58 checks (52 case-variant rejects wrongly accepted, 6/6 e2e injections accepted). With the candidate verifier restored, the same two tests pass 2/2. All 30 safe controls pass in both configurations — no assertion was lowered and no false positive was introduced.
- Full permanent suite: **15/15 tooling tests**, of which the 13 prior tests are retained (test-file diff has 0 deletions), plus the 2 new B1 regressions.

## 3. QA3 adjudications preserved

- **Q3-F4 mixed-literal `if`** (`if: ${{ true }} && toJSON(secrets) != ''`): re-executed, still the same single "missed" case with `falsePos=[]`. Per the prior formal adjudication, text outside replacement tokens is literal, not a live expression; this reviewer preserves that adjudication and does not reinterpret it as a defect. It is accepted by design and no false positives were introduced.
- **Q3-F1 non-regular asset EISDIR**: unchanged, fail-closed at CLI/build level, explicitly out of the authorized fix scope. Not promoted to blocking.

## 4. Full runtime, build, and provenance verification

| Check | Result |
| --- | --- |
| `npm ci` Node v26.13.1 / npm 12.2.3 | exit 0, 0 vulnerabilities |
| typecheck Node 26 | exit 0 |
| `npm test` Node 26 default TZ | 393/393 TS + 15/15 tooling, exit 0 |
| `TZ=America/Los_Angeles npm test` Node 26 | 393/393 + 15/15, exit 0 |
| build Node 26 | `main.js` `16cf06b4…56b6`, 367137 bytes |
| `verify:release` Node 26 | PASS, `requires=["obsidian"]` |
| Official Node v22.23.5 / npm 10.9.9 (PATH-verified) | `npm ci`, typecheck, 393+15 in both timezones, build, `verify:release` all exit 0; same baseline hash |
| Clean archive build, Node 26 | exit 0; `verifyReleaseDir {ok:true, errors:[]}` |
| Clean archive build, Node 22.23.5 | exit 0; `verifyReleaseDir {ok:true, errors:[]}` |
| Cross-runtime artifacts | LICENSE/main.js/manifest.json/styles.css/SHA256SUMS.txt byte-identical; provenance differs only by truthful `generatedAt`, node/npm versions and durations |
| Online npm audit | `--omit=dev` and all exit 0, 0 vulnerabilities at `2026-12-03T06:13:46Z`; registry HTTP 200 |
| Docs scan | 13 docs, 72 internal links, 0 broken, 0 sensitive hits |
| Workflow static audit | minimal permissions, full-40-hex pins, no `pull_request_target`/secrets/attest in CI, manual-only release workflow, six-file allowlists, no remote mutation |

Provenance records exact source commit `b538cfd…` and tree `75a7393…`, `workingTreeClean: true`, `expectedShaVerified: true`, lockfile SHA-256 `381963…b8b6` (matches the actual lockfile), truthful Node/npm versions, all commands PASS, no skips, and `cryptographicAttestation: false` / `attestationType: local-build-metadata-only`. No Sigstore proof is claimed.

## 5. Prior closures retained

- Original 22 semantic probes: **22/22 PASS**, path-adapted only and re-executed here.
- QA2 9 boundary probes: **9/9 PASS** (QA2-F1..F4 closed and retained).
- QA3 4 probes: 2 PASS plus the two known adjudications above.
- Original B1..B3 (outDir safety, skips truthfulness, provenance tampering), Node 22 runtime/test-glob, and online audit closures all remain green in the 393 TS + 15 tooling suite.

## 6. Findings

**Blocking: none.**

Non-blocking / limits:

- `P62-QA3-NB1` non-regular staged asset still throws EISDIR (fail-closed), unchanged and out of scope.
- **Pre-existing observation, not case-related:** whole-context serialization such as `${{ toJSON(github) }}`, `${{ toJSON(inputs) }}`, or bare `${{ INPUTS }}` is accepted. Independently confirmed case-neutral (lowercase forms accepted identically), unchanged by this round, and outside the documented guard patterns (`github.event.*`, `github.head_ref`, `github.ref_name`, `inputs.*`) and outside the authorized case-sensitivity fix. Recorded for transparency, not as a blocker.
- Unauthenticated GitHub API pin lookup returned HTTP 403; pin provenance was not refreshed online. Pins are unchanged from the previously verified phase base and remain enforced by the verifier/tests.
- Static regex scanning cannot prove the absence of arbitrary obfuscated expressions; `provenance.json` is unsigned local metadata, not a cryptographic attestation.

## 7. Gates not executed

- **G6 remote CI / Sigstore: NOT_EXECUTED.** No push, dispatch, tag, or publish is authorized or was performed. Local Node 22/26 parity and static YAML checks do not substitute for a remote run or `actions/attest` attestation. This is a separate gate, not a local defect and not a fake PASS.
- **G7 devices / real Vault / Sync / live Open-Meteo API: NOT_EXECUTED.** Phase 7 scope.
- Stop at READY_FOR_RELEASE; no publication.

## 8. Disposition

All local P6.2 obligations for this exception round are met and `P62-QA3-B1` is independently closed on the exact frozen candidate. The local verdict is **PASS**, qualified by the unexecuted G6 remote-CI/Sigstore gate. Root owns formal acceptance, safe integration, equality checks, and fullchecks; this review stops after delivery and performs no commits, pushes, tags, publishes, or dispatches.
