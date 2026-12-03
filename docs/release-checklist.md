# 发布检查清单（Obsidian 社区提交与产物可追溯）

本清单依据 Obsidian 官方发布与提交规范编写，并如实区分 **P6.1 当前已核实与已应用项目**、**待独立验收门禁**、**P6.2（CI 与干净构建追溯）待完成项** 以及 **Phase 7（独立终审与实机签字）待完成项**。

> [!IMPORTANT]
> 当前状态：**不可发布**。P6.1 已按维护者书面批准（[approval.md](audit/evidence/p6-1/metadata/approval.md)）落地根目录 `LICENSE`（MIT，`Copyright (c) 2026 SyuanVenn`）、`manifest.json` / `package.json` 的公开作者 `SyuanVenn` 与双标准 `description` 同步，并保留 `0.1.0` / `1.5.0` / `isDesktopOnly: false`；但本轮元数据应用**尚待 P6.1 独立 QA 验收与集成**，尚未建立 CI 工作流（P6.2 / G6），尚未执行 Phase 7 终审与桌面/移动端实机测试（G7）。

## 1. 官方一级规范来源（2026-12-02 UTC 检索核实）

- [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin)（HTTP 200，`2026-12-02T17:37:13Z`）
- [Release your plugin with GitHub Actions](https://docs.obsidian.md/plugins/releasing/release-your-plugin-with-github-actions)（HTTP 200，`2026-12-02T17:37:14Z`）
- [Plugin guidelines](https://docs.obsidian.md/plugins/releasing/plugin-guidelines)（HTTP 200，`2026-12-02T17:37:14Z`）
- [Submission requirements for plugins](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins)（HTTP 200，`2026-12-02T17:38:28Z`）
- [Developer policies](https://docs.obsidian.md/community-directory/developer-policies)（HTTP 200，`2026-12-02T17:39:29Z`）
- [Manifest reference](https://docs.obsidian.md/Reference/Manifest)（HTTP 200，`2026-12-02T17:37:49Z`）
- [Versions reference](https://docs.obsidian.md/Reference/Versions)（HTTP 200，`2026-12-02T17:38:29Z`）

## 2. 仓库根目录与元数据核对（当前实际值）

| 检查项 | 规范要求 | 当前仓库实际状态 | 结论 |
| --- | --- | --- | --- |
| `README.md` | 说明插件用途、用法；如实披露网络使用、外部服务、商业/账号限制与数据署名 | 已跟踪；已链接根目录 `LICENSE`、隐私与署名文档，并反映 MIT / `SyuanVenn` 元数据 | 元数据已同步（待独立 QA 验收） |
| `LICENSE` | 根目录必须包含 `LICENSE` 文件并明确源码许可 | 已在根目录创建 `LICENSE`（SPDX 标准 MIT 全文，`Copyright (c) 2026 SyuanVenn`），对应维护者批准记录（[approval.md](audit/evidence/p6-1/metadata/approval.md)） | **已应用（D-P6-1 已解决，待独立 QA 验收）** |
| `manifest.json` -> `id` | 仅小写字母与连字符，不以 `plugin` 结尾，不含 `obsidian` | `"diary-weather-china-aqi"` | 符合 |
| `manifest.json` -> `name` | 简短清晰，使用 Basic Latin，不含 `Obsidian` 或 `Plugin` | `"Diary Weather & China AQI"` | 符合 |
| `manifest.json` -> `author` | **必填**非空字符串 | `"SyuanVenn"`（未添加 `authorUrl` / `fundingUrl`） | **已应用（D-P6-2 已解决，待独立 QA 验收）** |
| `manifest.json` -> `version` | `x.y.z` SemVer，且须与 GitHub Release Tag 完全一致 | `"0.1.0"` | **沿用现值**（无需新增门禁；仅未来升版时由维护者决定，见 D-P6-3） |
| `manifest.json` -> `minAppVersion` | 兼容的最低 Obsidian 版本 | `"1.5.0"` | **沿用现值**（无需新增门禁；仅未来变更时由维护者决定，见 D-P6-3） |
| `manifest.json` -> `description` | ≤ 250 字符、句点结尾、无 emoji/特殊符号 | `"Fill diary notes with daily weather and China AQI (HJ 633-2026 / HJ 633-2012) from Open-Meteo. No API key required."`（115 字符） | **已同步（待独立 QA 验收）** |
| `manifest.json` -> `isDesktopOnly` | 若使用 Node.js / Electron API 必须为 `true`；跨平台可为 `false` | `false`（源码与产物无 Node API；实机测试待完成） | 代码符合；**桌面与移动端实机分别待签字**（D-P6-4） |
| `versions.json` | 映射 `pluginVersion -> minAppVersion` | `{"0.1.0": "1.5.0"}` | 与当前 `manifest.json` 一致（未改动；未来升版时随 D-P6-3 联动） |
| `package.json` | 与发布版本/作者/许可保持一致；无运行时 `dependencies` | `version: "0.1.0"`、`author: "SyuanVenn"`、`license: "MIT"`、`description` 与 `manifest.json` 同步、`dependencies` 无（仅 `devDependencies`） | **已同步（待独立 QA 验收）** |

## 3. 发布附件与构建可追溯性核对

Obsidian 从对应版本的 GitHub Release 下载二进制附件，并在提交审核时检查默认分支 `HEAD` 上的 `manifest.json`。

| 产物 / 检查项 | 规范要求 | 当前状态（P6.1 元数据应用后） | 后续补充责任 |
| --- | --- | --- | --- |
| `main.js` | 打包产物作为 Release 二进制附件（不入 Git，`.gitignore` 已忽略）；无无关运行时依赖 | 由 `npm run build` 生成（`esbuild.config.mjs`）；`main.js` 内仅 `require("obsidian")`，无 Node 内置模块；当前 SHA-256：`16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | **P6.2** 在干净目录与 CI 中重新记录最终源码 SHA、Node/npm/锁文件版本与最终产物 SHA-256 |
| `manifest.json` | 作为 Release 二进制附件并与仓库 `HEAD` 一致 | 已更新 `author: "SyuanVenn"` 与双标准 `description`，保留 `0.1.0` / `1.5.0` / `isDesktopOnly: false` | 待 P6.1 独立 QA 验收并纳入 P6.2 校验 |
| `styles.css` | 若插件使用样式则须随 Release 上传 | 已跟踪（2,507 字节，定义设置页、城市搜索与批量弹窗样式），**发布时必须附带** | **P6.2** 纳入附件列表与校验和 |
| 依赖与安全检查 | 锁定依赖、记录依赖扫描状态 | `package-lock.json`（lockfileVersion 3）依赖条目/解析/完整性未变更；离线 `npm ci` 报告 0 vulnerabilities（含 esbuild `allowScripts` 警告） | **P6.2** 运行在线/CI `npm audit` 并记录实际结果与 CI 工作流 |
| GitHub Actions 构建证明（Attestation） | 官方发布指南建议使用 `actions/attest` 为 `main.js`/`manifest.json`/`styles.css` 生成构建来源证明 | 仓库尚无 `.github/workflows/` | **P6.2** 建立 CI（最小权限、锁定 Action SHA）与独立发布工作流 |

## 4. 分阶段验收与发布门禁

### 4.1 当前 P6.1 元数据应用与独立验收门禁

- [x] **已获维护者批准并落地元数据（D-P6-1 / D-P6-2）**：维护者已书面批准 MIT 许可、`Copyright (c) 2026 SyuanVenn` 与公开作者 `SyuanVenn`（见 [docs/audit/evidence/p6-1/metadata/approval.md](audit/evidence/p6-1/metadata/approval.md)），并保持 `0.1.0` / `1.5.0` / `isDesktopOnly: false`（不添加 `authorUrl` / `fundingUrl`）；已写入根目录 [LICENSE](../LICENSE)，更新 `manifest.json`、`package.json`（含同步 `HJ 633-2026 / HJ 633-2012` 描述），保持 `versions.json` 与 `src/types.ts`（`PROVENANCE_WRITER_VERSION = "0.1.0"`）不变，并同步文档。
- [ ] **P6.1 独立 QA 验收与安全集成**：由独立 QA 复核本轮元数据与文档变更并执行全套离线校验，由 Root 安全集成后方可将 P6.1 置为 `PASS` 并解锁 P6.2（本清单不自行宣称任务 `PASS`）。

### 4.2 后续 P6.2 与 G6 门禁（CI 与干净构建追溯）

- [ ] **P6.2 / G6 完成**：建立 GitHub Actions CI 工作流（最小权限 `contents: read`、锁定第三方 Action SHA、隔离不可信 PR secrets，独立发布工作流不混入默认 CI）并在远端真实运行通过；执行在线 `npm audit` 并记录实际结果；在干净目录记录最终源码 SHA、Node/npm/`package-lock.json` 版本、发布附件 SHA-256 及构建来源证明（attestation）。

### 4.3 Phase 7 / G7 门禁（停止于 `READY_FOR_RELEASE`）

- [ ] **Phase 7 独立终审通过**：完成 A01–A17 逐项台账闭环、合成 Vault 升级/取消/回滚/降级演练，无未解决 P1 问题。
- [ ] **实机平台签字**（未完成前不得宣称对应平台已通过实机验证）：
  - [ ] **Obsidian Desktop**（Windows / macOS / Linux 至少覆盖目标平台）实机加载、联网调用、缓存与 Frontmatter 读写验证签字（**桌面端测试对桌面发布始终强制，绝不可通过设置 `isDesktopOnly: true` 跳过或替代**）；
  - [ ] **Obsidian iOS** 实机验证签字（除非维护者明确选择放弃移动端支持并将 `isDesktopOnly` 改为 `true`）；
  - [ ] **Obsidian Android** 实机验证签字（除非维护者明确选择放弃移动端支持并将 `isDesktopOnly` 改为 `true`）。
- [ ] **达到 `READY_FOR_RELEASE`**：G7 独立终审与对应平台签字均通过后，工程交付流水线停止于 `READY_FOR_RELEASE`。

### 4.4 Post-READY 最终发布执行（非 `READY_FOR_RELEASE` 前置阻塞）

- [ ] **维护者明确批准后发布**：仅在达成 `READY_FOR_RELEASE` 后，再由维护者显式授权创建与 `manifest.json` `version` 完全一致的 Git tag 与 GitHub Release（上传 `main.js`、`manifest.json`、`styles.css`），并提交至 [community.obsidian.md](https://community.obsidian.md)。发布可由维护者手动执行，也可由维护者在授权后交由明确授权的自动化流程执行；**未获维护者明确授权前，任何自动化工具或 Agent 均不得自动执行推送、打 Tag、创建 Release 或社区提交**。
