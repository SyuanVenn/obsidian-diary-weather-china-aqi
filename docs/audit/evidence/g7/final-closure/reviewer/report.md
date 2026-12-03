# G7 最终独立闭环审查报告

| 项 | 值 |
| --- | --- |
| task_id | G7 |
| stage | FINAL_CLOSURE |
| 角色 | 独立最终 Reviewer（fresh agent；非 root、非任何实现者） |
| 审查时间（UTC） | 2026-12-03T08:21:08Z |
| 审查工作区 | `/tmp/diary-g7-final-qa`（detached；工作树干净；只读） |
| 审查提交 | `4848192aa1406a70e63f3299a30a2f1ae44e50d7` |
| 审查树 | `e08a81695de598099b91da66f1250e521a0bdbbc` |
| 产品源码 | `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`（tree `abee9256c8a22b6e9ebc09820b1bba5cac38125d`） |
| 技术结论 | **PASS** |
| 整体结论 | **PASS** |
| 发布建议 | **READY_FOR_RELEASE**（仅工程候选；不授权发布） |
| 阻断发现 | 无 |

## 1. 结论摘要

原始 Phase 7 的唯一剩余门禁是三平台实机人工验收。维护者本人在当前会话中直接报告 `linux android ios M0-M7均核验通过，各项功能无异常。`，并在 root 就 Linux 桌面 D0–D9（含写入冲突、卸载/重载、来源记录与回滚）明确追问后回复 `同样已完成。` 两段陈述及其问题上下文已分别原样保存于 `docs/audit/evidence/g7/manual/user-return.json` 与 `desktop-confirmation.json`，并由 root 转录至 `docs/platform-signoff.json`。本审查将其认定为原始任务要求的设备持有人人工证据，而不是 Agent 代测。

技术侧维持此前独立 G7 本地门禁的 PASS：393 项 TypeScript + 15 项工具测试在 Node 22 两种时区及 Node 26 下通过；102 项 AQI、149 项合成 Vault 升级/取消/回滚/降级、17 项反例检查全部通过；G6 实际远端 CI（run 47052895744）在 `5d459ef` 上成功，产物摘要与 `main.js` 哈希一致。自产品源码 `5d459ef` 至本次审查提交 `4848192`，`src`、`test`、`scripts`、`.github`、锁文件、插件元数据均逐字节/子树哈希相同，未发生运行时变更。

因此，原始 Phase 7 条件已全部满足，建议整体 **PASS** 并停在 **READY_FOR_RELEASE**。本建议不构成发布授权；Git tag、GitHub Release、推送、合并与社区提交仍需维护者另行明确批准，本次均未执行。

## 2. 审查范围与方法

- 只读审查：未修改任何 tracked 文件，未提交、未更新 STATE、未返工、未派发、未 push/merge/tag/publish，未访问真实 Vault，未执行设备测试或实时 API。
- 未重复运行 `npm ci`、typecheck、全套测试或构建：产品源码、测试、锁文件、工作流与插件元数据与已独立测试的 `5d459ef` 完全一致，任务合同明确禁止为纯数据/签字变更重复全量测试。相关检查在本文中标记为 `NOT_RUN_BY_DESIGN`，并明确引用既有独立报告。
- 实际执行的核验均为确定性、只读检查：Git 对象与路径比较、摘要计算、归档解压与哈希、JSON 解析、文档链接解析、归档日志/探针结果的复读。
- 未将“未由 Agent 执行”误写为失败；也未将用户自述细节扩写为设备型号、系统版本、截图或设备侧哈希。

## 3. 实际核验结果

| ID | 核验内容 | 结果 | 关键证据 |
| --- | --- | --- | --- |
| FC-01 | HEAD、树、工作树状态 | PASS | `HEAD=4848192…`；tree `e08a816…`；detached；`git status --porcelain` 为空 |
| FC-02 | 5d → 484 产品路径不变性 | PASS | `src`/`test`/`scripts`/`.github` 子树哈希相同；`package.json`、`package-lock.json`、`manifest.json`、`styles.css`、`versions.json`、`tsconfig.json`、`esbuild.config.mjs`、`LICENSE`、`PRD.md` 均相同 |
| FC-03 | 非审计文档变更范围 | PASS | 仅 README 与 docs；非审计文档为已审查的 G7 文档集（含 issue-register 共 8 个允许路径） |
| FC-04 | 文档链接与 sign-off JSON | PASS | 在 HEAD 独立复跑：`checked=87 unresolved=0`；JSON 合法；desktop 10 / iOS 8 / Android 8 个场景均 `PASS_USER_REPORTED` |
| FC-05 | G6 产物 zip 与四文件摘要 | PASS | zip `2f8814e7…`；`main.js` `16cf06b4…`；`manifest.json` `32395b50…`；`styles.css` `7b6e4779…`；`LICENSE` `20879a24…` |
| FC-06 | 远端 CI 运行元数据 | PASS | run 47052895744：`head_sha=5d459ef`、`event=pull_request`、`conclusion=success`；PR 检出 `4b31607` tree `abee9256` 等于产品树 |
| FC-07 | 归档探针结果与退出码 | PASS | AQI 102/0 失败；drills 149/0；adversarial 17/0；typecheck/test/build/verify/release/node26 均 exit 0 |
| FC-08 | 归档测试日志 | PASS | Node 22 两种时区各 393 pass + 15 pass；Node 26 各 393 pass + 15 pass；fail 0 |
| FC-09 | 人工证据保存情况 | PASS | 两段用户原话与桌面追问上下文原样保存；设备/系统/Obsidian 版本、截图、用户测量哈希均记录为未提供 |
| FC-10 | 产品入口与网络端点抽查 | PASS | 产品树无 Python 入口；`src` 仅四个既定 Open-Meteo HTTPS 端点 |
| FC-11 | 未改代码的全量测试/构建 | NOT_RUN_BY_DESIGN | 引用既有独立 G7 本地报告与 G6 远端 CI 报告 |
| FC-12 | Agent 执行实机场景 | NOT_RUN | 禁止由本 Reviewer 执行；平台证据来自维护者本人陈述 |
| FC-13 | 实时 API、Sync、真实 Vault | NOT_RUN | 未获 Agent 授权，未声称执行 |
| FC-14 | tag/push/merge/release/社区提交 | NOT_AUTHORIZED | 未执行任何远端写操作 |

## 4. 产品不变性证明

从产品源码到本次审查提交，变更仅为文档、审计证据与人工签字记录：

- 子树哈希相同：`src=9e1dffe3…`、`test=f7c3faf2…`、`scripts=fc11c38d…`、`.github=139aeb0d…`。
- 关键文件逐字节相同：`package.json`、`package-lock.json`、`manifest.json`、`styles.css`、`versions.json`、`tsconfig.json`、`esbuild.config.mjs`、`LICENSE`、`PRD.md`。
- 非审计变更仅 README 与 docs。文档后续集成候选 `5677baa` 经独立 QA3 PASS，并由 `f02c6ff` 集成；本报告在 HEAD 复跑 87 条本地链接，0 缺失。
- 集成工作区 `/tmp/diary-g02.Was4HG/integration` 的 HEAD `0eba2de` 以 `4848192` 为祖先；其后的差异仅为 `final-closure` 合同/启动记录、supervisor checkpoint 与 `STATE.json`，产品子树与审查提交相同。

结论：被审查的运行时产品与已独立测试的 `5d459ef` 完全一致，不存在“签了字但代码又变了”的缺口。

## 5. 证据链与摘要

| 证据 | 位置 | 核验结果 |
| --- | --- | --- |
| G6 原始 CI 产物包 | `docs/audit/evidence/g6/remote-continuation/artifacts/zip/plugin-ci-artifacts.zip` | SHA-256 `2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8` |
| G6 远端 run | `docs/audit/evidence/g6/remote-continuation/run/run-api.json` | run 47052895744，head `5d459ef`，success |
| G6 独立结论 | `docs/audit/evidence/g6/remote-continuation/verdict.json` | 整体 PASS；Sigstore 未执行且未声称 |
| G7 本地技术结论 | `docs/audit/evidence/g7/attempt-1/verdict.json` | 技术 PASS；268 项独立检查；原整体 BLOCKED 仅因设备签字 |
| G7 本地日志/探针/快照 | `docs/audit/evidence/g7/attempt-1/logs/`、`probes/`、`snapshots/` | 均存在；复读计数与退出码一致 |
| G7 文档最终审查 | `docs/audit/evidence/g7/docs-followup/qa3/verdict.json` | PASS；`5677baa`；集成验收记录完整 |
| 用户设备陈述 | `docs/audit/evidence/g7/manual/user-return.json` | 原话保存；未提供项均为 null/unprovided |
| Linux 桌面范围确认 | `docs/audit/evidence/g7/manual/desktop-confirmation.json` | 追问上下文与 `同样已完成。` 原样保存 |
| 平台签字记录 | `docs/platform-signoff.json` | 三平台 `PASS_USER_REPORTED`；环境版本字段为 null |
| 持久化路径映射 | `docs/audit/evidence/durable-path-map.json` | G7/G6 证据路径可回溯 |

## 6. 人工实机证据解读

### 6.1 覆盖范围

- **Linux Desktop D0–D9**：安装/加载、命令入口、基础填充、自定义模板、失败隔离、已有值与强制刷新、写入冲突、批量预览/取消、卸载/重载、来源记录与回滚不覆盖。维护者明确确认完成。
- **iOS M0–M7**：安装/加载、基础填充、自定义模板、城市选择、离线失败、批量取消、前后台/卸载、移动端兼容性声明。
- **Android M0–M7**：同上。

### 6.2 证据性质与限制

- 证据形式为维护者本人在当前会话中的直接陈述，由 root 原样保存并转录；**不是** Agent 代测，也**不是**设备侧取证。
- 未提供且未推断：设备型号、OS 版本、Obsidian 版本、安装方式、截图、执行日志、用户自行测量的产物 SHA-256。
- 用户是在 root 提供精确 `5d459ef` 分支/克隆/构建/安装步骤后完成构建与安装的；这构成与 `5d459ef` 的会话上下文关联，但不构成设备侧哈希验证。
- 原始 `TASKS.md` Phase 7 要求“由有设备人员签字”，并未把加密签名、截图、OS 版本号或设备测量哈希另行设为硬门禁。本审查据此接受该人工证据，同时保留上述限制，不发明事实，也不要求维护者仅为格式重复已声明的测试。
- 用户自己的实机测试不授予 Agent 新的联网、真实 Vault、Sync 或远端写权限。

### 6.3 平台边界

桌面覆盖仅为 **Linux**。未声称 Windows、macOS 或任何未测试 OS 版本通过。`isDesktopOnly` 仍为 `false`，未作平台放弃决定。

## 7. 原始 Phase 7 验收逐项

| 原始验收项 | 状态 | 说明 |
| --- | --- | --- |
| P7-01 独立 Reviewer、干净检出、审阅 diff | PASS | 只读 detached 工作区；产品 diff 为空；文档变更已独立审查 |
| P7-02 A01–A17 逐项结论 | PASS | 17/17 PASS，见第 8 节 |
| P7-03 标准 fixture、写入原子性、超时/取消、旧配置、Python 入口、网络/隐私 | PASS | 引用既有 268 项独立检查；产品无 Python 入口；仅四个固定 HTTPS 端点 |
| P7-04 合成 Vault 升级/取消/降级/回滚 | PASS | 149 项演练；快照留存；限制已注明 |
| P7-05 桌面与 iOS/Android 实机签字 | PASS_USER_REPORTED | Linux D0–D9、iOS/Android M0–M7 由维护者直接确认 |
| P7-06 无 P1、无未授权迁移、无未处置高风险 | PASS | 无新可复现 P1；迁移仅写 data.json；远端 audit 0 |
| P7-07 版本/许可/发布授权 | PASS | MIT、作者、版本与 minAppVersion 一致；发布仍待单独授权 |
| P7-08 最终 SHA、日志、证据、风险与回滚手册 | PASS | 本报告与 `verdict.json` 交付，证据路径完整 |

## 8. A01–A17 映射

| ID | 状态 | 依据摘要 |
| --- | --- | --- |
| A01 | PASS | 按日期选择 HJ 633-2026/2012 与断点；2026-02-28/03-01 边界 |
| A02 | PASS | 20 小时有效性、O3 窗口与例外、GB/T 8170 修约、IAQI 上取整、缺失/NA 规则 |
| A03 | PASS | 重复/乱序/跨日/非法时间戳/长度不一致/负值/NaN/Infinity/0/CO 单位 |
| A04 | PASS | 重复与危险键、坐标/路径/时区/类型校验；拒绝写入 |
| A05 | PASS | 快照与事务内重验；force 不覆盖在途用户修改；删除/改名冲突 |
| A06 | PASS | 每字段 provenance；无明文经纬度 |
| A07 | PASS | forecast → provisional → historical-model；显式归档；默认关闭 |
| A08 | PASS | absent/null/空 与 false/0/复杂值区分；不强转 |
| A09 | PASS | 固定端点、响应校验、400 不重试、429 Retry-After、有限重试/熔断、逻辑取消/超时 |
| A10 | PASS | 提交前/中取消与卸载；已完成写入保留并报告；清理监听器/定时器 |
| A11 | PASS | provider ID 身份键；零/双候选跳过且零请求零缓存写 |
| A12 | PASS | 有界就绪观察与超时跳过；批量 dry run 零网络零写入并重验 |
| A13 | PASS | success/partial/unchanged/failed/conflict/skipped/cancelled 与每字段结果 |
| A14 | PASS | 隐私文档与源码一致；无正文读取/遥测 |
| A15 | PASS | MIT、作者、版本/minAppVersion、署名一致；无产品 Python 入口 |
| A16 | PASS | 实际远端 CI run 47052895744 成功；两种时区 393+15；audit 0 |
| A17 | PASS | 干净构建/产物哈希/锁文件/清单 + 维护者实机签字（Linux D0–D9、iOS/Android M0–M7） |

## 9. 阻断发现、非阻断观察与残余风险

### 9.1 阻断发现

无。

### 9.2 非阻断观察

1. **G7-DOCS-N1（nit，已接受）**：`docs/rollback-runbook.md:93` 称回滚预览可确认日期与地点，但预览弹窗实际只显示字段/当前值/旧值；日期与地点由插件内部复核，可在 Frontmatter 核对。已在文档 2/2 返工预算内作为非阻断接受，不重开返工。
2. **G7-CLOSE-DOC-1（历史状态，待 root 记录）**：`docs/release-checklist.md` 与 `docs/audit/issue-register.md` 仍显示设备待签、A17 BLOCKED，因为写于用户回传之前。这是历史文档状态，不是新的运行时阻断；root 在采纳本结论后应更新。本 Reviewer 未修改这些文件。

### 9.3 残余风险与限制

- 合成 Vault/桩证据不能证明真实 Obsidian 的 YAML 序列化顺序/引用、UI 行为、Sync 冲突或设备性能。
- `processFrontMatter` 可能重排 YAML；仅断言非目标键与正文保持不变。
- `requestUrl` 无法真正中止；超时请求可能继续占用队列槽位直至传输层结束。
- 预检与 `processFrontMatter` 回调之间存在小范围改名/替换窗口；以 TFile 身份与事务内校验缓解，非内核级原子。
- 城市缓存回滚无 UI；迁移抑制仅限当前会话。
- 历史 AQI 标准按日期选择、旧标准未修约策略仍属已记录的产品策略，待维护者最终确认。
- 实机证据为维护者自述，缺少设备/系统/Obsidian 版本、截图、日志与用户测量哈希；仅凭陈述无法独立把设备安装产物与 `5d459ef` 做取证级关联。
- 桌面仅覆盖 Linux；未测试 Windows/macOS 或未声明 OS 版本。
- Agent 未执行实时 Open-Meteo、Sync 或真实 Vault 测试，也未作此声称。

## 10. 发布建议

**READY_FOR_RELEASE**（工程候选）。

- 推荐对象：源码 `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`（tree `abee9256…`），审查提交 `4848192…`。
- 本建议仅表示原始 G7 发布门禁已满足，项目可停在 `READY_FOR_RELEASE`。
- **不构成发布授权**：未执行也未请求 Git tag、GitHub Release、push、merge 或社区提交；这些仍需维护者在到达 `READY_FOR_RELEASE` 后另行明确批准。

## 11. 供 root 采纳的事实摘要段落

以下两段可直接用于更新 `docs/release-checklist.md` / `docs/maintainer-decisions.md`（在采纳本 PASS 后）：

> 截至 2026-12-03，G7 全部本地技术门禁与三平台人工验收均已完成。独立技术审查在 5d459ef31a10af62d3ec6f19d3823dc2911dc17b 上确认 393 项 TypeScript 与 15 项工具测试在 Node 22 两种时区及 Node 26 下通过，另有 102 项 AQI、149 项合成 Vault 升级/取消/回滚/降级及 17 项反例检查通过；G6 实际远端 CI（run 47052895744）在该提交上成功，产物摘要与 main.js 哈希一致。维护者本人报告并确认：Linux 桌面 D0–D9、iOS M0–M7、Android M0–M7 均核验通过，各项功能无异常。

> 上述实机结论为维护者本人在自有设备上的直接陈述，记录于 docs/audit/evidence/g7/manual/user-return.json 与 desktop-confirmation.json，未提供设备型号、OS/Obsidian 版本、截图或用户自行测量的产物哈希；安装产物与 5d459ef 的对应关系依据会话中的构建/安装指引，未做设备侧哈希取证。桌面覆盖仅为 Linux，未声称 Windows/macOS 或未测试系统版本。项目因此可标记为 READY_FOR_RELEASE 候选；正式 Git tag、GitHub Release 与社区提交仍需维护者另行明确授权，本次未执行任何发布动作。

## 12. 审查边界

本 Reviewer 未修改任何 tracked 文件，未更新 STATE，未提交、push、merge、tag、publish，未执行返工或派发，未操作真实 Vault，未执行设备测试或实时 API。交付后停止。

## 附：交付物

- `/tmp/diary-g7-final-evidence/verdict.json`
- `/tmp/diary-g7-final-evidence/report.md`
