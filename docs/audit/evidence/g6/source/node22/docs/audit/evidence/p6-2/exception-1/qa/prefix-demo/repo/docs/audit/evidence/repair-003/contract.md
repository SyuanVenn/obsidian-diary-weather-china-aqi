# REPAIR-003 Worker 合同
基线 f0cda85，分支 audit/repair-003，worktree /tmp/diary-repair003-worker。
你是 Worker，只做此项任务，完成后停止，由上游另派独立 QA。先读 docs/audit/orchestration/AGENTS-remediation.md 与 TASKS.md、docs/audit/evidence/g3/report.md NB-1。

目标：修复 G3 NB-1 延迟城市缓存迁移的备份/版本不变量。复现：加载 dateKey="" 且有旧 savedLocations 上海，迁移因配置错误跳过；用户修复 dateKey 并 saveSettings，然后 saveCityChoice 选择北京；当前 cityCacheVersion 被直接置 1，backup=null，旧上海未迁移且重载不再迁移，无法回滚。旧缓存虽可回退读取，但 Phase 4 前应补齐恢复保障。

允许修改 src/main.ts 城市迁移/设置保存接线、src/core/cityCache.ts、test/city-cache.test.ts、test/main-settings.test.ts，以及必要同目录回归测试。不得改变笔记写入、AQI算法、请求队列、模板、调度生命周期、用户已有字段语义；不得修改 docs/audit/orchestration/ 或集成分支。不得 push/发布/操作真实 Vault。Python 只能 uv。

先写失败回归并保留 before 日志，再实现最小修复。兼顾：同会话修复配置后保存/选城市会正确迁移；备份包含原旧缓存；不覆盖冲突；连续执行幂等；持久化失败保持旧数据可恢复；并发设置保存/缓存写入不发生丢失或过期回写；旧缓存/unknown settings 保留。不要为了让测试通过削弱断言。现有正常迁移与显式回滚仍工作，不因回滚后自动迁移立即抵消回滚。

在 /tmp/diary-repair003-evidence/ 保存 tests-before.txt、npm-ci.txt、typecheck.txt、tests.txt、build.txt、main.js.sha256、report.md；运行 npm ci、npm run typecheck、npm test、npm run build，全部合成数据，不调用实时 API。仅在允许路径提交候选到 audit/repair-003，输出 result.json（task_id/base_sha/candidate_sha/status CANDIDATE_READY|FAILED|BLOCKED/changed_files/checks 含真实退出码与日志路径/findings/decisions_required）。未执行 exit_code=null。不得自判最终 PASS。
