<!-- 2026-12-02: 推荐方案已获维护者批准，见 ../evidence/p4-1/product-approval.md。正文中待批准/REPAIR-004运行中等表述为技术审查时历史背景；REPAIR-004现已PASS并集成。实施以批准确认稿与当前STATE为准。 -->

# Phase 4 / P4.1 设计预备：字段来源（provenance）与生命周期合同

> 状态：**设计草案，待维护者批准产品决定**。本文件不是实现，也不构成 P4.1 PASS。
> 原始草案基线：`f0cda85869c6ca1e249f947b93a61122d3f4f6b0`（`f0cda85`）。上一轮定向返工（attempt 2）复核基线：`cf401fc09a9002129dabc1c36b4c3ed00612417c`，已包含 REPAIR-003 集成提交 `ca031272`。本次定向返工（attempt 3，仅修 P4.1-B2-R1）复核基线：`1a3acdd40112f15b1aab69a03b1703a7a10b7493`；B1/B3/B4/B5 维持已通过状态，不重写。
> 工作目录：`/tmp/diary-p41-design-w3`。本次只修改本设计文档；未修改源码/测试/调度状态、未提交推送、未访问真实 Vault、未发送实时 API 请求。
> 另：REPAIR-003 已 PASS 并集成于 `ca031272`；REPAIR-004（既有回滚写入竞态修复）在独立分支处理，当前调度状态为 RUNNING、尚未集成。本设计不假定 REPAIR-004 已完成；P4.2/P4.3 落地前必须基于其最终集成 SHA 重新核对。

---

## 1. 结论摘要

推荐一套“**默认不改变现有笔记形态**”的方案：

1. **保留现有天气/AQI 字符串格式不变**。Provenance 只新增一个可配置的命名空间属性，不替换、不改写既有 `天气`/`AQI` 的渲染结果。
2. **默认不向新填充笔记写入 provenance**。新增 `provenanceEnabled = false`；只有维护者批准并由用户显式开启后才写。若批准“默认开启”，则必须明确接受所有新填充笔记新增持久化属性、同步体积与位置元数据变化。
3. **默认命名空间属性名建议为 `diary_weather_meta`**，值为一个对象，内部固定键为 `schemaVersion`、`writer`、`writerVersion`、`weather`、`aqi`。属性名可配置，并与四个既有字段名做互异校验。
4. **旧字段归用户**。没有 provenance 的非空 `天气`/`AQI` 一律视为 `legacy-unknown`，默认填充不补 provenance，自动更新绝不触碰。显式采用也只写 `provenanceOrigin: "adopted-match"` 的“采用匹配”记录，原始写入者/原始来源仍为未知，不伪造原始历史（见 4.7.3）。
5. **自动更新默认关闭，天气与 AQI 分开控制**。天气沿用现有“5 天后走归档”的路由策略；AQI 的归档延迟与数据集切换在 API 响应中不可见，推荐 P4.2 暂不启用 AQI 自动更新，除非维护者批准一个明确的、经过验证的策略。
6. **只更新插件所有且当前值仍匹配的记录**。自动更新前同时校验：命名空间归属、字段名、日期、地点身份、模板哈希、当前值快照/哈希、配置版本、归档资格。任一不匹配即跳过并报告。
7. **碰撞不覆盖**。命名空间属性已有用户数据、外来 `writer`、损坏结构或更高 `schemaVersion` 时，不静默改写；推荐阻断该笔记的天气/AQI 写入并返回冲突，由用户改属性名或清理。
8. **Provenance 存在笔记内**，随笔记同步；不建立本地数据库作为第二事实来源。支持一层 `previous` 备份用于自动归档更新的回滚；普通填充不保存历史值。
9. **schemaVersion 迁移幂等、保留未知键**；旧笔记不批量重写、不推测来源，只有显式选择文件并预览后才能采用，且采用记录必须标记为 `adopted-match`（不证明原始来源）。
10. **配置未知键已在当前基线保留**：`mergeSettingsData` 在加载时会保留 `data.json` 的未知顶层键（`src/main.ts:87-99`，`defineProperty` 安全写入），`copySettings` 本身使用对象展开、不丢键；REPAIR-003 已 PASS 并集成于 `ca031272`。原始草案基于 `f0cda85` 时的“加载丢弃未知键”观察已过期，仅作为历史基线记录。P4.3 的 `settingsSchemaVersion` 迁移是新工作，但**不再**以“先修未知键丢失”为前提；实现时应保留并测试既有行为，不重复修复。

需要维护者批准的产品决定见第 6 节（D1–D9；D9 为本次返工新增的跨重载回滚选项）。其中最关键的是 **D1 默认是否新增持久化属性**、**D2 属性名与布局**、**D3 已有同名字段的处理**。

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
| 地点身份 | `cityRecords` 有 `provider`/`providerId`/`admin1`/`country`/坐标/时区；`cityIdentityKey`（`src/core/cityCache.ts:111-122`）覆盖 provider/providerId/admin1/country/坐标，**本身不含 timezone** | 身份摘要输入 = `cityIdentityKey(record)` + `timezone` 后规范化哈希；存摘要不存坐标 | 不把城市名当唯一身份；不把设备时区当地点时区；不在输入之外另立含时区的键假设 |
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

### 3.6 配置持久化已保留未知键（REPAIR-003，当前基线）

当前基线（`cf401fc`，源码含 REPAIR-003 集成提交 `ca031272`）的事实：

- `src/main.ts:87-99` 的 `mergeSettingsData` 在加载时复制已知键后，遍历 `data.json` 的其余顶层键，用 `Object.defineProperty` 写回结果；`__proto__`/`constructor`/`prototype` 等危险名不会触发原型 setter。
- `copySettings` 通过对象展开保留其收到的键，本身不丢弃未知顶层键。
- `test/main-settings.test.ts:401` 覆盖未知顶层键在保存后仍在。
- 因此“加载时会丢弃未知顶层键”是**原始草案基线 `f0cda85` 的历史观察**，已被 REPAIR-003（`ca031272`）修复；该缺口不再是 P4.3 的前置修复项。

P4.3 的 `settingsSchemaVersion` 迁移仍是新工作：它必须继续保留未知键（含 `savedLocations`/`cityRecords`/`cityAliases` 之外的顶层键），并沿用“迁移前快照 + 失败恢复”模式。设计不再要求先修未知键丢失，而是要求保留现有行为并用测试防止回归。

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
| `valueSha256` | 否 | `value` 的 UTF-8 SHA-256 十六进制；有 `crypto.subtle` 时用原生实现，缺失时用经过测试的纯 TypeScript SHA-256 等价后备（见 4.2.4）。仅当两者都不可用才省略，读取方以 `value` 精确比较为准。 |
| `date` | 是 | 笔记解析出的目标日期 `YYYY-MM-DD`（不是抓取日期）。 |
| `location` | 是 | 地点身份对象，见 4.2.1。 |
| `source` | 是 | 来源对象，见 4.2.2。 |
| `standard` | 是 | 天气为 `null`；AQI 为 `HJ 633-2026` / `HJ 633-2012`。 |
| `fetchedAt` | 是 | 插件接受响应并生成记录时的 UTC ISO 8601 字符串。 |
| `state` | 是 | `forecast` / `provisional` / `historical-model`。旧字段的 `manual`/`legacy-unknown` 只在内存判定，不写入。 |
| `stateBasis` | 是 | `plugin-policy`（或 `endpoint+plugin-policy`），明确状态不是 API 返回。 |
| `coverage` | 是 | 按字段类型区分的覆盖率摘要，见 4.2.3。 |
| `templateSha256` | 是 | 生成 `value` 时使用的模板字符串 SHA-256；模板变化后禁止自动更新。按 4.2.4，原生与纯 TypeScript 实现必须给出相同摘要；两者都不可用时该记录不写入并报告原因（不降级为弱哈希）。 |
| `template` | 否 | 可选的模板字符串精确快照，仅作辅助比对/审计；不替代 `templateSha256` 的所有权判断。 |
| `provenanceOrigin` | 是 | `observed`（插件直接抓取并写入）或 `adopted-match`（用户显式采用旧字段后，以一次新抓取的值相等为匹配依据）。缺失视为未知来源，既不得当作 `observed`，也不得当作可信采用。 |
| `adoptedAt` | 否 | 仅 `adopted-match` 记录：用户确认采用的 UTC ISO 时间。 |
| `matchedAgainst` | 否 | 仅 `adopted-match` 记录：用于匹配的新抓取事实（`endpoint`、`fetchedAt`、`date`、地点身份摘要、渲染值），只证明“本次匹配”，不证明原写入者或原始来源。 |
| `pending` | 否 | 自动归档更新失败时写入：`{ since, lastAttemptAt, reasonKind }`；成功或重新抓取后移除。不存原始错误正文。 |
| `previous` | 否 | 仅自动归档更新使用的一层旧记录，用于回滚；普通填充不写。 |

#### 4.2.1 `location`

```ts
interface ProvenanceLocation {
  alias: string;                 // 请求解析时使用的地点字段文本或默认城市名
  resolvedFrom: "note" | "default"; // 请求时来源，不是当前状态
  name: string;                  // 城市记录 name
  provider: string;              // open-meteo-geocoding / manual / legacy-cache
  providerId: number;            // 0 表示旧缓存或手工记录
  admin1?: string;
  country?: string;
  timezone: string;
  identity: string;              // SHA-256(canonical(cityIdentityKey(record) + timezone))
}
```

- **不默认持久化原始经纬度**；`identity` 的摘要输入是 `cityIdentityKey(record)`（provider、providerId、admin1、country、坐标）再拼接记录的 `timezone`，规范化后做 SHA-256。坐标只作为摘要的瞬时输入，不写进笔记。`cityIdentityKey` 本身**不含**时区（`src/core/cityCache.ts:111-122`），所以时区必须由本设计显式拼入；这与 3.3 的说明一致。
- `resolvedFrom` 表示**请求解析时的来源**，不是“当前字段是否仍为空”。所有权/自动更新时用以下无网络规则复验（对应 4.4.2 条件 6）：
  1. 当前地点字段文本必须等于 `alias`。
  2. 若当前地点字段仍为空白，才要求 `resolvedFrom === "default"` 且 `defaultCity` 未变；正常填充会把默认城市写入空白 `地点`（`src/core/noteProcessor.ts:208-223,300-308,406-410`），此后字段非空即视为地点已固定，`defaultCity` 之后变化不阻止该笔记。
  3. 用缓存解析结果比较 `identity`（含时区）。缓存未命中时跳过自动更新，不静默触发地理编码。
- 旧缓存 `providerId` 为 0 时，`identity` 仍必须稳定且可比较；实现仍用摘要，不把坐标明文写入。
- 摘要算法与无 WebCrypto 降级见 4.2.4；不得用 `cityIdentityKey` 原串、URL 编码串或任何易碰撞摘要在笔记中冒充身份。
- 地点/值比较的规范化必须与现有 `getFieldState`（`src/core/noteProcessor.ts:95-118`，会 trim 字符串）一致或显式选择原始字符串；P4.2 必须写明并用测试覆盖“仅空白修改的用户编辑不被自动覆盖”。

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

#### 4.2.4 哈希与无 WebCrypto 降级合同

`identity` 与 `templateSha256` 都是所有权判断的必选输入，不能因为运行环境没有 `crypto.subtle` 就静默省略或退化为弱身份。合同：

1. **统一抽象**：实现提供 `sha256Hex(text: string): Promise<string>`（或同步等价）单一入口；调用方只依赖该入口，不直接散落 `crypto.subtle` 调用。
2. **首选原生**：`crypto.subtle`（WebCrypto）可用时使用原生 SHA-256。
3. **等价后备（推荐）**：`crypto.subtle` 不可用时，使用**纯 TypeScript 实现、经测试的 SHA-256**，不得依赖 Node 内置 `crypto`/`node:crypto` 或任何运行时 Node API（插件运行在 Obsidian 的浏览器环境）。后备实现必须与原生实现输出逐字节相同的十六进制摘要，并用已知答案向量验证（例如 NIST 的 `"abc"` → `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`、空串向量，以及中文模板/`cityIdentityKey` 拼接向量的双实现对照）。
4. **不得用弱哈希冒充强身份**：禁止用 32 位 hash、`cityIdentityKey` 原串、坐标明文、随机 UUID 或可逆编码代替 SHA-256 摘要。若两种 SHA-256 实现都不可用（预期不会发生），则**不写 provenance、不启用自动更新**，并向用户报告明确原因；不得写入无 `identity`/`templateSha256` 的半记录。
5. **精确快照仍辅助比对**：`value` 的精确字符串比较仍是所有权首要判据；可选的 `template` 精确快照可辅助模板比对。摘要用于在不读取/不保存原始坐标的前提下比较身份，并用于模板变更检测，不替代精确快照。
6. **性能与测试**：摘要输入很小（身份串约百字节级、模板通常更小），单次计算相对网络请求可忽略；P4.2 测试应记录一次计算的量级，并断言纯 TypeScript 与原生实现结果一致、无坐标明文出现在写入的笔记属性中。纯 TypeScript 实现需覆盖 `test/provenance.test.ts` 的已知向量与空/中文/长字符串用例。

这是实现建议，不在本设计任务中添加代码；P4.2 实施时再落地并测试。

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
6. 当前地点归属复验通过（无网络）：当前地点字段文本等于 `alias`；仅当字段仍空白时才要求 `resolvedFrom === "default"` 且 `defaultCity` 未变；字段已非空且等于 `alias` 时视为地点已固定，`defaultCity` 变化不阻止。再用缓存解析结果比较 `location.identity`（含时区）。缓存未命中则不触发网络，直接跳过。
7. 当前字段文本精确等于 `value`，且 `valueSha256`（若存在）匹配。
8. 当前模板哈希等于 `templateSha256`；模板已改则跳过，避免自动改变用户看到的格式。
9. 配置版本自快照以来未变化。
10. 目标日期达到该字段的归档资格：
    - 天气：`D <= T - 6`。
    - AQI：默认不自动更新；若未来启用，使用维护者批准的规则。
11. `state` 为 `forecast` 或 `provisional`（非 `historical-model`，避免重复归档更新）。
12. 归档查询成功，且重新渲染后的值可以写入。
13. `provenanceOrigin` 为 `observed`，或为 `adopted-match` 且该采用已由用户显式授权（采用命令本身即授权）并存在 `adoptedAt`/`matchedAgainst`。采用记录后续的自动更新只依据被采用记录判断，不得回填或声称旧字段的原始写入者/原始来源。

任一条件不满足：返回 `skip` 及原因；不写字段，不写 provenance（除非只是在 `pending` 中记录一次失败尝试，见下）。

#### 4.4.3 自动更新成功 / 失败

- 成功：
  - 在同一 `processFrontMatter` 回调内写入新的渲染值 + 新 provenance；
  - 新记录 `state: "historical-model"`，`source.endpoint` 为归档端点，`provenanceOrigin: "observed"`；
  - 把旧记录（不含 `previous`/`pending`）放入新记录的 `previous`（一层）；
  - 清除 `pending`；
  - 保留命名空间内所有未知键。
- 失败（网络/HTTP/无数据/结构错误/超时/取消/设置变化）：
  - **不修改** `天气`/`AQI` 字段值；
  - 保留原 provenance；
  - 若命名空间可写，写入/更新 `pending`：`since`（首次失败时间，已有则保留）、`lastAttemptAt`、`reasonKind`（只用错误类别，不用原始消息）；
  - 若命名空间不可写（禁用/碰撞/冲突），只在内存结果与 Notice/日志中报告，不写笔记；
  - **日志/Notice 脱敏**：只记录 `reasonKind`、字段键、端点类别与时间；不记录地点别名、坐标、provider 原文、模板原文或 API 原始错误正文。地点信息只存在于用户可见的笔记命名空间内。
  - 天气与 AQI 独立：一个失败不影响另一个成功更新。

#### 4.4.4 显式命令的边界

- 默认填充：仍只写空白字段；不因 provenance 存在而改变。
- 强制刷新：用户显式授权，仍按 Phase 2 规则覆盖请求期间未变化的文本字段；成功后写入新 provenance（不写 `previous`，因为不是自动归档更新）。
- 批量补全：仍只处理空白天气/AQI；不自动采用旧字段、不自动做归档更新。若开启 provenance，批量只给实际写入的字段生成记录。
- 部分成功：正常填充中天气成功、AQI 失败（或反之）时，每个实际写入的字段各自生成记录；失败字段不生成记录、不改旧值；不产生跨字段的半记录。
- 自动更新不得在批量补全中隐式发生；如需批量归档刷新，应另设显式命令/dry run（P4.2/P5.3）。
- **触发方式（P4.2 必须明确定义）**：推荐最小方案是复用现有“单笔记处理”命令路径，并复用现有 per-file 处理锁；每次触发对目标笔记最多执行一次自动更新评估。默认不在后台定时器、批量扫描或毫秒级事件上触发；打开笔记即自动更新属于额外产品行为，需维护者单独批准。任何触发都受 4.4.2 全部条件约束，默认关闭时永不执行。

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

推荐行为（D3）：**provenance 启用时，碰撞/无效/更高版本会阻断该笔记的所有字段写入（含空白 `地点` 的补写），按 4.6.3 返回整篇 `conflict`**，并提示用户改属性名或清理该属性。这样不会产生“字段写了但没有来源”的半状态。替代方案“只写字段、不写 provenance”见 D3，但会降低可追踪性；若未来选择“仅阻断天气/AQI、仍补 `地点`”的 location-only 行为，必须单独明确并测试，不得含糊默认。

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
- **配置迁移（P4.3）**：沿用城市缓存的“迁移前快照 + 失败恢复”模式；新增 `settingsSchemaVersion`；保留未知顶层键；迁移与回滚写入经 4.7.4 的串行队列、持久基线与显式意图/屏障合同。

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
- **回滚后抑制再次自动更新**：恢复的 `previous` 记录可能仍为 `forecast`/`provisional` 且再次满足归档资格，若不加抑制，下一次自动更新会立刻覆盖回滚结果。P4.2 必须定义并测试回滚抑制（例如写入 `rollbackSuppressedAt`/转为用户所有标记，或要求回滚后关闭该字段自动更新）；不得让回滚“看似成功但立即失效”。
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
- **未知键现状（当前基线）**：`mergeSettingsData` 已保留未知顶层键，`copySettings` 通过对象展开保留其收到的键；REPAIR-003 已集成于 `ca031272`。P4.3 只需**保留并测试**该行为，不再把它当“前置修复”。
- 迁移幂等：`planSettingsMigration` 返回 `{ next, changed }`；无变化不写。
- 失败：恢复内存中的旧设置，保留原 `data.json`（沿用 `migrateCityCache` 的恢复模式），报告错误；失败不得丢失用户其它非缓存设置编辑。
- 所有会写 `data.json` 的路径（`saveSettings`、城市选择/自动缓存写入、`settingsSchemaVersion` 迁移、回滚）必须走 4.7.4 的串行队列、持久基线与显式意图/屏障合同，不得各自直接 `saveData` 绕过队列。
- 与既有城市缓存迁移的关系：`cityCacheVersion`/`cityCacheBackup` 与 `settingsSchemaVersion` 共享同一 `data.json`、同一写入队列和同一设置快照。P4.3 必须基于 REPAIR-003（`ca031272`）与 REPAIR-004 的**最终集成 SHA** 重新核对两类迁移交错时的 version/backup 不变量；不得假定 REPAIR-004 已完成。
- 冲突报告：迁移冲突列表只在对应 `saveData` **成功落盘后**才对外可见；写失败时不得提前报告为已发生（可在内存标记为 `pending`，但不持久化、不呈现为既成事实）。

#### 4.7.3 旧笔记采用 provenance（P4.3）

- 不批量重写、不推测旧字段来源。**值相等不证明原来源**：旧字段可能由用户、旧版插件或其他工具写入；天气值经过修约、AQI 字符串较粗，同日同地重新抓取渲染出相同字符串只是“匹配”，不是原始写入事实。
- 提供显式命令/预览（仅目标文件）：
  1. 读取当前字段与旧值；
  2. 重新抓取同一日期/地点；
  3. 只有当新渲染值**精确等于**当前字段值，且用户确认后，才写入 provenance；
  4. 否则跳过并说明“无法确认旧值来源”。
- 采用写入的记录必须标记：
  - `provenanceOrigin: "adopted-match"`；
  - `adoptedAt`：用户确认采用的 UTC ISO 时间；
  - `matchedAgainst`：本次用于匹配的新抓取事实（`source.endpoint`、`fetchedAt`、`date`、地点身份摘要、渲染值）。
- 采用记录的 `source`/`state` **只描述用于匹配的那次新抓取**，不证明旧字段的原始写入者、原始时间或原始来源；原始作者/原始来源仍为 unknown，文档与 UI 必须这样说明。
- 后续自动更新只在用户已明确授权采用后，依据被采用记录（`matchedAgainst` + 当前值/模板/地点/日期复验）判断；不得回填、猜测或伪造原始历史。
- **默认不提供批量采用**；不需要为了完成 Phase 4 执行真实旧笔记迁移。批量采用若未来提出，需另获授权、dry run、逐文件冲突处理。
- 不做“仅凭模板格式推断来源”的自动化。

#### 4.7.4 设置写入队列、持久基线、显式意图与屏障合同（P4.3）

本条针对 REPAIR-003 QA-NB-1..4、B2 与 B2-R1，给出可实施的具体合同；不改变产品默认值。REPAIR-004 正在独立分支修复既有回滚写入竞态，本设计不假定其已完成；P4.2/P4.3 实施前必须基于其最终集成分支 SHA 重新核对，并以本条为验收口径。

**(a) 单一写入者与三类状态。** `data.json` 的所有写入（`saveSettings`、`saveCityChoice`、自动缓存写入、城市缓存回滚、`settingsSchemaVersion` 迁移、失败补偿写）都必须经现有 `settingsWrites` 串行链（`src/main.ts:671-687`），不得在队列外直接 `saveData`。回滚与迁移不得例外。队列合同必须把以下三类状态分开，禁止混用：

- `lastCommittedSettings`：最近一次 `saveData` **成功**后实际写入的精确对象（不可变深拷贝）。它是计算“哪些键变了”的唯一持久化基线；写入失败、跳过或尚未执行时都不更新。
- `liveSettings`（现有 `this.settings`）：UI 原地编辑的内存草稿。它只是输入，**绝不**作为 diff 基线，也绝不整份写回。
- `pendingIntents`：已同步登记、尚未成功落盘的显式用户意图（按队列序号）。每条意图是冻结的值补丁（含删除标记）与操作 payload，不持有可变对象引用。

显式用户意图只有两类：`saveSettings` 的用户字段补丁，以及 `saveCityChoice` 的 `{ alias, location, setAsDefault }` 操作。回滚/迁移不是非缓存用户字段的意图，不能借此覆盖用户编辑。

**(b) 同步预留序号与屏障世代。** 每次公开设置变更调用（`saveSettings`、`saveCityChoice`、`cacheLocation`、回滚、迁移）必须在函数入口、任何 `await` 之前同步预留：

- `seq`：单调递增的队列序号。失败、跳过、重排都不复用、不回退；
- `epochAtCall = barrierEpochIssued`：调用发生瞬间“已发出”的屏障世代。

回滚/迁移屏障在同一次同步调用中先把 `barrierEpochIssued` 递增（E→E+1）再入队；因此屏障调用**之后**才发起的调用一律带新世代，按同步调用顺序（也就是队列 `seq` 顺序）归为 post-barrier，不依赖屏障是否已经提交，也不依赖提交后才递增的任何计数。必须区分：

- `barrierEpochIssued`：已发出的世代号，只在屏障调用时同步递增；
- `committedBarrierEpoch`：最近一次**成功提交**的屏障世代，只在屏障 `saveData` 成功后才推进。

屏障失败不推进 `committedBarrierEpoch`，也不回退或复用 `barrierEpochIssued`/`seq`。禁止以下做法：没有同步屏障预留却无条件 `await` 后按旧世代分类；用入队时的 live 差异决定是否丢弃；等屏障提交后才给后续调用打世代标签。迁移是否随某次调用应用，也必须在同步入口基于 `lastCommittedSettings`/已声明意图投影判定并预留屏障世代，不得等队列执行时才决定，否则其后调用会被错标为旧世代；若执行时权威状态已禁止迁移（如回滚抑制），该条目只执行自身拥有的操作，不得补跑迁移。

**(c) 队列条目合同（不可变）。** 每个条目至少携带 `{ seq, epochAtCall, kind, payload, dirtyUserKeys, intentPatch, ownedKeys, versionEligibility }`：

- `kind`：`explicit-settings` | `explicit-city` | `auto-cache` | `barrier-rollback` | `barrier-migration`。
- `payload`：`saveCityChoice`/`cacheLocation` 保存 `alias`/`location`/`setAsDefault`/`name` 等操作参数；不得靠“快照里有没有选择内容”推断选择是否存在。
- `dirtyUserKeys`/`intentPatch`：调用时以 `lastCommittedSettings` 为基线计算；若同一键已有未执行的显式意图，则基线取该意图的值（投影），以便后续调用覆盖或改回已提交值也形成明确意图。保存冻结的值与删除标记；绝不读取 `liveSettings` 作为基线。这样用户 edit 已在 live 中不会使差异变空，也不会把旧草稿当新编辑。
- `ownedKeys`：该事务允许写的精确键集。`explicit-settings` 拥有其用户补丁中的非缓存键；`explicit-city` 拥有其 payload 对应的别名/城市记录，以及仅当 `setAsDefault` 时的 `defaultCity`；`cityCacheVersion`/`cityCacheBackup`/`cityRecords`/`cityAliases`/回滚抑制标记只由对应的城市选择、回滚或迁移操作拥有。任何条目不得写 `ownedKeys` 之外的键。
- `versionEligibility`：`saveCityChoice`/`cacheLocation` 都记录调用时版本。`auto-cache` 用它决定过期自动任务是否可跳过；`explicit-city` 只把它用于重放时的冲突诊断，**不**作为丢弃理由。显式 `saveSettings`/`saveCityChoice` 都不以版本或世代旧作为可丢弃条件。

**(d) 执行、重放与分类。** 队列 FIFO 按 `seq` 执行；执行基底是当前 `lastCommittedSettings` 加此前已成功条目的效果，不是任何调用时快照。

- `epochAtCall >= committedBarrierEpoch`（post-barrier，或没有更晚的屏障成功）：正常执行。把不可变 intent/payload 应用到基底；缓存/版本/backup 字段只由该操作自身拥有，或采用队列当前权威值；`saveData` 成功后才更新 `lastCommittedSettings` 并返回成功。
- `epochAtCall < committedBarrierEpoch`（调用之后有屏障成功）：
  - `auto-cache` 且无显式用户意图、且版本资格已过期：可跳过并返回 `null`/不写盘。这是唯一允许的静默跳过。
  - `explicit-settings`/`explicit-city`：**不得丢弃，也不得在未写盘时报告成功**。以当前 `lastCommittedSettings` 为基底重放不可变 intent/payload；缓存/版本/backup 字段取当前队列权威值（除非该操作自己拥有）；重新校验后写入。写入成功才返回 `true`；重新校验失败、或与屏障后状态真实冲突（如 D9 的抑制规则）时返回显式失败/冲突。
  - 屏障条目：按自身缓存操作在当前队列位置执行，不参与上述丢弃分类，也不回退世代。
- 明确断言：世代/世代号旧**从来不是**丢弃用户显式保存或城市选择的理由；只有纯过期的自动缓存工作可以跳过。屏障提交后，后续显式意图按序号重放，不会因为“看起来 stale”而静默消失。

**(e) 失败恢复（按 `ownedKeys` 与暂存值匹配）。** 任一条目 `T` 的 `saveData` 失败：

- `lastCommittedSettings` 不变，`committedBarrierEpoch` 不推进，`seq` 不回退，磁盘保留原 `data.json`（沿用现有恢复模式）。
- 对 `T.ownedKeys` 中的每个键 `k`：若 `liveSettings[k]` 仍等于 `T` 为该键暂存的值（冻结副本深比较），把 `k` 恢复为 `T` 执行前的权威值；若不等（失败处理期间用户已写入更新的编辑），保留 live 的更新值，不覆盖，并把 `k` 标为待重试的显式意图。
- `ownedKeys` 之外的键一律不触碰；**禁止** `Object.assign(liveSettings, 整份旧设置)` 式恢复。`lastCommittedSettings`、live 草稿与待提交 intent 三者含义保持分离。
- 原调用返回失败（`false`/typed error），不得报成功。随后 `saveSettings` 以 `lastCommittedSettings`（及未执行意图投影）为基线重新计算 dirty keys，重试会连同失败期间的新编辑一起写入。
- 补偿写入自身失败时只报告并保留 live 草稿，不递归重试；`lastCommittedSettings` 仍是磁盘内容。屏障失败同样只恢复其缓存 `ownedKeys`；后续 post-barrier 条目照常执行。

**(f) 持久不变量（回滚/迁移前后）。**
- 任何把 `cityCacheVersion` 写为 `1` 的普通迁移/缓存写入必须同时携带非空 `cityCacheBackup`；迁移与 backup 在同一 `saveData` 快照内提交，不得分两次写。
- 显式回滚提交写 `cityCacheVersion = 0`、`cityCacheBackup = null`，并在成功后推进 `committedBarrierEpoch`；旧意图不得在回滚后把磁盘恢复为 v1+backup。
- 回滚抑制期内的城市选择/自动缓存写入：建议保持 `cityCacheVersion = 0` 且不再触发旧缓存迁移（或按 D9 的持久标记处理），不得静默写出“v1 但没有 backup”的快照。最终取值取决于 D9。
- 迁移冲突列表只在对应 `saveData` 成功后对外可见（见 4.7.2）。

**(g) 跨重载的现有行为边界（不擅自改变）。** 当前实现（REPAIR-003）的回滚抑制是**会话级**：回滚后磁盘为 v0/backup null，但重载后若旧缓存数据仍在，延迟迁移会再次运行并写回 v1+backup（QA-NB-3）；回滚后选城市也可能写出 v1 无 backup（QA-NB-2）。**在保留当前重载行为的前提下**，能成立的保证是：单会话内回滚提交后，旧快照不能覆盖回滚，内存/磁盘一致，用户其它设置不丢；不能成立的保证是：回滚状态跨重载持久、重载后绝不再次迁移。跨重载的持久回滚标记/不变量属于待批准的产品选择（D9），本设计不声称已获授权，也不擅自修改现有重载行为。

**(h) 合成用例。** QA-NB-1..4 见矩阵 F8–F11；B2-R1 的屏障窗口与失败恢复见 F12–F14。全部使用合成 Vault/`deferred`，不访问真实 Vault。

**纸面时序 T1：屏障 pending 时保存用户编辑与城市选择。** 初始 `lastCommitted = lastDisk = { cityCacheVersion: 1, cityCacheBackup: 非空, dateKey: D0, defaultCity: A }`，`barrierEpochIssued/committed = 0/0`。

| 步骤 | issued/committed | live 草稿 | lastDisk = lastCommitted | 队列 / intent | 结果 |
|---|---|---|---|---|---|
| T1-0 | 0/0 | 同 lastDisk | v1+backup, D0, A | — | 初始 |
| T1-1 用户发起回滚 | 1/0 | 不变 | v1+backup, D0, A | R(seq1, barrier-rollback) | 同步预留 epoch 1；R pending |
| T1-2 改 `dateKey=D1`，`saveSettings` | 1/0 | D1, A | v1+backup, D0, A | S(seq2, epochAtCall=1, intent `{dateKey:D1}`) | 以 lastCommitted 为基线得到非空差；S pending |
| T1-3 选择城市 B，`saveCityChoice` | 1/0 | D1, 选择 B | 同上 | C(seq3, epochAtCall=1, payload `{alias:B, location:B, setAsDefault:true}`) | 选择内容在 payload 中，不依赖 snapshot |
| T1-4 R 执行成功 | 1/1 | D1, 选择 B | v0, backup null, D0, A | S、C 待执行 | R 只写缓存 ownedKeys；推进 committed=1；不写 dateKey |
| T1-5 S 执行 | 1/1 | D1, 选择 B | v0, backup null, **D1**, A | — | epochAtCall=1 ≥ committed=1，正常执行；基底 v0 + intent D1；成功才返回 true |
| T1-6 C 执行 | 1/1 | D1, B, 默认 B | v0, backup null, D1, **B**、cityRecords[B] | — | 重放 payload；按当前抑制状态不复活 v1；成功才返回 true |

**断言**：最终 `dateKey=D1` 与城市 B 均落盘；磁盘保持 v0/backup null；没有旧快照把 v1+backup 写回；两次显式调用都没有在未写盘时报告成功。若 S 在 R **之前**调用，则其 `seq` 更小、先于 R 执行，R 只拥有缓存键，因此 D1 也不会被回滚覆盖。

**纸面时序 T2：写入失败、失败期间再次编辑、重试。** 初始 `lastCommitted = lastDisk = { dateKey: D0, theme: T0 }`。

| 步骤 | issued/committed | live 草稿 | lastDisk = lastCommitted | 队列 / intent | 结果 |
|---|---|---|---|---|---|
| T2-0 | 0/0 | D0, T0 | D0, T0 | — | 初始 |
| T2-1 改 `dateKey=D1`，`saveSettings` | 0/0 | D1, T0 | D0, T0 | S1(seq1, intent `{dateKey:D1}`) | 暂存 D1，开始 saveData |
| T2-2 写入失败；失败期间用户改 `dateKey=D2`、`theme=T1` | 0/0 | D2, T1 | D0, T0 | S1 失败 | `dateKey` 的 live D2 ≠ 暂存 D1 → 保留 D2；`theme` 非 owned → 保留 T1；不整份覆盖；lastCommitted 不变；S1 返回失败 |
| T2-3 重试 `saveSettings` | 0/0 | D2, T1 | D0, T0 | S2(seq2, intent `{dateKey:D2, theme:T1}`) | 相对 lastCommitted 重算差；写入成功；lastCommitted 更新为 D2/T1；返回 true |

**断言**：失败恢复只撤销“仍与暂存值匹配”的 owned 键，不使用整份旧设置覆盖；失败期间的新编辑在重试后保留。若失败期间没有更新的同键编辑，则该 owned 键恢复为执行前值并如实报告失败，不会伪装成已保存。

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
  template?: string;               // 可选精确模板快照，仅辅助比对
  provenanceOrigin: "observed" | "adopted-match";
  adoptedAt?: string;              // 仅 adopted-match
  matchedAgainst?: AdoptedMatch;   // 仅 adopted-match，见 4.7.3
  pending?: { since: string; lastAttemptAt: string; reasonKind: string };
  previous?: Omit<FieldProvenance, "previous" | "pending">;
}

export interface AdoptedMatch {
  endpoint: "forecast" | "archive" | "air-quality";
  fetchedAt: string;
  date: string;
  identity: string;
  value: string;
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
function sha256Hex(text: string): Promise<string>; // 原生 WebCrypto；缺失时纯 TS 等价实现，见 4.2.4
function cityIdentityDigest(cityIdentityKey: string, timezone: string): Promise<string>; // 输入显式含时区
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
| `src/core/cityCache.ts` | 暴露解析记录身份（provider/providerId/admin1/country）与 `cityIdentityKey`；新增含时区的身份摘要接口（4.2.1） | 保持现有 `resolveCachedCity` 兼容；`cityIdentityKey` 格式不变，时区由摘要层显式拼入 |
| `src/api/openMeteo.ts` | `fetchWeather`/`fetchAirQuality` 返回来源/时间上下文（端点、`localToday`、`route`）或提供等价只读 helper | 不新增网络端点；不编造模型 |
| `src/settings.ts` | 新增设置字段与默认值 | 默认关闭 |
| `src/core/settingsValidation.ts` | 校验 `provenanceKey` 互异/非空/危险键；布尔/版本类型 | 保留原配置 |
| `src/main.ts` | 未知键保留已在 `ca031272` 实现，P4.3 只保留并测试；按 4.7.4 实现串行队列、持久基线、显式意图重放与屏障；接线时钟；P4.2 触发自动更新 | 不在 P4.1 实现；不重复修复未知键；实施前基于 REPAIR-004 集成 SHA 复核 |
| `test/provenance.test.ts` | 新建合成测试 | 使用 `SyntheticVault`/`TestRequests`/`FakeClock` |
| `test/write-safety.test.ts` 等 | 增加 provenance 开启/关闭回归 | 不改弱现有断言 |
| `docs/audit/open-meteo-capabilities.md`、`README.md`、`PRD.md` | P4.3 文档：CAMS 模型声明、非官方 AQI、自动更新默认关闭 | 不宣称实测/官方 |

#### 4.9.4 实施顺序建议

1. P4.1：本设计 + D1–D9 批准（D9 为新增待批准项）。
2. 城市缓存迁移不变量：REPAIR-003 已 PASS/集成于 `ca031272`；REPAIR-004（回滚竞态）仍在独立分支、尚未集成，P4.2/P4.3 必须基于其最终集成 SHA 重新核对 4.7.4 与 `cityCacheVersion`/`cityCacheBackup` 不变量。
3. P4.2：类型、纯函数（含 4.2.4 摘要后备）、设置、写入接线、所有权/自动更新、合成测试；先只做天气自动归档；AQI 自动更新保持关闭（除非 D4 批准策略）。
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
    provenanceOrigin: observed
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
    provenanceOrigin: observed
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
| A6 | 无 `crypto.subtle`，纯 TypeScript SHA-256 后备 | 已知答案向量（如 `"abc"` → `ba7816bf…0015ad`、空串、中文模板、`cityIdentityKey+timezone`）与原生实现逐字节一致；`identity`/`templateSha256` 仍被写入 |
| A7 | 无 `crypto.subtle`，检查写入的命名空间文本 | 不含明文 `lat`/`lon`、`cityIdentityKey` 原串或坐标编码；`identity` 为 SHA-256 十六进制；日志/Notice 不含坐标/别名/provider 原文 |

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
| B9 | 默认城市填充：空白 `地点` + `defaultCity=上海` + 空白天气/AQI 完成正常填充，随后时钟推进到 `D <= T−6` | 填充把 `地点` 写为 `上海`，provenance `alias=上海`、`resolvedFrom=default`；自动更新复验时“字段非空且等于 alias”成立，归档资格成立，可更新；之后改 `defaultCity` 不再阻止这条已固定地点的笔记 |
| B10 | B9 之后用户把 `地点` 改为 `北京` | 自动更新跳过（alias/identity 不匹配）；不触发地理编码；不覆盖 |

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
| D2 | 命名空间为用户字符串/数字/数组 | 不覆盖；provenance 开启时阻断该笔记所有字段写入（含地点）并返回整篇 conflict（推荐 D3）；用户可改属性名 |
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
| E5 | 批量补全扫描旧笔记（非空天气/AQI 无 provenance） | 旧的非空字段不改写、不补 provenance（仍归用户）；若另一个字段空白且实际写入，只为该新写入字段生成 `observed` 记录；不批量采用、不推测旧字段来源 |
| E6 | 显式采用命令：当前旧值 ≠ 新抓取值 | 跳过并说明无法确认来源；不写 provenance、不写 marker；旧字段不动 |
| E7 | 显式采用命令：当前旧值 = 新抓取值，预览后确认 | 只对目标文件写 provenance；`provenanceOrigin="adopted-match"`、`adoptedAt`、`matchedAgainst` 齐全；`source`/`state` 只描述用于匹配的新抓取；不批量 |
| E8 | `data.json` 含未知顶层键，保存/迁移后 | 未知键保留；`settingsSchemaVersion` 迁移幂等；第二次运行无变化 |
| E9 | 设置迁移写入失败 | 恢复内存旧设置；原 `data.json` 不被覆盖；报告错误 |
| E10 | 读取 adopted-match 记录 | 原始写入者/来源仍为 unknown；UI/日志不得显示为“原始观测”；缺少 `provenanceOrigin` 的记录不得当作 `observed` |
| E11 | adopted-match 记录后续到达归档资格且自动更新开启 | 仅在用户已显式授权采用后，依据被采用记录 + 当前值/模板/地点/日期复验更新；不得回填原始历史；`previous` 正常保存一层 |

### F. 同步、回滚与回归

| ID | 场景/构造 | 期望 |
|---|---|---|
| F1 | 请求期间其他会话修改命名空间 | 快照/回调复查发现不一致；不写；不产生孤立 provenance |
| F2 | `processFrontMatter` 回调抛错 | 字段与命名空间都不提交（以合成 Vault 的事务语义为准）；报告错误 |
| F3 | 自动更新后回滚：当前值匹配新值、当前 provenance 未被改写且 `previous` 存在 | 恢复 `previous.value` 与旧元数据；清除 `previous`/`pending` |
| F4 | 自动更新后用户已改值再回滚 | 拒绝；不覆盖用户值 |
| F5 | 移除 provenance：当前值匹配 | 只移除该字段记录；不删除用户字段；未知键按确认处理 |
| F6 | 全量回归 | 现有测试全部通过；typecheck/build 通过；无新增运行时依赖；bundle 不引入 Node API（含 SHA-256 后备不得 import `node:crypto`）；移动端未实测不宣称完全兼容 |
| F7 | 证据边界 | 全程合成数据；无真实 Vault、无实时 API、无真实位置/凭据 |
| F8 | QA-NB-1：合法旧缓存加载触发迁移 v1+backup；调用 `saveSettings` 后立即显式回滚，使回滚屏障与写入竞争；阻塞/释放 `saveData` | 回滚屏障生效：最终内存与磁盘均为 v0、backup null，旧快照不能恢复 v1+backup；回滚前已入队的 `saveSettings` 按 `seq` 先执行；回滚后发起的写入按同步 epoch 归为 post-barrier（见 F12/F13），用户非缓存编辑保留，不静默丢弃 |
| F9 | QA-NB-2：回滚成功后在同一会话选择城市/自动缓存写入 | 按 4.7.4(f) 保持 v0 且不写出“v1 无 backup”；旧别名数据不丢失；最终取值符合 D9 决定 |
| F10 | QA-NB-3：回滚后重载插件 | 在保留当前行为（D9 未批准）时，记录并断言现有“重载后再次迁移”行为，明确它不是跨重载保证；若 D9 批准持久标记，则断言重载不再迁移。两条路径不得混用 |
| F11 | QA-NB-4：迁移冲突产生但 `saveData` 失败 | 冲突不对外呈现为已落盘事实（仅内存 pending）；重试成功后只报告一次；不得丢失用户设置 |
| F12 | B2-R1(a)：回滚屏障已入队、其 `saveData` 仍 pending 时，用户修改非 cache 键（如 `dateKey`）并 `saveSettings` | 调用在屏障后同步预留新 epoch/seq；执行时不被判 stale，也不得以 live 作 diff 基线（edit 已在 live 中不能使差异变空）；以 `lastCommittedSettings` + 显式 intent 重放；`dateKey` 与回滚结果（v0/backup null）同时落盘；只有 `saveData` 成功才返回 true |
| F13 | B2-R1(b)：同一屏障 pending 窗口内 `saveCityChoice(B, setAsDefault)` | 队列条目携带 alias/location/setAsDefault payload 与序号；执行时重放选择，不因 snapshot 不含选择内容而丢失；别名/城市记录/default 正确；显式选择不被当作过期自动任务跳过；成功才返回 true |
| F14 | B2-R1(c)：`saveSettings` 的 `saveData` 失败，失败处理期间用户再次编辑（含同一键改新值） | 仅恢复该事务 `ownedKeys` 中仍等于暂存值的键；新编辑保留；不得用整份旧设置 `Object.assign` 覆盖；重试按 `lastCommittedSettings` 重算 dirty keys，新编辑一并保存；原调用返回失败而非成功 |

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

- **推荐：** 存 `name/provider/providerId/admin1/country/timezone/alias/resolvedFrom` + `identity` 摘要；`identity = SHA-256(canonical(cityIdentityKey(record) + timezone))`，`cityIdentityKey` 不含时区，故时区显式拼入。**默认不存原始经纬度**；摘要输入含坐标但输出不可逆，坐标不落笔记。
- 无 `crypto.subtle` 时使用纯 TypeScript SHA-256 等价后备（4.2.4），不降级为明文或弱哈希。
- 备选：存原始经纬度（更易审计，但把位置明文写入并同步）；只存城市名（无法可靠区分同名城市）。
- 需要确认：是否接受“摘要身份、无明文坐标”，以及是否接受内置纯 TS SHA-256 后备。

### D6. 值快照/哈希与回滚备份

- **推荐：** 存精确 `value` 快照；`valueSha256` 在可用时写入（原生或纯 TS SHA-256），仅两者都不可用时省略并以精确字符串比较；模板用 `templateSha256`，可选 `template` 精确快照辅助比对；自动归档更新存一层 `previous`；普通填充不存历史。
- 备选：只存哈希（更小但不可审计/不可展示）；存多级历史（更大、隐私/同步成本更高）。
- 需要确认：是否接受 `value`（及可选 `template` 快照）与字段值重复存储，以及一层 `previous`。

### D7. 外来/损坏/更高 schemaVersion 的处理

- **推荐：** 不覆盖、不降级；provenance 开启时阻断该笔记写入并报告；后续提供显式修复命令，不自动“修好”。
- 备选：只跳过 provenance、仍写字段；或更高版本时尝试降级覆盖（**不推荐**，可能破坏新版本数据）。
- 需要确认：是否接受“阻断该笔记”这一较保守策略。

### D8. 旧笔记迁移/采用 provenance 的范围

- **推荐：** 不批量、不推测；仅显式选择目标文件、预览、确认后；只有新抓取值与当前字段完全一致时才写 provenance，且必须标记 `provenanceOrigin: "adopted-match"` + `adoptedAt` + `matchedAgainst`；原始写入者/来源仍为 unknown；否则跳过。默认不提供批量采用；完成 Phase 4 不需要真实旧笔记迁移。
- 备选：批量预览后批量采用（需要额外授权、dry run、逐文件冲突处理）；或自动按模板格式推断（**不推荐**，会伪造来源）。
- 需要确认：是否接受“显式、逐文件、值必须匹配、采用标记不主张原始来源”的方式。

### D9. 回滚状态是否跨重载持久

- **背景**：当前回滚抑制是会话级的；回滚后磁盘为 v0/backup null，但重载后旧缓存可能再次迁移（QA-NB-3），回滚后选城市也可能写出 v1 无 backup（QA-NB-2）。REPAIR-004 只修队列/在途竞态，不引入持久策略。
- **推荐（待批准）：** 保持当前重载行为不变，仅在单会话内按 4.7.4 保证回滚不被旧快照覆盖、用户其它设置不丢；把“跨重载持久回滚”列为后续独立决定，不在本阶段擅自引入。
- **可选方案（未获授权）：** 持久化 `cityCacheRollback` 标记（含回滚时间、目标版本、抑制范围）或明确不变量“`cityCacheVersion=0` 且 `cityCacheBackup=null` 时禁止自动迁移，直到用户显式重新启用”；重载后据此跳过迁移，选城市时保持 v0。该方案改变现有重载语义，需维护者明确批准并配套迁移/回退测试。
- **需要确认：** 接受“本阶段保持会话级回滚”还是“引入持久回滚标记”；若选后者，批准不变量与重载行为变更。
- 本设计**不自称已获授权**；在批准前，P4.2/P4.3 只能实现 4.7.4(g) 中“保留当前行为”的保证。

---

## 7. 风险、未决与后续

### 7.1 已知残余风险

1. **AQI 归档可用性未核实**：响应不报告数据集/模型/延迟；`historical-model` 是按日期推断的类别，不保证数据最终化。自动 AQI 更新必须等待验证。
2. **嵌套对象在 Obsidian 属性面板中的显示/编辑**：Obsidian 对嵌套 YAML 的支持已有，但插件未在真实桌面/移动端验证；不能声称属性面板可完整编辑。P4.3/G4 如有条件应实测。
3. **`crypto.subtle` 可用性**：若移动端不可用，按 4.2.4 使用纯 TypeScript SHA-256 等价后备；`valueSha256`/`identity`/`templateSha256` 仍按需写入。只有两种 SHA-256 都不可用才不写 provenance/不启用自动更新并报告，绝不退化为明文坐标或弱哈希。
4. **`processFrontMatter` 原子性假设**：Phase 2 依赖回调抛错不提交；真实 Obsidian 可能仍重排 YAML。不声称字节级或跨字段强事务。
5. **Obsidian Sync 冲突**：插件只能做快照不匹配即跳过；无法解决同步层冲突文件/最后写入获胜。
6. **配置未知键**：当前基线（REPAIR-003 `ca031272`）已保留未知顶层键；这是历史缺口已修复的事实，不是待修项。P4.3 的风险转为“迁移代码回归/误删未知键”，用既有测试防止回归。
7. **REPAIR-004 尚未集成**：城市缓存回滚写入竞态在独立分支修复中，当前调度状态 RUNNING。本设计不假定其完成；4.7.4 是验收口径，P4.2/P4.3 必须基于其最终集成 SHA 复核。
8. **YAML 日期/时间类型漂移**：`date`/`fetchedAt` 可能被解析为 Date；读取方必须容忍，写入方不保证保留原字符串类型。
9. **显式 force 仍可覆盖用户值**：这是用户主动命令，不是自动更新；文档必须区分“自动更新绝不覆盖用户修改”和“force 是显式覆盖”。
10. **隐私**：地点身份、别名、时间戳会新增到笔记并同步；不含原始坐标（按 D5 推荐），但仍可能暴露使用地点/时间。P6.1 需更新隐私文档。日志/Notice 按 4.4.3 脱敏。
11. **采用记录不等于原始来源**：`adopted-match` 只说明“某次新抓取的值与旧字段匹配”，原始作者/来源仍 unknown；文档与 UI 不得把它呈现为原始观测。
12. **回滚跨重载**：当前回滚抑制是会话级的，重载后可能再次迁移；这是既有行为，D9 待维护者决定是否引入持久回滚标记。本设计不擅自改变重载语义。

### 7.2 后续任务

- **P4.2**：实现类型、纯函数、设置、正常填充写 provenance、天气自动归档更新、所有权/冲突、合成测试。AQI 自动更新保持关闭，除非 D4 另批。
- **P4.3**：旧笔记显式采用/预览（`adopted-match` 标记）、回滚/移除命令、保留并测试既有未知键行为 + `settingsSchemaVersion` 迁移、文档（CAMS 模型估算、非官方 AQI、自动更新默认关闭）、合成 Vault 失败恢复。
- **G4**：独立门禁按 TASKS Phase 4 六条与验收矩阵逐项验证；不得以本设计代替实现证据。

---

## 8. 核实方法与证据边界

- 读取：`docs/audit/orchestration/AGENTS-remediation.md`、`TASKS.md` Phase 4、`QUEUE.md` P4.1、`TASK-CONTRACT.md`、`ORCHESTRATOR.md`、`STATE.json`、`docs/audit/issue-register.md`、`docs/audit/open-meteo-capabilities.md`、`docs/audit/evidence/g3/report.md`、`PRD.md`、`README.md`，以及 `src/types.ts`、`src/settings.ts`、`src/main.ts`、`src/core/noteProcessor.ts`、`src/core/cityCache.ts`、`src/core/aqi.ts`、`src/core/settingsValidation.ts`、`src/api/openMeteo.ts` 与相关测试。
- 基线核对：原始草案任务开始时 `git rev-parse HEAD` = `f0cda85869c6ca1e249f947b93a61122d3f4f6b0`。attempt 2 复核对基线 `cf401fc09a9002129dabc1c36b4c3ed00612417c`（已含 REPAIR-003 集成提交 `ca031272`）。attempt 3 复核并修订基线 `1a3acdd40112f15b1aab69a03b1703a7a10b7493`；B1/B3/B4/B5 不重写，仅修 P4.1-B2-R1。
- 本次返工只修改了本设计文档；未修改源码/测试/调度状态、未提交推送、未访问真实 Vault、未发送实时 API 请求。
- 验证命令 `npm ci`、`npm run typecheck`、`npm test`、`npm run build` 的真实退出码与日志保存在 `/tmp/diary-p41-design-w3-evidence/`；它们只证明当前代码基线可构建/可测试，不证明设计已实现或通过验收。
- 本设计中的“应/必须”是实现建议，不代表已实施或已通过验收。


## 上游复核补记（2026-12-02，历史记录）

- 上游已核对：未知键丢失发生在 mergeSettingsData 加载阶段；copySettings 使用对象展开，本身不丢未知顶层键。本文正文已同步这一归因（见 3.6）。
- REPAIR-003 候选 b665a30 已补齐未知键保留与延迟迁移；随后在 `ca031272` 集成并通过独立 QA 与集成复验。
- 当时的 D1–D8 尚待维护者确认；自动执行授权不替代持久化语义批准。本次返工新增 D9（跨重载回滚选项），仍待批准。

## 定向返工补记（attempt 2，2026-12-02）

针对 `docs/audit/evidence/p4-1/technical-review/verdict.json` 的五项 blocking_findings 做最小修订，未重写整套设计：

- **B1**：`resolvedFrom` 改为“请求时来源”；4.2.1 与 4.4.2 条件 6 改为“当前地点文本等于 alias；仅字段仍空白时才要求 defaultCity 未变”；新增 B9/B10 默认城市→归档资格用例。
- **B2**：新增 4.7.4 设置写入队列/世代/屏障合同、失败恢复与持久不变量；冲突仅在成功落盘后报告；新增 F8–F11（QA-NB-1..4）；新增 D9（跨重载回滚，待批准，不擅自改现有重载行为）。
- **B3**：正文摘要第 10 条、3.6、4.7.2、4.9.3、7.1 第 6/7 条已改为当前基线事实（未知键已保留、REPAIR-003 已 PASS/集成 `ca031272`）；仅保留明确标注的原始基线历史观察。
- **B4**：新增 4.2.4 哈希与无 WebCrypto 降级合同：原生 SHA-256 优先，纯 TypeScript 等价后备（无 Node 运行时依赖），身份摘要输入显式含 `cityIdentityKey + timezone`；禁止明文/弱哈希；新增 A6/A7 已知向量与无坐标泄漏用例。
- **B5**：4.2 记录与 4.7.3 新增 `provenanceOrigin`/`adoptedAt`/`matchedAgainst`；值相等只标记 `adopted-match`，不主张原始来源；新增 E6/E7/E10/E11。

D1–D9 仍为待批准产品决定；本补记不构成用户批准。

## 定向返工补记（attempt 3，2026-12-02）

针对独立复核 `verdict.json` 中唯一剩余阻断 **P4.1-B2-R1** 做最小修订；B1/B3/B4/B5 维持通过，不重写；五项上一轮方案总体保留，D1–D9 仍待批准。

- **B2-R1(a)**：屏障在入队时同步预留 `seq`/`barrierEpochIssued`，之后所有调用按同步调用顺序（即队列顺序）归为 post-barrier；失败不回退/不复用序号，`committedBarrierEpoch` 只在成功提交后推进。
- **B2-R1(b)**：`dirtyUserKeys` 以 `lastCommittedSettings`（加上未执行显式意图的投影）为基线，绝不使用已被 UI 原地修改的 `liveSettings`；意图值冻结保存。
- **B2-R1(c)**：`saveCityChoice`/`cacheLocation` 队列条目保存操作 payload 与版本资格，rebase 时重放操作；只有 `auto-cache` 可因过期跳过，显式选择不得静默丢弃。
- **B2-R1(d)**：失败恢复只回退该事务 `ownedKeys` 中仍与暂存值匹配的键，禁止整份 `Object.assign`；`lastCommittedSettings`、live 草稿、待提交 intent 分离。
- **B2-R1(e)**：显式保存/选择不因世代旧而丢弃并报成功；新增 F12–F14 与 T1/T2 纸面状态表，验证屏障 pending 与失败重试窗口不丢编辑。

本次修订不实现算法、不改变 D1–D9 产品语义；REPAIR-004 仍未集成，不假定完成。
