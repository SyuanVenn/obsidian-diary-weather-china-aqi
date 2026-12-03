# 0.1.0 发布记录

已按维护者“源代码push,发布0.1.0 release”授权完成正式 GitHub Release：

- [0.1.0 Release](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/releases/tag/0.1.0)，发布时间 2026-12-03T08:41:25Z。
- 注释标签 0.1.0 指向 fa8e8e28aee0cf16db8d3e2122f9c8d1966a3bf6；运行代码与此前 G7 验收源5d459ef一致。
- 源码推送分支 audit/g6-ci-candidate；main 保持0721ae9，未合并/force，也未提交社区目录。
- [本次源码CI](https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47067931705) 全部通过；Node22干净构建通过，main.js SHA256 16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6。
- main.js、manifest.json、styles.css、LICENSE、provenance.json、SHA256SUMS.txt 六附件的 API 摘要及发布后实际下载字节均核验一致。

## 发布期归档问题与处理

初始最终文档快照1d4cf5c含大量保留审计证据，gitarchive达106373120字节，超过构建脚本64MiB上限并明确失败；原失败日志与CI结果完整保留，未当作通过。仅新增证据目录的 .gitattributes export-ignore 规则，证据仍被Git完整跟踪，源代码/测试/锁文件/工作流/许可证没有删减或改写，归档降至1689600字节。该元数据变更获独立审查PASS后重新运行干净构建及远端CI；没有修改P6.2脚本、缓冲上限或重置代码返工额度。

[独立导出审查](../evidence/release-0.1.0/export-qa/verdict.json)、[发布与下载核验](../evidence/release-0.1.0/publication/published-verification.json)、[实际构建证据](../evidence/release-0.1.0/publication/checks-final.json)。全部附件原始字节另存 [归档](../evidence/release-0.1.0/publication/published-assets.tar.gz)，SHA256 3afce62dce1b7e5dcad7aaaf082cab708f27fa5192002ea7761415982ef6bcad。

provenance.json 为非加密构建记录，未声称Sigstore证明。平台声明沿用维护者实测回传（Linux/iOS/Android），未补造OS/Obsidian版本、截图或设备侧哈希。后续发布动作已结束，后台调度维持停止；用户原工作区和真实Vault未改动。
