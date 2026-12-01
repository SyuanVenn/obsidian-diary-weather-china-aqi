# Diary Weather & China AQI

一款 Obsidian 插件：为日记笔记自动填充天气与中国国标空气质量指数（AQI）。数据来自 [Open-Meteo](https://open-meteo.com/)，无需 API Key，支持桌面端与移动端。

## 功能亮点

- **免 API Key**：直接调用 Open-Meteo 公共接口，无需注册账号或配置密钥。
- **中国国标 AQI**：按 HJ 633-2012 的污染物断点与 IAQI 算法计算，而不是照搬上游返回的欧美标准 AQI；AQI 大于 50 时同时记录首要污染物。
- **历史回填**：目标日期早于今天 5 天时自动切换历史归档接口，可补全旧日记；支持按日记文件夹批量补全。
- **全平台**：`manifest.json` 设置 `isDesktopOnly: false`；所有请求通过 Obsidian `requestUrl`，不依赖任何 Node.js 内置模块，iOS 与 Android 均可运行。
- **多种触发方式**：填充当前笔记、强制刷新、批量补全、新建日记自动填充。
- **模板化输出**：天气与 AQI 的写入格式均可自定义。
- **安全写入**：通过 `processFrontMatter` 修改属性；天气与 AQI 独立请求、独立降级，失败时不会写入空值。

## 工作原理

1. 从笔记的 Frontmatter 日期字段或文件名解析日期。
2. 从 Frontmatter 地点字段或插件默认城市确定地点，必要时调用 Geocoding 接口并缓存坐标。
3. 根据日期选择 Open-Meteo 预报或历史归档接口获取天气。
4. 获取逐小时污染物浓度，按 HJ 633-2012 聚合为当日 AQI。
5. 按模板渲染后，通过 `processFrontMatter` 写入笔记属性。

## 安装

### 手动安装

1. 获取或构建 `main.js`、`manifest.json`、`styles.css`（构建方式见下文）。
2. 在 vault 中创建目录 `.obsidian/plugins/diary-weather-china-aqi/`，将上述文件放入。
3. 重启 Obsidian，或执行命令「重新加载应用而不保存」。
4. 打开 设置 → 第三方插件，关闭受限模式并启用 **Diary Weather & China AQI**。

移动端可将同一插件目录同步到 vault 的对应位置，无需额外原生依赖。

### 从源码构建

需要 Node.js 18+ 与 npm：

```bash
npm install
npm run build
```

构建产物为项目根目录的 `main.js`。`npm run build` 会先执行 `tsc -noEmit` 类型检查，再由 esbuild 打包。开发时可运行 `npm run dev` 进入 watch 模式。

最低 Obsidian 版本：1.5.0。

## 配置

在 设置 → 第三方插件 → Diary Weather & China AQI 中配置。

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| 日记文件夹 (`diaryFolder`) | 空 | 批量补全与新建自动填充的目标目录，使用 vault 相对路径并支持子目录。留空时仅保留手动命令。 |
| 文件名日期格式 (`dateFormat`) | `YYYY-MM-DD` | Moment.js 格式，用于从文件名解析日期。 |
| 默认城市 (`defaultCity`) | 空 | 笔记没有地点字段时使用。 |
| 已缓存的城市 (`savedLocations`) | `{}` | 城市名到经纬度、时区的缓存。设置页提供搜索、查看和删除，无需手工编辑。 |
| 日期字段 (`dateKey`) | `日期` | 优先读取的 Frontmatter 日期属性名。 |
| 地点字段 (`locationKey`) | `地点` | Frontmatter 地点属性名。 |
| 天气字段 (`weatherKey`) | `天气` | 天气写入的属性名。 |
| AQI 字段 (`aqiKey`) | `AQI` | AQI 写入的属性名。 |
| 天气模板 (`weatherTemplate`) | `{{condition}}（{{tmin}}~{{tmax}}℃）` | 支持 `{{condition}}`、`{{tmin}}`、`{{tmax}}`。 |
| AQI 模板 (`aqiTemplate`) | `{{aqi}}（{{category}}）` | 支持 `{{aqi}}`、`{{category}}`、`{{primary}}`。 |
| 新建日记时自动填充 (`autoFillOnCreate`) | 关闭 | 仅对日记文件夹内的 `.md` 文件生效。 |
| 自动填充延迟 (`autoFillDelayMs`) | `1500` | 单位毫秒，范围 500–5000，用于等待日记模板写入完成。 |

模板占位符说明：

- `{{tmin}}`、`{{tmax}}`：当日最低、最高气温，整数。
- `{{primary}}`：首要污染物，多个时以 `/` 分隔；AQI 不大于 50 时输出「无」。

城市缓存可在设置页通过「搜索城市」添加。首次在笔记中使用未缓存的城市时，插件会自动调用 Geocoding 并取第一条匹配结果写入缓存。

## 使用

### 命令

| 命令 | 行为 |
| --- | --- |
| 填充当前笔记的天气与 AQI | 仅写入为空的字段，保留已有值。 |
| 强制刷新当前笔记的天气与 AQI | 覆盖天气与 AQI，保留地点字段。 |
| 批量补全日记文件夹缺失的天气与 AQI | 递归扫描日记文件夹，处理文件名符合日期格式且天气或 AQI 为空的笔记。 |

### 日期解析

1. 优先读取 Frontmatter 中配置的日期字段；字段存在且为合法日期时使用。
2. 否则按配置的文件名日期格式严格解析当前文件名。
3. 两者都失败时弹出提示并中止，不发出请求。

### 地点解析

1. 优先读取 Frontmatter 中配置的地点字段。
2. 字段为空时使用插件默认城市，并在写入时补全地点字段。
3. 地点不在缓存中时自动调用 Geocoding，取第一条结果写入缓存。
4. 查询不到时弹出提示，可在设置页通过「搜索城市」手动添加。

### 新建日记自动填充

开启「新建日记时自动填充」并填写日记文件夹后，在目标目录内新建 `.md` 文件会触发自动填充。插件会延迟 `autoFillDelayMs` 毫秒，待日记模板写入完成后再执行；若文件尚未进入元数据缓存，会再等待最多 3 秒。

### 批量补全

- 仅处理文件名符合 `dateFormat` 的 `.md` 文件；Frontmatter 日期不能替代文件名格式。
- 递归包含子目录。
- 仅处理天气或 AQI 为空的笔记；两者都已有值时跳过。
- 严格串行执行，每篇之间等待 500ms；右上角显示 `正在补全：n/total…`，结束后给出汇总。
- 单篇失败不会中断批量任务，失败详情输出到开发者工具控制台。

### 边界行为

- 日期晚于今天 15 天以上时直接提示「超出天气预报日期范围」，不发出无效请求。
- 天气与 AQI 独立请求、独立降级：天气成功而 AQI 无历史数据时，仍正常写入天气。
- 默认模式不会覆盖已有字段；强制刷新与批量任务也不会向属性写入 `undefined`、`null` 或 `NaN`。
- 同一笔记正在处理时，重复触发会被忽略并提示。

## AQI 计算

采用 HJ 633-2012 的断点与 IAQI 算法。

| 污染物 | 日浓度聚合 | 浓度断点（µg/m³；CO 为 mg/m³） |
| --- | --- | --- |
| PM2.5 | 24 小时算术均值 | 0, 35, 75, 115, 150, 250, 350, 500 |
| PM10 | 24 小时算术均值 | 0, 50, 150, 250, 350, 420, 500, 600 |
| SO2 | 24 小时算术均值 | 0, 50, 150, 475, 800, 1600, 2100, 2620 |
| NO2 | 24 小时算术均值 | 0, 40, 80, 180, 280, 565, 750, 940 |
| CO | 24 小时算术均值 | 0, 2, 4, 14, 24, 36, 48, 60 |
| O3 | 连续 8 小时滑动平均的最大值 | 0, 100, 160, 215, 265, 800 |

- 24 小时均值要求有效小时数不少于 18；O3 的 8 小时滑动平均要求有效小时数不少于 8。
- CO 返回单位为 µg/m³ 时先换算为 mg/m³。
- IAQI = `floor((I_hi - I_lo) / (BP_hi - BP_lo) × (C - BP_lo) + I_lo + 0.5 + 1e-9)`；超过最高断点时取最高档位上限。
- 当日 AQI 取所有有效污染物 IAQI 的最大值：

| AQI | 级别 |
| --- | --- |
| ≤ 50 | 优 |
| ≤ 100 | 良 |
| ≤ 150 | 轻度污染 |
| ≤ 200 | 中度污染 |
| ≤ 300 | 重度污染 |
| > 300 | 严重污染 |

AQI 大于 50 时，所有 IAQI 等于 AQI 的污染物并列记录为首要污染物。

## 数据源与隐私

- 地理编码：`https://geocoding-api.open-meteo.com/v1/search`
- 天气预报：`https://api.open-meteo.com/v1/forecast`
- 历史天气：`https://archive-api.open-meteo.com/v1/archive`
- 空气质量：`https://air-quality-api.open-meteo.com/v1/air-quality`

插件仅向上述地址发起请求，不包含遥测或统计上报。城市缓存、模板与属性名等配置保存在插件目录的 `data.json` 中。

## 代码结构

```text
src/
├── main.ts                 # 生命周期、命令、自动填充与批量任务
├── settings.ts             # 设置接口、默认值与设置页
├── types.ts                # 城市、天气、AQI 类型
├── globals.d.ts            # window.moment 类型声明
├── api/
│   └── openMeteo.ts        # Geocoding / Weather / AirQuality 请求封装
├── core/
│   ├── weatherCodes.ts     # WMO 天气码中文映射
│   ├── aqi.ts              # HJ 633-2012 纯函数计算
│   └── noteProcessor.ts    # 日期/地点解析、模板渲染、Frontmatter 写入
└── ui/
    ├── folderSuggest.ts    # 日记文件夹路径补全
    └── citySearchModal.ts  # 城市搜索与缓存
```

`weather.py` 是早期 Python 参考实现，插件运行不依赖它。

## 开发约束

- 所有网络请求必须使用 `requestUrl`，不得使用原生 `fetch` 或第三方 HTTP 库。
- Frontmatter 修改必须使用 `processFrontMatter`，不得手写解析或覆盖文件内容。
- 不得引入 `fs`、`path`、`os`、`http` 等 Node.js 内置模块，以保证移动端兼容。
- 日期处理使用 Obsidian 内置的 `window.moment`。
- 构建配置只生成 `main.js`，运行时依赖仅 `obsidian`。

## 限制

- 历史空气质量数据的可用范围取决于 Open-Meteo 上游；较早日期可能只有天气、没有 AQI。
- 城市缓存以城市名称为键，同名城市会互相覆盖；搜索时可依据省份/国家区分。
- 批量补全只识别文件名符合日期格式的笔记。
- 插件只修改 Frontmatter，不改变笔记正文。

## 许可

MIT
