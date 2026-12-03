# P4.1 attempt3 最终独立技术复审
Reviewer，非作者。worktree/tmp/diary-p41-design-qa3 detached，候选8d3bf78d2990772f3e4dfa09e2f1312395041b74，基线1a3acdd。只读tracked，禁止修改源码/文档/测试/状态、提交、merge/push/release、真实Vault、实时API。Python仅uv。只在/tmp/diary-p41-review3-evidence/写报告/辅助实验，npm依赖ignored产物允许。
读原TASKS Phase4、/tmp/diary-p41-review2-evidence/verdict.json P4.1-B2-R1、/tmp/diary-p41-design-w3-evidence/result.json、候选canonical设计及diff。原B1/B3/B4/B5已通过且应保持；只验证剩余配置保存协议能否保持用户意图、持久化一致性，不引入无关新需求。
按具体失败时序走读：rollback pending期间非缓存修改+saveSettings不能被错误diff为空而丢掉；pending期间saveCityChoice payload必须被重放；失败write期间新edit不能被整份恢复旧object抹掉。核对同步seq/epoch预留、lastCommitted与live分离、不可变explicit intent和auto-cache过期区别、caller成功语义、纸面状态表。三项F12-F14必须足够覆盖原失败，不以追加一句“不会丢”替代清晰合同。
技术PASS不等于产品批准，D1-D9仍AWAITING_USER；REPAIR-004未集成且独立返工中，不假定源码已修。文档技术合格可PASS并留下approval_gate AWAITING_USER。
npm ci/typecheck/test/build实际执行，记录真实退出码（文档候选源码165项）。输出/tmp/diary-p41-review3-evidence/{verdict.json,report.md,npm-ci.txt,typecheck.txt,tests.txt,build.txt}，technical_verdict PASS|FAIL|BLOCKED/reviewed_sha/checks/acceptance/原B2-R1处置/blocking_findings最小反例/approval_gate。不要自行修改修复，不隐去失败。完成停止。
