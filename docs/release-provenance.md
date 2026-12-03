# 干净构建、产物校验与发布可追溯说明

本文档说明 [scripts/verify-release.mjs](../scripts/verify-release.mjs) 与 [scripts/build-release.mjs](../scripts/build-release.mjs) 的设计边界、Fail-Closed 校验规则、产物构成及与 Obsidian 社区发布规范的对应关系。

## 1. 干净目录构建流程（`npm run build:release`）

`scripts/build-release.mjs` 绝不直接复用当前工作区的 `node_modules/` 或未提交修改，而是严格按以下步骤执行：

1. **Git 状态与源码 SHA 校验**：
   - 读取 `HEAD` 的 40 位 Commit SHA 与 Tree SHA；若通过 `--expected-sha` 或 `EXPECTED_SHA` 指定期望 SHA 且不一致，立即失败退出。
   - 检查 `git status --porcelain --untracked-files=all` 与 `git diff`；只要存在未提交修改或未忽略的未跟踪文件，立即失败退出（Fail-Closed）。
2. **隔离临时目录解包**：
   - 使用 `git archive --format=tar HEAD` 仅提取 `HEAD` 已跟踪文件到系统临时目录（不复制 `.git`、`node_modules/`、`data.json`、`.obsidian/` 或任何私有文件）。
3. **全新安装与全量构建验证**：
   - 在临时目录中依次执行 `npm ci`（严格依据 `package-lock.json`）、`npm run typecheck`、`npm test`、`npm run build`（生成 `main.js`），并调用 `verifyRepoRelease` 与 `verifyWorkflowsInRepo` 校验。
4. **受控产物输出（默认写入已忽略的 `release/`）**：
   - 清空并重建目标目录，仅复制 `main.js`、`manifest.json`、`styles.css`、`LICENSE`；
   - 生成按文件名排序的 `SHA256SUMS.txt`；
   - 生成本地/CI 构建元数据 `provenance.json`（不写入任何宿主机的绝对路径）；
   - 最后通过 `verifyReleaseDir` 校验输出目录内无多余文件、无校验和偏差、无原始主机路径泄漏，并在 `finally` 中清理临时构建目录。

## 2. 发布校验门禁（`npm run verify:release`）

`scripts/verify-release.mjs` 对以下维度执行 Fail-Closed 检查：

- **根目录元数据与文件一致性**：
  - `LICENSE` 存在且包含标准 MIT 许可正文及有效 `Copyright (c) <year> <holder>` 声明；
  - `manifest.json` 符合 Obsidian 规范（`id` 小写字母+连字符、`name` 不含 Obsidian/Plugin、`version`/`minAppVersion` 为 `x.y.z` SemVer、`author` 非空、`isDesktopOnly` 为布尔值、`description` ≤ 250 字符且以 `.` 结尾）；
  - `package.json` 的 `name`/`version`/`author`/`license`/`description`/`main` 与 `manifest.json` 及 `LICENSE` 一致，且**无任何运行时 `dependencies`**；
  - `package-lock.json`（`lockfileVersion >= 2`）根条目 `version` 与 `license` 一致；
  - `versions.json` 中当前 `version` 精确映射到 `minAppVersion`；
  - `src/types.ts` 中 `PROVENANCE_WRITER` 与 `PROVENANCE_WRITER_VERSION` 分别与 `manifest.json` 的 `id` 和 `version` 一致；
  - `styles.css`（本插件实际使用样式表）、`README.md` 与 `main.js` 均存在且非空。
- **生产包纯度与无 Node/无关依赖校验**：
  - `esbuild.config.mjs` 沿用 Obsidian 插件标准模板的 `external` 列表（`obsidian`、`electron`、`@codemirror/*`、`@lezer/*` 与 `builtin-modules`），以避免打包器把宿主环境模块内联进 `main.js`；
  - `verifyBundleContent` 直接扫描生成的 `main.js`：强制要求仅存在 `require("obsidian")`，若出现 `require("electron")`、任意 Node 内置模块（如 `fs`、`path`、`node:*`）、动态 `require(...)`、动态 `import(...)`、`createRequire`、`process.*`、`__dirname`/`__filename`、`sourceMappingURL`、非 `src/` 打包段或宿主机绝对路径前缀，均立即失败退出。这为 `manifest.json` 中的 `isDesktopOnly: false` 提供构建产物级证据（实机签字仍待 Phase 7）。
- **工作流安全校验**：
  - 使用 `yaml` 解析 `.github/workflows/ci.yml` 与 `.github/workflows/release-build.yml`，校验全 40 位 SHA 固定、触发器与权限最小化、无 `secrets.*` 泄漏、无 `continue-on-error: true` 掩盖、无自动发布/打 Tag/推送命令。

## 3. `provenance.json` 字段边界与加密证明区分

`scripts/build-release.mjs` 生成的 `provenance.json` 记录：
- `source.commitSha`（完整 40 位 Git Commit SHA）、`source.treeSha`、`source.workingTreeClean: true`；
- `lockfile.sha256`（`package-lock.json` 的 SHA-256）、`environment`（Node / npm 版本、OS / 架构）；
- `pluginMetadata`（`id`、`version`、`minAppVersion`、`author`、`license`、`isDesktopOnly`、`provenanceWriter`、`provenanceWriterVersion`）；
- `commands`（各步骤实际命令名与退出码 `0`）；
- `artifacts`（`LICENSE`、`main.js`、`manifest.json`、`styles.css` 各自精确 SHA-256 与字节数）。

> [!NOTE]
> `provenance.json` 中显式固定 `"attestationType": "local-build-metadata-only"` 与 `"cryptographicAttestation": false`。它**仅是本地/CI 构建元数据记录，不构成加密签名或可信第三方构建证明**。符合 Obsidian 官方指南的 Sigstore 构建来源证明（Artifact Attestation）仅能通过 GitHub Actions 远端运行 [release-build.yml](../.github/workflows/release-build.yml) 中的 `actions/attest` 生成。

## 4. 构建可复现性与基线对比

- **基线参照**：P6.1 集成后，在无任何源码及构建依赖变更的干净构建下，`main.js` SHA-256 保持为：
  `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`
- 无论通过 `npm run build` 还是隔离目录 `npm run build:release`，均应产出一致的 `main.js` 哈希；相关构建产物路径（`main.js`、`release/`）均由 `.gitignore` 忽略，不提交入 Git 历史。

## 5. 未来正式发布 Tag 命名约定（仅说明，当前未创建）

待 G6、Phase 7 / G7（含桌面端与移动端实机签字）全部通过并达到 `READY_FOR_RELEASE`，且维护者明确授权 `D-P6-5` 后：
- Git Tag 须**严格等于** `manifest.json` 中的 `version`（例如 `0.1.0`，**禁止**加 `v` 前缀如 `v0.1.0`）；
- GitHub Release 必须上传 `main.js`、`manifest.json`、`styles.css` 三个二进制附件（遵循 Obsidian 官方 [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin) 与 [Release your plugin with GitHub Actions](https://docs.obsidian.md/plugins/releasing/release-your-plugin-with-github-actions) 指南）。
