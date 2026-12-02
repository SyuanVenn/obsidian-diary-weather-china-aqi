# 维护者待决策清单（P6.1 人工门禁）

本文档汇总发布与合规阶段**必须由项目维护者亲自拍板**的真实待决事项。本轮（P6.1）未擅自修改 `manifest.json`、`package.json`、`versions.json` 或创建 `LICENSE` 文件，也未根据本机环境或 Git 提交用户名猜测作者身份。普通可逆的文档完善与事实澄清工作已先行完成，仅以下必需人工门禁项等待维护者输入。

> [!WARNING]
> **现状提示**：`package.json` 中历史上存在 `"license": "MIT"`，但仓库根目录**没有 `LICENSE` 文件**，且审计记录中不存在维护者对该许可证的书面批准。按本项目操作治理门禁要求，在收到维护者书面选定并补齐根目录 `LICENSE` 前，不将该历史元数据视作维护者已确认的发布授权（这是项目治理门禁约束，而非对版权或历史元数据法律效力的裁定）。在收到明确决定前，所有相关项均保持 **未决（OPEN）** 状态。

## 1. 必需人工决策事项（按门禁阶段区分）

| 编号 | 事项与门禁阶段 | 当前仓库实际值 / 冲突 | 可选方案与影响 | 所需维护者精确输入 |
| --- | --- | --- | --- | --- |
| **D-P6-1** | **代码许可证**（A15，阻塞 P6.1 正式收口与发布） | 仓库根目录无 `LICENSE`；`package.json:18` 写有 `"MIT"`；Obsidian 提交目录强制要求 `LICENSE` 文件。 | **选项 A（MIT）**：与历史 `package.json` 一致，允许广泛复用，须补写标准 MIT 全文与版权声明；<br>**选项 B（Apache-2.0）**：提供明确专利授权条款；<br>**选项 C（GPL-3.0 / AGPL-3.0）**：著佐权（Copyleft / 互惠型）开源许可，要求衍生作品按相同许可提供源码（其中 AGPL-3.0 第 13 条还涵盖经由计算机网络向用户提供修改版远程交互服务时的对应源码提供义务）；<br>**选项 D（其他/保留版权）**：若不开源需另核实 Obsidian 目录政策。<br>注：Open-Meteo API 数据受 CC BY 4.0 约束，服务端软件受 AGPLv3+ 约束，与本插件客户端代码许可证属于不同层面。 | 1. 选定的 SPDX 许可证标识；<br>2. `LICENSE` 版权行中的**版权年份**与**版权持有人名称**。 |
| **D-P6-2** | **公开作者署名**（A15，阻塞 P6.1 正式收口与发布） | `manifest.json:7` 为 `"author": ""`；`package.json:17` 为 `"author": ""`；Obsidian `Manifest` 规范要求 `author` 为必填字符串。 | 填写真实公开署名（个人昵称/姓名或组织名），用于社区目录展示与包元数据；可选同时提供 `authorUrl` 或 `fundingUrl`（不接受捐赠时不得保留占位 `fundingUrl`）。 | 1. `manifest.json` 与 `package.json` 的 `author` 精确文本；<br>2. 可选 `authorUrl`；<br>3. 可选 `fundingUrl`（若无请明确留空/不添加）。 |
| **D-P6-3** | **发布版本号与最低 Obsidian 版本**（A15/A17，发布前确认） | `manifest.json`：`version: "0.1.0"`、`minAppVersion: "1.5.0"`；`versions.json`：`{"0.1.0": "1.5.0"}`；`package.json`：`version: "0.1.0"`；`src/types.ts`：`PROVENANCE_WRITER_VERSION = "0.1.0"`。 | 保留现有 `0.1.0` / `1.5.0` **不需要**发明新的产品政策；仅需维护者在发布前确认沿用 `0.1.0` / `1.5.0`，或显式指定升版后的目标 `version`（如 `1.0.0`，须与 Release Tag 完全一致）及 `minAppVersion`。实际变更版本号须由维护者决定；若版本号高于 `0.1.0`，须同步核查 `versions.json` 与 `src/types.ts` 中的 `PROVENANCE_WRITER_VERSION`。 | 确认沿用 `0.1.0` / `1.5.0`，或指定目标 `version`（`x.y.z`）与 `minAppVersion`。 |
| **D-P6-4** | **实机设备验证与平台支持范围**（A17 / Phase 7 G7，阻塞对应平台发布） | 目前仅完成离线合成测试，`manifest.json` `isDesktopOnly: false`，但桌面端、iOS、Android 均无实机签字。 | **桌面端实机测试始终为桌面发布的必选项，绝不可通过设置 `isDesktopOnly: true` 来替代桌面实测。** 完成桌面端 + iOS + Android 实机签字后可保留 `isDesktopOnly: false` 跨平台发布；仅当维护者明确决定放弃移动端支持与实测时，才改为 `isDesktopOnly: true` 并同步文档声明。 | 1. 桌面端实机测试签字；<br>2. iOS / Android 实机测试签字，或明确决定改为 `isDesktopOnly: true`。 |
| **D-P6-5** | **Post-READY 最终发布授权**（G7 达成 `READY_FOR_RELEASE` 之后，**非**准备 `READY_FOR_RELEASE` 的前置阻塞） | 自动化审计与交付流水线在 G7 通过后停止于 `READY_FOR_RELEASE`；未获维护者明确授权前，任何自动化工具不得擅自推送、打 Tag、创建 GitHub Release 或提交社区目录。 | 达到 `READY_FOR_RELEASE` 后，维护者可选择手动完成打 Tag、创建 GitHub Release 与社区提交，也可显式授权自动化工作流/工具执行上述发布步骤。 | 在 G7 `READY_FOR_RELEASE` 达成后，给出创建 Git Tag、发布 GitHub Release 与提交 `community.obsidian.md` 的明确授权（手动或经授权的自动化方式）。 |

## 2. 无需额外政策拍板的常规事实性清理与披露

以下事项属于客观事实核对或常规元数据清理，**不作为**人工政策门禁，也不需要维护者单独决策：

1. **`manifest.json` 与 `package.json` 的 `description` 同步**：将描述中的旧标准字样 `HJ 633-2012` 更新为如实反映当前已实现双标准的 `HJ 633-2026 / HJ 633-2012`（保持 ≤ 250 字符、英文句点结尾）属于常规事实性元数据清理。本轮 P6.1 未修改是因为 P6.1 改动路径白名单排除了上述 JSON 文件；待后续应用 D-P6-1~D-P6-3 的元数据落地阶段一并同步即可。
2. **Open-Meteo 免费非商业条款披露**：当前源码仅调用 Open-Meteo 免费公开端点且无付费 `apikey` 或自托管端点配置。在 [README.md](../README.md) 与 [docs/attribution.md](attribution.md) 中如实披露该现有实现与上游非商业使用限制属于客观事实说明，不构成新产品商业化策略选择；仅当未来计划引入商业订阅支持或自托管设置时才需另行立项决策。

## 3. 收到维护者决定后的安全落地步骤

维护者给出 D-P6-1~D-P6-3 精确输入并授权后，可在后续元数据落地提交中按以下顺序安全推进，不会破坏已有业务逻辑：

1. **写入根目录 `LICENSE`**：按 D-P6-1 选定许可证原文、版权年份与版权持有人创建 `/LICENSE`。
2. **更新清单与包元数据**：
   - 更新 `manifest.json` 中的 `author`、`version`、`minAppVersion`（以及可选的 `authorUrl` / `fundingUrl`、若 D-P6-4 决定放弃移动端则更新 `isDesktopOnly`），并同步常规事实性 `description`；
   - 更新 `package.json` 中的 `author`、`version`、`license` 及同步常规事实性 `description`；
   - 更新 `versions.json` 使 `version -> minAppVersion` 映射与 `manifest.json` 保持一致；若版本号变更为高于 `0.1.0`，同步核查 `src/types.ts` 中的 `PROVENANCE_WRITER_VERSION`（当前保持 `"0.1.0"` 不变）。
3. **同步文档许可声明**：更新 [README.md](../README.md) 的「许可」章节，使其指向根目录 `LICENSE` 并与实际选定许可一致。
4. **重新执行全套校验**：
   ```bash
   npm ci --offline
   npm run typecheck
   npm test
   npm run build
   ```
   核对源码边界、记录新的 `main.js` SHA-256 与构建元数据。
5. **完成 P6.2 / G6 与 Phase 7 / G7（停在 `READY_FOR_RELEASE`）**：建立并在远端通过最小权限 GitHub Actions CI（含在线 `npm audit` 与构建来源证明），随后完成 Phase 7 独立终审（A01–A17 台账闭环、合成 Vault 升级/取消/回滚/降级演练及 D-P6-4 实机签字），流水线在 G7 通过后停止于 `READY_FOR_RELEASE`。
6. **Post-READY 发布执行**：在达成 `READY_FOR_RELEASE` 并获得维护者对 D-P6-5 的明确授权后，由维护者手动或通过明确授权的自动化流程执行 `git tag`、GitHub Release（上传 `main.js`、`manifest.json`、`styles.css`）并提交至 Obsidian 社区目录。
