# G3 独立阶段门禁审查报告

**任务：** P3.3 集成复验与 Phase 3 全部条款的独立 G3 门禁
**审查者：** 独立 QA/Reviewer（非实现者，只读）
**审查 SHA：** `d8a5ee003aa4a8487194c0189ac4338f557be613`
**基线：** `800d337`（P3.2 集成），HEAD 为其直接后继，仅 1 个提交
**分支：** `audit/phase-3-7`
**结论：** **PASS**（无阻断发现；8 项非阻断观察，其中 NB-1 应在 Phase 4 迁移工作前定向返工）

---

## 1. 基线与环境

| 项目 | 值 |
| --- | --- |
| 工作目录 | `/tmp/diary-g02.Was4HG/integration` |
| HEAD | `d8a5ee003aa4a8487194c0189ac4338f557be613`（与预期及 P3.3 独立 QA 审查 SHA 一致） |
| 分支祖先 | `git merge-base --is-ancestor 800d337 HEAD` 返回 0；`800d337..HEAD` 仅 1 个提交 |
| Node / npm | v26.13.1 / 12.2.3 |
| 平台 | Linux 7.3.6-zen1-1-zen |
| 初始工作区 | tracked 干净；仅 ignored 的 `.test-dist/`、`main.js`、`node_modules/` |
| 设备时区（独立反例） | `America/Los_Angeles`；另以 `Asia/Shanghai` 复跑并比对 |

审查方法：只读阅读源码、历史 diff 与既有报告；从当前 SHA 运行干净安装、类型检查、测试与构建；在 `/tmp/diary-g3-resume-evidence/` 建立独立合成反例（`SyntheticVault` + `TestRequests` + `FakeClock`，esbuild 打包、`obsidian` 指向测试桩），未使用真实 Vault、未访问实时天气/地理编码接口。

---

## 2. 执行检查

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | 19 个包，0 vulnerabilities；npm 12 阻止 esbuild postinstall（allowScripts），不影响 test/build | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 无输出 | `typecheck.txt` |
| `npm test` | 0 | tests 157 / pass 157 / fail 0 / cancelled 0 / skipped 0 / todo 0 | `tests.txt` |
| `npm run build` | 0 | 类型检查 + esbuild 成功；`main.js` 117714 字节 | `build.txt` |
| SHA256 | — | `caa343029dca05d73152c0c3ea8554128de9b0e4475bcf05a9ff347b054715ce`（与 P3.3 独立 QA 报告一致，构建可复现） | `main.js.sha256` |
| 独立反例（TZ=America/Los_Angeles） | 0 | 30 PASS / 0 FAIL / 1 OBS | `repro/repro-output.txt` |
| 独立反例（TZ=Asia/Shanghai） | 0 | 30 PASS / 0 FAIL / 1 OBS；与 LA 运行逐行 diff 为空 | `repro/repro-output-tz-shanghai.txt`、`repro/tz-diff.txt` |
| diff 范围 / 空白 / 祖先 | 0 | 13 个文件均在 P3.3 范围；`git diff --check` 干净；fast-forward 关系成立 | `static-checks.txt` |

---

## 3. Phase 3 逐项验收

### 3.1 接口能力与独立日期范围（P3-TASKS-1）

- `docs/audit/open-meteo-capabilities.md` 分别描述天气（16 天含当天，归档自 1940）、空气质量（7 天含当天，归档自 2013）、地理编码（无日期）。
- 代码常量与文档一致：`WEATHER_FORECAST_DAYS=16`、`AIR_QUALITY_FORECAST_DAYS=7`、`FIRST_ARCHIVE_DATE=1940-01-01`、`FIRST_AIR_QUALITY_DATE=2013-01-01`（`src/api/openMeteo.ts:15-19`），上界取 `min(当地今日, UTC 今日)` 加窗口（`:138-148`）。
- 独立验证：天气 `+15` 接受、`+16` 拒绝；AQI `+6` 接受、`+7` 拒绝；AQI 已拒绝的日期天气仍可用；天气 1939-12-31 与 AQI 2012-12-31 拒绝，1950-01-01 与 2013-01-01 接受。

### 3.2 HTTP / 结构 / 单位 / 时间戳校验（P3-TASKS-2）

- HTTP 状态、JSON envelope、`error/reason` 在 `src/api/openMeteo.ts:271-294` 处理；坐标/时区/偏移在 `:392-407`；天气单位、日期标签、数组长度与有限数在 `:479-533`；AQI 整点时标、递增性、单位与数组长度在 `:535-608`。
- 结构错误（`invalid-response`）与无数据（`no-data`）分开：格式合法但缺值/全 null 返回 `no-data`。
- 独立验证：400/500 保留状态与 `attempts`；损坏 JSON、`undefined` JSON、`error:true` 均为 `invalid-response`；`°F`、`mg/m²`、非整数 WMO 码、`Infinity`、日期错位、数组长度不符、时区/偏移不符、重复/倒序/非零小数秒时标均被拒绝；缺测小时与部分 null 样本合法；全 null 为 `no-data`。

### 3.3 并发、限流、重试、取消、熔断（P3-TASKS-3）

- 全局唯一队列：`src/api/requestQueue.ts`。硬并发上限、FIFO 派发、队列级 429 暂停、有限重试、抖动退避、熔断半开探测均实现。
- `src/api/openMeteo.ts:328-350`：网络/5xx 可重试，429 优先 `Retry-After`，超时不重试，4xx 永不重试。
- 底层不支持 abort：只取消逻辑任务；超时后的底层请求继续占用槽位直到真正结束（`requestQueue.ts:20-24,476-542`）。
- 独立验证：5 个任务峰值并发 2；15 秒超时后 `attempts=1` 且迟到请求仍占唯一槽位，直到其 settle 才派发下一任务；`Retry-After: 2` 在第 1999 ms 仍只有 1 次调用、第 2000 ms 共 3 次（重试 + 另一排队请求）；HTTP 日期格式同样生效；500 在配置上限 3 次后失败。

### 3.4 去重、TTL/LRU、失败不缓存（P3-TASKS-4）

- 相同 URL 的进行中请求共享一次网络调用；成功且校验通过的结果进入 TTL/LRU 缓存；失败/超时/取消/结构无效不缓存（`requestQueue.ts:306-367,544-572,685-716`）。
- 独立验证：并发相同请求仅 1 次调用；TTL 到期后重取；容量 2 时按最近使用淘汰；失败后再次调用会重新请求。

### 3.5 城市身份、别名、后台歧义、旧缓存迁移（P3-TASKS-5）

- 身份键 = provider + providerId + admin1/country + 6 位坐标（`src/core/cityCache.ts:111-122`）；别名独立指向记录键，重指向不删除旧记录（`:360-388`）。
- 解析顺序：别名索引 → 旧 `savedLocations` 镜像（`:203-229`）；时区只取记录，不取设备时区。
- 旧缓存一次性迁移：迁移前快照、版本写入、冲突保留、幂等（`:258-329`）；回滚恢复快照（`:332-354`）。
- 后台无交互：多候选、零结果、无法解析均整篇 `skipped`，不缓存、不发天气/AQI、不写字段，绝不静默选第一个（`src/core/noteProcessor.ts:646-721`）。人工多候选仅通过搜索弹窗逐条确认（`src/ui/citySearchModal.ts:140-202`）。
- 独立验证：同名「朝阳」两个 provider ID 同时保留、别名重指向后旧记录仍在；后台多候选零网络零写入；迁移幂等且有快照、旧键可读；冲突不覆盖；legacy `providerId=0` 可离线填充。
- **备注：** 延迟迁移的边界见 NB-1；无数据丢失或静默覆盖，故不阻断 G3。

### 3.6 地点时区、日界、DST、HTTPS 白名单、日志隐私（P3-TASKS-6）

- 当地日界由 IANA 时区计算，接受正常 24 小时整小时偏移日；23/25 小时、重复零点、被跳过日期、非整小时偏移均报告 `unsupported-local-time`（`src/api/openMeteo.ts:79-216`）。该策略在能力文档中明确为一般全球时区下的保守策略。
- 独立验证：23 小时（纽约 2024-03-10）与 25 小时（哈瓦那 2026-11-01）在发请求前拒绝，相邻 24 小时日通过；Pacific/Kiritimati 的当地日期压过 UTC 日期；设备时区改为 `Asia/Shanghai` 后全部 30 项结果逐行相同。
- 仅四个固定 HTTPS 端点（`src/api/openMeteo.ts:8-11`），`Endpoint` 为常量联合类型；运行时所有请求 host 均在白名单内；打包产物只 `require("obsidian")`。
- 错误信息不含 URL、坐标、城市名或供应商正文；本地日志仅含笔记路径，不含网络载荷。

### 3.7 Phase 3 验收清单

HTTP400、HTTP429、HTTP500、timeout、`Retry-After` 秒/HTTP 日期、并发上限、迟到响应、不同 API 日期支持、畸形 JSON、同名城市、旧缓存、设备跨日、DST 策略——均由独立反例逐项覆盖（30/30 PASS），不以仓库既有测试作为唯一证据。

---

## 4. 旧 QA 两项观察的独立复核

### 4.1 延迟迁移后选城市可绕过备份/迁移版本不变量（NB-1，非阻断，P2）

独立复现（`repro-output.txt`）：

1. `data.json` = `dateKey:""` + 旧 `上海` 缓存 → 加载时迁移被按设计推迟，`cityCacheVersion=0`、无写盘。
2. 同会话修复 `dateKey` 并 `saveSettings()` → 迁移仍不补跑。
3. 选择「北京」→ 持久化 `cityCacheVersion=1`、`cityCacheBackup=null`、`cityAliases=["朝阳"]`；`上海` 未进入别名索引。
4. 重载后不再迁移；`resolveCachedCity("上海")` 仍可通过 `savedLocations` 回退读取；`rollbackCityCacheMigration()` 返回 `false`。

对照：修复后**重载**再迁移则正常写入版本 1、快照与别名。由此可见缺口仅限「同会话修复后、重载前又发生选城市/自动地理编码缓存」这一序列。

判定：不阻断 G3。理由：无静默数据丢失、无自动覆盖；旧键仍可读；正常迁移路径的幂等、快照、回滚均通过。但「`version=1` ⇒ 已完成迁移且有快照」的不变量在该序列不成立，冲突也不上报。建议在 Phase 4 的 schemaVersion 工作前定向返工（在 `saveSettings` 成功后或每次选择前补跑迁移，或仅在无待迁移旧键时提升版本），并补回归测试。

### 4.2 冲突/回滚缺少 UI 入口（NB-2，非阻断，P3）

`getCityCacheMigrationConflicts()` 与 `rollbackCityCacheMigration()` 只有定义与测试调用，没有设置页/命令接线。合同未要求 UI，且不影响数据完整性；建议后续 UX 任务接线，并同步能力文档措辞。

---

## 5. 阻断发现

无。

---

## 6. 其他非阻断观察

| ID | 严重性 | 说明 |
| --- | --- | --- |
| NB-3 | P3 | 全球时区支持限定为可核实的整小时 24 小时日；DST 转换日与非整小时偏移时区明确拒绝。文档化、保守、非回归。 |
| NB-4 | P3（已知残余） | 永久悬挂的两个请求可占满并发槽位，使半开探测无法派发。合同要求超时请求继续占槽，属已知残余风险。 |
| NB-5 | P3 | 已中止的调用者在缓存命中时收到缓存值而非取消错误；无网络、无写入。 |
| NB-6 | P3（待决策） | 队列并发/间隔/重试参数未暴露为用户设置；默认值满足有界队列要求。 |
| NB-7 | P3（测试专用） | `RequestQueue.resetState()` 清空等待者但不 settle 其 Promise；生产代码不调用。 |
| NB-8 | P3（隐私） | 本地 console 日志包含笔记路径；不含 URL、坐标、供应商正文或网络载荷。 |

---

## 7. Phase 0–2 回归

- 全量 157 项测试通过，覆盖 `aqi-standards`、`baseline`、`write-safety`、`settings-validation`、`main-settings`、`main-lock`。
- 独立抽查：`standardForDate` 在 2026-02-28 选 HJ 633-2012、2026-03-01 选 HJ 633-2026；PM2.5=75 在新标准为 AQI 114、旧标准为 AQI 100；`__proto__` 与重复属性名仍被配置校验拒绝。
- P3.3 对 `noteProcessor` 的改动仅限城市解析分支与 `skipped` 结果；写回计划、冲突检测、模板与调度逻辑未变。

---

## 8. 范围、完整性与工作区

- P3.3 集成 SHA 与独立 QA 审查 SHA 相同；`800d337` 为直接祖先；diff 仅 13 个文件，全部属于城市缓存/地理编码/接线/文档范围；`git diff --check` 干净。
- 审查者未修改任何 tracked 源码、测试或调度状态，未提交/合并/推送/发布。
- 最终 `git status --porcelain` 仅有一项 ` M docs/audit/orchestration/STATE.json`。该文件在审查期间由上游调度器更新（P3.3 `READY` → `VERIFYING`），**不是 QA 的修改**；QA 未触碰该文件，也未回滚上游更新。
- ignored 产物：`.test-dist/`、`main.js`、`node_modules/`（构建/安装产生，允许）。

---

## 9. 未执行项目与残余风险

- 未访问实时 Open-Meteo 天气/归档/空气质量/地理编码接口；全部为合成响应。
- 未在真实 Obsidian 实例、真实 Vault 或移动端运行；移动端兼容性未实测，不得据此宣称完全兼容。
- 未验证 Obsidian 真实 `processFrontMatter` 的 YAML 注释/缩进保持（Phase 2 既有残余）。
- 未执行 `npm audit`/依赖风险扫描（Phase 6 范围）。
- 未进行提交、合并、推送或发布。

---

## 10. 证据索引

| 文件 | 内容 |
| --- | --- |
| `/tmp/diary-g3-resume-evidence/initial-state.txt` | 初始 SHA、工作区、Node/npm、构建前 main.js 哈希 |
| `npm-ci.txt` / `typecheck.txt` / `tests.txt` / `build.txt` | 四项检查日志与退出码 |
| `main.js.sha256` | 构建产物 SHA256 |
| `static-checks.txt` | diff 范围、祖先、HTTPS 端点、任意 URL 调查、UI 接线、最终状态 |
| `repro/repro.ts` / `repro.cjs` | 独立反例源码与打包产物 |
| `repro/repro-output.txt` | TZ=America/Los_Angeles 的 30 项结果与 NB-1 观察 |
| `repro/repro-output-tz-shanghai.txt` / `repro/tz-diff.txt` | 设备时区无关性证据 |
| `verdict.json` | 机器可读结论 |
| `/tmp/diary-p33-qa-evidence/verdict.json` | 上一轮 P3.3 独立 QA 对照 |

**审查者结论：** 在审查 SHA `d8a5ee003aa4a8487194c0189ac4338f557be613` 上，Phase 3 全部合同条款与验收项均具备独立证据并通过，Phase 0–2 回归通过，无阻断发现。判定 **PASS**，附 NB-1 至 NB-8 非阻断观察。
