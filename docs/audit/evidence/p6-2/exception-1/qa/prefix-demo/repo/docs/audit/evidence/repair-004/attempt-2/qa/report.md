# REPAIR-004 attempt 2 · 独立复审报告

## 结论

**FAIL**。候选 `4025c842ad736e3014aeb3598cea9c2e0debe75c` 确实修复了上一轮 QA-R4-1 指出的
“同一同步轮内先发出的 `saveSettings` / `saveCityChoice` 被随后登记的回滚抢先”问题，也恢复了
无回滚屏障时 `settingsVersion` 的同步递增（上一轮 QA-R4-N1）。上游 27 项独立探针在本候选上全部
`PROBE_RESULT PASS`，新增 6 项同轮回归测试在返工基线 `0deeb2b` 上按预期失败、在本候选上通过，
184/184 测试、typecheck、build 全部通过。

但本轮指定重点核查的“有 pending rollback 屏障时配置版本失效时机”存在可复现缺陷：当回滚的
`saveData` 尚未完成时，`saveSettings` / `saveCityChoice` 在屏障处等待，`settingsVersion` 不递增；
一个已经开始、城市已命中缓存的 `fillNote` 会趁版本未变通过其最终校验，把过时设置（旧默认城市、
旧天气键内容）写入笔记。该缺陷在原始基线 `9260790` 上不出现（原始 `saveSettings` 同步递增版本），
在返工基线 `0deeb2b` 与本候选上均可确定性复现，属于返工基线引入、本候选未消除的残留。详见
QA2-R4-1。

## 审查对象

| 项目 | 值 |
| --- | --- |
| 候选 SHA | `4025c842ad736e3014aeb3598cea9c2e0debe75c` |
| 返工基线 | `0deeb2b630f7fc4f06bbb1fbbe746ba76f8c81c4` |
| 原始任务基线 | `9260790444ae243c19a6e48871ddee22cfcc083d` |
| 工作树 | `/tmp/diary-repair004-qa2`（detached） |
| 变更文件 | `src/main.ts`、`test/settings-rollback-race.test.ts` |
| 候选 diff SHA256 | `26bdd11c6361f3e9451c03276ad5a5519379fd4527d23ca01853d1a7828249e2` |
| `src/main.ts` SHA256 | `068fb8f1767da823d04c7f851bbafb26cd7923ae0a72eb32a640b06652213ac3` |
| 新测试文件 SHA256 | `4c4162005c1ed022d4c225b6c272eb1c887e2cbf41edfbae483fe3f8c144358b` |

只读审查：未修改、提交、合并或推送任何 tracked 文件；未访问真实 Vault 或实时 API；未使用 Python。

## 验证命令（真实退出码）

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | 19 packages | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | 184 tests / 184 pass / 0 fail / 0 skipped / 0 todo | `tests.txt` |
| `npm run build` | 0 | PASS | `build.txt` |
| `sha256sum main.js` | 0 | `e219c19935efa9fbdc13aeb9fb0f06c06df90ed338412444814f732d5d8e08ac`（重复构建同一哈希，与 Worker 一致） | `main.js.sha256` |
| `git diff --check 0deeb2b..4025c84` | 0 | 无空白错误 | 本报告 |

## 独立探针（复用上轮 probe-template.ts）

将 `9260790`、`0deeb2b`、`4025c84` 三个提交分别导出为独立源码根，用上轮
`/tmp/diary-repair004-qa-evidence/probe-src/probe-template.ts` 重新打包运行。结果以
`PROBE_RESULT` 行为准，不以 node 退出码为准。

| 源版本 | PROBE_RESULT | 失败项 |
| --- | --- | --- |
| `9260790` | 26 条（P4e 在记录前抛错），13 FAIL | P1a/P1c/P1d/P1e/P2a/P2b/P2d/P3a/P3c/P3d/P4b/P4f/P7 |
| `0deeb2b` | 27 条，2 FAIL | P1a、P2a（上轮 QA-R4-1） |
| `4025c84`（候选） | 27 条，0 FAIL | 无 |

候选上 P1a/P2a 写序列为“`v1` 快照 → 回滚 `v0`”，回滚为最后一次写；P0 显示无屏障时
`immediateAfterCall=2`；P0b 不再提交同一轮的过期自动缓存。候选修复本身已生效。

补充：把候选新增的 `test/settings-rollback-race.test.ts` 分别打包到三个源版本运行：

| 源版本 | 结果 |
| --- | --- |
| `9260790` | 19 tests / 7 pass / 12 fail |
| `0deeb2b` | 19 tests / 13 pass / 6 fail（与 Worker 记录的 6 项一致） |
| `4025c84` | 19 tests / 19 pass |

## 阻断性问题

### QA2-R4-1（major）· pending rollback 屏障期间配置版本未失效，旧 fillNote 写入过时笔记内容

**严重性**：major（用户笔记被写入与已保存设置不一致的内容，静默、无冲突提示）。
**类别**：data consistency / 版本失效时机。

**机制**：`saveSettings`（`src/main.ts:664-667`）与 `saveCityChoice`（`src/main.ts:684-687`）只在
`pendingSettingsRollback` 存在时 `await` 该屏障，之后才 `settingsVersion++`。回滚 closure 在
`saveData` 成功后才递增版本（`src/main.ts:598`），因此回滚磁盘写入期间版本保持不变。`fillNote`
的冲突判定完全依赖 `getSettingsVersion()`（`src/core/noteProcessor.ts:232,246,371,393`）；城市若已
命中缓存，`resolveCityLocation` 不会经过设置写队列（`cacheLocation`），于是该 fill 可在屏障期间
通过全部版本校验并写笔记。

**deferred 最小用例**（完整探针：`probe-src/probe2-template.ts` Q1/Q1b；打包产物
`probe-dist/probe2-*.cjs`）：

```ts
// 前提：legacy { defaultCity:"上海", savedLocations:{上海} }，onload 迁移为 v1；
// 对无“地点”字段的笔记启动 runFill，天气请求用 deferred 挂起。
const gate = disk.blockCall(2);                  // call 1 = 加载迁移；call 2 = 回滚写盘
const rolling = plugin.rollbackCityCacheMigration();
await gate.started.promise;                      // 回滚已把城市缓存改回 v0，但 saveData 未完成
plugin.settings.defaultCity = "北京";
const saving = plugin.saveSettings();            // 屏障存在 → 等待，版本尚未递增
plugin.getSettingsVersion();                     // 候选/0deeb2b: 1；9260790: 2
weather.resolve(weatherResponse("2024-01-01"));  // 让旧 fill 继续
await setImmediate; await setImmediate;
vault.frontmatter("2024-01-01.md")["地点"];      // 候选/0deeb2b: "上海"；9260790: undefined
// 旧 fill 状态：候选/0deeb2b "success"；9260790 "conflict"
gate.release.resolve();
await Promise.all([rolling, saving]);            // 之后设置正确落盘 defaultCity="北京"
```

**三版本对比**（同一探针，`PROBE_RESULT`）：

| 检查 | `9260790` | `0deeb2b` | `4025c84` |
| --- | --- | --- | --- |
| Q1 `saveSettings` 调用后版本立即 +1 | PASS（1→2） | FAIL（保持 1） | FAIL（保持 1） |
| Q1 旧 fill 写“地点=上海/天气”到笔记 | 无（conflict） | 有（success） | 有（success） |
| Q1b `saveCityChoice` 同上 | PASS | FAIL | FAIL |
| Q0 无屏障时同步失效 | PASS | FAIL（即 N1） | PASS（已修复） |
| Q2 屏障仅一个 tick 即释放 | PASS | PASS | PASS |
| Q3 地理编码路径（经 cacheLocation 队列） | PASS | PASS | PASS |

**准确边界**：

- 无屏障时本候选已同步递增版本（Q0 通过），上一轮 N1 确已修复。
- 只要回滚写盘足够快（Q2：一个 tick 内释放），旧 fill 会看到版本变化并报 conflict，无法复现。
- 只有回滚 `saveData` 被拉长到覆盖旧 fill 剩余异步工作（网络返回 + `processFrontMatter`）时才复现；
  这在真实 Vault 写盘变慢、或用户恰在回滚进行中修改设置并保存时是可能的。
- 地理编码/缓存写路径受设置写队列保护（Q3：`cacheLocation` 排在回滚后，观察到版本变化后返回 null，
  不写缓存也不写笔记）；缺陷限于城市已解析自缓存、因而绕开设置写队列的 fill。
- 目前仓库内没有生产代码调用 `rollbackCityCacheMigration`（Phase 4 控制器尚未接入），因此当前 UI
  不会触发；但该 API 的契约与上一轮 QA-R4-1 的判定标准相同，且本候选的修改正是围绕该屏障。

**可能的修复方向**（复审不实施）：保存调用时同步递增 `settingsVersion`（从而立即失效在途任务），
仅把快照创建/入队放到屏障之后；或让屏障等待期间版本也递增并由快照显式持有回滚后的状态。

## 逐项验收

| 项 | 要求 | 结论 | 证据 |
| --- | --- | --- | --- |
| R1 | 配置持久化串行，回滚与在途/排队快照有确定先后 | PASS | P1a–P1e、P2a–P2d、P3a–P3d；候选 19/19 回归测试 |
| R2 | 旧快照不能在成功回滚后恢复旧 v1 状态 | PASS | P1a/P2a 写序列回滚最后落盘；上轮 2 项失败已消失 |
| R3 | 回滚后新编辑按现有语义保存，不丢非缓存编辑 | PASS | P1d/P2c/P5a/P5b/P4f；Q1 最终设置落盘 `defaultCity=北京` |
| R4 | 回滚失败恢复一致、无未捕获挂起 Promise | PASS | P4a/P4b/P4e/P4f/P7 |
| R5 | 显式回滚仅仍有快照才有效 | PASS | P4c/P4d |
| R6 | 保持 REPAIR-003 抑制与重载行为，无新持久策略 | PASS | P5c；diff 仅 `src/main.ts` 与测试，未改格式/存储字段 |
| R7 | 不削弱原测试断言 | PASS | 仅新增测试文件；184/184，原 176 项保留 |
| R8 | 新增 await 不得延迟过期任务对版本失效的感知 | **FAIL** | 无屏障已修复（Q0）；pending 屏障仍延迟失效并导致 Q1/Q1b 过时笔记写入 |

## 范围与杂项

- `changed_files_under_review` 仅 `src/main.ts` 与 `test/settings-rollback-race.test.ts`，无越界。
- 未引入新的持久字段或迁移标记；`cityCacheMigrationSuppressed` 仍为会话内状态。
- 构建产物 `main.js`、`.test-dist/`、`node_modules/` 均为 ignored，未产生 tracked 变更。
- 上游探针在 `9260790` 上 P4e 在记录前抛出断言错误，故只有 26 条 `PROBE_RESULT`；不影响对比结论。
- 所有独立反例、打包产物与日志均位于 `/tmp/diary-repair004-qa2-evidence/`。
- 复审结束，不修复、不提交、不合并、不推送。
