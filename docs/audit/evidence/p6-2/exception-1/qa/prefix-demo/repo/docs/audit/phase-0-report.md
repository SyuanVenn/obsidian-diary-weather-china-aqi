# Phase 0 交付报告

**Phase:** Phase 0 — 基线与测试基础

**Base SHA / Head SHA:** `6bb92b83f7e9d4a5b64788f8a70f3e46a4a64473` / `6bb92b83f7e9d4a5b64788f8a70f3e46a4a64473`（Phase 0 改动未提交）

**Status:** PASS（仅表示 Phase 0 门禁通过；不表示 A01–A17 已修复）

## Issues

- 台账：`docs/audit/issue-register.md`。
- 13 项 `OPEN`：A01、A02、A04、A05、A06、A07、A09、A10、A11、A14、A15、A16、A17。
- 4 项 `PARTIAL`：A03、A08、A12、A13。
- Python 脚本：Phase 0 基线时为 `POLICY PENDING`；2026-12-02 维护者明确要求删除（非静默删除），见文末后续决定。
- 本阶段未修改任何业务逻辑；A01/A02 的旧标准行为被基线测试锁定，Phase 1 需先建立失败测试再修改。

## Changed files

修改：

```text
.gitignore
package.json
package-lock.json
tsconfig.json
```

新增：

```text
scripts/build-tests.mjs
test/baseline.test.ts
test/harness/clock.ts
test/harness/deferred.ts
test/harness/fixtures.ts
test/harness/syntheticVault.ts
test/stubs/obsidian.ts
docs/audit/baseline.md
docs/audit/issue-register.md
docs/audit/test-strategy.md
docs/audit/phase-0-report.md
```

`src/` 无改动：`git diff --stat -- src` 为空。`docs/audit/AGENTS-remediation.md` 与 `TASKS.md` 为已存在的未跟踪输入文件。

## Reproduction (before)

基线 SHA 上、加入测试工具前：

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 16 个包；0 vulnerabilities；esbuild postinstall 被 allowScripts 阻止的警告 |
| `npm run build` | 0 | typecheck + esbuild 成功 |

产物：`main.js` 35276 bytes，SHA256 `6f9f4450eba44d6f4469d9c48105018a79154204b5de7e094650e70edc907f8b`。

基线阶段没有 `typecheck`、`test` 脚本，也没有自动化测试。

供台账使用的当前行为复现：

```text
calcIaqi(PM2.5=60) = 81                  # 2026 版断点在 60 处应为 IAQI 100
19 个有效 PM2.5 小时 -> AQI 50           # 新版日均要求至少 20 个有效小时
8 个有效 O3 小时 -> AQI 100              # 新版要求 17 窗口、每窗 ≥6 有效、日最大 ≥14 有效
PM2.5 = -5 -> AQI 0                      # 新版要求负值无效、0 有效
```

## Validation (after)

```bash
npm ci
npm run typecheck
npm test
npm run build
```

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm ci` | 0 | 18 个包；0 vulnerabilities；esbuild postinstall 警告与基线一致 |
| `npm run typecheck` | 0 | `src` 与 `test` 全部通过 |
| `npm test` | 0 | 11 tests / 11 pass / 0 fail；离线；约 80ms |
| `npm run build` | 0 | 产物 35276 bytes，SHA256 与基线完全相同 |

产物 SHA 不变证明本阶段未改变插件运行时行为。测试矩阵与离线隔离说明见 `docs/audit/test-strategy.md`；架构与数据流见 `docs/audit/baseline.md`。

## Manual validation

未执行。没有在真实 Obsidian、真实 Vault、桌面/移动设备或联网环境运行回填。所有测试使用合成 Vault 与请求替身；联网烟雾测试未获单独授权，因此未进行。

## Compatibility and data migration

- 兼容性：无运行时变化；`main.js` 与基线 SHA 相同。
- 数据迁移：无。未修改任何 Vault、`data.json` 或 Frontmatter。
- 开发依赖：新增 `@types/node@22.20.7`、`moment@2.31.0`，仅测试期使用；无运行时依赖。
- 插件构建依赖集合与基线一致：obsidian 仍为唯一外部运行时模块。

## Rollback

1. 删除 `test/`、`scripts/`、`.test-dist/`。
2. 还原 `.gitignore`、`package.json`、`package-lock.json`、`tsconfig.json`。
3. 执行 `npm ci && npm run build`。

无需数据回滚；预期产物 SHA 恢复为 `6f9f4450...c907f8b`。

## Decisions requiring approval

1. **A01–A17 编号映射**：原始审计正文未随仓库提供，本台账按 `TASKS.md` 阶段映射重建。请维护者确认或补充原始报告。
2. **Python 策略**：已由维护者决定删除（2026-12-02），不再保持参考实现。
3. **新增开发依赖**：`@types/node` 与 `moment`，仅用于测试；是否接受请确认。
4. **Phase 1 标准切换**：HJ 633—2026 自 2026-03-01 生效；历史日期按当日标准还是固定版本、缺失数据 NA 规则，需产品决策。
5. **提交与推送**：维护者已授权本地提交；推送需单独授权。

## Post-Phase-0 maintainer decision (2026-12-02)

维护者在 Phase 0 报告后明确说明：`weather.py` 已删除，不再需要。该删除为显式决定，不属于静默删除。

- 从跟踪文件移除 `weather.py`；基线 SHA `6bb92b8` 与 git 历史仍保留原文，供审计追溯。
- 移除 README 中对 `weather.py` 的参考实现说明。
- 更新 `baseline.md` 与 `issue-register.md`：Python 条目状态改为 RESOLVED（已删除）。
- 插件源码、测试、构建均不依赖该脚本；删除后 `main.js` SHA 不变。

## Reviewer findings

待独立审查。实现者未对 A01–A17 自行判定 PASS；本报告只声明 Phase 0 门禁（可重复安装、类型检查、测试、构建）通过。审查时应从干净 checkout 重跑上述命令，并核对 `main.js` SHA 与未修改 `src/`。
