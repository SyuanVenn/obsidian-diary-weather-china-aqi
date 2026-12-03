# REPAIR-004 独立 QA/Reviewer 报告

- 角色：独立 QA/Reviewer（非实现者，只读审查）
- 任务：REPAIR-004 回滚写入竞态修复验收
- 基线：`9260790444ae243c19a6e48871ddee22cfcc083d`
- 候选：`0deeb2b630f7fc4f06bbb1fbbe746ba76f8c81c4`（完整 SHA 已核对）
- 审查工作树：`/tmp/diary-repair004-qa`（detached，审查结束时 tracked 工作树干净）
- 结论：**FAIL**（1 项阻塞发现，1 项非阻塞观察）

## 1. 结论摘要

候选实现修复了 REPAIR-003 QA-NB-1 的主要形态（已入队/写入中的快照被回滚抢先），但**未覆盖“先调用 `saveSettings`/`saveCityChoice`、同一同步轮次内再调用回滚”的顺序**：

- `saveSettings()` / `saveCityChoice()` 顶部的 `await this.awaitPendingSettingsRollback()`（`src/main.ts:669`、`src/main.ts:686`）在无回滚时仍会让出至少一个 microtask。
- 若回滚紧接着在同一次同步执行中入队（`src/main.ts:609` 设置屏障），该保存尚未创建快照，随后才入队，排在回滚之后。
- 结果：回滚先把 v0 写盘，过期保存再把 v1 + backup 写回；内存停在 v0，磁盘最后状态为 v1。重新加载后回滚被静默撤销。这正是合同 R2 禁止的“旧快照在成功回滚后恢复旧 v1 状态”。

该顺序在基线同样失败（写序列完全相同），因此属于**残留缺陷而非新回归**；但候选报告声称“旧快照…不可能在其后恢复 v1 状态”，该断言不成立，且合同要求验收“每种先后顺序”，故判定 FAIL 而非放行。

## 2. 验证命令与真实结果

全部在 `/tmp/diary-repair004-qa` 对候选 SHA 执行，合成数据，未访问真实 Vault 或实时 API。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 成功；esbuild postinstall 被 allowScripts 阻止，不影响测试/构建 |
| `npm run typecheck` | 0 | 干净 |
| `npm test` | 0 | 176 tests / 176 pass / 0 fail / 0 skipped |
| `npm run build` | 0 | typecheck + esbuild production 成功 |
| `sha256sum main.js` | 0 | `afaa550cd5e1c31eb87a942174e77375424e03b00ca78072ace96d74f03ec4d9`（重复构建一致，与 Worker 一致） |
| `git diff --check 9260790..HEAD` | 0 | 无空白错误 |
| Worker 新回归套件 → 基线源码 | 1 | 5 pass / 6 fail（确认测试能发现旧缺陷） |
| Worker 新回归套件 → 候选源码 | 0 | 11 pass / 0 fail |
| 独立反例套件 → 基线源码 | 1 | 27 项中 14 项失败（P1a/P1c/P1d/P1e/P2a/P2b/P2d/P3a/P3c/P3d/P4b/P4e/P4f/P7） |
| 独立反例套件 → 候选源码 | 0（结论按 `PROBE_RESULT` 记录） | 记录到 2 项失败：P1a、P2a |

证据文件：`npm-ci.txt`、`typecheck.txt`、`tests.txt`、`build.txt`、`main.js.sha256`、`diff-check.txt`、`race-baseline.txt`、`race-candidate.txt`、`baseline-probes.txt`、`candidate-probes.txt`。

审查对象哈希：

- `src/main.ts`：`6755deff509a7d8248b8f42bf0a1b2b286fea67a3074118d4fa059e5e1a5e525`
- `test/settings-rollback-race.test.ts`：`ff44b68178a971d4d20dc90b887aa3d95a8a2f9c7d183fe4b2c6256b44203415`
- 候选 diff（`9260790..0deeb2b`）：`26f7bc92a28a6a4a801eb644b023a74243d855af91a337fc322913d57ae71f86`

## 3. 阻塞发现 QA-R4-1

**严重性：major**（数据一致性 / 合同违反；当前仓库 UI 无回滚调用者，但 API/后续 Phase 4 控制器可直接触发）

### 3.1 最小复现

```js
// 合法旧上海 -> onload 迁移写出 v1 + backup
const saving  = plugin.saveSettings();                 // 同步返回，内部 await 屏障（此时为 null）后让出 microtask
const rolling = plugin.rollbackCityCacheMigration();   // 同步入队回滚并设置屏障
await Promise.all([saving, rolling]);
// 实际写盘序列：
// #1 v1 + backup（加载迁移）
// #2 v0, backup=null（回滚）
// #3 v1 + backup（过期的 saveSettings 快照）
// 内存：cityCacheVersion=0；磁盘最后写入：v1 + backup
```

`saveCityChoice(BEIJING,false)` 同序同样失败，写序列为 `v1[上海] -> v0[] -> v1[上海,北京]`。

执行方式：

```sh
cd /tmp/diary-repair004-qa-evidence
node --test probe-dist/candidate.cjs   # 见 PROBE_RESULT/DETAIL P1a、P2a
```

### 3.2 机制

1. `saveSettings()` 进入函数体，`awaitPendingSettingsRollback()` 看到 `pendingSettingsRollback === null`，立即返回已 resolve 的 Promise；`await` 使保存让出一个 microtask。
2. 同一同步轮次调用 `rollbackCityCacheMigration()`：`enqueueSettingsWrite` 立即把回滚排入队列，并同步设置屏障。
3. 保存的续体恢复执行，但**没有重新检查屏障**，直接递增版本、复制 `this.settings`（仍为迁移后 v1）并入队。
4. 队列顺序因此是“回滚 → 保存”；回滚成功写 v0 后，保存快照写回 v1。

基线与候选在该顺序下的写盘序列完全相同，说明这是**尚未修复的残留**，不是本次改动引入的新回归。候选新增的 11 个测试均未覆盖“先发起保存/选择，再在同轮次发起回滚”的顺序（其“in-flight”用例都是保存已进入 `saveData` 阻塞之后才回滚，即首个 microtask 之后）。

### 3.3 影响

- 内存与磁盘不一致，违反“内存磁盘已提交缓存一致”。
- 磁盘保留 v1 + backup，重新加载后恢复迁移后状态，显式回滚被静默抵消。
- 违反合同“所有相关配置持久化串行，回滚与在途/排队快照有确定先后”“旧快照不能在成功回滚后恢复旧 v1 状态”。

### 3.4 修复方向（仅建议，不实施）

- 在屏障 `await` 返回后重新检查 `pendingSettingsRollback` 并再次等待（注意需要覆盖反复入队）；
- 或让回滚在调用时同步登记为队列标记，保存按调用时刻的队列位置排队；
- 或将快照创建/入队放进串行闭包内，使“调用时已存在的保存”必然排在回滚之前。

## 4. 非阻塞发现 QA-R4-N1

**严重性：low** —— 新增的无条件 `await` 使无回滚场景下 `settingsVersion` 递增推迟一个 microtask（基线在调用时同步递增）。

- 探针 P0：基线 `immediateAfterCall=2`，候选 `immediateAfterCall=1`，`afterAwait` 均为 2。
- 现有调用者中唯一不 `await` 的是 `src/settings.ts:107` 的 `void this.plugin.saveSettings()`（FolderSuggest 回调），其后没有依赖同步版本递增的操作；测试均在 `await` 后断言。
- 笔记保护未受影响：探针 P6a（地理编码恢复与设置保存在同一轮次）仍返回 `conflict`，无笔记写入、无城市别名提交；P6b 同样。
- 仅当内部 `cacheLocation()` 先入队、同一轮次再调用 `saveSettings()` 时，候选会提交一次基线会跳过的自动缓存写（P0b）；`cacheLocation` 只由 `fillNote` 的异步续体调用，生产 UI 无法构造该顺序，故记为潜在行为差异，不阻塞。

结论：该 await 目前不影响保护，但 API 的同步可观察行为确有变化，建议实现者复核是否必要。

## 5. 合同验收逐项

| 项 | 要求 | 结论 | 依据 |
| --- | --- | --- | --- |
| R1 | 配置持久化串行，回滚与在途/排队快照有确定先后 | **FAIL** | P1a/P2a |
| R2 | 旧快照不能在成功回滚后恢复旧 v1 | **FAIL** | P1a/P2a 写盘序列 |
| R3 | 回滚后新编辑/城市选择可保存；不丢非缓存编辑 | PASS | P1d/P1e/P2c/P2d/P5a/P5b/P4f |
| R4 | 回滚失败恢复一致、无未捕获挂起 Promise | PASS | P4a/P4b/P4e/P4f/P7；基线 P4f 失败，候选修复 |
| R5 | 显式回滚仅仍有快照才有效 | PASS | P4c/P4d |
| R6 | 同会话抑制与既有重载语义保持 | PASS | P5c；`cityCache.ts` 未改；全套测试通过 |
| R7 | 不削弱原测试断言 | PASS | 仅 `src/main.ts` + 新测试文件；176/176 |
| R8 | 新增 await 不延迟过期任务的版本失效感知 | PASS（附注 N-1） | P0/P0b/P6a/P6b |

候选已修复的顺序（独立探针，基线失败 → 候选通过）：写入中保存/选择后回滚（P1c/P2b）、回滚写盘期间的新保存/选择（P1e/P2d）、自动缓存先于回滚入队/执行（P3a/P3c/P3d）、失败回滚 + 保存 + 重试（P4b）、失败回滚保留非缓存编辑（P4f）、屏障清理（P7）。

## 6. 范围与只读声明

- 变更文件仅 `src/main.ts`（+63/−21）与新增 `test/settings-rollback-race.test.ts`（407 行）；`src/core/cityCache.ts`、`docs/audit/**`、AQI/API/requestQueue/笔记写入/调度均未改动。**无范围越界。**
- 未修改任何 tracked 文件，未提交、未 merge/push/release，未操作真实 Vault，未访问实时 API，未使用 Python。
- 反例、构建脚本与全部输出均写入 `/tmp/diary-repair004-qa-evidence/`；工作树仅产生 ignored 产物（`main.js`、`.test-dist/`、`node_modules/`），审查结束时 `git status --porcelain` 为空。

## 7. 证据索引

```
/tmp/diary-repair004-qa-evidence/
  verdict.json
  report.md
  npm-ci.txt  typecheck.txt  tests.txt  build.txt  main.js.sha256  diff-check.txt
  race-baseline.txt  race-candidate.txt
  baseline-probes.txt  candidate-probes.txt
  probe-src/probe-template.ts  probe-src/entry-*.ts
  build-probes.mjs  build-race.mjs
  baseline-root/  candidate-root/         # git archive 解出的只读源码副本，用于差分探针
  probe-dist/*.cjs
```

完成即停。
