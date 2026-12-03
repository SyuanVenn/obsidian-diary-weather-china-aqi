# 维护者决策与门禁记录（Phase 6 / Phase 7）

> 发布更新：维护者已在 READY_FOR_RELEASE 后另行授权并完成 [0.1.0 正式 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.1.0)，源码标签对应 fa8e8e2，六附件发布后下载核验一致；[发布记录](audit/reports/release-0.1.0.md)。下方 READY_FOR_RELEASE 段为此前验收阶段记录。

> 当前状态：**READY_FOR_RELEASE**。G7 本地技术终审及 Linux D0–D9、iOS/Android M0–M7 维护者实测回传均已通过最终独立闭环。设备版本/截图/设备侧哈希未提供，不补造。流水线已停止，尚未正式发布；后续发布需单独授权。详情见 [最终交付报告](audit/reports/ready-for-release.md)。


本文档记录发布与合规阶段需要由项目维护者拍板的决策事项、已获批准并落地的决定，以及后续仍待决的平台签字与发布授权门禁。

> [!NOTE]
> **已解决事项与历史门禁说明**：此前 P6.1 文档基线阶段因当时尚未创建根目录 `LICENSE` 文件、且 `manifest.json` / `package.json` 的 `author` 尚未填写，故按治理门禁将 `package.json` 历史 `"license": "MIT"` 暂记为未确认授权的待决状态（这是项目治理门禁约束，而非对历史元数据法律效力的裁定）。维护者现已书面批准 `许可证：MIT；版权：2026 SyuanVenn；公开作者：SyuanVenn`（见 [docs/audit/evidence/p6-1/metadata/approval.md](audit/evidence/p6-1/metadata/approval.md)），并已按批准创建根目录 [LICENSE](../LICENSE)、更新 `manifest.json` 与 `package.json`（保持 `0.1.0` / `1.5.0` / `isDesktopOnly: false` 不变，不添加 `authorUrl` / `fundingUrl`）。

## 1. 维护者决策台账（按门禁阶段区分）

| 编号 | 事项与门禁阶段 | 当前仓库实际状态 | 状态 | 说明与后续影响 |
| --- | --- | --- | --- | --- |
| **D-P6-1** | **代码许可证**（A15，P6.1 人工门禁） | 根目录已创建 [LICENSE](../LICENSE)（SPDX 标准 MIT 全文，`Copyright (c) 2026 SyuanVenn`）；`package.json` 保留 `"license": "MIT"`。 | **已批准、落地并通过独立 QA 与集成** | 批准记录见 [approval.md](audit/evidence/p6-1/metadata/approval.md)。Open-Meteo API 数据仍受 CC BY 4.0 与非商业条款约束，服务端软件仍受 AGPLv3+ 约束，详见 [docs/attribution.md](attribution.md)。 |
| **D-P6-2** | **公开作者署名**（A15，P6.1 人工门禁） | `manifest.json` 与 `package.json` 的 `author` 均已更新为 `"SyuanVenn"`；按批准未添加 `authorUrl` 或 `fundingUrl`。 | **已批准、落地并通过独立 QA 与集成** | 批准记录见 [approval.md](audit/evidence/p6-1/metadata/approval.md)。 |
| **D-P6-3** | **发布版本号与最低 Obsidian 版本**（A15/A17，仅未来升版时决策） | `manifest.json`：`version: "0.1.0"`、`minAppVersion: "1.5.0"`；`versions.json`：`{"0.1.0": "1.5.0"}`；`package.json`：`version: "0.1.0"`；`src/types.ts`：`PROVENANCE_WRITER_VERSION = "0.1.0"`。 | **沿用现值（无需新增审批门禁）；未来升版时待决** | 保持现有 `0.1.0` / `1.5.0` 不变，无需发明新的审批门禁；仅当维护者未来决定变更版本号或最低版本时才需显式指定目标 `version`（须与 Release Tag 完全一致）及 `minAppVersion`，并同步核查 `versions.json` 与 `src/types.ts` 中的 `PROVENANCE_WRITER_VERSION`。 |
| **D-P6-4** | **实机设备验证与平台支持范围**（A17 / Phase 7 G7，阻塞对应平台发布） | Linux D0–D9、iOS/Android M0–M7 已由维护者直接回传通过，并经最终独立闭环；`manifest.json` 保持 `isDesktopOnly: false`，设备版本/截图/设备侧哈希未提供。 | **已完成（PASS_USER_REPORTED，最终独立闭环 PASS）** | **桌面端实机测试始终为桌面发布的必选项，绝不可通过设置 `isDesktopOnly: true` 来替代桌面实测。** 完成桌面端 + iOS + Android 实机签字后可保留 `isDesktopOnly: false` 跨平台发布；仅当维护者明确决定放弃移动端支持与实测时，才改为 `isDesktopOnly: true` 并同步文档声明。 |
| **D-P6-5** | **Post-READY 最终发布授权**（G7 达成 `READY_FOR_RELEASE` 之后，**非**准备 `READY_FOR_RELEASE` 的前置阻塞） | 自动化审计与交付流水线在 G7 通过后停止于 `READY_FOR_RELEASE`；未获维护者明确授权前，任何自动化工具不得擅自推送、打 Tag、创建 GitHub Release 或提交社区目录。 | **已明确授权并完成 Git tag/GitHub Release；社区提交未授权** | 在 G7 `READY_FOR_RELEASE` 达成后，由维护者手动执行或显式授权自动化工作流创建 Git Tag、发布 GitHub Release 与提交 `community.obsidian.md`。 |

## 2. 常规事实性清理与披露记录

以下事项属于客观事实核对或常规元数据清理，**不作为**人工政策门禁：

1. **`manifest.json` 与 `package.json` 的 `description` 同步（已落地并通过独立 QA 与集成）**：已将两者描述中的旧标准字样 `HJ 633-2012` 同步更新为如实反映当前已实现双标准的 `"Fill diary notes with daily weather and China AQI (HJ 633-2026 / HJ 633-2012) from Open-Meteo. No API key required."`（115 字符，≤ 250 字符，英文句点结尾）。
2. **Open-Meteo 免费非商业条款披露（已落地）**：当前源码仅调用 Open-Meteo 免费公开端点且无付费 `apikey` 或自托管端点配置。在 [README.md](../README.md) 与 [docs/attribution.md](attribution.md) 中如实披露该现有实现与上游非商业使用限制属于客观事实说明，不构成新产品商业化策略选择；仅当未来计划引入商业订阅支持或自托管设置时才需另行立项决策。

## 3. 已完成与后续门禁推进顺序

1. **已完成（元数据已通过独立 QA 与集成）**：
   - 创建根目录 [LICENSE](../LICENSE)（SPDX 标准 MIT 全文，`Copyright (c) 2026 SyuanVenn`）；
   - 更新 `manifest.json`（`author: "SyuanVenn"`、同步 `description`、保持 `0.1.0` / `1.5.0` / `isDesktopOnly: false`）与 `package.json`（`author: "SyuanVenn"`、保持 `"license": "MIT"`、同步 `description`）；
   - 保持 `versions.json`（`{"0.1.0": "1.5.0"}`）与 `src/types.ts`（`PROVENANCE_WRITER_VERSION = "0.1.0"`）不变；
   - 同步更新 [README.md](../README.md)、[docs/attribution.md](attribution.md) 与 [docs/release-checklist.md](release-checklist.md)。
2. **P6.1 独立验收与安全集成（已完成）**：独立 QA 已复核上述元数据与文档变更并执行全套离线校验（`npm ci`、`npm run typecheck`、`npm test`、`npm run build`），经 Root 安全集成后 P6.1 已标记为 `PASS` 并解锁 P6.2。
3. **完成 P6.2 / G6 与 Phase 7 / G7（停在 `READY_FOR_RELEASE`）**：P6.2 与 G6 已完成——`ci.yml` 已在远端实际运行通过（[run 47052895744](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744)，审查提交 `5d459ef`；在线 `npm audit` 为 `0` 漏洞；六文件产物可追溯）；`release-build.yml` / `actions/attest` 为可选且**未执行（`NOT_EXECUTED`）**，未声称构建来源证明。G7 本地独立技术终审已通过（268 项独立检查，无新 P1）；D-P6-4 的 Linux D0–D9、iOS/Android M0–M7 维护者实测回传已获最终独立审查接受，G7 整体 PASS，流水线已停止于 `READY_FOR_RELEASE`；未提供的设备版本/截图/设备侧哈希不补造。
4. **Post-READY 发布执行（待 D-P6-5 授权）**：在达成 `READY_FOR_RELEASE` 并获得维护者对 D-P6-5 的明确授权后，由维护者手动或通过明确授权的自动化流程执行 `git tag`、GitHub Release（上传 `main.js`、`manifest.json`、`styles.css`）并提交至 Obsidian 社区目录。
