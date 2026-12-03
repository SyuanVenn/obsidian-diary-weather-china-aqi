# P6.1 Attempt 2 (Rework Round 1) — Before-State Failing Claims & Source/Policy Comparisons

- **Base Commit**: `d1c38e2c1236219a85ca0ca52355fee39defedcb` (attempt 1 candidate on `audit/p6-1-r1`)
- **Phase 6 Original Base**: `8f605972b7aabbf3248f048a2eb8987deb8ced94`
- **Primary Sources**:
  - Reused HTTP 200 captures from `/tmp/diary-p61-qa-evidence/sources/` (retrieved `2026-12-02 UTC`, indexed in `/tmp/diary-p61-qa-evidence/sources/index.json`).
  - Newly retrieved primary license text: `https://www.gnu.org/licenses/agpl-3.0.txt` (HTTP 200, `34,523` bytes, saved to `/tmp/diary-p61-r1-evidence/sources/gnu_agplv3.txt` on `2026-12-02 UTC` / `2026-12-03 +08:00`).

---

## B1 (`P61-QA-B1`, medium) — `docs/attribution.md` (and cross-doc `README.md`)

- **Base claim (`docs/attribution.md:8-9`)**:
  - Line 8: `2. **Open-Meteo 服务端源码许可（AGPLv3+）**：仅约束 Open-Meteo 服务端软件本身的源码分发与自托管，不等于本插件源码的许可证。`
  - Line 9: `3. **本插件源码许可证（待维护者决定）**：当前仓库根目录尚无 \`LICENSE\` 文件；\`package.json\` 中的历史 \`"license": "MIT"\` 字段不构成维护者正式授权（详见 [docs/maintainer-decisions.md](maintainer-decisions.md)）。`
- **Cross-doc occurrences**:
  - `docs/attribution.md:3`: `插件代码许可证与产品条款策略仍待维护者正式确认` (also overlaps B3).
  - `docs/attribution.md:31-32`: `依法自托管开源服务端` / `有关本插件自身对外发布定位的条款决策，须由维护者在 docs/maintainer-decisions.md 中确认` (overlaps B3).
  - `README.md:241`: `当前仓库根目录尚无 LICENSE 文件（package.json 历史字段包含 "license": "MIT"，但尚无维护者正式授权决定）。`
- **Source / policy evidence**:
  - `openmeteo_licence.txt:108-138` (`https://open-meteo.com/en/licence`): API data is offered under `CC BY 4.0`, while Open-Meteo's server source code is under `GNU Affero General Public License Version 3 AGPLv3 or any later version`.
  - `gnu_agplv3.txt:540-559` (`https://www.gnu.org/licenses/agpl-3.0.txt`, Section 13 *Remote Network Interaction; Use with the GNU General Public License*): if you modify the Program, your modified version must prominently offer all users interacting with it remotely through a computer network an opportunity to receive the Corresponding Source from a network server at no charge.
  - Project governance (`ORCHESTRATOR.md:6`, `/tmp/diary-p61-contract.md:3`): declining to treat historical `package.json` `"MIT"` without a root `LICENSE` or recorded maintainer selection as approved is our project operational release-governance gate, not a legal validity determination.
- **Defect**: Line 8 restricts AGPLv3+ solely to source distribution and self-hosting (`仅约束...源码分发与自托管`), omitting Section 13 remote network interaction obligations for modified server software; line 9 needs clearer framing as a project release-governance constraint rather than a sweeping legal determination.

---

## B2 (`P61-QA-B2`, medium) — `docs/maintainer-decisions.md`

- **Base claim (`docs/maintainer-decisions.md:6, 12`)**:
  - Line 6: `> **现状提示**：\`package.json\` 中历史上存在 \`"license": "MIT"\`，但仓库根目录**没有 \`LICENSE\` 文件**，且审计记录中不存在维护者对该许可证的书面批准。历史元数据**不等于**维护者授权；在收到明确决定前，所有相关项均保持 **未决（OPEN）** 状态。`
  - Line 12 Option C: `**选项 C（GPL-3.0 / AGPL-3.0）**：强传染性开源许可；`
- **Source / policy evidence**:
  - `gnu_agplv3.txt:540-559` (AGPL-3.0 Section 13) & standard neutral FSF/OSI copyleft terminology.
  - Project governance (`ORCHESTRATOR.md:6`, `/tmp/diary-p61-contract.md:3`): treating historical `package.json` `"MIT"` as unapproved without a root `LICENSE` and recorded maintainer decision is a project operational governance constraint, not a legal determination on copyright/license validity.
- **Defect**: Uses pejorative legal shorthand `强传染性开源许可` instead of neutral accurate copyleft terminology; line 6 lacks explicit framing that declining historical `"MIT"` metadata is an operational project governance gate rather than a legal validity determination.

---

## B3 (`P61-QA-B3`, high) — `docs/maintainer-decisions.md`, `docs/release-checklist.md` (and cross-doc `docs/attribution.md`)

- **Base claims**:
  - `docs/release-checklist.md:55`: `（仅维护者本人手动操作，禁止任何自动化工具代为推送或发布）`
  - `docs/release-checklist.md:48-55`: mixes `P6.2`, `人工决策落盘`, `Phase 7 独立终审通过`, `实机平台签字`, and post-READY `维护者明确批准发布` into one unseparated pre-release checklist without separating current P6.1 acceptance, future P6.2/G6 CI, G7 (`READY_FOR_RELEASE`), and post-READY publish steps.
  - `docs/release-checklist.md:53-54`: `（或调整 isDesktopOnly）` without clarifying desktop sign-off is always mandatory and never replaced by setting `isDesktopOnly: true`, and dropping mobile requires an explicit maintainer scope choice.
  - `docs/release-checklist.md:27-29`: labels `version` (`0.1.0`) and `minAppVersion` (`1.5.0`) as `待维护者确认` and labels `description` sync (`HJ 633-2012` -> `HJ 633-2026 / HJ 633-2012`) as `建议待维护者确认同步描述（D-P6-3）`.
  - `docs/maintainer-decisions.md:14` (`D-P6-3` item 3): `3. 是否批准同步更新 manifest.json 与 package.json 的 description。`
  - `docs/maintainer-decisions.md:15` (`D-P6-4`): `Open-Meteo 条款定位与付费账户边界（A15，产品策略）` asking `确认当前版本是否采用选项 A（不在当前发布中引入商业化/账号体系）`.
  - `docs/maintainer-decisions.md:16` (`D-P6-5`): combines real-device platform sign-offs with `2. 最终打 Tag、发布 GitHub Release 与提交 Obsidian 社区目录的明确授权`.
  - Cross-doc `docs/attribution.md:3, 32, 42`: echoes `产品条款策略` / `对外发布定位的条款决策` as pending maintainer decisions.
- **Source / policy evidence**:
  - `docs/audit/orchestration/ORCHESTRATOR.md:6, 16`: prohibits *unapproved automatic* push/publish/license selection; pipeline stops at `READY_FOR_RELEASE` after G7, and only maintainer authorization allows actual publish (manual or explicitly maintainer-authorized automation).
  - `docs/audit/orchestration/AGENTS-remediation.md:13` & `TASKS.md` Phase 6-7: release/publish requires actual authorization; no perpetual ban on maintainer-authorized release automation (e.g., Obsidian's official `Release your plugin with GitHub Actions` guide `obsidian_release_gha_md.md`).
  - `manifest.json:4-6`, `package.json:3-4`, `versions.json:2`: `0.1.0` and `1.5.0` already exist; preserving them requires no policy invention (only maintainer confirmation if changing or confirming target release version), whereas `description` sync (`HJ 633-2012` -> `HJ 633-2026 / HJ 633-2012`) and disclosing Open-Meteo's existing free non-commercial API terms are factual cleanups/disclosures, not mandatory policy choices.
- **Defect**: Invents an unapproved perpetual manual-only ban; conflates post-READY publish authorization with pre-READY blockers; turns ordinary factual description sync and existing API-terms disclosure into mandatory human policy gates; fails to state desktop testing cannot be replaced by `isDesktopOnly: true`.

---

## B4 (`P61-QA-B4`, medium) — `docs/privacy.md` (and cross-doc `README.md`)

- **Base claims**:
  - `docs/privacy.md:9`: `插件从不调用 app.vault.read 或 app.vault.cachedRead，仅读取 Obsidian metadataCache 解析出的 Frontmatter 对象、文件路径与文件名；metadataCache.on("changed") 回调中的全文参数（_data）在源码中被明确忽略（src/core/autoFillReadiness.ts）。`
  - `docs/privacy.md:18-20`: lists `不发送的内容：城市名称文本、笔记正文、Vault 路径` for `forecast`, `archive`, and `air-quality`, omitting that the resolved IANA `timezone` identifier IS sent.
  - `docs/privacy.md:74`: `界面 Notice 与控制台日志（console.warn / console.error）仅记录笔记路径（file.path）、字段名、脱敏后的错误类别或跳过原因；不记录明文经纬度、完整请求 URL、API 原始错误正文或笔记正文。`
  - Cross-doc `README.md:177-179`: `（仅发送经纬度、日期与时区，不发送城市名）` (also omits `daily`/`temperature_unit=celsius`/`hourly` and user-alias vs IANA timezone distinction).
  - Cross-doc `README.md:181`: `插件不读取或上传笔记正文` (should note Obsidian `processFrontMatter` internal serialization).
- **Source evidence**:
  - `src/core/noteProcessor.ts:431`: `notices.push(\`已跳过城市「${locationName}」：${resolution.reason}\`)` -> includes `locationName` (city alias/name) in `Notice` and `console.warn` (`src/main.ts:701, 705, 1230, 1234`; `src/core/batchRunner.ts:330`).
  - `src/core/provenanceActions.ts:326`: `reason: \`地点「${alias}」不在城市缓存中；采用命令不触发地理编码\`` -> shown in `Notice` (`src/main.ts:795`).
  - `src/core/noteProcessor.ts:1749-1751` (`toErrorMessage`), `src/main.ts:722, 725, 805, 1255, 1258`, `src/core/batchRunner.ts:342`, `src/ui/citySearchModal.ts:136, 191`: unexpected non-`OpenMeteoError` exceptions log/display `toErrorMessage(error)` (`error instanceof Error ? error.message : String(error)`), whose arbitrary content cannot be guaranteed excluded by plugin code (unlike sanitized `OpenMeteoError` messages in `src/api/openMeteo.ts:56-58, 295, 306, 390`).
  - `src/api/openMeteo.ts:538, 608`: `fetchWeather` (forecast/archive) and `fetchAirQuality` send `timezone: location.timezone` (IANA timezone ID such as `Asia/Shanghai`).
  - `src/core/noteProcessor.ts:714, 1619, 1675`, `src/core/provenanceActions.ts:696, 1138, 1290, 1414`: write Frontmatter via `app.fileManager.processFrontMatter`, which delegates reading and re-serializing the note file on disk to Obsidian internally.
- **Defect**: Line 74 omits city aliases in skip/refusal notices/logs and fails to distinguish sanitized `OpenMeteoError` from arbitrary `toErrorMessage(error)` content; lines 18-20 omit IANA `timezone` incidental region/city disclosure vs user city alias omission; lines 9/67 omit Obsidian's internal file read/re-serialization via `processFrontMatter`.

---

## B5 (`P61-QA-B5`, medium) — `PRD.md` (and cross-doc `README.md`)

- **Base claims**:
  - `PRD.md:32`: `* **请求参数：** \`latitude\`, \`longitude\`, \`daily=weather_code,temperature_2m_max,temperature_2m_min\`, \`timezone\`, \`start_date\`, \`end_date\`（格式 \`YYYY-MM-DD\`）。`
  - `PRD.md:40`: `* **参数：** \`hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone\`，配合经纬度、时区与起止日期（Open-Meteo 提供 CAMS 模式逐小时估算值，非监测站实测小时均值）。`
  - Cross-doc `README.md:177-179`: only mentions `仅发送经纬度、日期与时区，不发送城市名` without exact query parameters (`daily` + `temperature_unit=celsius` / `hourly`).
- **Source evidence**:
  - `src/api/openMeteo.ts:533-541`: weather endpoints send `latitude`, `longitude`, `daily: "weather_code,temperature_2m_max,temperature_2m_min"`, `temperature_unit: "celsius"`, `timezone`, `start_date`, `end_date`.
  - `src/api/openMeteo.ts:604-611`: air-quality endpoint sends `latitude`, `longitude`, `hourly: POLLUTANT_KEYS.join(",")` (`pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`), `timezone`, `start_date`, `end_date`.
- **Defect**: `PRD.md:32` omits `temperature_unit=celsius`; `PRD.md:40` does not list exact query parameter names (`latitude`, `longitude`, `hourly=...`, `timezone`, `start_date`, `end_date`).

---

## B6 (`P61-QA-B6`, medium) — `README.md`, `PRD.md`

- **Base claims**:
  - `README.md:146`: `日均值按 GB/T 8170 四舍六入五成双修约一次：CO 保留 1 位小数，其余保留整数`
  - `PRD.md:41`: `按 GB/T 8170 四舍六入五成双修约日浓度一次：CO 保留 1 位小数，其余整数` ... `日均保留未修约浓度`
  - `README.md:161`: `超过最高断点时取最高档位上限。`
  - `PRD.md:50`: `超过最高断点时取最高档位上限值。`
- **Source & test evidence**:
  - `src/core/aqi.ts:496-508, 695-701`: under `HJ 633-2026`, `roundHalfEven` is applied to all 24h mean pollutants (`CO` 1 decimal, others 0 decimals) **and** to `O3` daily max 8-hour concentration (`roundHalfEven(max8h, 0)`). Under `HJ 633-2012`, neither 24h means nor `O3-8h` / `O3-1h` are rounded.
  - `src/core/aqi.ts:258-260, 511-523, 649-674` & `test/aqi-standards.test.ts:634-652`: under `HJ 633-2012`, `O3-8h > 800 µg/m³` is NOT capped at IAQI 300; instead `O3-8h` is marked `missing` (`concentration: null, iaqi: null`) and falls back to `O3-1h` (which has breakpoints up to `1200 µg/m³` and caps at IAQI `500` above `1200`). Other pollutants exceeding their top breakpoints are capped at their top IAQI level (`500`, or `300` for `HJ 633-2026` `O3-8h`).
- **Defect**: `README.md:146` says `日均值` instead of `日评价浓度（含 24 小时均值与 O3 日最大 8 小时浓度）`; `README.md:161` and `PRD.md:50` state unconditionally that all exceedances cap at the top level, omitting the `HJ 633-2012` `O3-8h > 800` fallback to `O3-1h` (capped at IAQI 500 above 1200).

---

## Non-Blocking Items Checked for Coherence (`NB1`, `NB2`)

- `NB1` (`PRD.md:112, 138`): `### 3.4 来源与生命周期（Phase 4）` appears under `## 4. 设置面板（Settings Schema）` (heading hierarchy inconsistency).
- `NB2` (`src/types.ts:226`): `PROVENANCE_WRITER_VERSION = "0.1.0"` should remain `0.1.0` now, with a future-update note in `docs/maintainer-decisions.md` / `docs/release-checklist.md` to review it if the maintainer later bumps the release version beyond `0.1.0`.
