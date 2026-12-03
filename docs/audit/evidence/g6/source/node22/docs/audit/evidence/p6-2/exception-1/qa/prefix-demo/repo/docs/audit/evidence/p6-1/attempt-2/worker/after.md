# P6.1 Attempt 2 (Rework Round 1) — After-State Issue Closure & Evidence

- **Attempt 1 Base**: `d1c38e2c1236219a85ca0ca52355fee39defedcb`
- **Original Phase 6 Base**: `8f605972b7aabbf3248f048a2eb8987deb8ced94`
- **Modified Paths (6 of 7 allowed docs)**: `README.md`, `PRD.md`, `docs/attribution.md`, `docs/maintainer-decisions.md`, `docs/privacy.md`, `docs/release-checklist.md` (`docs/python-maintenance.md` inspected and retained unchanged as already accurate).

---

## Issue Closure Matrix

### B1 (`P61-QA-B1`, medium) — `docs/attribution.md` (and cross-doc `README.md`)
- **Before (`d1c38e2`)**:
  - `docs/attribution.md:8` restricted Open-Meteo server AGPLv3+ scope solely to source distribution and self-hosting (`仅约束 Open-Meteo 服务端软件本身的源码分发与自托管`), omitting Section 13 remote network interaction obligations for modified servers.
  - `docs/attribution.md:9` and `README.md:241` lacked explicit framing that declining historical `package.json` `"MIT"` without a root `LICENSE` and recorded selection is a project release-governance gate rather than a legal validity ruling.
  - `docs/attribution.md:3, 32, 42` also referred to pending `产品条款策略` / `对外发布定位的条款决策`.
- **After**:
  - `docs/attribution.md:8`: Explicitly states AGPLv3+ governs Open-Meteo's server software modifications, distribution, and remote network interaction source-disclosure obligations for modified servers (referencing GNU AGPLv3 Section 13), and is independent of the API data CC BY 4.0 license and this plugin's client license.
  - `docs/attribution.md:9` & `README.md:241`: Clarify that declining historical `package.json` `"MIT"` without a root `LICENSE` or written maintainer selection is a **project release-governance gate**, not a legal determination on metadata validity.
  - `docs/attribution.md:3, 31-32, 42`: Remove fabricated product-monetization decision language; note AGPLv3+ Section 13 on modified self-hosted servers and frame non-commercial disclosure as factual reporting of current code and upstream terms.
- **Primary Source References**:
  - `/tmp/diary-p61-qa-evidence/sources/openmeteo_licence.txt:108-138` (`https://open-meteo.com/en/licence`, HTTP 200)
  - `/tmp/diary-p61-r1-evidence/sources/gnu_agplv3.txt:540-559` (`https://www.gnu.org/licenses/agpl-3.0.txt`, Section 13, HTTP 200)

### B2 (`P61-QA-B2`, medium) — `docs/maintainer-decisions.md`
- **Before (`d1c38e2`)**:
  - `docs/maintainer-decisions.md:12` Option C used pejorative shorthand `强传染性开源许可`.
  - `docs/maintainer-decisions.md:6` lacked explicit framing that declining historical `package.json` `"MIT"` is an operational governance constraint rather than a legal determination.
- **After**:
  - `docs/maintainer-decisions.md:12` Option C: Replaced with neutral accurate copyleft terminology (`著佐权（Copyleft / 互惠型）开源许可，要求衍生作品按相同许可提供源码（其中 AGPL-3.0 第 13 条还涵盖经由计算机网络向用户提供修改版远程交互服务时的对应源码提供义务）`).
  - `docs/maintainer-decisions.md:6`: Explicitly frames non-acceptance of unapproved historical `package.json` `"MIT"` as a project operational governance gate, not a legal determination on copyright/license validity.
- **Primary Source / Governance References**:
  - `/tmp/diary-p61-r1-evidence/sources/gnu_agplv3.txt:540-559`
  - `docs/audit/orchestration/ORCHESTRATOR.md:6`

### B3 (`P61-QA-B3`, high) — `docs/maintainer-decisions.md` & `docs/release-checklist.md` (and cross-doc `docs/attribution.md`)
- **Before (`d1c38e2`)**:
  - `docs/release-checklist.md:55` invented a perpetual manual-only ban (`仅维护者本人手动操作，禁止任何自动化工具代为推送或发布`).
  - `docs/maintainer-decisions.md:16` (`D-P6-5`) and `docs/release-checklist.md:48-55` conflated post-`READY_FOR_RELEASE` release/tag/submit authorization with pre-READY blockers and mixed P6.1, P6.2/G6, G7, and post-READY steps.
  - `docs/maintainer-decisions.md:14` (`D-P6-3` item 3) and `docs/release-checklist.md:29` turned ordinary factual `description` sync (`HJ 633-2012` -> `HJ 633-2026 / HJ 633-2012`) into a human policy gate; `D-P6-4` framed factual API-terms disclosure as a product monetization policy choice.
  - `docs/release-checklist.md:53-54` (`（或调整 isDesktopOnly）`) risked implying `isDesktopOnly: true` could bypass desktop testing or drop mobile without explicit choice.
- **After**:
  - `docs/release-checklist.md:66-68` & `docs/maintainer-decisions.md:16, 44`: Removed the perpetual automation ban; explicitly state that the engineering pipeline stops at `READY_FOR_RELEASE` (`G7`), automated tools must not push/tag/release/submit without explicit maintainer authorization, and after `READY_FOR_RELEASE` the maintainer may execute release manually OR explicitly authorize release automation.
  - `docs/release-checklist.md:46-68`: Clearly separates `4.1` current P6.1 gates + subsequent metadata landing, `4.2` future P6.2/G6 remote CI + online `npm audit` + clean attestations, `4.3` Phase 7/G7 independent audit + platform device sign-offs (`READY_FOR_RELEASE`), and `4.4` Post-READY publish authorization.
  - `docs/maintainer-decisions.md:14, 18-23` & `docs/release-checklist.md:27-32`: Preserves existing `0.1.0` / `1.5.0` without inventing a new policy (only confirming keeping or changing before release, plus future-bump note for `PROVENANCE_WRITER_VERSION`), moves ordinary factual `description` sync and factual disclosure of Open-Meteo's existing free non-commercial API terms into Section 2 (`无需额外政策拍板的常规事实性清理与披露`), and keeps `human_decisions` (`D-P6-1`..`D-P6-5`) strictly to genuine maintainer inputs.
  - `docs/maintainer-decisions.md:15` (`D-P6-4`) & `docs/release-checklist.md:60-63`: Explicitly state that desktop real-device testing is ALWAYS mandatory for desktop release and is NEVER replaced by setting `isDesktopOnly: true`; dropping mobile support requires an explicit maintainer choice to change `isDesktopOnly` to `true`.
- **Policy / Source References**:
  - `docs/audit/orchestration/ORCHESTRATOR.md:6, 16`; `docs/audit/orchestration/AGENTS-remediation.md:13`; `docs/audit/orchestration/TASKS.md` Phase 6–7
  - `/tmp/diary-p61-qa-evidence/sources/obsidian_release_gha_md.md` (Obsidian official GitHub Actions release guide)
  - `manifest.json:4-8`, `package.json:3-4, 17-18`, `versions.json:2`, `src/types.ts:226`

### B4 (`P61-QA-B4`, medium) — `docs/privacy.md` (and cross-doc `README.md`)
- **Before (`d1c38e2`)**:
  - `docs/privacy.md:9` and `docs/privacy.md:67` omitted that `app.fileManager.processFrontMatter` delegates disk file read and re-serialization to Obsidian internally.
  - `docs/privacy.md:18-20` and `README.md:177-179` omitted that `forecast`, `archive`, and `air-quality` DO send the resolved city's IANA `timezone` identifier (while omitting user city alias text).
  - `docs/privacy.md:74` inaccurately claimed `Notice` and `console.warn` / `console.error` only record path/field/sanitized category/skip reason, omitting city aliases in skip/refusal notices & logs and `toErrorMessage(error)` on unexpected non-`OpenMeteoError` exceptions.
- **After**:
  - `docs/privacy.md:9, 67` & `README.md:181`: Clarify that plugin source code never calls `vault.read`/`cachedRead` and never reads/uploads note bodies, while `processFrontMatter` internally reads and re-serializes the note file via Obsidian on write.
  - `docs/privacy.md:18-20` & `README.md:177-179`: Clarify that `forecast`, `archive`, and `air-quality` omit user-entered city aliases/names, but DO send the resolved IANA `timezone` ID (e.g., `Asia/Shanghai`), which can incidentally reflect region/city.
  - `docs/privacy.md:74`: Accurately documents that `Notice` and console logs include `file.path`, field names, city alias/name on city-skip and provenance-adoption-refusal notices (`已跳过城市「...」`, `地点「...」不在城市缓存中`), sanitized `OpenMeteoError` messages (no coordinates, full URLs, or upstream error bodies), and `toErrorMessage(error)` for unexpected non-`OpenMeteoError` exceptions (where plugin code cannot guarantee arbitrary external `Error.message` contents), while plugin code never actively logs coordinates, full request URLs, upstream HTTP error bodies, or note body content.
- **Code References**:
  - `src/core/noteProcessor.ts:431, 714, 1619, 1675, 1749-1751`
  - `src/core/provenanceActions.ts:326, 696, 1138, 1290, 1414`
  - `src/main.ts:701, 705, 722, 725, 795, 805, 1230, 1234, 1255, 1258`
  - `src/core/batchRunner.ts:330, 342`; `src/ui/citySearchModal.ts:136, 191`
  - `src/api/openMeteo.ts:56-58, 295, 306, 390, 538, 608`

### B5 (`P61-QA-B5`, medium) — `PRD.md` (and cross-doc `README.md`)
- **Before (`d1c38e2`)**:
  - `PRD.md:32` omitted `temperature_unit=celsius` in weather query parameters; `PRD.md:40` summarized AQI parameters without listing exact query keys (`latitude`, `longitude`, `hourly=...`, `timezone`, `start_date`, `end_date`); `README.md:177-179` omitted exact weather/AQI query parameters.
- **After**:
  - `PRD.md:32`: Includes `temperature_unit=celsius`.
  - `PRD.md:40`: Lists exact keys `latitude`, `longitude`, `hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`, `timezone`, `start_date`, `end_date`.
  - `README.md:177-179`: Synchronized with exact query parameter names including `temperature_unit=celsius`.
- **Code References**:
  - `src/api/openMeteo.ts:533-541, 604-611`

### B6 (`P61-QA-B6`, medium) — `README.md` & `PRD.md`
- **Before (`d1c38e2`)**:
  - `README.md:146` and `PRD.md:41` said `日均值` / `日浓度`, omitting that `HJ 633-2026` also rounds `O3` daily max 8-hour concentration via `roundHalfEven(max8h, 0)`.
  - `README.md:161` and `PRD.md:50` stated unconditionally `超过最高断点时取最高档位上限`, omitting `HJ 633-2012` `O3-8h > 800 µg/m³` fallback to `O3-1h` (capped at IAQI 500 above `1200 µg/m³`).
- **After**:
  - `README.md:146-147` & `PRD.md:41`: Specify `日评价浓度（含 24 小时均值与 O3 日最大 8 小时浓度）`.
  - `README.md:161` & `PRD.md:50, 60`: Specify that under `HJ 633-2012`, `O3-8h > 800 µg/m³` is NOT capped at IAQI 300 and instead marks `O3-8h` missing and falls back to `O3-1h` (which caps at IAQI 500 above `1200 µg/m³`), while other indicators and `HJ 633-2026` `O3-8h` (`> 800` -> IAQI `300`) cap at their respective top levels.
- **Code & Test References**:
  - `src/core/aqi.ts:258-260, 496-535, 649-701`
  - `test/aqi-standards.test.ts:634-652`

### Non-Blocking Cleanups (`NB1`, `NB2`)
- **NB1**: Moved `### 3.4 来源与生命周期（Phase 4）` in `PRD.md` (`PRD.md:110-121`) out of Section 4 into Section 3 right before `## 4. 设置面板（Settings Schema）` (`PRD.md:125`).
- **NB2**: Added a future-update note in `docs/maintainer-decisions.md:14, 33` and `docs/release-checklist.md:51` to review `src/types.ts:226` (`PROVENANCE_WRITER_VERSION = "0.1.0"`) if the maintainer later bumps the release version beyond `0.1.0` (kept `"0.1.0"` unchanged now).
