# P4.1 技术设计审查报告

- 任务：P4.1 技术设计审查 / 独立 QA
- 角色：独立 Reviewer（非设计作者；只读仓库，未修改 tracked 文件，未提交、未启动下游）
- reviewed_sha：`3f5f5b3d11211bb0453be9b49ae4edda2278d68c`
- 设计文档：`docs/audit/designs/phase-4-provenance-draft.md`
- 技术结论：**FAIL**
- 产品批准门禁：**AWAITING_USER**（D1–D8 仍待用户决定；本报告不替代产品批准，P4.1 总门禁保持 pending）

## 1. 结论摘要

设计主体方向与 Phase 4 任务书基本一致：单一可配置命名空间、默认关闭、来源标签诚实、碰撞保护、一层 `previous`、旧笔记显式采用。`source/model/coverage` 没有把 API 未返回的模型名写成事实，天气/AQI 归档区别和旧字段保护也保留了下来。

但设计尚未满足 P4.1 的技术合同，存在 5 项阻断问题：

1. 默认城市填充后的地点所有权规则会永久阻止自动更新。
2. 设置写入队列与持久回滚风险只有“须明确”的注记，没有具体处理合同。
3. 设计正文仍声称未知配置键会丢失、REPAIR-003 未完成，与当前源码和已集成事实矛盾。
4. `identity` 与 `templateSha256` 在 `crypto.subtle` 不可用时没有降级合同；简单回退会泄露明文坐标。
5. 旧笔记“值相等即采用”会把重新抓取的来源写成原始来源，仍属于来源推测。

因此技术 verdict 为 FAIL；即使全部修订完成，仍需用户批准 D1–D8 才能关闭 P4.1。

## 2. 验证命令

| 命令 | 退出码 | 结果 | 证据 |
|---|---:|---|---|
| `npm ci` | 0 | 19 个包，0 漏洞；esbuild postinstall 被 npm allowScripts 阻止，但 linux-x64 二进制已存在，test/build 正常 | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 通过 | `typecheck.txt` |
| `npm test` | 0 | 165 项全部通过，0 失败 | `tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production 通过 | `build.txt` |
| `sha256sum main.js` / `git status --short` / `git diff --check` | 0 | `main.js` 121256 字节，SHA256 `4a7c110b...cd39d`；tracked tree 干净 | `repo-state.txt` |

这些命令只证明当前实现与设计所依赖的基线可构建、可测试；它们不证明设计本身正确。

## 3. 设计与当前源码事实核对

| 设计主张 | 当前源码 | 结论 |
|---|---|---|
| API 不返回具体天气/AQI 模型或数据集，`model` 必须为 null | `src/api/openMeteo.ts:479-607` 只解析日/小时、单位与位置；未读取 model/dataset | 与 3.3、4.2.2 一致 |
| AQI 的 standard/coverage/perPollutant/quality/source 来自 `AqiResult` | `src/types.ts:69-119`；`src/core/aqi.ts:552-577,640-714` | 与 3.2、4.2.3 一致 |
| `resolveCachedCity` 丢弃 provider/providerId/admin1/country | `src/core/cityCache.ts:190-197,203-229` | 与 3.4 一致；P4.2 需新增身份接口 |
| 天气 `D < T-5` 走归档，否则走预报；自动归档资格 `D <= T-6` | `src/api/openMeteo.ts:17,123-136,488` | 与 4.3.1 一致 |
| AQI 所有日期同一端点；早于 2016-01-01 无适用标准 | `src/api/openMeteo.ts:551-568`；`src/core/aqi.ts:188-198,552-581` | 与 4.3.2 一致 |
| 当前 `mergeSettingsData` 会丢弃未知顶层键，REPAIR-003 未完成 | `src/main.ts:87-99` 已保留未知键；`test/main-settings.test.ts:401` 通过；REPAIR-003 已 PASS，integrated SHA `ca031272` | **矛盾**：摘要第 10 条、3.6、7.1 第 6/7 条已过期 |
| 4.2.1 假设 `resolvedFrom=default` 的笔记当前地点字段仍为空 | 正常填充会把默认城市写入空白 `地点`：`src/core/noteProcessor.ts:208-223,300-308,406-410`；`test/write-safety.test.ts:526` | **风险**：4.2.1:180 的 `resolvedFrom=default` 规则与实际行为冲突 |
| `identity` 由 provider+providerId+admin1+country+坐标+时区派生 | `src/core/cityCache.ts:111-122` 的 `cityIdentityKey` 不含时区 | 设计内部及与源码的组成不一致 |
| `crypto.subtle` 可用时写哈希；身份/模板哈希为必选 | `src/` 无 crypto 使用；7.1:793 承认可用性未验证 | **缺口**：无降级合同 |

## 4. Phase 4 逐条验收

| ID | 验收要求 | 状态 | 依据 |
|---|---|---|---|
| ACC-01 | 每字段 provenance 含值快照/哈希、日期、地点身份、来源/模型、标准、抓取时间、状态、覆盖率；可配置命名空间；碰撞检测 | PASS | 设计 4.1–4.2、4.5、4.9.1 |
| ACC-02 | source/model/coverage 可从当前 API 与结果真实获得，不编造模型 | PASS | 设计 3.2–3.3、4.2.2–4.2.3；源码核对通过 |
| ACC-03 | 区分 forecast/provisional/historical-model/manual-legacy-unknown；历史模型不是实测 | PASS | 设计 4.3、4.3.3；路由与标准逻辑一致 |
| ACC-04 | 所有权可在日期/地点/模板/手改/同步时复验 | **FAIL** | 默认城市规则；见 P4.1-B1 |
| ACC-05 | 精确值匹配为主，hash 降级不能失去身份 | **FAIL** | 身份/模板哈希无降级合同；见 P4.1-B4 |
| ACC-06 | metadata 碰撞、未来 schema、未知键受保护 | PASS | 设计 4.5、4.7.1；设置未知键当前已保留 |
| ACC-07 | 自动更新默认关闭；天气/AQI 归档区别；旧字段不动；归档失败保留旧值并标待更新 | PARTIAL | 规则齐全，但默认城市资格受 B1 影响；触发方式未定义 |
| ACC-08 | 一层回滚不能覆盖后来用户编辑 | PASS | 设计 4.6.4、F3/F4 |
| ACC-09 | 配置迁移幂等、保留未知键、失败恢复 | PARTIAL | 4.7.2 有规则，但未知键前提已过期，队列/回滚未合同化 |
| ACC-10 | 队列与持久回滚风险有具体处理合同 | **FAIL** | 4.7.2 + 附注 825 只有“须明确”；见 P4.1-B2 |
| ACC-11 | 旧笔记不批量重写、不推测来源；显式授权、预览、仅限目标文件 | PARTIAL | 4.7.3/D8 方向正确，但“值相等即来源”仍不诚实；见 P4.1-B5 |
| ACC-12 | CAMS 模型估算/非官方 AQI 文档；来源记录与日志不泄露私密数据 | PARTIAL | 文档要求明确；日志脱敏未定义 |
| ACC-13 | 设计现状与当前源码一致 | **FAIL** | 未知键/REPAIR-003 陈述已过期；见 P4.1-B3 |
| ACC-14 | 验证命令实际执行并有真实退出码 | PASS | 165/165；四个命令均 exit 0 |
| ACC-15 | 合成验收矩阵覆盖 Phase 4 验收 | PARTIAL | 缺默认城市、队列回滚、无 crypto、adopted 标记用例 |

## 5. 阻断发现

### P4.1-B1 默认城市地点规则会永久阻止自动更新

- 设计：`docs/audit/designs/phase-4-provenance-draft.md:180`（4.2.1）要求 `resolvedFrom === "default"` 时当前地点字段仍为空。
- 源码：`src/core/noteProcessor.ts:208-223` 用默认城市解析，`:300-308` 计划写入 `地点`，`:406-410` 实际写入；`test/write-safety.test.ts:526` 明确断言 `地点` 变为 `上海`。
- 失败场景：无地点、默认城市上海的笔记完成填充后，`地点` 非空，但 provenance 记为 `resolvedFrom=default`。下一次自动更新因“当前仍须为空”直接跳过，普通默认城市笔记永远无法归档更新。
- 最小修订：把 `resolvedFrom` 定义为请求时状态；4.2.1 与 4.4.2 条件 6 的检查改为“当前地点文本等于 alias；仅当字段仍为空时才要求默认城市未变”。字段非空且等于 alias 时视为地点已固定，默认城市变化不再阻止。补默认城市→归档资格矩阵用例。

### P4.1-B2 设置写入队列与持久回滚没有具体合同

- 设计：`phase-4-provenance-draft.md:427-433`（4.7.2）与末尾附注 `:825` 只写“回滚须纳入设置写入队列并使旧快照失效；持久回滚标志、回滚后选城市及重载语义须明确”。
- 证据：REPAIR-003 QA `docs/audit/evidence/repair-003/qa/verdict.json` 的 QA-NB-1 至 QA-NB-4；`src/main.ts:561-583` 的 rollback 直接 `saveData`，未走 `settingsWrites`；`src/main.ts:671-687` 是现有队列。
- 失败场景：回滚前已在队列中的保存快照可能在回滚后落盘，恢复 version 1 与 backup；回滚后重新选城市可能写 version 1 但没有 backup；重载后延迟迁移会再次运行。
- 最小修订：新增具体小节：所有设置写入（含回滚与 settingsSchemaVersion 迁移）经 `settingsWrites` 和 generation 校验；回滚/迁移使旧队列快照失效；持久化回滚标记或定义可跨重载的 version/backup 不变量；定义抑制期内选城市的写入策略；冲突只在成功落盘后记录；补 QA-NB-1..4 合成测试。

### P4.1-B3 设计基线对未知键与 REPAIR-003 的陈述已过期

- 设计：摘要第 10 条 `:23`、3.6 `:106-112`、7.1 第 6/7 条 `:796-797`、4.7.2 `:430`、4.9.3 `:535` 仍称当前 `mergeSettingsData` 丢弃未知键、P4.3 必须先修，且 REPAIR-003 未完成。
- 源码/事实：`src/main.ts:87-99` 已保留未知顶层键；`test/main-settings.test.ts:401` 覆盖；REPAIR-003 已 PASS 并集成于 `ca031272`。末尾附注 `:825` 已记录修复，但正文未同步。
- 影响：P4.3 可能重复实现已有修复或错误排序；设计的“现状核实”不可直接作为实现依据。
- 最小修订：更新摘要、3.6、7.1 第 6/7 条、4.7.2、4.9.3，改为“已在 ca031272 修复并在 3f5f5b3 验证；P4.3 保留并测试，不重复修复”；`settingsSchemaVersion` 迁移仍作为新工作保留。

### P4.1-B4 `crypto.subtle` 不可用时 identity/templateSha256 无降级合同

- 设计：`valueSha256` 可选（`:150`），但 `templateSha256` 必选（`:159`），`identity` 必选（`:175-181`）；7.1:793 只提到 `valueSha256`/身份哈希需要回退，没有具体规则。
- 源码：`src/` 无 crypto 使用；`cityIdentityKey`（`src/core/cityCache.ts:111-122`）包含明文 lat/lon。
- 失败场景：移动端无 WebCrypto 时无法计算必选模板哈希与身份；若直接存 `cityIdentityKey` 作为回退，会把明文坐标写入笔记，违反 D5“不存原始经纬度”。
- 最小修订：定义确定性非加密回退（纯 JS 摘要，或对 provider 记录使用不含坐标的稳定身份；旧缓存/manual 另定规则），或把 identity/templateSha256 改为可选并在不可计算时明确禁用 provenance/自动更新并报告。不得以明文坐标作为身份。补无 crypto 测试。

### P4.1-B5 显式采用把重新抓取的来源写成原始来源

- 设计：4.7.3 `:435-444`、E7 `:709`、D8 `:779-783` 只要求新抓取值与当前字段精确相等；随后写入的 `source.endpoint`/`state` 来自新抓取。
- 失败场景：旧笔记的 `天气=晴（1~10℃）` 可能来自用户或其他工具；同日同地归档抓取恰好渲染出相同字符串，用户确认后，笔记会声称原始来源是归档端点。天气值经过修约、AQI 字符串较粗，相等并不构成来源证明。
- 影响：仍属于“按值推测旧字段来源”，与 Phase 4 第 4 条冲突；读者无法区分观测到的 provenance 与“采用匹配”。
- 最小修订：新增 `provenanceOrigin: "observed" | "adopted-match"`（或等价置信标记）与 `adoptedAt`/`matchedAgainst`；明确 adopted 记录的 source/state 只描述用于匹配的新抓取，不证明原始写入者。补 E6/E7 用例。

## 6. 非阻断发现

1. **身份组成不一致**：设计 3.3:88、4.2.1:179 说 `identity` 含时区；`cityIdentityKey`（`src/core/cityCache.ts:111-122`）不含。统一文字或扩展键，并说明对缓存键/迁移的影响。
2. **碰撞写入范围含糊**：4.5.1:346 说阻断天气/AQI 写入；4.6.3:398 推荐整篇 conflict；空白 `地点` 是否仍写未定义。建议明确为整篇不写，或明确 location-only 行为。
3. **笔记回滚可能被自动更新立刻抵消**：F3 恢复的 previous 记录仍为 `forecast/provisional`，且已满足归档资格时，下一次自动更新会再次写入。建议回滚后写抑制标记或转为用户所有，并测试。
4. **自动更新触发方式未定义**：4.4.4 只排除批量补全，未说明是打开笔记、命令、定时器还是 P5 调度；需定义并复用现有 per-file 处理锁。
5. **部分成功 provenance 未明说**：普通填充天气成功、AQI 失败时，应只为成功字段建记录；建议在 4.4 明示。
6. **E5 与 4.4.4 冲突**：E5 说批量不给旧笔记加 provenance，4.4.4 说批量只给实际写入字段加记录。需定义“旧字段非空、另一字段空白”的单一行为。
7. **精确比较与 trim**：`getFieldState`（`src/core/noteProcessor.ts:95-118`）会 trim；所有权比较应使用原始 Frontmatter 字符串，或明确规范化规则，避免仅空白编辑被覆盖。
8. **日志/Notice 隐私**：4.4.3 会在 Notice/日志报告失败；需规定只记录 reasonKind/字段名，不记录 alias、坐标、provider 原文或原始错误正文。

## 7. 最小修订清单

1. 修正默认城市地点所有权规则，并增加默认城市自动更新用例（B1）。
2. 增加设置写入队列/generation 与持久回滚合同，覆盖 QA-NB-1..4（B2）。
3. 把未知键与 REPAIR-003 的陈述同步到 HEAD `3f5f5b3` / `ca031272`（B3）。
4. 定义无 `crypto.subtle` 时的 identity/templateSha256 回退，且不泄露坐标；否则明确禁用 provenance/自动更新（B4）。
5. 为 adopted provenance 增加独立标记，不再用值相等断言原始来源（B5）。

以上修订不改变 D1–D8 的产品选项，也不替代用户批准。

## 8. 证据边界与剩余风险

- 未访问真实 Vault，未发送实时 Open-Meteo 请求，未读取真实位置或凭据，未 push/merge/release。
- 仅使用合成测试与仓库现有测试；`main.js` 为 ignored 构建产物。
- 未修改 tracked 文件；`git status --short` 为空，`git diff --check` 通过。
- D1–D8 仍 AWAITING_USER。技术 verdict FAIL 是设计修订意见，不是对产品默认方案的选择。
- 设计文档基于 `f0cda85`，当前源码含 REPAIR-003（`ca031272`）；末尾附注已承认该变化，但正文需要完整同步。
