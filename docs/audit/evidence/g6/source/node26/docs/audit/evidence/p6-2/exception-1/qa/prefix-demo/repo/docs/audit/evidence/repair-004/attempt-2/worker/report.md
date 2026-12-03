# REPAIR-004 定向返工报告（attempt 2）

- 角色：Worker（仅执行本合同，不调度下游、不改上游状态）
- 基线：`0deeb2b630f7fc4f06bbb1fbbe746ba76f8c81c4`
- 分支 / worktree：`audit/repair-004-attempt-2` / `/tmp/diary-repair004-w2`
- 候选提交：`4025c842ad736e3014aeb3598cea9c2e0debe75c`
- 结论：`CANDIDATE_READY`（Worker 不自判最终 PASS，等待上游独立复审）

## 1. 阻断复现与根因

QA-R4-1 的复现顺序为同一同步轮内先发起保存、再发起回滚：

```ts
const saving = plugin.saveSettings();               // 或 saveCityChoice
const rolling = plugin.rollbackCityCacheMigration();
await Promise.all([saving, rolling]);
```

旧实现中 `saveSettings` / `saveCityChoice` 的第一句是无条件 `await this.awaitPendingSettingsRollback()`。
即使当时 `pendingSettingsRollback` 为 `null`，该 `async` 辅助函数返回的已决议 Promise 仍会让出
一个 microtask，保存的版本递增与快照入队因此被推迟。随后同步登记的回滚先进入
`settingsWrites`，保存的快照才入队，于是实际落盘顺序为
`load v1 -> rollback v0 -> stale save v1`：磁盘停在 v1 且保留 backup，内存为 v0，
重载后回滚被静默抵消。`saveCityChoice` 同理，序列为
`v1[上海] -> v0[] -> v1[上海,北京]`。

根因不是队列本身，而是保存路径在“无屏障”时也产生了额外的 microtask 让步，
使调用顺序与入队顺序脱钩。

## 2. 修复方案（最小改动）

`src/main.ts`：

- 删除 `awaitPendingSettingsRollback()` 辅助方法；其 `async` 返回值为调用方额外引入一个 microtask。
- `saveSettings()` 与 `saveCityChoice()` 改为在存在屏障时内联等待：

```ts
while (this.pendingSettingsRollback) {
    await this.pendingSettingsRollback;
}
```

该写法的关键性质：

1. 无排队回滚时条件为假，函数同步完成版本递增、校验与快照入队，不放让任何 microtask。
   同一同步轮内随后登记的回滚只能排在保存之后，回滚最后落盘。
2. 存在排队回滚时，`await` 完成后在同一次续体内重新检查条件并同步入队，循环退出与
   入队之间没有 microtask 间隙；等待期间新登记的回滚（如失败后的重试）会被下一轮
   条件检查捕获。
3. 普通保存的版本递增与排队时机恢复为基线语义（同步递增），消除 QA-R4-N1 记录的
   行为变化；迟到地理编码/过期自动缓存仍能在同一轮看到版本失效（独立探针 P0、P0b、
   P6a、P6b 通过）。

未改动：回滚算法、持久格式、provenance、默认值、重载行为、AQI/API/requestQueue/
笔记写入/调度生命周期。`cacheLocation()` 的自动缓存入队路径未改动。

## 3. 回归测试

新增 8 个断言型测试（`test/settings-rollback-race.test.ts`），覆盖：

| 场景 | 未修复基线 | 修复后 |
| --- | --- | --- |
| 同轮 `saveSettings` → 回滚 | FAIL（最后落盘 v1） | PASS |
| 同轮 `saveCityChoice` → 回滚 | FAIL（最后落盘 v1） | PASS |
| 同轮保存 → 连续两次回滚 | FAIL（最后落盘 v1） | PASS |
| 同轮回滚 → 保存（逆序） | PASS | PASS |
| 保存后间隔一个 microtask 再回滚 | PASS | PASS |
| 队列已有在途写入时的同轮保存 + 回滚 | FAIL（旧快照最后落盘） | PASS |
| 同轮保存 → 失败回滚 → 重试 | FAIL（保存被失败写入拒绝） | PASS |
| 无回滚时版本同步递增 | FAIL（延迟一个 microtask） | PASS |

未修复源码上的实际结果：`npm test` 退出码 1，184 项中 178 通过、6 失败，失败断言均指向
“回滚必须是最后持久化状态”或版本递增时机，而非测试装配错误。证据见
`tests-before.txt`。

## 4. 验收检查

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | PASS（19 packages；esbuild postinstall 仍被 allowScripts 阻止，但不影响测试与构建） | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | PASS：184 tests / 184 pass / 0 fail / 0 skipped / 0 todo | `tests.txt` |
| `npm run build` | 0 | PASS | `build.txt` |
| `sha256sum main.js` | 0 | `e219c19935efa9fbdc13aeb9fb0f06c06df90ed338412444814f732d5d8e08ac` | `main.js.sha256` |
| `git diff --check` | 0 | PASS | 本报告第 5 节 |

独立 QA 探针（原 `probe-template.ts`，指向本 worktree）复跑结果：27/27 PASS，
其中 P1a、P2a（原阻断顺序）、P0（版本同步递增）、P0b（同轮缓存不抢跑）、
P3b/P3d（过期缓存跳过）、P4b/P4f（失败回滚 + 保存/重试）均通过。证据见
`qa-probe/candidate.txt`。

原始 176 项测试全部保留并通过；未修改任何既有测试文件，未削弱既有断言。

## 5. 变更范围

```
src/main.ts                         |  18 ++---
test/settings-rollback-race.test.ts | 134 ++++++++++++++++++++++++++++++++++++
```

仅上述两个文件被提交。`main.js`、`.test-dist`、`node_modules` 均为忽略产物，
工作树在提交后保持干净。

## 6. 残余说明与需要上游决定的事项

- 失败回滚测试通过写入序号（第 3 次 `saveData` 为首次回滚）注入故障；该序号在
  修复后的固定顺序下是确定的，用于回归防护。
- 修复恢复了基线“无回滚时同步递增版本”的行为，未新增任何持久回滚策略。
- 未发现需要产品决策的语义变化；最终 PASS 判定由上游独立复审完成。

Python 未使用。
