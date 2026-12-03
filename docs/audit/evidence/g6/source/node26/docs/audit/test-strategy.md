# Phase 0 测试配置

## 1. 目标与约束

- 测试默认完全离线，不读取真实 Vault，不发起真实 HTTP 请求。
- 不引入运行时依赖；新增依赖只允许开发期使用。
- 复用现有 esbuild，不新增第二套打包器。
- 测试必须可在干净 checkout 上通过 `npm ci && npm run typecheck && npm test` 重复运行。

## 2. 技术选型

| 项目 | 选择 | 理由 |
| --- | --- | --- |
| 测试运行器 | Node 内置 `node:test` | 无额外框架依赖，Node 26 原生支持 |
| 测试打包 | esbuild（已有开发依赖） | 复用构建工具；测试与源码使用同一打包器 |
| 类型检查 | `tsc -noEmit -skipLibCheck` | 与构建共用 tsconfig |
| Obsidian 模拟 | esbuild `alias` → `test/stubs/obsidian.ts` | 源码无需为测试改造 |
| 时间模拟 | `FakeClock` + moment Proxy | `window.moment()` 返回固定“现在”，定时器可控 |
| 网络模拟 | `TestRequests` → `globalThis.__requestUrl` | 未安装处理器或未匹配的请求直接抛错 |
| 文件模拟 | `SyntheticVault` 内存实现 | 不触碰真实 Vault |
| 异步控制 | `deferred<T>()` | 控制请求完成/失败时机 |

新增开发依赖（`package.json` 中为精确版本）：

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| `@types/node` | `22.20.7` | `node:test` / `node:assert` / `setImmediate` 类型 |
| `moment` | `2.31.0` | 模拟 Obsidian 内置 `window.moment`，与 obsidian 依赖一致 |

## 3. 命令

```bash
npm ci
npm run typecheck
npm test
npm run build
```

| 命令 | 说明 |
| --- | --- |
| `npm run typecheck` | 检查 `src/**/*.ts` 与 `test/**/*.ts` |
| `npm test` | 先由 `scripts/build-tests.mjs` 打包，再运行 `node --test .test-dist` |
| `npm run build` | 先 `npm run typecheck`，再由 esbuild 生成 `main.js` |

测试产物输出到 `.test-dist/`，已在 `.gitignore` 中忽略。

## 4. 文件结构

```text
test/
├── baseline.test.ts          # Phase 0 基线语义测试
├── harness/
│   ├── clock.ts              # FakeClock、window 注入
│   ├── deferred.ts           # Deferred<T>
│   ├── fixtures.ts           # 设置夹具、天气/AQI 响应、请求路由
│   └── syntheticVault.ts     # 内存 Vault 与 App
└── stubs/
    └── obsidian.ts           # 最小 Obsidian 运行时替身
scripts/
└── build-tests.mjs           # 测试打包脚本
```

## 5. 隔离保证

1. **无真实 Vault**：`SyntheticVault` 只在 `Map` 中保存文件与 Frontmatter；`processFrontMatter` 在内存副本上执行。测试不实例化 Obsidian `App`。
2. **无真实网络**：`test/stubs/obsidian.ts` 的 `requestUrl` 只调用 `globalThis.__requestUrl`。`TestRequests` 未安装处理器、或处理器未覆盖某 URL 时直接抛错，不会回退到原生 `fetch`。
3. **固定时间**：每个测试创建 `FakeClock` 并注入 `globalThis.window`；`window.moment()` 使用固定时间，`setTimeout`/`clearTimeout` 由假时钟管理。
4. **无真实文件系统**：测试本身不读写 Vault 或笔记；只有构建脚本写 `.test-dist/`。
5. **失败可见**：断言失败直接导致非零退出码；不捕获并忽略异常。

## 6. 基线测试矩阵

| # | 场景 | 关键断言 |
| --- | --- | --- |
| 1 | 已有天气/AQI，默认模式 | 零请求；值不变；`updated=[]` |
| 2 | 仅 AQI 缺失 | 只发 AQI 请求；天气不变 |
| 3 | 强制刷新 | 覆盖天气/AQI；地点不变；两次请求 |
| 4 | 天气失败（deferred reject） | AQI 仍写入；单条天气失败 Notice；无挂起定时器 |
| 5 | AQI 失败 | 天气仍写入；单条 AQI 失败 Notice |
| 6 | 两边都失败 | 零写入；两条 Notice |
| 7 | 自定义模板 | `condition/tmin/tmax` 与 `aqi/category/primary` 正确替换 |
| 8 | 文件名日期 + 默认城市 | 地点补全；日期来自文件名 |
| 9 | 未来超过 15 天 | 抛错；零请求 |
| 10 | 无法解析日期 | 抛错；零请求 |
| 11 | `天气: 0` / `AQI: false` | 视为已有值，不覆盖 |

测试 7 的期望 `131|轻度污染|PM2.5` 是当前 HJ 633-2012 实现的基线值；Phase 1 更改标准后必须更新测试，不得删除该覆盖。

## 7. 新增测试约定

1. 在 `test/` 下新增 `*.test.ts`，`scripts/build-tests.mjs` 会自动发现。
2. 通过 `SyntheticVault` 创建合成文件；不要读取真实 Vault。
3. 通过 `TestRequests` 安装请求处理器；未显式覆盖的请求应当失败，而不是静默访问网络。
4. 涉及日期/定时的逻辑使用 `FakeClock`；不要依赖真实当前时间。
5. 涉及并发/取消/超时的测试优先使用 `deferred()`，避免不稳定的 sleep。
6. 断言应验证外部可观察结果（Frontmatter、请求列表、Notice、返回值），不要用生产函数自身生成期望值。
7. 若测试需要新的 Obsidian API，先扩展 `test/stubs/obsidian.ts`，并在变更说明中记录。

## 8. 未覆盖范围

- 设置页 DOM 渲染、`FolderSuggest`、`CitySearchModal`：当前 stub 只提供类形状，未做 DOM 交互测试。
- `main.ts` 的命令注册、批量调度、自动填充时序、Notice 更新：Phase 5 前单独补充。
- 真实 Obsidian 集成、YAML 字节级 round-trip、桌面/移动实机、联网 API 兼容性：Phase 3/6/7 另行验证。
- 依赖扫描与 CI：Phase 6 建立。

## 9. 已知环境问题

`npm ci` 在 npm 12 下报告：

```text
npm warn install-scripts 1 package had install scripts blocked ...
npm warn install-scripts   esbuild@0.25.12 (postinstall: node install.js)
```

当前 esbuild 通过平台可选包正常工作，`typecheck`、`test`、`build` 均通过。Phase 6 在 CI 中需记录该策略、验证 esbuild 二进制来源，并避免在不可信环境中自动执行安装脚本。
