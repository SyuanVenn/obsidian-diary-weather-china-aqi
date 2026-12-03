# 发布检查清单（Obsidian 社区提交与产物可追溯）

> 发布更新：维护者已在 READY_FOR_RELEASE 后另行授权并完成 [0.1.0 正式 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.1.0)，源码标签对应 fa8e8e2，六附件发布后下载核验一致；[发布记录](audit/reports/release-0.1.0.md)。下方 READY_FOR_RELEASE 段为此前验收阶段记录。

> 当前状态：**READY_FOR_RELEASE**。G7 本地技术终审及 Linux D0–D9、iOS/Android M0–M7 维护者实测回传均已通过最终独立闭环。设备版本/截图/设备侧哈希未提供，不补造。流水线已停止，尚未正式发布；后续发布需单独授权。详情见 [最终交付报告](audit/reports/ready-for-release.md)。


本清单依据 Obsidian 官方发布与提交规范编写，并如实区分 **P6.1 已通过项目**、**P6.2 独立审查与集成已完成**、**`G6` 实际远端 CI 已通过** 以及 **Phase 7（独立终审与实机签字）待完成项**。

> [!IMPORTANT]
> 历史阶段记录（最终状态见上方）：当时尚未完成实机验收。P6.1 与 P6.2 已通过独立 QA 验收并集成（[verdict.json](audit/evidence/p6-1/metadata/qa/verdict.json)、[checks.json](audit/evidence/p6-1/integration/checks.json)）；`.github/workflows/ci.yml` 已在实际远端 CI（[run 47052895744](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744)，审查提交 `5d459ef`）成功运行，Node 22 下两种时区通过 393 项 TypeScript + 15 项工具测试、在线 `npm audit` 为 `0` 漏洞、六文件产物 `main.js` SHA-256 与审查基线一致，故 `G6` 远端 CI 门禁已闭环。`release-build.yml` 与 `actions/attest` 仍**未执行（`NOT_EXECUTED`）**，未生成也未声称 Sigstore 证明；G7 独立本地技术终审已通过（268 项独立检查通过），整体仍 BLOCKED：桌面/iOS/Android 实机签字缺失；本次只允许新建合成 Vault，不访问真实用户 Vault；Sync 与实时 API 验证未执行且未声称通过。

## 1. 官方一级规范来源（2026-12-02 / 2026-12-03 UTC 检索核实）

- [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)（HTTP 200，`2026-12-02T17:37:13Z`；`2026-12-03T03:47:56Z` 复核 HTTP 200）
- [Release your plugin with GitHub Actions](https://docs.obsidian.md/plugins/releasing/release-your-plugin-with-github-actions)（HTTP 200，`2026-12-02T17:37:14Z`；`2026-12-03T03:47:56Z` 复核 HTTP 200）
- [Plugin guidelines](https://docs.obsidian.md/plugins/releasing/plugin-guidelines)（HTTP 200，`2026-12-02T17:37:14Z`）
- [Submission requirements for plugins](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)（HTTP 200，`2026-12-02T17:38:28Z`）
- [Developer policies](https://docs.obsidian.md/community-directory/developer-policies)（HTTP 200，`2026-12-02T17:39:29Z`）
- [Manifest reference](https://docs.obsidian.md/Reference/Manifest)（HTTP 200，`2026-12-02T17:37:49Z`）
- [Versions reference](https://docs.obsidian.md/Reference/Versions)（HTTP 200，`2026-12-02T17:38:29Z`）
- 上游官方 GitHub Actions 仓库 Release 标签与 40 位 Commit SHA（`2026-12-03T03:47:56Z` 实测检索，见 [docs/ci.md](ci.md)）

## 2. 仓库根目录与元数据核对（当前实际值）

| 检查项 | 规范要求 | 当前仓库实际状态 | 结论 |
| --- | --- | --- | --- |
| `README.md` | 说明插件用途、用法；如实披露网络使用、外部服务、商业/账号限制与数据署名 | 已跟踪；已链接根目录 `LICENSE`、隐私、署名、CI 与构建可追溯文档，并反映 MIT / `SyuanVenn` 元数据 | **P6.1 已通过；P6.2 链接已同步** |
| `LICENSE` | 根目录必须包含 `LICENSE` 文件并明确源码许可 | 已在根目录创建 `LICENSE`（1,066 字节，SPDX 标准 MIT 全文，`Copyright (c) 2026 SyuanVenn`；SHA-256：`20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788`） | **P6.1 已通过（D-P6-1 已解决）** |
| `manifest.json` -> `id` | 仅小写字母与连字符，不以 `plugin` 结尾，不含 `obsidian` | `"diary-weather-china-aqi"` | 符合 |
| `manifest.json` -> `name` | 简短清晰，使用 Basic Latin，不含 `Obsidian` 或 `Plugin` | `"Diary Weather & China AQI"` | 符合 |
| `manifest.json` -> `author` | **必填**非空字符串 | `"SyuanVenn"`（未添加 `authorUrl` / `fundingUrl`） | **P6.1 已通过（D-P6-2 已解决）** |
| `manifest.json` -> `version` | `x.y.z` SemVer，且须与 GitHub Release Tag 完全一致 | `"0.1.0"` | **沿用现值**（无需新增门禁；仅未来升版时由维护者决定，见 D-P6-3） |
| `manifest.json` -> `minAppVersion` | 兼容的最低 Obsidian 版本 | `"1.5.0"` | **沿用现值**（无需新增门禁；仅未来变更时由维护者决定，见 D-P6-3） |
| `manifest.json` -> `description` | ≤ 250 字符、句点结尾、无 emoji/特殊符号 | `"Fill diary notes with daily weather and China AQI (HJ 633-2026 / HJ 633-2012) from Open-Meteo. No API key required."`（115 字符） | **P6.1 已通过** |
| `manifest.json` -> `isDesktopOnly` | 若使用 Node.js / Electron API 必须为 `true`；跨平台可为 `false` | `false`（源码与 `main.js` 仅 `require("obsidian")`，由 `scripts/verify-release.mjs` 强制校验；实机测试待完成） | 代码与产物符合；**桌面与移动端实机分别待签字**（D-P6-4） |
| `versions.json` | 映射 `pluginVersion -> minAppVersion` | `{"0.1.0": "1.5.0"}` | 与当前 `manifest.json` 一致（未改动；未来升版时随 D-P6-3 联动） |
| `package.json` | 与发布版本/作者/许可保持一致；无运行时 `dependencies` | `version: "0.1.0"`、`author: "SyuanVenn"`、`license: "MIT"`、`description` 与 `manifest.json` 同步、`dependencies` 无（仅 `devDependencies`；新增 `verify:release`/`build:release` 脚本） | **P6.1 已通过；P6.2 脚本已补充** |

## 3. 发布附件与构建可追溯性核对

Obsidian 从对应版本的 GitHub Release 下载二进制附件，并在提交审核时检查默认分支 `HEAD` 上的 `manifest.json`。

| 产物 / 检查项 | 规范要求 | 当前状态（P6.1 元数据应用后） | 后续补充责任 |
| --- | --- | --- | --- |
| `main.js` | 打包产物作为 Release 二进制附件（不入 Git，`.gitignore` 已忽略）；无无关运行时依赖 | 由 `npm run build` / `npm run build:release` 生成；`main.js` 内仅 `require("obsidian")`，无 Node 内置模块（367,137 字节）；SHA-256：`16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`（与 P6.1 基线一致） | 本地干净构建已复现；G6 远端 CI（run 47052895744）已复核同一 SHA-256 |
| `manifest.json` | 作为 Release 二进制附件并与仓库 `HEAD` 一致 | 314 字节，SHA-256：`32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df`（`author: "SyuanVenn"`、`0.1.0` / `1.5.0` / `isDesktopOnly: false`） | P6.1 已通过；纳入 `verify-release.mjs` 与 `build-release.mjs` 校验 |
| `styles.css` | 若插件使用样式则须随 Release 上传 | 已跟踪（2,507 字节，SHA-256：`7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1`），**发布时必须附带** | 已纳入 `build-release.mjs`、`SHA256SUMS.txt` 与 `release-build.yml` |
| 依赖与安全检查 | 锁定依赖、记录在线依赖扫描状态 | `package-lock.json`（lockfileVersion 3，21,365 字节，SHA-256：`381963374cc8a3de72f0f180b30778ab321eb344ef9fdde64a75dea6a239b8b6`）；`2026-12-03T04:18:46Z` 在线实测 `npm audit --omit=dev --json` 与 `npm audit --json` 均退出 `0`、`0` 个漏洞（见 [docs/ci.md](ci.md)）；G6 远端 CI 再次执行为 `0` 漏洞 | G6 远端 CI 已复测；后续由 CI 持续复测 |
| GitHub Actions 工作流与构建证明 | 最小权限 CI、锁定 40 位 Action SHA、`actions/attest` 为 `main.js`/`manifest.json`/`styles.css` 生成构建来源证明 | 已新增 [ci.yml](../.github/workflows/ci.yml)（`contents: read`，无 `pull_request_target`/secrets）与手动触发 [release-build.yml](../.github/workflows/release-build.yml)（含 `actions/attest`）；**`ci.yml` 已在实际远端 CI（run 47052895744）成功运行**；`release-build.yml` 与 `actions/attest` 仍为 `NOT_EXECUTED`，未声称 Sigstore 证明；本地 `provenance.json` 为非加密元数据 | **`ci.yml` 已通过；`release-build.yml`/attest 可选且未执行（未声称）** |

## 4. 分阶段验收与发布门禁

### 4.1 P6.1 元数据应用与独立验收（已完成）

- [x] **已获维护者批准并落地元数据（D-P6-1 / D-P6-2）**：维护者已书面批准 MIT 许可、`Copyright (c) 2026 SyuanVenn` 与公开作者 `SyuanVenn`（见 [docs/audit/evidence/p6-1/metadata/approval.md](audit/evidence/p6-1/metadata/approval.md)），并保持 `0.1.0` / `1.5.0` / `isDesktopOnly: false`（不添加 `authorUrl` / `fundingUrl`）；已写入根目录 [LICENSE](../LICENSE)，更新 `manifest.json`、`package.json`（含同步 `HJ 633-2026 / HJ 633-2012` 描述），保持 `versions.json` 与 `src/types.ts`（`PROVENANCE_WRITER_VERSION = "0.1.0"`）不变，并同步文档。
- [x] **P6.1 独立 QA 验收与安全集成**：已由独立 QA 复核通过（[verdict.json](audit/evidence/p6-1/metadata/qa/verdict.json)）并完成集成验证（[checks.json](audit/evidence/p6-1/integration/checks.json)），解锁 P6.2。

### 4.2 P6.2 与 G6 远端 CI（已完成）

- [x] **P6.2 独立审查与集成**：已准备并通过独立审查与集成 `.github/workflows/ci.yml`、`.github/workflows/release-build.yml`、`scripts/verify-release.mjs`、`scripts/build-release.mjs`、`test/release-tooling.test.mjs`、[docs/ci.md](ci.md) 与 [docs/release-provenance.md](release-provenance.md)；在线 `npm audit` 与本地干净目录构建通过（`main.js` SHA-256 与基线一致）。
- [x] **G6 远端 GitHub Actions CI 实际通过**：`ci.yml` 已在 [run 47052895744](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744) 成功运行（审查提交 `5d459ef`，PR 合并检出树 `abee9256` 与审查树一致；393 + 15 项测试在两种时区通过、审计 `0`、六文件产物摘要一致）。`release-build.yml` / `actions/attest` 属可选项且**未执行（`NOT_EXECUTED`）**，不作为已声明证明。

### 4.3 Phase 7 / G7 门禁（停止于 `READY_FOR_RELEASE`）

- [x] **Phase 7 本地技术终审通过**：A01–A17 由最终独立闭环判定通过；合成 Vault 升级/取消/回滚/降级与独立反例共 268 项检查通过，无新发现 P1；三平台实测由维护者回传确认，整体 G7 PASS，READY_FOR_RELEASE。
- [x] **实机平台与端到端签字**（Linux 桌面与 iOS/Android 清单由维护者直接回传通过；未提供版本/截图/设备侧哈希。不将私有真实 Vault 或 Sync 发明成新的必测门禁；Agent 未执行额外联网测试）：
  - [x] **Obsidian Desktop**（Windows / macOS / Linux 至少覆盖目标平台）实机加载、联网调用、缓存与 Frontmatter 读写验证签字（**桌面端测试对桌面发布始终强制，绝不可通过设置 `isDesktopOnly: true` 跳过或替代**）；
  - [x] **Obsidian iOS** 实机验证签字（除非维护者明确选择放弃移动端支持并将 `isDesktopOnly` 改为 `true`）；
  - [x] **Obsidian Android** 实机验证签字（除非维护者明确选择放弃移动端支持并将 `isDesktopOnly` 改为 `true`）。
- [x] **达到 `READY_FOR_RELEASE`**：G7 独立终审与对应平台签字均通过后，工程交付流水线停止于 `READY_FOR_RELEASE`。

### 4.4 Post-READY 最终发布执行（非 `READY_FOR_RELEASE` 前置阻塞）

- [x] **维护者明确批准后发布（Git tag 与 GitHub Release 已完成；社区目录提交不在本次授权范围，未执行）**：仅在达成 `READY_FOR_RELEASE` 后，再由维护者显式授权创建与 `manifest.json` `version` 完全一致的 Git tag（不带 `v` 前缀，当前为 `0.1.0`）与 GitHub Release（上传 `main.js`、`manifest.json`、`styles.css`），并提交至 [community.obsidian.md](https://community.obsidian.md)。发布可由维护者手动执行，也可由维护者在授权后交由明确授权的自动化流程执行；**未获维护者明确授权前，任何自动化工具或 Agent 均不得自动执行推送、打 Tag、创建 Release 或社区提交**。

实机验收步骤与未签字记录见 [实机验收手册](manual-validation-kit.md)、[签字模板](platform-signoff.json)；仅使用新建合成 Vault。恢复能力与限制见 [回滚手册](rollback-runbook.md)。
