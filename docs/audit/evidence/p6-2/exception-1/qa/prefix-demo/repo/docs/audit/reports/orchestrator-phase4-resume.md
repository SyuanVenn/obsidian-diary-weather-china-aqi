# Phase 4–7 编排续接报告

> 后续更新：维护者已明确回复“批准。”，P4.1 人工门禁在 7720b60 关闭，P4.2 已派发。以下为先前门禁停点的历史交付；当前状态见 STATE.json，批准记录见 ../evidence/p4-1/product-approval.md。

日期：2026-12-02。集成分支：`audit/phase-3-7`；独立工作树：`/tmp/diary-g02.Was4HG/integration`。

## 当前结论

G02–G3 的前置复核 PASS，REPAIR-004 PASS 并安全集成。P4.1 技术设计 PASS，但整体门禁因 D1–D9 产品决定未批准而 BLOCKED；P4.2–G7 保持 PENDING，发布状态 NOT_READY。没有将编排授权等同于产品批准。

## 前置证据

从 G02 核对至 G3/REPAIR-003：129 条索引证据无缺失；当前源码在干净环境中 165 项测试通过，G3 前七组 29 项反例在两种设备时区下通过，迁移的 13 项独立反例通过。见 [本轮复核](../evidence/resume-g02-g3/verdict.json)。

## 实现与独立审查

- REPAIR-004 针对旧缓存回滚与设置写入的竞态。首次候选的同轮顺序漏洞、第二候选的版本失效延迟都被独立 QA 拦截，没有集成。最终候选 `85f7faf` 经第三次独立 QA PASS，190 项测试、27 项顺序探针、5 项版本探针和 8 项新反例通过。见 [最终 QA](../evidence/repair-004/attempt-3/qa/verdict.json)。
- 候选中的 P1 旧笔记写入回归已修复并关闭。回滚等待不再延迟用户保存触发的配置版本失效；源字段保护仍能使过期填充返回 conflict。
- 源码集成与设计合并后，在 `3e8ecda` 执行 npm ci、typecheck、test、build，均退出 0，190 项测试通过。main.js SHA256 为 `af98c36e32a1f2089e6f08eee887555221a9721cb19a715c692f05bcdc79aec4`，与独立审查候选一致；src/test/package 树与 `85f7faf` 相同。见 [集成检查](../evidence/repair-004/integration/checks.json)。
- P4.1 设计经过两轮定向返工，五项原技术阻断及后续保存协议问题均关闭。设计候选 `8d3bf78` 技术 PASS；作者最终 amend `d4bcb1d` 只补充城市选择的 ownedKeys 定义，已另获[独立补充 PASS](../evidence/p4-1/attempt-3/ownedkeys-supplement/supplement.json)。原报告的差异方向错误保留在原报告中，由补充报告纠正。
- 最终设计内容在 `a0d554f` 集成，未修改产品源码。技术审查不代表 provenance、自动更新或配置新协议已经实现。

## 人工门禁与继续位置

请维护者审阅[一页产品确认稿](../designs/phase-4-decision-brief.md)。推荐来源记录与自动归档默认关闭，旧字段归用户，冲突不覆盖，AQI 归档不明时不自动更新，并保留现有会话级缓存回滚/重载行为。

批准后继续 P4.2，实施基线须重新取实际 HEAD；产品批准应写入 STATE.json，并关闭 P4.1 的 HUMAN_DECISION 阻塞。无需重做已经 PASS 的 G02–G3 与 REPAIR-004，但后续阶段仍须回归验证。

该确认来自 ORCHESTRATOR.md 的“禁止未经授权改变产品语义”和 QUEUE.md 的 P4.1“产品决策获批准”。Phase 6 的许可证、实际 CI 与平台实测门禁仍待相应阶段处理；没有降低要求。

## 保护边界

本轮仅本地工作树和合成数据；未操作真实 Vault，未运行实时天气/地理编码回填，未 push 或发布。用户 main 分支的未提交修改保留。没有进行移动端实机测试或真实远端 CI，不能据此声明 READY_FOR_RELEASE。

完整任务状态见 [STATE.json](../orchestration/STATE.json)，临时路径到持久化证据的对应关系见 [路径映射](../evidence/durable-path-map.json)。独立报告保持原始内容，后续事实变更由编排状态及本报告说明。
