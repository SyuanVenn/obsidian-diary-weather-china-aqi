# Phase 4 / P4.1 设计预备：字段来源（provenance）与生命周期合同

> 状态：**设计草案，待维护者批准产品决定**。本文件不是实现，也不构成 P4.1 PASS。
> 基线：`f0cda85869c6ca1e249f947b93a61122d3f4f6b0`（`f0cda85`）。
> 工作目录：`/tmp/diary-g02.Was4HG/integration`。本任务只读代码；未修改仓库、未更新调度状态、未提交/推送、未访问真实 Vault、未发送实时 API 请求。
> 另：REPAIR-003 正在其他工作树处理城市缓存迁移不变量；本设计**不依赖**其未完成实现，P4.2/P4.3 落地前必须基于其集成后的 SHA 重新核对。

---

## 1. 结论摘要

推荐一套“**默认不改变现有笔记形态**”的方案：

1. **保留现有天气/AQI 字符串格式不变**。Provenance 只新增一个可配置的命名空间属性，不替换、不改写既有 `天气`/`AQI` 的渲染结果。
2. **默认不向新填充笔记写入 provenance**。新增 `provenanceEnabled = false`；只有维护者批准并由用户显式开启后才写。若批准“默认开启”，则必须明确接受所有新填充笔记新增持久化属性、同步体积与位置元数据变化。
3. **默认命名空间属性名建议为 `diary_weather_meta`**，值为一个对象，内部固定键为 `schemaVersion`、`writer`、`writerVersion`、`weather`、`aqi`。属性名可配置，并与四个既有字段名做互异校验。
4. **旧字段归用户**。没有 provenance 的非空 `天气`/`AQI` 一律视为 `legacy-unknown`，默认填充不补 provenance，自动更新绝不触碰。
5. **自动更新默认关闭，天气与 AQI 分开控制**。天气沿用现有“5 天后走归档”的路由策略；AQI 的归档延迟与数据集切换在 API 响应中不可见，推荐 P4.2 暂不启用 AQI 自动更新，除非维护者批准一个明确的、经过验证的策略。
6. **只更新插件所有且当前值仍匹配的记录**。自动更新前同时校验：命名空间归属、字段名、日期、地点身份、模板哈希、当前值快照/哈希、配置版本、归档资格。任一不匹配即跳过并报告。
7. **碰撞不覆盖**。命名空间属性已有用户数据、外来 `writer`、损坏结构或更高 `schemaVersion` 时，不静默改写；推荐阻断该笔记的天气/AQI 写入并返回冲突，由用户改属性名或清理。
8. **Provenance 存在笔记内**，随笔记同步；不建立本地数据库作为第二事实来源。支持一层 `previous` 备份用于自动归档更新的回滚；普通填充不保存历史值。
9. **schemaVersion 迁移幂等、保留未知键**；旧笔记不批量重写、不推测来源，只有显式选择文件并预览后才能采用。
10. **一个必须先修的既有缺口**：当前 `mergeSettingsData` 在加载时会丢弃 `data.json` 的未知顶层键。P4.3 在加入任何 settings schema 迁移前必须先修复这一点，否则可能造成配置数据丢失。

需要维护者批准的产品决定见第 6 节（D1–D8）。其中最关键的是 **D1 默认是否新增持久化属性**、**D2 属性名与布局**、**D3 已有同名字段的处理**。

---

## 2. 范围与边界

### 2.1 本设计覆盖

- 每人字段 provenance 的持久化结构、来源字段含义、所有权判定、自动更新条件、碰撞保护、同步/冲突/回滚语义、schemaVersion 迁移。
- 天气与 AQI 两条**独立**生命周期及归档资格。
- 给 P4.2（数据状态机与历史更新）与 P4.3（兼容迁移与文档）的最小接口契约、文件范围和合成验收矩阵。
- 维护者需要批准的产品决定。

### 2.2 本设计不覆盖

- 不实现代码、不修改 `src/`、`test/`、文档或调度状态。
- 不决定真实 Vault 的迁移执行；不进行批量重写。
- 不验证真实 Obsidian 桌面/移动端 UI 对嵌套属性的显示，不验证 Obsidian Sync 的冲突解决。
- 不声称 Open-Meteo 的模型、归档延迟或数据集在具体地点/日期上的保证。
- 不处理 Phase 5 的调度、取消、卸载（仅指出 provenance 写入必须复用现有快照/回调冲突检查）。
- 不处理 Phase 6 的许可证、CI、发布与正式隐私文档（但第 7 节列出隐私风险）。

---

## 3. 现状核实

### 3.1 当前写入路径

`src/core/noteProcessor.ts` 的 `fillNote` 已是“读取快照 → 网络查询 → 生成计划 → `processFrontMatter` 提交”的结构：

- 快照包含文件对象/路径/基名、配置版本、日期字段与地点字段原值。
- 默认模式只写空白字段；`force` 只覆盖请求期间未被修改的文本字段。
- 天气、AQI 独立请求、独立降级；`processFrontMatter` 回调内重新检查日期/地点源字段与目标字段。
- 成功写入的字段仅为 `locationKey`、`weatherKey`、`aqiKey`，没有来源、状态、抓取时间或覆盖率。

当前可见字段格式（必须保持）：

- 天气默认模板：`{{condition}}（{{tmin}}~{{tmax}}℃）`，例如 `晴（1~10℃）`。
- AQI 默认模板：`{{aqi}}（{{category}}）`，例如 `50（优）`。
- 地点字段只在空白时补写；天气/AQI 的渲染字符串由既有 `renderTemplate` 生成。

### 3.2 AQI 结果中已有、可复用的元数据

`src/types.ts` 的 `AqiResult` 已包含：

- `value`（可为 `null`）、`standard`（`HJ 633-2026` / `HJ 633-2012` / `unsupported`）、`category`、`primaryPollutants`、`missing`、`perPollutant`、`coverage`、`quality`、`source`、`notes`。
- `quality.providerSampleType` 固定为 `"instantaneous-model"`。
- `coverage` 有 `expectedHours`、`o3ValidWindows`、`o3ExpectedWindows`；`perPollutant[label]` 有 `validHours`、`expectedHours`、`status`。
- `source` 固定为 `"open-meteo-cams-model"`，这是插件依据提供方文档给出的标签，**不是 API 响应里的模型/数据集字段**。

### 3.3 API 实际能区分的来源信息（不编造）

| 信息 | 当前 API/代码实际可区分 | 可写入 provenance | 不可声称 |
|---|---|---|---|
| 天气端点 | `fetchWeather` 按日期路由 `api.open-meteo.com/v1/forecast` 或 `archive-api.open-meteo.com/v1/archive` | `endpoint: "forecast" \| "archive"` | 响应未返回具体模型（ERA5/ERA5-Land/IFS/自动预报模型） |
| 天气数据集/模型 | 响应只有坐标、时区、偏移、日数组、单位；没有 `model`/`dataset` 字段 | `model: null`，`measurement: "model"` | 不写 `"ERA5"`、`"ERA5-Land"`、`"IFS"` 等未由响应确认的名字 |
| 天气抓取时间 | 响应无抓取时间 | 插件注入时钟，UTC ISO | 不声称提供方生成时间 |
| 天气覆盖率 | 日数组长度/单位/日期已校验；成功即完整 | `kind: "weather-daily"`，1/1 | 不把日值说成实测站点观测 |
| AQI 端点 | 固定 `air-quality-api.open-meteo.com/v1/air-quality` | `endpoint: "air-quality"` | 响应未返回数据集/区域/模型 |
| AQI 数据集 | 提供方文档称 CAMS 自动选择欧洲/全球；响应无 `dataset`/`model`/区域字段 | `dataset: "cams"`，`model: null` | 不写具体 CAMS 产品、区域或分辨率 |
| AQI 样本类型 | 插件依据文档/代码标注为模式瞬时值 | `sampleType: "instantaneous-model"` | 不称实测小时均值、监测站数据或官方 AQI |
| AQI 标准 | 插件按日期计算 `standardForDate` | `standard: "HJ 633-2026" \| "HJ 633-2012"` | 不称提供方返回的标准 |
| AQI 覆盖率 | 插件从小时序列计算 | `coverage`/`missing`/`perPollutant` | 不补造未观测小时或模型保证 |
| 地点身份 | `cityRecords` 有 `provider`/`providerId`/`admin1`/`country`/坐标/时区；`cityIdentityKey` 可生成稳定键 | provider + providerId + 时区 + 身份哈希 | 不把城市名当唯一身份；不把设备时区当地点时区 |
| 状态 | 插件按日期/端点策略推导 | `state` + `stateBasis: "plugin-policy"` | 不称 API 返回生命周期状态 |

**结论：** 能诚实写入的是“端点 + 插件推导的状态/标准/覆盖率/抓取时间 + 地点身份 + 渲染值”；不能诚实写入的是“具体预报/归档模型名、CAMS 具体数据集、AQI 归档延迟保证”。设计中对未知项一律用 `null` 或文档化策略，不用近似值冒充。

### 3.4 城市身份在解析链路上被截断

`resolveCachedCity` 返回 `cityLocationFromRecord(record)`，只保留 `name`、`lat`、`lon`、`timezone`，丢弃 `provider`、`providerId`、`admin1`、`country`。因此：

- 现有天气/AQI 请求不需要身份，行为正确。
- Provenance 需要地点身份。P4.2 必须让解析结果同时带回记录身份，或新增只读的 `resolveCityRecord`，不能只凭显示名判定“同一地点”。
- 旧缓存迁移记录使用 `provider: "legacy-cache"`、`providerId: 0`；手工选择使用 `manual` 或缺省。身份哈希必须覆盖这些情况。

### 3.5 旧字段没有来源，且无法可靠反推

- 非空 `天气`/`AQI` 可能是旧版插件写入、用户手写、其他工具写入。现有代码不记录来源，也无法从字符串格式可靠区分。
- 因此旧字段一律按“用户所有 / 未知来源”处理；不能因为值“看起来像模板输出”就补 provenance。

### 3.6 配置持久化会丢弃未知键（既有缺口）

`src/main.ts` 的 `mergeSettingsData` 只复制 `DEFAULT_SETTINGS` 中的键，未知键在加载时丢失；`copySettings` 本身通过对象展开保留其收到的未知键，但无法恢复加载时已丢弃的内容。结果：

- `data.json` 中不属于当前 `PluginSettings` 的顶层键，在下次保存后可能丢失。
- 这与 Phase 4 “配置迁移 schemaVersion 幂等、保留未知键”直接冲突。
- 本设计将其列为 P4.3 **前置修复项**；在修复前不应把新的 provenance 设置写入 `data.json`。

---

## 4. 推荐设计

### 4.1 属性布局：单一可配置命名空间

推荐在 Frontmatter 中新增一个属性（默认 `diary_weather_meta`），值为对象：

```yaml
diary_weather_meta:
  schemaVersion: 1
  writer: diary-weather-china-aqi
  writerVersion: "0.1.0"
  weather:
    ...每字段记录...
  aqi:
    ...每字段记录...
```

理由：

- 一个属性、内部两个固定记录，避免给笔记增加十几个顶层属性。
- 属性名可配置，便于避开用户已有的同名属性。
- 未知顶层键和未知子键可以原样保留，便于未来扩展。
- 数据随笔记同步；不引入本地数据库，不需要解释“本地存储与笔记谁为准”。

**不推荐**把 provenance 做成多个扁平顶层属性（碰撞面大、用户属性面板噪音大），也不推荐把 JSON 字符串塞进一个字符串属性（转义/可读性/合并都更差）。

### 4.2 每字段记录结构

每个 `weather` / `aqi` 记录建议包含：

| 键 | 必选 | 含义 |
|---|---|---|
| `fieldKey` | 是 | 写入时使用的 Frontmatter 属性名（如 `天气`）。用户改属性名后，旧记录不再匹配。 |
| `value` | 是 | 实际写入字段的**精确渲染字符串**。用于所有权判断，不重新渲染。 |
| `valueSha256` | 否 | `value` 的 UTF-8 SHA-256 十六进制；运行环境有 `crypto.subtle` 时写入。没有时省略，读取方以 `value` 精确比较为准。 |
| `date` | 是 | 笔记解析出的目标日期 `YYYY-MM-DD`（不是抓取日期）。 |
| `location` | 是 | 地点身份对象，见 4.2.1。 |
| `source` | 是 | 来源对象，见 4.2.2。 |
| `standard` | 是 | 天气为 `null`；AQI 为 `HJ 633-2026` / `HJ 633-2012`。 |
| `fetchedAt` | 是 | 插件接受响应并生成记录时的 UTC ISO 8601 字符串。 |
| `state` | 是 | `forecast` / `provisional` / `historical-model`。旧字段的 `manual`/`legacy-unknown` 只在内存判定，不写入。 |
| `stateBasis` | 是 | `plugin-policy`（或 `endpoint+plugin-policy`），明确状态不是 API 返回。 |
| `coverage` | 是 | 按字段类型区分的覆盖率摘要，见 4.2.3。 |
| `templateSha256` | 是 | 生成 `value` 时使用的模板字符串哈希；模板变化后禁止自动更新。 |
| `pending` | 否 | 自动归档更新失败时写入：`{ since, lastAttemptAt, reasonKind }`；成功或重新抓取后移除。不存原始错误正文。 |
| `previous` | 否 | 仅自动归档更新使用的一层旧记录，用于回滚；普通填充不写。 |

#### 4.2.1 `location`

```ts
interface ProvenanceLocation {
  alias: string;                 // 解析时使用的地点字段文本或默认城市名
  resolvedFrom: "note" | "default";
  name: string;                  // 城市记录 name
  provider: string;              // open-meteo-geocoding / manual / legacy-cache
  providerId: number;            // 0 表示旧缓存或手工记录
  admin1?: string;
  country?: string;
  timezone: string;
  identity: string;              // 由 cityIdentityKey 派生的稳定标识；推荐 SHA-256
}
```

- **不默认持久化原始经纬度**；`identity` 由 `provider + providerId + admin1 + country + 坐标 + 时区` 规范化后哈希得到。这样能比较“是否同一地点”，但不把坐标明文写进笔记。若维护者要求可审计坐标，见 D5。
- `alias` 与 `resolvedFrom` 用于**无网络**地判断当前笔记是否仍指向同一地点：当前地点字段文本必须等于 `alias`；若 `resolvedFrom === "default"`，当前仍须为空且默认城市未变；再用缓存解析结果比较 `identity`。缓存未命中时跳过自动更新，不静默触发地理编码。
- 旧缓存 `providerId` 为 0 时，`identity` 仍必须稳定且可比较；实现可用哈希，不把坐标明文写入。

#### 4.2.2 `source`

```ts
interface ProvenanceSource {
  provider: "open-meteo";
  endpoint: "forecast" | "archive" | "air-quality";
  dataset: "weather" | "cams";
  model: null;                   // API 未返回具体模型；不要填猜测值
  sampleType: "daily-model" | "instantaneous-model";
  measurement: "model";          // 明确不是 official observation
}
```

- 天气：`endpoint` 由 `fetchWeather` 的实际路由给出；`dataset: "weather"`；`sampleType: "daily-model"`；`measurement: "model"`。
- AQI：`endpoint: "air-quality"`；`dataset: "cams"`；`sampleType: "instantaneous-model"`；`measurement: "model"`。
- `model` 保持 `null`，并在文档中说明“Open-Meteo 自动选择，响应未报告”。不得写 `ERA5`、`CAMS Europe` 等未经响应确认的名字。
- 可选增加 `providerVersion`/`apiVersion`，但当前无可靠来源，建议不写。

#### 4.2.3 `coverage`

天气（成功即完整）：

```ts
{
  kind: "weather-daily";
  expectedDays: 1;
  validDays: 1;
  fields: ["weather_code", "temperature_2m_max", "temperature_2m_min"];
}
```

AQI（来自既有 `AqiResult`，不新增计算）：

```ts
{
  kind: "aqi-daily";
  expectedHours: 24;
  o3ValidWindows: number;
  o3ExpectedWindows: number;
  missing: string[];             // AqiResult.missing
  perPollutant: Record<string, {
    validHours: number;
    expectedHours: number;
    status: "valid" | "missing";
  }>;
}
```

- 不把 `AqiResult.perPollutant` 的浓度/IAQI 全量复制进 provenance；显示值已在 `AQI` 字段。若维护者需要更完整审计，再单独决定。
- `missing` 为空表示完整；非空表示部分结果，`AQI` 字段仍可能是有效值（现有规则）。

### 4.3 天气 / AQI 分开的生命周期

`state` 是插件策略标签，不是 API 返回。`stateBasis` 固定写明这一点。

#### 4.3.1 天气

设 `D` 为目标日期，`T` 为地点时区的“今天”（当地零点）。沿用现有路由：`D < T - 5 天` 走归档，否则走预报。

| 条件 | 实际端点 | `state` |
|---|---|---|
| `D > T` | forecast | `forecast` |
| `T - 5 天 <= D <= T` | forecast | `provisional` |
| `D < T - 5 天` | archive | `historical-model` |

- 边界按现有代码：`D = T - 5` 走预报；`D = T - 6` 走归档。
- `historical-model` 只表示“来自归档端点”；天气归档可能是再分析或模型，**不是实测站点观测**。具体模型为 `null`。
- 自动归档资格：`D <= T - 6`（与路由一致）。归档端点失败时保留旧值并写 `pending`，不把旧值改标为历史。

#### 4.3.2 AQI

| 条件 | `state` | 说明 |
|---|---|---|
| `D > T` | `forecast` | 空气质量预报，模型值 |
| `D == T` | `provisional` | 当日模型值，可能变化 |
| `D < T` | `historical-model` | 历史 CAMS 模型/再分析类数据；**不是官方监测站 AQI** |

- 当前实现所有日期都使用同一个 `air-quality` 端点；响应不返回数据集/模型/延迟。`historical-model` 是按日期推断的保守类别，不保证该日期数据已经“最终化”。
- **AQI 归档可用时间未核实**。因此推荐 P4.2 **不启用 AQI 自动更新**；用户仍可显式强制刷新。若维护者希望自动更新 AQI，必须在授权后通过真实 API 小样本验证“哪些日期/区域的数据何时稳定”，再定义 `aqiArchiveDelayDays` 或明确的可用性规则。不得凭天气的 5 天延迟类推。
- AQI 日期早于 2016-01-01 时 `standardForDate` 返回 `unsupported`，当前不写值；设计上也不写 provenance（没有渲染值就没有记录）。

#### 4.3.3 旧字段 / 用户修改

- 没有 provenance 的非空字段：内存判定 `legacy-unknown`，归用户所有。
- provenance 存在但当前字段文本与 `value`（及可选 `valueSha256`）不一致：内存判定 `manual`（用户已改），归用户所有；**不自动改写 provenance 去“标记”用户修改**。
- 空白字段：仍可按显式填充命令写入；写入后生成新的 provenance。自动更新不填空白。

### 4.4 所有权与自动更新规则

#### 4.4.1 所有权判定

```ts
type Ownership =
  | { kind: "plugin"; record: FieldProvenance }
  | { kind: "user"; reason:
      | "no-provenance"       // 旧字段/用户字段
      | "value-mismatch"      // 用户改过值
      | "invalid-provenance"  // 结构损坏
      | "foreign-writer"      // 不是本插件写的
      | "newer-schema"        // 更高版本
      | "field-key-mismatch"  // 用户改了属性名
    }
  | { kind: "none" };         // 空白且无记录
```

只有 `kind === "plugin"` 且值匹配的记录才可能被自动更新。

#### 4.4.2 自动更新前置条件（全部满足）

1. 全局 `provenanceEnabled` 为真（否则无记录）。
2. 对应字段的自动更新开关为真（天气/AQI 分开，均默认关闭）。
3. 命名空间归属本插件，`schemaVersion` 为当前支持版本，记录结构有效。
4. `fieldKey` 与当前配置的属性名一致。
5. `date` 与当前笔记解析出的日期一致。
6. 当前地点解析结果与 `location.identity` 一致；`alias`/`resolvedFrom` 仍匹配；缓存未命中则不触发网络，直接跳过。
7. 当前字段文本精确等于 `value`，且 `valueSha256`（若存在）匹配。
8. 当前模板哈希等于 `templateSha256`；模板已改则跳过，避免自动改变用户看到的格式。
9. 配置版本自快照以来未变化。
10. 目标日期达到该字段的归档资格：
    - 天气：`D <= T - 6`。
    - AQI：默认不自动更新；若未来启用，使用维护者批准的规则。
11. `state` 为 `forecast` 或 `provisional`（非 `historical-model`，避免重复归档更新）。
12. 归档查询成功，且重新渲染后的值可以写入。

任一条件不满足：返回 `skip` 及原因；不写字段，不写 provenance（除非只是在 `pending` 中记录一次失败尝试，见下）。

#### 4.4.3 自动更新成功 / 失败

- 成功：
  - 在同一 `processFrontMatter` 回调内写入新的渲染值 + 新 provenance；
  - 新记录 `state: "historical-model"`，`source.endpoint` 为归档端点；
  - 把旧记录（不含 `previous`/`pending`）放入新记录的 `previous`（一层）；
  - 清除 `pending`；
  - 保留命名空间内所有未知键。
- 失败（网络/HTTP/无数据/结构错误/超时/取消/设置变化）：
  - **不修改** `天气`/`AQI` 字段值；
  - 保留原 provenance；
  - 若命名空间可写，写入/更新 `pending`：`since`（首次失败时间，已有则保留）、`lastAttemptAt`、`reasonKind`（只用错误类别，不用原始消息）；
  - 若命名空间不可写（禁用/碰撞/冲突），只在内存结果与 Notice/日志中报告，不写笔记；
  - 天气与 AQI 独立：一个失败不影响另一个成功更新。

#### 4.4.4 显式命令的边界

- 默认填充：仍只写空白字段；不因 provenance 存在而改变。
- 强制刷新：用户显式授权，仍按 Phase 2 规则覆盖请求期间未变化的文本字段；成功后写入新 provenance（不写 `previous`，因为不是自动归档更新）。
- 批量补全：仍只处理空白天气/AQI；不自动采用旧字段、不自动做归档更新。若开启 provenance，批量只给实际写入的字段生成记录。
- 自动更新不得在批量补全中隐式发生；如需批量归档刷新，应另设显式命令/dry run（P4.2/P5.3）。

### 4.5 命名空间、碰撞保护与未知键

#### 4.5.1 读取与分类

启用 provenance 时，在快照阶段读取 `provenanceKey` 的当前值：

| 当前值 | 分类 | 行为 |
|---|---|---|
| 缺失 / `null` / 空白字符串 | absent | 可创建 |
| 普通对象，`writer` 为本插件，`schemaVersion` 为当前版本，结构有效 | plugin-owned | 可合并更新 |
| 普通对象，`writer` 缺失或不是本插件 | foreign | 碰撞；不覆盖 |
| 普通对象，`writer` 是本插件但 `schemaVersion` 更高 | newer | 不降级；不覆盖 |
| 普通对象，`writer` 是本插件但结构损坏（如 `weather` 不是对象） | invalid | 碰撞；不自动修复 |
| 字符串 / 数字 / 布尔 / 数组 | collision | 不覆盖 |

推荐行为（D3）：**provenance 启用时，碰撞/无效/更高版本会阻断该笔记的天气/AQI 写入**，返回 `conflict` 并提示用户改属性名或清理该属性。这样不会产生“字段写了但没有来源”的半状态。替代方案“只写字段、不写 provenance”见 D3，但会降低可追踪性。

#### 4.5.2 属性名校验

`provenanceKey` 必须：

- 非空、无首尾空白、无控制字符；
- 不能是 `__proto__`、`constructor`、`prototype`；
- 与 `dateKey`、`locationKey`、`weatherKey`、`aqiKey` 全部互异；
- 建议限制长度（例如 1–128 字符），避免异常属性名。

校验放在 `settingsValidation.ts`，与其他属性名一起在加载/保存时执行；无效时禁止写入并保留原配置。

#### 4.5.3 合并与未知键保留

写入时：

- 以当前命名空间对象为基，复制所有未知顶层键；
- `weather`/`aqi` 若已是对象，先复制其未知子键，再覆盖已知键；
- 只删除本插件明确要清除的键（如成功的 `pending`），不删除未知键；
- 使用安全的属性写入（`Object.defineProperty` 或等价方式）避免 `__proto__` 等键触发原型 setter；
- 如果合并结果与当前值在语义上完全相同（规范化 JSON 比较），跳过写入，保证幂等。

#### 4.5.4 关闭 provenance

- 关闭设置后，不再读取/写入 provenance；已有属性**不自动删除**。
- 删除 provenance 需要显式的“移除插件来源信息”命令（P4.3），且只在当前字段值仍匹配时执行；未知键保留或按用户确认移除，不静默删用户数据。

### 4.6 备份、同步、冲突与回滚

#### 4.6.1 备份

- **普通填充**：不建立持久化备份；依赖 `processFrontMatter` 回调的事务性（回调抛错则不提交）。不声称字节级或真实 Obsidian 的原子性保证。
- **自动归档更新**：在 `previous` 中保留一层旧记录（值、状态、来源、标准、抓取时间、覆盖率），用于回滚。
- **schema 迁移**：纯函数迁移 + 同一回调写入；失败时原对象不变；不额外写备份文件。
- **配置迁移（P4.3）**：沿用城市缓存的“迁移前快照 + 失败恢复”模式；新增 `settingsSchemaVersion`；保留未知顶层键。

#### 4.6.2 同步语义

- Provenance 存在笔记内，随笔记同步；插件不建立本地数据库作为权威来源。
- 读取/提交时比较当前值快照；若其他设备已修改字段或 provenance，插件不合并、不覆盖，返回冲突。
- **不声称 Obsidian Sync 冲突安全**：同步层可能产生冲突文件或最后一次写入获胜；插件只能避免“在已知快照不匹配时盲写”。

#### 4.6.3 冲突

冲突来源与处理：

| 冲突 | 处理 |
|---|---|
| 文件删除/重命名 | 不写；返回 conflict（沿用 Phase 2） |
| 日期/地点字段在请求期间变化 | 不写整篇（沿用 Phase 2） |
| 目标字段在请求期间被用户修改 | 跳过该字段；不写其 provenance（沿用 Phase 2） |
| 命名空间在请求期间被修改 | 不写 provenance；推荐整篇 conflict，避免字段与来源不一致 |
| 命名空间碰撞/无效/更高版本 | 不写；推荐整篇 conflict（D3） |
| 设置版本变化 | 不写（沿用 Phase 2） |
| 模板/字段名变化 | 自动更新跳过；显式 force 可写新记录 |

#### 4.6.4 回滚

- **自动归档更新回滚**：仅当当前字段值仍等于新记录的 `value`（及哈希）、当前命名空间仍是该新记录（未被用户改写）、且 `previous` 存在时，恢复 `previous.value` 和 `previous` 元数据，清除 `previous`/`pending`；否则拒绝。
- **移除 provenance**：仅当当前字段值匹配记录时，移除该字段的 provenance；不删除用户的天气/AQI 值，除非用户明确选择“同时清空插件写入值”。
- **普通 force 刷新**：不保存旧值；回滚依赖 Obsidian 的文件恢复/版本历史，插件不声称提供历史值恢复。
- **schema 迁移回滚**：迁移失败时原对象保留；不提供自动降级到更高版本（见 D7）。

### 4.7 schemaVersion 与迁移

#### 4.7.1 笔记命名空间

- 当前版本 `CURRENT_PROVENANCE_SCHEMA = 1`。
- 读取规则：
  - `schemaVersion === 1`：当前。
  - `schemaVersion` 缺失/非整数：无效；不自动迁移。
  - `schemaVersion > 1`：更高版本；不降级、不覆盖。
- 迁移规则：
  - 只在该笔记发生**显式写入**（填充/强制刷新/显式迁移命令）时执行，不在批量扫描或自动更新中悄悄改结构。
  - 纯函数 `migrateProvenanceNamespace(ns)`：复制未知键、转换已知记录、设置新版本；返回 `{ value, changed }`。
  - 幂等：重复执行 `changed === false`，不写。
  - 失败：`processFrontMatter` 回调抛错，原对象不变；报告错误，等待重试。
  - 保留未知键：顶层、`weather`/`aqi` 子对象、`previous`（若未来有未知键）都保留。
- 旧笔记（没有命名空间）不自动迁移、不自动采用；见 4.8。

#### 4.7.2 配置 data.json

- 新增 `settingsSchemaVersion`（整数，默认 0 → 当前 1），与 `cityCacheVersion` 独立。
- **前置修复**：`mergeSettingsData`/`copySettings`/保存路径必须保留未知顶层键。建议在内存中保存 `unknownSettings`，保存时合并为 `{ ...unknownSettings, ...knownSettings }`；已知键优先，但未知键不丢失。
- 迁移幂等：`planSettingsMigration` 返回 `{ next, changed }`；无变化不写。
- 失败：恢复内存中的旧设置，保留原 `data.json`（沿用 `migrateCityCache` 的恢复模式），报告错误。
- 与 REPAIR-003 协调：城市缓存迁移与 settings 迁移都可能改 `data.json` 与设置快照；P4.3 必须在 REPAIR-003 集成后重新核对 `cityCacheVersion`/`cityCacheBackup` 不变量，避免并发/顺序问题。

#### 4.7.3 旧笔记采用 provenance（P4.3）

- 不批量重写、不推测旧字段来源。
- 提供显式命令/预览（仅目标文件）：
  1. 读取当前字段与旧值；
  2. 重新抓取同一日期/地点；
  3. 只有当新渲染值**精确等于**当前字段值，且用户确认后，才写入 provenance；
  4. 否则跳过并说明“无法确认旧值来源”。
- 采用后的 `state` 由新抓取来源决定，不标成“历史实测”。
- 不做“仅凭模板格式推断来源”的自动化。

### 4.8 设置项与默认值

建议新增（具体 UI 在 P4.2）：

| 设置键 | 默认 | 说明 |
|---|---|---|
| `provenanceEnabled` | `false` | 是否在写入字段时维护 provenance。关闭时行为与当前完全一致。 |
| `provenanceKey` | `"diary_weather_meta"` | 命名空间属性名；必须与四个字段名互异。 |
| `autoUpdateWeatherArchive` | `false` | 天气临时值达到归档资格后是否自动更新；要求 `provenanceEnabled`。 |
| `autoUpdateAqiArchive` | `false` | AQI 自动更新；默认关闭，且 P4.2 建议暂不实现，直到归档可用性验证。 |
| `settingsSchemaVersion` | `0`（内部） | `data.json` 设置迁移版本；不直接暴露给用户。 |

- 开启任一日自动更新时，若 `provenanceEnabled` 为 false，应自动要求先开启 provenance（UI 提示或校验拒绝）。
- 关闭 provenance 不删除已有数据；设置页应说明。
- 默认值必须保证“升级后不改变任何笔记内容”。

### 4.9 最小接口契约与文件范围

#### 4.9.1 类型（`src/types.ts` 建议）

```ts
export type ProvenanceState =
  | "forecast"
  | "provisional"
  | "historical-model";

export interface ProvenanceLocation { /* 见 4.2.1 */ }
export interface ProvenanceSource { /* 见 4.2.2 */ }
export interface ProvenanceCoverage { /* 见 4.2.3 */ }

export interface FieldProvenance {
  fieldKey: string;
  value: string;
  valueSha256?: string;
  date: string;
  location: ProvenanceLocation;
  source: ProvenanceSource;
  standard: string | null;
  fetchedAt: string;
  state: ProvenanceState;
  stateBasis: "plugin-policy" | "endpoint+plugin-policy";
  coverage: ProvenanceCoverage;
  templateSha256: string;
  pending?: { since: string; lastAttemptAt: string; reasonKind: string };
  previous?: Omit<FieldProvenance, "previous" | "pending">;
}

export interface ProvenanceNamespace {
  schemaVersion: number;
  writer: "diary-weather-china-aqi";
  writerVersion?: string;
  weather?: FieldProvenance;
  aqi?: FieldProvenance;
  [key: string]: unknown; // 保留未知键
}
```

#### 4.9.2 纯函数（建议新建 `src/core/provenance.ts`）

```ts
type ProvenanceRead =
  | { kind: "absent"; namespace: null }
  | { kind: "plugin"; namespace: ProvenanceNamespace }
  | { kind: "foreign" | "invalid" | "newer" | "collision"; reason: string };

function readProvenance(frontmatter: Record<string, unknown>, key: string): ProvenanceRead;
function buildFieldProvenance(input: BuildProvenanceInput): FieldProvenance;
function hashText(text: string): Promise<string | null>; // crypto.subtle 可用时 SHA-256
function matchesOwnedValue(record: FieldProvenance, currentText: string): boolean;
function ownershipOf(record: FieldProvenance | undefined, currentText: string, fieldKey: string): Ownership;
function weatherState(targetDate: string, localToday: string, endpoint: "forecast" | "archive"): ProvenanceState;
function aqiState(targetDate: string, localToday: string): ProvenanceState;
function planAutoUpdate(input: AutoUpdateInput): AutoUpdateDecision;
function mergeProvenanceNamespace(existing: ProvenanceNamespace | null, updates: Partial<ProvenanceNamespace>): ProvenanceNamespace;
function migrateProvenanceNamespace(ns: ProvenanceNamespace): { value: ProvenanceNamespace; changed: boolean };
function canonicalProvenanceJson(ns: ProvenanceNamespace): string; // 用于幂等比较
```

#### 4.9.3 现有文件的最小改动范围（P4.2/P4.3 实施时）

| 文件 | 改动 | 备注 |
|---|---|---|
| `src/types.ts` | 增加 provenance 类型；扩展 `FillDeps` 的时钟/哈希依赖 | 不改变现有 `WeatherData`/`AqiResult` 语义 |
| `src/core/provenance.ts` | 新建纯函数模块 | 不导入 Node API；不发起网络 |
| `src/core/noteProcessor.ts` | 快照读取命名空间；写字段与 provenance 同一回调；所有权/冲突/自动更新调用 | 保持现有字符串渲染与字段写入规则 |
| `src/core/cityCache.ts` | 暴露解析记录身份（provider/providerId/admin1/country）与 `cityIdentityKey` | 保持现有 `resolveCachedCity` 兼容；新增只读接口 |
| `src/api/openMeteo.ts` | `fetchWeather`/`fetchAirQuality` 返回来源/时间上下文（端点、`localToday`、`route`）或提供等价只读 helper | 不新增网络端点；不编造模型 |
| `src/settings.ts` | 新增设置字段与默认值 | 默认关闭 |
| `src/core/settingsValidation.ts` | 校验 `provenanceKey` 互异/非空/危险键；布尔/版本类型 | 保留原配置 |
| `src/main.ts` | 加载/保存设置时保留未知键；接线时钟；P4.2 触发自动更新 | 不在 P4.1 实现 |
| `test/provenance.test.ts` | 新建合成测试 | 使用 `SyntheticVault`/`TestRequests`/`FakeClock` |
| `test/write-safety.test.ts` 等 | 增加 provenance 开启/关闭回归 | 不改弱现有断言 |
| `docs/audit/open-meteo-capabilities.md`、`README.md`、`PRD.md` | P4.3 文档：CAMS 模型声明、非官方 AQI、自动更新默认关闭 | 不宣称实测/官方 |

#### 4.9.4 实施顺序建议

1. P4.1：本设计 + D1–D8 批准。
2. REPAIR-003 集成后，基于其 SHA 重新核对城市缓存迁移不变量。
3. P4.2：类型、纯函数、设置、写入接线、所有权/自动更新、合成测试；先只做天气自动归档；AQI 自动更新保持关闭（除非 D4 批准策略）。
4. P4.3：旧笔记显式采用/预览、回滚命令、settings 未知键保留与 `settingsSchemaVersion` 迁移、文档、CAMS 声明。
5. G4：独立门禁按 TASKS Phase 4 逐项验收。

### 4.10 YAML 示例

以下仅为结构示例；实际值由测试夹具决定。

```yaml
日期: 2024-01-01
地点: 上海
天气: 晴（1~10℃）
AQI: 50（优）
diary_weather_meta:
  schemaVersion: 1
  writer: diary-weather-china-aqi
  writerVersion: "0.1.0"
  weather:
    fieldKey: 天气
    value: 晴（1~10℃）
    valueSha256: "<hex>"
    date: 2024-01-01
    location:
      alias: 上海
      resolvedFrom: note
      name: 上海
      provider: open-meteo-geocoding
      providerId: 1796236
      admin1: 上海市
      country: 中国
      timezone: Asia/Shanghai
      identity: "<hash>"
    source:
      provider: open-meteo
      endpoint: archive
      dataset: weather
      model: null
      sampleType: daily-model
      measurement: model
    standard: null
    fetchedAt: "2024-01-10T04:00:00.000Z"
    state: historical-model
    stateBasis: endpoint+plugin-policy
    coverage:
      kind: weather-daily
      expectedDays: 1
      validDays: 1
      fields:
        - weather_code
        - temperature_2m_max
        - temperature_2m_min
    templateSha256: "<hex>"
  aqi:
    fieldKey: AQI
    value: 50（优）
    valueSha256: "<hex>"
    date: 2024-01-01
    location:
      alias: 上海
      resolvedFrom: note
      name: 上海
      provider: open-meteo-geocoding
      providerId: 1796236
      admin1: 上海市
      country: 中国
      timezone: Asia/Shanghai
      identity: "<hash>"
    source:
      provider: open-meteo
      endpoint: air-quality
      dataset: cams
      model: null
      sampleType: instantaneous-model
      measurement: model
    standard: HJ 633-2012
    fetchedAt: "2024-01-10T04:00:00.000Z"
    state: historical-model
    stateBasis: plugin-policy
    coverage:
      kind: aqi-daily
      expectedHours: 24
      o3ValidWindows: 17
      o3ExpectedWindows: 17
      missing: []
      perPollutant:
        PM2.5: { validHours: 24, expectedHours: 24, status: valid }
        PM10: { validHours: 24, expectedHours: 24, status: valid }
    templateSha256: "<hex>"
```

注意：

- 示例中的 ISO 时间在 YAML 中可能被某些解析器读成 Date；读取方应接受 `string | Date` 并规范化为 UTC ISO，写入仍用字符串。
- 不要依赖 `processFrontMatter` 保持注释、缩进或键顺序；Phase 2 已有此残余风险。

---

## 5. 合成验收矩阵

以下矩阵面向 P4.2/P4.3 实现者与 G4 审查者，全部使用 `SyntheticVault`、`TestRequests`、`FakeClock`/`deferred`，不访问真实 Vault、不发真实 API。默认夹具：地点上海（`Asia/Shanghai`），天气渲染 `晴（1~10℃）`，AQI `50（优）`；基准“今天”用假时钟固定。

### A. 格式与数据模型

| ID | 场景/构造 | 期望 |
|---|---|---|
| A1 | provenance 关闭，空白天气/AQI 填充 | 只写 `地点`、`天气`、`AQI`；无命名空间属性；字符串与基线完全一致 |
| A2 | provenance 开启，同一夹具填充 | `天气`/`AQI` 字符串与 A1 完全相同；命名空间 `weather.value`/`aqi.value` 精确等于字段值；`valueSha256`（若存在）与值匹配 |
| A3 | 自定义 `weatherKey`/`aqiKey` 与模板 | 字段按自定义键写入；provenance `fieldKey`/`templateSha256` 对应当前配置；字符串不变 |
| A4 | 模板含未知占位符 | 渲染结果保持既有“未知占位符原样保留”行为；provenance `value` 与之一致 |
| A5 | YAML round-trip（`yaml` 解析/序列化） | 读取方接受日期/ISO 被解析为 Date 或字符串；不抛错、不误判所有权；未知键保留 |

### B. 来源事实与生命周期

| ID | 场景/构造 | 期望 |
|---|---|---|
| B1 | 目标日期 = 当地今天 + 1 | `source.endpoint = "forecast"`；`state = "forecast"`；`source.model = null`；`measurement = "model"` |
| B2 | 目标日期 = 当地今天 − 5 | 走预报端点；`state = "provisional"` |
| B3 | 目标日期 = 当地今天 − 6 | 走归档端点；`state = "historical-model"`；`model = null`；不得出现 `ERA5` 等未确认模型名 |
| B4 | AQI 目标日期未来/今天/过去 | 分别 `forecast`/`provisional`/`historical-model`；`source.dataset = "cams"`；`model = null`；`sampleType = "instantaneous-model"` |
| B5 | AQI 目标日期 2026-02-28 与 2026-03-01 | provenance `standard` 分别为 `HJ 633-2012`/`HJ 633-2026`；与 `AqiResult.standard` 一致 |
| B6 | 假时钟固定，设备 TZ 改为 `America/Los_Angeles` 与 `Asia/Shanghai` | `fetchedAt` 为同一 UTC ISO（带 `Z`）；状态/资格按地点时区，不随设备时区变化 |
| B7 | 旧缓存 `providerId=0`、手工选择、默认城市三种地点 | `location.provider/providerId/resolvedFrom/alias` 正确；`identity` 稳定；不使用设备时区 |
| B8 | 成功天气/AQI | 天气 coverage 为 1/1 三字段；AQI coverage 的 `expectedHours`/O3 窗口/`missing`/`perPollutant.status` 与 `AqiResult` 一致；无补造值 |

### C. 所有权与自动更新

| ID | 场景/构造 | 期望 |
|---|---|---|
| C1 | 非空旧 `天气`，无 provenance，开启自动更新 | 不写、不补 provenance；判定 `legacy-unknown`/user；报告跳过 |
| C2 | 插件写入且值匹配，自动更新关闭，日期已到归档资格 | 不写；值/记录不变 |
| C3 | 插件写入且值匹配，天气自动更新开启，归档成功 | 字段更新为归档值；`state = historical-model`；`previous` 保存旧记录；`pending` 清除；未知键保留 |
| C4 | 同 C3，归档请求失败（HTTP/超时/无数据） | 字段值不变；原记录保留；`pending` 写入错误类别与时间；AQI 独立成功/失败不互相污染 |
| C5 | 插件写入后用户手改 `天气`，自动更新开启 | 自动更新跳过；provenance 不被改写；显式 force 可覆盖并写新 provenance |
| C6 | 笔记 `地点` 从上海改为北京（缓存存在） | 自动更新跳过（alias/identity 不匹配）；不触发地理编码 |
| C7 | 请求期间 `日期` 改变或文件重命名 | conflict；不写字段/provenance（沿用 Phase 2） |
| C8 | 写入后 `weatherTemplate` 改变，自动更新开启 | 跳过；不自动改变格式；报告/可选 pending；显式 force 才写新模板值 |
| C9 | 天气自动更新开启、AQI 自动更新关闭，AQI 已到过去日期 | 只更新天气；AQI 不变；两者结果分别记录 |
| C10 | 假时钟在 `D = T−5` 与 `D = T−6` 边界，地点时区跨日 | 资格翻转正确；不使用设备日期 |
| C11 | 归档请求期间配置版本变化 | conflict；不写任何字段/记录 |
| C12 | 未来日期的 `forecast` 记录，时钟推进到 `D = T−6` | 达到资格后可更新；推进前（`D > T−6`）不更新 |

### D. 碰撞与命名空间

| ID | 场景/构造 | 期望 |
|---|---|---|
| D1 | 命名空间不存在 | 开启时创建；关闭时不创建 |
| D2 | 命名空间为用户字符串/数字/数组 | 不覆盖；provenance 开启时阻断该笔记天气/AQI 写入并返回 conflict（推荐 D3）；用户可改属性名 |
| D3 | 命名空间对象 `writer` 缺失或为其他值 | 视为外来碰撞；不覆盖；阻断/报告 |
| D4 | 命名空间 `weather` 不是对象 / `schemaVersion` 非法 | 视为无效；不自动修复；阻断/报告 |
| D5 | 命名空间 `schemaVersion` 高于当前版本 | 不降级、不覆盖；阻断/报告 |
| D6 | 插件命名空间含未知顶层键与 `weather`/`aqi` 未知子键 | 更新后全部保留；只改已知键 |
| D7 | `provenanceKey` 与 `dateKey`/`locationKey`/`weatherKey`/`aqiKey` 相同 | 设置校验拒绝；不发起请求、不写入 |
| D8 | `provenanceKey` 为空/首尾空白/控制字符/`__proto__`/`constructor`/`prototype` | 设置校验拒绝；保留原配置 |
| D9 | provenance 关闭但笔记已有命名空间 | 完全不触碰；不删除 |

### E. 迁移、旧笔记与配置

| ID | 场景/构造 | 期望 |
|---|---|---|
| E1 | 当前 `schemaVersion: 1` 的命名空间再次写入 | 迁移 `changed=false`；不产生无意义写入；内容不变 |
| E2 | `writer` 为本插件但 `schemaVersion` 缺失/0 | 视为无效/需要显式修复；不自动覆盖；报告 |
| E3 | 迁移过程中 `processFrontMatter` 抛错 | 原命名空间与字段不变；错误上报；可重试 |
| E4 | 迁移含未知键的命名空间 | 未知顶层/子键保留；已知记录按新版本转换 |
| E5 | 批量补全扫描旧笔记（非空天气/AQI 无 provenance） | 不添加 provenance、不改写旧字段；按现有“两者都非空则跳过” |
| E6 | 显式采用命令：当前旧值 ≠ 新抓取值 | 跳过并说明无法确认来源；不写 provenance |
| E7 | 显式采用命令：当前旧值 = 新抓取值，预览后确认 | 只对目标文件写 provenance；`state` 来自新抓取来源；不批量 |
| E8 | `data.json` 含未知顶层键，保存/迁移后 | 未知键保留；`settingsSchemaVersion` 迁移幂等；第二次运行无变化 |
| E9 | 设置迁移写入失败 | 恢复内存旧设置；原 `data.json` 不被覆盖；报告错误 |

### F. 同步、回滚与回归

| ID | 场景/构造 | 期望 |
|---|---|---|
| F1 | 请求期间其他会话修改命名空间 | 快照/回调复查发现不一致；不写；不产生孤立 provenance |
| F2 | `processFrontMatter` 回调抛错 | 字段与命名空间都不提交（以合成 Vault 的事务语义为准）；报告错误 |
| F3 | 自动更新后回滚：当前值匹配新值、当前 provenance 未被改写且 `previous` 存在 | 恢复 `previous.value` 与旧元数据；清除 `previous`/`pending` |
| F4 | 自动更新后用户已改值再回滚 | 拒绝；不覆盖用户值 |
| F5 | 移除 provenance：当前值匹配 | 只移除该字段记录；不删除用户字段；未知键按确认处理 |
| F6 | 全量回归 | 现有测试全部通过；typecheck/build 通过；无新增运行时依赖；bundle 不引入 Node API；移动端未实测不宣称完全兼容 |
| F7 | 证据边界 | 全程合成数据；无真实 Vault、无实时 API、无真实位置/凭据 |

---

## 6. 需要维护者批准的产品决定

以下决定未获批准前，P4.2 不应把相应持久化语义当作已授权。每项均附推荐值。

### D1. 新填充笔记默认是否写入 provenance 属性

- **推荐：默认不写入**（`provenanceEnabled = false`）。
- 理由：新增属性是用户可见的持久化/同步/隐私语义变化；默认关闭可保证升级后现有行为完全不变。自动更新依赖 provenance，因此默认也不可用。
- 备选：默认开启。若选择，需要明确接受所有新填充笔记新增属性、同步体积增加、位置标识写入笔记，并更新隐私文档。
- **这是本设计最关键的批准项。**

### D2. 命名空间属性名与布局

- **推荐：单一可配置属性，默认名 `diary_weather_meta`；值为对象，内部 `schemaVersion`/`writer`/`writerVersion`/`weather`/`aqi`。**
- 备选：中文默认名 `天气数据来源`；或每字段多个扁平顶层属性。
- 需要确认：默认名是否接受；是否允许用户改名为任意合法属性名。

### D3. 已有同名字段/属性的处理

- **推荐：**
  - 命名空间属性已有用户数据/外来 `writer`/无效结构/更高版本：**不覆盖**；provenance 开启时阻断该笔记的天气/AQI 写入并报告冲突，要求用户改属性名或清理。
  - 已有非空 `天气`/`AQI` 无 provenance：归用户；默认填充保留，不补 provenance；自动更新不触碰；显式 force 可按现有规则覆盖并写新 provenance。
- 备选：碰撞时只跳过 provenance、仍写天气/AQI（会产生无来源字段，降低可追踪性）。
- 需要确认：阻断是否可接受，还是宁可“写字段但不写来源”。

### D4. 自动更新默认值与天气/AQI 生命周期

- **推荐：**
  - `autoUpdateWeatherArchive = false`、`autoUpdateAqiArchive = false`，分开控制。
  - 天气归档资格沿用现有路由：`D <= 当地今天 − 6`；`D = 今天 − 5` 仍为临时值。
  - AQI 归档延迟/数据集切换在响应中不可见；**P4.2 暂不启用 AQI 自动更新**，除非另经授权用真实 API 验证并批准规则。
- 备选：单一总开关；AQI 套用天气 5 天延迟（**不推荐**，无证据）。
- 需要确认：是否接受 AQI 自动更新暂缓；是否接受两个独立开关。

### D5. 地点身份持久化与隐私

- **推荐：** 存 `name/provider/providerId/admin1/country/timezone/alias/resolvedFrom` + `identity` 哈希；**默认不存原始经纬度**。
- 备选：存原始经纬度（更易审计，但把位置明文写入并同步）；只存城市名（无法可靠区分同名城市）。
- 需要确认：是否接受“哈希身份、无明文坐标”。

### D6. 值快照/哈希与回滚备份

- **推荐：** 存精确 `value` 快照；`crypto.subtle` 可用时写 `valueSha256`，否则省略并以精确字符串比较；自动归档更新存一层 `previous`；普通填充不存历史。
- 备选：只存哈希（更小但不可审计/不可展示）；存多级历史（更大、隐私/同步成本更高）。
- 需要确认：是否接受 `value` 与字段值重复存储，以及一层 `previous`。

### D7. 外来/损坏/更高 schemaVersion 的处理

- **推荐：** 不覆盖、不降级；provenance 开启时阻断该笔记写入并报告；后续提供显式修复命令，不自动“修好”。
- 备选：只跳过 provenance、仍写字段；或更高版本时尝试降级覆盖（**不推荐**，可能破坏新版本数据）。
- 需要确认：是否接受“阻断该笔记”这一较保守策略。

### D8. 旧笔记迁移/采用 provenance 的范围

- **推荐：** 不批量、不推测；仅显式选择目标文件、预览、确认后；只有新抓取值与当前字段完全一致时才写 provenance；否则跳过。
- 备选：批量预览后批量采用（需要额外授权、dry run、逐文件冲突处理）；或自动按模板格式推断（**不推荐**，会伪造来源）。
- 需要确认：是否接受“显式、逐文件、值必须匹配”的采用方式。

---

## 7. 风险、未决与后续

### 7.1 已知残余风险

1. **AQI 归档可用性未核实**：响应不报告数据集/模型/延迟；`historical-model` 是按日期推断的类别，不保证数据最终化。自动 AQI 更新必须等待验证。
2. **嵌套对象在 Obsidian 属性面板中的显示/编辑**：Obsidian 对嵌套 YAML 的支持已有，但插件未在真实桌面/移动端验证；不能声称属性面板可完整编辑。P4.3/G4 如有条件应实测。
3. **`crypto.subtle` 可用性**：若移动端不可用，`valueSha256` 省略；所有权仍靠精确字符串比较。身份哈希也需回退策略；不得因此拒绝所有写入。
4. **`processFrontMatter` 原子性假设**：Phase 2 依赖回调抛错不提交；真实 Obsidian 可能仍重排 YAML。不声称字节级或跨字段强事务。
5. **Obsidian Sync 冲突**：插件只能做快照不匹配即跳过；无法解决同步层冲突文件/最后写入获胜。
6. **配置未知键丢失**：当前 `mergeSettingsData`/`copySettings` 已存在该问题；P4.3 必须先修，否则新增设置可能造成数据丢失。
7. **REPAIR-003 未完成**：城市缓存迁移的版本/备份不变量仍在修；本设计不依赖其实现，但 P4.2/P4.3 必须在其集成 SHA 上重新验证。
8. **YAML 日期/时间类型漂移**：`date`/`fetchedAt` 可能被解析为 Date；读取方必须容忍，写入方不保证保留原字符串类型。
9. **显式 force 仍可覆盖用户值**：这是用户主动命令，不是自动更新；文档必须区分“自动更新绝不覆盖用户修改”和“force 是显式覆盖”。
10. **隐私**：地点身份、别名、时间戳会新增到笔记并同步；不含原始坐标（按 D5 推荐），但仍可能暴露使用地点/时间。P6.1 需更新隐私文档。

### 7.2 后续任务

- **P4.2**：实现类型、纯函数、设置、正常填充写 provenance、天气自动归档更新、所有权/冲突、合成测试。AQI 自动更新保持关闭，除非 D4 另批。
- **P4.3**：旧笔记显式采用/预览、回滚/移除命令、配置未知键保留与 `settingsSchemaVersion` 迁移、文档（CAMS 模型估算、非官方 AQI、自动更新默认关闭）、合成 Vault 失败恢复。
- **G4**：独立门禁按 TASKS Phase 4 六条与验收矩阵逐项验证；不得以本设计代替实现证据。

---

## 8. 核实方法与证据边界

- 读取：`docs/audit/orchestration/AGENTS-remediation.md`、`TASKS.md` Phase 4、`QUEUE.md` P4.1、`TASK-CONTRACT.md`、`ORCHESTRATOR.md`、`STATE.json`、`docs/audit/issue-register.md`、`docs/audit/open-meteo-capabilities.md`、`docs/audit/evidence/g3/report.md`、`PRD.md`、`README.md`，以及 `src/types.ts`、`src/settings.ts`、`src/main.ts`、`src/core/noteProcessor.ts`、`src/core/cityCache.ts`、`src/core/aqi.ts`、`src/core/settingsValidation.ts`、`src/api/openMeteo.ts` 与相关测试。
- 基线核对：任务开始时 `git rev-parse HEAD` = `f0cda85869c6ca1e249f947b93a61122d3f4f6b0`。设计读取期间，上游调度器在另一会话新增了 `15ea851`（仅修改 `docs/audit/issue-register.md` 与 `STATE.json`，源码未变）；本设计仍以 `f0cda85` 为源码基线，未触碰该提交或 `STATE.json`。
- 未执行：未运行真实 Open-Meteo 请求；未读取/写入真实 Vault；未修改仓库；未提交/推送；未更新 `STATE.json`。
- 证据目录中本次新增/更新的文件仅：`design.md`、`decisions.json`、`result.json`（以及已有的 `launch.txt` 未改动）。
- 本设计中的“应/必须”是实现建议，不代表已实施或已通过验收。


## 上游复核补记（2026-12-02）

- 上游已核对：未知键丢失发生在 mergeSettingsData 加载阶段；copySettings 使用对象展开，本身不丢未知顶层键。本文已纠正这一处归因。
- REPAIR-003 候选 b665a30 已补齐未知键保留与延迟迁移，等待独立 QA；正式实施应以其集成后源码为准。
- D1–D8 尚待维护者确认；自动执行授权不替代持久化语义批准。

- REPAIR-003 现已在 ca031272 集成并通过独立 QA 与集成复验。未知配置键保留与延迟迁移已修复。新增设计跟进：回滚须纳入设置写入队列并使旧快照失效；持久回滚标志、回滚后选城市及重载语义须明确。详见 docs/audit/evidence/repair-003/qa/verdict.json 的 QA-NB-1 至 QA-NB-4。
