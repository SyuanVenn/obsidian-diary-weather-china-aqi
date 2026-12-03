# 干净构建、产物校验与发布可追溯说明

本文档说明 [scripts/verify-release.mjs](../scripts/verify-release.mjs) 与 [scripts/build-release.mjs](../scripts/build-release.mjs) 的设计边界、Fail-Closed 校验规则、产物构成及与 Obsidian 社区发布规范的对应关系。

## 1. 干净目录构建流程（`npm run build:release`）

`scripts/build-release.mjs` 绝不直接复用当前工作区的 `node_modules/` 或未提交修改，而是严格按以下步骤执行：

1. **输出路径安全守卫与仓库根校验（执行于任何构建或文件系统变更前）**：
   - 校验 `repoDir` 为规范路径且严格等于 `git rev-parse --show-toplevel`；
   - 拒绝空值、纯空白、以 `-` 开头的疑似标志参数（如 `--out-dir --skip-tests`），拒绝仓库根目录及其祖先、文件系统根目录、用户主目录（`os.homedir()`）、`.git` 目录/Git 元数据目录、已跟踪源码文件或目录（如 `src/`），以及路径或任意祖先组件经过符号链接（`lstatSync`）的目标；
   - 若目标目录已存在且非空，仅当其已通过 `verifyReleaseDir` 校验为受控既往发布输出时才允许在构建验证通过后替换；包含非发布用户文件时立即 Fail-Closed 并零改动退出。
2. **Git 状态与源码 SHA 校验**：
   - 读取 `HEAD` 的 40 位 Commit SHA 与 Tree SHA；若通过 `--expected-sha` 或 `EXPECTED_SHA` 指定期望 SHA 且不一致，立即失败退出。
   - 检查 `git status --porcelain --untracked-files=all` 与 `git diff`；只要存在未提交修改或未忽略的未跟踪文件，立即失败退出（Fail-Closed）。
3. **隔离临时目录解包**：
   - 使用 `git archive --format=tar HEAD` 仅提取 `HEAD` 已跟踪文件到系统临时目录（不复制 `.git`、`node_modules/`、`data.json`、`.obsidian/` 或任何私有文件）。
4. **全新安装与全量构建验证**：
   - 在临时目录中依次执行 `npm ci`（严格依据 `package-lock.json`）、`npm run typecheck`、`npm test`、`npm run build`（生成 `main.js`），并分别执行且独立记录 `verifyRepoRelease` 与 `verifyWorkflowsInRepo` 校验。
   - 若调试时传入 `--skip-tests` 或 `--skip-workflows`，`provenance.json` 如实记录对应步骤 `status: "SKIPPED"`、`exitCode: null`、`verificationComplete: false` 与 `skippedSteps`（绝不伪造 `PASS`），且 `verifyReleaseDir` 默认拒绝不完整产物。
5. **兄弟临时目录验证、替换前复核与备份复核（默认写入已忽略的 `release/`）**：
   - 先在目标目录同级新建临时暂存目录，仅写入 `main.js`、`manifest.json`、`styles.css`、`LICENSE`、按文件名排序的 `SHA256SUMS.txt` 与本地/CI 构建元数据 `provenance.json`（不含宿主机绝对路径）；
   - 通过 `verifyReleaseDir` 全量校验（含源码 SHA 关联）后，**在备份与替换目标目录前立即再次执行完整的 `outDir` 安全与受控发布目录复核**（含祖先路径符号链接检查、规范仓库/源码重叠检查及非空旧产物校验），拒绝并保留构建期间并发写入的未验证用户文件；
   - 使用基于 `mkdtempSync` 的独占无碰撞备份容器目录移出旧产物后原子换入新产物；**清理备份目录前再次校验备份未发生符号链接或内容篡改**（若无法证明未变更则保留备份并报错），若替换失败则回滚旧产物并在 `finally` 中仅清理自建暂存目录。
   - **已知局限（可移植 Node.js 文件系统竞争边界）**：纯用户态可移植 Node.js 检查（`lstatSync`/`realpathSync`/`renameSync`）可阻断构建前及构建期间（如 `npm ci` 阶段）产生的确定性并发改动，但在缺乏内核级目录描述符固定与 `renameat2(RENAME_NOREPLACE)` 的前提下，无法在理论上彻底消除拥有父目录并发写权限的本地恶意攻击者制造的亚毫秒级内核 TOCTOU 竞争。

## 2. 发布校验门禁（`npm run verify:release`）

`scripts/verify-release.mjs` 对以下维度执行 Fail-Closed 检查：

- **根目录元数据与文件一致性**：
  - `manifest.json`、`package.json`、`package-lock.json` 与 `versions.json` 均须解析为普通 JSON 对象（拒绝 `null`、数组或基本类型），且 `package-lock.json` 的 `lockfileVersion` 须为 `>= 2` 的整数；
  - `LICENSE` 存在且包含标准 MIT 许可正文及有效 `Copyright (c) <year> <holder>` 声明；
  - `manifest.json` 符合 Obsidian 规范（`id` 小写字母+连字符、`name` 不含 Obsidian/Plugin、`version`/`minAppVersion` 为 `x.y.z` SemVer、`author` 非空、`isDesktopOnly` 为布尔值、`description` ≤ 250 字符且以 `.` 结尾）；
  - `package.json` 的 `name`/`version`/`author`/`license`/`description`/`main` 与 `manifest.json` 及 `LICENSE` 一致，且**无任何运行时 `dependencies`**；
  - `package-lock.json`（`lockfileVersion >= 2`）根条目 `version` 与 `license` 一致；
  - `versions.json` 中当前 `version` 精确映射到 `minAppVersion`；
  - `src/types.ts` 中 `PROVENANCE_WRITER` 与 `PROVENANCE_WRITER_VERSION` 分别与 `manifest.json` 的 `id` 和 `version` 一致；
  - `styles.css`（本插件实际使用样式表）、`README.md` 与 `main.js` 均存在且非空。
- **生产包纯度与无 Node/无关依赖校验**：
  - `esbuild.config.mjs` 沿用 Obsidian 插件标准模板的 `external` 列表（`obsidian`、`electron`、`@codemirror/*`、`@lezer/*` 与 `builtin-modules`），以避免打包器把宿主环境模块内联进 `main.js`；
  - `verifyBundleContent` 直接扫描生成的 `main.js`：强制要求仅存在 `require("obsidian")`，若出现 `require("electron")`、任意 Node 内置模块（如 `fs`、`path`、`node:*`）、动态 `require(...)`、动态 `import(...)`、`createRequire`、`process.*`、`__dirname`/`__filename`、`sourceMappingURL`、非 `src/` 打包段或宿主机绝对路径前缀，均立即失败退出。这为 `manifest.json` 中的 `isDesktopOnly: false` 提供构建产物级证据（实机签字仍待 Phase 7）。**已知局限**：`verifyBundleContent` 基于静态正则匹配常见模式，可拦截直接引用与动态调用语法，但无法穷尽证明不存在任意混淆或运行时动态拼接的表达式。
- **暂存发布目录校验（`verifyReleaseDir`）**：
  - 拒绝非正则文件/符号链接及白名单外多余文件；拒绝 `SHA256SUMS.txt` 重复行、缺失项、多余项或路径穿越；
  - 强制要求 `provenance.json` 与暂存 `manifest.json` 为普通 JSON 对象，校核 `provenance.json` 完整 Schema（`schemaVersion: 1`、`attestationType: "local-build-metadata-only"`、`cryptographicAttestation: false`、40 位 Commit/Tree SHA、`environment`、`lockfile` 整数版本、`pluginMetadata`、仅允许白名单内的规范命令名、规范化 `npm ci` / `npm ci --offline` 安装步骤并拒绝重复或合并/拆分验证冲突、全部必需命令 `PASS` 且 `exitCode: 0`、`commands`/`skippedSteps`/`skips`/`verificationComplete` 在默认严格与 `allowIncomplete` 模式下均满足双向一致、精确 4 个 `artifacts` 键与字节数/哈希，默认拒绝 `verificationComplete: false` 或含 `SKIPPED` 步骤的产物）；
  - 校验暂存区 `manifest.json`、`LICENSE`（标准 MIT 与核准版权方）及非空 `styles.css`，并与 `provenance.json.pluginMetadata` 交叉一致；即使攻击者重算了哈希，格式损坏或不匹配的资产仍会被拒绝。
- **工作流安全校验**：
  - 使用 `yaml`（禁用 merge key 并校验别名解析）解析 `.github/workflows/ci.yml` 与 `.github/workflows/release-build.yml`，统一归一化映射/数组/标量形式的 `on` 触发器（拒绝任何形式的 `pull_request_target` 与未授权触发器，强制 `release-build.yml` 仅限 `workflow_dispatch`），校验全 40 位 SHA 固定、权限最小化、禁止在任何 `${{ ... }}` 表达式（跨 `run`/`env`/`with`/`if` 等字段）及任务/步骤 `if` 条件中引用 `secrets` 上下文标识符（含裸 `secrets`、`toJSON(secrets)`、`secrets.*` 与 `secrets[...]`，同时忽略单引号字面量与表达式外的普通说明文字）、禁止在 `run` 中直接插值不可信上下文（`github.event.*`、`github.head_ref`、`github.ref_name`、`inputs.*`，允许通过 `env` 安全映射）、禁止 `continue-on-error: true` 掩盖与自动发布/打 Tag/推送命令。

## 3. `provenance.json` 字段边界与加密证明区分

`scripts/build-release.mjs` 生成的 `provenance.json` 记录：
- `source.commitSha`（完整 40 位 Git Commit SHA）、`source.treeSha`、`source.workingTreeClean: true`；
- `lockfile.sha256`（`package-lock.json` 的 SHA-256）、`environment`（Node / npm 版本、OS / 架构）；
- `pluginMetadata`（`id`、`version`、`minAppVersion`、`author`、`license`、`isDesktopOnly`、`provenanceWriter`、`provenanceWriterVersion`）；
- `commands`（各步骤实际命令名与退出码 `0`）；
- `artifacts`（`LICENSE`、`main.js`、`manifest.json`、`styles.css` 各自精确 SHA-256 与字节数）。

> [!NOTE]
> `provenance.json` 中显式固定 `"attestationType": "local-build-metadata-only"` 与 `"cryptographicAttestation": false`。它**仅是本地/CI 构建元数据记录，不构成加密签名或可信第三方构建证明**，亦无法在无签名的前提下防范攻击者整体篡改整个输出目录（本地校验仅保证目录内部一致性与格式安全）。符合 Obsidian 官方指南的 Sigstore 构建来源证明（Artifact Attestation）仅能通过 GitHub Actions 远端运行 [release-build.yml](../.github/workflows/release-build.yml) 中的 `actions/attest` 生成。

## 4. 构建可复现性与基线对比

- **基线参照**：P6.1 集成后，在无任何源码及构建依赖变更的干净构建下，`main.js` SHA-256 保持为：
  `16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6`
- 无论通过 `npm run build` 还是隔离目录 `npm run build:release`，均应产出一致的 `main.js` 哈希；相关构建产物路径（`main.js`、`release/`）均由 `.gitignore` 忽略，不提交入 Git 历史。

## 5. 未来正式发布 Tag 命名约定（仅说明，当前未创建）

待 G6、Phase 7 / G7（含桌面端与移动端实机签字）全部通过并达到 `READY_FOR_RELEASE`，且维护者明确授权 `D-P6-5` 后：
- Git Tag 须**严格等于** `manifest.json` 中的 `version`（例如 `0.1.0`，**禁止**加 `v` 前缀如 `v0.1.0`）；
- GitHub Release 必须上传 `main.js`、`manifest.json`、`styles.css` 三个二进制附件（遵循 Obsidian 官方 [Submit your plugin](https://docs.obsidian.md/plugins/releasing/submit-plugin) 与 [Release your plugin with GitHub Actions](https://docs.obsidian.md/plugins/releasing/release-your-plugin-with-github-actions) 指南）。
