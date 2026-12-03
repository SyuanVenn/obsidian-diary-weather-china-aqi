# P6.1 Attempt 2 (Rework Round 1) — Independent QA & Review Report

- **Task ID / Attempt**: `P6.1` / `attempt 2 (rework_round 1 of max 2)`
- **Reviewed Candidate SHA**: `dfa9c3ec8c539b7dd9ed410339979ec54c7a2028` (readonly detached `/tmp/diary-p61-qa2`)
- **Attempt 1 Base SHA**: `d1c38e2c1236219a85ca0ca52355fee39defedcb`
- **Phase 6 Base SHA**: `8f605972b7aabbf3248f048a2eb8987deb8ced94` (G5 PASS baseline)
- **Technical Verdict**: `PASS` (all 6 attempt-1 blocking defects `P61-QA-B1..B6` and both non-blocking items `NB1..NB2` independently verified closed across the 7 authorized docs, with zero residual factual, legal-precision, or governance-policy defects)
- **Overall Verdict**: `BLOCKED` (mandatory original A15/Phase 6 human decisions remain unresolved: root `LICENSE` and non-empty public `author`; human `BLOCKED` does **not** consume a code/doc rework round; root may integrate the reviewed docs as a partial deliverable with P6.1 remaining blocked on human gates, and must never waive dependency to `P6.2`)

---

## 1. Scope, Build, Test & Inventory Verification

All checks were independently executed on `/tmp/diary-p61-qa2` (`dfa9c3ec8c539b7dd9ed410339979ec54c7a2028`):

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| Git scope & cleanliness | `0` | Clean detached HEAD at `dfa9c3ec8c539b7dd9ed410339979ec54c7a2028`; 6 allowed docs changed in `d1c38e2..dfa9c3e` and 7 allowed docs in `8f60597..dfa9c3e`; `src/**`, `test/**`, `scripts/**`, `manifest.json`, `package.json`, `package-lock.json`, `versions.json`, `styles.css`, `docs/audit/**` untouched; no `LICENSE` created | [git-diff-stat-phase6.txt](file:///tmp/diary-p61-qa2-evidence/checks/git-diff-stat-phase6.txt), [git-diff-stat-r1.txt](file:///tmp/diary-p61-qa2-evidence/checks/git-diff-stat-r1.txt), [protected-paths-diff.txt](file:///tmp/diary-p61-qa2-evidence/checks/protected-paths-diff.txt) |
| `git diff --check 8f60597..dfa9c3e` | `0` | 0 whitespace / EOF errors | [git-diff-check.txt](file:///tmp/diary-p61-qa2-evidence/checks/git-diff-check.txt) |
| `npm ci --offline` | `0` | 19 packages added, audited 20, 0 vulnerabilities (unchanged esbuild `allowScripts` warning) | [npm-ci.txt](file:///tmp/diary-p61-qa2-evidence/checks/npm-ci.txt) |
| `npm run typecheck` | `0` | `tsc -noEmit -skipLibCheck` passed | [typecheck.txt](file:///tmp/diary-p61-qa2-evidence/checks/typecheck.txt) |
| `npm test` | `0` | `393/393` pass, `0` fail, `0` cancelled, `0` skipped (`2893.29ms`) | [test.txt](file:///tmp/diary-p61-qa2-evidence/checks/test.txt) |
| `npm run build` | `0` | `tsc -noEmit -skipLibCheck && node esbuild.config.mjs production` passed | [build.txt](file:///tmp/diary-p61-qa2-evidence/checks/build.txt) |
| `sha256sum main.js` & bundle scan | `0` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (matches G5 baseline); `main.js` requires only `['obsidian']` | [main.js.sha256](file:///tmp/diary-p61-qa2-evidence/checks/main.js.sha256), [bundle-link-privacy-scan.txt](file:///tmp/diary-p61-qa2-evidence/checks/bundle-link-privacy-scan.txt) |
| Internal links & sensitive-path/term scan (`uv run -`) | `0` | 7 docs, 34 internal links, 0 broken links, 0 private paths, 0 pejorative copyleft phrases | [bundle-link-privacy-scan.txt](file:///tmp/diary-p61-qa2-evidence/checks/bundle-link-privacy-scan.txt) |
| Python inventory & `uv` execution | `0` | No product Python entrypoints (`NA`); `weather.py` deletion in `cfd9038c` confirmed authorized in `docs/audit/phase-0-report.md:115` & `issue-register.md`; archived stdlib-only `protocol-walkthrough.py` runs cleanly via `uv run` | [python-inventory.txt](file:///tmp/diary-p61-qa2-evidence/checks/python-inventory.txt), [python-walkthrough.txt](file:///tmp/diary-p61-qa2-evidence/checks/python-walkthrough.txt) |
| `src/` IO/network/logging grep audit | `0` | 0 `vault.read`/`cachedRead`/`fetch`/`XHR`/`WebSocket` in `src/`; all `Notice`/`console`/`toErrorMessage`/`processFrontMatter` sites verified | [src-privacy-grep.txt](file:///tmp/diary-p61-qa2-evidence/checks/src-privacy-grep.txt) |
| Official primary sources (read-only HTTPS) | `0` | `18/18` primary sources HTTP `200` on `2026-12-02 UTC` (including GNU AGPLv3 full text SHA-256 `0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0`) | [sources/index.json](file:///tmp/diary-p61-qa2-evidence/sources/index.json), [gnu_agplv3.txt](file:///tmp/diary-p61-qa2-evidence/sources/gnu_agplv3.txt) |
| Online `npm audit` / remote CI | `null` | Not executed (`P6.2` / `G6` scope) | — |
| Real Vault / Desktop / iOS / Android / Sync / Live Open-Meteo | `null` | Not executed (prohibited in `P6.1`; deferred to `Phase 7` / device sign-offs) | — |

---

## 2. Independent Closure of Attempt-1 Blockers (`P61-QA-B1`..`B6`) & Non-Blocking Items

1. **`P61-QA-B1` — CLOSED (`docs/attribution.md:3,8-9,31-32,42`, `README.md:241`)**:
   - Verified against [gnu_agplv3.txt](file:///tmp/diary-p61-qa2-evidence/sources/gnu_agplv3.txt) Section 13 (lines 540–559) and Open-Meteo Licence (`CC BY 4.0` data vs `AGPLv3+` server software). `docs/attribution.md:8` accurately states AGPLv3+ governs Open-Meteo's server software modifications, distribution, and remote network interaction Corresponding Source obligations for modified server software, distinct from CC BY 4.0 API data and the plugin's client license.
   - `docs/attribution.md:9` and `README.md:241` explicitly frame rejecting historical `package.json` `"license": "MIT"` without a root `LICENSE` or written selection as a project release-governance constraint rather than a legal determination on metadata validity.
   - `docs/attribution.md:3, 31-32, 42` remove fabricated product-monetization gate wording and describe existing non-commercial Open-Meteo terms factually.

2. **`P61-QA-B2` — CLOSED (`docs/maintainer-decisions.md:6,12`)**:
   - Replaced `"强传染性开源许可"` in `D-P6-1` Option C with neutral copyleft terminology (`著佐权（Copyleft / 互惠型）开源许可...`) accurately noting derivative source obligations and AGPL-3.0 Section 13 remote network interaction obligations.
   - Line 6 explicitly frames declining historical `package.json` `"MIT"` without a root `LICENSE` or written approval as an operational project governance gate, not a copyright or legal-effect ruling.

3. **`P61-QA-B3` — CLOSED (`docs/maintainer-decisions.md:14-16,18-23,30-44`, `docs/release-checklist.md:27-32,46-68`, `docs/attribution.md:3,31-32,42`)**:
   - Removed the invented perpetual manual-only publish ban; `docs/release-checklist.md:66-68` and `docs/maintainer-decisions.md:16, 44` state that the engineering pipeline stops at `READY_FOR_RELEASE` (`G7`), automated tools must not push/tag/release/submit without explicit maintainer authorization, and post-READY release execution may be manual OR via maintainer-authorized automation.
   - `docs/release-checklist.md:46-68` cleanly separates current P6.1/metadata landing (`4.1`), future P6.2/G6 CI + online `npm audit` + attestations (`4.2`), Phase 7/G7 independent audit + device sign-offs stopping at `READY_FOR_RELEASE` (`4.3`), and post-READY publish (`4.4`).
   - Preserving `0.1.0` / `1.5.0` explicitly requires no invented policy (`docs/maintainer-decisions.md:14`, `docs/release-checklist.md:27-28`); routine `description` sync (`HJ 633-2012` -> `HJ 633-2026 / HJ 633-2012`) and factual Open-Meteo non-commercial terms disclosure are classified as non-policy cleanups/disclosures in `docs/maintainer-decisions.md` Section 2.
   - `D-P6-4` and `docs/release-checklist.md:60-63` state clearly that desktop real-device testing is ALWAYS mandatory for desktop release and NEVER replaced by `isDesktopOnly: true`, and dropping mobile requires an explicit maintainer scope choice.

4. **`P61-QA-B4` — CLOSED (`docs/privacy.md:9,18-20,67,74`, `README.md:177-179,181`)**:
   - Independently verified against `src/core/noteProcessor.ts:431,714,1619,1675,1749-1751`, `src/core/provenanceActions.ts:326,696,1138,1290,1414`, `src/main.ts:701,705,722,725,795,805,1230,1234,1255,1258`, `src/core/batchRunner.ts:330,342`, `src/ui/citySearchModal.ts:136,191`, `src/api/openMeteo.ts:56-58,295,306,390,538,608`, and `src/core/autoFillReadiness.ts:482-486`.
   - `docs/privacy.md:74` accurately discloses `file.path`, field names, city aliases/names on skip/refusal notices and `console.warn`, sanitized `OpenMeteoError` messages, and the `toErrorMessage(error)` boundary for unexpected non-`OpenMeteoError` exceptions while plugin code never actively writes coordinates, full URLs, upstream error bodies, or note bodies.
   - `docs/privacy.md:18-20` and `README.md:177-179` clarify that weather/archive/air-quality omit user city aliases while sending the resolved IANA `timezone` ID.
   - `docs/privacy.md:9, 67` and `README.md:181` clarify that plugin code never calls `vault.read`/`cachedRead` or reads/uploads note bodies, while Obsidian's `app.fileManager.processFrontMatter` internally reads and re-serializes the note file on write.

5. **`P61-QA-B5` — CLOSED (`PRD.md:32,40`, `README.md:177-179`)**:
   - Independently verified against `src/api/openMeteo.ts:533-541, 604-611`: `PRD.md:32` includes `temperature_unit=celsius`; `PRD.md:40` lists exact AQI query keys (`latitude`, `longitude`, `hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`, `timezone`, `start_date`, `end_date`); `README.md:177-179` matches.

6. **`P61-QA-B6` — CLOSED (`README.md:146-147,161`, `PRD.md:41,50,60`)**:
   - Independently verified against `src/core/aqi.ts:258-260,496-535,649-701` and `test/aqi-standards.test.ts:634-669`: `HJ 633-2026` GB/T 8170 rounding covers daily evaluation concentrations (24h means + `O3` daily max 8h), and under `HJ 633-2012`, `O3-8h > 800 µg/m³` is marked `missing` and falls back to `O3-1h` (capped at IAQI `500` above `1200 µg/m³`).

7. **Non-Blocking Items (`NB1`, `NB2`)**:
   - `NB1` (`PRD.md:110-125`): `### 3.4 来源与生命周期（Phase 4）` moved out of Section 4 into Section 3.
   - `NB2` (`src/types.ts:226`): `PROVENANCE_WRITER_VERSION = "0.1.0"` kept unchanged, with future version-bump review noted in `docs/maintainer-decisions.md:14,33` and `docs/release-checklist.md:51`.
   - New minor observation `P61-QA2-NB1` (non-blocking info): `PRD.md:10` carries a pre-existing markdown backtick/bold typo (`**禁止使用原生 \`fetch\` 或 \`axios**\``) from `8f60597`.

---

## 3. Mandatory Human Gates Blocking Formal `PASS` (No Rework Consumed)

- **Mandatory P6.1 / Metadata Gates (`BLOCKED` until supplied)**:
  1. **HD-1 (`D-P6-1`)**: Root `LICENSE` SPDX identifier, copyright year(s), and copyright holder name.
  2. **HD-2 (`D-P6-2`)**: Non-empty public `author` string in `manifest.json` and `package.json` (plus optional `authorUrl` / `fundingUrl`).
- **Pre-Release / Downstream Gates (Separated from P6.1)**:
  - **HD-3 (`D-P6-3`)**: Confirm preserving `0.1.0` / `1.5.0` or specify target `version` / `minAppVersion` before release.
  - **P6.2 / G6**: GitHub Actions CI workflow (minimal permissions, pinned SHAs, PR isolation, separate release workflow), online `npm audit`, clean build provenance/attestations, and actual remote CI pass.
  - **Phase 7 / G7 (`HD-4`)**: Independent A01–A17 audit, synthetic Vault upgrade/cancel/rollback/downgrade drills, mandatory Desktop real-device sign-off + iOS/Android real-device sign-offs (or explicit `isDesktopOnly: true` scope choice); stops at `READY_FOR_RELEASE`.
  - **Post-READY Release (`HD-5`)**: Explicit maintainer authorization after G7 `READY_FOR_RELEASE` for tag, GitHub Release, and `community.obsidian.md` submission (manual or maintainer-authorized automation).
