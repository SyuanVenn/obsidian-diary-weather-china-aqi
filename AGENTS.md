# AGENTS.md

## 开发入口

- 这是用 TypeScript 编写的 Obsidian 天气与中国 AQI 插件。用户行为和默认设置以 [README](README.md) 与现有实现为准。
- `src/main.ts` 管理插件生命周期和命令，`src/core/` 处理 AQI、笔记写入、批量任务和来源记录。`src/api/` 管理 Open-Meteo 请求与队列，`src/ui/` 存放界面，`test/` 存放离线测试。
- 使用与 CI 一致的 Node.js 22，依赖通过 `npm ci` 安装。插件无需 Python。Linux 上如需运行 Python 辅助脚本，一律用 `uv run`，包括纯标准库脚本。临时依赖用 `uv run --with`，项目依赖用 `uv add`。禁止使用 pip、pipx、conda 或 `sudo` 安装 Python 包，也不要修改系统 Python。`uv` 不可用时先询问维护者。

## 行为与数据保护

- 用 Obsidian 的 `processFrontMatter` 写属性，保留笔记正文和非目标属性。提交时复核文件身份、任务状态和已有值。普通填充只补空字段，强制刷新也要保留请求等待期间的用户修改。
- 批量预览保持只读且不发网络请求，确认后逐篇复核再写入。取消和卸载后阻止后续写入，已提交的修改按实际结果报告。沿用现有任务令牌、文件锁和来源所有权检查。
- 保持现有中文默认属性、可配置模板和旧配置兼容。自动填充、来源记录和天气归档更新默认关闭。旧笔记不自动迁移，缺少有效 AQI 时不写入 `0` 作为占位值。
- 网络请求通过 Obsidian `requestUrl` 和现有队列访问固定的 Open-Meteo HTTPS 端点。保持插件运行时无 Node.js 专属依赖，不上传笔记正文或新增遥测。AQI 按适用日期选择国标，文档应明确结果来自模型估算。详见 [隐私与数据流](docs/privacy.md) 和 [数据来源与许可](docs/attribution.md)。
- AI 代理的测试使用合成 Vault 或测试桩，不读取或改写真实用户 Vault。需要真实 Open-Meteo 联网测试时，先取得维护者授权，并使用公开城市和最小请求量。

## 验证与交付

- 小改动按影响范围验证。纯文档改动检查链接、示例和命令即可。代码改动运行 `npm run typecheck` 和相关测试，使用 `npm test` 跑完整离线套件。修改日期、时区或请求时间逻辑时补跑 `TZ=America/Los_Angeles npm test`。
- 涉及打包、工作流、版本或发布产物时，按 [CI 说明](docs/ci.md) 执行 `npm run build`、`npm run verify:release` 和适用检查。从已提交的干净 Git 树运行 `npm run build:release` 可生成待核验的发布产物。
- 提交源码、测试、锁文件和必要文档。依赖目录、构建产物、测试输出、日志、审计过程文件和本地插件数据留在 Git 之外。保留已有用户改动，发布验证可使用独立工作区。
- 推送、打标签、发布 GitHub Release 或提交到 Obsidian 社区目录前，确认维护者已授权对应操作。版本、许可证和平台支持范围由维护者决定。正式发布遵循 [发布检查清单](docs/release-checklist.md)，只报告实际执行过的测试和平台验证。
