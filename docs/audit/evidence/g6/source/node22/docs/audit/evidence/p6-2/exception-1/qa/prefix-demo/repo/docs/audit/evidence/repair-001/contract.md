# REPAIR-001 · 第一次执行 · Worker

- 仓库本地基线 `3bdb861b7c6da12f825ebea84a6bfc1f01281dd5`，分支 `audit/repair-001`，独立 worktree `repair-001`。
- 前置证据见 [G02 验收](../../reports/g02.md)。基线的 73 项测试全部通过。独立审查发现 Phase 2 任务书 A04、A05、A13 竞态及 YAML 证据缺口，须建立反例。
- 写入范围为 `src/core/noteProcessor.ts`、`src/main.ts`、`src/core/settingsValidation.ts`，必要时调整 `src/ui/citySearchModal.ts`。测试限 `test/baseline.test.ts` 的 FillDeps 注入适配（断言保持）、`test/write-safety.test.ts`、`test/main-lock.test.ts`、`test/main-settings.test.ts`、合成 Vault 及 YAML 专用测试。只有无现有代表性 YAML 解析器可复用时才允许新增开发依赖，给出理由并锁定版本。
- 强刷等待期间，目标值被清空、删除或修改空白字符时保留用户值并记录字段冲突。其他目标字段可以独立完成。
- `processFrontMatter` 回调内复查文件身份、路径、文件名。改名或同路径替换时拒绝写入。改名后同一文件继续互斥，旧路径的新文件可以正常处理。
- 地理编码结果过期时，保留用户手选城市。校验候选和缓存持久化，确保无效候选或写盘失败无法使全局设置失效，并保持并发填充一致。
- 离线代表性 YAML round-trip 覆盖注释、特殊字符、正文及未知属性，明确 Obsidian 格式边界。保留双请求失败时补默认地点的既有行为。文件夹校验与现有运行时路径归一化一致。
- 先运行失败回归并保存输出。验证 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`。交付允许路径内的本地候选 SHA、改动路径及验收证据。
- 使用合成 Vault 和请求替身。禁止真实 Vault、外部数据请求、改调度状态、超出 Phase 2 的产品变更、push 和发布。完成后停止，主调度负责独立验收。失败时保留候选和证据供复核。
