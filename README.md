# Diary Weather & China AQI

为 Obsidian 日记填充天气与中国国标 AQI，无需 API Key。支持中文属性、自定义模板、历史日期查询和批量补全。

**当前版本：[0.2.0](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.0)** · Obsidian **1.5.0+** · MIT

0.1.0 已回传 Linux、Android、iOS 实机验证通过；0.2.0 新增的行政区选择与搜索改动尚未做实机 UI 验证。Windows、macOS 及具体系统版本未单独验证。

## 安装

1. 从 [0.2.0 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.0) 下载 `main.js`、`manifest.json`、`styles.css`。
2. 在 Vault 中创建 `.obsidian/plugins/diary-weather-china-aqi/`，把三个文件直接放进去。
3. 重启 Obsidian，在 **设置 → 第三方插件** 中关闭受限模式并启用 **Diary Weather & China AQI**。

Linux 文件管理器可按 `Ctrl+H` 显示 `.obsidian` 隐藏文件夹。移动端使用同样的插件目录结构。插件尚未上架社区插件目录，请通过 Release 手动安装。

## 快速开始

在插件设置中按省份 / 城市 / 区县选择，或按中文名、拼音搜索城市，然后打开一篇日记，例如：

```markdown
---
日期: "2026-12-03"
地点: 上海
心情: 平静
---

今天的日记正文。
```

将示例日期改成实际日记日期。在命令面板执行 **填充当前笔记的天气与 AQI**，插件会在有有效数据时补充 `天气` 和 `AQI` 属性，保留正文和已有值。

- 日期优先取配置的 Frontmatter 日期字段，否则按文件名解析，默认格式为 `YYYY-MM-DD`。
- 地点优先取笔记属性，否则使用默认城市。城市有歧义时会跳过，需要在设置中手动选择。
- 天气与 AQI 分别获取：一项失败不影响另一项；无有效 AQI 时不会写入 `0` 或占位值。

## 功能

- **天气与历史查询**：根据目标日期选择预报或历史天气接口；实际可用范围取决于上游服务。
- **本地行政区选择**：内置中国大陆省 / 地级 / 区县索引（GeoNames ADM1–ADM3，约 3200 条），中文名、拼音和别名在本地匹配，选择到县级不需要联网；港澳台与海外地点使用名称搜索回退。内置索引未命中时才回退到 Open-Meteo 地理编码。
- **中国国标 AQI**：按日记日期采用 HJ 633-2026（2026-03-01 起）或 HJ 633-2012（2016-01-01 至 2026-02-28）算法，处理缺测、单位换算和首要污染物。
- **自定义字段与模板**：可修改日期、地点、天气和 AQI 属性名以及输出格式。
- **批量预览与取消**：先查看拟处理笔记、字段、冲突和请求估算，确认后逐篇处理，可中途取消。
- **新建日记自动填充**：默认关闭；观察元数据稳定后执行，无法确认模板完成时跳过，可手动重试。
- **来源记录与归档更新**：均默认关闭。记录来源后，可对符合条件的天气预报更新为历史模型数据；用户手改的值受到保护。
- **安全写入**：通过 Obsidian `processFrontMatter` 修改属性，在提交时再次检查笔记、配置和目标值；强制刷新也不会覆盖请求等待期间的新修改。

AQI 使用 Open-Meteo/CAMS 模型数据估算，**不是监测站官方实测 AQI**。历史天气可用不代表同一日期也有空气质量数据；早于 2016-01-01 的日期不提供本插件的国标 AQI 结果。

## 常用设置

| 设置 | 默认值 / 作用 |
| --- | --- |
| 日记文件夹 | 空；批量补全和新建自动填充前需配置，支持子目录。留空仍可手动处理当前笔记。 |
| 文件名日期格式 | `YYYY-MM-DD` |
| 默认城市 | 空；在设置中按省 / 市 / 区县选择，或按名称搜索。 |
| 日期 / 地点属性 | `日期` / `地点` |
| 天气 / AQI 属性 | `天气` / `AQI` |
| 天气模板 | `{{condition}}（{{tmin}}~{{tmax}}℃）` |
| AQI 模板 | `{{aqi}}（{{category}}）` |
| 新建日记自动填充 | 关闭；静默观察窗口默认 1500 ms，不保证第三方模板一定完成。 |
| 记录字段来源 | 关闭；开启后使用 `diary_weather_meta`，属性名可配置。 |
| 天气归档自动更新 | 关闭；开启时同时启用来源记录，只处理仍满足所有权与日期条件的天气记录。 |

天气模板支持 `{{condition}}`、`{{tmin}}`、`{{tmax}}`；AQI 模板支持 `{{aqi}}`、`{{category}}`、`{{primary}}`。字段名必须非空、互不重复，且不能使用危险对象键。

## 命令与使用边界

| 命令 | 行为 |
| --- | --- |
| 填充当前笔记的天气与 AQI | 补充空字段，保留已有值。 |
| 强制刷新当前笔记的天气与 AQI | 显式刷新有有效数据的天气/AQI；不授权覆盖等待期间的用户修改。 |
| 批量补全日记文件夹缺失的天气与 AQI | 只读预览，确认后逐篇复验和提交。 |
| 取消正在进行的天气与 AQI 任务 | 取消后续逻辑与写入，已完成的写入不会撤销。 |
| 更新当前笔记的归档天气来源 | 检查来源所有权、日期、地点和模板，再尝试归档更新。 |
| 采用 / 回滚 / 移除当前笔记的来源记录 | 单篇逐字段预览并确认；回滚只支持存在一层 `previous` 且当前值仍匹配的记录。 |

单笔记命令需要有活动 Markdown 笔记；取消命令仅在存在活动任务时显示。批量补全要求笔记位于目标目录内，且**文件名本身也符合日期格式**，即使 Frontmatter 已有日期。

底层请求不能物理中止，取消主要阻止后续处理与写入。`processFrontMatter` 可能调整 YAML 排版，插件不承诺属性区字节级格式不变。

## 隐私与数据来源

请求仅发往固定的 Open-Meteo 天气、归档天气、空气质量和地理编码接口，可能发送城市名、坐标、日期、时区及连接元数据；插件不上传日记正文，不包含遥测。内置省 / 市 / 区县索引在本地匹配，选择内置行政区不会触发地理编码请求；只有内置索引未命中时才联网搜索。城市缓存保存在 Vault 的插件配置中，可在设置中查看和清除。

Open-Meteo 免费公开端点限非商业用途；数据署名与许可要求独立于本插件的 MIT 代码许可证。详见[隐私说明](docs/privacy.md)与[数据来源及署名](docs/attribution.md)。

## 从源码开发

推荐使用与 CI 一致的 **Node.js 22** 和 npm：

```sh
git clone https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi.git
cd obsidian-diary-weather-china-aqi
npm ci
npm run typecheck
npm test
npm run build
npm run verify:release
```

- `npm run dev`：开发监听，生成根目录 `main.js`。
- `npm run build`：类型检查与生产打包。
- `npm test`：离线业务测试与发布工具测试；不读取实际 Vault。
- `npm run build:release`：从已提交的干净 Git 树独立构建，将插件文件、校验和及来源元数据放入 `release/`。

开发分支应提交源码、测试、锁文件和配置；构建产物、依赖目录、运行日志和本地数据不提交 Git。安装包通过 GitHub Release 提供。

## 文档

- [城市与行政区搜索](docs/city-search.md)
- [自动填充与模板等待](docs/auto-fill-readiness.md)
- [批量补全](docs/batch-fill.md)
- [任务生命周期与取消](docs/task-lifecycle.md)
- [来源记录与历史更新](docs/provenance.md)
- [备份、回滚与降级](docs/rollback-runbook.md)
- [CI](docs/ci.md)与[构建追溯](docs/release-provenance.md)
- [测试与平台覆盖](docs/testing.md)、[发布检查清单](docs/release-checklist.md)

## 许可证

[MIT](LICENSE) · Copyright (c) 2026 SyuanVenn。上游数据与 API 的使用条件见[署名说明](docs/attribution.md)。
