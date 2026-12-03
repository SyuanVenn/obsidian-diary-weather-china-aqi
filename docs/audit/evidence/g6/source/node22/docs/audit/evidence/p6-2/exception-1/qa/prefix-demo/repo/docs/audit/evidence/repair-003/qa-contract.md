# REPAIR-003 独立 QA
候选 b665a3044e9ee55bb210437599bda4581ada2afe，基线 f0cda85869c6ca1e249f947b93a61122d3f4f6b0，工作树 /tmp/diary-repair003-qa（detached HEAD）。你不是实现者。只读审查+合成反例，不修改 tracked 文件、不提交、不 push、不 merge、不操作真实 Vault、不请求实时 API，允许 npm 安装依赖及 ignored 构建文件。只在 /tmp/diary-repair003-qa-evidence/ 写测试反例与报告。Python 仅 uv。
读 /tmp/diary-repair003-contract.md、/tmp/diary-repair003-evidence/result.json 与 report.md、仓库 G3 NB-1。允许改动范围 src/main.ts 迁移保存相关接线与对应测试，核对未越界。
独立 npm ci/typecheck/test/build 四项，分别存日志，记录真实退出码、main.js SHA256。复现配置无效加载旧上海→修好配置并保存→选北京的序列：旧上海进 aliases，备份为迁移前旧数据，版本1，重载幂等，显式回滚有效；无静默覆盖冲突。重点攻击：saveSettings/saveCityChoice/自动缓存写入相互交错及 saveData deferred/失败，确保提交的内存/磁盘一致且不会丢新设置或 stale 回写；rollback 后同会话保存不立即抵消；unknown 配置键（含危险键）安全保留、不原型污染。检查同会话失败后重试、版本与备份不变量，不因旧QA结论而跳过反例。先看源码再构造候选测试之外的独立反例。
输出 verdict.json 与 report.md：verdict PASS|FAIL|BLOCKED、reviewed_sha、checks command/exit_code/result/evidence、逐项 acceptance、blocking_findings 含最小复现、scope_violations、notes。发现缺陷仅报告，不修复。未执行 exit_code=null，不能虚构。完成即停止，返回结果。
