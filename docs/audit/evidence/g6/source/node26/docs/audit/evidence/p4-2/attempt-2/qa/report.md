# P4.2 / attempt 2 / 独立 QA + Reviewer 复核报告

- **结论：PASS**
- **复核 SHA：** `7b7117fe8b31b984bc3c0e1db6bb314ba11f2573`
- **任务基线：** `7720b60350d37ffc9618790e630b3151fe87fb03`
- **返工范围：** `4c3d65a1a239dd6590b0362f87d0a5872463d23f..7b7117f`
- **工作区：** `/tmp/diary-p42-qa2`（detached HEAD，clean）
- **角色：** 独立 QA + Reviewer，未参与实现；只读 tracked 内容，未修改源码/测试/状态/提交，未 merge/push/release，未触碰真实 Vault 或实时 API。

---

## 1. 判定摘要

上一轮唯一阻断 **P4.2-QA-B1**（已知字段校验不足，受损记录被当作插件所有并静默覆盖）已解决：
本次候选对每个字段的已知可选键做了类型/格式校验，约束了 source/coverage/standard/stateBasis 与字段类型的一致性，并按一层 previous 合同校验；受损命名空间在普通填充、force 与自动归档更新三条路径上都以 conflict/skip 阻断，零写入，且尽量零外部请求。

四个 minor finding **N1–N4** 均已解决并有独立反例验证：

| ID | 上一轮问题 | 本轮独立验证 | 结论 |
|---|---|---|---|
| B1 | 受损 known fields 被认领并覆盖 | 原 7 项 adversarial 在 pre-fix `4c3d65a` 为 0/7，在当前候选为 7/7；新增 18 项独立反例全部通过 | RESOLVED |
| N1 | AQI 自动更新开关可开启但无效 | 设置页开关 disabled 且标注不可用；生产代码无读取；独立测试在开关为 true 时确认零请求、元信息不变 | RESOLVED |
| N2 | 128 字符上限误伤旧字段名 | 150 字符的 date/location/weather/aqiKey 均通过；仅 provenanceKey 超 128 被拒 | RESOLVED |
| N3 | 缺 adopted 标记的 adopted-match 被 ownershipOf 当作 plugin | 结构有效但 untrusted；ownership=user、rollback=null、auto-update skipped 且零请求 | RESOLVED |
| N4 | 空/纯空白地点未按空白语义处理 | 纯空白地点在 defaultCity 未变时正常归档更新；defaultCity 变化时跳过且零请求 | RESOLVED |

未发现新的阻断问题。存在一个**非阻断**的语义连贯性残留（state↔endpoint、matchedAgainst↔record 未交叉校验），详见第 7 节；它不重现 B1 的静默覆盖影响。

---

## 2. 变更范围与仓库状态

`git diff 7720b60..7b7117f` 共 15 个路径，全部在合同允许范围内：

- 源码：`src/api/openMeteo.ts`、`src/core/cityCache.ts`、`src/core/noteProcessor.ts`、`src/core/provenance.ts`（新）、`src/core/provenanceHash.ts`（新）、`src/core/settingsValidation.ts`、`src/main.ts`、`src/settings.ts`、`src/types.ts`
- 测试：`test/main-provenance.test.ts`、`test/note-provenance.test.ts`、`test/provenance-lifecycle.test.ts`、`test/provenance.test.ts`、`test/settings-validation.test.ts`、`test/stubs/obsidian.ts`

未修改：`src/core/aqi.ts`、`src/api/requestQueue.ts`、`package.json`、`package-lock.json`、`manifest.json`、`versions.json`、TASKS/STATE/QUEUE/orchestration、docs。无新增运行时依赖，bundle 仅 `require("obsidian")`。

返工提交 `7b7117f` 仅改：

- `src/core/noteProcessor.ts`（9 行，N4 地点空白语义）
- `src/core/provenance.ts`（严格校验、trusted-origin 授权）
- `src/core/settingsValidation.ts`（N2 长度上限仅 provenanceKey）
- `src/settings.ts`（N1 AQI 开关禁用）
- 四个测试文件（新增回归）

工作区在构建后仍为 clean（`main.js`、`.test-dist` 为 gitignored 构建产物）。

---

## 3. 构建/测试/静态检查

| 命令 | 退出码 | 结果 | 证据 |
|---|---|---|---|
| `npm ci` | 0 | 19 包安装成功，0 vulnerabilities；esbuild postinstall 被环境阻止但构建可用 | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | **262/262 pass**，0 fail/skip | `tests.txt` |
| 12 个基线测试文件 | 0 | **191/191 pass**（190 项旧断言完整保留 + 1 项新增 settings-validation 断言） | `baseline-12-files.txt` |
| `npm run build` | 0 | PASS | `build.txt` |
| `sha256sum main.js` | 0 | `7e322b873192d75bb93f2926b27122fcc77f2612090f4e84be4c31c7d69d2304` | `main.js.sha256` |
| bundle require 扫描 | 0 | 仅 `require("obsidian")` | `bundle-requires.txt` |
| Node crypto 扫描 | 1（无匹配） | 无 `node:crypto`/`crypto` 导入 | `node-crypto-check.txt` |
| `npm ls --omit=dev` | 0 | 运行时依赖为空 | `runtime-deps.txt` |
| `git diff --check` | 0 | 无空白错误 | `diff-check.txt` |

190 项旧测试保留的具体依据：12 个基线文件中 11 个与 base 字节一致；`test/settings-validation.test.ts` 仅在文件末尾追加了一个测试，原断言未改动、未删除。262 = 191 基线 + 71 个新 provenance 测试，与返工合同预期一致。

---

## 4. 独立测试（非作者测试）

所有独立测试位于 `/tmp/diary-p42-qa2-evidence/independent/`，只复用合成 harness（FakeClock/TestRequests/SyntheticVault/fixtures），不 import 作者测试文件；仅把绝对 worktree 路径从 `/tmp/diary-p42-qa/` 改为本工作区。

### 4.1 上一轮 13 项 acceptance：13/13 PASS

覆盖：SHA-256 向量与无 WebCrypto 后备、enabled fill 的精确值与真实 route、T-5/T-6 地点日界、AQI 标准/状态、legacy 不认领、归档成功的一层 previous、碰撞/损坏整篇阻断、未知/危险键保留、hash 窗口内 namespace 原地 nested mutation、设置版本变化、同名城市缓存身份变化、失败 pending 与 metadata-only 报告、AQI 自动更新惰性。

### 4.2 上一轮 7 项 adversarial：pre-fix 0/7，当前 7/7

同一组测试对 pre-fix `4c3d65a`（`/tmp/diary-p42-worker`）运行：

```
ℹ tests 7
ℹ pass 0
ℹ fail 7
```

失败原因正是 `readProvenance` 把 `fetchedAt="not-a-timestamp"`、`valueSha256=123`、畸形 pending/previous/adopted markers、CAMS/coverage 不一致记录判为 `plugin`。对当前候选重跑：

```
ℹ tests 7
ℹ pass 7
ℹ fail 0
```

这独立证明返工是因果关系，而非作者测试的自我实现。

### 4.3 新增 18 项 reviewer 反例：18/18 PASS

重点覆盖（均在作者测试覆盖之外或独立重建）：

- **有效记录不被误拒**：真实 fill 记录经 `yaml.stringify/parse` 整篇往返后仍为 plugin 且 ownership=plugin；往返后的笔记仍能执行归档自动更新。
- **可选字段缺失**：删除 `valueSha256`、`template`、`pending`、`previous`、`adoptedAt`、`matchedAgainst`、`admin1`、`country` 后仍结构有效、可拥有、可更新（无 hash 时退回精确值比较）。
- **YAML Date/UTC offset**：`date`/`fetchedAt`/`pending.since`/`previous.fetchedAt` 为 Date 对象，或 `+08:00`、带毫秒的 ISO 字符串，均有效。
- **一层 previous / pending**：真实归档更新产生的 previous 结构有效；previous 内再带 previous/pending 被拒；顶层 previous+pending 并存有效。
- **超出作者的 malformed known fields**：AQI stateBasis/source endpoint/dataset/sampleType/standard/coverage/perPollutant 类型与枚举；weather location providerId/resolvedFrom/identity、coverage expectedDays/fields、source sampleType/measurement、valueSha256 不一致、template 类型、pending reasonKind/since/lastAttemptAt、matchedAgainst endpoint、date 日历非法、state/stateBasis 未知、namespace writerVersion 类型、weather 空对象/数组——全部判 invalid。
- **损坏可选字段的集成影响**：把真实记录 `pending` 改成字符串后，普通 fill 与 force 均 conflict，frontmatter 完全不变，且零请求。
- **adopted 标记不授权**：无 markers 的 adopted-match 结构有效但 untrusted，ownership=user、rollback=null、auto-update skipped、零请求、元信息不变；有完整 markers 的 adopted 仍可 trusted。
- **N2**：150 字符旧字段名通过；128 字符 provenanceKey 通过；更长 provenanceKey 与重复键被拒。
- **N4**：defaultCity=上海、地点空白填充后，把地点改为 `"   "` 且 defaultCity 不变时归档更新成功；defaultCity 改为北京时 skip 且零请求。
- **矩阵补充**：provenance 关闭时保持基线形态且不触碰已有 namespace（A1/D9）；自定义 weatherKey/aqiKey/模板写入正确的 fieldKey/templateSha256（A3）；AQI 开关关闭时零请求（C2）；用户改天气值或地点变化时零请求 skip（C5/C6）；部分 AQI（O3 缺失但 PM2.5 IAQI>100）仍生成有效 coverage 记录。

### 4.4 SHA-256 fuzz

对 113 个输入（空串、NIST `abc`、中文、emoji、55/56/57/63/64/65/119/120 字节分块边界、100k 长串、随机 Unicode）逐项比较 `sha256HexPure`、`sha256Hex` 与 `node:crypto`：全部一致。无新增依赖。

---

## 5. B1 逐项复核

| B1 root cause | 当前实现 | 独立验证 |
|---|---|---|
| `fetchedAt` 接受任意非空字符串 | 严格 ISO 8601（必须带 `Z`/offset），解析失败返回 null；`date` 额外校验日历合法性（拒绝 `2024-02-30`、`2024-01-01Tgarbage`） | 7/7 adversarial + 18/18 新测试 |
| `valueSha256/template/adoptedAt/matchedAgainst/pending/previous/rollbackSuppressedAt` 未做类型校验 | 全部按类型/结构校验；`valueSha256` 还要求与 `value` 的 SHA-256 一致；`pending` 要求合法 since/lastAttemptAt 与非空 reasonKind；`matchedAgainst` 逐字段校验 | 同上 |
| source/coverage 无 endpoint/dataset/sampleType 与天气/AQI 一致性 | weather-daily 强制 endpoint∈{forecast,archive}、dataset=weather、sampleType=daily-model、standard=null、stateBasis=endpoint+plugin-policy；aqi-daily 强制 air-quality/cams/instantaneous-model、standard∈{HJ 633-2026, HJ 633-2012}、stateBasis=plugin-policy | 独立测试覆盖两个方向的错配 |
| standard/stateBasis 未按字段类型约束 | 同上 | 独立测试 |
| previous 无一层约束 | previous 必须为对象、不得含 previous/pending，并递归按同一已知字段规则校验（`allowNestedHistory=false`，非无界递归） | 真实 previous 有效；嵌套 previous/pending、坏 valueSha256、坏时间戳均无效 |

安全语义复验：

- 受损记录 → `readProvenance` invalid → `fillNote` 在解析城市/请求前返回整篇 conflict，`updated=[]`，frontmatter 逐字节不变，天气/AQI 与地点均不写。
- `force=true` 同样 conflict，不会“修复”或覆盖。
- `autoUpdateWeatherNote` 对 damaged record 在 `readProvenance`/`isFieldProvenance` 阶段 skip/conflict，零请求、零写入。
- 未知键与危险键在合并时通过 `Object.defineProperty` 保留，未观察到原型污染。
- 未发现明文坐标或 identity 原串写入笔记/Notice/日志。

---

## 6. N1–N4 逐项复核

### N1 — AQI 自动更新开关

- `src/settings.ts`：AQI 开关 `setDisabled(true)`，toggle 自身 `setValue(false).setDisabled(true)`，文案标注“当前版本不可用”。
- `grep autoUpdateAqiArchive src/`：生产代码只在 settings 默认值/持久化与 settingsValidation 中出现，无执行路径读取。
- 独立 acceptance 在 `provenanceEnabled=true, autoUpdateAqiArchive=true` 下确认：零请求、AQI 值/记录不变。
- 未在真实 Obsidian 渲染设置页；结论基于源码 + Obsidian 类型 typecheck，不作为 UI 实测声明。

### N2 — 128 字符上限

- `validatePropertyKey` 新增可选 `maxLength`；仅 `provenanceKey` 传 128，其余旧字段不传。
- 独立测试：150 字符 date/location/weather/aqiKey 全部通过；128 字符 provenanceKey 通过；129+ 被拒；与 `日期` 重复被拒。

### N3 — adopted-match 缺 markers

- `isFieldProvenance` 仍认为结构有效（`adoptedAt/matchedAgainst` 可选）。
- `provenanceOriginIsTrusted` 要求 adopted-match 同时有合法 adoptedAt 与 matchedAgainst；`ownershipOf` 与 `planRollback` 新增 trusted 检查。
- 独立集成测试：缺 markers 的 adopted record 在当前值与记录匹配、日期到期、开关开启时仍 skipped，零请求、元信息逐字节不变。
- 有 markers 的 adopted record 仍返回 plugin ownership（符合设计：采用命令本身即授权）。

### N4 — 空/纯空白地点

- `autoUpdateWeatherNote` 改用 `locationField.kind === "text"` 判断；空白分支继续要求 `resolvedFrom === "default"` 且当前 `defaultCity.trim() === alias`。
- 纯空白地点 + defaultCity 不变 → 正常归档更新（状态变 historical-model，地点文本保留 `"   "`）。
- 纯空白地点 + defaultCity 改变 → skip，零请求，记录保持 provisional。
- 地点为 `北京` → skip，零请求，不触发地理编码。

---

## 7. 非阻断发现（仅报告，未修复）

### P4.2-QA2-NB1（minor，既有校验器的语义连贯性残留）

**现象**：严格校验覆盖了字段类型/枚举，但没有交叉校验以下语义关系：

1. 天气 `source.endpoint` 与 `state`：把真实 fill 记录的 endpoint 改成 `archive` 而 state 保持 `provisional`（或 endpoint=`forecast`、state=`historical-model`），`isFieldProvenance=true`、`readProvenance=plugin`、`ownershipOf=plugin`。
2. `adopted-match` 的 `matchedAgainst.value/date/identity` 与记录自身不一致时仍被 trusted；`provenanceOrigin="observed"` 同时携带 adoptedAt/matchedAgainst 也被接受。

**影响评估**：不重现 B1 的静默覆盖。自动归档更新要求 `source.endpoint==="forecast"` 且 state 为 forecast/provisional，上述两种不一致组合都会在请求前 skip；普通 fill 只写空白字段；force 是用户显式动作。信任边界仍是 writer/schema 的插件命名空间，采用流程属于 P4.3。因此这是数据完整性加固项，不是所有权提升或自动覆盖缺陷。

**条款**：设计 4.3.1（state 由实际 route 推导）与 attempt-2 合同“known enum/coherence constraints”；未出现在原 B1 的 root-cause 清单中，故不阻断本次返工。

**证据**：`independent/semantic-coherence-probe.txt`。

**建议**：后续校验器/P4.3 可增加 endpoint↔state 与 matchedAgainst↔record 一致性检查，并拒绝 observed 记录携带 adoption markers。

### 其他观察（不构成缺陷）

- `readProvenance` 对“缺失”与“空字符串”命名空间的 canonical 表示不同，请求期间把缺失改成空白字符串会产生 conflict。该行为偏保守，不会造成错误写入。
- `isLocation` 的 providerId 未强制 >=0；`isCoverage` 未强制 AQI expectedHours=24 或 O3 窗口关系。均为描述性元数据，生产路径不会产生，且不影响所有权/覆盖安全。

---

## 8. 设计矩阵逐项核对（P4.2 范围）

| 矩阵 | 结论 | 主要依据 |
|---|---|---|
| A1–A7 | PASS | A1/A3 独立探针；A2/A5/A6/A7 原 acceptance + 独立 YAML/Date/SHA 测试；A4 作者测试；源码确认模板渲染未改 |
| B1–B10 | PASS（合成） | 原 acceptance 的实际 route/边界；作者 B6–B8；独立默认城市固定/空白地点；源码确认 route 来自实际请求、设备时区不参与地点日界 |
| C1–C12 | PASS | 作者 lifecycle 测试；独立 C2/C5/C6；原 acceptance 的归档成功/失败/previous/pending；源码确认 AQI 自动更新不存在 |
| D1–D9 | PASS（阻断范围） | 原 adversarial + 独立 malformed known fields；D5/D6/D7/D8/D9 作者测试 + 独立未知键/disabled 探针；残留语义连贯性见 NB1 |
| F1/F2/F6/F7 | PASS（合成） | 原 acceptance 的 in-place nested mutation/设置版本；作者 F2；190 基线保留 + typecheck/build；全部离线合成 |

未实现、明确属于 P4.3 的内容（未冒充完成）：

- `settingsSchemaVersion` 迁移与串行队列/持久基线重放
- 显式逐文件旧字段采用/预览及 adopted-match 写入命令
- 移除 provenance、回滚命令/UI
- CAMS 估算、非官方 AQI、默认关闭的正式用户文档
- AQI 自动归档策略与真实 API 可用性验证（当前禁用/不可用）

`previous` 数据、`planRollback` 纯函数与 `rollbackSuppressedAt` 类型/校验已按合同预留，不构成 P4.3 UI/命令已完成。

---

## 9. 未执行与证据边界

- 未执行真实 Obsidian 桌面/移动端 UI/属性面板；未打开真实 Vault。
- 未发送真实 Open-Meteo forecast/archive/AQI/geocoding 请求；所有请求均为合成 stub。
- 未验证 Obsidian Sync 冲突行为或 `processFrontMatter` 字节级原子性。
- 未验证 AQI 归档数据真实可用时间/最终性。
- 未执行 `npm audit` 或平台发布检查（不属于 P4.2）。
- 本报告不声称移动端兼容或真实网络结果。

---

## 10. 证据清单

根目录 `/tmp/diary-p42-qa2-evidence/`：

- `verdict.json`、`report.md`
- `repo-state.txt`、`diff-scope.txt`、`diff-name-status.txt`、`rework-name-status.txt`、`forbidden-paths.txt`、`diff-check.txt`、`dependency-diff.txt`
- `npm-ci.txt`、`typecheck.txt`、`tests.txt`、`baseline-12-files.txt`、`build.txt`、`main.js.sha256`、`bundle-requires.txt`、`node-crypto-check.txt`、`runtime-deps.txt`
- `independent/`：`acceptance.test.ts` + `acceptance.txt`、`adversarial.test.ts` + `adversarial.txt`、`adversarial-prefix.test.ts` + `adversarial-prefix.txt`、`rework-verification.test.ts` + `rework-verification.txt`、`semantic-coherence-probe.test.ts` + `.txt`、`producer-mismatch-probe.test.ts` + `.txt`、构建日志与 `dist/`
