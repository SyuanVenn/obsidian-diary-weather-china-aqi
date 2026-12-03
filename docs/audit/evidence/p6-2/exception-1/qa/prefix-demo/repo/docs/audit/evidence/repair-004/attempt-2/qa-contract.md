# REPAIR-004 attempt2 独立复审
Reviewer非实现者，工作树 /tmp/diary-repair004-qa2 detached，候选4025c84（核对完整SHA），返工基线0deeb2b，任务原始基线9260790。只读tracked文件，不提交/merge/push/release/真实Vault/实时API。Python仅uv。允许npm依赖和ignored构建，独立反例/报告仅/tmp/diary-repair004-qa2-evidence/。
读原/tmp/diary-repair004-contract.md、/tmp/diary-repair004-qa-evidence/verdict.json的QA-R4-1、/tmp/diary-repair004-w2-evidence/result.json。检查同轮saveSettings→rollback与saveCityChoice→rollback的阻断是否真正消除；复用上轮probe-src/probe-template.ts重新在本候选打包运行并独立审阅原代码，不把node wrapper exit0当验收（PROBE_RESULT FAIL也必须判FAIL）。源码外文件禁止修改。
全跑npm ci/typecheck/test/build，记录真实退出码与hash；新候选预期184测试。覆盖原合同全部关键先后、失败恢复、非缓存编辑、unknown键、队列不死锁、rollback后新选择保持原语义、无新持久标记。
重点检查取消旧任务的配置版本时机：无屏障保存必须同步失效；有pending rollback屏障时，用户修改设置并saveSettings等待，旧fillNote/geocoding不应趁settingsVersion未变把过时内容写入笔记/缓存。若仅存在时序差但无法证实写入缺陷，记录准确边界，不凭猜测FAIL；若可复现则给deferred最小用例并比较原始9260790、0deeb2b。
可加入候选测试之外的独立反例；不要扩展产品政策。输出/tmp/diary-repair004-qa2-evidence/{verdict.json,report.md,npm-ci.txt,typecheck.txt,tests.txt,build.txt,main.js.sha256}：verdict PASS|FAIL|BLOCKED/reviewed_sha/checks/acceptance/blocking_findings带复现与严重性/scope/notes。完成停止，不修复。
