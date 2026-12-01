# Phase 1 交付报告

**Phase:** Phase 1 — AQI（A01/A02/A03）

**Base SHA / Head SHA:** `cfd9038ca762ee6e62fb3a2556ebc84fd224e364` / `cfd9038ca762ee6e62fb3a2556ebc84fd224e364`（Phase 1 改动未提交）

**Status:** PASS（本地实现、类型检查、测试与构建通过；独立 reviewer 审查仍 pending）

## 前置阶段验收核对

- 开始时 `git status --short` 为空，HEAD 为 `cfd9038`。
- `docs/audit/phase-0-report.md` 标记 Phase 0 为 PASS；测试、typecheck、build 均可重复运行。
- 仓库中没有独立 reviewer 的 Phase 0 审查记录（Phase 0 报告本身为 `Reviewer findings: pending`）。
- 本次维护者明确要求“现在仅执行 Phase 1”。据此继续实施，并在本报告记录该门禁例外；这不等于替代独立审查。

## 标准依据

2026-12-02 从生态环境部官方页面下载并核对以下正式文件：

| 文件 | 关键条款 | 用途 |
| --- | --- | --- |
| [HJ 633—2026](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/jcffbz/202602/t20260225_1144441.shtml) | 4.2.2、4.2.4—4.2.6、表 3、4.3.1 | 2026-03-01 起的 AQI 指标、浓度修约、IAQI/AQI 计算、首要污染物 |
| [HJ 663—2026](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/jcffbz/202602/t20260225_1144459.shtml) | 6.1.1、6.1.2 | 数据有效性与 O3 日最大 8 小时例外 |
| [GB 3095—2026](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqhjzlbz/202602/t20260225_1144419.shtml) | 表 4 | 日均 20 小时、8 小时窗口 6 小时、1 小时采样有效性 |
| GB/T 8170—2008 | 3.2 | 四舍六入五成双；一次修约到位 |
| HJ 633—2012（[官方发布页所附 PDF](https://sthjt.henan.gov.cn/2012/03-13/1374745.html)） | 5.1.2、6.2、表 1 | 2016-01-01 至 2026-02-28 的旧标准与 O3 双指标 |

已确认的关键事实：

- HJ 633—2026 自 2026-03-01 实施并代替 HJ 633—2012；HJ 633—2012 自 2016-01-01 实施。
- 新版表 3 的 PM10 100 档断点为 120，PM2.5 为 60；GB 3095 的 2031 年终期限值不是 AQI 断点。
- 新版日均浓度按 GB/T 8170 修约：SO2、NO2、O3、PM10、PM2.5 到整数，CO 到 1 位小数；IAQI 与 AQI 向上进位。
- 新版日报为 6 项指标；旧版日报为 7 项，O3 日最大 1 小时与日最大 8 小时都参与 IAQI。
- O3 日最大 8 小时至少 14 个有效窗口；不足 14 时，仅当日最大 8 小时浓度超过 160 µg/m³（GB 3095 二级日均限值）才仍有效。
- Open-Meteo 在 `timezone` 参数下返回目标地点本地、无偏移的 `T{00-23}:00` 标签；解析器只接受该形式，带 `Z` 或偏移的标签记为 `invalidTimestamps`，不猜测时区。日界以目标地点本地日期为准。
- Open-Meteo 空气质量小时值是 CAMS 模式**瞬时值**，不是实测小时均值；该差异已记录在 `quality.providerSampleType` 与本报告中。

## 问题与处置

| ID | 证据 | 处置 | 状态 | 剩余风险 |
| --- | --- | --- | --- | --- |
| A01 | `src/core/aqi.ts:53-104,188` | 新增按日期选择标准的 `standardForDate`；新版/旧版断点独立为配置表；2026-03-01 起新版，2016-01-01—2026-02-28 旧版，更早日期 `unsupported` | IMPLEMENTED (pending review) | 历史日期策略待维护者确认；README/PRD 仍写 2012 版 |
| A02 | `src/core/aqi.ts:205-269,441-580,700-770` | 实现 GB/T 8170 修约、IAQI 向上取整、20 小时日均、O3 17 窗口/每窗 6 小时/14 窗口/160 例外、缺失污染物部分结果与 NA | IMPLEMENTED (pending review) | 旧版浓度修约无明文，采用未修约均值；缺失规则保守套用于旧版 |
| A03 | `src/core/aqi.ts:335-439` | 时间标签正规化、重复/跨日/乱序/长度不一致检测、非有限与负值排除、0 有效、CO 单位换算与未知单位拒绝 | IMPLEMENTED (pending review) | 上游小时值为模式瞬时值；偏移时间戳直接拒绝 |

结果结构见 `src/types.ts:41-94`：`value` 可为 null，附 `standard`、`category`、`missing`、`perPollutant`、`coverage`、`quality`、`source`、`notes`。`src/core/noteProcessor.ts:79-88` 在 NA 时不写 AQI 字段，部分结果照常写入并提示缺项。

## Changed files

```text
src/core/aqi.ts
src/types.ts
src/core/noteProcessor.ts
test/aqi-standards.test.ts
test/baseline.test.ts
test/harness/fixtures.ts
docs/audit/issue-register.md
docs/audit/reports/phase-1.md
```

未修改 `src/main.ts`、`src/settings.ts`、UI、调度与批量逻辑。

## Reproduction (before)

实现前运行：

```bash
npm run typecheck   # 退出码 0（测试为新契约的局部类型视图）
npm test            # 退出码 1
```

结果：28 个测试，11 pass / 17 fail。失败集中在：

- 新版标准日期选择与 PM2.5 60 / PM10 120 断点；
- IAQI 向上取整与 GB/T 8170；
- 20 小时、O3 6 小时/13/14 窗口及例外；
- 缺失污染物 100/101 分界、全缺 NA、并列首要污染物；
- 重复/跨日/乱序/长度不一致、CO 单位、O3 >800；
- 2016-01-01 前的无标准日期。

## Validation (after)

从干净安装开始：

```bash
npm ci
npm run typecheck
npm test
npm run build
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 18 个包；0 vulnerabilities；esbuild postinstall 被 npm 12 allowScripts 阻止的警告仍在 |
| `npm run typecheck` | 0 | `src` 与 `test` 全部通过 |
| `npm test` | 0 | 38 tests / 38 pass / 0 fail；约 97ms；离线 |
| `npm run build` | 0 | 类型检查 + esbuild 成功 |

产物：

```text
main.js 大小：48590 bytes
SHA256：7c2395c70dd7033438d0e89f04e775ff55a508d779d50b44942acddaf644982e
```

Phase 0 产物 SHA 为 `6f9f4450...c907f8b`，本次变化符合 AQI 实现变更。打包产物仍只 `require("obsidian")`；`src/` 无 Node 内置模块、原生 `fetch`、axios 或 `require`。

### 新增测试矩阵

`test/aqi-standards.test.ts` 共 25 个测试：

- 新版/旧版全部断点及断点相邻值；
- PM2.5 75 → 114、PM2.5 59/60/61、PM10 119/120/121；
- GB/T 8170 半偶数、CO 0.35/0.25、IAQI 进位；
- 20 小时阈值、O3 5/6 小时窗口、13/14 窗口、160 例外；
- 缺失污染物 >100 部分结果、≤100 NA、全缺 NA；
- 0、NaN、Infinity、负值、重复、跨日、乱序、长度不一致、时区后缀；
- CO µg/m³ 换算与未知单位拒绝；
- O3 >800 新版 300 封顶、旧版 1 小时回退、旧版 O3 双指标；
- 2026-02-28/2026-03-01 标准切换、2016-01-01 前 unsupported。

`test/baseline.test.ts` 共 13 个测试，其中新增两个集成场景：

- AQI NA 时只写天气，不写 AQI 字段；
- 部分结果写入 AQI 并给出缺项提示。

期望值使用硬编码断点/独立测试公式与固定 fixture，不以生产函数自身生成期望值。

## Manual validation

执行于合成 Test 库 `/home/primeverose/Documents/Test`，使用隔离配置启动的 Obsidian 1.15.1 实例；未打开或修改任何真实用户 Vault，未进行移动端测试。通过 Obsidian 插件实际加载 Phase 1 `main.js`，依次调用 `runFill`：

| 笔记 | 日期/地点 | 结果 | 复核 |
| --- | --- | --- | --- |
| `Phase1-新标准-2026-12-02.md` | 2026-12-02 / 上海 | 天气 `毛毛雨（16~23℃）`；AQI `110（轻度污染）` | 实时 API 数据复算为 HJ 633-2026，PM2.5 71 → IAQI 110，一致 |
| `Phase1-旧标准-2026-02-28.md` | 2026-02-28 / 上海 | 天气 `小毛毛雨（8~14℃）`（归档接口）；AQI `56（良）` | 实时 API 数据复算为 HJ 633-2012，PM2.5 39.21 → IAQI 56，一致 |
| `Phase1-强制刷新.md` | 2026-12-02 / 上海 | 覆盖假天气与假 AQI，地点保留上海 | force 语义通过 |
| `Phase1-新标准-2026-12-02.md` 二次执行 | 同上 | `outcome = unchanged`，文件字节不变 | 默认模式保留已有值通过 |

同时确认三条命令已注册；旧日期复算结果包含 `O3-1h` 指标。实时 API 调用仅针对上海的两个测试日期，属于本次测试授权范围。未在真实用户 Vault、移动端或大量请求下测试。

验证边界：

- 全量 AQI 复算调用的是同一构建的 `computeDailyAqi`，因此主要验证 `requestUrl`、单位、日期适配与 `processFrontMatter` 集成，不构成独立算法验证。
- 另用独立脚本手算 PM2.5：2026-12-02 原始均值 71.225 → 修约 71 → 新版 IAQI 110；2026-02-28 均值 39.2083 → 旧版 IAQI 56。与插件输出一致，且两天分别排除另一种标准的取值（新版 110 vs 旧版 96；旧版 56 vs 新版 58）。
- 旧日期 56 依赖“旧标准不做浓度修约”的策略；若改按 GB/T 8170 先修约到 39，旧版 IAQI 为 55。该策略仍待维护者确认。
- 测试通过 `plugin.runFill(...)` 直接调用核心流程，未经过命令面板的 `checkCallback` 与 Notice 展示；命令 ID 注册已核对。
- 2026-12-02 是当日预报数据，后续模型更新可能改变数值；表中是测试时快照。
- 隔离实例与已有实例同时打开同一 Test 库存在 `workspace.json` 争用风险；测试后已关闭隔离实例，未发现数据损坏。

## Compatibility and data migration

- 输出模板、Frontmatter 属性名、命令、自动填充与批量调度未改。
- 完整数据仍写原来的 AQI 字符串；NA 时不写 AQI，避免 `null`/`0` 冒充。
- 旧日期 AQI 会因 IAQI 进位、20 小时有效性、O3 双指标而与旧实现不同；这是修正，不是数据迁移。
- 非强制模式仍保留已有 AQI；只有强制刷新才覆盖。无需迁移 `data.json` 或笔记。
- 新日期使用 HJ 633-2026；旧日期使用 HJ 633-2012；2016-01-01 前无适用标准。

## Rollback

1. 还原 `src/core/aqi.ts`、`src/types.ts`、`src/core/noteProcessor.ts`、`test/baseline.test.ts`、`test/harness/fixtures.ts`，删除 `test/aqi-standards.test.ts`。
2. 还原 `docs/audit/issue-register.md`。
3. 执行 `npm ci && npm run typecheck && npm test && npm run build`。

无需数据回滚；已写入的 Frontmatter 不会被自动改写，用户可用强制刷新重新计算。

## Decisions requiring approval

1. **历史日期标准策略**：当前按日期选择 2016/2026 标准，并以 2016-01-01 为下界。AGENTS 将其列为“待维护者确认”的产品默认，需确认。
2. **旧版浓度修约**：HJ 633-2012 未明文引用 GB/T 8170；当前旧日期不做浓度修约，仅 IAQI 进位。需确认或改为统一修约。
3. **旧版 O3 1 小时日均最大值有效性**：当前只要至少有 1 个有效小时值即计算；标准未给出日最大 1 小时的最低小时数。该策略需确认。
4. **O3 例外限值**：使用 160 µg/m³（GB 3095 二级日最大 8 小时限值）。需确认是否应采用其他限值。
5. **缺失规则适用范围**：新版缺失规则同样保守应用于旧日期；旧标准未规定 NA 语义。
6. **README/PRD 更新**：仍描述 HJ 633-2012 与旧断点；按阶段范围未修改，留待 Phase 6（A14）。
7. **提交与推送**：Phase 1 改动尚未提交；需单独授权。

## Reviewer findings

待独立审查。实现者未将 A01–A03 自判为 PASS，仅标记 IMPLEMENTED (pending review)。审查应重点核对：

- 新版/旧版断点与表 3 原文；
- GB/T 8170 边界与浮点容差；
- O3 17 窗口、每窗 6 小时、14 窗口、160 例外；
- 旧版 O3 1 小时/8 小时双指标与 >800 回退；
- 缺失污染物 100/101 与全缺 NA；
- 旧日期策略、模型瞬时值声明与 README 缺口。

## 残余风险摘要

- 上游为 CAMS 模式瞬时小时值，空间分辨率约 11/45 km；结果不能等同官方监测站 AQI。
- 旧标准未规定浓度修约与日最大 1 小时最低有效小时数，当前策略为插件决定。
- 已在 Test 库完成真实 Obsidian 集成与少量联网 API 验证；尚未覆盖移动端、真实用户 Vault、批量限流或异常网络。
- `npm ci` 下 esbuild postinstall 仍被 npm 12 allowScripts 阻止；当前构建可用，CI 阶段需处理。
- README/PRD 尚未同步新标准，文档层仍存在 A14 风险。
