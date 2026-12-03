# REPAIR-001 独立复核

最终候选 `ea4efb331a3263e58f36ecd5e181e3c3a9659ba6`，候选树 `fb5bf65e68f621dccf5fab8e0d08771dfca6cf67`。独立 reviewer 对确切候选给出 PASS，差异路径及空白检查通过。

- 独立执行 `node --test .test-dist/main-settings.test.cjs .test-dist/main-lock.test.cjs .test-dist/write-safety.test.cjs`，50 项通过，退出 0。另运行离线反例，`null`、数组、空字符串、数字和布尔型的旧缓存均拒绝手动写盘，原配置及校验提示保持。
- 强刷保存目标原始值，在事务回调内复查笔记身份、来源和值。验证清空、删除、调整空白、改名、同路径换文件及互斥。无可写字段的冲突中止代表性 YAML 序列化，正常写入保留正文及未知字段。`yaml@2.9.1` 是锁定的测试依赖，生产 bundle 仍以 `obsidian` 为唯一外部运行时模块。
- 对已开始持久化的城市保存再执行无效设置修改，自动处理仍保护笔记，已持久化的城市与内存一致。手选结果准确反映保存，后续真实保存失败时保留以前的有效保存。两个 API 均失败但地点为空时仍可补默认地点。
- 根任务对最终候选从干净归档运行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`，全部退出 0，96 项测试通过。`main.js` 为 71,164 字节，SHA256 为 `2e79fe302d9f1ff6dc0de91b70011055c76a2e170926ecadc618db9e3607c143`。未运行真实 Obsidian、真实 Vault 或实时数据请求。
