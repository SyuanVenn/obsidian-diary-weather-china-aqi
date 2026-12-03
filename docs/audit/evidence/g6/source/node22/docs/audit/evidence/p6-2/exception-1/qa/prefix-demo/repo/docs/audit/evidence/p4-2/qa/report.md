# P4.2 attempt 1 独立 QA + Reviewer 报告

- **审查对象**：`4c3d65a1a239dd6590b0362f87d0a5872463d23f`（candidate）
- **基线**：`7720b60350d37ffc9618790e630b3151fe87fb03`
- **工作树**：`/tmp/diary-p42-qa`（detached，clean）
- **角色**：独立 QA + Reviewer，非本候选实现者
- **结论**：**FAIL**
- **证据目录**：`/tmp/diary-p42-qa-evidence/`
- **执行日期**：2026-12-02

本次审查未修改源码、测试、调度状态、提交或工作树内容；未访问真实 Vault、真实 Obsidian UI、移动端或实时 API。所有行为证据均来自合成 Vault、假时钟、合成请求和独立反例。

---

## 1. 结论

候选在有效记录的范围内完成度较高：构建、类型检查、254 项测试（190 项旧测试 + 64 项新增）全部通过；bundle 仅依赖 `obsidian`；无运行时 Node 依赖、无包新增；哈希、实际端点来源、地点时区日界、事务快照、pending 报告、单笔记命令和文件锁等核心路径均通过独立探测。

但存在一个 **blocking** 缺陷：

> `src/core/provenance.ts` 的 `isFieldProvenance()` 只校验部分核心必需字段。writer/schemaVersion 合法、但已知字段（`fetchedAt`、`valueSha256`、`pending`、`previous`、`adoptedAt`/`matchedAgainst`、`standard`、`source`、`coverage` 等）类型或跨字段语义损坏的记录，会被 `readProvenance()` 分类为 **plugin-owned**。随后普通填充、force 或天气归档自动更新会静默覆盖该记录，而不是整篇 conflict。

这直接违反 P4.2 QA 合同第 5 条“非法 record 结构不得宽松降级为可写”，以及设计 4.5.1 / 4.4.2 条件 3 对“结构有效”的要求。

---

## 2. 实际 SHA、diff 范围与基线

### 2.1 SHA 与提交

```text
HEAD = 4c3d65a1a239dd6590b0362f87d0a5872463d23f
base = 7720b60350d37ffc9618790e630b3151fe87fb03
commits:
  7c8a002 feat(p4.2): implement field provenance and weather archive lifecycle
  4c3d65a test(p4.2): cover default-city fixation and legacy-field skip
```

`git status --short --branch` 为 `## HEAD (no branch)`，无未提交改动。证据：`repo-state.txt`。

### 2.2 变更范围

共 14 个路径，均在合同允许范围内：

```text
src/api/openMeteo.ts
src/core/cityCache.ts
src/core/noteProcessor.ts
src/core/provenance.ts                (new)
src/core/provenanceHash.ts            (new)
src/core/settingsValidation.ts
src/main.ts
src/settings.ts
src/types.ts
test/main-provenance.test.ts          (new)
test/note-provenance.test.ts          (new)
test/provenance-lifecycle.test.ts     (new)
test/provenance.test.ts               (new)
test/stubs/obsidian.ts                (additive command recording)
```

未修改：`src/core/aqi.ts`、`src/api/requestQueue.ts`、Phase 5 调度/取消/批量预览、命令 ID、中文默认属性、城市缓存持久格式、`package.json`、`package-lock.json`、`manifest.json`、`versions.json`、TASKS/STATE/QUEUE、docs。证据：`diff-scope.txt`、`dependency-diff.txt`。

旧测试文件与基线逐字节一致；12 个旧测试文件独立运行 **190/190 通过**。证据：`baseline-190.txt`。

---

## 3. 执行命令与结果

| 命令 | 退出码 | 结果 | 证据 |
|---|---:|---|---|
| `git rev-parse HEAD` | 0 | candidate SHA 正确 | `repo-state.txt` |
| `git diff --numstat base..HEAD` | 0 | 14 个允许路径 | `diff-scope.txt` |
| `git diff --check base..HEAD` | 0 | 无空白错误 | `diff-check.txt` |
| `git diff --name-only ... package/lock/manifest/versions` | 0 | 空 | `dependency-diff.txt` |
| `npm ci` | 0 | 19 包安装；仅 esbuild postinstall 被环境阻止，构建仍成功 | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | 254 tests，254 pass，0 fail | `tests.txt` |
| 仅运行 12 个基线测试文件 | 0 | 190 tests，190 pass | `baseline-190.txt` |
| `npm run build` | 0 | PASS | `build.txt` |
| `sha256sum main.js` | 0 | `ab505547cbad7b78ad0df3e7aadbdd2b8fe31ce179333acd85b59a0d6f416b34` | `main.js.sha256` |
| `grep -oE 'require\("[^"]+"\)' main.js \| sort -u` | 0 | 仅 `require("obsidian")` | `bundle-requires.txt` |
| `grep -nE 'node:crypto\|from "crypto"\|require\("crypto"\)' main.js` | 1 | 无匹配（预期） | `node-crypto-check.txt` |
| `npm ls --omit=dev --depth=0` | 0 | 运行时依赖为空 | `runtime-deps.txt` |
| 构建独立 acceptance/adversarial 测试 | 0 | PASS | `independent/build.txt` |
| 独立 acceptance（13 项） | 0 | 13 pass，0 fail | `independent/acceptance.txt` |
| 独立 adversarial（7 项） | 1 | 0 pass，7 fail（预期，指向阻断缺陷） | `independent/adversarial.txt` |
| 真实 Obsidian/移动端/真实 API/Sync | null | **未执行** | — |

`main.js` SHA256 与作者证据一致；bundle 无 Node 内置模块；类型检查、测试、构建均以真实退出码记录。测试数量 254 = 190 基线 + 64 新增；旧测试文件无改动，未放宽旧断言。

---

## 4. 独立验收覆盖

独立测试不导入作者测试文件，仅复用 `test/harness` 的合成 Vault、假时钟、假请求和 `FakeClock`。测试源和日志位于 `/tmp/diary-p42-qa-evidence/independent/`。

### 4.1 通过的独立探测（13 项）

- SHA-256：空串、`abc`、中文、Emoji、10,000 字符长串与 `node:crypto` 对照；无 WebCrypto 时回退一致；身份摘要含 timezone 且不泄露坐标/身份原串。
- provenance 开启：字段字符串与基线模板一致；`value`/`valueSha256` 精确；source 来自实际 `fetchWeather` 路由；`model=null`；AQI 标准/coverage 来自 `AqiResult`。
- 地点时区日界：同一 UTC 时刻下，上海目标日 T-6 走 archive、`historical-model`；洛杉矶目标日 T-5 走 forecast、`provisional`；`fetchedAt` 同为 UTC。
- AQI 标准边界：2026-02-28 为 `HJ 633-2012`，2026-03-01/03-02 为 `HJ 633-2026`；状态按今/未来/过去分类。
- 旧字段与用户编辑：无 provenance 的非空天气不自动认领；插件记录后用户手改不覆盖、不请求。
- 自动归档成功：字段更新为 archive 值；state 变 `historical-model`；`previous` 恰好一层；pending 清除；AQI 不变；重复执行不请求。
- 命名空间碰撞/损坏：字符串、数字、数组、`weather:{}`、缺必需字段记录均在请求前 conflict，零写入、零请求。
- 未知键/危险键：未知顶层键、字段未知子键、`__proto__`、`constructor` 保留，未污染 `Object.prototype`。
- 哈希窗口：在第一次 hash await 期间对 namespace 内部对象做**原地**修改，结果 conflict；改设置版本同样 conflict。
- 自动更新的缓存身份：第一次 hash 前固定 cache identity 和 settings version；hash 等待期间改同名城市缓存并递增版本，结果 conflict。
- 归档失败：旧值不变；只写脱敏 pending；`metadataUpdated=true`、`updated=[]`、`pendingRecorded=true`；notice 不含原始错误、地点或坐标。
- AQI 自动更新保持 inert：即使 `autoUpdateAqiArchive=true`，也不会自动更新 AQI。

### 4.2 失败的独立探测（7 项，均指向同一根因）

失败项位于 `independent/adversarial.test.ts`，输出见 `independent/adversarial.txt`：

1. `fetchedAt: "not-a-timestamp"` 被 `readProvenance` 分类为 `plugin`，预期 `invalid`。
2. `valueSha256: 123` 被分类为 `plugin`，预期 `invalid`。
3. `pending: "not-an-object"`、`previous: 7`、malformed `adoptedAt`/`matchedAgainst` 四项全部 `plugin`，预期全部 `invalid`。
4. `standard: "not-an-aqi-standard"`、weather source `{endpoint:"forecast", dataset:"cams", sampleType:"instantaneous-model"}`、weather `coverage.kind:"aqi-daily"` 接受为 `plugin`；只有明显非数组的 coverage 被拒绝。实际数组为 `["plugin","plugin","plugin","invalid"]`。
5. 普通填充（force=false）面对上述 `fetchedAt` 损坏记录返回 `success`，写入 `天气` 和 `AQI`，namespace 改变；force=true 同样未 conflict。
6. 自动归档更新面对 `fetchedAt` 损坏记录返回 `updated`，覆盖 metadata。
7. 自动归档更新面对 CAMS/incoherent weather source 返回 `updated`，覆盖 metadata。

---

## 5. 阻断缺陷

### P4.2-QA-B1：损坏的已知字段被当作 plugin-owned 并静默覆盖

**严重性**：blocking  
**来源**：新代码回归（非既有）  
**位置**：`src/core/provenance.ts:196-220`（`isFieldProvenance`）、`src/core/provenance.ts:319-344`（`normalizeIsoTimestamp`/`normalizeDateOnly`）、`src/core/provenance.ts:135-175`（`isCoverage`/`isSource`）；调用方 `src/core/noteProcessor.ts:285-300`、`src/core/noteProcessor.ts:535-645`、`src/core/noteProcessor.ts:1120-1163`、`src/core/noteProcessor.ts:1294-1312`。

#### 最小独立反例

```ts
const damaged = {
  ...validWeatherRecord,
  fetchedAt: "not-a-timestamp", // required UTC ISO 8601, now invalid
};
const ns = {
  schemaVersion: 1,
  writer: "diary-weather-china-aqi",
  weather: damaged,
};

readProvenance({ diary_weather_meta: ns }, "diary_weather_meta").kind;
// observed: "plugin"
// expected: "invalid"
```

在天气/AQI 字段为空的笔记上执行普通 `fillNote(..., force=false)`：

```text
status  = success          (expected: conflict)
updated = ["天气","AQI"]  (expected: [])
namespace changed = true  (expected: unchanged)
```

自动归档更新路径同样接受该记录并返回 `updated`。另有一项独立反例：

```ts
weather.source = {
  provider: "open-meteo",
  endpoint: "forecast",
  dataset: "cams",
  model: null,
  sampleType: "instantaneous-model",
  measurement: "model",
};
```

该记录被 `isSource` 接受；自动更新只检查 `source.endpoint === "forecast"`（`noteProcessor.ts:1149`），于是返回 `updated` 并覆盖记录。

#### 根因

`isFieldProvenance()` 只检查：

- `fieldKey`、`value`、`date`、`state`、`stateBasis`、`templateSha256`、`provenanceOrigin` 等的部分类型/枚举；
- `location` 的有限字段；
- `source` 的枚举值，但不校验 endpoint/dataset/sampleType 之间的连贯性；
- `coverage.kind` 和少量字段，但不校验与字段类型/`perPollutant` 结构的一致性；
- `standard` 只要求 string/null，不限定 AQI 标准值；
- `fetchedAt` 只要求非空 string（`normalizeIsoTimestamp` 不验证 ISO）；
- `date` 只要求匹配 `YYYY-MM-DD` 前缀（`normalizeDateOnly` 接受 `2024-01-01Tgarbage`）；
- 完全没有校验 `valueSha256`（非字符串会被 `matchesOwnedValue` 忽略）、`template`、`adoptedAt`、`matchedAgainst`、`pending`、`previous`、`rollbackSuppressedAt` 的类型/结构。

`readProvenance()` 因此把已知字段损坏的对象归为 `plugin`。之后的 merge/写入路径把该命名空间作为可信基座，普通填充/force/自动归档更新会覆盖它。

#### 违反的条款

- 设计 `phase-4-provenance-draft.md` 4.2：`fetchedAt` 是必需 UTC ISO 8601 字符串；`valueSha256`/`pending`/`previous`/`adoptedAt`/`matchedAgainst` 有明确结构。
- 设计 4.4.2 条件 3：命名空间属于本插件、schemaVersion 支持且**记录结构有效**。
- 设计 4.5.1：writer/schemaVersion 合法但结构损坏是 `invalid`，不得覆盖。
- P4.2 QA 合同第 5 条：非法/未来 schema、非法 record 结构不得宽松降级为“可写”；开启时整篇 conflict，零写入。
- P4.2 QA 合同“损坏记录”预查：普通对象畸形记录不得被正常填充/force 静默改造成插件拥有。

#### 影响

- 应阻断整篇写入的损坏记录，会被普通填充或 force 静默“修复”/覆盖。
- 自动归档更新会在记录 source/coverage/standard 不连贯时仍然更新，破坏“只有结构有效且确实属于插件的记录才可自动更新”的边界。
- 作者的 D4 测试只覆盖了 `weather:{}`、缺必需字段等情形，未覆盖可选已知字段和跨字段一致性，因此 254 项通过未能发现该缺陷。

#### 证据

- `/tmp/diary-p42-qa-evidence/independent/adversarial.test.ts`
- `/tmp/diary-p42-qa-evidence/independent/adversarial.txt`
- `/tmp/diary-p42-qa-evidence/independent/acceptance.txt`

---

## 6. 非阻断观察

1. **AQI 自动更新开关可被用户打开但无行为**  
   `src/settings.ts` 提供 `autoUpdateAqiArchive` 开关并持久化，但生产代码没有读取它执行任何 AQI 自动更新。行为上仍保持关闭，符合已批准策略；但 UI 可能让用户误以为该功能已生效。P4.3 定义并验证策略前，建议禁用/隐藏或明确显示为不可用。

2. **128 字符属性名上限作用于所有既有字段键**  
   该限制加在共享的 `validatePropertyKey()` 中，不只作用于 `provenanceKey`。如果旧配置的 `dateKey`/`locationKey`/`weatherKey`/`aqiKey` 超过 128 字符，升级后会变为配置无效并阻止所有写入，即使 provenance 关闭。属于潜在的升级兼容风险。

3. **`ownershipOf()` 对缺少 adopted 标记的 adopted-match 返回 plugin**  
   `provenanceOriginIsTrusted()` 正确返回 false，自动更新也单独检查；但 `ownershipOf()` 本身仍返回 `{kind:"plugin"}`。未来 P4.3 的采用/移除/回滚调用方不能把 `ownershipOf` 单独当作授权。

4. **自动更新对空白地点字符串的处理偏保守**  
   `autoUpdateWeatherNote()` 用 `rawString(locationField.raw)` 判断当前地点，`""` 或空白字符串会被当作非空地点并与 alias 比较，而不是进入 `resolvedFrom=default`/`defaultCity` 分支。结果是无害的 skip，不是覆盖风险，但与 `getFieldState` 的 blank 定义不完全一致。

---

## 7. P4.3 边界（未实现，且未被候选冒充）

以下内容属于 P4.3，候选未实现，也未在交付中声称完成：

- `settingsSchemaVersion` 迁移及其串行队列、持久基线、显式意图重放。
- 旧笔记逐文件显式采用/预览、`adopted-match` 写入、移除 provenance、回滚命令/UI。
- 正式文档更新（CAMS 模型估算、非官方 AQI、自动更新默认关闭）。
- AQI 自动归档策略与真实 API 归档可用性验证。
- 自动归档回滚的命令接线；目前只有 `previous`、`planRollback` 和 `rollbackSuppressedAt` 的纯函数/类型骨架。

---

## 8. 未执行与残余风险

未执行：

- 真实 Obsidian 桌面/移动端 UI、属性面板、Obsidian Sync 冲突行为。
- 真实 Vault、真实天气/归档/AQI/地理编码请求。
- 真实 `processFrontMatter` 的字节级原子性验证。
- 移动端无 WebCrypto 实机验证。
- npm audit / 平台发布检查。

残余风险：

- 所有行为证据来自合成 Vault；不能据此声称真实 Obsidian 或移动端完全兼容。
- `processFrontMatter` 回调抛错不提交是测试桩语义；真实 Obsidian 可能重排 YAML。
- YAML Date/ISO 类型漂移已兼容读取，但写入表示仍可能随序列化器变化。
- 同步层“最后写入获胜”无法由插件完全解决。
- 纯 TypeScript SHA-256 未在真实移动端运行。

---

## 9. 独立复现方法

```bash
cd /tmp/diary-p42-qa
./node_modules/.bin/esbuild \
  /tmp/diary-p42-qa-evidence/independent/acceptance.test.ts \
  /tmp/diary-p42-qa-evidence/independent/adversarial.test.ts \
  --bundle --platform=node --format=cjs --target=node20 \
  --outdir=/tmp/diary-p42-qa-evidence/independent/dist \
  --outbase=/tmp/diary-p42-qa-evidence/independent \
  --out-extension:.js=.cjs \
  --alias:obsidian=/tmp/diary-p42-qa/test/stubs/obsidian.ts

node --test --test-timeout=5000 \
  /tmp/diary-p42-qa-evidence/independent/dist/acceptance.test.cjs

node --test --test-timeout=5000 \
  /tmp/diary-p42-qa-evidence/independent/dist/adversarial.test.cjs
```

预期：acceptance 13/13 通过；adversarial 7/7 失败（每个失败对应当前阻断缺陷的一个表现）。

---

## 10. 结论重申

- 有效记录路径的实现质量较高，构建/测试/来源/哈希/事务/命令接线均通过。
- **不能给出 PASS**：损坏的已知记录字段和跨字段不一致没有被严格识别，导致普通填充、force 和天气自动归档更新可以静默覆盖本应阻断的命名空间。该缺陷直接落在 P4.2 QA 合同第 5 条和设计 D4 的安全边界上。
- 本次审查只报告问题，未修改实现。
