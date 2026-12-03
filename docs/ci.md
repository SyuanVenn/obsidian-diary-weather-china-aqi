# CI 与开发校验

`.github/workflows/ci.yml` 在推送到 `main`、提交 Pull Request 或手动触发时运行，使用 Node.js 22。

执行顺序：

1. `npm ci`
2. `npm run typecheck`
3. `npm test`（默认时区与 `America/Los_Angeles`）
4. `npm run build`
5. `npm run verify:release`
6. `npm audit --omit=dev` 与 `npm audit`
7. `npm run build:release` 对应的干净归档构建与产物上传

普通 CI 使用 `contents: read`，第三方 Actions 固定到完整提交 SHA；不使用 `pull_request_target`，不读取 PR secrets，不自动推送、打标签或发布。

独立的 `release-build.yml` 仅由 `workflow_dispatch` 手动触发，用于构建与可选的 GitHub 构建证明。生成证明所需的 `id-token: write`、`attestations: write` 仅授予对应任务；该工作流本身不创建 Release。

本地可运行相同的 npm 命令。新依赖需说明用途、保留锁文件，并区分开发依赖与插件运行依赖；不要使用 `npm audit fix --force` 自动改变依赖边界。依赖扫描只代表执行时的结果，应查看当次 CI 日志。

源码仓库保留构建脚本与工作流，但不提交 `main.js`、`node_modules/`、`.test-dist/`、`release/`、运行日志或临时审计文件。发布产物与校验和见 GitHub Release；详见[构建追溯](release-provenance.md)。
