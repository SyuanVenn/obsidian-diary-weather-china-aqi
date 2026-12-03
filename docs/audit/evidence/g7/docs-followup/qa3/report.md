# G7-DOCS Independent QA / Review Report (attempt 3, final rework 2/2)

- Task: `G7-DOCS`
- Role: independent QA + reviewer (not root, not the original G7 reviewer, not the implementer; read-only worktree)
- Repository: `/tmp/diary-g7-docs-qa3` (detached HEAD; no tracked changes)
- Reviewed SHA: `5677baa6fa3ac97bc91ab52a24d76906d23f4f41`
- Reviewed tree: `d3ef2024d9f57bd6a4b75474ad435a59f0ea0eba`
- Reviewed parent: `f4f8da61d134abc76242e1e2d18076fe35871239` (final rework 2/2)
- Original candidate parent: `ee3b4f7b221bef7aef928f9959c1699bb29b10de`
- Full candidate diff base: `ee3b4f7b221bef7aef928f9959c1699bb29b10de`
- Final rework diff base: `f4f8da61d134abc76242e1e2d18076fe35871239`
- G6-reviewed product baseline: `5d459ef31a10af62d3ec6f19d3823dc2911dc17b` / tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- Evidence directory: `/tmp/diary-g7-docs-qa3-evidence`
- Generated: `2026-12-03T07:32:06Z`

## 1. Verdict summary

| Field | Verdict |
| --- | --- |
| `G7-DOCS` overall | **PASS** (documentation-only; all prior findings closed; no blocking finding) |
| G7 technical | **PASS** (original independent local review retained by reference: 268 checks, 0 failures, no new P1) |
| G7 overall | **BLOCKED** (original gate: unsigned desktop/iOS/Android devices) |
| G6 | **PASS** (actual remote `ci.yml` run `47052895744`) |
| Release | **NOT_READY** |

The full candidate diff `ee3b4f7..5677baa` is exactly the eight allowed documentation paths. The final rework `f4f8da6..5677baa` changes only `docs/manual-validation-kit.md` and `docs/platform-signoff.json`, correcting QA2 R1-R4 without touching product code or the accepted G6 artifact.

The kit is executable as written against the actual source check order. The G6/G7 status reconciliation is accurate, the optional Sigstore path remains `NOT_EXECUTED` and unclaimed, and the original historical audit failures remain distinguishable. Missing device signatures remain the original G7 `BLOCKED` gate; they are not a G7-DOCS code failure.

One non-blocking wording nit is recorded (`G7-DOCS-N1`, runbook rollback preview). It does not affect acceptance and is not a request for another automatic documentation rework.

## 2. Diff scope and product-tree verification

`git diff --name-status ee3b4f7..5677baa` returns exactly the eight expected paths:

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

- `git diff --name-status f4f8da6..5677baa` (final rework 2/2) changes only `docs/manual-validation-kit.md` and `docs/platform-signoff.json`.
- No `src/`, `test/`, `scripts/`, `.github/`, `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, `styles.css`, or `LICENSE` change exists anywhere in `ee3b4f7..5677baa`.
- `git diff --name-status ee3b4f7..5677baa` restricted to `src test scripts .github package.json package-lock.json manifest.json versions.json tsconfig.json` is empty.
- `git diff --name-status 5d459ef..5677baa -- . ':(exclude)docs/**' ':(exclude)README.md'` is empty; the parent product tree and the candidate product tree both equal the G6-reviewed product. Only documentation and audit evidence differ.
- `git diff --check ee3b4f7..5677baa` exits `0`.
- `docs/platform-signoff.json` parses as valid JSON: `overall_status=BLOCKED`, `release_status=NOT_READY`, all three platforms `UNSIGNED_BLOCKED`, every scenario `NOT_EXECUTED`, and `is_desktop_only=false`.
- All 87 local Markdown link targets across the eight changed documents resolve (`checked=87 unresolved=0`).

Evidence: `git-diff-scope.txt`, `checks.txt`, `linkcheck.mjs`.

## 3. Prior findings closure

QA1 reviewed `cff170b` and raised F1-F7; QA2 reviewed `f4f8da6` and raised R1-R4. All are closed in `5677baa`:

| Finding | Status | Current location and closure |
| --- | --- | --- |
| F1 command visibility | **CLOSED** | `docs/manual-validation-kit.md:54`. D1 now opens the example Markdown note first, states that single-note commands require an active Markdown file, that batch remains visible, and that cancel is visible only while a task is active. Source: `src/main.ts:446-497` (batch uses `callback`, the others use `checkCallback`), `src/main.ts:615-623` (`activeTaskCount() === 0` guard). |
| F2 D9 today-date skip and `[NET]` | **CLOSED** | `docs/manual-validation-kit.md:62`. D9 now enables archive auto-update, guarantees a provenance-writing fill, runs the archive command before the hand edit, states the date-ineligible result and the no-previous rollback result, and marks the whole D9 network scope. |
| F3 offline vs one-sided failure | **CLOSED** | `docs/manual-validation-kit.md:57` and `:74`. D4/M4 require total offline or blocking all four Open-Meteo hosts, and explicitly treat one-sided partial failure as a different scenario. |
| F4 diary folder prerequisite | **CLOSED** | `docs/manual-validation-kit.md:43`. The diary folder is a required prerequisite for D7/D8/M5; it may be omitted only for single-note scenarios. |
| F5 conditional AQI in D5 | **CLOSED** | `docs/manual-validation-kit.md:58`. Force refresh overwrites only fields with valid data; missing AQI is recorded per D2 and is not a failure. |
| F6 stale G7 status | **CLOSED** | `docs/maintainer-decisions.md:33`. States the G7 local independent technical review passed (268 checks, no new P1); only D-P6-4 desktop/iOS/Android sign-offs remain; Phase 7 overall BLOCKED. |
| F7 historical G6 link label | **CLOSED** | `docs/audit/issue-register.md:296`. The original G6 BLOCKED verdict is labeled historical (`G6-RCI-1`); the remote-continuation PASS verdict is linked separately; both evidence files are preserved. |
| R1 batch filenames | **CLOSED** | `docs/manual-validation-kit.md:43`. Filenames must match the configured date format (e.g. `2026-12-01.md`..`2026-12-10.md`); Frontmatter `日期` is the effective query date; `测试1.md` is explicitly forbidden. Source: `src/core/batchPlanner.ts:384` rejects non-date filenames first; `:520-537` prefers the Frontmatter date. |
| R2 D9 sequence | **CLOSED** | `docs/manual-validation-kit.md:62`. The sequence now matches the real code order: enable `天气归档自动更新` (also enables `记录字段来源`) -> fresh current-day note with empty weather/AQI -> successful provenance write -> archive update before edit -> `尚未达到天气归档资格` with no previous -> hand edit -> `没有可回滚的一层 previous` preview skip -> post-edit archive returns `当前天气值已改变，归用户所有`. The 149-drill local evidence is cited. Source: `src/core/noteProcessor.ts:1354-1358`, `:1446-1462`, `:1530-1531`; `src/settings.ts:208-220`. |
| R3 D5 prerequisites | **CLOSED** | `docs/manual-validation-kit.md:58`. D5 now specifies current-day `日期`, public-city `地点`, `心情`, and `天气: 用户手写`. |
| R4 signoff key | **CLOSED** | `docs/platform-signoff.json:53`. Renamed to the neutral `D9_provenance_shape_rollback_no_overwrite`, still `NOT_EXECUTED`. |

## 4. Manual kit executability

The kit was checked against the actual implementation rather than only against prose. It is executable as written, with the caveats recorded in section 9.

- **Dates.** The example `2026-12-03.md` is the current Asia/Shanghai day at review time. The kit instructs replacing the filename and `日期` property with the actual local day and requires literal filled dates, not date templates. Old March dates outside AQI model coverage are explicitly avoided.
- **Batch filenames and effective date.** Step 5 (`:43`) requires date-formatted basenames for D7/D8/M5 and states that the filename is only the format gate while the Frontmatter date is the effective query date. `batchPlanner.ts:384` enforces the filename gate before reading Frontmatter; `:520-537` uses the Frontmatter date when present. This closes R1.
- **D1 commands.** D1 correctly requires an active Markdown file for the single-note commands, notes that batch remains visible, and defers the cancel-command check to a running batch. Source matches.
- **D2 basic fill.** Valid data is written; missing AQI is reported as unavailable and is not written as `0` (`noteProcessor.ts:513-517`). Mood and body text are not touched.
- **D3 custom template.** The variables `{{condition}}`, `{{tmin}}`, `{{tmax}}`, `{{aqi}}`, `{{category}}`, `{{primary}}` are the actual supported keys (`noteProcessor.ts:1282-1296`); the settings labels and configurable field names exist (`src/settings.ts:150-177`).
- **D4 offline protection.** Total offline or all four Open-Meteo hosts blocked gives zero writes; one-sided API failure is separately described and is allowed to write the successful field. Disabling/re-enabling the plugin clears the in-memory request cache (`clearRequestQueueCache()` in `onunload`), so cached values cannot mask the offline test.
- **D5 existing value and force refresh.** The note prerequisites are now explicit. The force-refresh command has no confirmation modal (`main.ts:633-641` dispatches directly to `runFill`); only fields with valid data are overwritten; missing AQI is not treated as failure; the location field is not overwritten.
- **D6 conflict window.** The kit allows an honest "未复现冲突窗口" result if the timing window has passed; it does not require a fabricated conflict.
- **D7 batch preview and cancel.** Planning is zero-network (`batchPlanner.ts` contains no `requestUrl`/`fetch`); the preview shows path, date, location, intended fields, request estimate, and skip/conflict reason (`batchPreviewModal.ts:380-416`). The progress modal has a cancel button and states that committed writes are not rolled back (`batchProgressModal.ts:59-62, 110-121`).
- **D8 unload/reload.** Disabling the plugin invalidates the lifecycle generation, closes tracked modals, and clears request caches (`main.ts:565-588`); already committed writes remain.
- **D9 provenance/revert.** The ordered sequence is observable exactly as written: archive auto-update first, then hand edit, then no-previous rollback preview; a post-edit archive update produces the ownership skip because `matchesOwnedValue` runs before date eligibility. The record shape includes writer/schema, value digest, date, and location identity with no plaintext latitude/longitude (`src/types.ts:131-142`, `:216-227`); the 149 synthetic drills cover the real archive write path.
- **M0-M7.** Mobile scenarios reuse the corrected D2/D3/D7 semantics. M6 explicitly says not to assume backgrounding cancels; no background handler exists. M7 limits the signer to tested behavior.
- **Section 5 optional smoke test.** One bounded request pair is proposed, only with explicit authorization; unauthorized stays `NOT_EXECUTED`. No per-request approval loop is imposed.
- **Signature handling.** `platform-signoff.json` keeps all scenarios `NOT_EXECUTED`, requires independent real-device execution, forbids inferring mobile from desktop, and keeps `isDesktopOnly: false` unless the maintainer makes a formal platform decision. No signature or platform waiver is fabricated.

## 5. Rollback runbook

The runbook matches the current implementation:

- Settings schema migration to `1`, unknown top-level key preservation, and fail-closed behavior on higher schema versions match `settingsMigration.ts` and `settingsValidation.ts`.
- City-cache migration stores the pre-migration snapshot in `cityCacheBackup`; `rollbackCityCacheMigration()` exists internally but has no command or settings-page entry. Suppression is session-scoped and reload re-migrates, as documented.
- There is no batch note migration; migrations write `data.json` only.
- Field rollback is single-note, single-field, one-layer `previous`; it requires exact current value equality including whitespace and SHA-256, namespace stability, date/location/template identity, and the city identity digest, then writes `rollbackSuppressedAt` (`provenance.ts:906-933`).
- Ordinary force refresh does not save history; cancel/unload does not undo committed `processFrontMatter` writes; `requestUrl` cannot be aborted; `main.js` is untracked; no telemetry or cloud backup exists.
- Removal rechecks ownership and preserves field values, other records, and unknown keys (`provenanceActions.ts:1308-1327`).
- No one-click city rollback and session-only suppression are documented truthfully.

One non-blocking wording nit is in section 9.

## 6. Evidence cross-check

### 6.1 G6 actual remote CI

The archived evidence in `docs/audit/evidence/g6/remote-continuation/` was checked directly:

- Run `47052895744`: `ci.yml`, event `pull_request`, head `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`, conclusion `success`.
- PR merge checkout `4b3160704b54f42746dae2437f8bd9e57b2d4004` has tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`, equal to the reviewed tree.
- Tests: `393` TypeScript + `15` tooling, `0` failures in both default and `America/Los_Angeles` timezones.
- `npm audit`: `0` vulnerabilities in the logged invocations.
- Artifact `plugin-ci-artifacts` (ID `15693372988`, 80,116 bytes): the archived zip independently hashes to `2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8`, matching the API digest.
- Extracted files match the kit table and `SHA256SUMS.txt`:
  - `main.js` 367,137 bytes, `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`
  - `manifest.json` 314 bytes, `32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df`
  - `styles.css` 2,507 bytes, `7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1`
  - `LICENSE` 1,066 bytes, `20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788`
  - plus `provenance.json` and `SHA256SUMS.txt`
- `release-build.yml` / `actions/attest` remain `NOT_EXECUTED`; no Sigstore claim is made. The documents distinguish the reviewed commit, the reviewed tree, and the PR merge checkout correctly.

### 6.2 G7 original local evidence

`/tmp/diary-g7-evidence/verdict.json` records:

- `technical_verdict`: **PASS** (local/offline/synthetic scope only).
- `overall_verdict`: **BLOCKED** on no signed desktop, iOS, or Android execution.
- Independent probes: AQI 102 + synthetic Vault drills 149 + adversarial 17 = **268 checks, 0 failures**.
- No new P1 product defect.

The documentation preserves that split: G7 technical PASS, G7 overall BLOCKED, release NOT_READY.

## 7. Status, authorization, and historical audit

- G6 is recorded as an actual remote CI PASS (`47052895744`) on the reviewed source, not as a local-only claim.
- Optional `release-build.yml` / `actions/attest` are `NOT_EXECUTED` and unclaimed; no attestation hard gate was invented.
- G7 overall remains BLOCKED on unsigned desktop/iOS/Android. No device signature or overall PASS is fabricated.
- The original G6 BLOCKED verdict is preserved and labeled historical; the P6.2 failed/blocked history remains distinguishable.
- The kit forbids real user Vaults and never presents one as a required G7 test.
- No real-Vault use, merge, tag, publish, login, workflow dispatch, model/account change, or device launch was requested or performed.
- Network authorization is one bounded authorization for the agreed `[NET]` plan, not an artificial per-request approval loop.
- Unperformed or unauthorized steps must remain `NOT_EXECUTED`; the signature section says so explicitly.

## 8. Checks performed

| Check | Method | Result |
| --- | --- | --- |
| Exact diff scope | `git diff --name-status ee3b4f7..5677baa` | **PASS** — exactly 8 allowed docs |
| Final rework scope | `git diff --name-status f4f8da6..5677baa` | **PASS** — exactly 2 docs |
| Runtime/metadata isolation | path-restricted `git diff` | **PASS** — 0 paths |
| Product-tree equality | `git diff 5d459ef..5677baa` excluding docs/README | **PASS** — 0 product paths |
| Whitespace/conflict check | `git diff --check` | **PASS** — exit 0 |
| Signoff JSON | `node JSON.parse` | **PASS** — valid; BLOCKED/NOT_READY; all scenarios NOT_EXECUTED |
| Local links | `node linkcheck.mjs` | **PASS** — 87 checked, 0 unresolved |
| Artifact hashes | `sha256sum` archived zip + extracted files | **PASS** — zip and four installed files match the kit |
| Command visibility and D9 order | source inspection | **PASS** — matches `main.ts`, `noteProcessor.ts`, `settings.ts` |
| Batch filename/date gate | source inspection | **PASS** — matches `batchPlanner.ts` |
| Offline/cancel/background | source inspection | **PASS** — matches `main.ts`, `batchRunner.ts`, `requestQueue.ts` |
| Rollback limits | source inspection | **PASS** — matches settings/city/provenance code, one wording nit |
| G6/G7 evidence | archived verdicts and logs | **PASS** — run ID, tree, tests, audit, and probe totals agree |
| Prior findings | QA1/QA2 verdicts | **PASS** — all 11 closed |
| Business tests | not rerun | **NOT_RUN_BY_DESIGN** — prose-only diff; product unchanged from G6-reviewed `5d459ef` |

Evidence: `git-diff-scope.txt`, `checks.txt`, `source-crosscheck.txt`, `artifact-sha256.txt`, `prior-evidence-summary.json`.

## 9. Findings

No blocking findings.

### G7-DOCS-N1 (nit, non-blocking) — rollback preview wording

- File/line: `docs/rollback-runbook.md:93`
- Summary: The runbook says the operator confirms the field, current value, value to be restored, **date, and location** in the rollback preview. The preview modal actually renders only the field key, current value, and previous value. Date and location are validated internally and can be inspected in the note's Frontmatter, but they are not displayed in the preview.
- Repro: open a note with a rollbackable one-layer `previous` record and run `回滚当前笔记的来源记录（预览后确认）`. `src/main.ts:949-958` builds the modal lines as two static paragraphs plus `${field.fieldKey}：当前「…」→ 恢复「…」`; no date or location line exists. `src/core/provenanceActions.ts:855-891` validates both before the preview is offered.
- Proposed wording (future docs pass only): `预览显示字段、当前值与将恢复的旧值；日期、地点与模板身份由插件按来源记录复核，可在笔记 Frontmatter 中核对。`
- Acceptance impact: none. The rollback safety behavior is correct; this is a wording nit, not a substantive incorrect step, and no automatic rework is requested under the final 2/2 rule.

## 10. Limits and non-execution

- Read-only detached worktree; no tracked edits, commits, self-repair, `STATE` updates, or downstream dispatch.
- No live API, real Vault, device, remote action, login, workflow dispatch, merge, tag, publish, model/account change, or credential access.
- No business tests or builds were rerun for this prose-only diff; the G6 actual CI and G7 local probe evidence are referenced.
- G7 overall remains BLOCKED on the original mandatory device signatures; this is intentionally not a G7-DOCS failure.
- G7-DOCS acceptance is documentation quality only; it does not authorize release or platform use.

## 11. Final verdict

**G7-DOCS: PASS.**

The candidate is exactly the allowed eight-document diff; the final rework 2/2 closes every prior QA1/QA2 finding; the kit and rollback runbook are executable against the actual source order; the G6 remote CI and artifact evidence are accurately reconciled; optional Sigstore remains unclaimed; and the original G7 device gate remains BLOCKED rather than being papered over. The sole finding is a non-blocking wording nit. Stop after delivery.
