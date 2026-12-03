# P4.2 定向返工 1（attempt 2）报告

- 任务：P4.2 每字段来源、所有权与天气归档生命周期
- 基线：`4c3d65a1a239dd6590b0362f87d0a5872463d23f`
- 候选：`7b7117fe8b31b984bc3c0e1db6bb314ba11f2573`
- 分支：`audit/p4-2-r1`
- 工作树：`/tmp/diary-p42-r1`
- 证据目录：`/tmp/diary-p42-r1-evidence`
- 状态：`CANDIDATE_READY`（作者无权宣布最终 PASS，等待独立 QA）

本次只处理独立 QA 的阻断发现 P4.2-QA-B1 及 N1–N4，不扩展 P4.2 范围；未修改
`docs/`、STATE、QUEUE、依赖、锁文件、AQI 算法、请求队列或城市缓存持久格式。

## 1. 阻断发现 P4.2-QA-B1 的修复

根因是 `isFieldProvenance()` 只校验必选字段的存在性，损坏记录会被
`readProvenance()` 归类为 plugin-owned，随后可被普通填充、force 或自动归档
更新静默覆盖。修复内容：

1. **时间戳/日期严格化**（`src/core/provenance.ts`）
   - `normalizeIsoTimestamp()` 只接受合法的 Date（有限时间）或带时区标记的
     ISO 8601 字符串（`Z` 或 `±hh:mm`），并规范化为 UTC ISO；空串、纯空白、
     日期前缀加垃圾、非法时分、无时区字符串一律返回 `null`。
   - `normalizeDateOnly()` 只接受 Date、严格 `YYYY-MM-DD`，或完整合法 ISO
     8601 时间字符串；`2024-01-01Tgarbage`、`2024-02-30` 等返回 `null`。
2. **所有已知可选字段类型校验**
   - `valueSha256`：必须是 64 位小写十六进制，且必须等于 `value` 的
     UTF-8 SHA-256；
   - `template`：字符串；
   - `adoptedAt`、`rollbackSuppressedAt`：合法 UTC ISO 时间戳；
   - `pending`：普通对象，`since`/`lastAttemptAt` 为合法时间戳，
     `reasonKind` 为非空字符串；未知子键保留；
   - `matchedAgainst`：端点枚举、合法时间戳、合法日期、64 位身份摘要、
     字符串值。
3. **source / coverage / standard / stateBasis 按字段类型一致**
   - 天气（`coverage.kind = "weather-daily"`）：端点只能是 `forecast` 或
     `archive`，`dataset = "weather"`，`sampleType = "daily-model"`，
     `standard = null`，`stateBasis = "endpoint+plugin-policy"`；
   - AQI（`coverage.kind = "aqi-daily"`）：端点必须为 `air-quality`，
     `dataset = "cams"`，`sampleType = "instantaneous-model"`，
     `standard` 必须是 `HJ 633-2026` 或 `HJ 633-2012`，
     `stateBasis = "plugin-policy"`；
   - 天气 coverage 必须恰好包含 `weather_code`、`temperature_2m_max`、
     `temperature_2m_min` 三项且 `expectedDays/validDays = 1`；
   - AQI coverage 的计数为非负整数，`perPollutant` 每项的
     `validHours/expectedHours/status` 均校验。
4. **一层 previous 合同**
   - `previous` 必须是结构有效的字段记录，且不得再含 `previous` 或
     `pending`；其余已知字段按同一严格规则校验，但不递归、不做无界展开。
5. **失败即阻断**
   - `readProvenance()` 对上述损坏返回 `invalid`；普通填充与 force 在请求前
     返回整篇 `conflict`，不写地点/天气/AQI/元信息，保留未知键；
   - `autoUpdateWeatherNote()` 同样在请求前返回 `conflict`，不发起请求、
     不改写记录。
6. **采用记录边界**
   - `adopted-match` 缺少 `adoptedAt`/`matchedAgainst` 时仍是结构有效记录，
     但 `provenanceOriginIsTrusted()` 为假；
   - `ownershipOf()` 不再把它报告为 plugin-owned；
   - `planRollback()` 要求当前记录与 `previous` 均为可信来源，避免用缺标记的
     采用记录授权回滚。自动归档路径原本已单独检查可信来源，本次保持并覆盖测试。

## 2. 非阻断发现处理

- **P4.2-QA-N1**：设置页移除可开启的 AQI 自动归档开关，改为禁用状态并明确
  标注“当前版本不可用”；不再存在“能打开但无效”的入口。运行时仍无任何代码
  读取 `autoUpdateAqiArchive`，默认值为 `false`。
- **P4.2-QA-N2**：128 字符上限只施加于新增的 `provenanceKey`；既有
  `dateKey`/`locationKey`/`weatherKey`/`aqiKey` 恢复原有语义（无长度上限），
  避免升级后把旧配置判为无效。
- **P4.2-QA-N3**：见 1.6；`ownershipOf()` 与 `planRollback()` 均拒绝不可信的
  `adopted-match` 记录。
- **P4.2-QA-N4**：自动更新的地点复验改用 `getFieldState` 的分类：文本按
  trim 后文本与 `alias` 比较；空字符串/纯空白按 blank 处理，进入
  `resolvedFrom = "default"` 且默认城市未变的分支；身份摘要复验保持不变。

## 3. 失败复现与回归测试

修复前，用独立 QA 的测试源（仅把绝对路径从 `/tmp/diary-p42-qa` 适配到
`/tmp/diary-p42-r1`，测试逻辑未改；适配后反向替换可逐字节比对，见
`independent/path-adaptation.txt`）重新打包运行：

- `independent/acceptance-before.txt`：13/13 通过；
- `independent/adversarial-before.txt`：7/7 失败，与 QA 报告一致，覆盖
  非时间戳 `fetchedAt`、错误类型 `valueSha256`、损坏的
  `pending/previous/adopted` 标记、不一致的 source/coverage/standard、
  填充/force 静默覆盖、CAMS 来源自动更新、损坏记录自动更新。

新增的永久回归测试（修复前全部失败，修复后全部通过）：

- `test/provenance.test.ts`：时间/日期 garbage；损坏已知字段；source/coverage/
  标准/stateBasis 一致性；一层 previous；不可信 adopted-match 的 ownership
  与回滚授权。
- `test/note-provenance.test.ts`：损坏记录下普通填充与 force 均返回
  `conflict`、`updated` 为空、frontmatter 不变、无新增请求。
- `test/provenance-lifecycle.test.ts`：损坏天气记录阻断自动归档更新且不请求；
  纯空白地点按 blank/默认城市规则处理。
- `test/settings-validation.test.ts`：长度上限只作用于 `provenanceKey`。

## 4. 检查结果

| 命令 | 退出码 | 结果 | 证据 |
|---|---:|---|---|
| `npm ci` | 0 | 依赖安装成功（esbuild postinstall 被环境阻止，构建正常） | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | 262/262 通过 | `tests.txt` |
| 12 个基线测试文件 | 0 | 191/191 通过（190 原有 + 1 新增） | `baseline-12-files.txt` |
| `npm run build` | 0 | typecheck + 生产包成功 | `build.txt` |
| 独立 acceptance | 0 | 13/13 通过 | `independent/acceptance.txt` |
| 独立 adversarial | 0 | 7/7 通过（修复前 0/7） | `independent/adversarial.txt` |
| `sha256sum main.js` | 0 | `7e322b873192d75bb93f2926b27122fcc77f2612090f4e84be4c31c7d69d2304` | `main.js.sha256` |
| bundle `require()` 扫描 | 0 | 仅 `require("obsidian")` | `bundle-requires.txt` |
| `node:crypto`/`crypto` 扫描 | 1（无匹配） | 无 Node crypto 依赖 | `node-crypto-check.txt` |
| 运行时依赖 | 0 | 空 | `runtime-deps.txt` |
| 依赖/锁文件/manifest 差异 | 0 | 空 | `dependency-diff.txt` |
| `git diff --check` | 0 | 无空白错误 | `diff-check.txt` |

## 5. 范围与回滚

- 变更文件：`src/core/noteProcessor.ts`、`src/core/provenance.ts`、
  `src/core/settingsValidation.ts`、`src/settings.ts` 及四个测试文件。
- 未触碰：AQI 算法、请求队列、Phase 5 调度/模板/批量、命令 ID、中文默认属性、
  城市缓存持久格式、`docs/`、STATE、QUEUE、依赖与锁文件。
- 回滚：回退候选提交 `7b7117fe8b31b984bc3c0e1db6bb314ba11f2573` 即可恢复
  到基线 `4c3d65a`；本提交没有持久化迁移或外部副作用。

## 6. 残余风险与未执行项

- 未执行真实 Obsidian 桌面/移动端 UI、真实 Vault、真实 Open-Meteo/地理编码/
  AQI 网络请求，也未验证 Obsidian Sync 的字节级原子性；结论仅基于合成 Vault、
  假时钟与假请求。
- 若旧 `data.json` 已持久化 `autoUpdateAqiArchive: true`，该值仍存在但没有任何
  运行路径读取，且设置页已不可开启；P4.3 的配置迁移应负责清理该遗留值。
- 严格校验会在 `valueSha256` 存在但与 `value` 摘要不符时阻断整篇写入；这是
  按设计把摘要视为已知结构不变量。当前生产路径总会写入匹配摘要。
- 未新增天气 `endpoint` 与 `state` 的强制对应校验，以避免误拒既有合成测试/旧
  快照中的合法记录；自动更新路径仍单独按 `state` 与端点判断。
- P4.3 范围（`settingsSchemaVersion` 迁移、显式旧字段采用/预览/回滚 UI、正式
  文档、AQI 自动归档策略）未在本次实现或声称完成。

## 7. 结论

针对 P4.2-QA-B1 与 N1–N4 的修复已完成并提交为候选。独立 QA 的 7 个对抗探针
现全部通过，原有 190 项基线断言与本轮新增回归测试均通过。作者不宣布最终 PASS，
候选等待上游独立 QA 复核。
