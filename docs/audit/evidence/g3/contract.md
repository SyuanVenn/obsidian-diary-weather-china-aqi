# P3.3 集成验证 / G3 独立阶段门禁

你是新启动的独立 Claude Code QA/Reviewer，不是实现者。只执行本合同，完成后停止，不自行派发下游。

工作目录 /tmp/diary-g02.Was4HG/integration，分支 audit/phase-3-7，预期 HEAD d8a5ee003aa4a8487194c0189ac4338f557be613。上游刚将已获独立 QA PASS 的 P3.3 候选 fast-forward 集成，代码与审查 SHA 相同。main 用户工作区存在未提交修改，严禁修改它。

先读取 docs/audit/orchestration/{AGENTS-remediation.md,TASKS.md,QUEUE.md}、阶段报告、docs/audit/open-meteo-capabilities.md、/tmp/diary-p33-qa-evidence/verdict.json。状态文件的 P3.3 READY 是上次会话中断遗留；上游负责更新，不要擅改。G02、P3.1、P3.2 已 PASS，历史证据在本分支 docs/audit/evidence/。

目标：提供 P3.3 集成复验与 Phase 3 全部条款的独立 G3 门禁审查证据。对照 TASKS.md Phase 3 的每项要求与验收，不能只引用现有测试通过。

允许：只读检查仓库源码、历史 diff、已有报告；npm ci、npm run typecheck、npm test、npm run build；在 /tmp/diary-g3-resume-evidence/ 新建合成反例、日志和报告。构建产生的 ignored 文件允许。不得修改任何 tracked 源码、测试、调度状态，不得提交、merge、push、发布、读写真实 Vault，不访问实时天气/地理编码接口。npm 依赖安装可联网。Python 如需使用仅 uv。

执行：
1. 核实 SHA、工作区、Node/npm；保存初始状态。执行上述四项检查，分别保存 npm-ci.txt/typecheck.txt/tests.txt/build.txt 与退出码；记录 main.js SHA256。
2. 全面审查 Phase 3：接口 capability/独立日期范围、HTTP/结构/单位/时间戳校验、设备与地点时区/DST、并发上限/超时迟到槽位、400/429/500与 Retry-After、重试/取消/去重/TTL/LRU、城市身份/别名/后台歧义/旧缓存恢复、HTTPS白名单与日志隐私、Phase 0–2 回归。
3. 独立构造关键反例并记录命令与输出，现有测试本身不构成全部独立证据。重点复核 P3.3 旧 QA 的两项观察：无效配置延迟迁移后选城市可绕过备份/迁移版本不变量；冲突/回滚缺少 UI 入口。结合完整 Phase 3 合同判定是否阻断 G3，不因上一单项 QA 判非阻断就忽略阶段门禁。
4. 输出 verdict.json 与 report.md，包含 reviewed_sha、verdict PASS/FAIL/BLOCKED、每项 acceptance 的证据、checks command/exit_code/result/evidence、blocking_findings 带复现与严重性、nonblocking notes、未执行项目。不得虚构网络/移动端验证。检查最终 tracked git status 未被修改。

若发现缺陷只报告，不修复；上游将单独派发 Worker 定向返工。无需产品决策时不要停下来问用户。最终只交合同要求的报告。
