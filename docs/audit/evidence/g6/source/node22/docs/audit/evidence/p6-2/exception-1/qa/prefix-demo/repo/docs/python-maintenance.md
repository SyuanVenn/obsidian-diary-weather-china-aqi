# Python 入口盘点与维护策略

## 1. 当前仓库 Python 文件盘点（已逐项核实）

对当前分支（base `8f605972b7aabbf3248f048a2eb8987deb8ced94`）所有已跟踪、未跟踪及被忽略文件执行检查后，事实如下：

| 类别 | 路径 | 状态与用途 | 是否参与插件运行或构建 |
| --- | --- | --- | --- |
| 产品级 Python 入口 | 无 | **NA（当前不存在）** | 否 |
| 早期独立脚本（已移除） | `weather.py`（历史路径） | 2026-12-02 经维护者明确批准后已在提交 `cfd9038ca762ee6e62fb3a2556ebc84fd224e364` 中移除；仅留存于 Git 历史供审计追溯，不得擅自恢复 | 否 |
| 历史审计辅助脚本 | `docs/audit/evidence/p4-1/attempt-3/qa/protocol-walkthrough.py` | Phase 4.1 第 3 轮独立 QA 留存的排队协议状态机推演脚本；仅使用 Python 标准库（`copy`、`random`、`dataclasses`），不读取源码或 Vault | 否 |
| 未跟踪 / 被忽略 `.py` 文件 | 无 | 检查工作区不存在其他 `.py` 文件 | 否 |

## 2. 维护策略

- **产品代码零 Python 依赖**：本插件的源码、离线测试（`node --test`）与构建（`tsc` + `esbuild`）完全基于 TypeScript 与 Node.js，最终产物 `main.js` 仅在 Obsidian 运行时执行（跨平台包含移动端无 Python 环境要求）。
- **不恢复历史 `weather.py`**：`weather.py` 此前因直接正则修改 Markdown、绕过 `processFrontMatter` 且依赖不存在的外部配置而被维护者明确淘汰（见 [docs/audit/issue-register.md](audit/issue-register.md) 与 [docs/audit/phase-0-report.md](audit/phase-0-report.md)）。本文档不虚构 Python 产品测试，也不恢复已移除入口。
- **审计脚本按原样归档**：`docs/audit/evidence/p4-1/attempt-3/qa/protocol-walkthrough.py` 作为历史 QA 证据保留原状，仅用于复核历史队列协议推演，不作为用户功能或维护入口宣传。若未来维护者明确批准新增任何独立 Python 工具，须同步建立独立安全写入协议、测试与依赖边界文档。

## 3. 本机 Python 执行规范（仅限 `uv`）

若需在本机（Linux）运行仓库中的纯标准库历史审计脚本或新增维护脚本，必须严格遵守 `uv` 管理规范：

- **允许方式**（纯标准库脚本直接执行，不创建 `.venv` 也不安装任何包）：
  ```bash
  uv run docs/audit/evidence/p4-1/attempt-3/qa/protocol-walkthrough.py
  ```
- **严禁方式**：禁止使用 `pip install`、`pip3`、`python -m pip`、`pipx`、`conda`，禁止 `sudo` 安装 Python 包或修改系统 Python / 用户级 `site-packages`，也禁止为纯标准库脚本安装第三方依赖。
