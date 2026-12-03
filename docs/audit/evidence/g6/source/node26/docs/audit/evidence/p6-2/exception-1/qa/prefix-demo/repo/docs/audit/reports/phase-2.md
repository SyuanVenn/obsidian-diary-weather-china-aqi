# Phase 2 交付报告

**Phase:** Phase 2 — 写入安全（A04/A05/A08/A13）

**Base SHA / Head SHA:** `0721ae91332eb3cc5d62cd08d3c635298497ff7a` / `0721ae91332eb3cc5d62cd08d3c635298497ff7a`（Phase 2 改动未提交）

**Status:** PASS（本地实现、类型检查、73 项测试与构建通过；独立 reviewer 审查仍 pending）

## 前置阶段验收核对

- 开始时 `git status --short` 为空，HEAD 为 `0721ae9`。
- `docs/audit/reports/phase-1.md` 标记 Phase 1 为 PASS，Phase 0 报告同为 PASS。
- 仓库仍无独立 reviewer 记录；Phase 1 报告为 `Reviewer findings: pending`。
- 本次维护者明确要求“现在仅执行 Phase 2”。据此继续实施，并把该门禁例外记录在此；不替代独立审查。
- 未修改 `docs/audit/orchestration/` 下的上游调度文件。

## 问题与处置

| ID | 证据 | 处置 | 状态 | 剩余风险 |
| --- | --- | --- | --- | --- |
| A04 | `src/core/settingsValidation.ts:164-251`；`src/main.ts:388-425` | 属性名非空/互异/危险键、模板、路径、坐标、时区、自动填充类型与范围校验；加载/保存均运行；无效时不覆盖 `data.json`，命令与自动填充拒绝写入；设置页列出错误 | IMPLEMENTED (pending review) | 错误列表不会在单次按键保存失败后自动刷新；模板占位符未校验；时区依赖 `Intl` |
| A05 | `src/core/noteProcessor.ts:189-510` | 快照（文件身份、日期/地点、天气/AQI 原值、配置版本）→ 查询 → 计划 → 提交；文件身份/配置版本预检；`processFrontMatter` 回调内复查日期与地点源字段和目标字段；force 仅覆盖仍与快照一致的文本；删除/重命名返回 conflict | IMPLEMENTED (pending review) | 预检与提交之间仍有极小重命名竞态；YAML 格式可能重排 |
| A08 | `src/core/noteProcessor.ts:84-154` | `getFieldState` 区分 blank/text/number/boolean/complex；absent/null/空串可写；`false`/`0` 保留；数组/对象不覆盖；地点非文本直接报错 | IMPLEMENTED (pending review) | 复杂值不迁移/规范化；非文本地点阻止整篇写入 |
| A13 | `src/core/noteProcessor.ts:39-60,544-600`；`src/main.ts:206-360` | `FillResult.status` + 逐字段 `fields`；success/partial/unchanged/failed/conflict/busy/cancelled；所有入口经 `runFill` 路径锁；批量汇总细分状态 | IMPLEMENTED (pending review) | `cancelled` 仅预留；取消在 Phase 5；路径锁在重命名瞬间可能留下新路径窗口 |

## Changed files

```text
src/core/noteProcessor.ts
src/core/settingsValidation.ts   (new)
src/main.ts
src/settings.ts
src/ui/citySearchModal.ts
styles.css
test/baseline.test.ts
test/harness/syntheticVault.ts
test/main-lock.test.ts           (new)
test/main-settings.test.ts       (new)
test/settings-validation.test.ts (new)
test/write-safety.test.ts        (new)
docs/audit/issue-register.md
docs/audit/reports/phase-2.md
```

未修改 `src/core/aqi.ts`、`src/api/openMeteo.ts`、命令名称或模板格式。

## Reproduction (before)

测试先于实现编写。首次 `npm test` 被测试辅助函数的 Promise 展平死锁卡住；修正辅助函数后，旧实现仍缺少配置校验、`status`/`fields`、冲突保护和字段类型区分，多个写安全断言失败。由于辅助函数缺陷，未保留旧实现的干净全量失败计数，不能把该次运行当作定量基线；实际产品缺口以本报告和新增测试覆盖为准。

旧实现的直接证据：

- `fillNote` 在 `force` 下不重新检查等待期间的用户编辑；
- `readField` 对任意非空值做 `String()`，复杂地点会被强转；
- `FillResult` 只有 `updated/notices`，没有 `status`/逐字段结果；
- 设置无运行时校验；
- 文件删除/重命名在提交阶段没有明确 conflict。

## Validation (after)

从干净安装执行：

```bash
npm ci
npm run typecheck
npm test
npm run build
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 0 vulnerabilities；esbuild postinstall 被 npm 12 allowScripts 阻止的警告仍在 |
| `npm run typecheck` | 0 | `src` 与 `test` 全部通过 |
| `npm test` | 0 | 73 tests / 73 pass / 0 fail / 0 cancelled；约 130ms；离线 |
| `npm run build` | 0 | 类型检查 + esbuild 成功 |

产物：

```text
main.js 大小：69382 bytes
SHA256：d7180dc4bab9556ae55deb51a499535ab24272ff9ea777dcf203f0a91b65bc33
```

Phase 1 产物为 48590 bytes / `7c2395c7...4982e`。打包产物仍只 `require("obsidian")`。

### 测试矩阵

| 文件 | 测试数 | 覆盖 |
| --- | --- | --- |
| `test/settings-validation.test.ts` | 8 | 空/重复/危险键、模板/类型、路径、缓存坐标/时区、危险城市键、自动填充配置、合法边界 |
| `test/write-safety.test.ts` | 22 | 成功/保留/force、等待期间目标/日期/地点/配置变化、文件删除/重命名、危险地点名、0/false/复杂值、双失败、单失败、AQI NA、特殊字符/正文、null/空串、默认地点补全 |
| `test/main-lock.test.ts` | 1 | 同一文件双入口互斥，第二次返回 `busy` |
| `test/main-settings.test.ts` | 4 | 畸形保存配置、非对象配置、无效编辑不覆盖、版本递增 |
| 既有基线 + AQI | 38 | Phase 0/1 回归，全部保持通过 |

验证要点：

- 配置无效时 `fillNote` 在发出请求前抛错；设置页显示错误；`saveSettings` 返回 false 且不写 `data.json`。
- `force` 下等待期间把天气改为用户值：天气字段为 `conflict`，AQI 可正常写入，整体 `partial`。
- 日期/地点/配置版本变化、文件删除/重命名：`conflict`，零写入。
- `false`/`0`/数组/对象不被覆盖；null/空串可写。
- 双请求失败为 `failed`；单边成功为 `partial`；AQI NA 为 `missing` 且天气仍写。
- 特殊字符模板与正文/未知属性在合成 Vault 中保持；未声称 YAML 字节级不变。
- 地点名 `__proto__` 等危险键在请求和缓存前被拒绝，避免原型污染。

## Manual validation

本阶段未在真实 Obsidian 或真实 Vault 运行；所有验证使用合成 Vault、stub `requestUrl`、stub `processFrontMatter` 与假时钟。没有执行联网回填。

YAML 注释与 Obsidian 真实格式化未验证：`processFrontMatter` 由 Obsidian 实现，可能重排注释/缩进；本阶段只验证正文、未知属性和特殊字符值在代表性合成模型中的行为，不声称字节级保持。

## Compatibility and data migration

- 命令名、Frontmatter 默认属性、天气/AQI 模板、自动填充与批量调度保留。
- 默认模式仍只补空；force 仍覆盖天气/AQI、保留地点，但不再覆盖等待期间的新编辑或非文本值。
- 配置无效时不覆盖 `data.json`，原文件保留供修复；修复后下一次保存生效。
- 无数据迁移；已写入笔记不被自动重写。
- `FillResult` 内部结构扩展；提示文本与批量汇总新增 partial/conflict/cancelled 分类。

## Rollback

还原 `src/core/noteProcessor.ts`、`src/main.ts`、`src/settings.ts`、`src/ui/citySearchModal.ts`、`styles.css` 及测试/台账改动，删除 `src/core/settingsValidation.ts` 和新增测试文件；执行 `npm ci && npm run typecheck && npm test && npm run build`。无需数据迁移。

## Decisions requiring approval

1. **无效配置阻断写入**：当前任何配置错误都阻止所有笔记写入，直到设置修复；`data.json` 不覆盖。
2. **force 边界**：force 只覆盖 blank/text；`false`、`0`、数组、对象保留。是否允许强制覆盖这些值需确认。
3. **非文本地点**：`地点` 为数字/布尔/对象时整篇中止，不做字符串化或猜测。
4. **YAML 格式**：不保证注释/缩进/字节级不变；只保证目标值与正文逻辑内容。
5. **cancelled 状态**：类型已预留，取消语义留待 Phase 5。
6. **文件锁**：沿用路径键；重命名瞬间新路径可能短暂不受旧锁约束。
7. **提交与推送**：Phase 2 改动尚未提交；需单独授权。

## Reviewer findings

待独立审查。实现者未将 A04/A05/A08/A13 自判为 PASS，只标记 IMPLEMENTED (pending review)。建议重点检查：

- 配置校验对恶意/畸形 `data.json` 的覆盖；
- 快照时间点（尤其地理编码之前）与提交回调的复查；
- force 在用户编辑、非文本值、配置版本变化下的行为；
- 文件删除/重命名与路径锁；
- 状态/字段结果是否与实际写入一致；
- 是否过度依赖合成 YAML 模型。

## 残余风险摘要

- 未做真实 Obsidian/YAML 注释、移动端或联网验证。
- 设置页错误列表不会实时刷新；模板占位符未校验。
- 预检与 `processFrontMatter` 之间仍有极小文件重命名竞态。
- `cancelled` 未实现，Phase 5 处理。
- 路径锁在重命名瞬间可能留下新路径并发窗口。
- 既有旧缓存若缺少 `name`/坐标/时区会被视为无效配置，写入会中止直到修复。
