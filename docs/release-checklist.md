# 发布检查清单（Obsidian 社区提交与产物可追溯）

本清单依据 Obsidian 官方发布与提交规范编写，并如实区分 **P6.1 当前已核实项目**、**维护者待决门禁**、**P6.2（CI 与干净构建追溯）待完成项** 以及 **Phase 7（独立终审与实机签字）待完成项**。

> [!IMPORTANT]
> 当前状态：**不可发布**。P6.1 仅完成文档与清单准备，未修改任何源码或发布元数据，未建立 CI 工作流，未执行实机测试，且许可证、作者署名与版本决定尚未获维护者书面批准。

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
| `README.md` | 说明插件用途、用法；如实披露网络使用、外部服务、商业/账号限制与数据署名 | 已跟踪；本次 P6.1 同步修正并链接隐私与署名文档 | 就绪（待终审） |
| `LICENSE` | 根目录必须包含 `LICENSE` 文件并明确源码许可 | **缺失**（`package.json` 历史写有 `"MIT"`，但无授权决定也无 `LICENSE` 文件） | **待维护者决策**（D-P6-1） |
| `manifest.json` -> `id` | 仅小写字母与连字符，不以 `plugin` 结尾，不含 `obsidian` | `"diary-weather-china-aqi"` | 符合 |
| `manifest.json` -> `name` | 简短清晰，使用 Basic Latin，不含 `Obsidian` 或 `Plugin` | `"Diary Weather & China AQI"` | 符合 |
| `manifest.json` -> `author` | **必填**非空字符串 | `""`（空字符串） | **阻断 — 待维护者提供**（D-P6-2） |
| `manifest.json` -> `version` | `x.y.z` SemVer，且须与 GitHub Release Tag 完全一致 | `"0.1.0"` | **待维护者确认**（D-P6-3） |
| `manifest.json` -> `minAppVersion` | 兼容的最低 Obsidian 版本 | `"1.5.0"` | **待维护者确认**（D-P6-3） |
| `manifest.json` -> `description` | ≤ 250 字符、句点结尾、无 emoji/特殊符号 | `"Fill diary notes with daily weather and China AQI (HJ 633-2012) from Open-Meteo. No API key required."`（101 字符，但仍写 `HJ 633-2012`） | **建议待维护者确认同步描述**（D-P6-3） |
| `manifest.json` -> `isDesktopOnly` | 若使用 Node.js / Electron API 必须为 `true`；跨平台可为 `false` | `false`（源码与产物无 Node API；实机测试待完成） | 代码符合；**实机待签字** |
| `versions.json` | 映射 `pluginVersion -> minAppVersion` | `{"0.1.0": "1.5.0"}` | 与当前 `manifest.json` 一致；随 D-P6-3 联动 |
| `package.json` | 与发布版本/作者/许可保持一致；无运行时 `dependencies` | `version: "0.1.0"`、`author: ""`、`license: "MIT"`、`dependencies` 无（仅 `devDependencies`） | 运行时零依赖符合；作者/许可/描述待 D-P6-1~3 同步 |

## 3. 发布附件与构建可追溯性核对

Obsidian 从对应版本的 GitHub Release 下载二进制附件，并在提交审核时检查默认分支 `HEAD` 上的 `manifest.json`。

| 产物 / 检查项 | 规范要求 | 当前状态（P6.1 基线） | 后续补充责任 |
| --- | --- | --- | --- |
| `main.js` | 打包产物作为 Release 二进制附件（不入 Git，`.gitignore` 已忽略）；无无关运行时依赖 | 由 `npm run build` 生成（`esbuild.config.mjs`）；`main.js` 内仅 `require("obsidian")`，无 Node 内置模块；P6.1 基线 SHA-256：`16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6` | **P6.2** 在干净目录与 CI 中重新记录最终源码 SHA、Node/npm/锁文件版本与最终产物 SHA-256 |
| `manifest.json` | 作为 Release 二进制附件并与仓库 `HEAD` 一致 | 已跟踪；待补全 `author` 与确定版本后更新 | 维护者批准后更新并纳入 P6.2 校验 |
| `styles.css` | 若插件使用样式则须随 Release 上传 | 已跟踪（2,507 字节，定义设置页、城市搜索与批量弹窗样式），**发布时必须附带** | **P6.2** 纳入附件列表与校验和 |
| 依赖与安全检查 | 锁定依赖、记录依赖扫描状态 | `package-lock.json`（lockfileVersion 3）存在；离线 `npm ci` 报告 0 vulnerabilities（含 esbuild `allowScripts` 警告） | **P6.2** 运行在线/CI `npm audit` 并记录实际结果与 CI 工作流 |
| GitHub Actions 构建证明（Attestation） | 官方发布指南建议使用 `actions/attest` 为 `main.js`/`manifest.json`/`styles.css` 生成构建来源证明 | 仓库尚无 `.github/workflows/` | **P6.2** 建立 CI（最小权限、锁定 Action SHA）与独立发布工作流 |

## 4. 平台实测与最终发布门禁（Phase 7 / 维护者）

- [ ] **P6.2 完成**：CI 工作流（`npm ci` → `npm run typecheck` → `npm test` → `npm run build` → 依赖扫描）真实运行并通过；记录最终源码提交 SHA、Node/npm 版本、`package-lock.json` 与所有发布附件的最终 SHA-256。
- [ ] **人工决策落盘**：完成 [docs/maintainer-decisions.md](maintainer-decisions.md) 中的 `LICENSE`、`author`、`version`、`minAppVersion` 及描述同步并重新校验。
- [ ] **Phase 7 独立终审通过**：完成 A01–A17 逐项台账闭环、合成 Vault 升级/回滚/降级演练，无未解决 P1 问题。
- [ ] **实机平台签字**（未完成前不得宣称对应平台已通过实机验证）：
  - [ ] Obsidian Desktop（Windows / macOS / Linux 至少覆盖目标平台）实机加载、联网调用、缓存与 Frontmatter 读写验证签字；
  - [ ] Obsidian iOS 实机验证签字（或调整 `isDesktopOnly`）；
  - [ ] Obsidian Android 实机验证签字（或调整 `isDesktopOnly`）。
- [ ] **维护者明确批准发布**：创建与 `manifest.json` `version` 完全一致的 Git tag 与 GitHub Release（上传 `main.js`、`manifest.json`、`styles.css`），再提交至 [community.obsidian.md](https://community.obsidian.md)（仅维护者本人手动操作，禁止任何自动化工具代为推送或发布）。
