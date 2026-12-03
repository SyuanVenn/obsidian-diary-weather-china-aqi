# P4.1 attempt3 单行 `ownedKeys` 差异补充复核

## 0. 结论

| 项目 | 值 |
|---|---|
| 技术结论 | **PASS** |
| 被审候选（reviewed） | `d4bcb1deb53631d163c03262686b4b226bbaecfe` |
| 对照基线（compared_to） | `8d3bf78d2990772f3e4dfa09e2f1312395041b74` |
| 阻断项 | 无（`blocking_findings: []`） |
| 产品批准门 | **AWAITING_USER**（D1–D9 仍待维护者决定） |
| 审查性质 | 只读补充复核；不是新的 Worker 修订，不突破最多 2 轮返工 |

本复核只核对 `8d3bf78` 与 `d4bcb1d` 之间 `4.7.4(c)` 的 `ownedKeys` 单行差异，不重复全文技术审查，不新增返工要求。`8d3bf78` 已获技术 PASS（`/tmp/diary-p41-review3-evidence/verdict.json`）。

## 1. 差异事实

两个提交同父：`1a3acdd40112f15b1aab69a03b1703a7a10b7493`。`d4bcb1d` 的 committer 时间比 `8d3bf78` 晚 23 秒，属同一候选的 amend 结果。

```text
$ git diff --stat 8d3bf78 d4bcb1d
 docs/audit/designs/phase-4-provenance-draft.md | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

唯一改动为 `4.7.4(c)` 的 `ownedKeys` 一行：

- **8d（旧）**：非缓存用户键只由 `explicit-settings` 拥有；缓存键只由对应城市选择、回滚或迁移操作拥有。
- **d4（新）**：`explicit-settings` 拥有其用户补丁中的非缓存键；`explicit-city` 拥有其 payload 对应的别名/城市记录，以及仅当 `setAsDefault` 时的 `defaultCity`；缓存键的归属句保持不变。

精确的 removed/added 行与完整 unified diff 见 `supplement.json` 的 `exact_diff` 字段。

## 2. 与 4.7.4 协议相容性

**d4 纠正了 8d 的文字矛盾。** 8d 的“非缓存用户键只由 `explicit-settings` 拥有”会把 `defaultCity`（非缓存用户键）排除在 `explicit-city` 的 `ownedKeys` 之外；但 4.7.4(a) 明确把 `saveCityChoice` 的 `{ alias, location, setAsDefault }` 列为显式用户意图，T1-3/T1-6、F13 也依赖 `setAsDefault` 时写入默认城市。按 8d 字面实现，`explicit-city` 要么无法合法写 `defaultCity`，要么写出 `ownedKeys` 之外（违反“任何条目不得写 `ownedKeys` 之外的键”）。d4 显式把 `defaultCity` 在 `setAsDefault` 时归入 `explicit-city`，消除该矛盾。

**源码事实支持 d4 的写法。**

- `src/core/cityCache.ts:380-387`（`withCitySelection`）：写 `savedLocations`、`cityRecords`、`cityAliases`、`cityCacheVersion: 1`，并仅当 `change.setAsDefault` 时写 `defaultCity: change.alias`。
- `src/main.ts:644-669`（`saveCityChoice`）：把 `{ alias, location, setAsDefault }` 传入 `withCitySelection`。

**逐条对照 4.7.4：**

| 条款 | 相容性 |
|---|---|
| (a) 显式意图仅两类 | 相容：d4 的归属与 `saveSettings` 用户补丁 / `saveCityChoice` 操作一一对应 |
| (c) `ownedKeys` 精确键集与越界禁令 | 相容：越界禁令原文未改，只是补全 `explicit-city` 的合法键 |
| (d) 重放与缓存权威值 | 相容：缓存/版本/backup 归属句逐字未改 |
| (e) 失败恢复按 `ownedKeys` | 相容：`defaultCity` 现在正确落在 `explicit-city` 的 owned 集合内，失败恢复/重试与源码语义一致 |
| (f) 持久不变量 | 相容：未触及回滚/迁移的缓存版本与 backup 规则 |

## 3. 权限边界：未扩大

- **未知键**：d4 未把任何未知键授予任何事务；`explicit-settings` 仅限“其用户补丁中的非缓存键”，`explicit-city` 仅限 payload 对应的别名/城市记录与条件性 `defaultCity`。“任何条目不得写 `ownedKeys` 之外的键”原文保留。
- **缓存键**：`cityCacheVersion`/`cityCacheBackup`/`cityRecords`/`cityAliases`/回滚抑制标记的归属句与 8d 逐字相同，未扩大。
- **结论**：该单行改动只细化合法所有者，不扩大未知键或缓存写权限。

## 4. 代码树等价

```text
$ git diff --name-only 8d3bf78 d4bcb1d
docs/audit/designs/phase-4-provenance-draft.md

$ git rev-parse 8d3bf78:src d4bcb1d:src        # 相同
$ git rev-parse 8d3bf78:test d4bcb1d:test      # 相同
$ git rev-parse 8d3bf78:package.json d4bcb1d:package.json
$ git rev-parse 8d3bf78:package-lock.json d4bcb1d:package-lock.json
$ git rev-parse 8d3bf78:tsconfig.json d4bcb1d:tsconfig.json
```

`src`、`test`、`package.json`、`package-lock.json`、`tsconfig.json` 的对象 SHA 在两端完全一致；`git diff --stat ... -- src test package.json package-lock.json` 为空。两候选代码树相同，因此本复核未重跑 npm/build；上游已另在集成源码完成 190 项验证。具体 SHA 见 `supplement.json.tree_check`。

## 5. 归因方向纠正（不改原报告）

原独立报告 `/tmp/diary-p41-review3-evidence/report.md:37` 称“**候选版本**把 `explicit-settings`/`explicit-city` 的拥有键写得更具体”，`verdict.json` 的 `candidate_diff.note` 也写 “the reviewed version is the more specific one”。但 `git diff 8d3bf78 d4bcb1d` 显示：

- 更具体、显式允许 `explicit-city` 写 payload 别名/城市记录与条件性 `defaultCity` 的是 **d4bcb1d**（Worker 最终 result 的 amend 候选）；
- **8d3bf78** 才是较旧、较严格且与城市选择语义冲突的那一版。

因此原报告把“谁更具体”的方向写反了：它把 d4 的具体措辞归到了 8d 名下。该归因错误不影响原报告的技术 PASS 与其非阻断 OBS；本次仅在本补充报告中指出并纠正方向，未修改原报告或原 `verdict.json`。

## 6. 非阻断残余（非新要求）

原报告 OBS-3（`ownedKeys` 枚举未显式列入 `savedLocations` 旧版镜像与 `settingsSchemaVersion`）在本单行改动前后均存在，属于既有非阻断清晰度补强项，不是本次差异引入的问题，也不在本复核中升格为阻断或新返工要求。

## 7. 批准门与证据边界

- **产品批准门：AWAITING_USER。** 技术补充 PASS 不等于产品批准，也不表示 P4.1 整体通过；D1–D9 仍待维护者决定。
- 本复核仅使用只读 Git 对象与源码读取：未修改 tracked 文件、未提交、未 push/发布、未访问真实 Vault 或实时 API。
- 未重跑 npm/build；代码树等价由 Git 对象 SHA 证明。Python 仅通过 `uv` 使用。
- 本复核不构成新的 Worker 修订，也未突破最多 2 轮返工限制。

完成后停止。
