# 问题台账 A01–A17

基线 SHA：`6bb92b83f7e9d4a5b64788f8a70f3e46a4a64473`。下文行号均指该 SHA 下的文件；Phase 1 起代码变动后需重新定位。

## 编号来源说明

`TASKS.md` 按阶段引用了 A01–A17，但把具体问题正文放在未随仓库提供的审计报告中。本台账依据 `TASKS.md` 的阶段对应关系与当前源码重建，**不是**对原审计原文的转录。若原始审计报告补充进仓库，应以原始描述和编号为准，并重新核对本台账。

状态图例：`PASS` 已通过独立阶段门禁（见对应证据及残余风险）；`OPEN` 未处理；`PARTIAL` 存在部分缓解但仍不满足任务书；`IMPLEMENTED (pending review)` 已实施且本地测试通过，等待独立审查；`POLICY PENDING` 需维护者决定；`NA` 不适用。

## 摘要

| ID | 阶段 | 问题 | 状态 |
| --- | --- | --- | --- |
| A01 | Phase 1 | 仍使用 HJ 633-2012 断点，未按日期选择 2026 版标准 | PASS (G02) |
| A02 | Phase 1 | 覆盖小时数、IAQI 修约、缺失污染物与 NA 规则不符新要求 | PASS (G02) |
| A03 | Phase 1 | 小时数据未正规化；缺测/重复/跨日/负值策略不足 | PASS (G02) |
| A04 | Phase 2 | 设置缺少键名、模板、坐标、路径与危险键校验 | PASS (G02) |
| A05 | Phase 2 | 无读取快照与提交前冲突重验；force 可覆盖等待期间的用户修改 | PASS (G02) |
| A06 | Phase 4 | 无 per-field provenance | PASS (G4) |
| A07 | Phase 4 | 无 forecast/provisional/archive 生命周期与更新策略 | PASS (G4) |
| A08 | Phase 2 | absent/空/null 与 false/0/复杂值区分不完整，非字符串会被强转 | PASS (G02) |
| A09 | Phase 3 | 网络无 abort、重试、429/Retry-After、并发队列与 capability 表 | PASS (G3) |
| A10 | Phase 5 | 无取消令牌；卸载后批量与在途写入不会被取消 | PASS (G5) |
| A11 | Phase 3 | 城市以名称为键、自动取第一条，无 provider ID/地区/别名 | PASS (G3; NB-1 follow-up) |
| A12 | Phase 5 | 固定延迟 + 缓存存在检查不能证明模板完成；批量无 dry run | PASS (G5) |
| A13 | Phase 2/5 | 结果状态过粗，无 partial/conflict/cancelled/per-field | PASS (G02) |
| A14 | Phase 6 | 隐私文档未覆盖连接元数据、批量风险、缓存清除 | PASS (P6.1 technical QA2 + integration; G6 real-CI recheck PASS) |
| A15 | Phase 6 | manifest 作者为空、无 LICENSE、无上游署名/条款说明 | PASS (P6.1 metadata QA + verified integration; G6 real-CI recheck PASS) |
| A16 | Phase 6 | 无 CI、无依赖扫描流程 | PASS (P6.2 exception QA; G6 actual remote CI run 47052895744) |
| A17 | Phase 6 | 无干净构建/产物哈希/发布清单；移动端未实机验证 | PASS (clean build/provenance and final G7 closure; maintainer attests Linux D0-D9 and iOS/Android M0-M7 PASS) |

---

## Phase 1：AQI（A01–A03）

### A01 — 标准版本与断点

- **证据**：`src/core/aqi.ts:13-40` 的断点表是 HJ 633-2012；README 与 PRD 同样写 2012 版。代码没有按日期选择标准版本的入口。
- **复现**：以 24 小时 PM2.5 = 60 µg/m³ 调用当前 `calcIaqi`，结果为 `81`；`TASKS.md` 给出的 2026 版断点在 60 处对应 IAQI 100。通过 `calcIaqi` 直接执行可复现。
- **影响**：2026-03-01 起的历史与当日数据按旧断点计算，会系统性低估部分污染物 IAQI，且没有历史标准切换策略。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 1 新增 `standardForDate`、`CONFIG_2026`、`CONFIG_2012`（`src/core/aqi.ts:53-104,188`）：2026-03-01 起使用 HJ 633-2026，2016-01-01 至 2026-02-28 使用 HJ 633-2012，更早日期返回 `unsupported`。全部新版/旧版断点及相邻值由 `test/aqi-standards.test.ts` 覆盖。
- **剩余风险**：历史日期按当日标准是产品策略，尚待维护者确认；README/PRD 仍描述 2012 版，留待 Phase 6 文档一致性处理。

### A02 — 覆盖小时、修约、缺失与 NA

- **证据**：`src/core/aqi.ts:84` 使用 `floor(value + 0.5 + 1e-9)`；`143` 要求 24h 项目 ≥18 个有效小时；`148` 要求 O3 ≥8 个有效值；`167-178` 只返回最大值与首要污染物，没有 coverage、missing、nullable NA 或部分结果语义。
- **复现**：
  - 19 个有效 PM2.5 小时（35 µg/m³）当前仍计算并返回 AQI 50；任务书 Phase 1 要求新版日均项目至少 20 个有效小时。
  - 仅 8 个有效 O3 小时（160 µg/m³）当前返回 O3 IAQI 100；新版要求 17 个连续 8 小时窗口、单窗口至少 6 个有效小时、日最大至少 14 个有效窗口。
  - PM2.5 = -5 被 `Number.isFinite` 视为有效并得到 IAQI 0；任务书要求负数无效，0 有效。
  - IAQI 当前为四舍五入（最近整数）；任务书 Phase 1 要求向上取整。
- **影响**：覆盖不足时仍产出看似完整的 AQI；缺失污染物的 NA/部分结果规则缺失；浮点边界与并列首要污染物没有按新标准测试。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 1 新增 GB/T 8170 `roundHalfEven`、IAQI 向上取整、20 小时日均有效性、O3 14 窗口/每窗 6 小时/例外规则、缺失污染物部分结果与 NA 规则（`src/core/aqi.ts:205-269,441-580,700-770`）；`value` 可为 null，NA 不再写成 0。测试覆盖 100/101 分界、全缺、并列首要污染物与 O3 异常。
- **剩余风险**：旧版 HJ 633-2012 未规定 GB/T 8170 浓度修约，当前对旧日期使用未修约均值（仅 IAQI 进位）；该策略需维护者确认。缺失规则同样保守应用于旧日期。

### A03 — 小时数据正规化与单位

- **证据**：`src/core/aqi.ts:108-110` 直接以 `times[i].slice(0, 10)` 匹配日期；`128` 只做有限数过滤；`134-140` 已处理 CO µg/m³ → mg/m³。`src/api/openMeteo.ts:178-197` 按 API 原样搬运数组。
- **复现**：输入重复小时标签会重复计入；乱序、跨日、长度不一致不会被检测；负数被接受；仅 CO 做了单位换算，其他单位不做验证；时间标签含义与日均定义未区分。
- **影响**：模型小时值与实测小时均值可能被混用；重复/缺测会扭曲均值；CO 之外的错误单位不会被发现。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 1 增加小时标签解析、重复/跨日/乱序/长度不一致检测、非有限值与负值排除、0 视为有效、CO 单位换算与未知单位拒绝（`src/core/aqi.ts:335-439`）。结果携带 `quality` 与 `providerSampleType`。
- **剩余风险**：Open-Meteo 空气质量小时值是 CAMS 模式瞬时值，不是实测小时均值；插件将其作为模式近似参与日聚合，不能宣称等同官方日报。时区后缀时间戳会被拒绝而非猜测。

---

## Phase 2：写入安全（A04/A05/A08/A13）

### A04 — 配置校验

- **证据**：`src/settings.ts:69`、`88`、`139`、`153`、`217` 均直接把输入写入设置；没有非空、互异、类型、模板、路径、坐标范围或时区校验。`src/core/noteProcessor.ts:88-103` 直接使用这些键名写入 Frontmatter。
- **复现**：把 `dateKey`、`locationKey`、`weatherKey`、`aqiKey` 设为同一个字符串，设置页不报错，写入时属性互相覆盖；把模板设为空字符串会写入空值；`__proto__`、`constructor` 等危险键没有显式防护（实际写入结果取决于 Obsidian/YAML 实现，本阶段未在真实 Obsidian 验证，不得假定安全）。
- **影响**：配置错误可导致字段丢失、错误写入或难以恢复的状态；错误没有明确提示，原配置也没有隔离保存。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 2 新增 `src/core/settingsValidation.ts`：属性名非空/互异/危险键、模板、日记路径、坐标范围、时区、自动填充延迟与布尔值校验；`src/main.ts:388-425` 在加载与保存时运行校验，无效时不覆盖 `data.json`，`runFill`/`runBatch`/自动填充在修复前拒绝写入；设置页列出错误。测试覆盖畸形/危险缓存、空/重复键、非法路径/坐标/时区与无效类型。
- **剩余风险**：设置页错误列表不会在单次按键保存失败后自动刷新；模板未校验占位符是否已知；时区依赖运行环境 `Intl`。

### A05 — 快照、提交与冲突

- **证据**：`src/core/noteProcessor.ts:31` 读取 Frontmatter 快照；`53` 解析地点；`64`、`76` 发起请求；`88-103` 才在 `processFrontMatter` 中重新检查空值与 force。提交时没有重新验证日期、地点、配置版本或用户是否在等待期间修改。
- **复现（计划）**：强制刷新时用 deferred 挂起天气请求，期间用户修改 `天气`；请求返回后 `force` 分支仍会覆盖该值。地点字段若在等待期间被清空/修改，提交使用旧快照的解析结果。Phase 2 必须先建立失败测试再修改。
- **影响**：可能覆盖用户在请求窗口内的人工编辑；地点写入与当前笔记不一致；文件重命名/删除没有明确的冲突策略。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 2 将 `fillNote` 拆为快照 → 查询 → 计划 → 提交（`src/core/noteProcessor.ts:189-510`）；快照包含文件路径/基名、日期与地点原值、天气/AQI 原值、配置版本；提交前检查文件身份与配置版本，`processFrontMatter` 回调内重新验证日期/地点源字段与目标字段；force 只在当前文本仍等于快照文本时覆盖，不覆盖等待期间的新编辑；文件删除/重命名返回 conflict。笔记地点名中的 `__proto__` 等危险键在请求与缓存前被拒绝。测试覆盖日期/地点/目标/配置/文件变化与 force 冲突。
- **剩余风险**：预检查与 `processFrontMatter` 之间仍有极小重命名竞态；`processFrontMatter` 可能重排 YAML 格式（未声称字节级保持）；取消/卸载在 Phase 5。

### A08 — 值类型与空值语义

- **证据**：`src/core/noteProcessor.ts:223-229` 的 `readField` 对任意非空值执行 `String(value).trim()`；`232` 的 `isFieldBlank` 只把 `undefined`、`null`、空白字符串视为空。
- **复现**：`地点: {name: 上海}` 会被转换成 `"[object Object]"` 后用于地理编码；`天气: []` 被视为非空值保留。`0` 与 `false` 当前被保留（基线测试 11），这一点符合“不要覆盖用户数据”的方向，但 absent、空字符串、null、false、0、数组/对象仍未区分。
- **影响**：非预期类型可能被当作地点或跳过；Phase 2 无法据此报告字段级状态。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 2 用 `getFieldState` 区分 blank/text/number/boolean/complex（`src/core/noteProcessor.ts:84-130`）：absent、null、空字符串可写；`false`/`0` 视为用户数据保留；数组/对象不覆盖且在 force 下也保留；地点非文本直接报错而不 `String()` 强转。测试覆盖 null/空串、0/false、复杂值与 force。
- **剩余风险**：复杂值只做保留，不做类型迁移或规范化；非文本地点会中止整篇写入。

### A13 — 结果状态与并发语义

- **证据**：`src/main.ts:13` 只有 `updated | unchanged | failed | busy`；`runFill` 在任字段写入时返回 `updated`（`178`），批量只累计更新/失败/跳过（`221-239`）。文件级锁存在（`main.ts:30`、`144-151`），批量锁存在（`32`、`199`）。
- **复现**：天气失败但 AQI 成功时，基线测试 4 得到 `updated: ["AQI"]`、outcome `updated`；没有 `partial`、`conflict`、`cancelled` 或每字段结果。
- **影响**：用户与批量汇总无法区分完全成功、部分成功和冲突；后续取消/冲突阶段缺少状态基础。
- **状态**：PASS（G02 独立门禁；见 reports/g02.md 与 REPAIR-001/002 审查）。Phase 2 新增 `FillResult.status`（success/partial/unchanged/failed/conflict/busy/cancelled）与逐字段 `fields`（`src/core/noteProcessor.ts:39-60,544-600`）；主入口统一经 `runFill` 的路径互斥锁，批量汇总区分成功/部分/失败/冲突/跳过/取消/无需更新（`src/main.ts:206-360`）。测试覆盖双任务并发、逐字段状态与各汇总状态。
- **剩余风险**：`cancelled` 类型已预留，取消令牌与卸载取消在 Phase 5；文件锁以路径为键，重命名瞬间的新路径可能暂时不受旧锁约束。

---

## Phase 3：网络与地点（A09/A11）

### A09 — 请求能力、校验与限流

- **证据**：`src/api/openMeteo.ts:11` 固定 15 秒；`43-60` 用 Promise.race 实现逻辑超时，底层 `requestUrl` 没有 abort；`82-96` 直接把 `response.json` 断言为目标类型；`100-103` 只用“今天 - 5 天”决定天气接口；`105-137` 地理编码无重试/候选确认。
- **复现**：服务端挂起时 15 秒后调用方收到超时错误，但网络请求仍可能继续；429 没有 `Retry-After` 处理；400/500/超时/结构错误都变成同一种异常；没有全局并发上限、去重、TTL 缓存或熔断；预报/归档/空气质量的历史可用范围没有 capability 表。
- **影响**：限流下可能放大请求；取消是逻辑上的；错误分类不足，用户无法区分无数据与结构错误。
- **状态**：PASS。P3.1/P3.2 实施，G3 在 `d8a5ee0` 上独立验收通过。接口能力与校验在 `src/api/openMeteo.ts`，全局有限并发、重试、Retry-After、逻辑取消与 TTL/LRU 在 `src/api/requestQueue.ts`；证据见 `docs/audit/evidence/g3/report.md` 与 `verdict.json`。
- **剩余风险**：底层 requestUrl 不支持 abort；超时请求直到实际结束仍占槽，永久悬挂可耗尽槽位。全球时区仅接受可核实的整小时偏移、24 小时日期。详见 G3 NB-3 至 NB-8。

### A11 — 城市身份与缓存

- **证据**：`src/core/noteProcessor.ts:163-181` 以用户地点字符串为 `savedLocations` 键，缓存未命中时取 `candidates[0]`；`src/ui/citySearchModal.ts:123` 查询候选，`165-190` 以 `candidate.name` 为键写入并可设为默认城市。没有 provider ID、admin1/admin2、国家或坐标身份。
- **复现**：同名城市（如多个“上海”）共用一个键；首次自动解析无人工确认，直接取第一条；之后搜索另一个同名城市会覆盖同一键；旧缓存冲突没有迁移/恢复策略。
- **影响**：可能把笔记绑定到错误坐标；缓存可被静默覆盖；后台自动解析无法满足“多候选人工选定”的要求。
- **状态**：PASS。P3.3 已实施并集成 `d8a5ee0`，G3 独立验收通过；城市身份与别名、迁移/回滚在 `src/core/cityCache.ts`，多候选由搜索弹窗显式选择，后台歧义整篇跳过。证据见 `docs/audit/evidence/p3-3/qa/verdict.json` 与 `docs/audit/evidence/g3/report.md`。
- **跟进**：G3 NB-1（P2、非阻断）延迟迁移在同会话选城市时可能绕过备份，定向任务 REPAIR-003 已在 ca031272 修复并通过独立 QA（165 项测试、13 项独立反例）；NB-2 冲突和回滚接口尚无 UI 入口。

---

## Phase 4：来源与生命周期（A06/A07）

### A06 — 缺少 provenance

- **证据**：`src/core/noteProcessor.ts:88-103` 只写地点、天气、AQI 的渲染字符串；没有来源、模型、标准、抓取时间、覆盖率或质量标记。
- **复现**：填充后检查 Frontmatter，只有 `地点`、`天气`、`AQI` 三个值；无法区分预报、历史模型、手工值或旧版插件写入。
- **影响**：无法安全地做后续自动更新、迁移或回滚；用户无法判断数据质量。
- **状态**：OPEN。Phase 4 处理。

### A07 — 生命周期与更新策略

- **证据**：`src/api/openMeteo.ts:100-103` 只负责选择天气接口；`noteProcessor` 默认不覆盖已有值，`force` 覆盖；没有“临时值到归档值”的状态机，也没有自动更新。
- **复现**：昨天写入的预报值不会被标记为 provisional，也不会在归档可用后更新；只能手动 force。
- **影响**：旧预报可能长期保留为最终值；无法区分归档模型与官方实测。
- **状态**：OPEN。Phase 4 处理。

---

## Phase 5：调度与取消（A10/A12）

### A10 — 取消与卸载

- **证据**：`src/main.ts:30-32` 只有文件锁、定时器集合与批量布尔；`62-65` 卸载时只清 `autoFillTimers`；`193-245` 批量循环没有取消令牌；`144-190` 的 `runFill` 和 `noteProcessor` 在每个 await 后都不检查取消。
- **复现（源码追踪，未在真实 Obsidian 执行）**：批量执行中卸载插件，已排队的循环、在途请求与提交仍会继续；无法撤销已完成的写入，也没有准确的取消统计。
- **影响**：卸载/重载后仍可能修改笔记；批量任务不可取消；用户无法判断哪些写入已完成。
- **状态**：OPEN。Phase 5 处理。

### A12 — 自动填充时序与批量预览

- **证据**：`src/main.ts:93-102` 固定延迟；`118-137` 只等待 `metadataCache.getFileCache` 非空，随后直接填充；`193-245` 批量无 dry run，失败只写控制台（`165`、`181`），进度只统计当前序号。
- **复现**：模板在固定延迟之后才写入，或文件被多次修改时，插件可能在日期/地点未稳定时开始；缓存存在不代表模板字段已齐备。批量没有“拟更新字段/请求估算/冲突”预览，也不在执行前重新检查快照。
- **影响**：可能过早填充或写入错误地点；批量误操作缺少预演与细粒度错误信息。
- **状态**：PARTIAL。固定延迟与缓存等待是缓解措施，不等于任务书要求的 metadata changed/去抖/有界超时与 dry run。

---

## Phase 6：隐私、CI、发布（A14–A17）

### A14 — 隐私与文档一致性

- **证据**：`README.md:144-151` 列出四个数据源并声明无遥测；未说明发送城市名、坐标、日期、时区与连接元数据，未说明批量请求风险与缓存清除方式。源码可验证没有其他网络目的地，但文档不足以支撑审计。
- **复现**：通读 README/PRD；缺少连接元数据、缓存位置/清除、批量请求量与隐私边界。
- **影响**：用户无法据此判断数据暴露范围；文档与实现可能再次漂移。
- **状态**：OPEN。Phase 6 处理。

### A15 — 署名、许可证与 manifest

- **证据**：`manifest.json:7` 作者为空；仓库无 `LICENSE` 文件，但 `package.json:18` 声明 MIT；README 没有 Open-Meteo/CAMS 署名与服务条款说明。
- **复现**：`ls LICENSE` 返回不存在；检查 manifest 与 README 可见缺口。
- **影响**：发布材料不完整；许可证与署名权属未由维护者正式决定。
- **状态**：OPEN。Phase 6 处理；许可证选择必须由维护者批准。

### A16 — CI 与依赖扫描

- **证据**：仓库无 `.github/`；`package.json:6-10` 只有 dev/typecheck/test/build；`npm ci` 当前报告 0 vulnerabilities，但没有持续集成、锁文件校验或依赖扫描流程。
- **复现**：`ls .github` 不存在；查看脚本无 audit 步骤。
- **影响**：后续改动没有自动门禁；依赖风险只在手动运行时可见。
- **状态**：OPEN。Phase 6 处理。

### A17 — 发布可追溯与移动端验证

- **证据**：`main.js` 被 `.gitignore` 忽略；没有干净构建脚本、产物 SHA256 记录、发布检查清单或 CI；README 声明移动端支持（`README.md:3`、`32`），但没有实机测试记录。
- **复现**：仓库无 release workflow/产物清单；本阶段仅手工记录了 `main.js` 的 SHA256。
- **影响**：发布产物与源码的可追溯性不足；移动端兼容性仍是未经实机验证的声明。
- **状态**：OPEN。Phase 6/7 处理；实机测试需设备持有人签字。

---

## Python 脚本决策

以下证据针对基线 SHA `6bb92b8`；该文件已在 2026-12-02 由维护者明确要求删除。

| 问题 | 结论 |
| --- | --- |
| 是否仍受支持 | 否。删除前 README 将其定义为早期参考实现，插件运行不依赖它。 |
| 是否共享用户字段 | 是。`日期`、`地点`、`天气`、`AQI`、`心情`（基线 `weather.py:92`）。 |
| 是否绕过 Obsidian 写入保护 | 是。正则解析与 `atomic_write` 直接写文件（基线 `weather.py:91`、`214-224`、`233`、`264`），不使用 `processFrontMatter`。 |
| 运行前置条件 | 需要 `locations.json`（基线 `weather.py:27`），仓库中不存在；会推导真实 Vault 路径。 |
| Phase 0 处理 | 基线执行时不删除、不修改、不运行。 |
| 维护者决定 | 2026-12-02 明确要求删除；删除为显式决定，不属于静默删除。 |
| 状态 | RESOLVED（已删除）。插件源码、测试与构建均不依赖该脚本。 |

## 与基线测试的对应

| 测试 | 覆盖 | 说明 |
| --- | --- | --- |
| 1 | 已有字段保留 | 现状通过 |
| 2 | 只补缺失字段 | 现状通过 |
| 3 | force 覆盖语义 | 现状通过 |
| 4-6 | 单接口/双接口失败 | 现状通过；A13 的粗粒度状态在测试 4 中可见 |
| 7 | 模板渲染 | 锁定旧标准值，Phase 1 需更新 |
| 8 | 文件名日期/默认城市 | 现状通过 |
| 9-10 | 未来边界/日期失败 | 现状通过 |
| 11 | `0`/`false` 保留 | A08 现状 |

## G02 独立验收补记

以隔离候选 `3bdb861b7c6da12f825ebea84a6bfc1f01281dd5` 为起点，复查了已报告完成的 Phase 0–2。验收过程和候选证据见 [G02 记录](reports/g02.md)。

| 原问题 | G02 新证据 | 处置 |
| --- | --- | --- |
| A05（P1） | 强制刷新仍可覆盖请求期间删除、清空或调整空白的目标字段。文件在预检后、事务回调前改名或被替换时也存在过期写入窗口。 | `REPAIR-001` 纳入失败回归与原值、文件身份复查。 |
| A04、A13 | 改名会破坏路径互斥。城市缓存与手选配置存在异步竞态，错误输入和保存时的并发变更会影响内存或持久化。 | `REPAIR-001` 复核文件对象互斥、缓存校验以及保存失败和并发场景。 |
| A01、A02、A03 | 不合法的质量面积单位可通过子串检测，非零小数秒被视为整点，半数舍入容差掩盖真实差值。现有超表范围政策和旧版 O₃ 断点测试缺失。 | `REPAIR-002` 已通过独立复核与集成验证，保留并注明原超界策略。 |


### G02 完成与本轮前置复核

REPAIR-001 与 REPAIR-002 均已通过实现者之外的独立审查，并在 804140c 集成验证通过；A01–A05/A08/A13 的实现状态据此更新为 PASS。见 [写入与配置审查](evidence/repair-001/review.md)、[AQI 审查](evidence/repair-002/review.md)及 [G02 最终报告](reports/g02.md)。

本轮从 G02 核对至 G3/REPAIR-003，复核候选 6a311be；165 项测试、G3 前七组 29 项独立反例（两种设备时区）、REPAIR-003 的 13 项独立反例均通过，证据索引 129 条无缺失。见 [本轮独立复核](evidence/resume-g02-g3/verdict.json)。后续持久化路径映射见 evidence/durable-path-map.json；不把临时目录存在作为唯一长期证据。


## Phase 4 前置候选阻断：R004-P1（RESOLVED，修复已独立验收并集成）

REPAIR-004 的 0deeb2b/4025c84 候选在 pending rollback 时延迟 saveSettings/saveCityChoice 的 settingsVersion 递增。用户更改默认城市并保存后，缓存命中的在途 fillNote 可继续把旧地点与天气写入笔记，返回 success；原始 9260790 在同一反例下返回 conflict。该回归仅存在于未集成候选，当前集成分支保持原保护。复现与三基线对比见 [独立 QA2](evidence/repair-004/attempt-2/qa/verdict.json) 的 QA2-R4-1。发现时上游将其列为 P1，阻断了该候选集成与稳定发布；随后经 attempt 3 修复，最终处置见下。


R004-P1 最终处置：85f7faf 将设置版本失效移到回滚屏障等待之前，经[第三轮独立 QA](evidence/repair-004/attempt-3/qa/verdict.json) PASS。190 项测试、27 项顺序探针、5 项版本时机探针及 8 项新独立反例通过。3e8ecda 集成后干净安装/类型检查/测试/构建全部通过，产物哈希与候选一致。失败候选从未集成；该 P1 已关闭。

## P4.2 独立审查发现（候选未集成）

- **P4.2-QA-B1 / RESOLVED（P4.2 PASS）**：候选 `4c3d65a` 对已知 provenance 字段校验不完整，错误时间、错误 optional 类型及不一致 source/coverage 可被认作插件所有，并被普通填充/归档覆盖。独立 7 项反例失败，项目 254 项及独立 13 项正常路径通过；以反例为准，未通过验收、未集成。
- 证据：[独立审查](evidence/p4-2/qa/verdict.json)、[失败反例](evidence/p4-2/qa/independent/adversarial.txt)。已发第 1 轮定向返工（attempt 2）；修复后须独立重审完整候选。
- **P4.2-QA-N1–N4**：AQI 无效开关、既有字段新增长度限制、adopted-match 信任标记及空地点处理一并按原权限范围复核。未以候选内部问题替代已通过基线的状态。

- P4.2 最终独立复审 [PASS](evidence/p4-2/attempt-2/qa/verdict.json)：`7b7117f` 修复 B1 与 N1–N4，262 项项目测试、原13+7及新增18项独立检查通过。集成 `1af0d33` 源码/测试/构建输入与审查提交一致，全套安装/检查/测试/构建通过，产物 SHA256 一致。
- **P4.2-QA2-NB1 / RESOLVED（P4.3 QA3）**：来源 endpoint/state 及采用标记与记录间的语义一致性需进一步加固。现有不一致天气记录会在自动更新前被跳过，未复现自动覆盖。新增采用/回滚入口必须补齐一致性与 producer 清理，保留对缺采用标记的不可信兼容处理。

## P4.3 independent QA blockers (candidate only, not integrated)

At ef02bb4 AGY independent review FAIL: 305 repository tests and prior13+7+18 valid-fixture probes pass, but new19-case suite has6failures exposing B1(default-city intent), B2(rollback ownedKeys/projection), B3(adoption pre-await snapshot), B4(rollback date/location guards). All four are blocking major findings; root dispatched rework1/max2 at same candidate, worktree/tmp/diary-p43-r1, AGY worker316265. Evidence: [verdict](evidence/p4-3/qa/agy-retry/verdict.json). Existing accepted integration remains unchanged; dependent G4–G7 remainPENDING. Minor NB1(failure recovery contract) and NB2(cache return alias) included in same scoped rework.

P4.3 QA2 at c647871: formerB1-B4 and NB2 independentlyRESOLVED; original2b correction independently justified and corrected19/19pass. New **P4.3-QA2-B1 / RESOLVED（P4.3 QA3，failed candidates never integrated）**: pendingRetryPatch retry plus concurrent save reverts retryvalue and desynchronizes live/disk, with later resurrection. Evidence [QA2 verdict](evidence/p4-3/attempt-2/qa/verdict.json), new9probes7pass2fail. Finalauthorized rework2/2 dispatched AGY327007, scope main.ts +settings-migration.test.ts (+truthful docs only). NoP4.3source integrated.

## Current P4.3 closure (final QA3)

P4.3-QA-B1/B2/B3/B4, P4.3-QA-NB1/NB2, P4.2-QA2-NB1, P4.3-QA2-B1 all independentlyRESOLVED at a91af30; [QA3 PASS](evidence/p4-3/attempt-3/qa/verdict.json) includes fixtureadjudication and5new adversarialprobes. OnlythisfinalPASSsource integrated at25ead71 with identical product/source/test/build/doc tree and matchinghash/fullchecks. EarlierFAIL candidates neverintegrated. Phase4 finalA06/A07 status stillawaits G4 originalphasegate, notimplied byP4.3PASS.

G4 independentPASS at1e4b5ca closes A06/A07. All originalPhase4 requirements+8newE2E cases passin2TZ; code unchanged fromacceptedP4.3. [Gate verdict](evidence/g4/verdict.json) and [scope/limits](evidence/g4/report.md). Realdevices/Sync/liveAPI/remoteCI remain unclaimed downstreamgates, not waived.

P5.1 independentPASS at929951d, integratedad768e5 withroot-onlyknownEOFblanklineremoval (NB-P51-1RESOLVED). 348tests+8newindependentcancellationprobesin2TZ andpriorregressionspass; integrationcleanchecks/hashmatch. [Review](evidence/p5-1/qa/verdict.json), [integrationdiff/checks](evidence/p5-1/integration/reviewed-tree-comparison.json). A10finalclosurewaitsG5; P5.2template-readiness andP5.3batchpreview remainpending.

P5.2 independentPASS at603bd71, integrated6461e5;373tests2TZ+6matrix+4edgeprobes andpriorregressionsPASS, cleanintegrationchecks/hashmatch. Minor NB-2(firstmetadataevent no prediff) andNB-3(complexYAML protected values) docsclarified in reviewedrootdiff; runtimeunchanged. **P52-NB1 / OPEN、minor、assignedP5.3/G5**: canonicalfrontmatterserializer lacksdepth/nodebudget; BigInt/deep15000 canthrow. Addsharedbounded snapshot fail-safe forP5.3preview/resource requirements andauto-readiness, retainnormalcanonicalform, no uservaluecoercion. A12finalclosurestillawaitsP5.3+G5. [QA](evidence/p5-2/qa/verdict.json).

## P5.3 independent QA blockers (candidate only)

Formal QA atd19540f **FAIL** afterquotaresetresume: **P53-B1 OPEN/high/blocking** exactFM read/post-geocode async drift sends2unplanned requests beforeconflict; **P53-B2 OPEN/medium/blocking** requires-lookup alias/identity map silentlyacceptschangedidentity. 1000filepool1/pool2/cancelresources independentlypass; thatdoesnotwaiveguards. [Verdict](evidence/p5-3/qa/verdict.json). Firstrework1/2 dispatchedAGY390479 in/tmp/diary-p53-r1, withminorprebudgetencoding/rootProxycatch/EOFcleanup included. SourceNOTintegrated; G5PENDING.

P5.3 QA2 at1503719: **P53-B1/B2 independently CLOSED**; NB1/NB3 CLOSED,390tests2TZ and prior regression/resource suites PASS. **P53-R1-B1 OPEN/medium/blocking** remains from NB2: uncaught metadata/cache/Proxy/field getter errors in autoFillReadiness public/event/timer boundaries and batchPlanner assessment/revalidation. Five adversarial failures; [formal verdict](evidence/p5-3/attempt-2/qa/verdict.json), [new suite](evidence/p5-3/attempt-2/qa/independent/p53-rework1-adversarial.test.ts). Final rework2/2 dispatched AGY398875 on1503719, narrowly includes owning autoFillReadiness.ts. If fresh independent review still fails, markP5.3BLOCKED; no third automatic rework. SourceNOTintegrated; G5–G7PENDING.

P5.3 final independentQA3 **PASS** on0c1f633: P53-B1/B2/NB1/NB2/NB3/P53-R1-B1 and P52-NB1 **RESOLVED**; all prior failures10/10 and4new adversarial groups pass in2TZ,393tests and actual1000commits pool1/2/cancel pass. [Final verdict](evidence/p5-3/attempt-3/qa/verdict.json). Only final reviewed product tree integrated8c3e32f, source/test/build/docs equal excluding audit; clean integration npmci/typecheck/test/build and matchinghash pass. A10/A12 final closure still requires G5 originalphase gate.

G5 independent originalPhase5 **PASS** atdeb8975; A10/A12 closed.393tests2TZ,6newcrosscomponent suites,16prior suites preserved with explicit cancelled-modal fixture adaptation,actual1000writable note resources in both pools and cancellation pass. [Verdict](evidence/g5/verdict.json). Product tree unchanged in root integration afterreview; historical audit log whitespace not rewritten. Realdevice/Sync/liveAPI and remoteCI gates preserved forPhase6–7.

## P6.1 documentation QA blockers (candidate only)

IndependentQA1 technicalFAIL atd1c38e2: P61-QA-B1/B2 medium attribution/license precision, B3 high invented approval/publication policy restrictions, B4 medium privacy logging/timezone/serialization accuracy, B5 medium requestparam inventory, B6 medium AQI rounding/2012 O3 fallback wording. [Verdict](evidence/p6-1/qa/verdict.json). Runtimeunchanged/393tests pass; candidate docsNOTintegrated. Scoped docs-only rework1/2 AGY418450 dispatched. Genuine license/author decisions remainpending; finish authorizedcorrections/review first, no P6.2dependencybypass or extra policy approvals.

P6.1 QA2 technical **PASS**, all P61-QA-B1..B6 closed atdfa9c3e; overall **BLOCKED** solely onHD-1 rootLICENSE/copyright andHD-2 exactpublicauthor. Reviewedpartialdocs safely integratedf2e46f7, product/doc tree identical toreviewedcandidate, cleaninstall/typecheck/393tests/build/hash pass. [QA2 verdict](evidence/p6-1/attempt-2/qa/verdict.json), [integration](evidence/p6-1/integration/reviewed-tree-comparison.json). Humanblock doesnotconsume secondrework; P6.2dependency remainsunmet, G6/G7PENDING. Existingversion/minApp preserved; postREADYpublish permission neitherrequested norprerequisite.

P6.1 full **PASS** afteruserapprovedMIT/2026SyuanVenn/authorSyuanVenn. [IndependentmetadataQA](evidence/p6-1/metadata/qa/verdict.json) PASS270cb70, allHD1/HD2resolved. Integrated13b6b02 withidenticalproducttree and clean npmci/typecheck393tests/buildmatchinghash. A14/A15P61scopeclosed; G6recheckpending. P6.2unlocked; noCI/device/publication claim.

## P6.2 candidate-only independent QA blockers

At0ca03d4 independentQAFAIL: **P62-QA-B1 critical/P1 OPEN** unsafeoutDir recursive deletion; B2high skippedsteps falsePASS; B3high acceptedprovenance/checksum/asset tampering; B4medium YAMLtrigger/secretsbracket bypass. All destructiveprobes confineddisposabletempfixtures, realuser/main/data nevertargeted. [Verdict](evidence/p6-2/qa/verdict.json). Actualworkflowpins/audit0/393TS+5tooling/buildhashpass do not waivecounterexamples. FailedcandidateNOTintegrated; blocksstableacceptance. Rework1/2 scopedworker470786 in/tmp/diary-p62-r1. Node22/remoteCImissing areseparategaps, not fabricatedQAFAIL. G6/G7pending.

P6.2 QA2FAILat81104df: original22semanticprobesPASS andNode22actualruntimeverified; originalB1pathcasesclosed butresidualdata-protectionraceF3remain. **P62-QA2-F1highOPEN** literalnullJSONbypass; **F2highOPEN** contradictory/forgedcommandandskipprovenance; **F3mediumOPEN** concurrentuseroutputdeletion; **F4mediumOPEN** bare/functionsecrets expressionbypass. [QA2 verdict](evidence/p6-2/attempt-2/qa/verdict.json). FINALrework2/2worker520089 on81104df, sourceNOTintegrated. No thirdautomaticroundifstillFAIL; allsimulatedraces/destructiveprobesonlydisposablefixtures, usermain/realdatauntouched. G6CIremoteNOTEXECUTEDseparategate.

P6.2 FINALClaudeQA3formalFAIL atf3fb5d0. PrioroutDir/provenance/metadata/Node22blockers CLOSED; original31semanticprobes and393TS+13toolingNode22/26+cleanbuild/audit0PASS. **P62-QA3-B1highOPEN** uppercase/mixed-caseSECRETS/GITHUB/INPUTS bypassesvalidator despitecase-insensitiveGitHubcontextsemantics; rootreproducedplaceholderonly. [Finalverdict](evidence/p6-2/attempt-3/qa-claude-provider-recheck/verdict.json). Automaticrework2/2EXHAUSTED=>**P6.2BLOCKED**, candidatesNOTintegrated. ConcreteoptionalONEextra-roundproposal requiresuserapproval; no renaming/budgetreset. NonregularassetEISDIRfailclosedminor recorded, no unsafePASS. G6/G7pending.

P6.2 finaluserauthorizedexceptionQA **PASS** b538cfd; P62-QA3-B1 andalloriginalB1..B4/QA2F1..F4 **RESOLVED**. [QA](evidence/p6-2/exception-1/qa/verdict.json):92newcasechecks/31priorprobes/393TS+15toolingNode22/26,onlineaudit0. Integratedc762da9 withidenticalproducttree/exactSHAcleanarchivebuildverified,fullintegrationchecks/hashpass. Failedearliercandidates neveraccepted. A16CIcodeimplemented andG6actualremoteCI PASS (run47052895744); SigstoreNOTEXECUTED; A17localprovenancecomplete butG7devicegatesremain. EISDIRfailclosedminor/regexscope/unsignedJSONlimitationsdocumented, notwaivedhighrisk. Originalautomatic2+explicitmanual1historypreserved.

G6 finalindependentgate **PASS** at5d459ef after actualremoteCI run47052895744 (head5d459ef; PRmergecheckout4b31607 treeabee9256 equals reviewedtree; allsteps success; 393TS+15toolingin2TZ; audit0; sixfileartifact APIsha256`2f8814e7…7ad8` matches and `main.js` `16cf06b4…` matches baseline). `release-build.yml`/`actions/attest` remainNOT_EXECUTED and unclaimed. Prior G6-RCI-1 wasclosed by explicituser-authorized newnon-mainbranch+draftPR/CI; remote main0721ae9unchanged; no merge/tag/release/publish. G7device gatesremainPENDING; releaseNOT_READY. [original G6 gate verdict (historical BLOCKED, G6-RCI-1)](evidence/g6/verdict.json), [remote-continuation PASS verdict](evidence/g6/remote-continuation/verdict.json), [root acceptance](evidence/g6/root-remote-acceptance.json).

G7 FINAL independent closure **PASS / READY_FOR_RELEASE**: [verdict](evidence/g7/final-closure/reviewer/verdict.json), [report](reports/ready-for-release.md). Linux D0-D9 explicitly confirmed after iOS/Android M0-M7 PASS report; original BLOCKED gate resolved by direct maintainer attestations, no fabricated versions/screenshots/hash measurements. A01–A17 PASS; no new P1. Runtime/source unchanged from5d459ef, no final publication executed. Historical FAIL/BLOCKED evidence retained.
