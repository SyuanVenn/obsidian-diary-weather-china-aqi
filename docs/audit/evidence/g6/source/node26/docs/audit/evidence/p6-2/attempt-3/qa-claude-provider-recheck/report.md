# P6.2 Final Independent QA+Review — Attempt 3 / Rework 2 of 2

- **Task**: `P6.2`
- **Role**: Independent ClaudeCode Reviewer (primary-provider continuation; not the P6.2 implementer or root)
- **Reviewed SHA**: `f3fb5d0cda9e15b11ccb059cd19557b5ea4624ea`
- **Tree SHA**: `029b91a31026d8086c77a1c17905ffb64d8e1e1e`
- **Phase base**: `93d72232f961d9441c7ba59f50c548e0227625a3`
- **Rework base**: `81104dfa61706a0fd6bf639307d189547165fc1d`
- **Read-only checkout**: `/tmp/diary-p62-qa3`
- **Reviewer evidence**: `/tmp/diary-p62-qa3-claude-evidence`
- **Preserved prior partial**: `/tmp/diary-p62-qa3-evidence` (AGY, provider-quota interruption; read-only, attributed)
- **Technical verdict**: `FAIL`
- **Overall verdict**: `FAIL`
- **Root integration status**: `BLOCKED_NO_THIRD_ROUND` (rework 2/2 exhausted; no third automatic round per contract)

---

## 1. Executive Summary

The candidate is materially correct on the previously contested boundaries. On the exact reviewed SHA:

- The tracked tree is clean; rework 2 changes exactly the four permitted paths (`scripts/verify-release.mjs`, `scripts/build-release.mjs`, `test/release-tooling.test.mjs`, `docs/release-provenance.md`), with no protected runtime, dependency, lock, manifest, license, style, or workflow edits.
- All **22 original semantic probes pass**, and all **9 QA2 boundary probes pass**, closing QA2-F1 through QA2-F4 for the forms they exercise.
- **Node 26 and official Node v22.23.5 / npm 10.9.9 both pass**: `npm ci`, typecheck, 393 TS + 13 tooling tests in default and `TZ=America/Los_Angeles`, build, `verify:release`, and clean-archive builds from the exact SHA. The staged asset hashes are identical across runtimes, and `main.js` matches the baseline `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`.
- Online `npm audit --omit=dev` and `npm audit` both exit `0` with `0` vulnerabilities at `2026-12-03T05:23:18Z`; the AGY partial's all-dependency audit had failed offline (`EAI_AGAIN`), so this attempt completed it online.
- Docs and links are clean and the local-vs-G6/G7 distinction is accurate.

However, independent source review and new adversarial probes identified one concrete blocking verifier defect:

> **`P62-QA3-B1` — case-insensitive GitHub expression identifiers bypass the workflow secrets and run-injection guards.** GitHub expression identifiers/context names are case-insensitive, but `scripts/verify-release.mjs` matches only lowercase `secrets`, `github`, and `inputs`. A workflow containing `run: echo "${{ SECRETS.TOKEN }}"` is accepted by `verifyWorkflowSecurity` and by `verifyWorkflowsInRepo` with `{ok:true, errors:[]}`. The same applies to `Secrets.Token`, `SECRETS['TOKEN']`, `toJSON(SECRETS)`, `SECRETS.token` in `run`/`env`, `SECRETS.DEPLOY` in bare and braced `if`, and to uppercase `GITHUB.event.*` / `INPUTS.*` untrusted interpolation.

This is a false PASS on a live repository-secret interpolation and a bypass of the run-injection guard. It violates F4's "any form" and "match GitHub expression constraints" requirements. Because this is the final rework round, the contractual consequence is `FAIL` and root `BLOCKED`, with no third automatic round.

Two QA3 probe failures were formally adjudicated rather than accepted at face value:

- **Q3-F4** (`if: ${{ true }} && toJSON(secrets) != ''`) is **not** a contract violation. GitHub interpolates a mixed `if` scalar as a template; text outside the replacement tokens is inert, the result is a truthy string, and the secrets context is not accessed. The probe assertion is over-strict.
- **Q3-F1** (staged `LICENSE` as a directory) is a real robustness gap but **non-blocking**. The verifier has already accumulated non-regular-entry errors before the raw read throws; the CLI exits `1` and the build aborts before any backup or deletion. It is fail-closed, not a false PASS or data loss.

---

## 2. Blocking Finding

### `P62-QA3-B1` (High, new) — Case-insensitive GitHub expression identifiers bypass workflow security

**Owned paths**: `scripts/verify-release.mjs`, `test/release-tooling.test.mjs`, `docs/release-provenance.md`

**Source**:
- `scripts/verify-release.mjs:15` — `UNTRUSTED_RUN_EXPR_RE` matches only lowercase `inputs`/`github`.
- `scripts/verify-release.mjs:429-438` — `exprReferencesSecrets` matches only `/\bsecrets\b/g`; inherited by the job/step `if` checks at lines 540/572 and the `run` check at line 588.

**Reproduction (disposable fixtures only)**:

```js
import { verifyWorkflowSecurity } from "/tmp/diary-p62-qa3/scripts/verify-release.mjs";
const ci = readFileSync("/tmp/diary-p62-qa3/.github/workflows/ci.yml", "utf8");
verifyWorkflowSecurity(ci + '\n      - run: echo "${{ SECRETS.TOKEN }}"\n', "ci");
// => { ok: true, errors: [] }
```

End-to-end:

```js
// copy .github to a temp dir, inject the SECRETS.TOKEN step into ci.yml,
verifyWorkflowsInRepo(tmp); // => { ok: true, errors: [] }
```

**Actual**: All tested uppercase/mixed-case secret forms and uppercase `GITHUB`/`INPUTS` untrusted forms are accepted. The lowercase equivalents are rejected.

**Expected**: Reject case variants of the `secrets`, `github`, and `inputs` contexts and their property/function/bracket forms. GitHub expression identifiers are case-insensitive:

- `actions/runner` `src/Sdk/DTPipelines/Pipelines/ContextData/DictionaryContextData.cs` uses `new Dictionary<String, Int32>(StringComparer.OrdinalIgnoreCase)`.
- `actions/runner` `src/Sdk/DTExpressions2/Expressions2/ExpressionParser.cs` stores named values/functions in `OrdinalIgnoreCase` dictionaries.
- `actionlint` and the `github-actions-expressions` crate document identifiers as case-insensitive.
- `modelcontextprotocol/servers#4934` documents a real-world guard bypass via `${{ SECRETS.DEPLOY_TOKEN }}`.

**Why blocking**: The workflow security gate returns `ok:true` for a workflow that interpolates a repository secret into a shell command. This is a concrete reproduced data-protection defect in the enforcement layer, not a hypothetical race. The shipped `ci.yml`/`release-build.yml` contain no live secrets, so the current commit does not itself leak; the defect is that the verifier cannot enforce the F4 policy it claims to enforce.

**New vs repeat**: New. QA2-F4 addressed lowercase `toJSON(secrets)`; neither the QA2/QA3 probes nor the 13 tooling tests include case variants.

**Evidence**: `adversarial/case_sensitivity_probe.log`, `case_sensitivity_probe2.log`, `case_sensitivity_probe3.log`, `e2e_workflow_bypass.log`, `blocking_source_snippet.txt`.

---

## 3. Formal Adjudication of the Two QA3 Probe Failures

### 3.1 Q3-F4 — `if: ${{ true }} && toJSON(secrets) != ''` → **Not a violation (probe over-strict)**

GitHub's own changelog (2026-01-29) and `actionlint` document that an `if` scalar containing text outside `${{ }}` is turned into a string: the replacement tokens are evaluated, the literal text is not, and the non-empty result is always truthy. `toJSON(secrets)` in that position is inert literal text; the secrets context is not accessed. Rejecting it would be a false positive contrary to the contract's no-false-positive rule and "match GitHub expression constraints". The other 12 must-reject cases in the QA3 matrix are live expression forms and are correctly rejected.

### 3.2 Q3-F1 — `LICENSE` directory → **Real robustness gap, non-blocking**

`verifyReleaseDir` already records `Unexpected non-file entry` and `Missing or non-regular staged release file` before the raw read; the subsequent `readFileSync`/`sha256File` throws `EISDIR`. The CLI wrapper catches the throw and exits `1`, and `build-release`'s `validateOutDirPath` aborts before any backup or deletion. The result is fail-closed. The gap is limited to structured-error quality for non-JSON assets; F1's "no uncaught type errors" is satisfied for JSON metadata, where null/array/primitive/missing/parse-error cases all return `ok:false` cleanly. Recorded as `P62-QA3-NB1` (low, non-blocking).

---

## 4. Per-Finding Closure Matrix

| Item | Result on `f3fb5d0` | Status |
| --- | --- | --- |
| `P62-QA-B1` outDir deletion | P1A–P1H 8/8; N1A–N1D 4/4; QA3-F3 PASS | **CLOSED** |
| `P62-QA-B2` skips false PASS | P2C PASS; N2A/N2B PASS; QA3-F2 PASS | **CLOSED** |
| `P62-QA-B3` provenance/assets tampering | P3A–P3F PASS; N3A/N3B PASS; JSON mutations clean | **CLOSED (JSON/acceptance)**; non-regular-asset EISDIR recorded non-blocking |
| `P62-QA-B4` workflow security | P4A–P4D PASS; N4 PASS; live-expression cases PASS | **NOT CLOSED — `P62-QA3-B1`** |
| `P62-QA2-F1` null JSON bypass | N3A PASS; `readJsonObject` rejects non-plain-object JSON | **CLOSED** |
| `P62-QA2-F2` commands/partial consistency | N2B PASS; QA3-F2 PASS | **CLOSED** |
| `P62-QA2-F3` outDir TOCTOU | N1D PASS; QA3-F3 PASS; revalidation + backup verification in source | **CLOSED** |
| `P62-QA2-F4` `toJSON(secrets)` | N4 PASS; QA3 live-expression cases PASS | **CLOSED for lowercase; extended by `P62-QA3-B1`** |
| Node 22 runtime/test glob | Node v22.23.5/npm 10.9.9 full suite + clean build PASS | **CLOSED** |
| Online audit | prod + all exit 0, 0 vulnerabilities, `2026-12-03T05:23:18Z` | **CLOSED** |
| Docs/links/limits | 13 docs, 72 links, 0 broken, 0 sensitive | **CLOSED** |

---

## 5. Independent Checks

| Check | Exit | Result |
| --- | --- | --- |
| HEAD/tree/status/diff scope/diff-check | `0` | Exact SHA, clean tree, 4 allowed rework paths, no protected edits |
| `npm ci` (Node 26) | `0` | Clean install |
| `npm run typecheck` (Node 26) | `0` | PASS |
| `npm test` default / LA (Node 26) | `0` / `0` | 393 TS + 13 tooling, 0 fail, 0 skipped |
| Build + hash + `verify:release` (Node 26) | `0` | Baseline `16cf06…56b6`, 367137 bytes, `requires=["obsidian"]` |
| Clean archive build + verify dir (Node 26) | `0` | Exact SHA, provenance clean, six-file layout |
| `npm ci`/typecheck/tests/build/verify (Node 22) | `0` | v22.23.5/npm 10.9.9; 393 + 13 in both TZs; baseline hash |
| Clean archive build + verify dir (Node 22) | `0` | Asset hashes identical to Node 26 |
| `npm audit --omit=dev` / `--json` | `0` / `0` | 0 vulnerabilities (online, timestamp recorded) |
| Doc link/sensitive scan | `0` | 13 docs, 72 links, 0 broken, 0 sensitive |
| Original 22 probes | `0` | 22/22 semantic PASS |
| QA2 9 probes | `0` | 9/9 semantic PASS |
| QA3 4 probes | `0` | 2/4 semantic PASS; F1 and F4 adjudicated above |
| Targeted adjudication probes | `0` | Non-regular assets, CLI, workflow matrix recorded |
| Case-sensitivity probes / end-to-end bypass | `0` | **BLOCKING bypass reproduced** |
| Remote GitHub Actions / Sigstore (G6) | `null` | **NOT_EXECUTED** |
| Real devices / Vault / Sync / live API (G7) | `null` | **NOT_EXECUTED** |

All evidence paths are listed in `verdict.json` and stored under `/tmp/diary-p62-qa3-claude-evidence`.

---

## 6. Acceptance Mapping

- **Original 22 semantic probes**: PASS 22/22.
- **QA2 9 boundary probes**: PASS 9/9; QA2-F1..F4 closed.
- **P6-3 workflows and audit**: **FAIL — local verifier**, G6 NOT_EXECUTED. The shipped YAML satisfies minimal permissions, full 40-hex pins, no `pull_request_target`/PR secrets, manual-only non-publishing attestation, six-file artifact allowlist, and env-passed `expected_sha`; online audit is clean. The verifier's case-insensitive bypass (`P62-QA3-B1`) fails the F4 enforcement requirement.
- **P6-4 clean build and provenance**: **PASS locally** on Node 22/26 with identical asset hashes, exact source commit/tree, truthful unsigned local provenance, and baseline bundle hash. The overall P6.2 acceptance still fails because the shared verifier's workflow-security gate is bypassable.
- **P6-5 release assets and checklist**: **PASS locally**, gated on G6/G7. The docs' unconditional secrets-context claim is contradicted by `P62-QA3-B1`.

---

## 7. Limits and Unrun Items

- Reviewed checkout remained read-only for tracked files; HEAD/tree are exact and the tree stayed clean (0 status lines). All destructive probes used disposable `mkdtemp` fixtures; no real workspace, home, Vault, or live API was touched.
- The Node v22.23.5 binary was reused from the prior checksum-verified extraction under `/tmp/diary-p62-qa2-evidence/node22-tmp`; the tarball was not re-downloaded this attempt. The binary self-reports v22.23.5/npm 10.9.9, PATH resolution was recorded, and clean-build provenance records the same versions.
- GitHub identifier case-insensitivity is established from `actions/runner` primary source, `actionlint`, the `github-actions-expressions` crate, a first-hand public report, and a real-world guard-bypass issue. No live GitHub Actions run was executed (G6 unauthorized); the local verifier bypass is directly reproduced.
- `verifyBundleContent` is static regex scanning and cannot prove absence of arbitrary obfuscated/dynamic runtime expressions (documented).
- Local `provenance.json` is unsigned metadata (`cryptographicAttestation: false`) and cannot prove authenticity against a whole-directory rewrite (documented).
- Remote GitHub Actions/Sigstore (G6) and real Obsidian devices/Vault/Sync/live Open-Meteo API (G7) were **NOT_EXECUTED**; unrun exit codes are `null`.
- The AGY partial directory was not modified. Its probe scripts were copied, with only the results output path changed, and re-executed; semantic results matched.

---

## 8. Disposition

Per the contract, a real defect is reported as `FAIL`; because rework round 2 of 2 is exhausted, root integration is `BLOCKED` with no third automatic round. Root owns the disposition: accept the finding and halt/attenuate the gate, or re-scope explicitly. This reviewer performed no source fixes, commits, pushes, tags, publishes, workflow dispatches, Vault/live-API access, or account/model changes, and stops after delivering this receipt.
