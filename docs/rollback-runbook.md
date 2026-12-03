# 回滚手册（基于当前源码的实际能力）

适用审查提交：`5d459ef31a10af62d3ec6f19d3823dc2911dc17b`（树 `abee9256c8a22b6e9ebc09820b1bba5cac38125d`）。
本手册只描述当前代码真实支持的恢复路径，不假设存在自动“降级/一键回滚”。本次验收的所有操作仅在新建合成 Vault 上执行；本项目自动化任务禁止访问或修改真实用户 Vault。对实际数据的维护不在本次授权范围内。

## 0. 先明确边界（当前实现事实）

| 能力 | 实际情况 |
| --- | --- |
| 设置 schema 迁移 | 加载时将 `settingsSchemaVersion` 从旧值提升到 `1`，保留未知顶层键；更高版本（如 `2`）会被拒绝保存/写入，不降级。 |
| 城市缓存迁移 | 一次性把旧 `savedLocations` 迁移到 `cityRecords` + `cityAliases`，迁移前快照保存在 `cityCacheBackup`；代码存在 `rollbackCityCacheMigration()` 方法，但**没有命令/设置页入口**。 |
| 笔记批量迁移 | **没有**。迁移只改 `data.json`，不扫描或重写旧笔记。 |
| 字段来源回滚 | 支持单篇、单字段、仅一层 `previous`；仅当当前值与插件写入值仍完全一致、命名空间未变化、日期/地点/模板身份匹配时才恢复；回滚后写入 `rollbackSuppressedAt` 阻止下一次自动更新。 |
| 普通强制刷新 | 不保存历史值，因此**不能**通过来源回滚恢复被普通刷新覆盖的旧值。 |
| 取消/卸载 | 只停止后续逻辑与写入；**已提交的 `processFrontMatter` 写入不撤销**。 |
| 插件版本降级 | 代码未实现自动降级；仓库不跟踪 `main.js`。必须自行保留旧版插件文件。 |
| 匿名遥测/外部备份 | 无。插件不提供云端备份。 |

## 1. 升级前备份（必须）

1. 完全退出 Obsidian（避免写入中途复制）。
2. 备份插件配置：复制
   `<vault>/.obsidian/plugins/diary-weather-china-aqi/data.json`
   到 Vault 之外的独立目录，例如 `backup/data.json.<日期>`。
3. 备份当前插件文件：`main.js`、`manifest.json`、`styles.css`（旧版本要用于降级）。
4. 备份将被测试/更新的合成笔记（仅 Frontmatter 会变，但保留完整文件最稳妥）。
5. 记录备份文件的 SHA-256 与 `manifest.json` 版本；后续恢复后复核。

**备份范围**：`data.json`（含城市缓存与 `cityCacheBackup`）、插件三文件、目标笔记。无需复制整个 Vault，也无需读取或上传笔记正文到外部服务。

## 2. 回滚插件版本（桌面端）

1. 停用插件并退出 Obsidian。
2. 用备份的旧版 `main.js`、`manifest.json`、`styles.css` 覆盖当前插件目录中的同名文件；**保留 `data.json` 不动**。
3. 重启 Obsidian，启用插件。
4. 验证：设置页可打开、笔记可读取、无迁移报错。
5. 若旧版不识别新配置：见第 5 节“降级兼容性损失”。不要为了“让旧版启动”而删除 `data.json`，否则会丢失城市缓存与迁移备份。

> 移动端同样可以替换三文件，但需通过可访问 Vault 文件系统的方式；若无法保留旧文件，则无法执行版本回滚。本手册不提供移动端文件操作步骤。

## 3. 回滚配置迁移（城市缓存 / schema 版本）

### 3.1 首选：恢复整个 `data.json` 备份

1. 退出 Obsidian。
2. 用升级前备份覆盖 `<vault>/.obsidian/plugins/diary-weather-china-aqi/data.json`。
3. 重启 Obsidian。旧配置会再次按当前插件逻辑迁移；**笔记不会被重写**。
4. 验证 `savedLocations`、`cityRecords`、`cityAliases`、`defaultCity` 与备份一致（或符合重新迁移结果）。

### 3.2 仅恢复城市缓存字段（手工编辑 `data.json`）

若只想撤销城市缓存迁移而保留其它设置：

1. 退出 Obsidian，备份当前 `data.json`。
2. 打开 `data.json`，将其中的以下字段替换为 `cityCacheBackup` 中的对应内容：
   - `savedLocations` ← `cityCacheBackup.savedLocations`
   - `cityRecords` ← `cityCacheBackup.cityRecords`
   - `cityAliases` ← `cityCacheBackup.cityAliases`
   - `cityCacheVersion` ← `cityCacheBackup.cityCacheVersion`
   - `cityCacheBackup` ← `null`
3. 保存为合法 JSON；重启 Obsidian。
4. 由于 `cityCacheVersion` 回到旧值，插件会在下次加载时**再次迁移**并重新生成备份。这是预期行为；若希望保持回滚状态，当前版本没有“永久抑制”设置（代码中的抑制仅限当前会话，重载后失效）。

> 代码中的 `rollbackCityCacheMigration()` 会串行写回备份并抑制本会话的自动迁移，但它是插件内部方法，**没有 UI 命令**；普通用户请使用上述手工恢复。不要在移动端尝试开发者控制台。

### 3.3 迁移失败时

若加载时 `saveData` 失败，插件保留内存中的原配置并在设置页报告“设置迁移失败”，同时拒绝天气/AQI 写入；磁盘未被覆盖。处理顺序：

1. 修复磁盘/权限/同步冲突；
2. 退出并重启 Obsidian，让迁移重试；
3. 若仍失败，恢复 `data.json` 备份；
4. 确认设置页无错误后再执行填充。

## 4. 回滚笔记字段与来源记录（有条件）

### 4.1 适用条件

仅当同时满足以下条件时，回滚才会真正写入：

- 来源命名空间属于本插件（`writer: "diary-weather-china-aqi"`），schema 为 `1`，结构有效；
- 当前字段值仍**精确等于**插件记录的值（含首尾空白；SHA-256 校验匹配）；
- 记录存在一层 `previous`（通常由“归档天气自动更新”产生；普通强制刷新没有）；
- 当前笔记日期、地点、模板与记录身份一致，城市缓存身份摘要匹配；
- 命名空间与插件设置在预览后未变化。

任何一条不满足都会返回 `skipped`/`conflict`，**不会覆盖用户编辑**。

### 4.2 操作步骤

1. 打开目标笔记（先备份该文件）。
2. 执行命令「回滚当前笔记的来源记录（预览后确认）」。
3. 在预览中确认字段、当前值、将恢复的旧值、日期与地点；取消则零写入。
4. 确认后写入：字段值恢复为 `previous.value`，来源记录替换为旧记录并写入 `rollbackSuppressedAt`。
5. 验证：字段值等于旧值；`diary_weather_meta.weather.previous` 不再存在；后续「更新归档天气来源」应返回“回滚后已抑制自动更新”。

### 4.3 不适用时

- 用户已在升级后手改字段 → 回滚拒绝；**必须人工决定保留哪个值**，不要强行编辑来源记录绕过校验。
- 只有普通强制刷新覆盖、没有 `previous` → 无自动恢复；从备份/版本历史人工恢复。
- 多字段需分别选择；回滚天气不会回滚 AQI。

### 4.4 移除来源记录（不恢复值）

执行「移除当前笔记的来源记录（预览后确认）」只会删除当前值仍匹配的字段来源，**不修改天气/AQI 值**，保留其它字段记录与未知键。

## 5. 降级兼容性损失（如实说明）

- 当前版本遇到**更高**的 `settingsSchemaVersion` 或来源 `schemaVersion` 会拒绝写入（保护数据），而不是降级转换。
- 旧版插件可能不认识来源命名空间与 `cityRecords`/`cityAliases`；它可能忽略这些键，也可能在自身逻辑下覆盖字段。**本仓库未包含旧版实现，无法验证旧版的真实行为**，因此不提供“旧版安全打开新数据”的保证。
- 旧版插件不会理解 `rollbackSuppressedAt`、`previous`、`pending` 等语义；降级后这些记录只是普通 Frontmatter 数据。
- 城市缓存回滚是会话级抑制：重载后旧缓存数据可能再次迁移。
- 没有任何“自动撤销已完成写入”的能力；取消/卸载不会回滚已提交字段。

## 6. 恢复后的验证清单

1. `data.json` 为合法 JSON，`settingsSchemaVersion`/`cityCacheVersion` 符合预期；
2. 设置页无配置错误；无迁移失败提示；
3. 目标笔记 Frontmatter：用户字段未被覆盖，正文逐字未变；
4. 如执行来源回滚：当前值 = 旧记录值，且 `rollbackSuppressedAt` 存在；
5. 如需继续使用：先普通填充测试一篇合成笔记，确认无异常后再处理其它笔记；
6. 保留备份直至确认稳定。

## 7. 已知限制与残余风险

- `processFrontMatter` 可能重排 YAML 格式；本手册不声称字节级不变，只保证插件逻辑不修改正文与非目标键。
- 预检查与事务回调之间仍存在极小的重命名/替换竞态；插件以 `TFile` 对象身份与回调内复验降低风险，但不能证明内核级原子性。
- 底层 `requestUrl` 不支持中止；取消后已派发请求仍会自然结束。
- 城市缓存回滚无 UI；手工编辑 `data.json` 属于高级操作，错误编辑可能导致配置无效（插件将拒绝写入，而不是静默修复）。
