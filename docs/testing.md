# 测试与平台覆盖

开发环境推荐 Node.js 22。使用 `npm ci` 安装锁定依赖后执行：

```sh
npm run typecheck
npm test
TZ=America/Los_Angeles npm test
npm run build
npm run verify:release
```

测试默认离线，使用代表性的 Obsidian mock、假时间、延迟 Promise 与合成笔记，不读取个人 Vault。

当前测试包括 401 项业务测试和 15 项发布工具测试，覆盖 AQI 标准与缺测、API 校验与限流、配置迁移、写入冲突、来源所有权、自动填充、批量预览、取消、内置省/市/区县索引与中文搜索及发布目录安全。内置索引测试只读取提交的 `src/data/chinaDivisions.json`，不需要下载 GeoNames dump，也不访问网络。

0.1.0 另外经过独立检查，包括 102 项 AQI 检查、149 项合成 Vault 升级/取消/回滚/降级检查与 17 项反例。0.2.0 发布时执行了类型检查、401 项业务测试、15 项发布工具测试、默认与 America/Los_Angeles 时区测试、生产构建和发布校验；新增的行政区选择与搜索改动在当时尚未做真实 Obsidian 实机 UI 验证。合成测试不等同于真实 Obsidian 的 YAML 排版、UI、同步或设备性能验证。

0.2.0 发布后，维护者报告在 Obsidian 1.15.1 桌面端与 Android 端完成了人工核查，结果均通过；具体设备、桌面操作系统、逐项记录和原始日志未提供。0.2.1 修正插件显示名称，发布前按 CI 命令重新验证构建和离线测试。

维护者已回传 Linux 桌面、Android、iOS 实机清单通过；未提供具体设备、系统/Obsidian 版本或截图，不声称 Windows/macOS 或所有系统版本已实测。

需要重现实机行为时，请先在新的合成 Vault 安装发布附件，用明确日期、公开城市和少量笔记检查安装、填充、自定义模板、离线失败、取消、卸载重载及来源记录；不要直接对个人笔记执行批量回填。
