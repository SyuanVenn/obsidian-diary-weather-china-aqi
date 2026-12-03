# READY_FOR_RELEASE

状态：**READY_FOR_RELEASE**。G02–G7 全部 PASS，A01–A17 已逐项独立验收，无阻断发现。流水线已停止；本次没有正式发布、合并、追加推送、打 Tag、创建 GitHub Release 或社区提交。

截至 2026-12-03，G7 全部本地技术门禁与三平台人工验收均已完成。独立技术审查在 5d459ef31a10af62d3ec6f19d3823dc2911dc17b 上确认 393 项 TypeScript 与 15 项工具测试在 Node 22 两种时区及 Node 26 下通过，另有 102 项 AQI、149 项合成 Vault 升级/取消/回滚/降级及 17 项反例检查通过；G6 实际远端 CI（run 47052895744）在该提交上成功，产物摘要与 main.js 哈希一致。维护者本人报告并确认：Linux 桌面 D0–D9、iOS M0–M7、Android M0–M7 均核验通过，各项功能无异常。

上述实机结论为维护者本人在自有设备上的直接陈述，记录于 docs/audit/evidence/g7/manual/user-return.json 与 desktop-confirmation.json，未提供设备型号、OS/Obsidian 版本、截图或用户自行测量的产物哈希；安装产物与 5d459ef 的对应关系依据会话中的构建/安装指引，未做设备侧哈希取证。桌面覆盖仅为 Linux，未声称 Windows/macOS 或未测试系统版本。项目因此可标记为 READY_FOR_RELEASE 候选；正式 Git tag、GitHub Release 与社区提交仍需维护者另行明确授权，本次未执行任何发布动作。

## 候选与产物

- 产品源码：5d459ef31a10af62d3ec6f19d3823dc2911dc17b。
- 最终闭环独立审查提交：4848192aa1406a70e63f3299a30a2f1ae44e50d7；后续仅更新审计/验收状态文档。
- [最终独立判定](../evidence/g7/final-closure/reviewer/verdict.json)、[报告](../evidence/g7/final-closure/reviewer/report.md)。
- [CI产物包](../evidence/g6/remote-continuation/artifacts/zip/plugin-ci-artifacts.zip)：六文件归档，非正式Release，SHA256 2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8。
- main.js SHA256：16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6。
- 当前版本0.1.0，最低Obsidian1.5.0，MIT / Copyright(c)2026SyuanVenn，isDesktopOnly保持false。

## 证据与实际限制

[平台记录](../../platform-signoff.json)如实转录维护者在会话中的实测声明。设备型号、系统/Obsidian版本、截图、设备侧产物哈希未提供，未补造。桌面只声明Linux，不声称Windows/macOS测试。原始模型估算及覆盖不足、网络逻辑取消不终止已发请求、processFrontMatter可能重排YAML、条件式单层回滚等限制继续适用；详细见[独立报告](../evidence/g7/final-closure/reviewer/report.md)、[隐私文档](../../privacy.md)、[回滚手册](../../rollback-runbook.md)。本地provenance是非加密元数据；手动release-build/Sigstore未执行且未声称通过。

回滚手册N1为非阻断表述问题：弹窗展示字段和新旧值；日期/地点由代码复验，人工应在笔记属性核对。历史BLOCKED/FAIL报告保持原样，最终PASS由闭环报告承接。真实用户Vault、Sync、额外实时API访问均未由Agent执行；用户自己的实测回传不授权Agent新增此类操作。

正式发布仍需维护者另行明确授权。READY_FOR_RELEASE表示已完成既定整改与验收，不表示已经发布。
