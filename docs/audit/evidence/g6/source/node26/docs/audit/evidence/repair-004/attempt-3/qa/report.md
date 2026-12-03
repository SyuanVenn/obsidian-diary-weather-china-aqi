# REPAIR-004 · attempt 3 最终独立复审报告

## 1. 结论

**Verdict: PASS**

候选 `85f7faf7cad1d0bc1d11f06a75ec6f42fc45c2ac` 满足 REPAIR-004 合同要求，并在本候选上确认修复 QA2-R4-1：存在排队回滚且落盘缓慢时，`saveSettings()` 与 `saveCityChoice()` 会在调用时同步递增 `settingsVersion`，立即失效在途的缓存城市填充；旧天气即使先返回，也不会写入旧城市/天气；而保存快照的创建与落盘仍等待回滚屏障。此前 attempt 1/2 已修复的同轮 save→rollback、反向 rollback→save、失败/重试、自动缓存、unknown 键与非缓存编辑保护均未回退。

复审期间未修改、提交、合并、推送或发布任何内容，未使用真实 Vault 或实时 API，未使用 Python。

## 2. 候选与环境

| 项目 | 值 |
| --- | --- |
| 候选 SHA | `85f7faf7cad1d0bc1d11f06a75ec6f42fc45c2ac` |
| 返工基线 | `4025c842ad736e3014aeb3598cea9c2e0debe75c` |
| 原任务基线 | `9260790444ae243c19a6e48871ddee22cfcc083d` |
| 工作树 | `/tmp/diary-repair004-qa3`（detached HEAD） |
| 证据目录 | `/tmp/diary-repair004-qa3-evidence/` |
| Node / npm | v26.13.1 / 12.2.3 |

变更文件（`9260790..85f7faf`）：

- `src/main.ts`
- `test/settings-rollback-race.test.ts`
- `test/settings-version-race.test.ts`（attempt 3 新增，见 §6 QA3-NB-1）

未改动 `src/core/cityCache.ts`、设置格式、provenance、reload 行为、AQI/API/requestQueue、笔记写入/调度生命周期或 orchestration。

## 3. 执行检查

全部命令在候选工作树内执行，记录真实退出码；`main.js` 由两次独立生产构建生成。

| 检查 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | PASS（19 包；esbuild postinstall 被 allowScripts 拦截，不影响测试/构建） | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | PASS，190/190，0 fail/skip/todo；重复执行一致 | `tests.txt`、`tests-second.txt` |
| `npm run build` | 0 | PASS | `build.txt`、`build-second.txt` |
| `sha256sum main.js` | 0 | `af98c36e32a1f2089e6f08eee887555221a9721cb19a715c692f05bcdc79aec4`，两次构建一致，与 Worker 一致 | `main.js.sha256` |
| `git diff --check 9260790..85f7faf` | 0 | PASS | 本报告 |

关键源文件哈希：

- `src/main.ts`：`c35442a90e0fecdc901679b81103e51d963d8674d0273b09557982ecb5239cc6`
- `test/settings-version-race.test.ts`：`078cde26f2c50013767cb49a9bbf914f120cfbd7105e6a826bb246bf1e4d221e`
- `test/settings-rollback-race.test.ts`：`4c4162005c1ed022d4c225b6c272eb1c887e2cbf41edfbae483fe3f8c144358b`

## 4. 重点验证：QA2-R4-1

### 4.1 机制

候选将 `settingsVersion++` 移到 `saveSettings()` 的同步入口、`saveCityChoice()` 的结构检查之后（`src/main.ts:661-669`、`684-699`），然后才等待 `pendingSettingsRollback` 屏障。快照仍由 `enqueueSettingsSnapshot` 在屏障之后创建并入队，因此：

- 版本失效在调用时立即生效；
- 快照落盘顺序仍严格位于回滚之后。

### 4.2 上游 probe2-template（repackaged）

| 变体 | PROBE_RESULT | 结果 |
| --- | --- | --- |
| candidate 85f7faf | 5 行 | 5 PASS / 0 FAIL；Q1/Q1b `versionAfterCall=2`、`status=conflict`，无旧地点/天气写入 |
| 4025c84 | 5 行 | 3 PASS / 2 FAIL（Q1、Q1b 复现 QA2-R4-1） |
| 9260790 | 5 行 | 5 PASS（原始实现本就同步递增） |

### 4.3 QA3 独立最小反例（8 项，从零编写）

| 探针 | 覆盖点 | candidate | 4025c84 | 9260790 |
| --- | --- | --- | --- | --- |
| I1 | 慢回滚中 `saveSettings` 立即失效；快照等待屏障 | PASS | FAIL（旧地点/天气写入） | FAIL（快照先于屏障） |
| I1b | 旧 weather 先 resolve，再调用 `saveSettings` | PASS | FAIL（旧地点/天气写入） | PASS |
| I2 | `saveCityChoice` 同等失效与快照等待 | PASS | FAIL（旧地点/天气写入） | FAIL（快照先于屏障） |
| I3 | 同轮 save→rollback，rollback 最后落盘 | PASS | PASS | FAIL |
| I4 | 同轮 rollback→save，快照在回滚之后 | PASS | PASS | FAIL |
| I5 | 回滚失败 + save + 成功重试 | PASS | PASS | PASS |
| I6 | unknown 键与非缓存编辑保留 | PASS | PASS | PASS |
| I7 | 连续/并发回滚单赢家 | PASS | PASS | PASS |

candidate 连续运行三次均为 8/8 PASS。I1/I2 在屏障保持阻塞期间断言 `disk.calls` 恒为 2（回滚在途），保存快照在放行后才开始；满足“snapshot 落盘仍等屏障”。

## 5. 回归验证

### 5.1 上游 27-probe-template（repackaged）

- candidate：27 行 PROBE_RESULT，27 PASS / 0 FAIL。
- 4025c84：27/27 PASS，确认 attempt 2 修复保留。
- 9260790：26 行（P4e 在记录前抛错），13 FAIL，用于区分原始缺陷。

候选关键结果：P1a/P2a（同轮 save/select→rollback）、P1d/P2c（rollback→save）、P1e/P2d（回滚落盘期间保存）、P3a-P3d（自动缓存）、P4a/P4b/P4e/P4f（失败/重试/非缓存编辑）、P5a/P5b/P5c（回滚后编辑/unknown 键/抑制迁移）、P6a/P6b（迟到地理编码）、P7（屏障清理）全部 PASS。

### 5.2 新增回归套件 `test/settings-version-race.test.ts`

- candidate：6/6 PASS（三次重复一致）。
- 4025c84：2 pass / 4 fail。
- 9260790：2 pass / 4 fail。

说明新增测试对 QA2-R4-1 具有区分力，而非与实现耦合的空断言。

### 5.3 全量测试

`npm test`：190/190 PASS。原 184 项保留，未修改既有测试文件或断言。

## 6. 非阻断发现与范围说明

### QA3-NB-1（低）：额外的测试文件不在合同白名单内

contract 的 `allowed_paths` 明确列出 `test/settings-rollback-race.test.ts` 作为唯一可新建的测试文件；本候选新增了 `test/settings-version-race.test.ts`。该文件仅用于覆盖 QA2-R4-1 的回归测试，不涉及产品代码、格式、持久策略或任何 forbidden 区域。因此记为低严重度范围偏差，不构成本修复的阻断条件；建议编排方在合入前知悉该白名单偏差。

### QA3-NB-2（低）：`saveCityChoice` 的版本递增早于校验

候选在 `withCitySelection()`/`validateSettings()` 之前递增版本；若城市选择本身无效（返回 `false`），在途填充仍会被失效。方向是安全的（只会中止填充，不会提交旧数据），且没有测试或生产调用方依赖旧顺序；结构损坏的调用仍在递增前返回，保留“结构损坏时保持原版本”的既有语义。

### 集成说明（非失败条件）

仓库内目前没有生产代码调用 `rollbackCityCacheMigration()`；Phase 4 控制器预计会调用。该未集成状态按任务要求仅作说明。

## 7. 合同逐条验收

| 条款 | 状态 | 主要证据 |
| --- | --- | --- |
| R1 配置持久化串行、回滚与快照有确定先后 | PASS | 27-probe P1/P2/P3、独立 I1-I4 |
| R2 旧快照不能在成功回滚后恢复 v1 | PASS | P1a/P2a、独立 I1/I3 |
| R3 回滚后合法编辑/选择可保存，非缓存编辑不丢 | PASS | P1d/P2c/P5a/P4f、I4/I5/I6 |
| R4 回滚失败一致恢复、无未捕获挂起 Promise | PASS | P4a/P4b/P4e/P7、I5 |
| R5 显式回滚仅在仍有快照时有效 | PASS | P4c/P4d、I7 |
| R6 保留 REPAIR-003 抑制迁移与重载行为 | PASS | P5c、diff 范围 |
| R7 不削弱原测试断言 | PASS | 190/190，原 184 项保留 |
| R8 新 await 不延迟版本失效感知 | PASS | probe2 Q0/Q1/Q1b/Q2/Q3、I1/I1b/I2、P6a/P6b |

## 8. 证据清单

- `verdict.json`：机器可读结论。
- `npm-ci.txt`、`typecheck.txt`、`tests.txt`、`build.txt`、`main.js.sha256`：合同要求的命令证据。
- `tests-second.txt`、`build-second.txt`：重复执行稳定性。
- `probes-candidate85f7faf.txt`、`probes-baseline4025c84.txt`、`probes-orig9260790.txt`：27-probe 三版本对比。
- `probe2-*.txt`：QA2 反例模板三版本对比。
- `race-*.txt`：新增回归套件三版本对比。
- `indep-*.txt`：QA3 独立最小反例三版本对比。
- `probe-src/`、`probe-dist/`、`roots/`、`build-*.mjs`：可复现的探针源码、打包与源码树。

复审完成，未做任何修复。
