# 干净构建与产物追溯

## 构建

在已提交且无未跟踪修改的 Git 工作树中运行：

```sh
npm ci
npm run build:release
```

脚本从当前提交创建干净源码归档，在临时目录内按锁文件安装依赖，执行类型检查、测试、生产打包、插件元数据及工作流校验，然后把验证后的文件暂存到 `release/`。

可用 `npm run build:release -- --expected-sha <完整提交SHA>` 限定源码提交。输出路径必须通过安全检查；脚本不会用未经验证的目录替换用户文件。验证失败会退出，跳过必需步骤的构建不会被当作完整发布产物。

## 文件

| 文件 | 用途 |
| --- | --- |
| `main.js` | Obsidian 插件运行代码 |
| `manifest.json` | 插件 ID、版本、作者与最低 Obsidian 版本 |
| `styles.css` | 插件样式 |
| `LICENSE` | MIT 代码许可证 |
| `SHA256SUMS.txt` | 上述四个文件的 SHA-256 |
| `provenance.json` | 源码提交与树、Node/npm 版本、锁文件摘要、命令结果及产物摘要 |

构建输出不提交源码仓库，安装文件从 [GitHub Releases](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases) 获取。GitHub Release 的插件附件只应包含 `main.js`、`manifest.json`、`styles.css`；`LICENSE` 保留在仓库根目录，`provenance.json` 与 `SHA256SUMS.txt` 是核验材料，不作为安装附件上传。

## 校验与边界

`npm run verify:release` 检查插件元数据、版本映射、许可证、打包结果和工作流。生产 bundle 只允许 Obsidian 提供的运行依赖，不应包含 Node.js 内置模块、动态加载或无关源码。

构建校验与目录快照不能消除所有文件系统并发竞争，也不能证明不存在任意混淆代码。`provenance.json` 明确标记为非加密构建元数据，不能抵抗攻击者整体重写目录；它不等同于 GitHub/Sigstore 构建证明。

独立的手动工作流可生成 GitHub Artifact Attestation；仅在工作流实际执行并验证证明后，才能声称具备该证明。日常 CI 与手动发布流程见 [CI 说明](ci.md)和[发布检查清单](release-checklist.md)。
