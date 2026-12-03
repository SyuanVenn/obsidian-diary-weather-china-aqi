# P4.1 attempt 2 独立技术复审
你是独立Reviewer，非本次设计返工作者。只读，禁止修改tracked文件/提交/merge/push/release/真实Vault/实时API。Python仅uv。候选1a3acdd，工作树/tmp/diary-p41-design-qa2 detached，基线cf401fc。先核对完整SHA。
读原任务书Phase4、docs/audit/evidence/p4-1/technical-review/verdict.json的B1-B5、/tmp/diary-p41-design-rework-contract.md、当前候选 canonical设计 docs/audit/designs/phase-4-provenance-draft.md及diff。
检查每个原阻断是否已被明确合同解决，不以新标题/追加注记替代冲突正文修订；source事实核对当前代码。重点：默认城市写回后地点固定；旧来源仍unknown，adopted-match只代表显式授权下新抓取匹配而非反推原作者；SHA-256 no-WebCrypto后备一致且不暴露原坐标；队列/屏障/回滚version备份不变量、跨重载策略明确且仍标待产品批准；unknown键与REPAIR-003事实更新。
REPAIR-004候选0deeb2b在另分支独立QA中，暂不要求设计声称它已集成或测试其未提交实现。文档允许推荐新持久回滚标志，但不得自称获批准。产品 D1-D8/新增持久策略仍 AWAITING_USER，你的technical PASS不替代人工批准。
普通文档改动按仓库要求跑 npm ci/typecheck/test/build日志（当前源码应165项），不额外发散或新增与原条款无关要求。新反例仅如核实设计逻辑确有需要。输出 /tmp/diary-p41-review2-evidence/{verdict.json,report.md,npm-ci.txt,typecheck.txt,tests.txt,build.txt}，technical_verdict PASS|FAIL|BLOCKED/reviewed_sha/逐项B1-B5与原Phase4验收/checks command exit_code evidence/blocking_findings（最小可复现逻辑）/approval_gate AWAITING_USER。只读，不修复，报告简洁，完成停止。
