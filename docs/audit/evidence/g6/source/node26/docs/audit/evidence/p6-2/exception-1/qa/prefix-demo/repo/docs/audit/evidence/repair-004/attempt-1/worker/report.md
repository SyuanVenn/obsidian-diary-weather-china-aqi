# REPAIR-004 · 回滚写入竞态修复报告

- 任务：REPAIR-004 Phase 4 配置迁移前置
- 角色 / 尝试：Worker / 1
- 基线：`9260790444ae243c19a6e48871ddee22cfcc083d`
- 分支：`audit/repair-004`
- 候选提交：`0deeb2b630f7fc4f06bbb1fbbe746ba76f8c81c4`
- 状态：`CANDIDATE_READY`（Worker 不自判最终 PASS）

## 1. 缺陷与复现

REPAIR-003 QA-NB-1 确认：`rollbackCityCacheMigration()` 直接调用 `saveData`，绕过
`settingsWrites` 队列。若回滚发生时已有 `saveSettings` / `saveCityChoice` / 自动缓存写入
在途或排队，旧快照会在回滚写盘之后再次落盘，把迁移后的 v1 状态（含 backup）写回磁盘；
内存却停留在回滚后的 v0，造成内存与磁盘不一致并抵消回滚。

复现条件：

1. 加载合法的旧「上海」缓存，加载期迁移写出 v1 + backup；
2. 阻塞下一次 `saveData`；
3. 调用 `saveSettings()`（进入队列并阻塞）；
4. 在阻塞期间调用 `rollbackCityCacheMigration()`；
5. 释放写入。

修复前最终状态：内存 v0、无 backup；磁盘最后一次写入 v1 + backup + 上海别名。
同一竞态在 `saveCityChoice`（选择后回滚被写回）与自动缓存写入中同样成立；此外回滚失败时
旧实现用整对象恢复，可能覆盖回滚期间对非缓存字段的就地编辑。

## 2. 修复设计

核心原则：**所有相关配置持久化都经过 `settingsWrites` 串行队列，回滚是队列中的普通一项。**

1. `rollbackCityCacheMigration()` 不再直接写盘，而是通过 `enqueueSettingsWrite` 入队。
   回滚严格排在所有已入队写入之后执行，因此旧快照最多只会在回滚之前落盘，不可能在其后
   恢复 v1 状态。
2. 回滚在队列闭包内读取当前设置（而非调用时快照），使排队期间已完成的迁移也能被回滚；
   若此时已无 `cityCacheBackup`，返回 `false` 且不写盘（“仅仍有快照才有效”）。
3. 新增 `pendingSettingsRollback` 屏障：`saveSettings` / `saveCityChoice` 在创建快照前
   等待排队中的回滚结束。这样回滚之后发起的设置编辑、城市选择基于回滚后的状态快照，
   按现有正常语义保存；回滚期间发起的非缓存编辑不会被静默丢弃。
   屏障使用 `while` 循环等待，覆盖“失败回滚 + 紧随其后的重试”交错。
4. 回滚写盘失败时仅恢复五个城市缓存字段（`restoreCityCacheFields`），保留回滚等待期间
   用户对其它设置的就地编辑；失败返回 `false`，内存与最后一次成功磁盘状态一致，
   可通过再次调用重试。屏障吞掉回滚失败，不产生未捕获 Promise。
5. 自动缓存写入仍使用 `settingsVersion` 版本检查；回滚成功会递增版本，使回滚前排队的
   自动写入在真正执行时跳过。未改变 `cityCache` 算法、数据格式、provenance 或重载语义。

保持 REPAIR-003 行为：同会话迁移抑制、迁移 publish/merge、未知键保留、回滚后选择城市的
既有语义均未修改（QA-NB-2、QA-NB-3 属于尚未批准的 Phase 4 durable 策略，不在本任务范围）。

## 3. 变更文件

- `src/main.ts`：设置队列/回滚/快照接线（+63 / −21）
- `test/settings-rollback-race.test.ts`：新增 11 个回归测试（407 行）

未修改 `src/core/cityCache.ts`、`docs/audit/**`、AQI/API/requestQueue/笔记写入/调度逻辑。

## 4. 验证

全部为合成数据；未访问真实 Vault 或实时 API。

| 检查 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | 安装成功，0 vulnerabilities（esbuild postinstall 被 allowScripts 阻止，不影响测试/构建） | `npm-ci.txt` |
| `npm run typecheck` | 0 | 干净 | `typecheck.txt` |
| `npm test`（修复后） | 0 | 176 tests / 176 pass / 0 fail | `tests.txt` |
| `npm test`（修复前，同一测试集） | 1 | 176 tests / 170 pass / 6 fail（全部为本次竞态回归） | `tests-before.txt` |
| `npm run build` | 0 | typecheck + esbuild production 成功 | `build.txt` |
| `sha256sum main.js` | 0 | `afaa550cd5e1c31eb87a942174e77375424e03b00ca78072ace96d74f03ec4d9` | `main.js.sha256` |

构建可复现：重复执行生产构建得到相同 SHA256。

补充测试强度检查：将屏障的 `while` 临时改回 `if` 后重跑，
`a settings save queued during a failed rollback waits for a queued retry` 失败
（175 / 176 通过），确认该测试实际约束重试等待逻辑；恢复后 176 / 176 通过。
日志见 `mutation-if-test.txt`。

## 5. 回归覆盖

- 回滚与在途 `saveSettings` 交错（QA-NB-1 原复现）
- 回滚与在途 `saveCityChoice` 交错
- 回滚与在途自动缓存写入交错
- 回滚开始后发起的设置编辑（旧快照 + 新编辑）按序保存，不丢失非缓存编辑
- 回滚开始后“设置编辑 + 城市选择”混合交错
- 连续回滚：仅第一次有效，第二次 `false` 且不写盘
- 并发两次回滚：确定性单次成功
- 回滚写盘失败：内存/磁盘一致、快照保留、可重试
- 失败回滚后排队重试与设置保存的交错
- 在途设置写入失败后回滚仍生效
- 回滚保留原有字段与未知顶层键

## 6. 未决事项

无本任务范围内的未决决策。QA-NB-2 / QA-NB-3（回滚后自动缓存写版本、跨会话持久回滚标记）
需 Phase 4 产品语义批准，本任务未引入相关持久策略。

## 7. 限制

Worker 仅提交候选实现与证据，不调度下游、不修改上游状态，不自判最终 PASS。
