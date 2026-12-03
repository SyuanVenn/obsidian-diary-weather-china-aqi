# Diary Weather & China AQI — 整改 Agent 执行规范

适用仓库：https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi

审计基准日期：2026-12-02。本文是实施规范，不表示已经完成修复。先固定实际 checkout 的 SHA；旧审计与代码不一致时，以可复现证据为准。将下列文件放入仓库的 docs/audit/（若已有 AGENTS.md，不得覆盖）。

## 全阶段强制规则

- 每次只执行指定 Phase；先读 AGENTS.md、README、PRD、当前源码、前阶段报告和测试；先列修改范围、风险与验收再实施。
- 不覆盖用户未提交修改，不执行 git reset --hard、git clean -fd、force push，不上传私有 Vault、真实位置或凭据。禁止直接对正式 Vault 运行回填。只使用合成测试数据；联网烟雾测试须经授权，使用公开城市与最小请求量。
- 保留中文默认属性、用户自定义模板、现有手动命令、免 API Key、桌面/移动端兼容；新增依赖必须说明必要性，不添加 Node 运行时依赖。不得以删除失败测试、放宽断言或吞掉异常的方式通过验收。
- 每个已确认缺陷先建立能够失败的回归测试，再修改代码，再验证通过。若无法复现，记录证据，不能宣称已修复。
- 每阶段结束报告：基线 SHA、变更文件、问题 ID、测试命令/退出码/结果、未解决风险、迁移与回滚说明、待人工批准事项。只做本地修改；提交、push、合并、发布需要按实际授权执行。
- 默认使用 npm ci、npm run build；Phase 0 建立 npm run typecheck 和 npm test 后每阶段均执行。不要虚构测试结果。依赖扫描离线失败须记录。
- 验收门禁：实现者之外的 reviewer 审查 diff、运行测试、尝试反例；未通过不得进入依赖阶段。任务以 PASS / FAIL / BLOCKED / NOT APPLICABLE 标记，并附理由。
- 产品默认建议（待维护者确认）：历史日期按当日有效标准计算；原有无来源字段视为用户拥有的历史记录；只允许显式刷新覆盖；自动归档默认关闭；无确定城市则跳过；不新增遥测。

## 每阶段启动提示词

读取本规范和 TASKS.md。仅执行 Phase N。检查 git status 与 HEAD，核实审计问题是否仍存在；列出计划、需要改动的文件、预期失败测试和验收门禁。完成本阶段最小实现与测试后输出审计交付报告。不得自动开始下一阶段，不得操作真实 Vault，不得发布。如果标准、产品决策或运行环境存在阻塞，保留现有行为并明确报告 BLOCKED；不要自行编造规则或证据。

## 每阶段交付报告模板

```
Phase:
Base SHA / Head SHA:
Status: PASS | FAIL | BLOCKED
Issues: ID, evidence file:line, resolution, residual risk
Changed files:
Reproduction (before):
Validation (after): command, exit code, result
Manual validation: performed / not performed
Compatibility and data migration:
Rollback:
Decisions requiring approval:
Reviewer findings:
```
