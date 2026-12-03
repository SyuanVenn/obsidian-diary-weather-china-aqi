# P4.2 attempt 1 实施报告

- 任务：Phase 4 / P4.2（A06、A07）字段来源、所有权与天气归档生命周期
- 仓库工作树：`/tmp/diary-p42-worker`（分支 `audit/p4-2`）
- 基线：`7720b60350d37ffc9618790e630b3151fe87fb03`
- 候选：`4c3d65a1a239dd6590b0362f87d0a5872463d23f`
- 判据：`docs/audit/designs/phase-4-decision-brief.md` 与 `phase-4-provenance-draft.md` 的已批准推荐项；P4.1 产品批准记录已读取，未再请求确认。
- 证据边界：全程合成 Vault、假时钟、假请求；未访问真实 Vault、实时天气/地理编码 API，未 push，未改依赖/锁文件。

## 1. 实现摘要

1. **持久化结构**：新增可配置命名空间（默认 `diary_weather_meta`），内部 `schemaVersion`/`writer`/`writerVersion`/`weather`/`aqi`；每字段记录包含精确 `value`、`valueSha256`、日期、地点身份摘要、实际端点/数据集/`model: null`/样本类型、抓取 UTC 时间、状态与 `stateBasis`、覆盖率、模板摘要与 `provenanceOrigin`。保留未知顶层键与字段记录未知子键。
2. **哈希**：`src/core/provenanceHash.ts` 统一入口；优先 WebCrypto，缺失或抛错时使用纯 TypeScript SHA-256；无 Node 运行时依赖。身份摘要输入为 `SHA-256(canonical(cityIdentityKey(record) + timezone))`，不写明文坐标。
3. **城市身份**：`cityCache.ts` 新增只读的 `resolveCachedCityRecord`，保留旧 `resolveCachedCity` 行为与旧缓存持久格式。
4. **路由事实**：`fetchWeather` 返回实际使用端点的 `route`，并新增 `localTodayISO(location)`；状态/资格按地点当地日界，`fetchedAt` 取 UTC。
5. **写入**：正常填充/显式 force 在同一 `processFrontMatter` 事务写值与来源记录；所有哈希在进入回调前完成，回调内无 `await`。单项写入只写该项记录；碰撞/损坏/外来 writer/更高 schema 整篇 conflict，含地点。
6. **自动更新**：新增单笔记命令 `update-current-note-archived-weather`，经现有文件对象锁，仅更新确实属于插件且值/日期/地点身份/模板/状态仍匹配的天气记录；成功写一层 `previous` 并清除 `pending`，失败保留旧值且仅在安全条件仍满足时写脱敏 `pending`。AQI 自动更新保持禁用。
7. **设置**：新增 `provenanceEnabled=false`、`provenanceKey`、`autoUpdateWeatherArchive=false`、`autoUpdateAqiArchive=false`；设置页可发现、可关闭；关闭 provenance 不创建/删除/改写已有元信息。
8. **旧字段**：无 provenance 的非空字段归用户，不补记录、不自动更新；force 仍按原规则覆盖并写新 `observed` 记录。`adopted-match` 类型与 `planRollback` 纯函数已建立，命令/UI 留 P4.3。

## 2. 上游预查三项结论

| 项 | 结论 | 处理与证据 |
|---|---|---|
| 1. F1 等待 | **测试同步错误**，非产品缺陷。async `startFill` 直接返回 Promise 被展平，调用方 `await` 等待天气完成。 | 改为返回 `{ pending }` 并在调用方解构；`tests.txt` 中 F1 通过。 |
| 2. 首次 hash await 前的快照 | **已证实缺陷**。旧顺序在 `await cityIdentityDigest` 之后才读取 `configVersion` 并建立文件快照；deferred-hash 期间改设置或按文件名日期改名会被当作新状态接受。 | 用真实回归测试 + 临时 pre-fix 仿真复现：两项均返回 `updated` 而非 `conflict`（见 `reproduction-prefix.txt`）。修复为在第一个 await 前固定 settingsVersion、文件 path/basename/file、日期/地点原值与 namespace canonical，并在每个 await 后与回调内复验；复制源码已恢复，无 TEMP 标记。 |
| 3. 损坏的 plain-object 记录 | **已证实缺陷**。旧分类只要求 `weather`/`aqi` 是普通对象，`{}` 或缺必需字段会被当作可合并命名空间并静默覆盖。 | 复现：`readProvenance` 返回 plugin、D4 填充成功（`reproduction-prefix.txt`）。修复为已知字段必须通过 `isFieldProvenance`，否则整篇 invalid/conflict；未知键保留逻辑不变。 |

## 3. 设计条款 / 矩阵覆盖

| 矩阵 | 覆盖测试 | 结果 |
|---|---|---|
| A1–A7 格式、哈希、JSON/YAML、无坐标泄漏 | `test/note-provenance.test.ts` A1–A7；`test/provenance.test.ts` SHA-256/NIST/中文/长串/无 WebCrypto/身份时区 | PASS |
| B1–B10 来源事实与生命周期 | 路由/状态边界、AQI 标准边界、UTC `fetchedAt`、地点时区、legacy/manual/default、覆盖率、默认城市固定（B9/B10） | PASS |
| C1–C12 所有权与自动更新 | 旧字段跳过、开关关闭、归档成功/失败/pending、用户编辑（含空白）、地点变化、日期/配置竞态、模板变化、T-5/T-6、未来记录、AQI 独立 | PASS |
| D1–D9 碰撞与命名空间 | 缺失创建、字符串/数字/数组/外来 writer/非法 schema/损坏记录/更高版本阻断、未知键保留、键名校验、关闭不触碰 | PASS |
| F1/F2/F6/F7 同步、事务与回归 | 请求期间 namespace 变更、回调抛错不提交、254 项全量回归、typecheck/build、仅依赖 obsidian、全程合成数据 | PASS |
| 额外关注 | Date/ISO 往返、缺失 `provenanceOrigin` 不可信、哈希在 crypto 缺失时仍强、回调内无 await、实际路由而非事后推断、两接口独立失败、metadata-only pending 准确报告 | PASS |

全量测试：**254 项通过**（基线 190 + 新增 64），无放宽旧断言。

## 4. 未实现但属于 P4.3 的范围

- `settingsSchemaVersion` 迁移及其串行队列/持久基线/显式意图重放。
- 旧笔记逐文件显式采用与预览命令、`adopted-match` 写入、移除来源命令、回滚命令/UI。
- 自动归档回滚的命令接线（`previous` 与纯函数 `planRollback` 已建立，含 `rollbackSuppressedAt` 抑制标记）。
- 正式文档更新（CAMS 模型估算、非官方 AQI、默认关闭说明）与真实平台/Sync 实测。
- AQI 自动更新策略与真实 API 归档可用性验证（本阶段按批准保持禁用）。

## 5. 残余风险

1. 真实 Obsidian 的嵌套属性面板与 Obsidian Sync 冲突未实测；仅合成 Vault 验证。
2. 移动端若 `crypto.subtle` 不可用，依赖纯 TS SHA-256 后备；后备已与实现/已知向量对照，但未在真实移动端运行。
3. 依赖 `processFrontMatter` 回调抛错不提交的事务语义；不声称字节级原子性。
4. YAML 可能把日期/ISO 读成 `Date`；读取方已兼容，写入方仍写字符串。
5. 设置页开关的 DOM 渲染未在单测中执行（测试 stub 仅记录命令）；默认值、校验与保存路径已测试，UI 代码经检查。
6. 时间窗/文件名日期竞态已按快照复验阻断，但无法覆盖同步层“最后写入获胜”。

## 6. 回滚说明

- 本候选仅包含两个未推送提交：`7c8a002`（实现）与 `4c3d65a`（补充测试）。
- 代码回滚：`git revert 4c3d65a 7c8a002` 或切回基线 `7720b60`；不涉及 `data.json` 或笔记迁移。
- 功能回滚：设置页关闭 `provenanceEnabled` 即停止读取/写入来源命名空间；已有属性不会被删除。未执行任何真实 Vault 写入。

## 7. 检查命令与证据

| 命令 | 退出码 | 证据 |
|---|---|---|
| `npm ci` | 0 | `npm-ci.txt` |
| `npm run typecheck` | 0 | `typecheck.txt` |
| `npm test` | 0（254 pass / 0 fail） | `tests.txt` |
| `npm run build` | 0 | `build.txt` |
| `sha256sum main.js` | 0（`ab505547cbad7b78ad0df3e7aadbdd2b8fe31ce179333acd85b59a0d6f416b34`） | `main.js.sha256` |
| 实现前新回归 | 1（预期失败） | `tests-before.txt` |
| pre-fix 仿真复现 | 1（预期失败，status `updated`） | `reproduction-prefix.txt` |
| bundle 依赖检查 | 0（仅 `require("obsidian")`） | `build.txt` / 本报告 |

## 8. 候选文件

`src/api/openMeteo.ts`、`src/core/cityCache.ts`、`src/core/noteProcessor.ts`、`src/core/provenance.ts`（新）、`src/core/provenanceHash.ts`（新）、`src/core/settingsValidation.ts`、`src/main.ts`、`src/settings.ts`、`src/types.ts`、`test/main-provenance.test.ts`（新）、`test/note-provenance.test.ts`（新）、`test/provenance-lifecycle.test.ts`（新）、`test/provenance.test.ts`（新）、`test/stubs/obsidian.ts`。均在合同允许路径内；未修改 AQI 算法、队列、调度、城市缓存持久格式、原命令 ID/中文默认属性、依赖/锁文件。
