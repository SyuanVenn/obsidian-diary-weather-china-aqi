# 持续集成与依赖安全规范（CI & Dependency Audit）

本文档说明仓库的 GitHub Actions 工作流边界、第三方 Action 固定策略、Node.js 版本约束、在线 `npm audit` 结果及与 `G6` 远端门禁的关系。

## 1. 工作流分离与最小权限

仓库包含两个职责分离的工作流（均位于 `.github/workflows/`）：

| 工作流 | 触发方式 | 权限 | 职责与限制 |
| --- | --- | --- | --- |
| [ci.yml](../.github/workflows/ci.yml) | `push`（`main`）、`pull_request`、`workflow_dispatch` | 顶层与 Job 均仅 `contents: read` | 运行 `npm ci` → `npm run typecheck` → `npm test`（默认时区与 `TZ=America/Los_Angeles`）→ `npm run build` → `npm run verify:release` → `npm audit --omit=dev` → `npm audit` → `node scripts/build-release.mjs --out-dir release` → 上传 `release/` 中 6 个最小构建产物。**不使用 `pull_request_target`**，不读取 `secrets`，不申请任何 `write` / `id-token` 权限，不执行 `actions/attest`，不宣称本地/普通 CI JSON 为加密构建证明。 |
| [release-build.yml](../.github/workflows/release-build.yml) | 仅 `workflow_dispatch`（可选输入 `expected_sha`） | 顶层 `contents: read`；Job `contents: read`、`id-token: write`、`attestations: write` | **仅用于手动准备发布候选产物与官方构建来源证明（Attestation）**：执行 `npm ci`、在线 `npm audit`、基于 `git archive HEAD` 的干净目录构建与校验，使用 `actions/attest` 为 `release/main.js`、`release/manifest.json`、`release/styles.css` 生成 Sigstore 构建来源证明，并上传 `release/` 产物。**不设置标签自动触发**，**不申请 `contents: write`**，**不读取仓库 `secrets`**，**不执行 `git tag`、`git push`、`gh release create` 或社区提交**。 |

> [!IMPORTANT]
> **产物准备不等于正式发布**：流水线在达成 Phase 7 / G7 后停止于 `READY_FOR_RELEASE`。`release-build.yml` 仅制备并证明候选附件；创建与 `manifest.json` `version` 完全一致的 Git Tag（不带 `v` 前缀，当前为 `0.1.0`）、创建 GitHub Release 及提交至 `community.obsidian.md` 均属于 Post-READY 动作，须先获得维护者对 `D-P6-5` 的明确书面授权（授权后可由维护者手动执行，或交由经明确授权的流程执行）。

## 2. 第三方 Action 固定与来源核验

所有第三方 Action 均固定为 40 位完整 Git Commit SHA（不使用漂移的 `@v7` / `@v4` 标签），以下 SHA 于 `2026-12-03T03:47:56Z` 从上游官方 GitHub 仓库最新 Release 标签及 `git ls-remote --tags` 实测核验：

| Action | 对应官方 Release 标签 | 固定 Commit SHA | 用途 |
| --- | --- | --- | --- |
| `actions/checkout` | `v7.0.1`（`v7`） | `3d3c42e5aac5ba805825da76410c181273ba90b1` | 检出代码（配置 `persist-credentials: false`） |
| `actions/setup-node` | `v7.2.0`（`v7`） | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` | 安装固定 Node.js 主版本（`ci.yml` 启用 `cache: "npm"`；含 OIDC/Attestation 权限的 `release-build.yml` 显式设置 `package-manager-cache: false` 禁用缓存） |
| `actions/upload-artifact` | `v7.0.2`（`v7`） | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | 仅上传 `release/` 中的 6 个受控文件 |
| `actions/attest` | `v4.2.2`（`v4`） | `1e69f48acb82d1966a394da916b4c1698aa569d6` | 仅在 `release-build.yml` 中为 3 个插件附件生成构建来源证明 |

**更新策略**：目前未启用 Dependabot；后续如需升级第三方 Action，应核对目标上游仓库 Release 标签与对应 Commit SHA，在隔离分支同步更新两个工作流及 `test/release-tooling.test.mjs` 中的已核验 SHA 集合，并通过完整 CI 验证。

## 3. Node.js 版本策略与实测环境

- **CI 固定版本**：`node-version: "22"`（与 `package.json` 中的 `@types/node: "22.20.7"` 对齐，且满足 `scripts/build-tests.mjs` 的 `target: "node20"` 要求）。
- **P6.2 本地实测版本**：主验证环境为 Node `v26.13.1` / npm `12.2.3`（与 `README.md` 记录一致）；另以校验和验证过的临时官方 Node `v22.23.5` / npm `10.9.9` 二进制（未作系统安装）补充验证本地运行兼容性。
- **Artifact 上传白名单**：CI 与发布准备产物仅包含 `main.js`、`manifest.json`、`styles.css`、`LICENSE`、`provenance.json`、`SHA256SUMS.txt`；绝不包含 Vault 文件、`data.json`、审计原始日志、`node_modules/` 或凭据。

## 4. 在线依赖安全扫描（`npm audit`）实测结果与局限

- **实测时间**：`2026-12-03T04:18:46Z`（在 P6.2 隔离工作树联网执行，非离线 `npm ci` 推断）。
- **`npm audit --omit=dev --json`**：退出码 `0`，`0` 个漏洞（`package.json` 无运行时 `dependencies`，运行时无第三方 npm 包）。
- **`npm audit --json`**：退出码 `0`，`0` 个漏洞（覆盖 `package-lock.json` 锁定的全部 44 个依赖/传递/可选平台二进制条目）。
- **已知提示与局限**：
  - 本地 `npm ci` 存在 `esbuild@0.25.12` postinstall 被 `allowScripts` 拦截的既有一致提示，构建实际使用 `@esbuild/linux-x64` 二进制完成。
  - 在线 `npm audit` 结果仅代表扫描时刻（`2026-12-03T04:18:46Z`）npm 公告库状态；新公开的 CVE 需通过 CI 每次运行时重新执行 `npm audit --omit=dev` 与 `npm audit` 持续发现（工作流未设置 `continue-on-error: true`，高/低危漏洞均会直接阻断）。

## 5. 本地验证与远端 `G6` 门禁区分

本地执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`、`npm run verify:release` 与 `npm run build:release` 仅验证脚本、工作流 YAML 安全性与本地干净构建可复现性，**不能替代或等价于 GitHub Actions 远端实际运行**。当前审查提交 `5d459ef31a10af62d3ec6f19d3823dc2911dc17b`（树 `abee9256c8a22b6e9ebc09820b1bba5cac38125d`）的实际 `ci.yml` 运行 [47052895744](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744) 已成功：PR 合并检出树与审查树一致，Node 22 下两种时区 393 + 15 项测试通过、依赖审计 0 漏洞、六文件产物摘要一致。`release-build.yml` 与 `actions/attest` 未执行（`NOT_EXECUTED`），未生成或声称 Sigstore 证明。
