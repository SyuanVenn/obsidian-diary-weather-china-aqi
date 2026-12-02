# REPAIR-003 独立 QA 报告

**任务：** G3 NB-1 延迟城市缓存迁移的备份/版本不变量修复（候选复验）
**审查者：** 独立 QA/Reviewer（非实现者，只读审查 + 独立反例）
**审查 SHA：** `b665a3044e9ee55bb210437599bda4581ada2afe`
**基线 SHA：** `f0cda85869c6ca1e249f947b93a61122d3f4f6b0`
**工作树：** `/tmp/diary-repair003-qa`（detached HEAD，tracked 工作区干净）
**环境：** Node v26.13.1 / npm 12.2.3 / Linux 7.3.6-zen1-1-zen
**结论：** **PASS**（无阻断发现；6 项非阻断观察，其中 1 项为基线同样存在的回滚并发既有缺陷）

---

## 1. 审查方法与证据隔离

- 先阅读合同、Worker 的 `result.json` / `report.md`、G3 报告 NB-1，再逐行阅读候选 diff 与 `src/core/cityCache.ts` 的迁移/回滚实现。
- 自行执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`，分别保存日志与真实退出码。
- 在 `/tmp/diary-repair003-qa-evidence/` 自行编写反例套件（`qa-suite.ts`、`qa-candidate.test.ts`、`qa-baseline.test.ts`），不导入仓库既有测试，仅使用合成 Vault/时钟/请求桩。
- 用同一套反例分别对候选和 `git archive` 出的 f0cda85 基线源码打包运行，确认反例确实能检出修复前缺陷，而不是只对候选“碰巧通过”。
- 未修改任何 tracked 文件，未提交、push、merge，未操作真实 Vault，未请求实时 API。Python 未使用。

反例套件通过 esbuild 打包，`obsidian` 指向仓库测试桩；候选与基线各自使用对应树的桩，互不混用。

---

## 2. 执行检查

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | 19 个包，0 vulnerabilities；esbuild postinstall 被 npm allowScripts 拦截，不影响 test/build | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 无诊断 | `typecheck.txt` |
| `npm test` | 0 | tests 165 / pass 165 / fail 0 / cancelled 0 / skipped 0 / todo 0 | `tests.txt` |
| `npm run build` | 0 | 类型检查 + esbuild 生产构建成功，`main.js` 121256 字节 | `build.txt` |
| `sha256sum main.js` | 0 | `4a7c110bf42d9bf28468e537d2d4265a62b537eb92edb559662d5687250cd39d` | `main.js.sha256` |
| `git diff --check f0cda85..HEAD` | 0 | 无空白错误 | `scope-check.txt` |
| 独立反例（候选） | 0 | 13 / 13 通过 | `qa-counterexamples-candidate.txt` |
| 同一反例（基线 f0cda85） | 1 | 13 项中 12 项失败（预期：修复前缺陷可被检出） | `qa-counterexamples-baseline.txt` |
| 探索性边界探针（候选/基线） | 0 / 0 | 回滚并发、回滚后重载、原型同名未知键等行为记录 | `qa-probe-output.txt`、`qa-probe-baseline-output.txt` |

构建 SHA256 与 Worker 报告一致，构建可复现。仓库测试与 Worker 声明的 165/165 一致。

---

## 3. NB-1 序列复验（独立反例）

复现输入：`dateKey: ""` + 旧 `savedLocations.上海`。

1. 加载：配置无效，迁移推迟，不写盘，`cityCacheVersion=0`，无备份。
2. 同会话把 `dateKey` 修为 `"日期"` 并 `saveSettings()`：写盘快照为版本 1，`cityCacheBackup.savedLocations` 等于迁移前旧数据，`cityCacheBackup.cityRecords/cityAliases` 为空、`cityCacheBackup.cityCacheVersion=0`，旧 `上海` 已进入 `cityAliases`（provider `legacy-cache`）。
3. 再 `saveCityChoice(北京)`：`上海` 与 `北京` 均在别名索引；版本 1 且备份仍为迁移前快照。
4. 用落盘快照重载：不再写盘（幂等）。
5. `rollbackCityCacheMigration()`：返回 true，恢复旧 `savedLocations`、清空 records/aliases、版本 0、备份 null。

反例 2 验证反向顺序（修复后先选城市，再保存设置）同样完成迁移；反例 10 验证二者在同一次事件循环内并发入队时，两次落盘都带备份且都包含旧上海与新北京。

---

## 4. 独立反例清单（候选 13/13 通过；基线 12/13 失败）

| # | 反例 | 候选 | 基线 |
| --- | --- | --- | --- |
| 1 | NB-1 精确序列 + 重载幂等 + 回滚 | PASS | FAIL |
| 2 | 修复后先选城市再保存设置 | PASS | FAIL |
| 3 | 首次保存失败、同会话选城市成功、再重试保存 | PASS | FAIL |
| 4 | 城市写入阻塞且失败，排队的设置保存成功，不发布 stale 城市 | PASS | FAIL |
| 5 | 设置保存后自动缓存写入，两个快照都带备份且城市不丢 | PASS | FAIL |
| 6 | 排队保存不丢失更晚的实时编辑（diaryFolder） | PASS | FAIL |
| 7 | 延迟迁移中的冲突映射保留并上报 | PASS | FAIL |
| 8 | 回滚后同会话保存不重新迁移 | PASS | PASS* |
| 9 | 未知/危险顶层键（`__proto__`/`constructor`/`prototype`）保留且无原型污染 | PASS | FAIL |
| 10 | 先选城市后保存、二者并发入队，均带迁移快照 | PASS | FAIL |
| 11 | 设置版本提升后过期的自动缓存写入被跳过 | PASS | FAIL |
| 12 | 第二次写入失败不丢城市、不破坏备份，内存/磁盘一致 | PASS | FAIL |
| 13 | 迁移写入失败后的补偿路径保留未知键且不污染原型 | PASS | FAIL |

\* 基线之所以在该项通过，是因为基线根本不在 `saveSettings()` 中补跑迁移；它并不具备抑制逻辑。其余 12 项失败证明反例能够检出 NB-1 及相关修复点。

补充：反例 4/5/11/12 覆盖 deferred / 失败 / 过期 / 交错写入；每个非回滚流程的最终内存城市字段与最后一次成功落盘快照逐字段一致。

---

## 5. 逐项验收

| ID | 验收项 | 结论 | 证据 |
| --- | --- | --- | --- |
| A1 | 复现“无效加载 → 修复并保存 → 选北京” | PASS | 反例 1、2；仓库 NB-1 测试 |
| A2 | 旧上海进入 `cityAliases` | PASS | 反例 1：别名指向 `legacy-cache` 记录，`resolveCachedCity("上海").lat=31.2222` |
| A3 | 备份为迁移前旧数据 | PASS | 反例 1：`backup.savedLocations` 深等于原始输入，records/aliases 空，版本 0 |
| A4 | 版本 1 且迁移写入携带备份 | PASS | 反例 1–6、10–12：所有已执行迁移的快照均带备份 |
| A5 | 重载幂等 | PASS | 反例 1、2：重载写盘 0 次，二次保存备份不变 |
| A6 | 显式回滚有效 | PASS | 反例 1：回滚 true，磁盘恢复版本 0/备份 null/旧镜像 |
| A7 | 无静默覆盖冲突，冲突上报 | PASS | 反例 7：既有别名与记录原样保留，`getCityCacheMigrationConflicts()` 含上海 |
| A8 | 保存/选城市/自动缓存交错与失败下内存/磁盘一致、不丢新设置、无 stale 回写 | PASS | 反例 3–6、10–12 |
| A9 | 回滚后同会话保存不立即抵消回滚 | PASS | 反例 8：diaryFolder 保存后仍为版本 0、无备份、无别名 |
| A10 | unknown 键（含危险键）安全保留、不原型污染 | PASS | 反例 9、13：`Object.getPrototypeOf` 不变，`({}).polluted` 为 undefined，`__proto__` 为自有数据属性并随 JSON 往返 |
| A11 | 同会话失败后重试 | PASS | 反例 3：失败时内存/磁盘保持版本 0，重试成功且只按正确快照写一次 |
| A12 | 既有正常迁移与回滚不回归 | PASS | `tests.txt` 165/165；反例 1 重载/回滚 |

---

## 6. 非阻断观察

### QA-NB-1（P3，基线同样存在的既有并发缺陷）

`rollbackCityCacheMigration()` 直接调用 `saveData`，不经过 `settingsWrites` 队列。若回滚发生时已有一个设置/城市写入在途，回滚先落盘版本 0，在途快照随后落盘版本 1（含备份/上海别名），造成“内存版本 0、磁盘版本 1”的分离；城市写入场景则方向相反。

最小复现：

1. 加载有效旧上海（加载期迁移写版本 1 + 备份）。
2. 阻塞下一次 `saveData`，调用 `saveSettings()`。
3. 阻塞期间调用 `rollbackCityCacheMigration()`（返回 true，直接写版本 0）。
4. 释放队列 → 在途快照写版本 1 + 备份。
5. 结果：内存 `version=0/backup=null`，最后落盘 `version=1` 且含上海别名。

基线 f0cda85 输出完全相同（`qa-probe-baseline-output.txt`），因此不是本候选引入，且不属于 REPAIR-003 合同要求。建议后续把回滚纳入写入队列并给快照加代数令牌，或在发布时识别回滚状态。

### QA-NB-2（P3，显式回滚后的设计取舍）

回滚后同会话再选城市或自动缓存写入会写入 `cityCacheVersion=1`、`cityCacheBackup=null`，且不重新迁移旧上海。旧镜像仍可经 `savedLocations` 回退读取；这正是“回滚后不再自动迁移”的预期效果，但该版本 1 快照会让其他旧别名也不再有自动迁移机会。是否保持版本 0 或在 Phase 4 引入持久回滚标记，属于 schema 决策。

### QA-NB-3（P3，既有；对应 Worker OBS-3）

抑制仅限本会话；回滚后重载会再次迁移（重载写盘 1 次，见 `qa-probe-output.txt` 的 `rollbackAcrossReload`）。与 G3 记录一致。

### QA-NB-4（P3，仅上报时机）

`saveSettings()` 在写盘前调用 `recordMigrationConflicts()`；若写盘失败，冲突已可见但并未持久化迁移（写盘 0 次、内存未变）。重试会复用同一冲突集合，无数据损坏。建议成功后再登记。

### QA-NB-5（P3，证据时效）

Worker 的 `tests-repeat-1..3.txt` 均为 164 项（时间戳 11:50:09），早于最终 165 项 `tests.txt`（11:50:37），因此“重复三次全绿”不覆盖最终新增用例。本次已独立重跑最终套件 165/165；不影响候选正确性。

### QA-NB-6（P3，已确认的 OBS-2）

unknown 顶层键保留比“迁移接线”略宽，但仍在允许的 `src/main.ts` 设置保存路径内，且是避免迁移写盘丢新版字段所必需；未观察到回归。Phase 4 schemaVersion 可正式化该策略。

---

## 7. 范围与工作区

- 候选 diff 仅 3 个文件：`src/main.ts`（+139/-5 区域，全部为迁移/保存/回滚抑制/未知键接线）、`test/city-cache.test.ts`（+293）、`test/main-settings.test.ts`（+20）。`src/core/cityCache.ts` 未改动。
- 未触碰 docs/audit/orchestration、笔记写入、AQI 算法、请求队列、模板、调度生命周期。见 `scope-check.txt`。
- 审查期间 tracked 工作区保持干净；仅产生 ignored 的 `node_modules/`、`.test-dist/`、`main.js`；QA 自身的反例与报告全部写在 `/tmp/diary-repair003-qa-evidence/`。
- `f0cda85` 是 `HEAD` 的祖先（exit 0）；`git diff --check` 干净。

---

## 8. 未执行事项

- 未在真实 Obsidian 实例、真实 Vault 或移动端运行。
- 未访问实时 Open-Meteo 天气/归档/空气质量/地理编码接口，全部为合成响应。
- 未执行 npm audit 依赖风险扫描（Phase 6 范围）。
- 未提交、合并、推送或发布；仅返回本报告与 `verdict.json`。

---

## 9. 证据索引

| 文件 | 内容 |
| --- | --- |
| `checks.txt` | 全部检查命令、真实退出码与结果摘要 |
| `npm-ci.txt` / `typecheck.txt` / `tests.txt` / `build.txt` | 四项检查日志 |
| `main.js.sha256` | 构建产物 SHA256 |
| `scope-check.txt` | SHA、变更文件、祖先、工作区、diff 检查 |
| `qa-suite.ts` / `qa-candidate.test.ts` / `qa-baseline.test.ts` | 独立反例源码与双目标入口 |
| `qa-counterexamples-candidate.txt` | 候选：13/13 PASS，退出码 0 |
| `qa-counterexamples-baseline.txt` | 基线：12/13 FAIL，退出码 1（预期） |
| `qa-probe.ts` / `qa-probe-output.txt` / `qa-probe-baseline-output.txt` | 回滚并发与边界行为探针 |
| `verdict.json` | 机器可读结论 |

**审查者结论：** 在 `b665a3044e9ee55bb210437599bda4581ada2afe` 上，NB-1 的修复满足合同与 QA 任务的全部验收项；独立反例 13/13 通过，基线 12/13 失败，四项构建检查全绿，构建哈希可复现；变更范围合规，无阻断发现。判定 **PASS**，附 6 项非阻断观察，其中 QA-NB-1 为基线同样存在的回滚并发既有缺陷，建议后续单独处理。
