# P4.1 · 第一次定向设计返工（attempt 2）
Worker，仅修设计，不实现。worktree /tmp/diary-p41-design-w2，分支 audit/p4-1-design-rework，基线为该树启动时 HEAD（先核实记录完整 SHA）。
必读 docs/audit/evidence/p4-1/technical-review/{verdict.json,report.md} 的五项 blocking_findings，原 TASKS Phase4、当前源码与 canonical 设计 docs/audit/designs/phase-4-provenance-draft.md。
唯一允许修改路径：docs/audit/designs/phase-4-provenance-draft.md。可以在 /tmp/diary-p41-design-w2-evidence/ 写辅助报告与日志。禁止改源码/测试/状态/QUEUE/原任务书、集成分支、真实 Vault、实时API、push/release。Python仅uv。

按五项最小修订，不重写或扩展整套设计：
1. B1 默认城市：resolvedFrom 表示请求时来源；填充后已写入的地点等于 alias 即固定地点；仅地点仍为空才校验 defaultCity 未改。补默认城市→归档资格矩阵。
2. B2 队列/回滚：增加具体 settingsWrites 与世代/屏障合同，明确回滚和配置迁移前后的旧快照行为、失败恢复、不丢用户其它设置；冲突报告应在落盘成功后。REPAIR-004 正在独立分支处理既有回滚竞态，不假定已完成，其后实施要基于集成SHA复核。关于持久回滚，不擅自改变现有重载行为：提出清晰且安全的跨重载 version/backup/rollback-state 不变量作为待维护者批准的设计建议，或严格说明保留当前行为下什么保证能成立、哪些不成立；把产品选择列入现有决策章节，不自称已获授权。补 QA-NB-1..4 用例。
3. B3 真实基线：删除正文内所有“unknown keys仍丢失/REPAIR-003未完成”的过时结论；现已PASS并集成ca031272，未知键由加载流程安全保留，copySettings原本spread；更新摘要、3.6、4.7.2/4.9.3、7.1，不仅追加注记。保留历史事实可标原始基线观察。
4. B4 no WebCrypto：明确所有 required identity/template digest 的跨平台降级，不暴露明文坐标、不用易碰撞hash冒充强身份。推荐采用经过测试的纯TypeScript SHA-256作为crypto.subtle不可用时的等价纯函数后备（无Node运行时依赖），精确值/模板快照仍辅助比对；设计准确说明性能/测试。此为实现建议而非现在添加代码。身份digest输入明确包含 cityIdentityKey + timezone，现cityIdentityKey本身不含timezone，文档保持一致。补no-crypto已知向量、无坐标泄漏用例。
5. B5 旧笔记采用：相等不证明原来源；新增 provenanceOrigin observed/adopted-match、adoptedAt 与 matchedAgainst（fresh fetch事实）；旧作者/原始来源仍unknown，后续自动更新只在明确用户已授权采用后根据被采用记录判断，不伪造原始历史。推荐默认不提供批量采用；无需为了完成Phase4执行真实旧笔记迁移。补E6/E7标记和非匹配场景。

保留产品推荐默认（来源记录关闭、自动更新关闭、碰撞保护、AQI保守不自动更新），不得自判用户批准。可以明确自动更新触发/日志脱敏等review非阻断缺口，最小范围具体化，不增加未经批准产品功能。
每个发现提供修订前后文档断言对照；文档变更无需编写伪装实现的测试。按合同运行 npm ci/typecheck/test/build 并保存真实退出码到 /tmp/diary-p41-design-w2-evidence/；只提交允许文档候选，返回 result.json task_id P4.1/attempt2/base_sha/candidate_sha/status CANDIDATE_READY|FAILED|BLOCKED/changed_files/checks/findings/decisions_required，Worker不可自判PASS。完成停止，独立Reviewer后续验证。
