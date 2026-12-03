# P6.1 Attempt 2 (Rework Round 1) — Worker Delivery Report

- **Task ID**: `P6.1` (Attempt 2 / Rework Round 1 of max 2)
- **Branch / Worktree**: `audit/p6-1-r1` (`/tmp/diary-p61-r1`)
- **Base SHA (Attempt 1)**: `d1c38e2c1236219a85ca0ca52355fee39defedcb`
- **Original Phase 6 Base SHA**: `8f605972b7aabbf3248f048a2eb8987deb8ced94`
- **Candidate SHA**: `dfa9c3ec8c539b7dd9ed410339979ec54c7a2028` (committed and frozen on isolated branch)
- **Technical Status**: `CANDIDATE_READY` (reviewable doc rework candidate; **NOT** formal `PASS` — pending independent QA and unresolved mandatory human gates)

---

## 1. Changed Paths & Scope Integrity

- **Modified in Rework Round 1 (`d1c38e2..dfa9c3e`)**:
  - [PRD.md](file:///tmp/diary-p61-r1/PRD.md)
  - [README.md](file:///tmp/diary-p61-r1/README.md)
  - [docs/attribution.md](file:///tmp/diary-p61-r1/docs/attribution.md)
  - [docs/maintainer-decisions.md](file:///tmp/diary-p61-r1/docs/maintainer-decisions.md)
  - [docs/privacy.md](file:///tmp/diary-p61-r1/docs/privacy.md)
  - [docs/release-checklist.md](file:///tmp/diary-p61-r1/docs/release-checklist.md)
- **Total Phase 6 Diff (`8f60597..dfa9c3e`)**: Exactly the 7 allowed doc paths (including unchanged [docs/python-maintenance.md](file:///tmp/diary-p61-r1/docs/python-maintenance.md)).
- **Protected Paths Unchanged**: `src/**`, `test/**`, `scripts/**`, `manifest.json`, `package.json`, `package-lock.json`, `versions.json`, `styles.css`, `docs/audit/**`, and no root `LICENSE` created.

---

## 2. Per-Issue Closure Summary

Detailed before/after comparisons with line numbers and primary source citations are recorded in:
- Before state: [before.md](file:///tmp/diary-p61-r1-evidence/before.md)
- After state: [after.md](file:///tmp/diary-p61-r1-evidence/after.md)

| Finding | Severity | Paths Fixed | Closure Summary |
| --- | --- | --- | --- |
| `P61-QA-B1` | medium | `docs/attribution.md`, `README.md` | Corrected AGPLv3+ server license scope to include modifications, distribution, and GNU AGPLv3 Section 13 remote network interaction obligations for modified server software, distinct from CC BY 4.0 data and plugin client license; framed non-acceptance of historical `package.json` `"MIT"` without root `LICENSE`/approval record as a project release-governance gate rather than a legal validity determination. |
| `P61-QA-B2` | medium | `docs/maintainer-decisions.md` | Replaced pejorative `"强传染性开源许可"` with neutral copyleft terminology covering derivative source obligations and AGPLv3 Section 13 network interaction; framed historical `"MIT"` non-acceptance as an operational project governance gate. |
| `P61-QA-B3` | high | `docs/maintainer-decisions.md`, `docs/release-checklist.md`, `docs/attribution.md` | Removed invented perpetual manual-only publish ban; separated current P6.1 mandatory gates, routine factual cleanups (`description` sync, disclosure of existing Open-Meteo non-commercial terms), future P6.2/G6 CI, Phase 7/G7 (`READY_FOR_RELEASE` + mandatory desktop sign-off + mobile sign-offs or explicit `isDesktopOnly: true` choice), and post-READY publish authorization (manual or maintainer-authorized automation). |
| `P61-QA-B4` | medium | `docs/privacy.md`, `README.md` | Documented city aliases/names in skip/refusal `Notice` and `console.warn`, sanitized `OpenMeteoError` vs `toErrorMessage(error)` boundary for unexpected errors, resolved IANA `timezone` transmission on weather/AQI endpoints vs omitted user city aliases, and Obsidian `processFrontMatter` internal file read/re-serialization vs zero direct plugin body reads. |
| `P61-QA-B5` | medium | `PRD.md`, `README.md` | Added `temperature_unit=celsius` to weather query parameters and listed exact AQI query keys (`latitude`, `longitude`, `hourly=...`, `timezone`, `start_date`, `end_date`) matching `src/api/openMeteo.ts:533-541, 604-611`. |
| `P61-QA-B6` | medium | `README.md`, `PRD.md` | Clarified `HJ 633-2026` GB/T 8170 rounding covers daily evaluation concentrations (24h means + `O3` daily max 8h); documented `HJ 633-2012` `O3-8h > 800 µg/m³` fallback to `O3-1h` (capped at IAQI 500 above `1200 µg/m³`) matching `src/core/aqi.ts:496-523, 649-674` and `test/aqi-standards.test.ts:634-652`. |
| `P61-QA-NB1` | minor | `PRD.md` | Moved `### 3.4 来源与生命周期（Phase 4）` before `## 4. 设置面板（Settings Schema）`. |
| `P61-QA-NB2` | info | `docs/maintainer-decisions.md`, `docs/release-checklist.md` | Kept `src/types.ts` `PROVENANCE_WRITER_VERSION = "0.1.0"` unchanged; added future-bump review note if release version exceeds `0.1.0`. |

---

## 3. Actual Validation Checks Executed on Final Candidate (`dfa9c3ec`)

| Check | Exit Code | Result | Evidence |
| --- | --- | --- | --- |
| `npm ci --offline` | `0` | Clean offline install, 0 vulnerabilities | [npm-ci.txt](file:///tmp/diary-p61-r1-evidence/checks/npm-ci.txt) |
| `npm run typecheck` | `0` | `tsc -noEmit -skipLibCheck` passed | [typecheck.txt](file:///tmp/diary-p61-r1-evidence/checks/typecheck.txt) |
| `npm test` | `0` | `393/393` pass, `0` fail, `0` cancelled, `0` skipped (`2876.68ms`) | [test.txt](file:///tmp/diary-p61-r1-evidence/checks/test.txt) |
| `npm run build` | `0` | Production build succeeded | [build.txt](file:///tmp/diary-p61-r1-evidence/checks/build.txt) |
| `sha256sum main.js` | `0` | `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` (matches G5 baseline) | [main.js.sha256](file:///tmp/diary-p61-r1-evidence/checks/main.js.sha256) |
| `uv run -` (bundle + 7-doc link/privacy/term scan) | `0` | `main.js` requires only `['obsidian']`; `7` docs, `34` internal links, `0` broken links, `0` sensitive paths, `0` pejorative terms | [bundle-link-privacy-scan.txt](file:///tmp/diary-p61-r1-evidence/checks/bundle-link-privacy-scan.txt) |
| `uv run -` (`https://www.gnu.org/licenses/agpl-3.0.txt`) | `0` | HTTP `200`, `34,523` bytes saved; plus 17 HTTP 200 captures in `/tmp/diary-p61-qa-evidence/sources/` | [gnu_agplv3.txt](file:///tmp/diary-p61-r1-evidence/sources/gnu_agplv3.txt) |
| `git diff --stat` / `--check` / protected-path diff vs `8f60597` | `0` | Only 7 allowed docs changed; 0 whitespace/EOF issues; 0 source/test/manifest/lockfile/audit edits | [git-diff-stat-phase6.txt](file:///tmp/diary-p61-r1-evidence/checks/git-diff-stat-phase6.txt) |

---

## 4. Genuine Human Acceptance Gaps & Downstream Gates

- **Mandatory P6.1 / Metadata Gates (Unresolved)**:
  1. `D-P6-1`: Root `LICENSE` SPDX identifier, copyright year(s), and copyright holder name.
  2. `D-P6-2`: Non-empty `author` string for `manifest.json` and `package.json` (plus optional `authorUrl` / `fundingUrl`).
  3. `D-P6-3`: Pre-release confirmation to preserve `0.1.0` / `1.5.0` or specify new target `version` / `minAppVersion`.
- **Phase 7 / G7 Platform Sign-Offs**:
  4. `D-P6-4`: Desktop real-device sign-off (always mandatory for desktop release; never replaced by `isDesktopOnly: true`), plus iOS & Android real-device sign-offs (or explicit maintainer decision to set `isDesktopOnly: true`).
- **Post-READY Release Authorization (Not a `READY_FOR_RELEASE` prerequisite)**:
  5. `D-P6-5`: Explicit maintainer authorization after G7 `READY_FOR_RELEASE` to create tag, GitHub Release, and submit to `community.obsidian.md` (manual or explicitly maintainer-authorized automation).
- **Not Executed Here**: Fresh independent QA of `dfa9c3ec`, online `npm audit`, remote GitHub Actions CI (`P6.2`/`G6`), real Vault/live API/device testing (`Phase 7`/`G7`).
