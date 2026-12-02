# Obsidian 插件需求文档（PRD）：Diary Weather & China AQI

## 1. 项目概述与技术约束

开发一款跨平台 Obsidian 原生插件，用于自动获取指定日期和城市的天气及中国国标 AQI（HJ 633-2012）数据，并写入日记笔记的 YAML Frontmatter。核心卖点为：**免 API Key、严格遵循中国空气质量标准、支持历史日期回填、全平台兼容（含移动端）**。

**强制技术约束（AI 编码必须遵守）：**

* **基础架构：** 基于 Obsidian 官方 `obsidian-sample-plugin`（TypeScript + esbuild），`manifest.json` 中必须设置 `"isDesktopOnly": false`。
* **网络请求：** 必须使用 Obsidian 内置的 `requestUrl` 发起所有 HTTP 请求，**禁止使用原生 `fetch` 或 `axios**`（避免桌面端与移动端 CORS 跨域拦截）。
* **Frontmatter 读写：** 必须使用 `app.fileManager.processFrontMatter(file, (fm) => { ... })` 安全修改属性，**禁止使用正则表达式手写解析或覆盖文件内容**。
* **零 Node.js 依赖：** 禁止引入 `fs`、`path`、`os`、`http` 等 Node.js 内置模块，确保 iOS/Android 移动端正常运行。
* **日期处理：** 直接使用 Obsidian 全局内置的 `window.moment`，不额外引入 dayjs 或 date-fns。

---

## 2. 核心数据源与算法规范

### 2.1 城市地理编码（Geocoding）

* **接口：** `[https://geocoding-api.open-meteo.com/v1/search](https://geocoding-api.open-meteo.com/v1/search)`
* **参数：** `name={城市名}&count=5&language=zh&format=json`
* **逻辑：** 用户在设置页搜索城市时，弹窗展示候选列表（格式：`城市名, 省/州, 国家 (lat, lon) [时区]`），用户点选后保存 `{ name, lat, lon, timezone }` 到插件本地缓存（`data.json`）。后续匹配优先读缓存，减少无谓请求。

### 2.2 天气数据获取与映射

* **动态路由：**
* 若目标日期 `< 今天 - 5天`：调用历史归档接口 `[https://archive-api.open-meteo.com/v1/archive](https://archive-api.open-meteo.com/v1/archive)`
* 若目标日期 `>= 今天 - 5天`：调用预报接口 `[https://api.open-meteo.com/v1/forecast](https://api.open-meteo.com/v1/forecast)`


* **请求参数：** `latitude`, `longitude`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `timezone`, `start_date`, `end_date`（格式 `YYYY-MM-DD`）。
* **WMO 天气码映射：** 完整保留 `0: 晴`、`1: 大部晴`、`2: 多云`、`3: 阴`、`45: 雾`、`48: 雾凇`、`51~57: 毛毛雨/冻毛毛雨`、`61~67: 雨/冻雨`、`71~77: 雪/雪粒`、`80~86: 阵雨/阵雪`、`95~99: 雷雨/冰雹` 的中文映射；未命中时降级为 `天气码{code}`。



### 2.3 中国国标 AQI 计算（HJ 633-2012）

* **接口：** `[https://air-quality-api.open-meteo.com/v1/air-quality](https://air-quality-api.open-meteo.com/v1/air-quality)`
* **参数：** `hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`，配合经纬度、时区与起止日期。
* **CO 单位换算：** 检查返回体中的 `hourly_units.carbon_monoxide`，若包含 `µg`（统一替换 `μ`）且不包含 `mg`，必须将数值除以 `1000` 转为 `mg/m³`。
* **日浓度聚合规则：**
* `pm2_5`、`pm10`、`sulphur_dioxide`、`nitrogen_dioxide`、`carbon_monoxide`：取当日 24 小时算术平均值；若有效非空小时数 `< 18`，跳过该污染物。
* `ozone`（臭氧）：取当日所有连续 8 小时滑动平均值的最大值；若有效非空小时数 `< 8`，跳过该污染物。


* **分段线性插值公式：**

$$IAQI = \left\lfloor \frac{I_{hi} - I_{lo}}{BP_{hi} - BP_{lo}} \times (C - BP_{lo}) + I_{lo} + 0.5 + 10^{-9} \right\rfloor$$



超过最高断点时取最高档位上限值。
* **国标断点表：**

| 污染物 | 聚合方式 | 浓度断点（BP） | 对应 IAQI 档位 |
| --- | --- | --- | --- |
| PM2.5 | 24h 均值 | `[0, 35, 75, 115, 150, 250, 350, 500]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| PM10 | 24h 均值 | `[0, 50, 150, 250, 350, 420, 500, 600]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| SO2 | 24h 均值 | `[0, 50, 150, 475, 800, 1600, 2100, 2620]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| NO2 | 24h 均值 | `[0, 40, 80, 180, 280, 565, 750, 940]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| CO (mg/m³) | 24h 均值 | `[0, 2, 4, 14, 24, 36, 48, 60]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| O3 | 8h 滑动最大 | `[0, 100, 160, 215, 265, 800]` | `[0, 50, 100, 150, 200, 300]` |

* **最终判定：** 取所有有效污染物 IAQI 的最大值作为当日 AQI。分级标准：`≤50 优`、`≤100 良`、`≤150 轻度污染`、`≤200 中度污染`、`≤300 重度污染`、`>300 严重污染`。当 `AQI > 50` 时，记录所有等于最大值的污染物为首要污染物。



---

## 3. 核心交互与功能需求

### 3.1 日期与地点解析优先级

1. **日期识别：**
* 优先读取 Frontmatter 中用户配置的「日期字段」（若存在且为合法日期）。
* 其次按用户配置的「文件名日期格式」（默认 `YYYY-MM-DD`）严格解析当前文件名（`file.basename`）。
* 若均无法解析，弹出 `Notice` 提示并中止。


2. **地点识别：**
* 优先读取 Frontmatter 中用户配置的「地点字段」。
* 若字段为空，使用插件设置的「默认城市」，并在写入时一并补全地点字段。
* 拿到城市名后，先查本地缓存；若未命中，自动调用 Geocoding API 取第一条匹配结果并写入缓存；仍查不到则弹窗报错，引导用户在设置中手动添加。



### 3.2 触发方式与命令

* **命令 1：填充当前笔记的天气与 AQI**（默认模式：仅写入为空的字段，保留已有值）。
* **命令 2：强制刷新当前笔记的天气与 AQI**（覆盖已有天气与 AQI 字段，保留地点字段）。
* **命令 3：批量补全日记文件夹缺失的天气与 AQI**
* **只读干跑预览：** 先扫描目标文件夹内符合日期格式的 `.md` 文件（留空仅允许手动命令，排除兄弟前缀与非 `.md`），只读展示路径、日期、地点、拟写字段、估算请求数与冲突/跳过原因（零网络、零写入、不读正文）；仅在用户确认后执行。
* **逐篇复验与进度取消：** 每篇笔记独立事务并在执行前及 `processFrontMatter` 回调内复验预览快照；默认串行执行（间隔 `500ms`），进度弹窗实时展示进度与实际已提交字段/文件，支持仅取消本批次且不回滚已提交写入（详见 [docs/batch-fill.md](docs/batch-fill.md)）。


* **新建日记自动填充（可开关）：**
* 监听 `vault.on('create')` 与 `metadataCache.on('changed')`，仅当新文件位于指定日记文件夹内且扩展名为 `.md` 时建立去重就绪上下文（留空禁用，排除兄弟前缀目录与非 `.md` 文件）。
* **有界静默观测：** 收到真实 `metadataCache` 更新且日期、地点与必要元数据有效后，等待 `autoFillDelayMs`（默认 `1500ms`，范围 `500~5000ms`）静默窗口并受有界总超时上限（`8~15s`）约束。静默观测不保证任意第三方模板插件已完成；未就绪或超时则跳过且零网络/零写入，可手动重试（详见 [docs/auto-fill-readiness.md](docs/auto-fill-readiness.md)）。



### 3.3 模板化输出

支持用户在设置中自定义写入格式，提供占位符替换：

* 天气模板默认：`{{condition}}（{{tmin}}~{{tmax}}℃）`（支持 `{{condition}}`、`{{tmin}}`、`{{tmax}}`）。
* AQI 模板默认：`{{aqi}}（{{category}}）`（支持 `{{aqi}}`、`{{category}}`、`{{primary}}`）。

---

## 4. 设置面板（Settings Schema）

| 设置项 Key | UI 控件类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `diaryFolder` | 文本输入框（带文件夹路径自动补全 `AbstractInputSuggest`） | `""` | 留空时仅允许手动命令，不启用自动填充与批量扫描 |
| `dateFormat` | 文本输入框 | `"YYYY-MM-DD"` | Moment.js 格式，用于解析文件名 |
| `defaultCity` | 文本输入框 + 「搜索城市」按钮 | `""` | 点击按钮打开城市搜索 Modal，选中后自动存入缓存并设为默认 |
| `savedLocations` | 列表展示（支持删除/新增） | `{}` | 缓存已查到的城市经纬度与时区，支持离线复用 |
| `dateKey` | 文本输入框 | `"日期"` | Frontmatter 日期属性名（可选读取） |
| `locationKey` | 文本输入框 | `"地点"` | Frontmatter 地点属性名 |
| `weatherKey` | 文本输入框 | `"天气"` | Frontmatter 天气属性名 |
| `aqiKey` | 文本输入框 | `"AQI"` | Frontmatter AQI 属性名 |
| `weatherTemplate` | 文本输入框 | `"{{condition}}（{{tmin}}~{{tmax}}℃）"` | 天气输出格式 |
| `aqiTemplate` | 文本输入框 | `"{{aqi}}（{{category}}）"` | AQI 输出格式 |
| `autoFillOnCreate` | 开关（Toggle） | `false` | 新建日记时自动填充 |
| `autoFillDelayMs` | 滑块/数字输入 | `1500` | 元数据更新后的有界静默稳定窗口毫秒数（范围 500~5000） |
| `provenanceEnabled` | 开关（Toggle） | `false` | 在实际写入的天气/AQI 旁维护来源命名空间；关闭不删除已有信息 |
| `provenanceKey` | 文本输入框 | `"diary_weather_meta"` | 来源命名空间属性名，须与四个字段属性名互异 |
| `autoUpdateWeatherArchive` | 开关（Toggle） | `false` | 天气达到归档资格后自动更新匹配记录；需要来源记录开启 |
| `autoUpdateAqiArchive` | 内部开关 | `false` | AQI 自动归档更新；归档可用性未验证，当前版本不提供开启入口 |
| `settingsSchemaVersion` | 内部版本号 | `0`（当前为 1） | 与 `cityCacheVersion` 独立的 `data.json` 迁移版本 |

### 3.4 来源与生命周期（Phase 4）

1. **默认不改变现有笔记**：来源记录与自动更新默认关闭；旧的无来源字段归用户所有，不批量重写、不推测原始来源。
2. **来源事实**：记录实际请求端点、数据集、`model: null`、样本类型（模式瞬时值/日模型值）、抓取时间（UTC）、地点身份摘要与覆盖率；不保存明文经纬度，不把模型值称为实测或官方监测站 AQI。
3. **所有权**：自动更新只作用于插件写入、当前值逐字节匹配（含首尾空白判断）、日期/地点/模板/配置版本均未变化的记录；任何用户编辑都会阻止自动覆盖。
4. **天气/AQI 分离**：天气归档资格沿用现有 `D <= 地点当地今天 − 6` 路由策略，不保证归档数据可用性；AQI 自动更新保持关闭。
5. **旧字段采用**：只提供显式单文件预览+确认；仅当新抓取渲染值与旧字段完全相等时写入 `adopted-match`，不声称知道原始作者或来源；不提供批量采用。
6. **回滚/移除**：回滚仅支持一层 `previous`，并复查当前值与命名空间；移除只删除匹配的字段来源，不删除天气/AQI 值、其它记录或未知键。
7. **迁移**：笔记命名空间当前版本 1，幂等；更高/外来/损坏结构拒绝而非降级。`data.json` 的 `settingsSchemaVersion` 与 `cityCacheVersion` 独立，保留未知键，迁移失败保留原磁盘内容。
8. **同步与既有边界**：插件只做已知快照保护，不解决 Obsidian Sync 冲突；城市缓存回滚保持既有会话级语义，重载后可能再次迁移。

详细边界见 [docs/provenance.md](docs/provenance.md)。

---

## 5. 边界条件与异常处理

* **单接口降级：** 天气和 AQI 独立 `try/catch` 请求。若天气成功但 AQI 缺失（如较早的历史日期无空气质量记录），必须正常写入天气，仅在 `Notice` 中提示 AQI 获取失败，不得整篇回滚。
* **未来日期限制：** 若笔记日期晚于今天超过 15 天（超出预报范围），直接弹窗提示“超出天气预报日期范围”，不发无效请求。
* **并发防重入锁：** 维护一个 `Set<string>` 记录正在处理的文件路径（`file.path`），防止用户连点命令或自动触发重叠导致重复请求。
* **静默安全：** 任何接口报错、超时（默认超时 15 秒）或数据不全时，严禁向 Frontmatter 写入 `undefined`、`null` 或 `NaN`。

---

## 6. 建议代码结构

要求 AI 严格按模块拆分，禁止将所有代码堆在 `main.ts` 中：

```text
src/
├── main.ts                 # 插件生命周期、注册命令、监听 create 事件
├── settings.ts             # Settings 接口、默认值与 SettingTab 渲染
├── types.ts                # 城市坐标、天气结果、AQI 结果类型定义
├── api/
│   └── openMeteo.ts        # 封装 requestUrl 调用 Geocoding / Weather / AirQuality
├── core/
│   ├── weatherCodes.ts     # WMO 天气码中文映射表
│   ├── aqi.ts              # HJ 633-2012 国标 AQI 纯函数计算逻辑
│   └── noteProcessor.ts    # 日期/地点解析、模板渲染、processFrontMatter 写入
└── ui/
    ├── folderSuggest.ts    # 文件夹路径自动补全组件
    └── citySearchModal.ts  # 城市搜索与候选点选弹窗

```

---