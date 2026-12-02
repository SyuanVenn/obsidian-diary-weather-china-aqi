# P4.1 attempt 2 独立技术复审报告

- 任务：P4.1 attempt 2 独立技术复审（非设计作者；只读）
- reviewed_sha：`1a3acdd40112f15b1aab69a03b1703a7a10b7493`
- base_sha：`cf401fc09a9002129dabc1c36b4c3ed00612417c`
- 工作树：`/tmp/diary-p41-design-qa2`（detached HEAD；复核前后 tracked tree 干净）
- 设计：`docs/audit/designs/phase-4-provenance-draft.md`
- 候选改动：仅设计文档，`+171 / -60`
- technical_verdict：**FAIL**
- approval_gate：**AWAITING_USER**（D1–D9 仍待维护者批准；本结论不替代产品批准）

## 1. 结论摘要

B1、B3、B4、B5 已通过正文合同修订解决，并与当前源码事实一致；B2 的队列/屏障/回滚合同已新增 4.7.4，但仍存在一个会丢失用户设置的具体逻辑缺口，因此本轮不能 technical PASS。

- **B1 已解决**：`resolvedFrom` 明确定义为请求时来源；默认城市写入 `地点` 后，字段非空且等于 `alias` 即视为地点已固定；仅字段仍空白时才要求 `defaultCity` 未变。矩阵 B9/B10 覆盖默认城市→归档资格及改地点跳过。与 `src/core/noteProcessor.ts:208-223,300-308,406-410` 及 `test/write-safety.test.ts:526` 的行为一致。
- **B2 部分解决**：4.7.4(a)–(f) 已给出单一写入者、世代/屏障、version/backup 不变量、失败恢复、跨重载边界和 QA-NB-1..4 用例；跨重载策略明确标为待批准（D9），未自称获授权。但 4.7.4(b) 的 `changedUserKeys` 定义与“屏障成功后递增 generation”冲突，屏障窗口内的合法用户编辑/城市选择可能被静默丢弃（见第 4 节）。
- **B3 已解决**：摘要第 10 条、3.6、4.7.2、4.9.3、7.1 第 6 条均已改写为当前基线事实（未知键已保留；REPAIR-003 PASS 并集成于 `ca031272`）。`ca031272` 已核实为 `cf401fc` 的祖先；`test/main-settings.test.ts:401` 与 `src/main.ts:87-99` 一致。原文的过期结论仅作为明确标注的历史观察保留。
- **B4 已解决**：4.2.4 规定原生 WebCrypto 优先、纯 TypeScript SHA-256 等价后备（无 Node 运行时依赖）、已知向量校验、禁止明文坐标/弱哈希；身份摘要输入明确为 `cityIdentityKey(record) + timezone`，且文档与 `src/core/cityCache.ts:111-122` 一致（`cityIdentityKey` 本身不含时区）。A6/A7 覆盖后备一致性与无坐标泄漏。
- **B5 已解决**：记录新增必选 `provenanceOrigin: observed | adopted-match`，采用记录带 `adoptedAt`、`matchedAgainst`；值相等只证明“本次新抓取匹配”，原始作者/来源仍为 unknown；自动更新仅在用户显式授权采用后依据被采用记录判断。E6/E7/E10/E11 覆盖非匹配、采用标记及后续更新。

## 2. 验证命令

| 命令 | exit | 结果 | 证据 |
|---|---:|---|---|
| `npm ci` | 0 | 19 个包，0 漏洞；esbuild postinstall 被 npm allowScripts 阻止，但 linux-x64 二进制已存在，typecheck/test/build 均正常 | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 通过 | `typecheck.txt` |
| `npm test` | 0 | 165 tests / 165 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo | `tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production 通过 | `build.txt` |
| `git status --porcelain` / `git diff --check` / `sha256sum main.js` | 0 | tracked tree 干净；`main.js` 121256 字节，SHA256 `4a7c110bf42d9bf28468e537d2d4265a62b537eb92edb559662d5687250cd39d` | `repo-state.txt` |

验证命令只证明当前代码基线可构建、可测试；不证明设计已实现或通过验收。

## 3. B1–B5 逐项判定

| 原阻断 | 判定 | 设计位置 | 核对依据 |
|---|---|---|---|
| P4.1-B1 默认城市与地点所有权 | **RESOLVED** | 4.2.1:187-189；4.4.2 条件 6:322；B9/B10:749-750 | `noteProcessor.ts:208-223,300-308,406-410` 确实把默认城市写入空白地点；修订后的规则在字段非空且等于 alias 时不再受 `resolvedFrom=default` 阻止 |
| P4.1-B2 队列/持久回滚合同 | **PARTIAL / 残留阻断** | 4.7.4:484-509；F8–F11:810-813；D9:876-882 | 合同已具体化，但 4.7.4(b) 的 stale 判定会丢弃屏障窗口内的用户编辑；详见第 4 节 |
| P4.1-B3 未知键/REPAIR-003 基线 | **RESOLVED** | 摘要第 10 条:23；3.6:106-115；4.7.2:460；4.9.3:613；7.1:895 | `src/main.ts:87-99` 保留未知顶层键；`test/main-settings.test.ts:401` 通过；`ca031272` 是 `cf401fc` 的祖先；正文不再把未知键丢失列为前置修复 |
| P4.1-B4 无 WebCrypto 降级 | **RESOLVED** | 4.2.4:246-257；4.2.1:186-192；A6/A7:734-735；D5:853-856 | 纯 TS SHA-256 等价后备；身份输入含 timezone；无明文坐标；`src/core/cityCache.ts:111-122` 不含 timezone；`src/` 无 crypto 依赖 |
| P4.1-B5 旧笔记采用来源 | **RESOLVED** | 4.2 表:164-166；4.7.3:469-482；4.4.2 条件 13:331；E6/E7/E10/E11:792-797；D8:872 | `adopted-match` 不主张原始来源；自动更新仅在显式授权采用后依据被采用记录判断；默认不批量采用 |

## 4. 阻断项：P4.1-B2-R1

### 4.1 合同断言

4.7.4(b) 声称：

- 屏障使其前创建的队列快照失效（:490-492）；
- 每个入队写入携带入队时的 `generation`；执行时若 `snapshot.generation < settingsGeneration`，`changedUserKeys` 为空则丢弃，否则 rebase（:494-496）；
- 屏障写入在队列尾部入队，**成功后**递增 `settingsGeneration`；“屏障期间新发起的合法编辑使用新世代，正常保存”（:497）；
- 4.7.4(e) 声称单会话内“用户其它设置不丢”（:507）；
- F8 期望 `saveSettings` 中的用户非缓存编辑“通过 rebase 保留，不静默丢失”（:810）。

### 4.2 最小可复现逻辑

1. 加载合法旧城市缓存，迁移写出 `cityCacheVersion=1 + cityCacheBackup`。
2. 发起显式回滚，其屏障写入已入队但尚未完成（`saveData` 阻塞）。
3. 在屏障提交前，用户修改一个非缓存设置（如 `dateKey`）并调用 `saveSettings()`；或调用 `saveCityChoice()`。该写入排在屏障之后，携带**提交前**的 `settingsGeneration`。
4. 屏障提交并递增 `settingsGeneration`。该排队的写入随后执行，满足 `snapshot.generation < settingsGeneration`，被判定为 stale。
5. 按 4.7.4(b) 的定义，`changedUserKeys` 是“入队时快照相对当时实时设置”的差集。`saveSettings` 的 `snapshot` 是 `copySettings(migration.settings)`，用户字段与入队时实时设置相同，差集为空；`saveCityChoice` 的城市选择由队列回调内的 `persistCity(snapshot, change)` 应用，快照本身不含该选择。因此 `changedUserKeys` 为空，写入被直接丢弃，不执行 `saveData`。
6. `saveSettings` / `saveCityChoice` 正常返回成功，但重载后该编辑/城市选择不在磁盘。这违反 4.7.4(b) 的“屏障期间新发起的合法编辑使用新世代，正常保存”和 4.7.4(e) 的“用户其它设置不丢”。

F8 不能覆盖该窗口：F8 的 `saveSettings` 在回滚调用前已入队，按 FIFO 在屏障之前落盘；回滚快照在该编辑之后生成，因此 F8 即使通过，也没有验证“屏障待提交期间新发起的写入”。

同一基线缺失也影响失败恢复：若一次 `saveSettings` 写入在飞行中失败，4.7.4(d) 要求“恢复该写入前的内存设置”，会覆盖该快照之后发生的用户编辑；4.7.2 的“失败不得丢失用户其它设置编辑”没有给出保留机制。两条路径需要同一个 per-write 基线和字段级恢复规则。

### 4.3 源码依据

- `src/main.ts:628-642`：`saveSettings` 用 `copySettings(migration.settings)` 入队；用户字段来自实时设置。
- `src/main.ts:644-669`：`saveCityChoice` 的城市变更在队列回调内由 `persistCity` 应用，不在快照中。
- `src/main.ts:671-687`：`enqueueSettingsSnapshot` 的 `snapshot = copySettings(source)`（默认 `this.settings`），`settingsWrites` 为 FIFO 链。

### 4.4 最小修订

1. 为屏障在**入队时**分配新的 epoch/序列，并让屏障之后入队的写入携带该新 epoch；或在 stale 判定中按队列位置豁免屏障之后的写入。不要只依赖“成功后递增”，否则屏障待提交期间入队的写入仍使用旧 generation。
2. 将 `changedUserKeys` 定义为相对**最近一次成功落盘的设置**（或由调用方显式传入 dirty-key 集合与写前基线），而不是相对入队时的实时设置。
3. 在队列条目中携带操作载荷（`saveCityChoice` 的 `change`），rebase 时重放该操作，避免城市选择因“不在快照中”而丢失。
4. 4.7.4(d) 的失败恢复应使用同一 per-write 基线，只恢复该写入拥有的字段，避免整对象回滚覆盖并发用户编辑。
5. 增补矩阵用例：屏障待提交期间入队的 `saveSettings` 编辑、`saveCityChoice` 选择，以及写入失败同时发生并发编辑。

## 5. 原 Phase 4 验收对照

| 项 | 结果 | 说明 |
|---|---|---|
| ACC-01 provenance 字段完整 | PASS | 4.1–4.2、4.9.1；Phase 4 第 1 条字段齐全，碰撞分类存在 |
| ACC-02 来源事实可获取 | PASS | 3.2–3.3、4.2.2 与 `src/types.ts`、`openMeteo.ts`、`aqi.ts` 一致；model 保持 null |
| ACC-03 生命周期区分 | PASS | 4.3；forecast/provisional/historical-model 与旧字段区分，历史不称实测 |
| ACC-04 日期/地点/模板/手改后可复验 | PASS | B1 修订后 4.2.1、4.4.2 条件 6 可复验；B9/B10 覆盖 |
| ACC-05 精确匹配为主、哈希不丢身份 | PASS | 4.2.4 后备合同；A6/A7 |
| ACC-06 碰撞/未来 schema/未知键保护 | PASS | 4.5、4.7.1；未知键保留 |
| ACC-07 自动更新默认关闭且失败保旧值 | PASS | 4.3、4.4、4.8；触发方式在 4.4.4 明确定义为 P4.2 最小方案 |
| ACC-08 一层回滚不覆盖后续编辑 | PASS | 4.6.4 |
| ACC-09 配置迁移幂等/保未知键/失败恢复 | PASS | 4.7.2；未知键事实已更新 |
| ACC-10 队列与持久回滚有具体合同 | **FAIL** | 4.7.4 已有具体合同，但 4.7.4(b) 的 stale/rebase 定义会丢失屏障窗口内的用户写入（P4.1-B2-R1） |
| ACC-11 旧笔记不批量/不推测，显式采用 | PASS | 4.7.3、D8、E5–E7；adopted-match 标记 |
| ACC-12 CAMS/隐私与日志脱敏 | PASS | 4.3.2、4.4.3 脱敏、7.1 |
| ACC-13 基线与当前源码一致 | PASS | 摘要、3.6、7.1 已更新；`ca031272` 祖先关系已核实 |
| ACC-14 验证命令与日志 | PASS | 见第 2 节 |
| ACC-15 合成验收矩阵覆盖 | PARTIAL | 已补 B9/B10、A6/A7、E6/E7/E10/E11、F8–F11；但缺少“屏障待提交期间入队”的用例，F8 也未实际触发该分支 |

Phase 4 任务书六条：第 1、2、3、4、6 条满足；第 5 条（配置迁移幂等/保留未知键/隐私）在设计与当前基线层面满足，但队列合同因 P4.1-B2-R1 尚未闭合，P4.3 不得据此宣称迁移写入安全。

## 6. 非阻断观察

- 4.2.1 的无网络复验第 1、2 条若按合取阅读（“文本必须等于 alias”且“若空白才要求 defaultCity 未变”），空白地点分支不可达；按 B1 最小修订的原意应为析取。该歧义不重新引入 B1（默认城市填充后的地点非空且等于 alias，仍可通过），但 P4.2 实现时应明确“空白 + `resolvedFrom=default` + `defaultCity` 未变”是替代分支，并加一条用户清空地点的用例。
- 4.7.4(c) 将回滚抑制期的城市选择最终取值与 D9 绑定。作为待批准产品决定可以接受；P4.2/P4.3 不得在未获批准时把持久回滚标记当作已授权行为。

## 7. 证据边界与批准门禁

- 未访问真实 Vault、未发送实时 API 请求、未修改 tracked 文件、未提交/merge/push/release；仅在本工作树读取并以合成/静态方式核对。
- 全部日志位于 `/tmp/diary-p41-review2-evidence/`；`main.js` 为 ignored 构建产物。
- D1–D9（含新增 D9 跨重载回滚选项）仍为 **AWAITING_USER**；本技术复审的 FAIL 或未来的 technical PASS 均不替代维护者产品批准，P4.1 总门禁保持 pending。
