# Obsidian 插件需求文档（PRD）：Diary Weather with China AQI

## 1. 项目概述与技术约束

开发一款跨平台 Obsidian 原生插件，用于自动获取指定日期和城市的天气及中国国标 AQI（按日期适用 **HJ 633-2026** / **HJ 633-2012**）数据，并写入日记笔记的 YAML Frontmatter。核心特性为：**免 API Key（调用 Open-Meteo 免费非商业接口）、遵循中国空气质量标准、支持历史日期回填、零 Node.js 运行时依赖的跨平台架构（维护者已回传 Linux、Android、iOS 实机验证通过）**。

**强制技术约束（AI 编码必须遵守）：**

* **基础架构：** 基于 Obsidian 官方 `obsidian-sample-plugin`（TypeScript + esbuild），`manifest.json` 中必须设置 `"isDesktopOnly": false`。
* **网络请求：** 必须使用 Obsidian 内置的 `requestUrl` 发起所有 HTTP 请求，**禁止使用原生 `fetch` 或 `axios**`（避免桌面端与移动端 CORS 跨域拦截）。
* **Frontmatter 读写：** 必须使用 `app.fileManager.processFrontMatter(file, (fm) => { ... })` 安全修改属性，**禁止使用正则表达式手写解析或覆盖文件内容**。
* **零 Node.js 依赖：** 禁止引入 `fs`、`path`、`os`、`http` 等 Node.js 内置模块，确保 iOS/Android 移动端正常运行。
* **日期处理：** 直接使用 Obsidian 全局内置的 `window.moment`，不额外引入 dayjs 或 date-fns。

---

## 2. 核心数据源与算法规范

### 2.1 城市与行政区选择

**内置行政区索引（默认路径）**

* **范围：** 中国大陆省级、地级、县级行政区（GeoNames `ADM1`/`ADM2`/`ADM3`），不含乡镇/村；港澳台与海外地点走名称搜索回退。
* **数据：** `src/data/chinaDivisions.json` 由 `scripts/build-china-divisions.mjs` 从 GeoNames CN dump 生成，包含中文名、全名、拼音/英文别名、坐标、时区、GeoNames ID 与父级关系。生成与许可说明见 [城市与行政区搜索](docs/city-search.md)。
* **搜索：** 弹窗提供「按行政区选择」的省→地级→区县三级选择，以及「按名称搜索」；中文名、全名、别名和拼音在本地匹配，`上海`/`上海市` 视为同一名称，省级行只作为路径上下文，不作为可选地点。
* **写入：** 用户确认后写入规范化城市身份记录（`cityRecords`，含 `provider`、`providerId`、`name`、`lat`、`lon`、`timezone`、`admin1`、`country`）、别名索引（`cityAliases`）与兼容镜像（`savedLocations`）。缓存名称可编辑，默认使用所选行政区短名；记录显示名不因别名变化。
* **坐标：** 优先使用同一行政区匹配到的城市/县城驻地（`PPLA`/`PPLA2`/`PPLA3`）坐标；没有匹配驻地时使用行政区记录坐标。

**名称搜索回退（本地未命中时）**

* **接口：** `https://geocoding-api.open-meteo.com/v1/search`
* **参数：** `name={城市名}&count=5&language=zh&format=json`
* **逻辑：** 本地索引没有结果时联网，弹窗展示候选列表（格式：`城市名, 省/州, 国家` 及 `(lat, lon) [时区]`），用户点选后走同一套缓存写入。该回退用于海外城市、港澳台和内置数据未覆盖的地点。

后续地点匹配优先读缓存，减少无谓请求。

### 2.2 天气数据获取与映射

* **动态路由：**
* 若目标日期 `< 今天 - 5天`：调用历史归档接口 `[https://archive-api.open-meteo.com/v1/archive](https://archive-api.open-meteo.com/v1/archive)`
* 若目标日期 `>= 今天 - 5天`：调用预报接口 `[https://api.open-meteo.com/v1/forecast](https://api.open-meteo.com/v1/forecast)`


* **请求参数：** `latitude`, `longitude`, `daily=weather_code,temperature_2m_max,temperature_2m_min`, `temperature_unit=celsius`, `timezone`, `start_date`, `end_date`（格式 `YYYY-MM-DD`）。
* **WMO 天气码映射：** 完整保留 `0: 晴`、`1: 大部晴`、`2: 多云`、`3: 阴`、`45: 雾`、`48: 雾凇`、`51~57: 毛毛雨/冻毛毛雨`、`61~67: 雨/冻雨`、`71~77: 雪/雪粒`、`80~86: 阵雨/阵雪`、`95~99: 雷雨/冰雹` 的中文映射；未命中时降级为 `天气码{code}`。



### 2.3 中国国标 AQI 计算（HJ 633-2026 / HJ 633-2012）

* **接口：** `[https://air-quality-api.open-meteo.com/v1/air-quality](https://air-quality-api.open-meteo.com/v1/air-quality)`
* **参数：** `latitude`, `longitude`, `hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`, `timezone`, `start_date`, `end_date`（Open-Meteo 提供 CAMS 模式逐小时估算值，非监测站实测小时均值）。
* **标准路由：** `2026-03-01` 起适用 `HJ 633-2026`（6 项指标，按 GB/T 8170 四舍六入五成双修约日评价浓度一次，含 24 小时均值与 O3 日最大 8 小时浓度：CO 保留 1 位小数，其余整数）；`2016-01-01` 至 `2026-02-28` 适用 `HJ 633-2012`（含 `O3-1h` 共 7 项，日评价浓度保留未修约值）；早于 `2016-01-01` 返回 `unsupported`（NA，不写 `0`）。
* **CO 单位换算与质量校验：** 检查 `hourly_units.carbon_monoxide`，为 `µg/m³`/`μg/m³` 时除以 `1000` 转为 `mg/m³`；其余未知单位或非法时间戳拒绝；负值与非有限值无效，`0` 为有效值。
* **日浓度聚合规则：**
* `pm2_5`、`pm10`、`sulphur_dioxide`、`nitrogen_dioxide`、`carbon_monoxide`：取当日 24 小时算术平均值；有效小时数 `< 20` 时跳过该污染物。
* `ozone`（臭氧）：在当日 17 个连续 8 小时窗口中，每窗至少 `6` 个有效小时，取有效窗口最大值为日最大 8 小时浓度；有效窗口须 `>= 14`（不足 14 窗但最大 8 小时浓度 `> 160 µg/m³` 时按 HJ 663 6.1.2 例外有效）。
* **分段线性插值公式（IAQI 向上进位取整）：**

$$IAQI = \left\lceil \frac{I_{hi} - I_{lo}}{BP_{hi} - BP_{lo}} \times (C - BP_{lo}) + I_{lo} - 10^{-9} \right\rceil$$

常规项目及 `HJ 633-2026` 的 O3（日最大 8 小时 `> 800 µg/m³` 时取 IAQI 上限 `300`）超过最高断点时取各自最高档位上限值；但在 `HJ 633-2012` 下，O3 日最大 8 小时浓度 `> 800 µg/m³` 时**不**按 IAQI `300` 封顶，而是将 O3-8h 记为缺失并回退使用 `O3-1h`（超过最高断点 `1200 µg/m³` 时按 IAQI `500` 封顶）。
* **国标断点表（HJ 633-2026，括号内为 HJ 633-2012 差异）：**

| 污染物 | 聚合方式 | 浓度断点（BP） | 对应 IAQI 档位 |
| --- | --- | --- | --- |
| PM2.5 | 24h 均值 | `[0, 35, 60, 115, 150, 250, 350, 500]`（2012 第三档为 `75`） | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| PM10 | 24h 均值 | `[0, 50, 120, 250, 350, 420, 500, 600]`（2012 第三档为 `150`） | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| SO2 | 24h 均值 | `[0, 50, 150, 475, 800, 1600, 2100, 2620]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| NO2 | 24h 均值 | `[0, 40, 80, 180, 280, 565, 750, 940]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| CO (mg/m³) | 24h 均值 | `[0, 2, 4, 14, 24, 36, 48, 60]` | `[0, 50, 100, 150, 200, 300, 400, 500]` |
| O3 | 8h 滑动最大 | `[0, 100, 160, 215, 265, 800]`（2012 年版超 `800` 回退 `O3-1h`，断点 `[0, 160, 200, 300, 400, 800, 1000, 1200]`） | `[0, 50, 100, 150, 200, 300]`（`O3-1h` 对应 `0~500`） |

* **最终判定与缺失规则：** 全部缺项时 AQI 为 `null`（NA）；存在缺项时仅当可用污染物最大 IAQI `> 100` 允许部分结果并标明缺项，否则 AQI 为 `null`（NA，不写 `0`）。分级标准：`≤50 优`、`≤100 良`、`≤150 轻度污染`、`≤200 中度污染`、`≤300 重度污染`、`>300 严重污染`。当 `AQI > 50` 时，记录所有等于最大值的污染物为首要污染物。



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
* 拿到城市名后，先查别名索引与本地缓存；若未命中，自动调用 Geocoding API——**仅当返回唯一（1 条）有效候选时自动写入缓存**，若返回多条候选或零结果则整篇跳过并提示用户在设置中手动点选；仍查不到则弹窗报错，引导用户在设置中手动添加。



### 3.2 触发方式与命令

* **命令 1：填充当前笔记的天气与 AQI**（默认模式：仅写入为空的字段，保留已有值）。
* **命令 2：强制刷新当前笔记的天气与 AQI**（覆盖已有天气与 AQI 字段，保留地点字段）。
* **命令 3：批量补全日记文件夹缺失的天气与 AQI**
* **只读干跑预览：** 先扫描目标文件夹内符合日期格式的 `.md` 文件（留空仅允许手动命令，排除兄弟前缀与非 `.md`），只读展示路径、日期、地点、拟写字段、估算请求数与冲突/跳过原因（零网络、零写入、不读正文）；仅在用户确认后执行。
* **逐篇复验与进度取消：** 每篇笔记独立事务并在执行前及 `processFrontMatter` 回调内复验预览快照；默认串行执行（间隔 `500ms`），进度弹窗实时展示进度与实际已提交字段/文件，支持仅取消本批次且不回滚已提交写入（详见 [docs/batch-fill.md](docs/batch-fill.md)）。


* **命令 4：取消正在进行的天气与 AQI 任务**（调用 `TaskLifecycleManager.cancelAll` 取消所有进行中逻辑任务，关闭预览弹窗，不回滚已提交写入；详见 [docs/task-lifecycle.md](docs/task-lifecycle.md)）。
* **命令 5：更新当前笔记的归档天气来源**（仅开启来源与天气归档自动更新且满足 `D <= 地点当地今天 - 6` 时使用）。
* **命令 6–8：单笔记来源管理（预览后确认）**：采用当前笔记旧字段的来源记录（`adopt`）、回滚来源记录（`rollback`）、移除来源记录（`remove`）。
* **新建日记自动填充（可开关）：**
* 监听 `vault.on('create')` 与 `metadataCache.on('changed')`，仅当新文件位于指定日记文件夹内且扩展名为 `.md` 时建立去重就绪上下文（留空禁用，排除兄弟前缀目录与非 `.md` 文件）。
* **有界静默观测：** 收到真实 `metadataCache` 更新且日期、地点与必要元数据有效后，等待 `autoFillDelayMs`（默认 `1500ms`，范围 `500~5000ms`）静默窗口并受有界总超时上限（`8~15s`）约束。静默观测不保证任意第三方模板插件已完成；未就绪或超时则跳过且零网络/零写入，可手动重试（详见 [docs/auto-fill-readiness.md](docs/auto-fill-readiness.md)）。



### 3.3 模板化输出

支持用户在设置中自定义写入格式，提供占位符替换：

* 天气模板默认：`{{condition}}（{{tmin}}~{{tmax}}℃）`（支持 `{{condition}}`、`{{tmin}}`、`{{tmax}}`）。
* AQI 模板默认：`{{aqi}}（{{category}}）`（支持 `{{aqi}}`、`{{category}}`、`{{primary}}`）。

### 3.4 来源与生命周期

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

## 4. 设置面板（Settings Schema）

| 设置项 Key | UI 控件类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `diaryFolder` | 文本输入框（带文件夹路径自动补全 `AbstractInputSuggest`） | `""` | 留空时仅允许手动命令，不启用自动填充与批量扫描 |
| `dateFormat` | 文本输入框 | `"YYYY-MM-DD"` | Moment.js 格式，用于解析文件名 |
| `defaultCity` | 文本输入框 + 「选择城市」按钮 | `""` | 点击按钮打开城市选择 Modal；可按省/市/区县选择或按名称搜索，选中后自动存入缓存并设为默认 |
| `savedLocations` | 列表展示（支持删除/新增） | `{}` | 兼容别名缓存镜像，与规范化记录配合支持离线复用 |
| `cityRecords` | 内部结构 | `{}` | 规范化城市身份记录（`provider`、`providerId`、地区/国家、坐标、时区） |
| `cityAliases` | 内部结构 | `{}` | 用户输入城市别名到 `cityRecords` 键的映射 |
| `cityCacheVersion` | 内部版本号 | `0`（迁移后为 `1`） | 城市缓存迁移版本 |
| `cityCacheBackup` | 内部快照 | `null` | 一次性城市缓存迁移前备份快照 |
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

---

## 5. 边界条件与异常处理

* **单接口降级：** 天气和 AQI 独立 `try/catch` 请求。若天气成功但 AQI 缺失（如较早的历史日期无空气质量记录），必须正常写入天气，仅在 `Notice` 中提示 AQI 获取失败，不得整篇回滚。
* **未来日期限制：** 若笔记日期超出全部预测接口外边界（`< 1940-01-01` 或 `> UTC 今天 + 15 天`），直接拒绝且不触发地理编码；地点确定后天气与 AQI 各自按地点当地日期独立校验可用窗口。
* **并发防重入锁与请求队列：** 通过 `TaskLifecycleManager` 维护基于 `TFile` 对象身份的 `Map<TFile, TaskToken>` 所有权互斥锁与生成世代校验；全局 `RequestQueue` 限制默认最大并发 `2`、单次请求超时 `15` 秒、最多尝试 `4` 次（429 优先 `Retry-After`，5xx/网络错误指数退避，连续 5 次传输失败熔断 30 秒）；底层 `requestUrl` 不支持物理 abort，取消仅中止逻辑等待。
* **静默安全：** 任何接口报错、超时（默认超时 15 秒）或数据不全时，严禁向 Frontmatter 写入 `undefined`、`null` 或 `NaN`。

### 5.1 合规、隐私与发布治理文档

- 网络数据流、连接元数据、批量风险与缓存清除：[docs/privacy.md](docs/privacy.md)
- Open-Meteo / CAMS / C3S / GeoNames 署名与非商业条款边界：[docs/attribution.md](docs/attribution.md)
- 发布检查清单：[docs/release-checklist.md](docs/release-checklist.md)

---

## 6. 建议代码结构

要求严格按模块拆分，禁止将所有代码堆在 `main.ts` 中：

```text
src/
├── main.ts                        # 插件生命周期、命令注册、设置持久化、事件与任务调度
├── settings.ts                    # Settings 接口、默认值与 SettingTab 渲染
├── types.ts                       # 城市、天气、AQI 与来源记录类型定义
├── globals.d.ts                   # window.moment 全局类型声明
├── api/
│   ├── openMeteo.ts               # 封装 requestUrl 调用 Geocoding / Weather / AirQuality
│   └── requestQueue.ts            # 全局有限并发队列、限流重试、熔断与内存 LRU 缓存
├── core/
│   ├── aqi.ts                     # HJ 633-2026 / HJ 633-2012 国标 AQI 纯函数计算逻辑
│   ├── autoFillReadiness.ts       # 新建日记元数据就绪观测与有界静默窗口
│   ├── batchPlanner.ts            # 批量只读干跑规划与行前条件快照
│   ├── batchRunner.ts             # 有界批量执行器与逐篇复验
│   ├── boundedSnapshot.ts         # 有界 Frontmatter 序列化与摘要
│   ├── chinaDivisions.ts          # 内置省/市/区县索引、本地搜索、路径与地点转换
│   ├── cityCache.ts               # 城市身份记录、别名索引与缓存迁移/回滚
│   ├── noteProcessor.ts           # 日期/地点解析、模板渲染、processFrontMatter 写入
│   ├── provenance.ts              # 每字段来源校验与所有权判定
│   ├── provenanceActions.ts       # 采用、回滚、移除与单篇来源迁移
│   ├── provenanceHash.ts          # 跨平台 SHA-256 摘要
│   ├── settingsMigration.ts       # data.json 配置 schema 迁移规划
│   ├── settingsValidation.ts      # 设置与危险键运行时校验
│   ├── taskLifecycle.ts           # 世代令牌、取消信号与 TFile 对象锁
│   └── weatherCodes.ts            # WMO 天气码中文映射表
├── data/
│   └── chinaDivisions.json        # GeoNames ADM1–ADM3 生成的行政区索引（构建时打包）
└── ui/
    ├── batchPreviewModal.ts       # 批量干跑分页预览弹窗
    ├── batchProgressModal.ts      # 批量实时进度与取消弹窗
    ├── citySearchModal.ts         # 省-市-区县级联与名称搜索弹窗
    ├── folderSuggest.ts           # 文件夹路径自动补全组件
    └── provenancePreviewModal.ts  # 采用/回滚/移除确认弹窗
```

开发脚本位于 `scripts/`，其中 `build-china-divisions.mjs` 从 GeoNames CN dump 生成
`src/data/chinaDivisions.json`；生成步骤与数据许可见 [城市与行政区搜索](docs/city-search.md)。

---