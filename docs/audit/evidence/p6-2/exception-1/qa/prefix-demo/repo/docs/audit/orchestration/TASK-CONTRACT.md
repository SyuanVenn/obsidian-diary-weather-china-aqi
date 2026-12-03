# 下游任务合同（上游填充后发布）
- task_id / attempt / role:
- repository / base_sha / branch / worktree:
- prerequisites（PASS 证据）:
- objective / audit IDs / TASKS.md 条款:
- allowed_paths（明确实际文件）:
- forbidden_changes:
- inputs / interface contracts / decisions:
- implementation steps:
- acceptance tests（含反例与期望结果）:
- validation commands:
- deliverables / report path:
- stop conditions / rollback:

下游只执行本任务；不修改调度状态、不合并、不发布。发现范围不足先报告，不自行扩大。不得操作真实 Vault。

## 下游返回格式
```json
{
  "task_id": "P3.1",
  "attempt": 1,
  "base_sha": null,
  "candidate_sha": null,
  "status": "BLOCKED",
  "changed_files": [],
  "checks": [{"command": "npm test", "exit_code": null, "result": "NOT_RUN", "evidence": null}],
  "acceptance": [],
  "findings": [],
  "decisions_required": [],
  "rollback": null
}
```
状态可为 CANDIDATE_READY、BLOCKED、FAILED；不得宣称最终 PASS。未执行命令 exit_code 必须为 null。日志路径必须真实存在。审查者另交 verdict PASS/FAIL/BLOCKED、审查 SHA、逐项证据、阻断发现及复现步骤。
