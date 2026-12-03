# REPAIR-004 独立 QA/Reviewer
候选 0deeb2b（先核对完整SHA），基线9260790，工作树 /tmp/diary-repair004-qa detached。你不是实现者，只读审查与独立合成验证。不得改tracked文件、不提交、不merge/push/release、不操作真实Vault、不访问实时API；Python仅uv。仅在 /tmp/diary-repair004-qa-evidence/ 写反例与报告，npm依赖/ignored产物允许。
读 /tmp/diary-repair004-contract.md、/tmp/diary-repair004-evidence/result.json/report.md 与候选diff。验收所有原合同，不因原测试通过就放行。
全跑 npm ci/typecheck/test/build 并保存真实退出码与哈希。独立反例：rollback 与在途和排队 saveSettings/saveCityChoice/cacheLocation 的每种先后顺序；回滚失败、上游写失败、连续回滚、回滚之后新设置编辑都完成、无Promise挂起、无旧snapshot复活v1、内存磁盘已提交缓存一致、unknown键/非缓存编辑不丢失、同会话suppression和原重载语义保持。候选可能用屏障而非generation，验收行为即可不强制实现形式。
特别检查新增 await 对原有配置版本失效时机的回归：saveSettings/saveCityChoice 在无回滚时是否仍及时递增 settingsVersion；当fillNote或迟到地理编码等待恢复与设置编辑同一事件交错时，过期任务不能因为无条件await延迟版本递增而把旧结果写入笔记或缓存。如疑似缺陷必须给最小失败反例，区分旧基线同样失败还是新回归。
如果同步API在既有调用者没有await情况下有行为变化，核对实际调用者与测试并判断是否影响保护。不要要求不必要的byte级YAML保证。
输出 verdict.json + report.md：verdict PASS|FAIL|BLOCKED/reviewed_sha/checks command exit_code evidence/acceptance/blocking_findings（带独立复现与严重性）/scope_violations/notes。只读，不修复。完成即停。
