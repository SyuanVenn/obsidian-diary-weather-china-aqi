# G7 人工实机验收交接

当前：G02–G6 PASS；G7 本地技术 PASS、整体 BLOCKED；G7-DOCS 最终独立审查 PASS，2/2 文档返工已用完。release_status NOT_READY。没有新发现 P1。

已完成：Node22 下393项业务测试与15项工具测试在两个时区全部通过，Node26也通过；独立102项AQI+149项合成Vault升级/取消/回滚/降级+17项反例检查全部通过。实际CI [47052895744](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47052895744) 成功、依赖审计0漏洞、六文件归档摘要核验通过。详细证据见 ../evidence/g7/attempt-1/verdict.json 与 ../evidence/g7/docs-followup/qa3/verdict.json。

## 唯一剩余原始发布门禁

TASKS.md Phase7：桌面和 iOS/Android 实机测试由有设备人员签字；未完成标 BLOCKED（针对相应平台发布）。三平台当前均未签字，自动化不得代签或推断。真实用户 Vault 不属于本次测试范围，始终禁止访问/修改；只新建合成 Vault。

## 可直接交付的材料

- [验收手册](../../manual-validation-kit.md)：D0–D9/M0–M7、预期结果和限制。
- [未签字模板](../../platform-signoff.json)：记录设备/OS/Obsidian版本、实际步骤结果、证据和本人签字；未执行项保留 NOT_EXECUTED。
- [回滚手册](../../rollback-runbook.md)：备份、条件式字段恢复、配置和插件降级限制。非阻断说明：回滚弹窗只展示字段及新旧值；日期/地点由代码复验，人工可在笔记属性核对，不是在弹窗中展示。
- [原始CI六文件产物包](../evidence/g6/remote-continuation/artifacts/zip/plugin-ci-artifacts.zip)：解压到新空目录后，只将所需插件文件安装到新合成Vault；包含许可证和可追溯元数据，非GitHub Release。

被测源码5d459ef31a10af62d3ec6f19d3823dc2911dc17b；CI的PR合并检出提交4b3160704b54f42746dae2437f8bd9e57b2d4004具有相同树abee9256c8a22b6e9ebc09820b1bba5cac38125d。main.js SHA256为16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6。产物zip SHA256为2f8814e72b67c81dd44e893aeaad5fb7f886f2ed8f79e5646c17cebfe2237ad8。文档后续集成f02c6ff0546203d36e0bf5443fa687fb36c028fa没有改变源码、测试、锁文件、工作流或插件元数据。

## 待提供的信息与限定授权

请安排至少一个目标桌面系统、iOS、Android设备持有人按手册实测并回传实际结果。需要明确允许手册[NET]步骤后才执行联网：仅公开城市上海、执行当天日期；桌面批量10篇、移动端3–5篇新建合成笔记；使用既有队列/重试边界，持续失败即停止；不读取私密位置、旧笔记或真实Vault，不改账户/模型/系统包。可选两请求独立烟雾测试另按同一批准范围明确勾选，不将该可选项发明成硬门禁。

收到真实签字后需复核证据与对应产物哈希。全部原始G7条件满足才可 READY_FOR_RELEASE；到达后停止，另需最终发布授权。当前不请求发布，也不合并、继续推送、打Tag或创建Release。远端仍为草稿PR#1，候选分支5d459ef、main0721ae9均未改变。

## 构建命令补充：其他克隆须先 fetch

用户报告直接 checkout5d459ef 时出现“无法读取树”；远端已再次核实 audit/g6-ci-candidate=5d459ef、main=0721ae9。当前克隆若未取回候选分支，不能直接 checkout 该 SHA。原手册示例省略了 fetch 前提。请在对应仓库运行以下命令（目标目录须尚不存在），使用独立 worktree 保留原工作区：

```sh
git fetch origin refs/heads/audit/g6-ci-candidate &&
git worktree add --detach ../diary-g7-build 5d459ef31a10af62d3ec6f19d3823dc2911dc17b &&
cd ../diary-g7-build &&
npm ci &&
npm run build:release
```

产物在新 worktree 的 release/。以上是给设备持有人的操作补充，未在其克隆执行，不改变 G7 实机签字状态或授权范围。
