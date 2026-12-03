# P4.1 定向设计返工（attempt 2）报告

- 任务：P4.1 第一次定向设计返工（仅修设计，不实现）
- 角色：Worker（非最终 Reviewer，不自判 PASS）
- 工作树：`/tmp/diary-p41-design-w2`
- 分支：`audit/p4-1-design-rework`
- 基线 SHA：`cf401fc09a9002129dabc1c36b4c3ed00612417c`
- 候选 SHA：`1a3acdd40112f15b1aab69a03b1703a7a10b7493`
- 唯一修改文件：`docs/audit/designs/phase-4-provenance-draft.md`
- 状态：CANDIDATE_READY（等待独立 Reviewer 验证；D1–D9 仍待用户批准）

## 1. 五项阻断发现的修订（修订前后断言对照）

### P4.1-B1 默认城市地点规则

| | 文档断言 |
|---|---|
| 修订前 | 4.2.1 要求 `resolvedFrom === "default"` 时“当前仍须为空且默认城市未变”；正常填充会把默认城市写入空白 `地点`，导致默认城市笔记永久无法自动更新。 |
| 修订后 | `resolvedFrom` 明确定义为**请求时来源**；4.2.1 与 4.4.2 条件 6 改为：当前地点文本必须等于 `alias`；**仅当字段仍空白时**才要求 `resolvedFrom=default` 且 `defaultCity` 未变；字段已非空且等于 `alias` 即视为地点已固定，之后改 `defaultCity` 不阻止。新增 B9（默认城市填充→归档资格）与 B10（手改地点→跳过）矩阵用例。 |

### P4.1-B2 设置写入队列/持久回滚

| | 文档断言 |
|---|---|
| 修订前 | 4.7.2 与末尾附注只写“回滚须纳入设置写入队列并使旧快照失效；持久回滚标志……须明确”，没有具体合同。 |
| 修订后 | 新增 4.7.4（a）–（f）：所有 `data.json` 写入（含回滚、`settingsSchemaVersion` 迁移、补偿写）必须经 `settingsWrites` 串行链；引入单调 `settingsGeneration` 与回滚/迁移屏障；过期快照按 `changedUserKeys` 丢弃或 rebase，避免覆盖回滚且不丢用户其它设置；明确 v1 必带 backup、回滚写 v0/backup null；失败恢复与不递增世代；冲突仅在 `saveData` 成功后对外可见；严格说明当前会话级回滚下“能成立/不能成立”的保证；新增 D9（跨重载回滚，待批准）与 F8–F11（QA-NB-1..4）。REPAIR-004 明示为 RUNNING/未集成，实施须基于其最终集成 SHA 复核。 |

### P4.1-B3 过时的未知键/REPAIR-003 基线

| | 文档断言 |
|---|---|
| 修订前 | 摘要第 10 条、3.6、4.7.2、4.9.3、7.1 第 6/7 条称未知顶层键在加载时丢失、REPAIR-003 未完成、P4.3 必须先修。 |
| 修订后 | 正文改为当前基线事实：`src/main.ts:87-99` 已保留未知顶层键，`copySettings` 本身用对象展开；“加载丢弃”仅作 `f0cda85` 的**历史观察**标注；REPAIR-003 已 PASS 并集成于 `ca031272`；P4.3 只保留并测试，不重复修复；REPAIR-004 为 RUNNING。 |

### P4.1-B4 无 WebCrypto 降级

| | 文档断言 |
|---|---|
| 修订前 | `valueSha256` 可选，但 `templateSha256`/`identity` 必选且无降级；7.1 风险 3 只笼统提到回退；身份组成写作含坐标+时区，而 `cityIdentityKey` 实际不含时区。 |
| 修订后 | 新增 4.2.4：统一 `sha256Hex` 入口；原生 WebCrypto 优先，缺失时使用**经测试的纯 TypeScript SHA-256 等价后备**（禁止 Node 运行时 API、禁止 32 位/明文/可逆编码冒充身份）；两者都不可用时不写 provenance/不启用自动更新并报告；`identity` 摘要输入明确为 `cityIdentityKey` + `timezone`，并说明 `cityIdentityKey` 本身不含时区；说明性能量级与测试要求。新增 A6（已知向量/双实现一致）与 A7（无坐标明文泄漏）用例。 |

### P4.1-B5 旧笔记采用来源

| | 文档断言 |
|---|---|
| 修订前 | 4.7.3 只要求新渲染值等于旧字段，随后写入的 `source`/`state` 被当作原始来源；E7 也未区分观测与采用。 |
| 修订后 | 明确“值相等不证明原来源”；新增 `provenanceOrigin: "observed" \| "adopted-match"`、`adoptedAt`、`matchedAgainst`；采用记录的 `source`/`state` 只描述用于匹配的新抓取，原始作者/来源仍 unknown；后续自动更新仅在用户显式授权采用后依据被采用记录判断；默认不提供批量采用，完成 Phase 4 无需真实旧笔记迁移；E6/E7/E10/E11 覆盖非匹配、标记、读取与后续更新。 |

## 2. 非阻断缺口的最小具体化（未新增产品功能）

- 自动更新触发（P4.1-NB-4）：4.4.4 建议复用单笔记命令路径与 per-file 锁，默认不定时/不批量；打开笔记即更新需另批。
- 日志/Notice 隐私（P4.1-NB-8）：4.4.3 要求只记录 `reasonKind`/字段键/端点类别，不记录别名、坐标、provider 原文、模板或原始错误正文。
- 碰撞写入范围（P4.1-NB-2）：4.5.1/D2 明确为整篇 conflict（含地点补写），不再含糊。
- 部分成功（P4.1-NB-5）与 E5/4.4.4 冲突（P4.1-NB-6）：4.4.4 与 E5 明确各成功字段各自记录，旧字段不动。
- trim 比较（P4.1-NB-7）：4.2.1 要求明确规范化策略并测试仅空白编辑不被覆盖。
- 回滚后立即被自动更新抵消（P4.1-NB-3）：4.6.4 要求 P4.2 定义并测试回滚抑制。

## 3. 验证命令（真实退出码）

| 命令 | 退出码 | 结果 | 证据 |
|---|---:|---|---|
| `npm ci` | 0 | 依赖安装成功（npm allowScripts 警告不影响 test/build） | `/tmp/diary-p41-design-w2-evidence/npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 通过 | `/tmp/diary-p41-design-w2-evidence/typecheck.txt` |
| `npm test` | 0 | tests 165 / pass 165 / fail 0 | `/tmp/diary-p41-design-w2-evidence/tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production 通过；`main.js` SHA256 `4a7c110bf42d9bf28468e537d2d4265a62b537eb92edb559662d5687250cd39d` | `/tmp/diary-p41-design-w2-evidence/build.txt` |
| `git diff --check` | 0 | 无空白错误 | 本报告所在目录 `checks-summary.txt` |

环境：Node `v26.13.1`，npm `12.2.3`，Linux `7.3.6-zen1-1-zen`。

说明：这些命令只证明当前代码基线可构建/可测试；文档变更没有、也不应伪造成实现测试。

## 4. 证据边界

- 只修改了设计文档；未改源码/测试/状态/QUEUE/原任务书。
- 未访问真实 Vault，未发送实时 API，未读取真实位置/凭据。
- 未 push、未合并、未发布；未修改集成分支或 `STATE.json`。
- 未执行旧笔记真实迁移；旧笔记采用仅为设计建议。
- Python 未使用；如需脚本仅用 `uv`（本任务未使用）。

## 5. 仍待决策/复核

- D1–D9 产品决定仍 **AWAITING_USER**；本 Worker 不自判用户批准，也不自判 P4.1 PASS。
- D9（跨重载持久回滚）为本次新增待批准项；未擅自改变现有重载行为。
- REPAIR-004 当前 RUNNING、尚未集成；P4.2/P4.3 必须基于其最终集成 SHA 复核 4.7.4 与 version/backup 不变量。
- P4.2 必须落地并定义自动更新触发方式；AQI 自动更新保持默认关闭。
