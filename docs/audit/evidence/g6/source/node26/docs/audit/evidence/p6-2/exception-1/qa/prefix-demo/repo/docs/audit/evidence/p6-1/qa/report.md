# P6.1 Attempt 1 — Independent QA & Review Report

- **Task ID / Attempt**: `P6.1` / `attempt 1`
- **Reviewed Candidate SHA**: `d1c38e2c1236219a85ca0ca52355fee39defedcb` (detached clean checkout `/tmp/diary-p61-qa`)
- **Base SHA**: `8f605972b7aabbf3248f048a2eb8987deb8ced94` (G5 PASS baseline)
- **Technical Verdict**: `FAIL` (factual, legal-precision, and release-governance defects in authorized docs; root can dispatch targeted doc rework immediately without waiting for license/author choices)
- **Overall Verdict**: `FAIL`

---

## 1. Scope, Build, Test & Inventory Verification

All repository checks were re-executed independently from `/tmp/diary-p61-qa`:

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| Git scope & cleanliness | `0` | Clean detached HEAD at `d1c38e2c...`; only 7 allowed docs changed (`PRD.md`, `README.md`, `docs/attribution.md`, `docs/maintainer-decisions.md`, `docs/privacy.md`, `docs/python-maintenance.md`, `docs/release-checklist.md`); `src/**`, `test/**`, `scripts/**`, `package.json`, `package-lock.json`, `manifest.json`, `versions.json`, `styles.css`, `docs/audit/**` untouched; no `LICENSE` created | [git-diff-stat.txt](/tmp/diary-p61-qa-evidence/checks/git-diff-stat.txt), [git-status.txt](/tmp/diary-p61-qa-evidence/checks/git-status.txt) |
| `git diff --check` | `0` | 0 whitespace / EOF errors | [git-diff-check.txt](/tmp/diary-p61-qa-evidence/checks/git-diff-check.txt) |
| `npm ci --offline` | `0` | 19 packages added, audited 20, 0 vulnerabilities (unchanged esbuild `allowScripts` warning) | [npm-ci.txt](/tmp/diary-p61-qa-evidence/checks/npm-ci.txt) |
| `npm run typecheck` | `0` | `tsc -noEmit -skipLibCheck` passed | [typecheck.txt](/tmp/diary-p61-qa-evidence/checks/typecheck.txt) |
| `npm test` | `0` | `393/393` pass, `0` fail, `0` skipped (`2781.94ms`) | [test.txt](/tmp/diary-p61-qa-evidence/checks/test.txt) |
| `npm run build` | `0` | `main.js` built cleanly (Node `v26.13.1`, npm `12.2.3`) | [build.txt](/tmp/diary-p61-qa-evidence/checks/build.txt) |
| `sha256sum main.js` & bundle scan | `0` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (matches G5 baseline); unique `require(...)` in `main.js` is only `require("obsidian")` | [main.js.sha256](/tmp/diary-p61-qa-evidence/checks/main.js.sha256), [bundle-scan.txt](/tmp/diary-p61-qa-evidence/checks/bundle-scan.txt) |
| Internal link & sensitive-path scan (`uv run -`) | `0` | 7 docs, 35 internal links, 0 errors, 0 private paths/secrets | [link-and-privacy-scan.txt](/tmp/diary-p61-qa-evidence/checks/link-and-privacy-scan.txt) |
| Python inventory & `uv` verification | `0` | No product Python entrypoints (`NA`); `weather.py` deletion in `cfd9038c` confirmed authorized by maintainer in `docs/audit/phase-0-report.md` & `issue-register.md`; only archived stdlib-only `docs/audit/evidence/p4-1/attempt-3/qa/protocol-walkthrough.py` remains and executes cleanly under `uv run` | [python-inventory.txt](/tmp/diary-p61-qa-evidence/checks/python-inventory.txt), [python-walkthrough.txt](/tmp/diary-p61-qa-evidence/checks/python-walkthrough.txt) |
| Official primary sources (read-only HTTPS) | `0` | All 17 Open-Meteo, CAMS/C3S, GeoNames, and Obsidian developer documentation URLs retrieved HTTP 200 on `2026-12-02 UTC` | [sources/index.json](/tmp/diary-p61-qa-evidence/sources/index.json) |
| Online `npm audit` / remote CI | `null` | Not executed (`P6.2` / `G6` scope) | — |
| Real Vault / Desktop / iOS / Android / Sync / Live Open-Meteo | `null` | Not executed (prohibited in `P6.1`; deferred to `Phase 7` / device sign-offs) | — |

---

## 2. Independent Source-to-Claim & Official-Source Verification

Independent reading of `src/api/{openMeteo,requestQueue}.ts`, `src/core/{aqi,noteProcessor,autoFillReadiness,batchPlanner,batchRunner,cityCache,provenance,provenanceActions,settingsValidation}.ts`, `src/settings.ts`, `src/types.ts`, `src/ui/*`, `src/main.ts`, and `test/aqi-standards.test.ts` confirmed:
- Exactly 4 HTTPS Open-Meteo endpoints exist via Obsidian `requestUrl`; zero `fetch`, `XMLHttpRequest`, `WebSocket`, `app.vault.read`, `app.vault.cachedRead`, or telemetry URLs in `src/`.
- Default switches (`autoFillOnCreate: false`, `provenanceEnabled: false`, `autoUpdateWeatherArchive: false`, `autoUpdateAqiArchive: false` disabled in UI), `diary_weather_meta` provenance namespace (no plaintext coordinates), `data.json` persistence (`savedLocations`, `cityRecords`, `cityAliases`, `cityCacheVersion`, `cityCacheBackup`, `settingsSchemaVersion`, unknown key preservation), `RequestQueue` cache TTL/LRU/unload clear (`300_000ms`, `64` entries, `onunload()`), non-abort of `requestUrl`, single-candidate-only geocoding auto-cache (`candidates.length === 1`), 8 registered commands, and existing cache-clearing paths are accurately described overall.
- Open-Meteo official terms (`non-commercial use only`, `<10,000/day`, `5,000/hour`, `600/min`, `300,000/month`, `CC BY 4.0`, 90-day webserver log deletion for IP/coordinates), CAMS/C3S/GeoNames attribution, and Obsidian `Manifest`/`Versions`/`Submit`/`Developer policies`/`Submission requirements` were independently verified HTTP 200.

However, the audit identified **6 blocking defects** across the 7 changed documents.

---

## 3. Blocking Findings (Require Targeted Doc Rework)

### `P61-QA-B1` (medium) — `docs/attribution.md` restricts AGPLv3+ server license scope to distribution/self-hosting only
- **Owned path**: `docs/attribution.md` (`lines 8–9`)
- **Actual**: Line 8 states `Open-Meteo 服务端源码许可（AGPLv3+）：仅约束 Open-Meteo 服务端软件本身的源码分发与自托管`.
- **Why it blocks**: GNU AGPLv3+ also covers modified server software made available over a computer network (AGPLv3 Section 13 remote network interaction), not merely distribution/self-hosting. Additionally, line 9 should frame non-acceptance of historical `package.json` `"MIT"` as a project release-governance constraint rather than sounding like a legal validity determination.
- **Expected fix**: State accurately that AGPLv3+ governs Open-Meteo's server software (including modifications, distribution, and remote network interaction under AGPLv3+ terms), distinct from the CC BY 4.0 data license and this client plugin's own license; clarify line 9 as a governance gate.

### `P61-QA-B2` (medium) — `docs/maintainer-decisions.md` uses pejorative `"强传染性"` legal shorthand
- **Owned path**: `docs/maintainer-decisions.md` (`lines 6, 12`)
- **Actual**: `D-P6-1` Option C writes `**选项 C（GPL-3.0 / AGPL-3.0）**：强传染性开源许可；`.
- **Why it blocks**: Uses pejorative legal shorthand (`strong contagion` / `强传染性`). Line 6 should also clarify that treating historical `package.json` `"MIT"` as unapproved is an operational governance constraint, not a legal determination.
- **Expected fix**: Replace `"强传染性开源许可"` with neutral accurate terminology (e.g., `著佐权（Copyleft / 互惠型）开源许可：要求衍生作品（AGPL 亦含经网络提供修改版交互服务）按相同许可开源`), and state explicitly in line 6 that historical `MIT` non-acceptance is a project governance gate.

### `P61-QA-B3` (high) — `docs/release-checklist.md` and `docs/maintainer-decisions.md` invent permanent automation ban, misclassify routine factual fixes as human gates, and conflate post-READY approval
- **Owned paths**: `docs/release-checklist.md` (`lines 29, 49, 51–55`), `docs/maintainer-decisions.md` (`lines 14–16`)
- **Actual**:
  1. `docs/release-checklist.md:55` states `（仅维护者本人手动操作，禁止任何自动化工具代为推送或发布）` — inventing a permanent human-only ban rather than prohibiting unapproved automatic tag/push/publish while allowing later maintainer-authorized automation.
  2. `docs/maintainer-decisions.md:16` (`D-P6-5`) and `docs/release-checklist.md:55` mix post-`READY_FOR_RELEASE` tag/GitHub Release/submit approval into pre-READY blockers.
  3. `docs/maintainer-decisions.md:14` (`D-P6-3` item 3) and `docs/release-checklist.md:29` turn ordinary factual `description` sync (`HJ 633-2012` -> `HJ 633-2026 / HJ 633-2012`) into a maintainer policy approval gate; `D-P6-4` frames factual disclosure of existing Open-Meteo non-commercial terms as selecting a product monetization strategy.
  4. `docs/release-checklist.md:53–54` (`（或调整 isDesktopOnly）`) does not clearly separate mandatory desktop sign-off from the platform-scope decision to drop mobile (`isDesktopOnly: true`).
- **Expected fix**:
  1. Remove the invented permanent automation ban in `docs/release-checklist.md:55`; state that automated tools must not automatically tag/push/publish without explicit maintainer authorization, and post-READY release execution may be manual or explicitly maintainer-authorized.
  2. Separate `READY_FOR_RELEASE` (`G7`) from post-READY tag/GitHub Release/Obsidian submission approval.
  3. Keep `human_decisions` strictly to mandatory choices (`LICENSE`/SPDX/copyright holder, `author`, confirming/changing `version`/`minAppVersion`, platform sign-offs / `isDesktopOnly` scope choice), noting `description` sync is routine factual cleanup (deferred only by P6.1 `allowed_paths`) and non-commercial disclosure is factual terms documentation.
  4. Clarify desktop real-device sign-off is always required for desktop release and cannot be bypassed by setting `isDesktopOnly: true`.

### `P61-QA-B4` (medium) — `docs/privacy.md` logging/Notice claim omits city aliases & `toErrorMessage`, plus timezone / `processFrontMatter` precision
- **Owned path**: `docs/privacy.md` (`lines 9, 18–20, 74`)
- **Actual**:
  1. Line 74 states `界面 Notice 与控制台日志（console.warn / console.error）仅记录笔记路径（file.path）、字段名、脱敏后的错误类别或跳过原因`, contradicting `src/core/noteProcessor.ts:431` (`已跳过城市「${locationName}」…`), `src/core/provenanceActions.ts:326` (`地点「${alias}」不在城市缓存中…`), and `src/main.ts:722,725,795,805,1230,1234,1254,1258` / `src/core/batchRunner.ts:330,342` (which include city aliases/names and `toErrorMessage(error)`).
  2. Lines 18–20 omit that while user city aliases are not sent to forecast/archive/air-quality endpoints, the resolved IANA `timezone` ID (e.g., `Asia/Shanghai`) IS sent.
  3. Line 9 omits that while plugin code never calls `vault.read`/`cachedRead`, `app.fileManager.processFrontMatter` delegates reading and re-serializing the note file on disk to Obsidian internally.
- **Expected fix**: Update lines 9, 18–20, and 74 to match actual `src/` behavior verbatim.

### `P61-QA-B5` (medium) — `PRD.md` omits `temperature_unit=celsius` from weather request parameters
- **Owned path**: `PRD.md` (`lines 32, 40`)
- **Actual**: `PRD.md:32` omits `temperature_unit=celsius` actually sent by `fetchWeather` (`src/api/openMeteo.ts:537`).
- **Expected fix**: Include `temperature_unit=celsius` in `PRD.md:32` (and list explicit parameter keys `latitude`, `longitude`, `hourly=...`, `timezone`, `start_date`, `end_date` in `PRD.md:40`).

### `P61-QA-B6` (medium) — `README.md` / `PRD.md` AQI rounding scope & `HJ 633-2012` O3 > 800 cap inaccuracy
- **Owned paths**: `README.md` (`lines 146, 161`), `PRD.md` (`line 50`)
- **Actual**:
  1. `README.md:146` says `日均值按 GB/T 8170...`, whereas `src/core/aqi.ts:497` also rounds `O3` daily max 8-hour concentration via `roundHalfEven(max8h, 0)`.
  2. `README.md:161` and `PRD.md:50` state unconditionally `超过最高断点时取最高档位上限`, omitting `src/core/aqi.ts:511-523` where under `HJ 633-2012`, `O3` 8h `> 800 µg/m³` is marked `missing` (not capped at 300) and falls back to `O3-1h`.
- **Expected fix**: Clarify `日评价浓度` (including O3 8h max) in `README.md:146` and document the `HJ 633-2012` `O3 > 800` fallback exception in `README.md:161` and `PRD.md:50`.

---

## 4. Non-Blocking Findings

- **`P61-QA-NB1` (minor)**: `PRD.md:138` places `### 3.4 来源与生命周期（Phase 4）` under `## 4. 设置面板（Settings Schema）` (heading numbering quirk).
- **`P61-QA-NB2` (info)**: `src/types.ts:226` defines `PROVENANCE_WRITER_VERSION = "0.1.0"`, which should be checked alongside `manifest.json`/`package.json` if the maintainer bumps the release version later.

---

## 5. Mandatory Human Decisions vs. Downstream Future Gates

### Mandatory Human Decisions (Pending Maintainer Input)
1. **HD-1 (blocks release / formal P6.1 PASS)**: Root `LICENSE` SPDX identifier, copyright year(s), and copyright holder name (treating historical `package.json` `"MIT"` as unapproved is our operational gate).
2. **HD-2 (blocks release / formal P6.1 PASS)**: Non-empty public `author` string for `manifest.json` & `package.json` (plus optional `authorUrl` / `fundingUrl`).
3. **HD-3 (confirm before release)**: Confirm preserving `version: "0.1.0"` & `minAppVersion: "1.5.0"` or specify target release version / `minAppVersion` (ordinary `description` factual sync is routine cleanup, not a policy gate).
4. **HD-4 (blocks corresponding platform release)**: Real-device Desktop sign-off, and either iOS/Android real-device sign-offs or explicit maintainer choice to restrict to `isDesktopOnly: true`.
5. **HD-5 (Post-READY, after G7)**: Explicit authorization for `git tag`, GitHub Release, and `community.obsidian.md` submission (manual or maintainer-authorized automation).

### Future Downstream Gates (Separated from P6.1)
- **Metadata application**: Write root `LICENSE` and update `manifest.json`, `package.json`, `versions.json` (plus `description` factual sync) once HD-1..HD-3 are supplied.
- **P6.2**: GitHub Actions CI workflow (minimal permissions `contents: read`, pinned action SHAs, PR isolation, separate release workflow), online `npm audit`, clean build provenance/attestations and final checksums.
- **G6**: Independent Phase 6 gate requiring real remote CI execution and pass (local build/test is not equivalent).
- **Phase 7 / G7**: Independent A01–A17 audit, synthetic Vault upgrade/cancel/rollback/downgrade drills, real-device sign-offs; stops at `READY_FOR_RELEASE`.
