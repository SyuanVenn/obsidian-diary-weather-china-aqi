# G7 Phase 7 独立终审报告（attempt 1）

- 任务：`G7` / attempt `1`
- 角色：独立最终 QA + Reviewer（非任一实现者，非 root；只读实现，不更新 STATE、不调度、不返工）
- 仓库：`/tmp/diary-g7-qa`（detached；无分支；无跟踪改动）
- 审查提交：`5d459ef31a10af62d3ec6f19d3823dc2911dc17b`
- 审查树：`abee9256c8a22b6e9ebc09820b1bba5cac38125d`
- 基线：`0721ae91332eb3cc5d62cd08d3c635298497ff7a`
- 集成参照：`/tmp/diary-g02.Was4HG/integration`（HEAD `ee3b4f7b…`；自审查 SHA 起剔除 `docs/audit/**` 后产品路径变更数为 **0**）
- 生成时间：`2026-12-03T07:08:04Z`

## 1. 结论摘要

| 字段 | 结论 |
| --- | --- |
| `technical_verdict` | **PASS**（仅限已完成的本地/离线/合成范围） |
| `overall_verdict` | **BLOCKED** |
| `release_status` | **NOT_READY** |
| 阻断原因 | 原始 Phase 7 强制门禁要求桌面、iOS、Android 实机测试并由设备持有人签字；当前无任何签字。本地自动化不能豁免该门禁。 |
| 产品级阻断缺陷 | 未发现可复现的 P1/P2 产品缺陷 |
| 文档问题 | 2 项轻微文档状态/措辞问题（非产品阻断），附最小修正提案 |
| 发布动作 | 未执行、未授权；停在 `READY_FOR_RELEASE` 之前 |

独立探针共 **268 项检查，0 失败**：AQI 102、合成 Vault 演练 149、对抗性 17。测试实际为 **393 项 TypeScript + 15 项发布工具**，默认时区与 `America/Los_Angeles` 均通过；Node 22 与 Node 26 均通过。

原始硬门禁与可选项的区分：

- **原始硬门禁**：实际远端 CI 运行并通过、产物与源码可追溯、A01–A17 台账闭环、合成 Vault 升级/取消/降级演练、桌面与 iOS/Android 实机签字、无未解决 P1、版本/许可由维护者批准。前四项与 P1/许可已在本地及 G6 证据中满足；实机签字仍缺失，故总体 BLOCKED。
- **可选项/非原始硬门禁**：`release-build.yml` 与 Sigstore 构建来源证明（`NOT_EXECUTED`，未声称）、Obsidian Sync 合并安全、实时 Open-Meteo 烟雾测试（未授权，未执行）、真实用户 Vault 验证（明确禁止）。这些不被用来替代或豁免实机门禁。

本轮未新增返工、未自我修复；P4.3/P5.3 的自动 2/2、P6.2 的自动 2/2 加人工授权例外 1/1 预算保持原状。

## 2. 执行环境与独立性

- 系统：Arch Linux x86_64，kernel `7.3.6-zen1-1-zen`。
- 官方 CI 对齐 Node：`v22.23.5` / npm `10.9.9`（来自 `/tmp/diary-g6-evidence/toolchain`，未安装到系统）。
- 额外版本：系统 Node `v26.13.1`。
- 依赖仅在隔离 QA 工作树执行 `npm ci`；未使用 pip/conda/系统全局安装。
- 未读取或修改任何真实用户 Vault、真实位置、凭据、浏览器配置。
- 未提交、合并、推送、打 Tag、发布、发起 GitHub 评论/登录/账号/模型变更。
- 未发起实时 Open-Meteo 请求；未启动 Obsidian/设备。`/bin/obsidian` 仅做存在性检查（只读），未运行。

## 3. 命令与结果

| 命令 | 退出码 | 结果 | 证据 |
| --- | --- | --- | --- |
| `git rev-parse HEAD` / `git status --porcelain` | 0 | HEAD 与树正确；跟踪/未跟踪区干净 | 本报告；仅存在忽略项 `.test-dist/`、`main.js`、`node_modules/`、`release/` |
| `npm ci` | 0 | 0 漏洞 | `logs/npm-ci.log` |
| `npm run typecheck` | 0 | PASS | `logs/typecheck.txt` |
| `npm test`（默认时区） | 0 | 393 + 15，0 失败 | `logs/test-default.txt` |
| `TZ=America/Los_Angeles npm test` | 0 | 393 + 15，0 失败 | `logs/test-la.txt` |
| `npm run build` | 0 | PASS | `logs/build.txt` |
| `npm run verify:release` | 0 | `main.js` SHA-256 `16cf06b4…`，`requires=["obsidian"]` | `logs/verify-release.txt` |
| `node scripts/build-release.mjs --out-dir release` | 0 | 从 `5d459ef` 干净构建，哈希一致 | `logs/build-release.txt` |
| `npm test`（Node 26） | 0 | 393 + 15，0 失败 | `logs/test-node26.txt` |
| 独立 AQI 探针 | 0 | 102/102 | `probes/out-aqi.json` |
| 独立合成 Vault 演练 | 0 | 149/149 | `probes/out-drills.json` |
| 独立对抗性探针 | 0 | 17/17 | `probes/out-adversarial.json` |
| 本地实时 `npm audit` | null | NOT_RUN（遵守无实时请求约束） | 远端 G6 CI 审计 0，见归档 |
| 桌面/iOS/Android 实机 | null | NOT_RUN | `platform-signoff.json`（UNSIGNED_BLOCKED） |
| 实时 Open-Meteo 烟雾 | null | NOT_RUN（未授权） | `manual-validation-kit.md` §5 |
| 发布/Tag/Release | null | NOT_RUN（未授权） | 本报告 |

## 4. 差异审查

从基线 `0721ae9` 到 `5d459ef` 共 188 个提交；剔除 `docs/audit/**` 后：

- 78 个非审计文件变更，`+32717 / -590`。
- 新增/修改覆盖 `src/api`、`src/core`（AQI、来源、生命周期、批量、就绪观察、有界快照、城市缓存、设置校验/迁移）、`src/ui`、`src/main.ts`、`src/settings.ts`、`src/types.ts`、工作流、发布脚本、测试与产品文档。
- 未发现越界修改真实 Vault、凭据或无关路径；构建产物与依赖目录均被忽略。
- 审查方式：完整阅读核心写入/来源/迁移/AQI/网络/调度模块；批量与就绪观察的未变更大矩阵显式复用 G5 独立证据（393 测试、资源与取消套件），不做机械全量重复。
- 重复的历史审计源码归档未纳入产品差异审查。

源码级关键确认：

- 仅四个固定 HTTPS Open-Meteo 端点；`src/` 无 `fetch`、`XMLHttpRequest`、`WebSocket`、`sendBeacon`、`vault.read`/`cachedRead`、Node 内置模块或遥测。
- 生产包仅 `require("obsidian")`；无 Node 内置模块、动态 require/import、`process` 等。
- 写入统一经 `processFrontMatter`；回调内同步复验，不 await。

## 5. 独立探针

### 5.1 AQI（102 项）

期望值由探针内独立插值实现与手工期望计算，**不**调用生产函数生成期望。覆盖：

- 2026/2012 断点与 ±边界：PM2.5 35/60/75/115、PM10 120、SO2 475、NO2 80、CO 2 mg/m³、O3 100/160/215/265/800；超界封顶。
- 日期边界：`2015-12-31` unsupported、`2016-01-01`、`2026-02-28`、`2026-03-01`。
- 24 小时有效数 19/20；O3 窗口 13/14/17；单窗 6 小时；>160 例外；2012 O3-1h 断点与 >800 回退。
- 缺失规则：最大 IAQI=100 → NA，101 → 部分结果；全缺；并列首要污染物。
- 数据质量：重复、乱序、跨日、非法时间戳、长度不一致、负数、NaN、Infinity、0 有效、CO 单位换算/未知单位。
- GB/T 8170 五成双修约（34.5→34、35.5→36、CO 2.25→2.2、2.35→2.4）。

### 5.2 合成 Vault 演练（149 项）

全部通过实际 `fillNote`、`autoUpdateWeatherNote`、`provenanceActions`、`main.ts` 插件类与 `SyntheticVault`/Obsidian stub 执行；不是重述旧测试。

| 场景 | 覆盖 | 结果 | 快照 |
| --- | --- | --- | --- |
| S1 升级迁移 | 旧配置→schema 1 + 城市缓存迁移；未知键保留；`cityCacheBackup`；幂等；笔记前后不变 | 14/14 | `s1-upgrade-before/after.json` |
| S2 迁移失败 | `saveData` 抛错：磁盘保持、live 保持旧版本、报告错误、填充拒绝、零请求 | 7/7 | — |
| S3 非法配置 | 重复属性名：不重写 data.json、拒绝写入、零请求 | 5/5 | — |
| S4 填充/来源/模板/网络边界 | 中文自定义模板与属性；writer/schema/值快照/所有权；无明文坐标；仅固定端点与参数 | 22/22 | `s4-fill-after.json` |
| S5 在途用户编辑 | force 不覆盖请求期间手改；AQI 独立写入；来源只记录实际写入字段 | 5/5 | `s5-useredit-midflight.json` |
| S6 身份/配置/日期/地点/文件 | 删除、重命名、改日期、改地点、改配置、同步改来源 → 冲突且不写 | 12/12 | — |
| S7 取消/卸载 | 提交前、请求中、提交后；卸载中；已提交写入保留；监听器清理 | 12/12 | — |
| S8 归档更新与条件回滚 | forecast→archive/historical-model；保留一层 previous；仅当前值匹配时回滚；抑制自动更新；用户手改后拒绝 | 20/20 | `s8-01…s8-04.json` |
| S9 来源保护 | 更高 schema/外来 writer 拒绝；未知顶层/字段子键保留；显式旧字段采用的 `adopted-match` 不改值 | 16/16 | `s9-adoption-before/after.json` |
| S10 城市缓存回滚 | 恢复迁移前字段、清空备份、笔记不变；二次回滚 no-op | 10/10 | `s10-config-before/after-rollback.json` |
| S11 自定义属性名 | 日期2/地点2/天气2/AQI2/元数据2 独立生效，不写默认键 | 5/5 | — |
| S12 降级/未来版本 | 更高 settingsSchemaVersion 拒绝保存与写入，不静默降级 | 4/4 | — |
| S13 地理编码 | 零/多候选跳过且零后续请求/零缓存；唯一候选写入 provider ID | 12/12 | — |
| S14 模板 | 占位符空白、未知占位符保留、中文、数字、值内花括号不递归展开 | 5/5 | — |

### 5.3 对抗性（17 项）

- `requestUrl` 永久挂起：15 秒逻辑超时；天气失败不写占位值；AQI 独立写入；结果 `partial`。
- 来源命名空间深度 1000 与循环引用：有界快照 fail-closed 为 `conflict`，无崩溃、零请求。
- 复杂对象 / `false` / `0`：普通与 force 均不覆盖、不强制转换、零请求。

### 5.4 重要限制

SyntheticVault 只模拟 Obsidian API 语义，**不**证明真实 Obsidian 的 YAML 字节格式、UI 行为、Sync 合并或设备性能。`processFrontMatter` 可能重排 YAML；插件只保证逻辑上不修改正文与非目标键。真实设备/实时网络未执行。

## 6. G6 远端证据的独立复核

只读检查归档证据，不发起 GitHub 请求：

- 运行 `47052895744`：`head_sha=5d459ef`、`event=pull_request`、`conclusion=success`、工作流 `ci.yml`。
- 13 个实质步骤全部 success（安装、类型检查、两种时区测试、构建、verify:release、两项 audit、干净归档构建、上传）。
- 测试计数：默认与 `America/Los_Angeles` 均为 393 TypeScript + 15 工具，0 失败；audit 均为 0 漏洞。
- PR 合并检出提交 `4b3160704b54f42746dae2437f8bd9e57b2d4004` 的树为 `abee9256c8a22b6e9ebc09820b1bba5cac38125d`，等于审查树；远程 `main` 基线 `0721ae9` 为祖先且未变更。
- 归档 zip SHA-256 `2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8` 与 API digest 一致；内部六文件全部通过 `SHA256SUMS.txt`；`main.js` 为 `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`。
- 归档中 `artifacts/verifier-result.json` 的 `ok:false`（缺少根目录构建产物）是 CLI 校验器的目录布局限制；`verify-release-dir.json` 为 `ok:true`，且 zip 实际包含完整六文件。未据此误判产品失败。
- `release-build.yml` 与 `actions/attest`：`NOT_EXECUTED`，未生成、未声称 Sigstore 证明。原始硬门禁是实际 CI + 可追溯产物，不以可选项替代。

## 7. A01–A17 矩阵

| ID | 状态 | 理由与证据（本地证据 / 复用证据） |
| --- | --- | --- |
| A01 | PASS | 日期选择与双标准断点独立验证；`probes/out-aqi.json`；G02 |
| A02 | PASS | 有效小时、O3 窗口/例外、修约/进位、缺失 100/101；`out-aqi.json`；REPAIR-002 |
| A03 | PASS | 重复/乱序/跨日/非法时间戳/长度/负值/非有限/0/CO 单位；`out-aqi.json` |
| A04 | PASS | 危险/重复键、坐标/路径/时区/类型校验；S3；`settingsValidation.ts` |
| A05 | PASS | 快照与事务复验、force 不覆盖在途编辑、删除/重命名冲突；S5/S6；REPAIR-001 |
| A06 | PASS | 每字段来源、值摘要、地点身份、无明文坐标；S4/S9；G4 |
| A07 | PASS | forecast/provisional/historical-model、归档更新、默认关闭；S8；G4 |
| A08 | PASS | absent/null/blank 与 text/number/boolean/complex；0/false/复杂值保留；A3/S4 |
| A09 | PASS | 固定端点、校验、重试/Retry-After/熔断/逻辑取消/超时；A1；G3 |
| A10 | PASS | 提交前/中/后取消、卸载中取消、已完成写入如实保留；S7；G5 |
| A11 | PASS | provider 身份、别名、多候选/零结果跳过；S13；REPAIR-003 |
| A12 | PASS | 有界就绪观察、模板标记/超时跳过、dry run 零网络零写入、复验；G5 |
| A13 | PASS | success/partial/unchanged/failed/conflict/skipped/cancelled 与逐字段；S5/S6/S7；G02 |
| A14 | PASS | 隐私文档与源码一致；四固定端点；无正文读取/遥测；G6 远程复核 |
| A15 | PASS | MIT/作者/版本/minAppVersion 一致；署名与条款；无产品 Python 入口；verify:release |
| A16 | PASS | 实际远端 CI 成功；audit 0；产物上传；G6 归档 |
| A17 | **BLOCKED** | 干净构建/哈希/发布清单 PASS；桌面/iOS/Android 实机签字缺失，移动端兼容声明不可判 PASS |

## 8. Phase 7 原始条款映射

| 条款 | 状态 | 说明 |
| --- | --- | --- |
| Reviewer 不改实现；干净 checkout 测试/build；审阅 diff | PASS | 独立工作树；无跟踪改动；完整非审计差异审查 |
| A01–A17 逐项 PASS/FAIL/BLOCKED/NA | PASS | 见第 7 节 |
| 标准 fixture、写入原子、超时/取消、旧配置/笔记保护、Python 策略、网络/隐私 | PASS | 268 项独立检查；产品无 Python 入口；固定 HTTPS 白名单 |
| 合成 Vault 升级/取消/降级；插件+配置回滚；条件字段恢复；不覆盖升级后用户编辑 | PASS（本地合成） | S1–S14；保留前后快照；mock 不等于真实 Obsidian |
| 桌面与 iOS/Android 实机签字 | **BLOCKED** | 无签字；见 `platform-signoff.json` |
| 候选无未解决 P1、无未授权数据迁移、无已知未处置高风险 | PASS（技术判断） | 未发现新 P1；迁移仅配置；远端 audit 0 |
| 版本/许可/公开发布由维护者批准 | PASS（许可/版本）；发布未执行 | MIT/作者/版本已批准；D-P6-5 仍未授权 |
| 最终 SHA、测试日志、证据、残余风险、回滚手册 | PASS | 本报告、`verdict.json`、`rollback-runbook.md` 与证据目录 |

## 9. 文档最小修正提案（仅提案，未应用）

`documentation-update.diff`（118 行）已针对集成当前文档做 `git apply --check`，结果为 **APPLIES CLEAN**（issue-register 以 integration 的 296 行版本为基线；候选 SHA 的该文件少一段 G6 记录，因此不能直接套用到候选）。

修正内容：

- `README.md`:243、`docs/ci.md`:47、`docs/release-checklist.md`、`docs/maintainer-decisions.md`：把“G6 待执行/未闭环”更新为实际 run `47052895744` 成功，并明确 `release-build.yml`/`actions/attest` 仍 `NOT_EXECUTED`、未声称 Sigstore 证明。
- `docs/audit/issue-register.md`：A14/A15 的“G6 recheck pending”改为已通过；A16 改为 PASS；A17 改为 BLOCKED（构建/产物追踪 PASS，实机签字缺失）；更新末尾 G6 段为最终通过记录。
- 不改产品代码、不改版本/许可、不新增平台结论。

## 10. 残余风险与决策

残余风险：

1. 未验证真实 Obsidian YAML 序列化、UI、Sync、设备性能；mock 仅代表 API 语义。
2. `processFrontMatter` 可能重排 YAML；正文与非目标键保持不变是逻辑保证，不是字节级保证。
3. `requestUrl` 无法物理中止；超时请求可能继续占用并发槽。
4. 预检查与事务回调之间仍有极小重命名/替换竞态；已用 `TFile` 身份与回调内复验缓解。
5. 城市缓存回滚无 UI，迁移抑制仅会话级；手工恢复 `data.json` 属高级操作。
6. 历史 AQI 日期策略与旧标准未修约策略仍为文档化产品策略，宜由维护者确认。
7. 未执行实时网络、真实 Vault、Sync 或设备测试；这些均未声称。

待决策/待办：

- 桌面、iOS、Android 实机签字（阻断对应平台发布）。
- 是否授权 `[NET]` 最小公开城市联网步骤。
- 历史 AQI 产品策略确认。
- Post-READY 发布授权（D-P6-5，当前不请求）。

## 11. 证据清单

```text
/tmp/diary-g7-evidence/
├── report.md
├── verdict.json
├── rollback-runbook.md
├── manual-validation-kit.md
├── platform-signoff.json
├── documentation-update.diff
├── logs/                           # npm ci/typecheck/tests(两时区, Node22/26)/build/verify/release
├── probes/                         # 可运行探针源码、构建脚本、JSON/文本结果
│   ├── probe-aqi.ts
│   ├── probe-drills.ts
│   ├── probe-adversarial.ts
│   ├── build.cjs
│   ├── out-aqi.json / out-drills.json / out-adversarial.json
│   └── *.log
└── snapshots/                      # 迁移、填充、在途编辑、归档/回滚、采用、配置回滚前后快照
```

探针重建方式（在隔离 QA 工作树已 `npm ci` 的前提下）：

```bash
cd /tmp/diary-g7-evidence/probes
NODE_PATH=/tmp/diary-g7-qa/node_modules node build.cjs probe-aqi.ts dist-aqi.cjs
NODE_PATH=/tmp/diary-g7-qa/node_modules node build.cjs probe-drills.ts dist-drills.cjs
NODE_PATH=/tmp/diary-g7-qa/node_modules node build.cjs probe-adversarial.ts dist-adversarial.cjs
```

（最终交付保留探针源码与结果；生成的 bundle 可按上述命令重建，避免把整棵源码打包进证据目录。）

## 12. 停止声明

本审查未更新 STATE、未返工、未调度、未提交/合并/推送/打 Tag/发布、未发起 GitHub 操作、未启动设备、未发起实时 API 请求、未接触真实 Vault。总体结论为 **BLOCKED**（平台实机签字缺失），技术结论为 **PASS**（本地范围）；不调用 `READY_FOR_RELEASE`。Root 需先核验本回执与证据，再决定 STATE 记录与后续人工门禁。
