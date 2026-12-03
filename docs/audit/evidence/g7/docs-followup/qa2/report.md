# G7-DOCS Independent QA / Review Report (attempt 2, rework 1)

- Task: `G7-DOCS`
- Role: independent QA + reviewer (not root, not the implementer; read-only worktree)
- Repository: `/tmp/diary-g7-docs-qa2` (detached HEAD; no tracked changes)
- Reviewed SHA: `f4f8da61d134abc76242e1e2d18076fe35871239`
- Reviewed tree: `e89973e1d030d52abde089e9c0e217fd9ebb1650`
- Reviewed parent: `cff170b141d58b2685ce6c383e2b69658acb1a9e`
- Original candidate parent: `ee3b4f7b221bef7aef928f9959c1699bb29b10de`
- Rework diff base: `cff170b141d58b2685ce6c383e2b69658acb1a9e`
- Full candidate diff base: `ee3b4f7b221bef7aef928f9959c1699bb29b10de`
- G6-reviewed product baseline: `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` / tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- Evidence directory: `/tmp/diary-g7-docs-qa2-evidence`
- Generated: `2026-12-03T07:23:47Z`

## 1. Verdict summary

| Field | Verdict |
| --- | --- |
| `G7-DOCS` overall | **FAIL** (documentation-only; one scoped rework still required) |
| G7 technical | **PASS** (original independent local review: 268 checks, 0 failures, no new P1) |
| G7 overall | **BLOCKED** (original gate: unsigned desktop/iOS/Android devices) |
| G6 | **PASS** (actual remote `ci.yml` run `47052895744`) |
| Release | **NOT_READY** |

The eight-path documentation change is in scope, the product tree is unchanged, the G6/G7 status reconciliation is accurate, and six of the seven prior findings are fixed. The rework is not yet executable in two places:

- **R1 (blocking):** step 5 now suggests batch filenames such as `测试1.md`, but the batch planner rejects every non-date-formatted basename before reading the note. D7/D8/M5 would produce zero eligible rows as written.
- **R2 (blocking):** D9 omits the `天气归档自动更新` prerequisite, does not ensure a fresh provenance-writing fill, and runs the archive command after the hand edit, where the user-edit check fires before the date-eligibility check. The stated date-ineligible result is therefore not what a tester would observe.

Two minor clarity items (R3, R4) are also recorded. Missing device signatures remain the original G7 `BLOCKED` gate and are not counted as a G7-DOCS failure.

## 2. Diff scope and product-tree verification

`git diff --name-status ee3b4f7..f4f8da6` returns exactly the eight expected paths:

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

- `git diff --name-status cff170b..f4f8da6` (the rework) changes only `docs/audit/issue-register.md`, `docs/maintainer-decisions.md`, and `docs/manual-validation-kit.md`.
- The parent chain is `f4f8da6 -> cff170b -> ee3b4f7`.
- No `src/`, `test/`, `scripts/`, `.github/`, `manifest.json`, `package.json`, `package-lock.json`, `versions.json`, `styles.css`, or `LICENSE` change exists in the full candidate diff.
- `git diff --name-only 5d459ef..f4f8da6 -- . ':(exclude)docs/**' ':(exclude)README.md'` is empty. `git diff --name-only 5d459ef..ee3b4f7 -- . ':(exclude)docs/audit/**'` is also empty. The parent product tree therefore equals the G6-reviewed tree; the candidate adds documentation only.
- `git diff --check ee3b4f7..f4f8da6` is clean.
- `docs/platform-signoff.json` parses as valid JSON: `overall_status=BLOCKED`, `release_status=NOT_READY`, all three platforms `UNSIGNED_BLOCKED`, and every scenario `NOT_EXECUTED`.
- All 87 local Markdown link targets in the eight changed documents resolve. Evidence: `linkcheck.txt` (`checked=87 unresolved=0`).

## 3. Evidence cross-check

### 3.1 G6 actual remote CI

The archived evidence in `docs/audit/evidence/g6/remote-continuation/` was checked directly:

- Run `47052895744`: `ci.yml`, event `pull_request`, head `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`, conclusion `success`.
- PR merge checkout `4b3160704b54f42746dae2437f8bd9e57b2d4004` has tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`, equal to the reviewed tree.
- Tests: `393` TypeScript + `15` tooling, `0` failures in both default and `America/Los_Angeles` timezones.
- `npm audit`: `0` vulnerabilities in all logged invocations.
- Artifact `plugin-ci-artifacts` (ID `15693372988`, 80,116 bytes): the archived zip independently hashes to `2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8`, matching the API digest.
- The extracted six files match the kit table and `SHA256SUMS.txt`:
  - `main.js` 367,137 bytes, `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`
  - `manifest.json` 314 bytes, `32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df`
  - `styles.css` 2,507 bytes, `7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1`
  - `LICENSE` 1,066 bytes, `20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788`
  - plus `provenance.json` and `SHA256SUMS.txt`
- `release-build.yml` / `actions/attest` remain `NOT_EXECUTED`; no Sigstore claim is made.
- The documents distinguish the reviewed commit (`5d459ef`), the reviewed tree (`abee9256`), and the PR merge checkout (`4b31607`). `docs/ci.md`, `docs/release-checklist.md`, and `docs/audit/issue-register.md` state the tree-equality basis correctly.

Evidence: `artifact-sha256.txt`, `prior-evidence-summary.json`, `docs/audit/evidence/g6/remote-continuation/`.

### 3.2 G7 original local evidence

`/tmp/diary-g7-evidence/verdict.json` records:

- `technical_verdict: PASS`, `overall_verdict: BLOCKED`.
- `268` independent checks, `0` failures: AQI `102`, synthetic-Vault drills `149`, adversarial `17`.
- No P1 finding. Findings are two minor documentation items and one low known operability limitation.
- Blocking gates are the unsigned desktop, iOS, and Android devices.

This matches the numbers and status used in `README.md`, `docs/release-checklist.md`, `docs/maintainer-decisions.md`, and `docs/platform-signoff.json`. No fabricated G7 overall PASS or device signature exists.

### 3.3 Historical evidence preservation

`docs/audit/evidence/g6/verdict.json` remains archived with `overall_verdict: BLOCKED` (the historical G6-RCI-1 state). The closing PASS is `docs/audit/evidence/g6/remote-continuation/verdict.json`. The issue-register link labels now distinguish them as “original G6 gate verdict (historical BLOCKED, G6-RCI-1)” and “remote-continuation PASS verdict”. The historical failure is not erased.

## 4. Verification of prior findings F1–F7

| Prior finding | Status | Evidence |
| --- | --- | --- |
| F1 — D1 command visibility | **PASS** | `docs/manual-validation-kit.md:54` now says to open the example Markdown note first and checks cancel only during a running task. Source: `src/main.ts:446-496` (fill/force/archive/adopt/rollback/remove use `checkCallback`; `fill-diary-folder` uses a plain `callback`), `src/main.ts:615-623` (cancel hidden when `activeTaskCount() === 0`). |
| F2 — D9 archive/user-edit validity | **FAIL (R2)** | `docs/manual-validation-kit.md:62` still cannot produce the stated evidence. See R2 below. |
| F3 — D4 offline semantics | **PASS** | `docs/manual-validation-kit.md:57` requires full disconnection or all four Open-Meteo hosts, and notes the one-sided partial-write case. `src/api/openMeteo.ts:8-11` lists exactly those four fixed HTTPS endpoints. `src/main.ts:565-589` calls `clearRequestQueueCache()` on unload, so disable/re-enable does clear the session request cache. |
| F4 — batch folder prerequisite | **PASS** | The folder prerequisite is fixed at `docs/manual-validation-kit.md:43` (D7/D8/M5 require `日记文件夹 = 日记`). The same line's new `测试1.md` guidance is a separate blocking defect (R1 below), not a failure of the original F4 requirement. |
| F5 — D5 valid-data conditional | **PASS** | `docs/manual-validation-kit.md:58` now says force refresh overwrites only fields with valid data and that missing AQI is recorded per D2, not treated as failure. `src/core/noteProcessor.ts:507-528` leaves `aqiText` null when `computeDailyAqi` has no value. |
| F6 — stale Phase 7 wording | **PASS** | `docs/maintainer-decisions.md:33` now states the G7 local technical review passed (268 checks, no new P1), D-P6-4 device sign-offs remain, and Phase 7 overall is `BLOCKED`. |
| F7 — historical G6 link label | **PASS** | `docs/audit/issue-register.md:296` labels the original verdict “historical BLOCKED, G6-RCI-1” and the continuation verdict “remote-continuation PASS verdict”; both files are preserved. |

Additional rework items verified:

- D3 restores default property names and templates before D4–D9: `docs/manual-validation-kit.md:56`.
- M1 records missing AQI instead of demanding a fabricated value: `docs/manual-validation-kit.md:71`.
- M4 requires airplane mode plus Wi-Fi off and a plugin reload to clear the request cache: `docs/manual-validation-kit.md:74`.

## 5. Findings requiring another documentation rework

### R1 (blocking, major) — batch filenames `测试1.md` are rejected before preview

File: `docs/manual-validation-kit.md:43`.

The line says: “批量笔记可用 `测试1.md` 等不同文件名，每篇显式填写同一个当天日期和公开城市”. That is not executable with the reviewed source.

- `src/core/batchPlanner.ts:383-392`: step 1 strictly parses `file.basename` with `resolveFilenameDate(file.basename, settings.dateFormat)` and returns `non-date-filename` if it does not parse. This happens before the Frontmatter date is read.
- `src/core/noteProcessor.ts:1090-1097`: `resolveFilenameDate` uses `window.moment(basename, dateFormat, true)` — strict parsing under the default `YYYY-MM-DD`.
- `test/batch-planner.test.ts:137-138` confirms a note named `周总结.md` with a valid `地点` is `eligible: false`, `reasonCode: "non-date-filename"`.

Consequence: following step 5 with `测试1.md` … `测试10.md` makes D7, D8, and M5 previews list every row as skipped; no batch can be confirmed or cancelled. D7’s expected result cannot be observed.

Proposed fix: replace the `测试1.md` sentence with date-conforming filenames, for example `2026-12-01.md` through `2026-12-10.md` (or any distinct valid dates under the configured `dateFormat`), and state that each note’s Frontmatter `日期` must be explicitly set to the same current local day. The Frontmatter date takes precedence; the filename is only the required format gate. Do not suggest non-date names such as `测试1.md`.

### R2 (blocking, major) — D9 cannot produce the stated provenance/date-skip evidence

File: `docs/manual-validation-kit.md:62`.

The step says: “开启来源记录；给当天笔记填充并查看 `diary_weather_meta`；手改天气，再执行归档更新与来源回滚预览”. The expected result says the archive update is skipped because “当天记录尚不满足归档日期（当地今日减 6 天）”. Three source facts contradict this as written:

1. **Missing archive setting.** `src/core/noteProcessor.ts:1354-1358` returns `未开启来源记录，未执行天气归档更新` when provenance is off, and `天气自动归档更新未开启` when `autoUpdateWeatherArchive` is off. Enabling `记录字段来源` alone does not enable `天气归档自动更新` (`src/settings.ts:208-220`; the reverse coupling only turns provenance on when the archive toggle is enabled). The kit must say to enable `天气归档自动更新` (which also enables provenance).
2. **No guaranteed provenance write.** The step does not specify a fresh note or a force refresh. If the tester reuses the D2 example note, its `天气`/`AQI` are already filled; a normal fill skips existing text (`src/core/noteProcessor.ts:948-956`, `210-215`) and writes no `diary_weather_meta`. `查看 diary_weather_meta` would find nothing. A fresh today-dated note with empty target fields (or a force refresh) is required.
3. **Wrong check order for the stated reason.** The step runs the archive command after the hand edit. In `autoUpdateWeatherNote`, `matchesOwnedValue` is checked at `src/core/noteProcessor.ts:1461-1462` and returns `当前天气值已改变，归用户所有` before the date-eligibility check at `src/core/noteProcessor.ts:1530-1531` (`尚未达到天气归档资格`). With the step order as written, the observed skip is the user-edit skip, not the date-ineligible skip.

Proposed fix: rewrite D9 as follows (documentation only):

1. In settings, enable `天气归档自动更新` (this also enables `记录字段来源`).
2. Create a fresh note with a valid current-day `日期`, a `地点`, and empty `天气`/`AQI`; fill it and verify the `diary_weather_meta` shape (writer/schema/value digest/date/location identity, no plaintext coordinates).
3. Run `更新当前笔记的归档天气来源` **before** hand-editing: expect `尚未达到天气归档资格` and no `previous`.
4. Then hand-edit `天气` and run the rollback preview: expect `没有可回滚的一层 previous` and no overwrite.
5. State that if the archive command is instead run after the hand edit, the expected skip is `当前天气值已改变，归用户所有`, because the user-edit check precedes the date check in source.
6. Keep the statement that these skips do not prove the archive user-edit write-path protection; the archived 149-check synthetic drill suite covers that.

### R3 (minor, non-blocking) — D5 “新笔记” omits the required date/location

File: `docs/manual-validation-kit.md:58`.

The step only says the new note already has `天气: 用户手写`. A note without a parseable `日期` and a `地点` cannot be filled: `resolveNoteDate` returns null (`src/core/noteProcessor.ts:1100-1110`) and city resolution has nothing to resolve. D4 explicitly states the fresh note has a current date and public city; D5 should repeat that requirement.

Proposed fix: say “新建含 `日期`、`地点`、`心情` 的当天笔记，并写入 `天气: 用户手写`” (or “沿用示例笔记结构”).

### R4 (minor, non-blocking) — signoff key still says `D9_provenance_user_protection`

File: `docs/platform-signoff.json:53`.

D9 is now “来源记录与回滚不覆盖” and explicitly says the skips do not prove user-edit protection. The signoff scenario key `D9_provenance_user_protection` is stale and could make a signer believe that key certifies the protection. Rename it to a neutral key such as `D9_provenance_shape_rollback_no_overwrite` (keeping `NOT_EXECUTED`).

## 6. Manual-kit executability assessment (other aspects)

The following aspects are accurate and safe:

- **Dates.** The example is `2026-12-03`, which is the current Asia/Shanghai calendar day at review time; the kit instructs the tester to replace it with the actual local day at execution. The filename and the `日期` property match. The old March date that fell outside AQI coverage is gone.
- **Missing AQI.** D2, D3, D5, and M1 all treat an absent valid AQI sample as a recorded missing result, not a fabricated `0`.
- **Force command.** D5 correctly states that the force-refresh command is the explicit authorization and has no extra confirmation dialog; `src/main.ts:453-455` registers it as a direct `checkCallback` with no modal.
- **Offline semantics.** D4/M4 accurately distinguish total offline (all four hosts unreachable) from one-sided failure, where the successful side may still write. The plugin reload clears the request cache (`src/main.ts:565-589`).
- **Background/unload.** M6 does not assume backgrounding automatically cancels; source registers no visibility/background handler. Explicit cancel and unload behavior is described realistically.
- **Authorization.** `[NET]` steps require the maintainer’s explicit authorization for the bounded plan; unexecuted steps stay `NOT_EXECUTED`. The optional smoke test is separate and also authorization-gated.
- **Platform/scope.** `isDesktopOnly: false` is unchanged; no platform waiver is claimed. Only a new synthetic Vault is allowed; real user Vaults are `FORBIDDEN`.
- **Artifact/hashes.** The kit’s four file hashes and the six-file zip digest match the archived artifact exactly. The optional `release-build.yml` / Sigstore attestation is distinct and unclaimed.
- **No fabricated status.** All platforms are `UNSIGNED_BLOCKED`; overall is `BLOCKED`; release is `NOT_READY`. No device signature or G7 overall PASS is invented.

## 7. Rollback runbook assessment

The runbook matches current source and contains no substantive defect:

- Settings schema migration to `1`, unknown top-level key preservation, and fail-closed handling of higher versions (`src/core/settingsMigration.ts`, `src/core/settingsValidation.ts:382-392`).
- One-time city-cache migration with `cityCacheBackup`; `rollbackCityCacheMigration()` exists but has no command or settings-page entry; the suppression is session-scoped (`src/core/cityCache.ts:353-375`, `src/main.ts:1759-1848`).
- No batch note migration; migration rewrites `data.json` only.
- Field rollback is single-note, single-field, one-layer `previous`, exact current value (including whitespace and SHA-256), date/location/template identity, city identity digest, namespace canonical recheck; `rollbackSuppressedAt` blocks the next automatic update (`src/core/provenance.ts:663-675`, `src/core/provenanceActions.ts:855-951`, `src/core/noteProcessor.ts:1446-1447`).
- Ordinary force refresh does not save history; cancel/unload does not undo committed `processFrontMatter` writes; no automatic plugin downgrade; `main.js` is untracked; no telemetry or cloud backup.
- `requestUrl` cannot be aborted; cancellation only affects logical waiters (`src/api/requestQueue.ts:1-6`).

## 8. Status and authorization audit

- G6 is correctly recorded as PASS on actual remote `ci.yml` run `47052895744`; `release-build.yml` and Sigstore remain `NOT_EXECUTED` and unclaimed; no attestation hard gate was invented.
- G7 is correctly recorded as technical PASS, overall BLOCKED, release NOT_READY; all three platforms are `UNSIGNED_BLOCKED`; no signature or overall PASS is fabricated.
- Real Vault use is `FORBIDDEN`; release tag/publish is `NOT_AUTHORIZED`; no merge/tag/publish was performed or requested.
- Network authorization is stated once for the bounded `[NET]` plan, not as per-request repeated approval.
- Historical audit evidence is preserved and now clearly labeled; the prior G6-RCI-1 blocker is not erased.
- Missing desktop/iOS/Android signatures remain the original G7 gate and are not reclassified as a G7-DOCS code failure.

## 9. Conclusion and proposed rework

`G7-DOCS` is **FAIL** because two documentation steps are not executable as written: the batch filename guidance (R1) and the D9 provenance/archive sequence (R2). Both are documentation-only fixes; no runtime, test, workflow, or metadata change is requested. R3/R4 are minor clarity fixes for the same rework.

A second scoped documentation rework can address R1–R4:

1. Replace the `测试1.md` batch-name sentence with date-conforming filenames and state that the Frontmatter `日期` supplies the effective day.
2. Rewrite D9 to enable `天气归档自动更新`, use a fresh note/force fill for provenance, run the archive command before the hand edit for the date-ineligible skip, and document the alternate user-edit skip order.
3. Add the date/location requirement to D5.
4. Rename the stale `D9_provenance_user_protection` signoff key.

The missing device signatures remain the original G7 `BLOCKED` gate and must not be treated as a G7-DOCS code failure.

## 10. Limits and stop

No tests were rerun: the change is documentation-only and the product tree is unchanged from G6-reviewed `5d459ef`. No real Vault, device, Obsidian instance, live API, Sync, merge, tag, release, publish, login, or workflow dispatch was used. No tracked edits, commits, `STATE` updates, downstream dispatch, or self-repair were performed. The worktree is clean. This report and `verdict.json` plus the logs in `/tmp/diary-g7-docs-qa2-evidence/` are the only deliverables.
