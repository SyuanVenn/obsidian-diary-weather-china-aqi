# REPAIR-004 attempt 3 工作报告

## 1. 任务与基线

| 项目 | 值 |
| --- | --- |
| 任务 | REPAIR-004（第二次且最后一次自动返工） |
| attempt | 3 |
| 基线 SHA | `4025c842ad736e3014aeb3598cea9c2e0debe75c` |
| 分支 | `audit/repair-004-attempt-3` |
| Worktree | `/tmp/diary-repair004-w3` |
| 候选 SHA | `85f7faf7cad1d0bc1d11f06a75ec6f42fc45c2ac` |
| 修复范围 | 仅 `QA2-R4-1` |

## 2. 缺陷

`saveSettings()` / `saveCityChoice()` 在存在排队回滚时先 `await` 回滚屏障，之后才
递增 `settingsVersion`。回滚落盘较慢时，用户已修改设置并调用保存，但在途的
cached-city 填充不经过设置写入队列，只能依赖 `getSettingsVersion()` 守卫；版本仍
为旧值，填充通过全部检查，以修改前的默认城市与天气写入笔记并返回 `success`。

原 `9260790` 在同样条件下同步递增版本，填充会得到 `conflict`。`0deeb2b` 引入屏障
后该路径回归，`4025c84` 只修复了无屏障路径与同轮顺序。

基线复现（`tests-before.txt`）：

- `settingsVersion` 调用前后均为 `1`；
- 回滚磁盘写仍被阻塞时，笔记已被写入 `地点="上海"`、`天气="晴（1~10℃）"`；
- 填充状态为 `success`，而非 `conflict`；
- 测试以真实 `assert.deepEqual` 失败，进程退出码 `1`。

## 3. 修复

仅修改 `src/main.ts`，未改动 `noteProcessor` 的守卫、API、AQI、模板、格式/默认值、
持久策略、调度状态或集成分支。

- `saveSettings()`：版本号在方法入口同步递增，之后才等待可能的回滚屏障、校验并
  在屏障之后创建和入队设置快照。
- `saveCityChoice()`：先做纯同步的结构检查（保持“结构损坏不推进版本”的既有语义），
  通过后同步递增版本，再等待屏障，最后基于屏障后的实时设置计算选择、校验并创建
  快照。

因此“等待屏障”只推迟快照的创建与入队，不再推迟在途任务对版本失效的感知；无屏障
路径、`save → rollback` 同轮顺序、并发与失败行为保持不变。

## 4. 回滚自身失效时机的核对

`rollbackCityCacheMigration()` 只在队列内修改城市缓存字段
（`savedLocations` / `cityRecords` / `cityAliases` / `cityCacheVersion` /
`cityCacheBackup`），不会修改笔记内容所依赖的 `defaultCity`、字段键或模板。保存与
选择现在都在调用时同步递增版本，因此回滚期间发起的保存/选择已能立即失效在途填充。

未把版本递增提前到回滚登记时：既有并发语义（例如在途自动缓存写入仍应先落盘、再由
回滚覆盖）依赖当前时序，提前递增会改变已批准的行为，属于接口/产品策略发散。故按
合同要求只核对、不扩展。

## 5. 回归测试

新增 `test/settings-version-race.test.ts`（6 项）：

1. 慢回滚期间 `saveSettings` 修改 `defaultCity`：调用后立即版本 +1，天气放行但磁盘
   仍阻塞时不得写旧地点/天气，最终 `conflict`，用户编辑不丢失。
2. 慢回滚期间 `saveCityChoice`：同上，且选择落盘。
3. 无屏障对照：版本同步递增、填充中止。
4. Geocoding 路径既有保护：填充经设置队列，版本变化后中止且不提交城市缓存。
5. 阻塞回滚期间登记的保存：版本先递增，快照在回滚之后创建并入队，保存最后落盘。
6. 回滚失败后保存仍落盘，随后重试回滚成功且保留编辑。

基线（修复前）运行：6 项中 4 失败、2 通过，退出码 `1`；修复后 6/6 通过。

## 6. 验证结果

| 检查 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 19 packages，无漏洞 | 0 | `npm-ci.txt` |
| `npm run typecheck` | 通过 | 0 | `typecheck.txt` |
| `npm test` | 190 tests / 190 pass / 0 fail（原 184 项全部保留） | 0 | `tests.txt` |
| `npm run build` | 通过 | 0 | `build.txt` |
| `sha256sum main.js` | `af98c36e32a1f2089e6f08eee887555221a9721cb19a715c692f05bcdc79aec4` | 0 | `main.js.sha256` |
| 重复 build 哈希 | 与上次一致 | 0 | 同上 |
| 独立 probe2（QA2 反例模板） | Q0/Q1/Q1b/Q2/Q3 全部 PASS | 0 | `probe2-candidate-w3.txt` |
| 上游 27 项 probe 套件 | 27/27 PASS | 0 | `probes-candidate-w3.txt` |
| `git diff --check` | 无空白错误 | 0 | — |

`npm test` 的 190 项 = 原 184 项 + 新增 6 项；全部通过，未出现跳过或 todo。

## 7. 变更文件

- `src/main.ts`（修改，最小接线）
- `test/settings-version-race.test.ts`（新增回归）

未修改任何其他受跟踪文件；未操作真实 Vault、实时 API、push 或 release；未触碰集成
分支。未使用 Python 安装或管理任何依赖。

## 8. 结论

缺陷 `QA2-R4-1` 已修复并有修复前失败、修复后通过的回归证据。候选提交仅包含允许
路径，状态为 `CANDIDATE_READY`。作者不作最终 PASS 判定，交由独立评审。
