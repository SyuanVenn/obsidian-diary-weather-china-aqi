# 发布检查清单

本次发布版本：[0.2.2](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.2.2)。已发布的旧标签与附件不随仓库文档整理而改写。

发布新版本前：

- 同步 `manifest.json`、`package.json`、锁文件、`versions.json` 及来源记录使用的 writer 版本；核对最低 Obsidian 版本。
- 保留代码许可证和上游数据署名，确认构建不引入 Node.js 运行时依赖。
- 从干净 checkout 运行 `npm ci`、类型检查、双时区测试、生产构建、发布校验及依赖扫描。
- 运行 `npm run build:release`，核对 `main.js`、`manifest.json`、`styles.css`、`LICENSE`、`SHA256SUMS.txt`、`provenance.json`。
- 对功能变更执行对应平台测试，记录真实覆盖范围；不得把未执行的平台测试写成通过。
- 经维护者明确批准后，创建与 `manifest.json.version` 完全一致的标签（如 `0.2.0`，不加 `v`），并发布对应 GitHub Release。
- GitHub Release 只附加 `main.js`、`manifest.json`、`styles.css` 三个安装文件；`LICENSE` 保留在仓库根目录，`provenance.json` 与 `SHA256SUMS.txt` 作为核验材料保留在工作流附件或本地 `release/`，不作为插件安装附件上传。发布后重新下载并核对哈希。
- 若要声明 GitHub Artifact Attestation，Release 附件必须取自 `release-build.yml` 实际构建并已证明的产物；本地重新构建的文件没有该证明。

`provenance.json` 是构建元数据，不是加密签名。只有实际执行并生成了 GitHub Artifact Attestation 时才能声明该证明存在。

社区插件目录提交是独立操作，GitHub Release 发布成功不等于已经上架。官方要求见 [Obsidian 插件提交文档](https://docs.obsidian.md/plugins/releasing/submit-plugin)。
