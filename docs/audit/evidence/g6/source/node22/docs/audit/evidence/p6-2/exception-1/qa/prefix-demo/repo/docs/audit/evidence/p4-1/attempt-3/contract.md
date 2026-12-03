# P4.1 attempt3 / 第二次且最后一次自动定向返工
Worker文档修订。worktree/tmp/diary-p41-design-w3，分支audit/p4-1-design-rework-2，基线1a3acdd40112f15b1aab69a03b1703a7a10b7493。唯一允许tracked改动 docs/audit/designs/phase-4-provenance-draft.md；其余仓库只读，不改源码/测试/状态，不自调度，不push/release/真实Vault/实时API。Python仅uv。
只修 /tmp/diary-p41-review2-evidence/verdict.json 中唯一剩余阻断 P4.1-B2-R1。B1/B3/B4/B5已通过，不重写。五项上一轮方案总体保留，人工D1-D9仍pending。
当前错误：4.7.4(b)代次只在屏障commit后递增，屏障pending时用户新保存进旧代；changedUserKeys用snapshot vs live计算，用户edit已在live中使差异为空；cityChoice意图只在callback应用且不在snapshot。故屏障后请求被当stale直接丢弃，API却成功。
最小合同修订要求：
1. 屏障入队时同步预留epoch/序号，所有后续调用按调用/队列先后标记为post-barrier，失败也不可回退序号导致混淆。或采用等价明确屏障等待协议，但必须定义同步调用顺序，禁止无屏障也无条件await而令save被之后rollback抢先。
2. changedUserKeys相对lastSuccessfullyPersistedSettings（或调用者明确dirty-key+baseline），绝不用已经被UI原地修改过的实时对象作baseline；immutable保存这些键及对应意图值。
3. saveCityChoice/cacheLocation队列条目保存操作payload（alias/location/setAsDefault等）与版本资格，rebase时重放操作，不能因snapshot没有选择内容而丢它。已过期自动任务的拒绝与用户显式选择应分开。
4. 失败恢复仅恢复该事务拥有、且仍与其暂存状态匹配的字段；不得Object.assign整份旧设置覆盖并发用户新编辑。lastCommitted基线、live草稿、待提交intent各自含义明确。
5. 不因generation旧就丢弃用户显式保存/选择并报告成功；纯过期自动缓存工作可跳过，显式intent应按顺序重放或明确冲突。加3个矩阵case：rollback saveData pending时修改非cache键并saveSettings；pending时saveCityChoice；失败write期间再次编辑，重试后新edit保留。
用简明条目/时序示例把完整协议写清楚即可，不实现算法、不发散产品语义。建议对两条具体时序作纸面状态表（old/new epoch、lastCommitted、intent、lastDisk、live），验证不会丢编辑。REPAIR-004仍未集成，不假定完成。
验证 npm ci/typecheck/test/build，日志到/tmp/diary-p41-design-w3-evidence/，文档不写实现镜像测试。报告before/after断言对照，提交唯一允许文档，返回result.json task_id P4.1 attempt3/base_sha/candidate_sha/status CANDIDATE_READY|FAILED|BLOCKED/changed_files/checks/findings/decisions_required。未执行exit_code=null，不自判最终PASS。完成后停止。
