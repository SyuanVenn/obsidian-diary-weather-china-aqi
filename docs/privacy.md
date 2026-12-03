# 隐私与数据流说明

本文档依据当前插件源码（基线核验于 `src/` 与离线测试）如实说明 **Diary Weather with China AQI** 在网络请求、本地处理、持久化存储、内存缓存与日志中的实际数据边界。本文的隐私结论来自源码审查与离线合成测试；维护者已回传 Linux 桌面、Android、iOS 实机清单通过，未提供具体设备、系统/Obsidian 版本或截图。本文不声称 Windows/macOS、Obsidian Sync 或实时外部端点已获独立验证。

## 1. 核心隐私原则（已核实源码范围）

通过对 `src/` 的源码核对，当前版本具备以下已核实事实：

- **不读取、不上传笔记正文**：插件自身源码从不调用 `app.vault.read` 或 `app.vault.cachedRead`，仅读取 Obsidian `metadataCache` 解析出的 Frontmatter 对象、文件路径与文件名；`metadataCache.on("changed")` 回调中的全文参数（`_data`）在源码中被明确忽略（`src/core/autoFillReadiness.ts`）。仅在需要写回属性时调用 `app.fileManager.processFrontMatter`，该 API 会在本地由 Obsidian 内部负责读取并重新序列化整个 Markdown 文件，插件回调本身仅读写指定 Frontmatter 键值，不读取、解析或上传笔记正文。
- **无遥测、无广告、无第三方追踪**：源码中不存在 `fetch`、`XMLHttpRequest`、`WebSocket` 或任何分析/上报端点；所有网络调用均通过 Obsidian `requestUrl` 发往 4 个固定的 `*.open-meteo.com` HTTPS 端点（`src/api/openMeteo.ts`）。
- **默认不自动写入**：新建笔记自动填充（`autoFillOnCreate`）、字段来源记录（`provenanceEnabled`）与天气归档自动更新（`autoUpdateWeatherArchive`）默认均关闭。

## 2. 网络请求端点与发送参数

| 用途 | 固定 HTTPS 端点 | 实际发送的查询参数 | 不发送的内容 |
| --- | --- | --- | --- |
| 城市地理编码 | `https://geocoding-api.open-meteo.com/v1/search` | `name`（仅本地行政区索引未命中时的搜索词或城市别名）、`count=5`、`language=zh`、`format=json` | 笔记正文、坐标、日期、Vault 路径；内置行政区选择不触发该请求 |
| 天气预报 | `https://api.open-meteo.com/v1/forecast` | `latitude`、`longitude`、`timezone`、`start_date`、`end_date`、`daily=weather_code,temperature_2m_max,temperature_2m_min`、`temperature_unit=celsius` | 用户城市名称/别名文本、笔记正文、Vault 路径（注：会发送已解析城市的 IANA 时区标识 `timezone`，如 `Asia/Shanghai`，可能间接反映地区或代表城市） |
| 历史天气归档 | `https://archive-api.open-meteo.com/v1/archive` | 同天气预报（当目标日期早于地点当地今天 5 天时路由至此端点） | 同天气预报（不发送用户城市名称/别名文本，但会发送 IANA 时区标识 `timezone`） |
| 空气质量（AQI 输入） | `https://air-quality-api.open-meteo.com/v1/air-quality` | `latitude`、`longitude`、`timezone`、`start_date`、`end_date`、`hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone` | 用户城市名称/别名文本、笔记正文、Vault 路径（注：会发送已解析城市的 IANA 时区标识 `timezone`，如 `Asia/Shanghai`） |

### 2.1 连接元数据与服务端日志

向上述任何 HTTPS 端点发起请求时，作为网络通信固有属性，客户端的 **IP 地址、TCP/TLS 连接元数据、请求时间戳及 Obsidian/运行平台自带 HTTP 请求头（如 User-Agent）** 会对 Open-Meteo 服务端及网络传输链路可见。

根据 Open-Meteo 官方条款与隐私政策（[Terms & Privacy](https://open-meteo.com/en/terms)），其免费非商业 API 服务可能为服务器维护、排障和防止滥用而记录 IP 地址，以及包含地理坐标在内的 Web 服务器日志，并声明在 90 天后删除相关日志文件。

## 3. 各交互路径的网络与写入行为

| 入口 / 命令 | 触发条件 | 地理编码请求 | 天气 / AQI 请求 | 本地写入副作用 |
| --- | --- | --- | --- | --- |
| 城市搜索弹窗 | 省/市/区县选择；或输入防抖 `450ms`、按回车、点击「搜索」 | 先查内置行政区索引（零网络）；仅在本地未命中时发送（`name` 为输入词） | 无 | 仅用户点选候选并保存时写入 `data.json` |
| 填充 / 强制刷新当前笔记 | 用户执行对应命令 | 仅当城市未命中缓存，且日期未超出全部网关外边界（`1940-01-01` 至 UTC 今天 `+15` 天）时 | 按缺失/强制状态请求对应端点 | 通过 `processFrontMatter` 写入目标字段；地点为空时补全默认城市；唯一候选自动缓存到 `data.json`；多候选或零结果直接跳过且不写缓存 |
| 新建日记自动填充 | 开启 `autoFillOnCreate` 且设置非空 `diaryFolder` | 就绪观察期**零请求**；静默窗口结束后才按单篇填充执行 | 同单篇填充 | 仅观察元数据变化，超时或含未解析模板直接跳过（零网络、零写入） |
| 批量补全预览（干跑） | 执行 `fill-diary-folder` | **零请求** | **零请求** | **零写入**（不写笔记、不写 `data.json`、不读正文），仅估算请求数与副作用 |
| 批量补全执行 | 用户在预览弹窗点击「确认执行批量补全」 | 对未缓存的 `requires-lookup` 城市触发 | 对选中且通过复验的笔记逐篇请求 | 逐篇独立 `processFrontMatter` 提交；可能写回默认城市、来源记录与唯一匹配的自动城市缓存 |
| 更新归档天气来源 | 执行归档更新命令且开启相关开关 | **不触发**（仅使用已缓存城市） | 仅当满足 `D <= 地点当地今天 - 6` 时请求 `archive` | 成功时更新天气与来源并保留一层 `previous`；失败时仅保留原值并写入脱敏 `pending` |
| 采用旧字段（预览） | 执行采用预览命令 | **不触发**（仅使用已缓存城市） | 请求天气 / AQI 用于重新渲染匹配 | 预览零写入；仅确认后在原值旁写入 `adopted-match` 来源记录 |
| 回滚 / 移除来源记录 | 执行回滚或移除命令 | **无网络请求** | **无网络请求** | 仅在用户确认后修改当前笔记 Frontmatter |

### 3.1 批量补全风险与取消边界

- **多请求与重试风险**：批量执行可能为每篇笔记发起地理编码（若未缓存且本地行政区索引未命中）、天气与 AQI 请求；`RequestQueue`（`src/api/requestQueue.ts`）全局限制默认最大并发 `2`、单次请求逻辑超时 `15` 秒、遇到 HTTP `429`/5xx/网络错误时最多尝试 `4` 次（含首次），连续 `5` 次传输失败会触发 `30` 秒熔断。Open-Meteo 免费接口存在速率上限，大批量补全或高频调用可能触发 HTTP 429 限流。
- **物理请求无法中止**：Obsidian `requestUrl` 不支持 `AbortController`。取消任务或卸载插件时，插件会立即向调用方返回取消状态、清理定时器并阻止后续写入或缓存写入，但**已派发的底层网络请求仍会运行至自然结束**并持续占用并发槽位。
- **已提交写入不回滚**：批量任务或手动任务在取消时，无法撤销已经提交成功的 `processFrontMatter` 写入或已经落盘的城市缓存/默认城市补全；进度界面会如实报告实际已提交的文件数与字段数。

## 4. 本地处理、缓存与持久化存储

### 4.1 仅在内存中保存的数据（不落盘）

- **Frontmatter 计算与状态协调**：日期/地点解析、模板渲染、HJ 633 AQI 聚合、`AutoFillReadinessCoordinator` 待就绪队列与 `TaskLifecycleManager` 任务令牌仅在内存中运行。
- **`RequestQueue` 响应缓存**：仅缓存**校验成功**的接口响应结果（默认 TTL `5` 分钟，LRU 上限 `64` 条）；失败、超时、取消或结构无效的响应均不缓存。插件卸载或重载时调用 `onunload()` 清空该内存缓存。

### 4.2 持久化到插件配置（`data.json`）

位于 `<vault>/.obsidian/plugins/diary-weather-china-aqi/data.json`（由 Obsidian `loadData` / `saveData` 管理）：

- **插件设置**：`diaryFolder`、`dateFormat`、`defaultCity`、各 Frontmatter 属性名、输出模板、自动填充开关与延迟、来源与归档更新开关、`settingsSchemaVersion` 及保留的未知顶层键。
- **城市缓存与迁移备份**：
  - 插件内置的 `src/data/chinaDivisions.json` 是 GeoNames 衍生的中国大陆省/市/区县索引（名称、坐标、时区与 GeoNames ID），随插件打包发布，不包含用户数据，也不会在运行时上传或更新。
  - `savedLocations`：城市别名到 `{ name, lat, lon, timezone }` 的兼容镜像。
  - `cityRecords`：规范化城市记录，键为 `provider|providerId|admin1|country|lat|lon`，包含 `provider`（如 `open-meteo-geocoding`）、GeoNames `providerId`、`name`、经纬度 `lat`/`lon`、`timezone` 及地区/国家信息。
  - `cityAliases`：用户输入城市别名到 `cityRecords` 键的映射。
  - `cityCacheVersion` 与 `cityCacheBackup`：城市缓存迁移版本及一次性迁移前的旧缓存快照备份。

### 4.3 持久化到笔记 Frontmatter

仅在写入发生时通过 `app.fileManager.processFrontMatter` 写入（由 Obsidian 在本地内部读取并重新序列化目标笔记文件，插件回调仅操作指定 Frontmatter 字段，不接触正文）：

- 常规字段：天气字段、AQI 字段，以及（当笔记地点字段原本为空时）由 `defaultCity` 补全的地点字段。
- 可选来源命名空间（仅当 `provenanceEnabled` 开启时，默认属性名 `diary_weather_meta`）：包含字段快照与 SHA-256 摘要、日期、地点身份摘要（`identity` SHA-256）、地点别名/名称/提供方 ID/地区/国家/时区、端点与数据集、标准版本、抓取时间、覆盖率与状态等。**笔记中不保存明文经纬度**，但别名、城市名、时区、日期与抓取时间仍随笔记保存（若启用同步也会随笔记同步），可能间接反映使用地点与时间。详见 [docs/provenance.md](provenance.md)。

### 4.4 日志与提示

界面 `Notice` 与控制台日志（`console.warn` / `console.error`）按场景记录：笔记路径（`file.path`）、写入字段名、跳过/拒绝原因（其中城市跳过与来源采用拒绝提示会包含用户输入或笔记中的城市别名/名称，如 `已跳过城市「...」`、`地点「...」不在城市缓存中`），以及错误文本。对于插件网络层主动抛出的 `OpenMeteoError`（`src/api/openMeteo.ts`），消息经过脱敏（仅含错误类别、HTTP 状态码或超时说明），不包含明文经纬度、完整请求 URL 或上游 HTTP 错误正文；但对于其他非 `OpenMeteoError` 的意外异常（如 Obsidian API 或运行时抛错），`Notice` 与 `console.error` 会通过 `toErrorMessage(error)` 直接输出 `error.message`（或 `String(error)`），插件代码无法保证任意外部意外异常 `message` 的具体内容。插件自身源码从不主动在日志或 `Notice` 中写入明文经纬度、完整请求 URL、上游错误正文或笔记正文。

## 5. 如何查看与清除本地缓存

以下仅列出当前代码中**真实存在**的清除方式（UI 中没有一键“清空全部城市缓存”或管理 `cityCacheBackup` 的按钮）：

1. **删除单个已缓存城市（UI 操作）**：打开 Obsidian「设置 → 第三方插件 → Diary Weather with China AQI → 已缓存的城市」，点击目标城市右侧的删除按钮（垃圾桶图标）。该操作会从 `savedLocations` 与 `cityAliases` 移除该别名；若没有其他别名引用同一 `cityRecords` 记录，则一并删除该记录；若该别名恰为当前 `defaultCity`，`defaultCity` 会同步清空。
2. **手工清除全部插件设置与城市缓存**：先在 Obsidian 中停用本插件（或关闭 Obsidian），再删除或编辑 `<vault>/.obsidian/plugins/diary-weather-china-aqi/data.json`。**注意**：直接删除 `data.json` 会清除全部插件设置、默认城市、全部城市缓存以及 `cityCacheBackup` 迁移快照。
3. **清除内存 API 响应缓存**：当前无独立清空按钮；可通过在设置中停用再重新启用插件（触发 `onunload()` 清空 `RequestQueue` 内存缓存），或等待 `5` 分钟 TTL 自动过期。
4. **清除笔记中的来源记录**：关闭「记录字段来源」开关**不会**删除既有来源元数据。如需清除，请打开对应笔记执行命令「移除当前笔记的来源记录（预览后确认）」，或手工编辑该笔记 Frontmatter YAML。
