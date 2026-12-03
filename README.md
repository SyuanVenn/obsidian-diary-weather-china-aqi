# Diary Weather & China AQI

一款 Obsidian 插件：为日记笔记自动填充天气与中国国标空气质量指数（AQI）。数据来自 [Open-Meteo](https://open-meteo.com/)，无需 API Key，按跨平台（无 Node.js 运行时依赖）架构实现（真实桌面与移动端实机验证待完成）。

## 功能亮点

- **免 API Key（非商业免费接口）**：直接调用 Open-Meteo 免费公开接口，无需注册账号或配置密钥；依据 Open-Meteo 条款，免费端点仅限非商业用途（详见 [docs/attribution.md](docs/attribution.md)）。
- **中国国标 AQI**：按笔记日期自动选择 **HJ 633-2026**（`2026-03-01` 起）或 **HJ 633-2012**（`2016-01-01` 至 `2026-02-28`）断点与 IAQI 算法本地计算，而非照搬上游欧美标准 AQI；AQI 大于 50 时同时记录首要污染物。数据基于 CAMS 数值模式，非地面监测站实测。
- **历史回填**：目标日期早于地点当地今天 5 天时自动切换历史归档接口，可补全旧日记；支持按日记文件夹先干跑预览再批量补全。
- **跨平台无 Node 依赖**：`manifest.json` 设置 `isDesktopOnly: false`；所有请求通过 Obsidian `requestUrl`，构建产物 `main.js` 不依赖任何 Node.js 内置模块（桌面端与 iOS / Android 实机签字待 Phase 7 完成，未实测前不宣称已通过实机验证）。
- **多种触发方式**：填充当前笔记、强制刷新、批量补全（只读干跑预览 + 逐篇复验）、新建日记自动填充、任务取消与来源记录管理。
- **模板化输出**：天气与 AQI 的写入格式均可自定义。
- **安全写入**：通过 `processFrontMatter` 修改属性，结合快照校验与 `TFile` 对象锁；天气与 AQI 独立请求、独立降级，失败时不会写入空值。

## 工作原理

1. 从笔记的 Frontmatter 日期字段或文件名解析日期。
2. 从 Frontmatter 地点字段或插件默认城市确定地点，未命中缓存时调用 Geocoding 接口（仅唯一候选时自动写入缓存）。
3. 根据日期与地点时区选择 Open-Meteo 预报或历史归档接口获取天气。
4. 获取逐小时污染物浓度，按适用中国国标（HJ 633-2026 / HJ 633-2012）聚合为当日 AQI。
5. 按模板渲染后，通过 `processFrontMatter` 写入笔记属性。

## 安装

### 手动安装

1. 获取或构建 `main.js`、`manifest.json`、`styles.css`（构建方式见下文）。
2. 在 vault 中创建目录 `.obsidian/plugins/diary-weather-china-aqi/`，将上述文件放入。
3. 重启 Obsidian，或执行命令「重新加载应用而不保存」。
4. 打开 设置 → 第三方插件，关闭受限模式并启用 **Diary Weather & China AQI**。

移动端可将同一插件目录放入对应 vault 插件目录，无需额外原生依赖；**注：当前尚未在真实桌面端或 iOS / Android 设备上执行实机测试，实际可用性待 Phase 7 设备签字确认。**

### 从源码构建

需要 Node.js 18+ 与 npm（当前离线构建与测试在 Node `v26.13.1` / npm `12.2.3` 下验证）：

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run verify:release
```

构建产物为项目根目录的 `main.js`。`npm run build` 会先执行 `npm run typecheck`（`tsc -noEmit -skipLibCheck`），再由 esbuild 打包；`npm test` 执行纯离线合成测试与发布工具校验。若需从已提交的干净 Git 树独立构建并生成 `release/` 产物与 `SHA256SUMS.txt` / `provenance.json`，可运行 `npm run build:release`；开发时可运行 `npm run dev` 进入 watch 模式。关于 GitHub Actions 工作流、依赖扫描与构建可追溯性，详见 [docs/ci.md](docs/ci.md) 与 [docs/release-provenance.md](docs/release-provenance.md)。

最低 Obsidian 版本：`1.5.0`（与当前 `manifest.json` 及 `versions.json` 中的 `0.1.0` 映射一致；仅在未来变更版本时另行确认，见 [docs/maintainer-decisions.md](docs/maintainer-decisions.md)）。

## 配置

在 设置 → 第三方插件 → Diary Weather & China AQI 中配置。

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| 日记文件夹 (`diaryFolder`) | 空 | 批量补全与新建自动填充的目标目录，使用 vault 相对路径并支持子目录。留空时仅保留手动命令。 |
| 文件名日期格式 (`dateFormat`) | `YYYY-MM-DD` | Moment.js 格式，用于从文件名解析日期。 |
| 默认城市 (`defaultCity`) | 空 | 笔记没有地点字段时使用。 |
| 已缓存的城市 (`savedLocations` / `cityRecords` / `cityAliases`) | `{}` | 规范化城市身份（提供方 ID、地区/国家、坐标、时区）与别名映射；`savedLocations` 作为兼容镜像保留。设置页支持搜索、查看与逐条删除（详见 [docs/privacy.md](docs/privacy.md#5-如何查看与清除本地缓存)）。 |
| 日期字段 (`dateKey`) | `日期` | 优先读取的 Frontmatter 日期属性名。 |
| 地点字段 (`locationKey`) | `地点` | Frontmatter 地点属性名。 |
| 天气字段 (`weatherKey`) | `天气` | 天气写入的属性名。 |
| AQI 字段 (`aqiKey`) | `AQI` | AQI 写入的属性名。 |
| 天气模板 (`weatherTemplate`) | `{{condition}}（{{tmin}}~{{tmax}}℃）` | 支持 `{{condition}}`、`{{tmin}}`、`{{tmax}}`。 |
| AQI 模板 (`aqiTemplate`) | `{{aqi}}（{{category}}）` | 支持 `{{aqi}}`、`{{category}}`、`{{primary}}`。 |
| 新建日记时自动填充 (`autoFillOnCreate`) | 关闭 | 仅对日记文件夹内的 `.md` 文件生效。 |
| 自动填充延迟 (`autoFillDelayMs`) | `1500` | 单位毫秒，范围 500–5000，用作元数据更新后的有界静默稳定窗口（非第三方模板完成保证）。 |
| 记录字段来源 (`provenanceEnabled`) | 关闭 | 开启后在实际写入的天气/AQI 旁保存来源、日期、地点身份摘要与状态；关闭不会删除已有来源信息。 |
| 来源属性名 (`provenanceKey`) | `diary_weather_meta` | 来源命名空间属性名，须与日期/地点/天气/AQI 属性名互异。 |
| 天气归档自动更新 (`autoUpdateWeatherArchive`) | 关闭 | 仅更新确属插件且当前值/日期/地点/模板仍匹配的天气记录；需要先开启来源记录。 |
| AQI 归档自动更新 (`autoUpdateAqiArchive`) | 关闭（当前不可用） | AQI 归档可用时间未经验证，不按天气延迟类推，当前版本不提供可开启入口。 |

模板占位符说明：

- `{{tmin}}`、`{{tmax}}`：当日最低、最高气温，整数。
- `{{primary}}`：首要污染物，多个时以 `/` 分隔；AQI 不大于 50 时输出「无」。

城市缓存可在设置页通过「搜索城市」手动点选添加。非交互填充时遇到未缓存城市会自动调用 Geocoding：**仅当返回唯一（1 条）有效候选时自动写入缓存**；若返回多个候选（同名城市歧义）或零结果，插件会跳过该笔记并提示用户在设置页手动选择，绝不静默取第一条结果覆盖。

## 使用

### 命令

| 命令 | 行为 |
| --- | --- |
| 填充当前笔记的天气与 AQI | 仅写入为空的字段，保留已有值。 |
| 强制刷新当前笔记的天气与 AQI | 覆盖天气与 AQI，保留地点字段。 |
| 批量补全日记文件夹缺失的天气与 AQI | 先执行只读干跑预检并打开预览弹窗，展示路径、日期、地点、拟写字段、估算请求数与冲突/跳过原因；确认后逐篇复验、显示进度并支持取消。 |
| 取消正在进行的天气与 AQI 任务 | 取消当前进行中的手动、自动或批量任务（底层 `requestUrl` 无法物理中止，仅取消逻辑等待并阻止后续写入；已提交写入不回滚，详见 [docs/task-lifecycle.md](docs/task-lifecycle.md)）。 |
| 更新当前笔记的归档天气来源 | 单笔记、只在天气来源记录开启且归档资格满足时，重新请求归档端点并更新匹配记录。 |
| 采用当前笔记旧字段的来源记录（预览后确认） | 单笔记、逐字段预览；只有新抓取值与旧字段完全相等时才写入 `adopted-match` 记录，不修改用户字段。 |
| 回滚当前笔记的来源记录（预览后确认） | 仅在当前值仍匹配、命名空间未变化且存在一层 `previous` 时恢复旧值与旧记录，并抑制后续自动更新。 |
| 移除当前笔记的来源记录（预览后确认） | 只移除当前值仍匹配的字段来源，不修改天气/AQI 值，保留其它记录与未知键。 |

### 日期解析

1. 优先读取 Frontmatter 中配置的日期字段；字段存在且为合法日期时使用。
2. 否则按配置的文件名日期格式严格解析当前文件名。
3. 两者都失败时弹出提示并中止，不发出请求。

### 地点解析

1. 优先读取 Frontmatter 中配置的地点字段。
2. 字段为空时使用插件默认城市，并在写入时补全地点字段。
3. 地点不在缓存中时调用 Geocoding：仅唯一（1 条）有效候选时自动写入缓存；返回多个候选或零结果时跳过该笔记，不写缓存。
4. 无法自动确定城市时弹出提示，可在设置页通过「搜索城市」手动点选添加。

### 新建日记自动填充

开启「新建日记时自动填充」并填写日记文件夹后，仅对目标目录内新建的 `.md` 文件生效（留空仅保留手动命令；排除兄弟前缀目录及非 `.md` 文件）。插件会监听 `metadataCache` 的 `changed` 事件，在检测到有效 Frontmatter 元数据且日期、地点等关键事实合法稳定后，等待 `autoFillDelayMs`（500–5000 ms）静默窗口再执行填充，并受限于从首次 `create` 起算的有界总超时上限（8–15 秒）。

**边界与限制**：静默窗口是有界观测，**不保证**任意第三方模板插件已全部执行完毕；若一直未收到 `changed` 事件、仍含未解析模板占位符（如 `{{...}}`、`<%...%>`、`${...}`）、类型非法或超时未稳定，将跳过且不发起网络请求或写入，用户可随时执行手动命令补全。详见 [docs/auto-fill-readiness.md](docs/auto-fill-readiness.md)。

### 批量补全

- 仅处理目标日记文件夹（或 `/` 根目录）内文件名符合 `dateFormat` 的 `.md` 文件；留空时仅保留手动命令，排除兄弟前缀目录与非 `.md` 文件。
- **只读干跑预览**：触发命令后先只读扫描缓存元数据，**零网络请求、零笔记/配置写入、不读取正文**；列出可安全补全项及跳过/冲突原因（已有值、`0`/`false`/复杂对象、未解析模板、来源冲突或超出安全快照限制），并区分已缓存城市与需地理编码查询的未知城市，提示请求数为估算值及默认地点/来源元数据副作用。
- **逐篇复验与独立事务**：仅在用户确认当前选中计划后执行；每篇笔记在各自执行前与 `processFrontMatter` 回调内依据预览快照与 `TFile` 对象身份复验，中途修改/删除/重命名/替换或配置变化均以冲突跳过而不盲写，且限定只写入预览允许的字段。
- **有界执行与取消控制**：默认串行执行（每篇之间等待 500ms），弹窗实时显示已处理/总数、分类计数与实际已提交文件/字段数，并支持分页预览（每页固定行）与仅取消当前批量任务（不误杀无关手动任务）。已提交写入不会回滚。详见 [docs/batch-fill.md](docs/batch-fill.md)。

### 边界行为

- 日期超出全部预测接口外边界（`< 1940-01-01` 或 `> UTC 今天 + 15 天`）时直接提示超出范围，不发出地理编码与天气/AQI 请求；确定地点后天气与 AQI 各自按地点当地日期独立校验范围。
- 天气与 AQI 独立请求、独立降级：天气成功而 AQI 无历史数据时，仍正常写入天气。
- 默认模式不会覆盖已有字段；强制刷新与批量任务也不会向属性写入 `undefined`、`null` 或 `NaN`。
- 同一笔记正在处理时，重复触发会被忽略并提示。

### 来源与生命周期

来源记录默认关闭，升级不会改变现有笔记。开启后，插件在实际写入的天气/AQI 字段旁保存可配置命名空间（默认 `diary_weather_meta`），记录精确值、日期、地点身份摘要、端点/数据集、抓取时间、覆盖率与状态；不保存明文经纬度，未知模型写为 `model: null`。

- 没有来源属性的旧字段归用户所有，不会批量迁移或推测来源；显式“采用”只写入 `adopted-match`，表示新抓取值与旧字段匹配，**不表示知道原始作者或原始来源**。
- 自动更新默认关闭；当前版本仅支持天气归档自动更新，AQI 自动更新保持不可用。
- 用户对字段值的任何修改（含首尾空白）都会阻止自动覆盖。
- 天气归档资格为 `D <= 地点当地今天 − 6`，这是插件策略，不保证归档端点在当时一定可用；失败时保留旧值并记录脱敏的待更新标记。
- AQI 为 CAMS 模型瞬时值聚合，不是官方监测站 AQI；历史标签只是按日期推断，不保证数据已最终化。
- 回滚只支持一层 `previous`；普通强制刷新不保存历史值。移除来源记录不会删除天气/AQI 值。
- 插件只保证“已知快照不匹配时不盲写”；不声称 Obsidian Sync 冲突合并安全。
- 配置迁移保留未知键；城市缓存回滚是会话级行为，重载后旧缓存数据可能再次迁移。

完整边界见 [docs/provenance.md](docs/provenance.md)。以上均为合成测试与源码复核结论，未在真实桌面端、移动端、真实 Vault 或实时端点上验证。

## AQI 计算

按目标日期自动选择适用中国国家标准（基于 Open-Meteo 提供的 **CAMS 模式**逐小时估算浓度在本地计算，非中国官方监测站实测日报；详见 [docs/attribution.md](docs/attribution.md)）：

- **`2026-03-01` 及之后**：适用 **HJ 633-2026**（6 项指标，含 O3 日最大 8 小时；日评价浓度（含 24 小时均值与 O3 日最大 8 小时浓度）按 GB/T 8170 四舍六入五成双修约一次：CO 保留 1 位小数，其余保留整数）。
- **`2016-01-01` 至 `2026-02-28`**：适用 **HJ 633-2012**（含 `O3-1h` 共 7 项指标，日评价浓度保留未修约值）。
- **早于 `2016-01-01`**：无适用标准，返回不可用（NA，不写成 `0`）。

| 污染物 | 日浓度聚合 | HJ 633-2026 断点（µg/m³；CO 为 mg/m³） | HJ 633-2012 差异 |
| --- | --- | --- | --- |
| PM2.5 | 24 小时算术均值 | 0, 35, 60, 115, 150, 250, 350, 500 | 第三档断点为 `75` |
| PM10 | 24 小时算术均值 | 0, 50, 120, 250, 350, 420, 500, 600 | 第三档断点为 `150` |
| SO2 | 24 小时算术均值 | 0, 50, 150, 475, 800, 1600, 2100, 2620 | 同左 |
| NO2 | 24 小时算术均值 | 0, 40, 80, 180, 280, 565, 750, 940 | 同左 |
| CO | 24 小时算术均值 | 0, 2, 4, 14, 24, 36, 48, 60 | 同左 |
| O3 | 连续 8 小时滑动平均最大值 | 0, 100, 160, 215, 265, 800（上限 IAQI 300） | 另有 `O3-1h`（断点 0, 160, 200, 300, 400, 800, 1000, 1200） |

- **有效小时与窗口**：24 小时均值项目要求至少 `20` 个有效小时；O3 日最大 8 小时在当日 17 个连续 8 小时窗口中要求单窗至少 `6` 个有效小时、全日至少 `14` 个有效窗口（不足 14 窗但日最大 8h 浓度 `> 160 µg/m³` 时按 HJ 663 6.1.2 例外有效）。负值与非有限值视为无效，`0` 为有效值。
- **单位与修约**：CO 返回 `µg/m³` 时先除以 `1000` 换算为 `mg/m³`；无法识别的单位拒绝参与计算。
- **IAQI 取整与缺失规则**：`IAQI = ceil((I_hi - I_lo) / (BP_hi - BP_lo) × (C - BP_lo) + I_lo - 1e-9)`；除 **HJ 633-2012** 下的 O3-8h 外，浓度超过最高断点时取对应最高档位上限（`HJ 633-2026` 的 O3-8h 上限为 IAQI `300`，其余 5 项为 `500`）；在 **HJ 633-2012** 下，O3-8h 浓度 `> 800 µg/m³` 时**不**按 IAQI `300` 封顶，而是记 O3-8h 缺项并回退使用 `O3-1h`（超过 `1200 µg/m³` 时按 IAQI `500` 封顶）。所有污染物缺项则 AQI 为 NA；存在缺项时仅当可用污染物最大 IAQI `> 100` 才返回部分结果并标明缺项，若最大 IAQI `<= 100` 则 AQI 为 NA（不写 `0`）。

| AQI | 级别 |
| --- | --- |
| ≤ 50 | 优 |
| ≤ 100 | 良 |
| ≤ 150 | 轻度污染 |
| ≤ 200 | 中度污染 |
| ≤ 300 | 重度污染 |
| > 300 | 严重污染 |

AQI 大于 50 时，所有 IAQI 等于 AQI 的污染物并列记录为首要污染物。

## 数据源、隐私与署名

- 地理编码：`https://geocoding-api.open-meteo.com/v1/search`（仅发送搜索/城市名、数量与语言参数）
- 天气预报：`https://api.open-meteo.com/v1/forecast`（发送 `latitude`、`longitude`、`daily=weather_code,temperature_2m_max,temperature_2m_min`、`temperature_unit=celsius`、`timezone` 与 `start_date` / `end_date`；不发送用户城市别名，但会发送已解析城市的 IANA 时区标识）
- 历史天气：`https://archive-api.open-meteo.com/v1/archive`（同天气预报参数；不发送用户城市别名，但会发送已解析城市的 IANA 时区标识）
- 空气质量：`https://air-quality-api.open-meteo.com/v1/air-quality`（发送 `latitude`、`longitude`、`hourly=pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone`、`timezone` 与 `start_date` / `end_date`；不发送用户城市别名，但会发送已解析城市的 IANA 时区标识）

插件自身源码**不读取或上传笔记正文**（写入 Frontmatter 时由 Obsidian `processFrontMatter` 在本地内部读取并重新序列化文件），**不包含客户端遥测或广告**，但 HTTPS 请求会按网络协议向 Open-Meteo 暴露连接元数据（IP 地址、请求时间戳与客户端请求头）。配置与城市缓存保存在 `<vault>/.obsidian/plugins/diary-weather-china-aqi/data.json`，可选来源记录保存于笔记 Frontmatter（不含明文经纬度）。

- 完整网络请求、批处理风险、物理取消限制与缓存清除步骤见 [docs/privacy.md](docs/privacy.md)。
- Open-Meteo（CC BY 4.0 / 免费非商业条款）、Copernicus CAMS / C3S 与 GeoNames 署名及模型限制见 [docs/attribution.md](docs/attribution.md)。
- 任务生命周期与取消语义见 [docs/task-lifecycle.md](docs/task-lifecycle.md)。

## 代码结构

```text
src/
├── main.ts                        # 生命周期、命令、设置持久化与任务调度
├── settings.ts                    # 设置接口、默认值与设置页 UI
├── types.ts                       # 城市、天气、AQI 与来源记录类型
├── globals.d.ts                   # window.moment 类型声明
├── api/
│   ├── openMeteo.ts               # Geocoding / Weather / AirQuality 请求与校验
│   └── requestQueue.ts            # 全局并发队列、Retry-After、熔断与内存 LRU 缓存
├── core/
│   ├── aqi.ts                     # HJ 633-2026 / HJ 633-2012 纯函数计算
│   ├── autoFillReadiness.ts       # 新建笔记元数据就绪观测与有界静默窗口
│   ├── batchPlanner.ts            # 批量只读干跑规划与行前条件快照
│   ├── batchRunner.ts             # 有界批量执行器与逐篇复验
│   ├── boundedSnapshot.ts         # 有界深层 Frontmatter 序列化与摘要
│   ├── cityCache.ts               # 城市身份记录、别名索引与缓存迁移/回滚
│   ├── noteProcessor.ts           # 快照、日期/地点解析、模板与 processFrontMatter 写入
│   ├── provenance.ts              # 每字段来源校验与所有权判定
│   ├── provenanceActions.ts       # 采用、回滚、移除与单篇来源迁移
│   ├── provenanceHash.ts          # 跨平台 SHA-256 摘要
│   ├── settingsMigration.ts       # data.json 配置 schema 迁移规划
│   ├── settingsValidation.ts      # 设置与危险键运行时校验
│   ├── taskLifecycle.ts           # 世代令牌、取消信号与 TFile 对象锁
│   └── weatherCodes.ts            # WMO 天气码中文映射
└── ui/
    ├── batchPreviewModal.ts       # 批量干跑分页预览弹窗
    ├── batchProgressModal.ts      # 批量进度与取消弹窗
    ├── citySearchModal.ts         # 城市搜索与多候选人工选择弹窗
    ├── folderSuggest.ts           # 日记文件夹路径补全
    └── provenancePreviewModal.ts  # 采用/回滚/移除确认弹窗
```

Python 维护策略：插件本体与测试均不使用 Python，早期 `weather.py` 已按维护者决定移除；详见 [docs/python-maintenance.md](docs/python-maintenance.md)。

## 开发约束

- 所有网络请求必须使用 `requestUrl`，不得使用原生 `fetch` 或第三方 HTTP 库。
- Frontmatter 修改必须使用 `processFrontMatter`，不得手写解析或覆盖文件内容。
- 不得引入 `fs`、`path`、`os`、`http` 等 Node.js 内置模块，以保持移动端兼容。
- 日期处理使用 Obsidian 内置的 `window.moment`。
- 构建配置只生成 `main.js`，运行时依赖仅 `obsidian`。

## 限制

- 历史天气与空气质量数据的实际可用范围取决于 Open-Meteo 上游；较早日期可能无 AQI 数据或早于 `2016-01-01` 无适用 AQI 标准。
- 城市缓存以提供方 ID、地区/国家与坐标作为身份键，用户输入名称作为独立别名索引；非交互场景遇到同名多候选会跳过并提示在设置页手动选择。
- 批量补全只识别目标日记文件夹内文件名符合 `dateFormat` 的 `.md` 笔记。
- 插件只修改 Frontmatter，不改变笔记正文（`processFrontMatter` 不保证 YAML 字节级排版完全不变）。
- 本文与相关文档结论基于源码审查与离线合成测试；真实 Obsidian 桌面端、iOS/Android 移动端、真实 Vault 与实时 Open-Meteo 端点尚未实机验收。

## 许可与发布门禁

- **插件代码许可证与作者**：本插件源码依据 [MIT 许可证](LICENSE)（`Copyright (c) 2026 SyuanVenn`）发布，公开作者署名为 `SyuanVenn`（见 `manifest.json` 与 `package.json`）。
- **发布门禁状态**：代码许可证与作者署名（D-P6-1 / D-P6-2）、P6.1 与 G6 均已通过独立验收并在完成集成并核验同一产品代码树；G6 的实际远端 GitHub Actions CI（run 47052895744，审查提交 `5d459ef`）成功运行，Node 22 下默认与 `America/Los_Angeles` 两种时区均通过 393 项 TypeScript 测试与 15 项发布工具测试，依赖审计为 0 漏洞，六文件构建产物与 API 摘要一致（`release-build.yml` / `actions/attest` 未执行，未声称 Sigstore 证明）。当前仍**不可正式发布**——尚待 G7 实机门禁（独立本地技术终审已通过，268 项独立检查通过；桌面/iOS/Android 实机签字仍缺失）（见 [docs/release-checklist.md](docs/release-checklist.md)、[docs/ci.md](docs/ci.md) 与 [docs/maintainer-decisions.md](docs/maintainer-decisions.md)）。
- **上游数据许可**：天气、空气质量与地名数据依赖 Open-Meteo（CC BY 4.0，免费端点限非商业用途）、Copernicus CAMS/C3S 与 GeoNames，详见 [docs/attribution.md](docs/attribution.md)。
- **发布检查清单**：见 [docs/release-checklist.md](docs/release-checklist.md)。

实机验收步骤与未签字记录见 [实机验收手册](docs/manual-validation-kit.md)、[签字模板](docs/platform-signoff.json)；仅使用新建合成 Vault。恢复能力与限制见 [回滚手册](docs/rollback-runbook.md)。
