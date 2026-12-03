# P4.1 attempt 3 独立技术复审报告

## 1. 结论

- **技术结论：PASS**。本结论只覆盖候选设计文档对 **P4.1-B2-R1** 的技术合同修正、与当前源码事实的一致性，以及本轮要求的验证命令；不覆盖实现、产品决定或 REPAIR-004。
- **被审候选**：`8d3bf78d2990772f3e4dfa09e2f1312395041b74`（`audit: close P4.1-B2-R1 with explicit-intent queue protocol`）。
- **复核基线**：`1a3acdd40112f15b1aab69a03b1703a7a10b7493`。
- **原阻断 P4.1-B2-R1：RESOLVED**。F12–F14 与纸面状态表 T1/T2 覆盖了上一轮指出的三条失败时序，未以“不会丢”式断言替代具体合同。
- **产品批准门：AWAITING_USER**。D1–D9 仍待维护者批准；技术 PASS 不构成产品批准，也不表示 P4.1 整体通过。
- **REPAIR-004：仍为 RUNNING，未集成**。本复审不假定源码已修；P4.2/P4.3 必须基于其最终集成 SHA 重新核对 4.7.4 与城市缓存不变量。

## 2. 评审范围与方法

本次复审按任务书要求执行：

- 只读 tracked 文件；未修改源码、测试、设计文档、调度状态或 `STATE.json`；未提交、merge、push 或 release。
- 未访问真实 Vault、真实位置、凭据或实时 Open-Meteo API；所有场景均为合成或纸面推演。
- 阅读原始任务书 `docs/audit/TASKS.md` Phase 4、`docs/audit/orchestration/{QUEUE.md,STATE.json,TASK-CONTRACT.md,ORCHESTRATOR.md}`、上一轮复核 `/tmp/diary-p41-review2-evidence/verdict.json`、返工证据 `/tmp/diary-p41-design-w3-evidence/result.json`、候选设计全文及 `1a3acdd..8d3bf78` diff。
- 核对候选设计引用的当前源码：`src/main.ts:507-583`（加载、城市缓存迁移、回滚）、`src/main.ts:628-687`（`saveSettings`、`saveCityChoice`、`settingsWrites` 串行链、`cacheLocation`）、`src/main.ts:709-766`（`persistCity` 与落盘后发布）、`src/core/cityCache.ts:244-412`（迁移计划、回滚、`withCitySelection`）。
- 执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`，记录真实退出码。
- 以独立辅助脚本对上一轮（attempt 2）规则与候选（attempt 3）规则做同一时序的纸面/状态机走读，并做 20,000 组随机调度检查；该脚本只编码设计文本，不是实现，也不是实现证据。

## 3. 候选变更与基线一致性

`git diff --stat 1a3acdd..8d3bf78`：

| 项目 | 值 |
|---|---|
| 变更文件 | `docs/audit/designs/phase-4-provenance-draft.md` |
| 插入/删除 | +97 / −25 |
| tracked 工作树 | clean |
| `git diff --check` | clean |
| 其他文件变更 | 无 |

候选只改了设计文档，未改源码/测试/状态。`ca031272`（REPAIR-003 集成提交）经 `git merge-base --is-ancestor` 验证为 HEAD 的祖先。

**与返工工作树的差异（可追溯性说明）**：`/tmp/diary-p41-design-w3-evidence/result.json` 记录的候选 SHA 为 `d4bcb1d`；本任务候选为 `8d3bf78`。内容比对显示两者只差 `4.7.4(c)` 的 `ownedKeys` 一行：候选版本把 `explicit-settings`/`explicit-city` 的拥有键写得更具体（`explicit-city` 拥有 payload 对应的别名/城市记录，以及仅当 `setAsDefault` 时的 `defaultCity`）。该行是对上一版本歧义的收敛，不改变源码，也不改变本报告的结论。`/tmp/diary-p41-design-w3-evidence/` 中的构建/测试日志源自同一源码树；本复审在 `8d3bf78` 上重新执行并记录了本目录下的日志。

## 4. 验证命令与真实退出码

所有命令在 `/tmp/diary-p41-design-qa3`、detached HEAD `8d3bf78` 上执行；测试前 tracked 工作树 clean，测试/构建后仍 clean（`main.js`、`node_modules`、`.test-dist` 为 ignored 产物）。

| 命令 | 退出码 | 结果 | 证据 |
|---|---:|---|---|
| `npm ci` | 0 | 19 packages，0 vulnerabilities；esbuild postinstall 被 npm allowScripts 拦截，但现有 linux-x64 二进制可用 | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 通过 | `typecheck.txt` |
| `npm test` | 0 | tests 165 / pass 165 / fail 0 / cancelled 0 / skipped 0 / todo 0 | `tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production 成功；`main.js` 121256 bytes，SHA256 `4a7c110b...0cd39d`（与上一轮一致） | `build.txt`, `repo-state.txt` |

Node `v26.13.1`，npm `12.2.3`。这些结果只证明当前代码基线可构建、可测试、165 项回归通过，不证明设计已实现或通过验收。

## 5. 三项指定失败时序走读

### 5.1 回滚屏障 pending 期间修改非缓存键并 `saveSettings`

**合同入口**：4.7.4(b) 同步预留、4.7.4(c) 以 `lastCommittedSettings`（加未执行显式意图投影）为基线、4.7.4(d) 按 `epochAtCall >= committedBarrierEpoch` 正常执行；矩阵 F12；纸面状态表 T1。

**走读**：

1. 初始 `lastCommitted = lastDisk = { cityCacheVersion: 1, cityCacheBackup: 非空, dateKey: D0, defaultCity: A }`；`barrierEpochIssued/committed = 0/0`。
2. 用户发起回滚：同一次同步调用先把 `barrierEpochIssued` 从 0 增到 1，再以 `seq=1` 入队 `barrier-rollback`；回滚的 `saveData` 仍 pending。
3. 用户把 live 草稿改为 `dateKey=D1` 并调用 `saveSettings`：入口同步预留 `seq=2`、`epochAtCall=1`。脏键以 `lastCommittedSettings`（D0）为基线，得到非空 `intent { dateKey: D1 }`。此处**不再**用 live 作基线，因此“编辑已在 live 中”不会把差异抹空。
4. 屏障提交：只写缓存 `ownedKeys`，磁盘变为 `v0 / backup null / D0 / A`，`committedBarrierEpoch` 推进到 1；不写 `dateKey`。
5. `saveSettings` 条目执行：`epochAtCall=1 >= committed=1`，按正常路径把不可变 `intent { dateKey: D1 }` 应用到当前基底，`saveData` 成功后才更新 `lastCommitted` 并返回 true。
6. 最终磁盘为 `v0 / backup null / D1 / A`，没有旧快照把 v1+backup 写回；调用方在写盘成功前不会收到 true。

**结论**：上一轮“以 live 作 diff 基线导致差异为空、屏障提交后判 stale、静默丢弃且调用方成功”的失败链被切断。F12 明确断言了“同步预留新 epoch/seq、不以 live 作基线、以 `lastCommitted` + intent 重放、成功才返回 true”，不是一句“不会丢”。

### 5.2 同一屏障窗口内 `saveCityChoice(B, setAsDefault)`

**合同入口**：4.7.4(c) 条目携带 `payload` 与 `versionEligibility`、4.7.4(d) 重放而非丢弃、4.7.4(f) 回滚抑制期保持 v0；矩阵 F13；纸面状态表 T1。

**走读**：

1. 屏障 pending 期间调用 `saveCityChoice`：入口同步预留 `seq=3`、`epochAtCall=1`；条目携带 `{ alias: B, location: B, setAsDefault: true }` 的冻结 payload，以及调用时版本。
2. 屏障提交后执行：`epochAtCall=1 >= committed=1`，正常路径；以当前 `lastCommitted` 为基底重放选择，而不是读取“调用时快照里有没有选择内容”。
3. `defaultCity=B`、别名/城市记录按 payload 写入；回滚抑制生效时保持 `cityCacheVersion=0`，不复活 v1+backup。
4. `saveData` 成功后才返回 true；显式选择不会因“版本旧”或“世代旧”被当作过期自动任务跳过——只有纯 `auto-cache` 可跳过。

**结论**：上一轮“选择在队列回调内应用、快照不含选择、rebase 丢失选择”的失败链被切断。F13 明确要求 payload、序号、重放和成功语义，覆盖完整。

### 5.3 `saveSettings` 写入失败、失败处理期间再次编辑

**合同入口**：4.7.4(e) 按 `ownedKeys` 与暂存值匹配的失败恢复；矩阵 F14；纸面状态表 T2。

**走读**：

1. `lastCommitted = lastDisk = { dateKey: D0, theme: T0 }`；用户改 `dateKey=D1` 并 `saveSettings`；条目暂存 D1，开始 `saveData`。
2. 写入失败；失败处理期间用户把 `dateKey` 改为 D2、`theme` 改为 T1。
3. 失败恢复逐键处理 `ownedKeys={dateKey}`：`live.dateKey=D2` 不等于暂存 D1，保留 D2；`theme` 不在 `ownedKeys`，一律不触碰，保留 T1。禁止 `Object.assign(live, 整份旧设置)`。
4. `lastCommitted` 不变，原调用返回失败而非成功。
5. 重试 `saveSettings` 以 `lastCommitted`（D0/T0）及未执行意图投影为基线重算脏键，得到 `{ dateKey: D2, theme: T1 }`；写入成功后 `lastCommitted` 更新为 D2/T1，返回 true。

**结论**：上一轮“失败恢复整份覆盖旧对象、抹掉失败期间新编辑”的路径被切断。F14 与 T2 覆盖了“同键改新值、非 owned 键保留、重试一并保存、原调用返回失败”四个断言。

### 5.4 辅助状态机复核（非实现证据）

辅助脚本 `protocol-walkthrough.py` 用两种规则跑同一时序，结果记录在 `protocol-walkthrough.txt`：

| 场景 | attempt 2 规则 | attempt 3 候选规则 |
|---|---|---|
| T1 屏障 pending + `saveSettings(D1)` + `saveCityChoice(B)` | 两个显式条目均 `skipped`；最终磁盘 `D0/A`；编辑与选择均丢失 | 两个显式条目均执行；最终磁盘 `v0/backup null/D1/B`；未复活 v1 |
| T1 变体：`saveSettings` 先于屏障调用 | — | `seq` 更小、先执行；屏障只写缓存键；最终 D1 保留 |
| T1 变体：屏障写入失败 | — | 屏障返回 false；`dateKey=D1` 与城市 B 仍落盘；磁盘保留 v1+backup |
| T2 失败 + 并发编辑 + 重试 | 整份恢复会覆盖新编辑（上一轮缺陷） | S1 返回 false；live 新编辑保留；重试后 D2/T1 落盘，返回 true |

20,000 组随机调度（同步预留、FIFO、随机读写失败）结果：

- 显式意图被静默丢弃：0；
- 非空显式写成功但最终未落盘（且无更晚成功条目合法覆盖）：0；
- 执行时出现 `committedBarrierEpoch > epochAtCall`：0（与 5.6 的不变量一致）；
- 依赖未执行投影的“空补丁成功”但源意图失败且未再写入：1,216 组（详见 OBS-1，属非阻断的 caller 语义边界，不是本轮三条时序的失败）。

该脚本只是对合同文本的编码，不证明 Obsidian/真实 `saveData` 行为；结论以设计文本与源码核对为准。

## 6. 关键合同要素核对

### 6.1 同步 seq/epoch 预留

4.7.4(b) 要求每次公开设置变更调用在函数入口、任何 `await` 之前同步预留 `seq`，并以 `barrierEpochIssued` 记录 `epochAtCall`。回滚/迁移屏障在同一次同步调用中先递增 `barrierEpochIssued` 再入队；失败不回退、不复用；`committedBarrierEpoch` 只在屏障 `saveData` 成功后推进。

该设计使“屏障调用之后发起的写入”一律带新世代，并在队列中位于屏障之后；屏障提交后 `epochAtCall == committedBarrierEpoch`，按正常路径执行，而不是按提交后递增的计数判 stale。上一轮的问题正是“提交后才递增，后发写入仍带旧世代”；候选把判据从“提交时计数”改为“发起时同步预留”，方向正确。

### 6.2 `lastCommittedSettings` 与 `liveSettings` 分离

4.7.4(a) 明确三类状态：`lastCommittedSettings` 是唯一 diff 基线；`liveSettings` 只是 UI 输入，绝不整份写回；`pendingIntents` 是同步登记的冻结显式意图。4.7.4(c) 进一步规定脏键以 `lastCommittedSettings`（加未执行显式意图投影）为基线，不读取 live 作基线。

这直接修复了 B2-R1 的核心：用户 edit 已在 live 中不会再使差异为空；live 被 UI 原地修改也不会被当作“旧草稿”整份写回。4.7.4(e) 的失败恢复也只按 `ownedKeys` 与暂存值匹配处理，禁止整份 `Object.assign`。

### 6.3 不可变显式意图与 auto-cache 过期区别

4.7.4(c) 规定每个条目携带冻结的 `intentPatch`/`payload`/`ownedKeys`/`versionEligibility`；4.7.4(d) 规定只有“无显式用户意图且版本资格已过期”的 `auto-cache` 可跳过并返回 `null`，`explicit-settings`/`explicit-city` 不得因世代或版本旧而丢弃；`explicit-city` 的版本只用于冲突诊断，不作为丢弃理由。

这与当前源码的 `cacheLocation`（`version !== settingsVersion` 时返回 null）语义兼容，同时把 `saveCityChoice` 的显式选择从“可跳过的缓存工作”中分离出来。方向正确。

### 6.4 caller 成功语义

4.7.4(d) 要求显式条目在 `saveData` 成功后才更新 `lastCommittedSettings` 并返回成功；不得在未写盘时报告成功。4.7.4(e) 要求失败时原调用返回 `false`/typed error，不得报成功。F12/F13 均把“成功才返回 true”写入断言。T1-5/T1-6 明确“成功才返回 true”。

结论：上一轮“调用方 resolve 成功但编辑并不存在”的核心症状在指定时序中被切断。投影/空补丁的边界见 OBS-1，属非阻断的 caller 语义细化。

### 6.5 纸面状态表

T1 明确列出 `issued/committed`、live 草稿、`lastDisk = lastCommitted`、队列/intent 与结果五列，覆盖 E→E+1、屏障 pending、屏障提交、后发写入执行、城市重放；T2 覆盖初始、暂存、失败+并发编辑、重试四步。两张表与 4.7.4(a)-(e) 的字段一致，不是单句断言。

### 6.6 与迁移、REPAIR-004、跨重载边界的关系

4.7.4 规定迁移也必须在同步入口基于 `lastCommittedSettings`/已声明意图投影判定并预留屏障世代；执行时权威状态已禁止迁移（如回滚抑制）时，条目只执行自身拥有的操作，不得补跑迁移。4.7.4(f) 保留 v1+backup 同快照提交、回滚写 v0+backup null 的不变量；4.7.4(g) 保留当前会话级回滚行为，不擅自引入跨重载持久标记（D9 待批准）。

设计仍明确 REPAIR-004 未集成，P4.2/P4.3 必须基于其最终集成 SHA 核对；本复审未检查 REPAIR-004 代码。

## 7. B1/B3/B4/B5 保持情况

候选 diff 未改动 B1/B3/B4/B5 的正文结论：

- **B1**（request-time `resolvedFrom`、`4.2.1` 与 `4.4.2` 条件 6、B9/B10）：未改动。
- **B3**（未知顶层键已由 `ca031272` 保留、`3.6`/`4.7.2`/`4.9.3`/`7.1` 的当前基线事实）：未改动；`4.9.3` 只改了队列实现措辞。`ca031272` 经 ancestry 验证在 HEAD 历史中。
- **B4**（原生 WebCrypto 优先、纯 TS SHA-256 后备、身份摘要含 timezone、A6/A7）：未改动。
- **B5**（`provenanceOrigin`/`adoptedAt`/`matchedAgainst`、`adopted-match` 不主张原始来源、E6/E7/E10/E11）：未改动。

因此上一轮已通过的结论维持；本轮无需重新打开这些项。

## 8. Phase 4 验收与矩阵对应

| 项 | 状态 | 说明 |
|---|---|---|
| TASKS Phase 4 第 1 项：每字段 provenance、不改现有格式、碰撞检测 | PASS | 4.1/4.2/4.5；候选未改这些章节 |
| 第 2 项：forecast/provisional/historical-model/manual/legacy-unknown；历史模型非实测 | PASS | 4.3/4.3.3；`model` 保持 null |
| 第 3 项：自动更新默认关闭、只更新匹配的临时值、失败保留旧值并 pending | PASS | 4.3/4.4/4.8；队列合同补强未改变产品默认值 |
| 第 4 项：旧笔记不批量重写、不推测来源、显式授权/预览/目标文件 | PASS | 4.7.3、D8、E5–E7 |
| 第 5 项：天气/AQI 可用性分离、来源/日志隐私、幂等 schemaVersion、保留未知键 | PASS | 4.3/4.4.3/4.7.1/4.7.2；队列合同见 4.7.4 |
| 第 6 项：CAMS 模型估算、非官方 AQI 文档 | PASS | 4.3.2、7.1、P4.3 |

验收矩阵：F12–F14 与 T1/T2 已覆盖本轮三条时序；F8–F11 保留 QA-NB-1..4；F9 正确指向 4.7.4(f)，D9 正确指向 4.7.4(g)。矩阵整体 PASS；仅投影/空补丁边界未单列，见 OBS-1（非阻断）。

## 9. 阻断项

**无。** 原 P4.1-B2-R1 的五项最小修正在候选文本中均有对应：

1. 屏障入队同步预留 `seq`/`barrierEpochIssued`，失败不回退：4.7.4(b)。
2. `dirtyUserKeys` 以 `lastCommittedSettings`（加未执行意图投影）为基线，不以 live 为基线：4.7.4(a)(c)。
3. 队列条目携带 `saveCityChoice`/`cacheLocation` 的 payload 与版本资格，重放时不丢弃显式选择：4.7.4(c)(d)。
4. 失败恢复只按 `ownedKeys` 与暂存值匹配，禁止整份 `Object.assign`：4.7.4(e)。
5. 新增 F12（屏障 pending 窗口 `saveSettings`）、F13（同窗口 `saveCityChoice`）、F14（失败写入+并发编辑+重试），并以 T1/T2 纸面状态表给出具体状态：矩阵 F12–F14、4.7.4 纸面时序。

## 10. 非阻断观察（供 P4.2/P4.3 细化，不作为本轮阻断）

### OBS-1 投影/空补丁的 caller 语义

- **位置**：4.7.4(c) 的“已声明意图投影”与 4.7.4(d) 的空补丁执行路径；F12/T1 未覆盖重复保存。
- **最小反例**：`lastCommitted.dateKey=D0`；S1 `saveSettings(D1)` 入队且将写入失败；S1 执行前，S2 再次 `saveSettings`（或保存全部设置，其中 `dateKey` 仍为 D1），因投影基线为 D1 而得到空补丁；S1 失败后 4.7.4(e) 把 live `dateKey` 恢复为 D0；S2 以空补丁执行，可能在不写请求值的情况下返回 true。请求的 D1 从未落盘，S2 调用方看到成功。
- **为何非阻断**：原始 B2-R1 的单次保存静默丢失已被 F12/T1 切断；本反例要求“同一值的重复保存 + 源意图写失败”，源意图 S1 本身返回失败，最终 live/disk 仍一致（失败处理器把 live 恢复为权威值），不构成持久化状态分歧。
- **建议**：在执行时，若显式条目的补丁为空且依赖了投影，应确认投影值已进入 `lastCommittedSettings`；若源意图失败，则按 live 重算并写入，或返回显式失败。增加一个“重复保存 + 源意图失败”的矩阵用例。该细化可在 P4.2/P4.3 实现前完成。

### OBS-2 失败恢复的 ABA 边界

- **位置**：4.7.4(e) 以“live 值仍等于暂存值”判断是否有更新编辑。
- **说明**：若失败处理期间用户把同键改成新值后又改回暂存值（ABA），值比较会认为“没有更新编辑”，把 live 恢复为执行前权威值。失败会如实报告，最终 live/disk 一致，但用户的最后一次改回动作不会被保留。
- **建议**：若要求严格保留每一次编辑，需为键增加修订号/时间戳；否则在 P4.2 文案中明确“按值比较，不区分 ABA”。

### OBS-3 `ownedKeys` 枚举遗漏

- **位置**：4.7.4(c)。
- **说明**：`explicit-city` 的拥有键写成“payload 对应的别名/城市记录 + 可选 `defaultCity`”，但当前 `withCitySelection` 还写 `savedLocations`（旧版镜像）与 `cityCacheVersion`；`settingsSchemaVersion` 也未在 `ownedKeys` 段落中明确归到迁移操作。严格按枚举实现可能漏写 `savedLocations`，或在 `saveSettings` 的脏键计算中误收系统键。
- **建议**：显式把 `savedLocations` 归入 `explicit-city`/回滚/迁移的拥有键；把 `settingsSchemaVersion` 归入 `barrier-migration`，并从显式用户补丁的脏键计算中排除。属清晰度补强，不改变本轮失败时序。

### OBS-4 `epochAtCall < committedBarrierEpoch` 分支按构造不可达

- **位置**：4.7.4(d) 的 stale 分支。
- **说明**：在“同步预留 seq/epoch + 按 seq FIFO”的前置条件下，任何能在条目执行前提交的屏障，其 `seq` 必小于该条目，因而其世代不晚于 `epochAtCall`；所以执行时 `committedBarrierEpoch <= epochAtCall`，stale 分支不会触发。辅助模型的 20,000 组随机调度中该分支执行次数为 0。
- **建议**：保留该分支作为防御性安全网，可在 P4.2 注明“按合同不可达，仅防止实现偏离”，避免被误读为常规路径；不是缺陷。

### OBS-5 `explicit-city` 的 live 发布与失败重放

- **位置**：4.7.4(e) 对所有 `kind` 通用的失败恢复；T1 假设选择已出现在 live 草稿。
- **说明**：当前 `saveCityChoice` 在队列回调内调用 `persistCity`，调用时并不把选择写入 live。T1 的 live 列显示“选择 B”，意味着 P4.3 需明确 `explicit-city` 何时把选择发布到 live（调用时还是提交后），以及失败时如何以 payload 重试。否则 4.7.4(e) 对 `explicit-city` 的“live 值与暂存值比较”可能把旧 live 值误当新编辑。
- **建议**：在 P4.3 明确 `explicit-city` 的 live 发布点与失败重试以 payload 为准；F13 已覆盖成功路径，故不影响本轮 PASS。

## 11. 批准门与残余风险

- **D1–D9 仍为 AWAITING_USER**（`STATE.json.product_decisions.phase4.status`）；本技术 PASS 不替代产品批准。
- **D9**（跨重载持久回滚）仍未获授权；4.7.4(g) 只主张单会话保证，候选未擅自改变重载行为。
- **REPAIR-004** 仍 RUNNING、未集成；本复审未审其候选，也不假定其完成。P4.2/P4.3 必须基于其最终集成 SHA 重新核对 4.7.4 与 `cityCacheVersion`/`cityCacheBackup` 不变量。
- **实现风险**：本轮只验证设计文本与当前源码事实；4.7.4 的 seq/epoch、`lastCommitted`、`pendingIntents`、按 `ownedKeys` 失败恢复均尚未实现，实际 Obsidian `saveData` 的失败/并发语义仍需 P4.3 的合成测试与独立 QA。
- **迁移/重载风险**：跨重载再次迁移（QA-NB-3）与回滚后选城市写 v1 无 backup（QA-NB-2）仍是 D9 待决的既有行为，候选设计明确不声称已解决。

## 12. 证据边界

- 未访问真实 Vault、真实位置、凭据或实时 API；未修改 tracked 文件；未提交/推送/发布。
- `npm ci`/`test`/`build` 只写 ignored 的 `node_modules`、`.test-dist`、`main.js`；tracked 工作树在检查前后 clean。
- JSON 校验与辅助脚本使用 `uv run --no-project python -I`；未安装 Python 包，未使用 pip/pipx/conda/sudo。
- 辅助状态机是设计文本的模型，不是实现、不是真实 Obsidian 行为证据。

## 13. 证据文件

| 文件 | 内容 |
|---|---|
| `verdict.json` | 结构化技术结论、检查、验收、B2-R1 处置、观测 |
| `report.md` | 本报告 |
| `npm-ci.txt` | `npm ci` 输出与退出码 |
| `typecheck.txt` | `npm run typecheck` 输出与退出码 |
| `tests.txt` | `npm test` 输出与退出码（165/165） |
| `build.txt` | `npm run build` 输出与退出码 |
| `repo-state.txt` | HEAD、baseline、ancestry、tracked 状态、diff、`main.js` SHA256 |
| `protocol-walkthrough.py` | 辅助状态机脚本 |
| `protocol-walkthrough.txt` | 辅助状态机结果与随机调度统计 |

---

**最终技术结论：PASS（仅 P4.1-B2-R1 与文档一致性）；产品批准门 AWAITING_USER。**
