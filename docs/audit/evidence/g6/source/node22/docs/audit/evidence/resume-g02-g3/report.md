# RESUME-G02-G3 独立前置门禁复核报告

- 任务：RESUME-G02-G3 / attempt 1 / 独立 QA + Reviewer（非实现者）
- 审查 SHA：`6a311be3f62c3711257c112b1227779e17c1caf8`
- 基线 SHA：同审查 SHA
- 工作目录：`/tmp/diary-resume-g02-g3-qa`（detached HEAD）
- 结论：**PASS**
- 阻断发现：无

本报告仅核实 G02、P3.1、P3.2、P3.3、G3、REPAIR-001/002/003 的前置 PASS 是否可追溯，以及当前源码是否仍保有 Phase 0–3 的已修复保护。未启动任何下游任务，未把 Phase 4 产品默认建议视为用户批准。

---

## 1. 仓库状态与提交关系

| 项目 | 结果 |
| --- | --- |
| 起始 `git status --porcelain` | 空（tracked 干净） |
| 结束时 `git status --porcelain` | 空（仅产生 ignored 的 `node_modules/`、`.test-dist/`、`main.js`） |
| HEAD | `6a311be3f62c3711257c112b1227779e17c1caf8`，detached |
| 调度分支 `audit/phase-3-7` | `c913158ab82c078c55586838fe862f1f96b8e648` |
| HEAD 与分支关系 | HEAD 是 `c913158` 的祖先；`c913158` 仅新增 `docs/audit/evidence/resume-g02-g3/*` 与 `STATE.json`，`src/`、`test/`、依赖与构建配置在两者之间完全相同 |

`c913158` 是本任务的调度记录（`RESUME-G02-G3`，worker session `0a62a051`，worktree `/tmp/diary-resume-g02-g3-qa`），并新增“从 G02 起核实前置”的授权说明。该提交未改变 Phase 4 产品决策状态，`product_decisions.phase4.status` 仍为 `AWAITING_USER`。

### 1.1 原任务书与调度副本

| 文件 | SHA256 |
| --- | --- |
| `docs/audit/TASKS.md` | `3b50cfba8b2c6ffeac15f5b5203005071b63b2381b53d07fef2f4f7b57702f64` |
| `docs/audit/orchestration/TASKS.md` | 同上 |
| `docs/audit/AGENTS-remediation.md` | `3e6adae8e62f46780162a13f03d2f7f1c49f0e7f50c69373c295869c8db8d512` |
| `docs/audit/orchestration/AGENTS-remediation.md` | 同上 |

两组 `diff -u` 均退出 0，内容一致。

---

## 2. 前置证据与祖先核查

对 `STATE.json` 中全部任务的证据路径逐项存在性检查：**129 条全部存在，0 条缺失**。 各前置条目的审查 SHA、集成 SHA 与 Git 祖先关系如下。

| 条目 | 审查/候选 SHA | 集成 SHA | 祖先关系 | 结论 |
| --- | --- | --- | --- | --- |
| G02 | `804140c` | `804140c` | 均为 HEAD 祖先 | PASS |
| P3.1 | `bf845ee` | `298d20f` | 均为 HEAD 祖先；候选与集成的 `src/test/package` 树一致 | PASS |
| P3.2 | `8cb38c7` | `89f080b` | 均为 HEAD 祖先；候选与集成树一致 | PASS |
| P3.3 | `d8a5ee0` | `d8a5ee0` | 同一 SHA，为 HEAD 祖先 | PASS |
| G3 | `d8a5ee0` | `d8a5ee0` | 为 HEAD 祖先；P3.3 为 fast-forward | PASS |
| REPAIR-001 | `ea4efb3` | `804140c` | 候选为 worker 分支提交，非 HEAD 祖先；集成 SHA 为祖先 | PASS（见下） |
| REPAIR-002 | `b577f65` | `797399f` | 候选为 worker 分支提交，非 HEAD 祖先；集成 SHA 为祖先 | PASS（见下） |
| REPAIR-003 | `b665a30` | `ca03127` | 候选为集成提交祖先；`src/test` 树一致 | PASS |

**关于 REPAIR-001/002 的候选 SHA。** 两个候选分别位于 `audit/repair-001`、`audit/repair-002` 分支，未直接合入主链，因此不是 HEAD 祖先；这是返工分支重建集成的预期结果，不是证据缺失。逐路径比较确认：

- REPAIR-001 自有路径（`noteProcessor.ts`、`main.ts`、`settingsValidation.ts`、`settings.ts`、`types.ts` 及对应测试）在候选 `ea4efb3` 与集成 `804140c` 之间 **无差异**；两者之间仅 AQI 文件不同，属 REPAIR-002 范围。
- REPAIR-002 自有路径（`aqi.ts`、`aqi-standards.test.ts`）在候选 `b577f65` 与集成 `804140c`、`797399f` 之间 **无差异**。
- 从 G02 集成 `804140c` 到 HEAD，上述 Phase 1/2 保护文件除后续 Phase 3 新增内容外无回归；`noteProcessor.ts` 的提交事务核心（快照校验、文件身份、源字段复查、force 语义）未被改动。

各条目的记录日志均含与报告一致的测试数与产物哈希：

| 条目 | 记录测试数 | 记录产物 SHA256 |
| --- | --- | --- |
| G02（attempt-2） | 102/102 | `a21bae27…`（报告） |
| REPAIR-001（attempt-3） | 96/96 | `2e79fe30…` |
| REPAIR-002（integrated） | 79/79 | `c713b245…` |
| P3.1（integration） | 122/122 | `f9f47797…` |
| P3.2（integration） | 146/146 | `ebc34259…` |
| G3 | 157/157 | `caa34302…` |
| REPAIR-003（integration） | 165/165 | `4a7c110b…` |

---

## 3. 当前候选执行结果

全部命令在 `/tmp/diary-resume-g02-g3-qa` 执行，日志位于 `/tmp/diary-resume-g02-g3-evidence/`。

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `npm ci` | 0 | 19 包，0 vulnerabilities；npm allowScripts 阻止 esbuild postinstall，不影响测试/构建 | `npm-ci.txt` |
| `npm run typecheck` | 0 | `tsc -noEmit -skipLibCheck` 无输出 | `typecheck.txt` |
| `npm test` | 0 | tests 165 / pass 165 / fail 0 / cancelled 0 / skipped 0 / todo 0 | `tests.txt` |
| `npm run build` | 0 | typecheck + esbuild production 成功 | `build.txt` |
| `git diff --check HEAD` | 0 | 无空白错误 | `diff-check.txt` |
| `sha256sum main.js` | — | `4a7c110bf42d9bf28468e537d2d4265a62b537eb92edb559662d5687250cd39d`，121256 字节 | `main.js.sha256` |

构建产物哈希与 REPAIR-003 集成/QA 记录一致，构建可复现。

---

## 4. 独立反例复跑

按合同要求，未把旧日志当作新执行。已有 reviewer 反例源码在当前 SHA 重新打包后执行：

### 4.1 G3 反例（Phase 1–3 保护）

将 `docs/audit/evidence/g3/repro/repro.ts` 的导入路径重绑到当前候选，重新 esbuild 打包，分别以 `TZ=America/Los_Angeles` 与 `TZ=Asia/Shanghai` 运行：

- 结果：`SUMMARY pass=29 fail=0 observations=0`（两个时区相同）。
- 两次输出逐行 diff 仅第一行时区标题不同，其余完全一致。
- 覆盖：天气/AQI 独立日期范围、HTTP 400/429/500、Retry-After 秒与 HTTP 日期、畸形 JSON、单位/时标校验、23/25 小时 DST 日拒绝、并发上限、超时占槽、去重、TTL/LRU、失败不缓存、同名城市、迁移幂等/快照/冲突、HTTPS 白名单、错误不泄漏、AQI 标准切换（2026-02-28/03-01，PM2.5=75 新旧标准 100/114）、危险键校验。
- 说明：repro 的 group 8 断言的是 REPAIR-003 **修复前**的 NB-1 缺陷状态（`version=1` 且无快照），因此未对当前候选原样运行；该序列的修复后行为由 4.2 验证。

### 4.2 REPAIR-003 反例（迁移不变式）

将 `docs/audit/evidence/repair-003/qa/qa-suite.ts` 与 `qa-candidate.test.ts` 的导入路径重绑到当前候选并重新打包：

- 结果：`tests 13 / pass 13 / fail 0`。
- 覆盖：非法加载后同会话修复并选城市时补跑迁移、`cityCacheVersion=1` 始终携带 `cityCacheBackup`、旧别名进入 `cityAliases`、重载幂等、显式回滚、冲突保留、队列/失败写入、未知顶层键与原型污染防护。
- 该套件在基线 `f0cda85` 上的 12/13 失败记录见 REPAIR-003 QA 证据，说明断言能检测修复前缺陷。

---

## 5. 当前源码关键保护抽查

### 5.1 AQI 单位、修约与标准切换

- `standardForDate`：`<2016-01-01` 为 `unsupported`，`<2026-03-01` 为 HJ 633-2012，否则 HJ 633-2026（`src/core/aqi.ts:188-199`）。
- `roundHalfEven`：GB/T 8170 四舍六入五成双；容差按 `scaled` 尺度计算（`4 * Number.EPSILON * |scaled|`），不会把 `60.5000000005` 误判为精确半值（`src/core/aqi.ts:205-224`）。
- 单位：`/m³` 与 `/m^3` 归一为 `/m3`；CO 仅接受 `µg/m3`（×0.001）与 `mg/m3`；`mg/m2`、`xmg/miles` 等返回 unit issue；非 CO 缺失单位按接口默认 µg/m³ 处理，其他单位拒绝（`src/core/aqi.ts:332-369`）。
- 旧版 O3 1 小时断点、超表上限策略与 IAQI 向上取整由测试覆盖（`test/aqi-standards.test.ts`）。

### 5.2 写入安全与 force 语义

- 快照包含文件对象/路径/基名、日期与地点字段原值、目标字段原值、配置版本（`src/core/noteProcessor.ts:228-244`）。
- 网络前预检文件身份与配置版本；`processFrontMatter` 回调内再次验证文件身份、配置版本、日期/地点源字段与目标字段原值；冲突抛出 `NoteWriteConflict`，不写入（`src/core/noteProcessor.ts:367-473`）。
- `force` 仅覆盖当前仍等于快照文本的文本字段；`false`/`0`/复杂值保留（`src/core/noteProcessor.ts:132-141`）。
- 同一文件路径/对象互斥、改名后原路径复用由主入口锁与测试覆盖。

### 5.3 API、队列与城市身份

- 独立日期范围常量与本地日界/DST 拒绝仍在（`src/api/openMeteo.ts:8-19,176-229,485-486,557-558`）。
- 全局队列默认并发 2、429 Retry-After 优先、有限退避、400 不重试、超时继续占槽、逻辑取消、TTL/LRU、失败不缓存、熔断半开探测均在（`src/api/requestQueue.ts:161-170,311-370,485-527`）。
- 城市身份键为 provider + providerId + 行政区/国家 + 6 位坐标；别名独立；迁移有快照、冲突保留、幂等与回滚（`src/core/cityCache.ts:111-122,258-354,360-388`）。
- 修复后的延迟迁移路径：`saveSettings` 与 `persistCity` 均先调用 `prepareCityCacheMigration`，成功后 `publishCityMigration` 合并到待写快照；回滚设置会话级抑制（`src/main.ts:589-625,628-642,709-723`）。

---

## 6. 发现

### 6.1 阻断发现

无。未发现新 P1、安全保护回退、测试/构建失败或前置证据缺失。

### 6.2 非阻断发现与最小补救

| ID | 级别 | 说明 | 最小补救 |
| --- | --- | --- | --- |
| RESUME-NB-1 | P4（文档） | `docs/audit/issue-register.md` 仍将 A01/A02/A03/A04/A05/A08/A13 标为 `IMPLEMENTED (pending review)`，G02 补记未记录 REPAIR-001 PASS。STATE、`reports/g02.md` 与 repair review 已足以追溯 PASS。 | 后续审计提交更新状态与证据链接。 |
| RESUME-NB-2 | P4（证据耐久性） | P3.1/P3.2/P3.3/G3/REPAIR-003 的部分 QA 日志与复跑包仅存于 `/tmp`；审查时所有引用路径均存在，G3/P3.3 已有 tracked 副本，P3.1/P3.2 日志未入仓。 | 将相关日志归档到 `docs/audit/evidence/*`，或记录证据保留策略。 |
| RESUME-NB-3 | P4（文档） | `STATE.json` 的 P3.3 notes 仍写 “G3 verdict remains pending”，与 G3 PASS 不一致。 | 调度器下次更新 STATE 时替换该说明。 |
| RESUME-NB-4 | P4（文档） | STATE 的 evidence 数组未列全实际存在的日志/复跑文件（P3.3、G3 尤明显）。 | 可选：补全数组或增加目录级指针。 |
| RESUME-NB-5 | P3（既有残余） | 前置审查记录的非阻断残余仍未关闭：REPAIR-003 QA-NB-1..4（回滚绕过设置写队列、会话级回滚抑制、失败写入前报告冲突等）与 G3 NB-2..NB-8（迁移 UI 接线、保守 DST 策略、悬挂请求占槽、缓存命中 abort 语义、队列参数未暴露、测试专用 resetState、日志含笔记路径）。 | 作为 P4.1/P4.2 schemaVersion 与后续 UX/队列任务输入；不阻断 G02–G3。 |

### 6.3 缺失证据

无。`STATE.json` 的 129 条证据路径及前置报告引用的 `/tmp` 证据路径在审查时均存在。

---

## 7. 产品决策门禁

`STATE.json` 在审查 SHA 上记录 `product_decisions.phase4.status = AWAITING_USER`，提案为 `docs/audit/designs/phase-4-provenance-draft.md`。后续调度提交 `c913158` 虽记录 Phase 4–7 的调度授权，但仍保持 `AWAITING_USER`。

本 PASS 仅表示 G02–G3 前置门禁可追溯且当前代码保持既有保护，**不构成**对 Phase 4 产品语义（D1–D8）的批准，也未启动 P4.1 或任何下游任务。

---

## 8. 未执行与限制

- 未访问实时 Open-Meteo 天气/归档/空气质量/地理编码接口；全部使用合成响应。
- 未运行真实 Obsidian、真实 Vault 或移动端实机。
- 未执行 `npm audit` 或依赖风险扫描（Phase 6 范围）。
- 未修改任何 tracked 源码、测试、文档或调度状态；未 commit/merge/push/publish。
- 未启动 Phase 4–7 下游任务。

---

## 9. 结论

在审查 SHA `6a311be3f62c3711257c112b1227779e17c1caf8` 上：

- G02、P3.1、P3.2、P3.3、G3、REPAIR-001/002/003 的 PASS 均具备可追溯证据，集成 SHA 与审查 SHA 的关系已核实；
- `npm ci`、typecheck、165 项测试、生产构建与 `git diff --check` 全部退出 0，产物哈希与 REPAIR-003 记录一致；
- 独立反例在当前候选复跑通过（G3 29/29，REPAIR-003 13/13）；
- 未发现新 P1、安全保护回退或缺失证据。

判定 **PASS**。非阻断项仅为文档一致性与证据耐久性问题，已记录最小补救。
