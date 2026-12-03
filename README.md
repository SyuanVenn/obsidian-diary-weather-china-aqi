# Diary Weather & China AQI

[![Latest release](https://img.shields.io/github/v/release/SyuanVenn/obsidian-diary-weather-china-aqi?style=flat-square)](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases)
[![Obsidian](https://img.shields.io/badge/Obsidian-1.5.0%2B-7C3AED?style=flat-square)](https://obsidian.md)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

在 Obsidian 里写日记时，天气和 AQI 往往是最容易空着的两行。这个插件把它们交给一条命令：选好城市，打开日记，执行填充，属性就补上了。

数据来自 Open-Meteo，AQI 按中国国标计算，不需要 API Key。桌面端和移动端都能用。

---

## ✨ 为什么用它

- **不用申请 API Key**：安装、选城市，然后直接开始用。
- **中文地名直接选**：内置中国大陆省 / 市 / 区县索引，选到县级不需要联网；也支持按中文名、拼音或别名搜索。
- **AQI 按国标算**：根据日记日期采用 HJ 633-2026 或 HJ 633-2012，处理缺测、单位换算和首要污染物，不是随手拿一个数字糊上去。
- **写入有分寸**：只补空字段，保留正文和已有值；强制刷新也会保护请求等待期间你自己改过的内容。
- **默认很安静**：自动填充、来源记录和归档更新默认关闭，需要时再打开。

## 🚀 安装

插件还没有上架 Obsidian 社区插件目录，目前需要手动安装。

1. 从 [0.2.0 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.0) 下载 `main.js`、`manifest.json` 和 `styles.css`。
2. 在 Vault 中创建 `.obsidian/plugins/diary-weather-china-aqi/`，把三个文件直接放进去。
3. 重启 Obsidian，进入 **设置 → 第三方插件**，关闭受限模式并启用 **Diary Weather & China AQI**。

> [!IMPORTANT]
> 升级时同样替换这三个文件即可，`data.json` 里保存的插件设置和城市缓存不用动。

Linux 文件管理器可按 `Ctrl+H` 显示 `.obsidian` 隐藏文件夹；移动端使用相同的插件目录结构。

## ⚡ 快速开始

先在插件设置里选一个默认城市。可以按省份 / 城市 / 区县逐级选择，也可以直接搜索中文名或拼音。

然后打开一篇日记，Frontmatter 大致长这样：

```markdown
---
日期: "2026-12-03"
地点: 上海
心情: 平静
---

今天的日记正文。
```

把日期换成实际日期。执行命令面板里的 **填充当前笔记的天气与 AQI**，插件会在有有效数据时补上 `天气` 和 `AQI`：

```markdown
---
日期: "2026-12-03"
地点: 上海
心情: 平静
天气: 多云（18~25℃）
AQI: 42（优）
---
```

具体数值和文案取决于当天数据与你的模板设置。填充时遵循几条规则：

- **日期**：优先读取设置的 Frontmatter 日期字段，读不到再按文件名解析，默认格式为 `YYYY-MM-DD`。
- **地点**：优先读取笔记里的地点属性，没有就用默认城市；城市名有歧义时跳过，请在设置里明确选择。
- **互不影响**：天气与 AQI 分开请求，一项失败不会拖累另一项；没有有效 AQI 时不会写入 `0` 之类的占位值。

## 🧩 功能

- **天气与历史查询**：按目标日期自动选择预报或历史接口，补旧日记也能用。实际可用范围取决于上游服务。
- **本地行政区索引**：内置约 3200 条中国大陆省 / 地级 / 区县条目（GeoNames ADM1–ADM3），本地匹配中文名、拼音和别名。港澳台及海外地点走名称搜索，索引未命中时才回退到 Open-Meteo 地理编码。
- **自定义字段与模板**：日期、地点、天气、AQI 的属性名和输出格式都可以改，方便接入已有日记模板。
- **批量补全**：先只读预览待处理笔记、字段、冲突和请求估算，确认后逐篇复核再写入，中途可以取消。
- **新建日记自动填充**：默认关闭。等元数据稳定后执行，无法确认模板是否完成时跳过，之后仍可手动补。
- **来源记录与归档更新**：均默认关闭。记录来源后，可以把符合条件的天气预报更新为历史模型数据；你手改过的值不会被动。
- **安全写入**：通过 Obsidian 的 `processFrontMatter` 修改属性，提交前再次检查笔记、配置和目标值。

## 🧭 几种常见用法

- **每天一篇日记**：设置日记文件夹并打开「新建日记时自动填充」，新建当天日记后天气和 AQI 会自动补上。
- **补一批旧日记**：把日记放进同一个文件夹，执行批量补全。先看预览，确认没问题再执行。
- **旅行或异地日记**：在单篇笔记的 `地点` 属性里写城市名，插件会优先用笔记里的地点，而不是默认城市。
- **想追溯数据来源**：打开「记录字段来源」，在笔记里保存来源、日期和地点身份摘要；之后可按需回滚或移除。

## ⚙️ 常用设置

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

## 🛠️ 命令

| 命令 | 行为 |
| --- | --- |
| 填充当前笔记的天气与 AQI | 补充空字段，保留已有值。 |
| 强制刷新当前笔记的天气与 AQI | 显式刷新有有效数据的天气 / AQI；不会覆盖请求等待期间的新修改。 |
| 批量补全日记文件夹缺失的天气与 AQI | 只读预览，确认后逐篇复验并提交。 |
| 取消正在进行的天气与 AQI 任务 | 阻止后续处理与写入，已完成的写入不会撤销。 |
| 更新当前笔记的归档天气来源 | 检查来源所有权、日期、地点和模板后，尝试更新为历史数据。 |
| 采用 / 回滚 / 移除当前笔记的来源记录 | 单篇逐字段预览并确认；回滚只支持存在一层 `previous` 且当前值仍匹配的记录。 |

单笔记命令需要有活动的 Markdown 笔记；取消命令只在存在活动任务时出现。批量补全要求笔记位于目标文件夹内，并且**文件名本身符合日期格式**，即使 Frontmatter 里已经有日期。

## ⚠️ 使用前须知

- **AQI 是估算值**：基于 Open-Meteo / CAMS 模型数据，不是监测站官方实测 AQI。历史天气可用，不代表同一天也有空气质量数据。
- **2016 年以前的日期没有国标 AQI 结果**：插件从 2016-01-01 起提供 AQI，更早的日记只补天气。
- **取消不是瞬停**：底层请求无法物理中止，取消主要阻止后续处理与写入；已经提交的修改和已经落盘的缓存不会回滚。
- **YAML 排版可能变化**：`processFrontMatter` 可能调整属性区格式，插件不承诺字节级不变。
- **平台验证范围有限**：0.1.0 在 Linux、Android、iOS 上做过实机验证；0.2.0 新增的行政区选择与搜索改动尚未做实机 UI 验证。Windows、macOS 及具体系统版本未单独验证。

## 🔒 隐私与数据

请求只发往固定的 Open-Meteo 天气、历史天气、空气质量和地理编码 HTTPS 接口，可能发送城市名、坐标、日期、时区及连接元数据。插件不上传日记正文，不包含遥测和广告。

内置省 / 市 / 区县索引在本地匹配，选择内置行政区不会触发地理编码请求；只有索引未命中时才联网搜索。城市缓存保存在 Vault 的插件配置中，可以在设置里逐个查看和删除。

Open-Meteo 的免费公开端点限非商业用途，数据署名与许可要求独立于本插件的 MIT 代码许可证。详见[隐私说明](docs/privacy.md)与[数据来源及署名](docs/attribution.md)。

## 💻 从源码开发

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
- `npm test`：离线业务测试与发布工具测试，不读取实际 Vault。
- `npm run build:release`：从已提交的干净 Git 树独立构建，将插件文件、校验和及来源元数据放入 `release/`。

提交源码、测试、锁文件和必要文档；构建产物、依赖目录、运行日志和本地数据留在 Git 之外。

## 📚 文档

- [城市与行政区搜索](docs/city-search.md)
- [自动填充与模板等待](docs/auto-fill-readiness.md)
- [批量补全](docs/batch-fill.md)
- [任务生命周期与取消](docs/task-lifecycle.md)
- [来源记录与历史更新](docs/provenance.md)
- [备份、回滚与降级](docs/rollback-runbook.md)
- [CI](docs/ci.md)与[构建追溯](docs/release-provenance.md)
- [测试与平台覆盖](docs/testing.md)、[发布检查清单](docs/release-checklist.md)

## 📄 许可证

[MIT](LICENSE) · Copyright (c) 2026 SyuanVenn。上游数据与 API 的使用条件见[署名说明](docs/attribution.md)。
