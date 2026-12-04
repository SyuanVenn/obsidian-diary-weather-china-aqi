# Diary Weather with China AQI

[![Latest release](https://img.shields.io/github/v/release/SyuanVenn/obsidian-diary-weather-china-aqi?style=flat-square)](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases)
[![Obsidian](https://img.shields.io/badge/Obsidian-1.5.0%2B-7C3AED?style=flat-square)](https://obsidian.md)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

Diary Weather with China AQI fills the weather and air-quality lines that are easy to leave blank in a daily note. Choose a city, open a diary note, run one command, and the plugin writes the values into the note's frontmatter. Data comes from Open-Meteo, AQI is calculated with the Chinese national standards, and no API key is required. It works on desktop and mobile.

The plugin's settings and command names are currently in Chinese. They are quoted below exactly as they appear in Obsidian.

中文说明见下方 [中文说明](#中文说明)。

## Features

- **No API key.** Install the plugin, choose a city, and start using it.
- **Built-in mainland China administrative index.** About 3,200 province / prefecture / county entries (GeoNames ADM1–ADM3). Selecting or searching within the index works offline and accepts Chinese names, pinyin, and aliases.
- **AQI by Chinese national standard.** Uses HJ 633-2026 or HJ 633-2012 according to the note's date, including missing-data handling, unit conversion, and primary pollutant. Results are model estimates, not official monitoring-station readings.
- **Careful frontmatter writes.** Normal fills only add empty fields and preserve the note body and existing values. A forced refresh still protects edits you make while a request is in flight.
- **Historical and forecast weather.** The plugin chooses the appropriate Open-Meteo endpoint for the note's date, so older diary entries can be filled too.
- **Batch fill with a read-only preview.** Review the affected notes, fields, conflicts, and request estimate before confirming. You can cancel before writes are committed.
- **Optional automation.** Auto-fill on new diary creation, provenance recording, and weather-archive updates are all disabled by default.
- **Configurable fields and templates.** Change the frontmatter property names and output formats to match an existing diary template.

## Requirements

- Obsidian **1.5.0** or later.
- Desktop or mobile Obsidian.
- An internet connection for weather, AQI, and geocoding requests.
- No Open-Meteo account or API key.

Building from source additionally requires **Node.js 22** and npm; the plugin itself has no Node.js runtime dependency.

## Installation

Install [Diary Weather with China AQI from the Obsidian Community Plugins directory](https://community.obsidian.md/plugins/diary-weather-china-aqi):

1. Open **Settings → Community plugins** and turn on community plugins if needed.
2. Select **Browse**, search for **Diary Weather with China AQI**, then select **Install**.
3. Select **Enable** to start using the plugin.

To install manually instead, download `main.js`, `manifest.json`, and `styles.css` from the [0.2.4 release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.4), place them in your vault's `.obsidian/plugins/diary-weather-china-aqi/` folder, then restart Obsidian and enable the plugin. For a manual upgrade, replace those three files; your settings and city cache in `data.json` are left untouched.

On Linux file managers, press `Ctrl+H` to show the hidden `.obsidian` folder. Mobile vaults use the same plugin directory layout. Only these three files are plugin install assets; the repository's `LICENSE`, `provenance.json`, and `SHA256SUMS.txt` are not part of the plugin installation.

## Usage

### 1. Choose a city

Open the plugin settings and find **默认城市** (Default city), then click **选择城市** (Select city). The city dialog has two tabs:

- **按行政区选择** (Select by administrative division): choose a province, then a city, then optionally a county. The county list includes **使用城市本级** (Use the city level), which uses the city's own coordinates. This tab covers mainland China only; Hong Kong, Macau, Taiwan, and overseas locations use name search.
- **按名称搜索** (Search by name): enter a Chinese name, pinyin, or English name. The plugin checks the built-in administrative index first and only calls Open-Meteo geocoding when there is no local match. Local results are confirmed back in the administrative-division tab. There is also a **使用 Open-Meteo 网络搜索** (Use Open-Meteo web search) button for places outside the index.

The **缓存名称** (Cache name) field is the name stored for the city. The note's `地点` (Location) property must match this cached name. By default the selected administrative name is used.

### 2. Prepare a diary note

Open a Markdown note with frontmatter like this:

```markdown
---
日期: "2026-12-03"
地点: 上海
心情: 平静
---

今天的日记正文。
```

Replace the date with the actual date. `日期` and `地点` are the default property names; both can be changed in settings.

### 3. Fill the note

Run the command **填充当前笔记的天气与 AQI** (Fill weather and AQI for the current note) from the command palette. When valid data is available, the plugin adds `天气` and `AQI`:

```markdown
---
日期: "2026-12-03"
地点: 上海
心情: 平静
天气: 多云（18~25℃）
AQI: 42（优）
---
```

The exact values and wording depend on the day's data and your template settings. Filling follows these rules:

- **Date:** read from the configured date property first, then parsed from the filename. The default filename format is `YYYY-MM-DD`.
- **Location:** read from the note's location property first; otherwise use the default city. An ambiguous city name is skipped, so choose it explicitly in settings.
- **Independent requests:** weather and AQI are fetched separately, so one failure does not block the other. A missing valid AQI is never written as a placeholder such as `0`.

For a new daily note, you can enable **新建日记时自动填充** (Auto-fill on new diary creation) after setting a diary folder. For an existing folder of notes, use the batch command: it shows a read-only preview first, re-checks each note before writing, and can be cancelled.

## Commands

Command names are shown in Chinese in Obsidian.

| Command | Behavior |
| --- | --- |
| 填充当前笔记的天气与 AQI | Fill empty weather/AQI fields; preserve existing values. |
| 强制刷新当前笔记的天气与 AQI | Explicitly refresh weather/AQI with valid data; does not overwrite edits made while the request was pending. |
| 批量补全日记文件夹缺失的天气与 AQI | Read-only preview, then re-check and commit note by note. |
| 取消正在进行的天气与 AQI 任务 | Stop further processing and writes; completed writes are not undone. |
| 更新当前笔记的归档天气来源 | Check provenance ownership, date, location, and template, then try to update to historical data. |
| 采用当前笔记旧字段的来源记录（预览后确认） | Adopt legacy provenance after a per-field preview. |
| 回滚当前笔记的来源记录（预览后确认） | Roll back only when a single `previous` layer exists and the current value still matches. |
| 移除当前笔记的来源记录（预览后确认） | Remove provenance after confirmation. |

Single-note commands require an active Markdown note. The cancel command appears only while a task is active. Batch fill requires notes to be inside the configured diary folder and their **filenames** to match the date format, even when frontmatter already contains a date.

## Settings

| Setting | Default / effect |
| --- | --- |
| 日记文件夹 (Diary folder) | Empty. Required for batch fill and auto-fill on new notes; subdirectories are supported. Manual single-note commands still work when empty. |
| 文件名日期格式 (Filename date format) | `YYYY-MM-DD` |
| 默认城市 (Default city) | Empty. Select by province / city / county or search by name. |
| 日期 / 地点 (Date / Location properties) | `日期` / `地点` |
| 天气 / AQI (Weather / AQI properties) | `天气` / `AQI` |
| 天气模板 (Weather template) | `{{condition}}（{{tmin}}~{{tmax}}℃）` |
| AQI 模板 (AQI template) | `{{aqi}}（{{category}}）` |
| 新建日记时自动填充 (Auto-fill on create) | Off. The quiet observation window defaults to 1500 ms and cannot guarantee that a third-party template has finished. |
| 记录字段来源 (Record field provenance) | Off. When enabled, uses `diary_weather_meta`; the property name is configurable. |
| 天气归档自动更新 (Auto-update weather archive) | Off. Enabling it also enables provenance and only touches weather records that still satisfy ownership and date conditions. |

Weather templates support `{{condition}}`, `{{tmin}}`, and `{{tmax}}`; AQI templates support `{{aqi}}`, `{{category}}`, and `{{primary}}`. Property names must be non-empty, unique, and safe to use as object keys.

## Privacy and data

Requests go only to fixed Open-Meteo HTTPS endpoints for weather, historical weather, air quality, and geocoding. Depending on the request, the plugin may send a city name, coordinates, date, timezone, and connection metadata. It does not upload note bodies and contains no telemetry or advertising.

Selecting a built-in administrative division is resolved locally and does not trigger a geocoding request; only a name search that misses the local index performs a network lookup. The city cache is stored in the vault's plugin data and can be viewed and deleted entry by entry in settings.

Open-Meteo's free public endpoints are for non-commercial use. Data attribution and licensing are separate from this plugin's MIT source-code license. See [Privacy](docs/privacy.md) and [Data sources and attribution](docs/attribution.md).

> [!IMPORTANT]
> AQI values are estimated from Open-Meteo / CAMS model data, not official monitoring-station measurements. AQI is available from 2016-01-01; earlier notes receive weather only.

## Development

Use **Node.js 22** and npm, matching CI:

```sh
git clone https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi.git
cd obsidian-diary-weather-china-aqi
npm ci
npm run typecheck
npm test
npm run build
npm run verify:release
```

- `npm run dev`: watch mode, writes `main.js` to the repository root.
- `npm run build`: typecheck and production bundle.
- `npm test`: offline tests and release-tooling tests; does not read a real vault.
- `npm run build:release`: clean archive build from a committed Git tree; stages plugin files, checksums, and provenance metadata into `release/`.

Commit source, tests, lockfiles, and necessary documentation. Keep build outputs, dependency directories, logs, and local plugin data out of Git.

## Documentation

- [City and administrative-division search](docs/city-search.md)
- [Auto-fill and template readiness](docs/auto-fill-readiness.md)
- [Batch fill](docs/batch-fill.md)
- [Task lifecycle and cancellation](docs/task-lifecycle.md)
- [Provenance and archive updates](docs/provenance.md)
- [Backup, rollback, and downgrade](docs/rollback-runbook.md)
- [CI](docs/ci.md) and [build provenance](docs/release-provenance.md)
- [Testing and platform coverage](docs/testing.md), [release checklist](docs/release-checklist.md)

## License

[MIT](LICENSE) · Copyright (c) 2026 SyuanVenn. Upstream data and API terms are covered in [Attribution](docs/attribution.md).

---

## 中文说明

在 Obsidian 里写日记时，天气和 AQI 往往是最容易空着的两行。这个插件把它们交给一条命令：选好城市，打开日记，执行填充，属性就补上了。

数据来自 Open-Meteo，AQI 按中国国标计算，不需要 API Key。桌面端和移动端都能用。

### ✨ 为什么用它

- **不用申请 API Key**：安装、选城市，然后直接开始用。
- **中文地名直接选**：内置中国大陆省 / 市 / 区县索引，选到县级不需要联网；也支持按中文名、拼音或别名搜索。
- **AQI 按国标算**：根据日记日期采用 HJ 633-2026 或 HJ 633-2012，处理缺测、单位换算和首要污染物，不是随手拿一个数字糊上去。
- **写入有分寸**：只补空字段，保留正文和已有值；强制刷新也会保护请求等待期间你自己改过的内容。
- **默认很安静**：自动填充、来源记录和归档更新默认关闭，需要时再打开。

### 🚀 安装

插件已上架 [Obsidian 社区插件目录](https://community.obsidian.md/plugins/diary-weather-china-aqi)，可以直接安装：

1. 打开 **设置 → 第三方插件**，按提示启用社区插件。
2. 点击 **浏览**，搜索 **Diary Weather with China AQI**，然后点击 **安装**。
3. 点击 **启用**，即可在插件设置中选择城市。

也可以手动安装：从 [0.2.4 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.4) 下载 `main.js`、`manifest.json` 和 `styles.css`，放入 Vault 的 `.obsidian/plugins/diary-weather-china-aqi/` 文件夹，重启 Obsidian 后启用插件。手动升级时替换这三个文件即可，`data.json` 中的设置和城市缓存不用动。

Linux 文件管理器可按 `Ctrl+H` 显示 `.obsidian` 隐藏文件夹；移动端使用相同的插件目录结构。

### ⚡ 快速开始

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

### 🧩 功能

- **天气与历史查询**：按目标日期自动选择预报或历史接口，补旧日记也能用。实际可用范围取决于上游服务。
- **本地行政区索引**：内置约 3200 条中国大陆省 / 地级 / 区县条目（GeoNames ADM1–ADM3），本地匹配中文名、拼音和别名。港澳台及海外地点走名称搜索，索引未命中时才回退到 Open-Meteo 地理编码。
- **自定义字段与模板**：日期、地点、天气、AQI 的属性名和输出格式都可以改，方便接入已有日记模板。
- **批量补全**：先只读预览待处理笔记、字段、冲突和请求估算，确认后逐篇复核再写入，中途可以取消。
- **新建日记自动填充**：默认关闭。等元数据稳定后执行，无法确认模板是否完成时跳过，之后仍可手动补。
- **来源记录与归档更新**：均默认关闭。记录来源后，可以把符合条件的天气预报更新为历史模型数据；你手改过的值不会被动。
- **安全写入**：通过 Obsidian 的 `processFrontMatter` 修改属性，提交前再次检查笔记、配置和目标值。

### 🧭 几种常见用法

- **每天一篇日记**：设置日记文件夹并打开「新建日记时自动填充」，新建当天日记后天气和 AQI 会自动补上。
- **补一批旧日记**：把日记放进同一个文件夹，执行批量补全。先看预览，确认没问题再执行。
- **旅行或异地日记**：在单篇笔记的 `地点` 属性里写城市名，插件会优先用笔记里的地点，而不是默认城市。
- **想追溯数据来源**：打开「记录字段来源」，在笔记里保存来源、日期和地点身份摘要；之后可按需回滚或移除。

### ⚙️ 常用设置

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

### 🛠️ 命令

| 命令 | 行为 |
| --- | --- |
| 填充当前笔记的天气与 AQI | 补充空字段，保留已有值。 |
| 强制刷新当前笔记的天气与 AQI | 显式刷新有有效数据的天气 / AQI；不会覆盖请求等待期间的新修改。 |
| 批量补全日记文件夹缺失的天气与 AQI | 只读预览，确认后逐篇复验并提交。 |
| 取消正在进行的天气与 AQI 任务 | 阻止后续处理与写入，已完成的写入不会撤销。 |
| 更新当前笔记的归档天气来源 | 检查来源所有权、日期、地点和模板后，尝试更新为历史数据。 |
| 采用 / 回滚 / 移除当前笔记的来源记录 | 单篇逐字段预览并确认；回滚只支持存在一层 `previous` 且当前值仍匹配的记录。 |

单笔记命令需要有活动的 Markdown 笔记；取消命令只在存在活动任务时出现。批量补全要求笔记位于目标文件夹内，并且**文件名本身符合日期格式**，即使 Frontmatter 里已经有日期。

### ⚠️ 使用前须知

- **AQI 是估算值**：基于 Open-Meteo / CAMS 模型数据，不是监测站官方实测 AQI。历史天气可用，不代表同一天也有空气质量数据。
- **2016 年以前的日期没有国标 AQI 结果**：插件从 2016-01-01 起提供 AQI，更早的日记只补天气。
- **取消不是瞬停**：底层请求无法物理中止，取消主要阻止后续处理与写入；已经提交的修改和已经落盘的缓存不会回滚。
- **YAML 排版可能变化**：`processFrontMatter` 可能调整属性区格式，插件不承诺字节级不变。

### 🔒 隐私与数据

请求只发往固定的 Open-Meteo 天气、历史天气、空气质量和地理编码 HTTPS 接口，可能发送城市名、坐标、日期、时区及连接元数据。插件不上传日记正文，不包含遥测和广告。

内置省 / 市 / 区县索引在本地匹配，选择内置行政区不会触发地理编码请求；只有索引未命中时才联网搜索。城市缓存保存在 Vault 的插件配置中，可以在设置里逐个查看和删除。

Open-Meteo 的免费公开端点限非商业用途，数据署名与许可要求独立于本插件的 MIT 代码许可证。详见[隐私说明](docs/privacy.md)与[数据来源及署名](docs/attribution.md)。

### 💻 从源码开发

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

### 📚 文档

- [城市与行政区搜索](docs/city-search.md)
- [自动填充与模板等待](docs/auto-fill-readiness.md)
- [批量补全](docs/batch-fill.md)
- [任务生命周期与取消](docs/task-lifecycle.md)
- [来源记录与历史更新](docs/provenance.md)
- [备份、回滚与降级](docs/rollback-runbook.md)
- [CI](docs/ci.md)与[构建追溯](docs/release-provenance.md)
- [测试与平台覆盖](docs/testing.md)、[发布检查清单](docs/release-checklist.md)

### 📄 许可证

[MIT](LICENSE) · Copyright (c) 2026 SyuanVenn。上游数据与 API 的使用条件见[署名说明](docs/attribution.md)。
