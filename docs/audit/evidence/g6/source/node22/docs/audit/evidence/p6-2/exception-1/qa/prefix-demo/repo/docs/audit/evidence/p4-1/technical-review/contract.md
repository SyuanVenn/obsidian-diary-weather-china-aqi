# P4.1 technical design review / 独立 QA 合同
- role: 独立 Reviewer，非设计作者，不实现、不修改 tracked 文件、不提交、不启动下游。
- base: 3f5f5b3；worktree /tmp/diary-p41-design-qa（detached）。G02–G3 当前复核 PASS，见 docs/audit/evidence/resume-g02-g3/verdict.json；REPAIR-003 PASS。
- inputs: docs/audit/orchestration/{ORCHESTRATOR.md,TASKS.md,QUEUE.md,TASK-CONTRACT.md,STATE.json}，canonical 设计 docs/audit/designs/phase-4-provenance-draft.md（末尾含上游修正与 REPAIR-003 最新注记），当前实际源码。
- objective: 审查 P4.1 设计是否满足 Phase 4 任务书所有权/碰撞/同步/来源事实/迁移合同，不把未批准默认方案或未知 API 模型当事实。人工 D1–D8 仍 AWAITING_USER：你的 technical verdict 不能替代用户产品批准，P4.1 总门禁保持 pending。不要把缺用户批准列为源码失败，但需独立 approval_gate 字段。
- allowed: 仓库只读，npm依赖与 ignored构建允许，新报告/合成实验仅 /tmp/diary-p41-technical-review-evidence/。禁止真实 Vault、实时 API、push/merge/release；Python只能uv。
- audit: 设计 source/model/coverage 是否可从当前 API 与结果真实获得；所有权在日期/地点/模板/手改/同步时是否可复验；metadata 碰撞、未来schema、未知键是否保护；自动更新默认关闭、天气/AQI归档区别、旧字段不动是否保留；以精确值匹配为主，hash 降级不能失去身份；一层回滚不能覆盖后来用户编辑；队列与持久回滚风险应有具体处理合同。指出矛盾或实现缺口，只提供最小修订建议，不发散新需求。
- validation: npm ci、npm run typecheck、npm test、npm run build，日志与真实退出码；doc review 额外逐条验收表，不需要为了文档新写重复实现的测试。
- deliverables: /tmp/diary-p41-technical-review-evidence/{verdict.json,report.md,npm-ci.txt,typecheck.txt,tests.txt,build.txt}; technical_verdict PASS|FAIL|BLOCKED、reviewed_sha、design_path、acceptance、blocking_findings、minimal_corrections、approval_gate AWAITING_USER、checks；未执行exit_code=null。报告简洁，源码位置准确。完成后停止。
