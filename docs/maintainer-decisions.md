# 维护者待决策清单（P6.1 人工门禁）

本文档汇总发布与合规阶段**必须由项目维护者亲自拍板**的事项。本轮（P6.1）未擅自修改 `manifest.json`、`package.json`、`versions.json` 或创建 `LICENSE` 文件，也未根据本机环境或 Git 提交用户名猜测作者身份。普通可逆的文档完善工作已先行完成，仅以下结构性/法律/版本/实机签字项需维护者确认。

> [!WARNING]
> **现状提示**：`package.json` 中历史上存在 `"license": "MIT"`，但仓库根目录**没有 `LICENSE` 文件**，且审计记录中不存在维护者对该许可证的书面批准。历史元数据**不等于**维护者授权；在收到明确决定前，所有相关项均保持 **未决（OPEN）** 状态。

## 1. 待决策事项与现状冲突

| 编号 | 事项 | 当前仓库实际值 / 冲突 | 可选方案与影响 | 所需维护者精确输入 |
| --- | --- | --- | --- | --- |
| **D-P6-1** | **代码许可证**（A15，阻断发布） | 仓库根目录无 `LICENSE`；`package.json:18` 写有 `"MIT"`；Obsidian 提交目录强制要求 `LICENSE` 文件。 | **选项 A（MIT）**：与历史 `package.json` 一致，允许广泛复用，须补写标准 MIT 全文与版权声明；<br>**选项 B（Apache-2.0）**：提供明确专利授权条款；<br>**选项 C（GPL-3.0 / AGPL-3.0）**：强传染性开源许可；<br>**选项 D（其他/保留版权）**：若不开源需另核实 Obsidian 目录政策。<br>注：Open-Meteo API 数据受 CC BY 4.0 约束，服务端软件是 AGPLv3+，与插件客户端代码许可证属于不同层面。 | 1. 选定的 SPDX 许可证标识；<br>2. `LICENSE` 版权行中的**版权年份**与**版权持有人名称**。 |
| **D-P6-2** | **公开作者署名**（A15，阻断发布） | `manifest.json:7` 为 `"author": ""`；`package.json:17` 为 `"author": ""`；Obsidian `Manifest` 规范要求 `author` 为必填字符串。 | 填写真实公开署名（个人昵称/姓名或组织名），用于社区目录展示与包元数据；可选同时提供 `authorUrl` 或 `fundingUrl`（不接受捐赠时不得保留占位 `fundingUrl`）。 | 1. `manifest.json` 与 `package.json` 的 `author` 精确文本；<br>2. 可选 `authorUrl`；<br>3. 可选 `fundingUrl`（若无请明确留空/不添加）。 |
| **D-P6-3** | **发布版本号、最低版本与清单描述**（A15/A17，阻断发布） | `manifest.json`：`version: "0.1.0"`、`minAppVersion: "1.5.0"`、`description` 仍写 `HJ 633-2012`；`versions.json`：`{"0.1.0": "1.5.0"}`；`package.json`：`version: "0.1.0"`、`description` 仍写 `HJ 633-2012`。 | **版本号**：保持 `0.1.0` 作为首个试行版本，或升至 `1.0.0` 作为正式首发版本（Release Tag 必须与 `manifest.json` `version` 完全一致）；<br>**最低版本**：维持 `1.5.0`（需确认是否覆盖目标用户环境）或调整为已实测的最低 Obsidian 版本；<br>**描述文本**：建议同步更新为反映支持 `HJ 633-2026 / HJ 633-2012` 且 ≤250 字符、句点结尾的英文描述。 | 1. 确认目标 `version`（`x.y.z`）；<br>2. 确认 `minAppVersion`；<br>3. 是否批准同步更新 `manifest.json` 与 `package.json` 的 `description`。 |
| **D-P6-4** | **Open-Meteo 条款定位与付费账户边界**（A15，产品策略） | 插件仅调用 Open-Meteo 免费公开端点（无需 API Key），官方条款规定免费 API 仅限非商业用途；插件当前无付费 `apikey` 或自托管 URL 设置项。 | **选项 A（当前版本维持非商业/个人工具定位，仅完善文档披露）**：明确告知用户免费接口仅限非商业使用及速率限制；<br>**选项 B（未来支持商业/自托管端点）**：另立开发任务增加 `customer-api.open-meteo.com` + `apikey` 或自定义基础 URL。 | 确认当前版本是否采用**选项 A**（不在当前发布中引入商业化/账号体系）。 |
| **D-P6-5** | **实机设备验证与最终发布授权**（A17 / Phase 7，阻断对应平台发布） | 目前仅完成离线合成测试，`manifest.json` `isDesktopOnly: false`，但桌面端、iOS、Android 均无实机签名。 | 完成桌面端 + iOS + Android 实机测试后保留 `isDesktopOnly: false`；若仅实测桌面端而暂不承诺移动端，须将 `isDesktopOnly` 改为 `true` 并同步文档声明。 | 1. 各平台实机测试结果与签字；<br>2. 最终打 Tag、发布 GitHub Release 与提交 Obsidian 社区目录的明确授权。 |

## 2. 收到维护者决定后的安全落地步骤

维护者给出上述精确输入并授权后，可在后续任务（或独立收尾提交）中按以下顺序安全落地，不会破坏已有业务逻辑：

1. **写入根目录 `LICENSE`**：按 D-P6-1 选定许可证原文与版权持有人创建 `/LICENSE`。
2. **更新清单与包元数据**：
   - 更新 `manifest.json` 中的 `author`、`version`、`minAppVersion`（以及获批后的 `description`、`authorUrl` / `fundingUrl`、`isDesktopOnly`）；
   - 更新 `package.json` 中的 `author`、`version`、`license`（以及获批后的 `description`）；
   - 更新 `versions.json` 使新增或变更的 `version -> minAppVersion` 映射与 `manifest.json` 保持一致。
3. **同步文档许可声明**：更新 [README.md](../README.md) 的「许可」章节，使其指向根目录 `LICENSE` 并与 `package.json` 一致；依据 D-P6-4 确认 [docs/attribution.md](attribution.md) 与 [README.md](../README.md) 中的非商业说明。
4. **重新执行全套校验**：
   ```bash
   npm ci --offline
   npm run typecheck
   npm test
   npm run build
   ```
   核对源码零非授权变更、记录新的 `main.js` SHA-256 与构建元数据（P6.2 CI 与干净构建阶段统一落盘）。
5. **进入 Phase 7 与发布**：完成实机签字与独立终审后，由维护者本人或经明确授权执行 `git tag`、GitHub Release 上传 `main.js` / `manifest.json` / `styles.css` 并提交 Obsidian 社区目录。
