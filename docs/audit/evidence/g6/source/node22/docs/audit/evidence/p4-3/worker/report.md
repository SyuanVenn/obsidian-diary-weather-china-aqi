# P4.3 / attempt 1 / Worker 报告

- task_id: P4.3
- attempt: 1
- role: Worker（实现者，无最终验收权）
- repository: `/tmp/diary-p43-worker`
- branch: `audit/p4-3`
- base_sha: `05f8f96e6d8e0c4b5c64e7dd876e8e35b957980a`
- candidate_sha: `ef02bb4918caf546e4ea978ad3fd127475f2e3f3`
- status: **CANDIDATE_READY**（不是最终 PASS）
- prerequisite: P4.2 reviewed candidate `7b7117fe8b31b984bc3c0e1db6bb314ba11f2573` 已独立 PASS 并集成；REPAIR-004 保护保留。

## 1. 变更摘要

| 范围 | 实现 |
|---|---|
| P4.3-1 设置迁移 | 新增 `settingsSchemaVersion`（默认 0，当前 1），与 `cityCacheVersion` 独立；`planSettingsMigration` 纯函数、幂等；加载时城市缓存与设置 schema 迁移共享同一快照、同一次 `saveData`；失败保留磁盘原内容。 |
| P4.3-2 串行写入协议 | 重写 `main.ts` 设置写入：`lastCommittedSettings` 持久基线、live 草稿、不可变显式意图、`seq`、同步预留 `barrierEpochIssued`/`committedBarrierEpoch`、投影 pending intent、精确 ownedKeys、FIFO 按基线重放；显式设置/城市选择不因世代旧被丢弃；仅纯过期自动缓存可跳过；失败只恢复事务拥有的系统键且不递归补偿。 |
| P4.3-3 旧字段采用 | 新增 `provenanceActions.ts` 的单文件预览/确认；仅同日期、缓存地点、非空 TEXT、渲染值逐字节相等时写 `adopted-match`（`adoptedAt` + `matchedAgainst`）；取消零写入；确认重新校验文件/设置/日期/地点/值/命名空间/模板；不修改用户字段。 |
| P4.3-4 回滚/移除 | 单笔记预览+确认，复用文件对象锁；回滚仅当前值/哈希匹配、命名空间未变、一层 `previous` 有效时恢复旧值并写 `rollbackSuppressedAt`；移除只删匹配记录，不改字段值、不删其它记录/未知键。 |
| P4.3-5 命名空间迁移 | `migrateProvenanceNamespace` 纯函数：当前 schema1 无操作；更高/外来/损坏/未知旧版本拒绝；未知键保留；不迁移裸旧字段。`writeMigrationTransaction` 提供合成失败验证。 |
| P4.3-NB1 | 严格校验新增天气 `endpoint ↔ state` 一致性、`observed` 禁止采用标记、`adopted-match` 的 `matchedAgainst` 值/日期/身份/端点/抓取时间必须与记录一致；生产记录与 adopted→archive 过渡均有回归。 |
| 文档 | 新增 `docs/provenance.md`；README/PRD 仅补充生命周期、来源、默认值与兼容边界。 |

## 2. 变更路径（均在合同允许范围）

```
PRD.md
README.md
docs/provenance.md                                   (new)
src/core/provenance.ts
src/core/provenanceActions.ts                        (new)
src/core/settingsMigration.ts                        (new)
src/core/settingsValidation.ts
src/main.ts
src/settings.ts
src/ui/provenancePreviewModal.ts                     (new)
test/provenance.test.ts
test/provenance-actions.test.ts                      (new)
test/provenance-migration.test.ts                    (new)
test/settings-migration.test.ts                      (new)
```

未修改：AQI 算法、fetch/日期能力/重试/缓存语义、Phase 5、原审计任务/设计/状态/队列/报告、`package.json`/lockfile/manifest/versions、其它用户文件。无新增运行时依赖。

## 3. 验收矩阵映射

| ID | 证据 |
|---|---|
| A1–A7（P4.2 保留） | 原有 `note-provenance`/`provenance` 测试保持通过；无断言放宽。 |
| E1 当前 schema1 | `provenance-migration.test.ts`：current schema 纯无操作、幂等、未知键保留。 |
| E2 writer 本插件但版本缺失/0 | `provenance-migration.test.ts` 拒绝；既有 `readProvenance` invalid 路径。 |
| E3 迁移事务抛错 | `provenance-migration.test.ts`：合成 `processFrontMatter` 抛错，原命名空间不变。 |
| E4 未知键 | `provenance-migration`/`provenance-actions`：顶层、记录子键、`previous` 内未知键保留。 |
| E5 裸旧字段 | `migrateNoteProvenance` 对无命名空间笔记返回 absent，零 `processFrontMatter`；无批量采用。 |
| E6 值不匹配 | `provenance-actions.test.ts`：不可勾选/确认跳过，零写入。 |
| E7 值匹配确认 | `provenance-actions.test.ts`：只写 adopted-match，字段/地点/日期不变。 |
| E8 data.json 未知键 + 幂等 | `settings-migration.test.ts`：一次迁移写入、重载零写入、未知/危险键保留。 |
| E9 设置迁移失败 | `settings-migration.test.ts`：失败保留原磁盘、内存系统字段恢复、重试成功。 |
| E10 原始来源未知 | 采用结果 Notice 断言 + `docs/provenance.md` 明确声明。 |
| E11 adopted→archive | `provenance-actions.test.ts`：新 observed 记录无 adoptedAt/matchedAgainst，`previous` 保留采用事实。 |
| F3 回滚恢复 | `provenance-actions.test.ts`：真实归档更新后回滚恢复旧值，清除 previous/pending，抑制后续自动更新。 |
| F4 用户改值拒绝回滚 | 同上：预览后改值 → conflict，零写入。 |
| F5 移除记录 | 同上：只删选中记录，字段值/其它记录/未知键保留。 |
| F8–F11 屏障/冲突 | `settings-migration.test.ts`：pending 回滚+后续保存/城市选择、失败冲突不提前发布、rollback 不被旧快照覆盖（既有 REPAIR-004 测试同时通过）。 |
| F12–F14 显式意图/失败恢复 | `settings-migration.test.ts`：屏障 pending 的显式设置与城市选择重放；同键改回已提交值仍是显式意图；失败期间新编辑保留并随重试落盘。 |
| 上游静态风险提示 | 先建立失败回归 `shared-refs-before2.txt`（城市地点对象被调用方改写、未知对象键与 live 共享）；随后改为按值深拷贝 + 同步入口冻结嵌套地点；修复后通过。未知键边界见 `docs/provenance.md` §8。 |

## 4. 验证命令与结果

| 命令 | 退出码 | 结果 | 证据 |
|---|---|---|---|
| `npm ci` | 0 | 安装成功（esbuild postinstall 被环境阻止，但构建可用） | `npm-ci.txt` |
| `npm run typecheck` | 0 | PASS | `typecheck.txt` |
| `npm test` | 0 | 305 tests / 305 pass / 0 fail / 0 skipped | `tests.txt` |
| `npm run build` | 0 | typecheck + production bundle | `build.txt` |
| 基线（base_sha 独立 worktree）`npm test` | 0 | 262 tests / 262 pass | `tests-before.txt`、`tests-before-npm-ci.txt` |
| `sha256sum main.js` | 0 | `073cf827ea3428d72f40f4b4d66bad9748264a4e12b4f8a0ed8b56efece9e5ad` | `main.js.sha256` |
| bundle require 扫描 | 0 | 仅 `require("obsidian")` | `bundle-requires.txt` |
| Node crypto 扫描 | 1（无匹配） | 无 `node:crypto`/`crypto` 运行时导入 | `node-crypto-check.txt` |
| `npm ls --omit=dev --depth=0` | 0 | 运行时依赖为空 | `runtime-deps.txt` |
| `git diff --check` | 0 | 无空白错误 | `diff-check.txt` |

### 独立 P4.2 证据复跑

- 独立验收 + 对抗套件（来自 P4.2 attempt-2 QA，路径适配到本候选，未导入作者测试文件）：**20/20 pass**（`p42-independent-acceptance-adversarial.txt`）。
- 独立 rework-verification：**17/18 pass**。唯一失败项是 reviewer 在 NB1 前编写的 fixture：它把 `matchedAgainst.identity` 硬编码为 `a…a`，却期望记录被信任；这正是 NB1 要求关闭的跨字段不一致。未削弱生产校验，也未修改原证据。将该副本的 fixture 改为使用记录自身 `location.identity` 后 **18/18 pass**（`p42-independent-nb1-corrected.txt`），说明失败来自过期 fixture，而非行为回归。

## 5. 关键边界与残余风险

1. **D9 会话级城市缓存回滚**：保留既有行为。单会话内回滚后旧快照不能覆盖回滚；重载后若磁盘仍为 v0 且旧缓存存在，延迟迁移可能再次运行；回滚后选择城市可能写出 `cityCacheVersion=1` 且 `cityCacheBackup=null`。新增测试显式断言该边界，未引入持久抑制标记。
2. **未知顶层配置键**：按值从已提交基线保留，不作为普通设置的“用户可编辑意图”；直接修改 live 未知键不会持久化，也不会被旧副本覆盖。删除已知设置键被校验拒绝。已写入文档与回归。
3. **AQI 自动归档更新**：仍不可用；未验证 CAMS 归档可用时间。
4. **同步/原子性**：只保证已知快照不匹配时不盲写；不声称 Obsidian Sync 或 `processFrontMatter` 字节级/强事务保证。
5. **平台/网络**：未在真实桌面端、移动端、真实 Vault、实时 Open-Meteo 或 Sync 上执行任何验证。
6. `migrateNoteProvenance` 当前 schema 为无操作；不提供命令入口。事务失败路径通过 `writeMigrationTransaction` 合成验证。

## 6. 回滚说明

- 代码回滚：`git revert ef02bb4918caf546e4ea978ad3fd127475f2e3f3`。
- 设置：`settingsSchemaVersion` 为独立新增键；旧版插件读取时会作为未知键保留，不改变既有设置。
- 笔记：P4.3 不自动迁移任何笔记；已写来源属性不会被加载/禁用删除；回滚/移除命令均为显式单文件操作。
- 城市缓存：迁移失败保持原 `data.json`；会话级回滚边界见上。

## 7. 待人工/上游门禁

- 独立 Reviewer/QA 对候选 SHA 重新审查与复跑（本报告不构成 PASS）。
- 集成前 diff/路径复核、集成后验证。
- 真实 Obsidian 桌面/移动端、真实 Vault、Sync、实时端点与 AQI 归档可用性验证。
- 发布、许可证与公开声明由维护者决定。

## 8. 未执行项

- 真实设备/平台 UI 与属性面板、真实 Vault 迁移、真实网络端点、Obsidian Sync、字节级 YAML 原子性、CI 远端运行、`npm audit`。
