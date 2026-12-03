# Phase 0 基线记录

## 1. 仓库与运行环境

| 项目 | 记录 |
| --- | --- |
| 仓库 | `https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi` |
| 分支 | `main` |
| 基线 SHA | `6bb92b83f7e9d4a5b64788f8a70f3e46a4a64473` |
| 最近提交 | `6bb92b8 feat: add batch fill, auto-fill, and project documentation` |
| Phase 0 开始时工作区 | 仅 `?? docs/`（审计任务文件未跟踪），无已修改文件 |
| Node.js | `v26.13.1` |
| npm | `12.2.3` |
| lockfileVersion | `3` |
| 平台 | Linux 7.3.6-zen1-1-arch |

Phase 0 结束时 HEAD 仍为 `6bb92b8`；本阶段改动全部未提交，是否有文件改动由下一节列出。

## 2. 文件与配置核对

### 2.1 清单与 tracked 文件

`git ls-files` 共 20 个文件：构建配置、文档、源码、`weather.py`。`src/` 下 10 个文件：

```text
src/api/openMeteo.ts
src/core/aqi.ts
src/core/noteProcessor.ts
src/core/weatherCodes.ts
src/globals.d.ts
src/main.ts
src/settings.ts
src/types.ts
src/ui/citySearchModal.ts
src/ui/folderSuggest.ts
```

### 2.2 配置一致性

| 检查项 | 实际值 | 结论 |
| --- | --- | --- |
| `package.json` name / version / main | `diary-weather-china-aqi` / `0.1.0` / `main.js` | 一致 |
| `manifest.json` id / version | `diary-weather-china-aqi` / `0.1.0` | 一致 |
| `manifest.json` minAppVersion | `1.5.0` | 与 `versions.json` 一致 |
| `versions.json` | `{"0.1.0":"1.5.0"}` | 一致 |
| `manifest.json` `isDesktopOnly` | `false` | 符合移动端要求 |
| `manifest.json` / `package.json` author | 空字符串 | A15 未解决 |
| 许可证 | `package.json` 声明 MIT；仓库无 `LICENSE` 文件 | A15 未解决 |
| lockfile | `package-lock.json`，lockfileVersion 3 | 存在且可复现安装 |
| 运行时依赖 | 无 `dependencies` | 符合零 Node 运行时依赖 |

### 2.3 文档与审计基线

- `PRD.md` 第 2.3 节与 README 均描述 HJ 633-2012；`TASKS.md` Phase 1 要求核对 2026-03-01 起生效的 HJ 633—2026 断点与规则。当前实现仍是 2012 版，属 A01/A02。
- README 声明免 API Key、中国国标 AQI、历史回填、桌面/移动端支持；基线时说明 `weather.py` 仅为早期参考实现。
- README 的数据源与隐私章节只列出四个 HTTPS 地址并声明无遥测；尚未覆盖连接元数据、批量请求风险、缓存清除方式等，属 A14。
- `docs/audit/AGENTS-remediation.md` 与 `TASKS.md` 为本次审计输入；`A01–A17` 的原始审计正文未随仓库提供。

### 2.4 Python 脚本状态

基线 SHA 上 `weather.py` 仍存在，但与插件运行无关：

- 共享 Frontmatter 字段名：`日期`、`地点`、`天气`、`AQI`、`心情`（`weather.py:92`）。
- 使用正则解析并直接写回文件（`weather.py:91`、`214-224`、`233`、`264`），绕过 Obsidian 的 `processFrontMatter`。
- 仅使用 `urllib`，不经过 `requestUrl`（`weather.py:100`）。
- 依赖 `locations.json`（`weather.py:27`），仓库中不存在该文件，不能开箱即用。
- 会推导真实 Vault 与日记目录路径（`weather.py:22-27`）。

Phase 0 执行时未删除、未修改。2026-12-02 维护者明确表示该脚本“已删除，不需要”，删除为显式决定，不属于静默删除；详见 `docs/audit/phase-0-report.md` 的后续决定。以上行号只对基线 SHA 有效。

## 3. 原始构建记录（Phase 0 改动前）

在基线 SHA 上、未加入测试工具前执行：

```bash
npm ci
npm run build
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 安装 16 个包；`found 0 vulnerabilities`；npm 12 报告 esbuild 的 postinstall 被 allowScripts 策略阻止，但 esbuild 通过平台可选包正常工作 |
| `npm run build` | 0 | `tsc -noEmit -skipLibCheck` 通过；esbuild 生成 `main.js` |

原始产物：

```text
main.js 大小：35276 bytes
SHA256：6f9f4450eba44d6f4469d9c48105018a79154204b5de7e094650e70edc907f8b
```

实际解析版本：TypeScript 5.9.3、obsidian 1.14.4、esbuild 0.25.12、tslib 2.9.1、builtin-modules 4.0.0。

基线阶段不存在 `typecheck` 或 `test` 脚本，也没有自动化测试。

## 4. Phase 0 测试基础

### 4.1 变更

| 文件 | 变更 |
| --- | --- |
| `package.json` | 新增 `typecheck`、`test`；`build` 改为先 `npm run typecheck` |
| `package-lock.json` | 固定新增开发依赖 |
| `tsconfig.json` | 纳入 `test/**/*.ts`；启用 `allowSyntheticDefaultImports` 以导入 moment 测试类型 |
| `.gitignore` | 忽略 `.test-dist/` |
| `scripts/build-tests.mjs` | 用 esbuild 打包测试，`obsidian` 别名到测试 stub |
| `test/` | 合成 Vault、假时钟、deferred、请求路由、基线测试、Obsidian stub |

新增开发依赖（无运行时依赖）：

| 依赖 | 版本 | 必要性 |
| --- | --- | --- |
| `@types/node` | `22.20.7` | `node:test` / `node:assert` 类型 |
| `moment` | `2.31.0` | 模拟 Obsidian 内置 `window.moment`；与 obsidian 依赖同版本 |

`src/` 无任何改动：`git diff --stat -- src` 为空。

### 4.2 验证结果

```bash
npm ci
npm run typecheck
npm test
npm run build
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 18 个包；0 vulnerabilities；esbuild postinstall 警告同上 |
| `npm run typecheck` | 0 | `src` 与 `test` 全部通过 |
| `npm test` | 0 | 11 个测试，11 pass / 0 fail；纯离线 |
| `npm run build` | 0 | 产物大小与 SHA 与基线完全相同 |

产物 SHA 未变（`6f9f4450...c907f8b`），说明 Phase 0 没有修改插件运行时行为。

### 4.3 基线测试矩阵

| # | 测试 | 覆盖语义 |
| --- | --- | --- |
| 1 | 默认模式保留已有天气/AQI | 不覆盖用户值；零请求 |
| 2 | 默认模式只补缺失字段 | 仅缺失字段触发请求 |
| 3 | 强制刷新覆盖天气/AQI、保留地点 | force 语义 |
| 4 | 天气失败时仍写 AQI | 单接口降级；deferred 请求 |
| 5 | AQI 失败时仍写天气 | 单接口降级 |
| 6 | 两边都失败时不写值 | 不写 `undefined`/空值 |
| 7 | 自定义模板占位符 | `condition/tmin/tmax`、`aqi/category/primary` |
| 8 | 文件名日期 + 默认城市 | 日期回退、地点补全 |
| 9 | 超过 15 天拦截 | 假时钟固定“今天” |
| 10 | 无法解析日期 | 中止且零请求 |
| 11 | `0` / `false` 已存在值 | 不按空值覆盖（A08 现状） |

测试 7 的 `131|轻度污染|PM2.5` 是当前 HJ 633-2012 实现的特征值，不是目标标准；Phase 1 必须随 A01/A02 更新该期望。

## 5. 架构与数据流

### 5.1 入口

- 命令：填充当前笔记、强制刷新当前笔记、批量补全日记文件夹。
- `vault.on("create")`：自动填充（开关 + 文件夹 + 延迟 + 元数据缓存等待）。
- 所有入口最终进入 `main.ts` 的 `runFill`，共享文件级 `Set<string>` 锁；批量另有 `batchRunning` 锁。

### 5.2 单篇处理流水线

```text
笔记
  -> metadataCache.getFileCache(file) 读取 Frontmatter 快照
  -> resolveNoteDate: 日期字段优先，其次文件名 dateFormat
  -> resolveLocationName: 地点字段优先，其次默认城市
  -> resolveCityLocation: savedLocations 命中，否则 Geocoding 第一条并缓存
  -> fetchWeather: 目标日期 < 今天-5 走 archive，否则 forecast
  -> fetchAirQuality -> computeDailyAqi (当前 HJ 633-2012)
  -> renderTemplate: 天气/AQI 模板
  -> processFrontMatter 回调内重新检查空值与 force
  -> FillOutcome + Notice
```

### 5.3 模块职责

| 模块 | 职责 | 当前观察 |
| --- | --- | --- |
| `api/openMeteo.ts` | `requestUrl`、URL 路由、响应取值 | 固定 15 秒逻辑超时、无 abort、无重试/队列、响应只做少量校验 |
| `core/aqi.ts` | 断点表、IAQI、日聚合 | 2012 断点；≥18h / ≥8h；最近整数取整；无 NA/缺失语义 |
| `core/noteProcessor.ts` | 日期/地点解析、模板、Frontmatter 写入 | 读取与提交之间无快照版本/冲突重验；force 覆盖目标字段 |
| `main.ts` | 生命周期、调度、锁、批量、自动填充 | 无取消令牌；批量串行 500ms；失败写控制台 |
| `ui/*` | 文件夹补全、城市搜索 | 城市以名称作缓存键；自动取第一条候选 |
| `settings.ts` | 设置项与 UI | 无配置校验 |

### 5.4 运行时依赖

- 打包入口 `src/main.ts`，外部依赖仅 `obsidian`。
- `src/` 无 Node 内置模块、无原生 `fetch`、无 axios、无 `require`。
- 构建期 Node 用法仅存在于 `esbuild.config.mjs` 与 `scripts/build-tests.mjs`，不进入插件产物。

## 6. 离线测试策略

- 测试框架：Node 内置 `node:test`，不引入 Vitest/Jest。
- 构建：复用 esbuild，`scripts/build-tests.mjs` 将 `test/**/*.test.ts` 打包到 `.test-dist/`。
- Obsidian 模拟：esbuild `alias` 将 `obsidian` 指向 `test/stubs/obsidian.ts`。
- 网络：`requestUrl` 必须由 `TestRequests` 安装处理器；未安装或未匹配的请求直接抛错，不访问网络。
- 文件：`SyntheticVault` 为内存实现，不读写真实 Vault。
- 时间：`FakeClock` 固定 `moment()` 的“现在”，并提供可控定时器。
- 异步：`deferred<T>()` 控制请求完成/失败时机。

详见 `docs/audit/test-strategy.md`。

## 7. 已知限制与未覆盖项

- 测试只覆盖 `noteProcessor` 的默认/强制/降级/模板语义；设置 UI、城市弹窗、文件夹补全、批量调度、自动填充时序尚未纳入自动化。
- 无真实 Obsidian、真实 Vault、桌面/移动设备或联网烟雾测试；本阶段未运行任何真实回填。
- 测试 7 锁定的是旧标准数值，Phase 1 预计需要更新。
- `npm ci` 的 esbuild postinstall 警告来自 npm 12 allowScripts 策略；当前构建正常，但 CI 阶段需记录并验证平台二进制来源。
- A01–A17 为按 `TASKS.md` 阶段映射重建的台账，原始审计正文缺失，见 `docs/audit/issue-register.md`。

## 8. 回滚

Phase 0 不修改插件源码与用户数据：

1. 删除 `test/`、`scripts/`、`.test-dist/`。
2. 还原 `.gitignore`、`package.json`、`package-lock.json`、`tsconfig.json`。
3. 执行 `npm ci` 与 `npm run build`。

无需迁移 `data.json`、Frontmatter 或 Vault 数据。回滚后 `main.js` 应与基线 SHA `6f9f4450...c907f8b` 一致。
