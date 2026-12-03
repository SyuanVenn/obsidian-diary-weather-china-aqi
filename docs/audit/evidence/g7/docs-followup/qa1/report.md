# G7-DOCS Independent QA / Review Report (attempt 1)

- Task: `G7-DOCS`
- Role: independent QA + reviewer (not root, not an implementer; read-only worktree)
- Repository: `/tmp/diary-g7-docs-qa` (detached HEAD)
- Reviewed SHA: `cff170b141d58b2685ce6c383e2b69658acb1a9e`
- Reviewed parent: `ee3b4f7b221bef7aef928f9959c1699bb29b10de`
- G6-reviewed baseline: `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` / tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- Evidence directory: `/tmp/diary-g7-docs-qa-evidence`
- Generated: `2026-12-03T07:17:03Z`

## 1. Verdict summary

| Field | Verdict |
| --- | --- |
| `G7-DOCS` overall | **FAIL** (documentation-only; fixable by a scoped doc rework) |
| G7 technical | **PASS** (original independent local technical review; 268 probes, 0 failures, no new P1) |
| G7 overall | **BLOCKED** (original gate; unsigned desktop/iOS/Android devices) |
| G6 | **PASS** (actual remote `ci.yml` run 47052895744) |
| Release | **NOT_READY** |

The evidence and status reconciliation in this commit is accurate. The failure is confined to the executable manual-validation kit: D1 as written cannot pass in the kit's own sequence, and D4/D9/step 5 contain smaller accuracy or executability defects. Missing device signatures remain the original G7 `BLOCKED` gate and are not counted as a G7-DOCS failure.

## 2. Diff scope and product-tree verification

`git diff --name-status ee3b4f7..cff170b` returns exactly the eight expected paths, all documentation:

```
M README.md
M docs/audit/issue-register.md
M docs/ci.md
M docs/maintainer-decisions.md
A docs/manual-validation-kit.md
A docs/platform-signoff.json
M docs/release-checklist.md
A docs/rollback-runbook.md
```

- No `src/`, `test/`, `scripts/`, `.github/`, `manifest.json`, `package.json`, `versions.json`, or `package-lock.json` changes.
- `git diff 5d459ef..cff170b --` over those product paths is empty.
- `git diff --name-only 5d459ef..ee3b4f7` outside `docs/audit/**` returns zero paths; the parent product tree equals the G6-reviewed tree.
- `git diff --check` is clean. `docs/platform-signoff.json` parses as valid JSON. All relative links in the eight changed documents resolve.

## 3. Evidence cross-check

### 3.1 G6 remote CI

The archived evidence in `docs/audit/evidence/g6/remote-continuation/` was checked directly:

- Run `47052895744`: `ci.yml`, event `pull_request`, head `5d459ef`, conclusion `success`.
- PR merge checkout `4b31607` has tree `abee9256`, equal to the reviewed tree.
- Tests: `393` TypeScript + `15` tooling, `0` failures, in both default and `America/Los_Angeles` timezones.
- `npm audit`: `0` vulnerabilities in all three invocations.
- Artifact `plugin-ci-artifacts` (ID `15693372988`, 80,116 bytes): API digest and independently hashed zip both `2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8`.
- Six files inside the zip match the documented hashes:
  - `main.js` 367,137 bytes, `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`
  - `manifest.json` 314 bytes, `32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df`
  - `styles.css` 2,507 bytes, `7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1`
  - `LICENSE` 1,066 bytes, `20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788`
  - plus `provenance.json` and `SHA256SUMS.txt`
- `release-build.yml` / `actions/attest` remain `NOT_EXECUTED`; no Sigstore claim is made. `all-runs.json` and `workflows.json` show only the `ci.yml` run.
- The docs correctly distinguish the reviewed commit (`5d459ef`), the reviewed tree (`abee9256`), and the PR merge checkout (`4b31607`).

### 3.2 G7 original local evidence

`/tmp/diary-g7-evidence/verdict.json` records:

- `technical_verdict: PASS`, `overall_verdict: BLOCKED`.
- `268` independent checks, `0` failures: AQI `102`, synthetic-Vault drills `149`, adversarial `17`.
- No P1 finding. Findings are two minor documentation items and one low known operability limitation.
- Blocking gates are the unsigned desktop, iOS, and Android devices.

This matches the numbers and status used in `README.md`, `docs/release-checklist.md`, and `docs/platform-signoff.json`.

## 4. Manual-validation kit assessment

The kit is mostly accurate and safely bounded: it uses only synthetic Vaults, forbids real Vaults/credentials, marks Open-Meteo steps `[NET]`, does not require signing unexecuted steps, keeps `isDesktopOnly: false`, and does not demand a fabricated AQI value when the model has no valid daily sample. The following defects prevent a PASS.

### F1 (blocking) — D1 command visibility is false in the kit's own sequence

`docs/manual-validation-kit.md:54` expects fill, force-refresh, cancel, archive, adopt, rollback, and remove commands to be visible from a bare synthetic vault. The kit's sequence (D0 install, then D1 command search) has no active Markdown note and no running task.

- `src/main.ts:633-641`: `handleCommand` returns false unless the active file is Markdown.
- `src/main.ts:644-653`: `handleArchiveCommand` has the same active-file requirement.
- `src/main.ts:744-751`: `handleProvenanceCommand` has the same active-file requirement.
- `src/main.ts:615-623`: `handleCancelCommand` returns false when `activeTaskCount() === 0`.

Obsidian hides a `checkCallback` command when the callback returns false. With no note open and no task running, only `fill-diary-folder` (a plain callback) is guaranteed visible. A tester following the kit would see a missing-command list and could falsely mark desktop D1 as FAIL.

Proposed fix: open `2026-12-03.md` first; state that single-note commands require an active Markdown note, and that the cancel command appears only while a task is running (start one fill, then search).

### F2 (medium) — D9 does not exercise the claimed user-edit guard at today's date

`docs/manual-validation-kit.md:62` expects that after a hand edit, archive update skips and rollback refuses. With a today-dated note:

- `src/core/noteProcessor.ts:1530-1532`: archive eligibility is `targetDate <= localToday - 6 days`; a today-dated note is skipped as `尚未达到天气归档资格` before any user-edit guard runs.
- `src/core/provenanceActions.ts:975-982`: with no `previous`, rollback preview returns `skipped` with `没有可回滚的一层 previous`, not a value-mismatch refusal.

The observed skip/no-write is not evidence that the user-edit protection works. In addition, the initial `填充` in D9 is a real Open-Meteo request, but the 网络 column only marks `归档更新 [NET]`.

Proposed fix: mark the whole D9 scenario `[NET]`; state that a today-dated note is expected to skip archive update for date ineligibility; either scope D9 to provenance shape + rollback no-overwrite (with user-edit protection covered by local probe evidence) or provide an eligible forecast-record fixture (not feasible in a fresh synthetic vault).

### F3 (medium) — D4 offline wording is ambiguous between one-sided and total failure

`docs/manual-validation-kit.md:57` says `断开网络或屏蔽 Open-Meteo` and expects no property changes. Weather and AQI are fetched independently (`src/core/noteProcessor.ts:405-520`). If only one Open-Meteo endpoint is blocked, the successful field is written and the no-change expectation is false.

Proposed fix: require full network disconnection or simultaneous blocking of `api.open-meteo.com`, `archive-api.open-meteo.com`, `air-quality-api.open-meteo.com`, and `geocoding-api.open-meteo.com`. Optionally add a separate one-sided scenario with the expected partial write and no placeholder value for the failed field.

### F4 (medium) — step 5 diary folder is not optional for batch scenarios

`docs/manual-validation-kit.md:43` labels setting `日记文件夹 = 日记` as optional, but D7/D8/M5 require it. `src/main.ts:1290-1296` aborts batch preview with `请先在插件设置中填写日记文件夹。` when it is unset.

Proposed fix: mark step 5 as required for batch scenarios; it may remain optional for single-note scenarios.

### F5 (minor) — D5 AQI overwrite expectation lacks the D2 caveat

`docs/manual-validation-kit.md:58` expects force-refresh to overwrite `目标天气/AQI`. If the AQI model has no valid daily sample, `aqiText` stays null (`src/core/noteProcessor.ts:470-500`) and no AQI write occurs. D2 correctly warns about this; D5 should be conditional too.

Proposed fix: expect overwrite only for fields with valid data; record missing AQI per D2 without treating it as a failure.

### F6 (minor) — stale Phase 7 wording

`docs/maintainer-decisions.md:33` says `仍需完成 Phase 7 独立终审`, while `README.md:243` and `docs/release-checklist.md:61` correctly state that the G7 local independent technical review has passed and only the device sign-offs remain.

Proposed fix: state that the G7 local independent technical review passed (268 checks, no new P1), that D-P6-4 device sign-offs remain, and that the overall Phase 7 gate is still `BLOCKED`.

### F7 (minor) — historical G6 link label

`docs/audit/issue-register.md:296` labels `evidence/g6/verdict.json` as `Gate verdict`, but that archived file's `overall_verdict` is `BLOCKED` (G6-RCI-1). The PASS closure is `evidence/g6/remote-continuation/verdict.json`. Keeping the historical BLOCKED evidence is correct; the label should not imply it is the closing PASS verdict.

Proposed fix: relabel the original verdict as historical `BLOCKED` evidence and the continuation verdict as the closing PASS verdict; do not delete either.

## 5. Rollback runbook assessment

The runbook matches current source:

- Settings schema migration: old values migrate to `1`; unknown top-level keys are preserved; higher versions fail closed without downgrade (`src/core/settingsMigration.ts`, `src/core/settingsValidation.ts:382-392`).
- City-cache migration: one-time `savedLocations` → `cityRecords` + `cityAliases` with `cityCacheBackup`; `rollbackCityCacheMigration()` exists but has no command or settings-page entry (`src/core/cityCache.ts:276-375`, `src/main.ts:1759-1848`).
- No batch note migration; migration changes `data.json` only.
- Field rollback: single note, single field, one-layer `previous`, exact current value (including whitespace and SHA-256), date/location/template identity, cache identity digest, namespace canonical recheck; `rollbackSuppressedAt` blocks the next automatic update (`src/core/provenance.ts:663-700`, `src/core/provenanceActions.ts:850-982`, `src/core/noteProcessor.ts:1446-1447`).
- Ordinary force refresh does not save history; cancel/unload does not undo committed `processFrontMatter` writes; no automatic plugin downgrade; `main.js` is untracked; no telemetry or cloud backup.
- `requestUrl` does not support abort; cancellation only affects logical waiters (`src/api/openMeteo.ts:36-38`, `src/api/requestQueue.ts:4`).

No substantive defect was found in the rollback runbook.

## 6. Status and authorization audit

- G6 is correctly recorded as PASS on the actual remote `ci.yml` run; `release-build.yml` and Sigstore remain `NOT_EXECUTED` and unclaimed; no attestation hard gate was invented.
- G7 is correctly recorded as technical PASS, overall BLOCKED, release NOT_READY; all platforms in `platform-signoff.json` are `UNSIGNED_BLOCKED`; no signature or overall PASS is fabricated.
- Real Vault use is explicitly FORBIDDEN; release tag/publish is NOT_AUTHORIZED; no merge/tag/publish was performed or requested.
- Network authorization is stated once for the bounded `[NET]` plan, not as per-request repeated approval.
- Historical audit evidence is preserved; the prior G6-RCI-1 blocker is explicitly mentioned. F7 is a link-label clarity issue, not an erasure.

## 7. Conclusion and proposed rework

`G7-DOCS` is **FAIL** because the manual-validation kit's D1 expected result cannot be satisfied as written, and D4/D9/step 5 have additional executability or accuracy defects. The fail is documentation-only. The product tree is identical to the G6-reviewed `5d459ef` tree, and no runtime, test, workflow, or metadata change is requested.

A single scoped documentation rework can address all findings in `verdict.json` (`G7-DOCS-F1` through `G7-DOCS-F7`). Missing desktop/iOS/Android signatures remain the original G7 `BLOCKED` gate and must not be treated as a G7-DOCS code failure.

## 8. Limits and stop

No tests were rerun: the change is prose-only and the product tree is unchanged from G6-reviewed `5d459ef`. No real Vault, device, Obsidian instance, live API, Sync, merge, tag, release, publish, login, or workflow dispatch was used. No tracked edits, commits, `STATE` updates, downstream dispatch, or self-repair were performed. This report and `verdict.json` are the only deliverables.
