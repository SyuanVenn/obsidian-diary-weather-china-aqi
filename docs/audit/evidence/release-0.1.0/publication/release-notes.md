首个正式版本，适用于 Obsidian 1.5.0 及以上。

- 天气与中国 AQI 查询，无需 API Key；按日期采用 HJ 633-2012 / HJ 633-2026 算法。
- 中文属性、自定义天气/AQI 模板、城市选择与缓存。
- 写入前冲突检查，保留用户修改；可选字段来源记录与天气归档更新。
- 批量预览、进度与取消，兼容插件卸载和重载。

安装：将 main.js、manifest.json、styles.css 放入测试/目标库的 .obsidian/plugins/diary-weather-china-aqi/，重新加载 Obsidian 后启用插件。LICENSE 为源码 MIT 许可证；数据服务的署名与使用条款见仓库 docs/attribution.md。

空气质量数据来自 CAMS 模型估算，并非监测站官方实测 AQI；覆盖不足时不输出有效 AQI。自动归档默认关闭，取消不会撤销已完成写入。

验证：393 项业务测试与 15 项发布工具测试、268 项独立检查已通过；维护者回传 Linux D0–D9 与 iOS/Android M0–M7 通过。设备版本、截图和设备侧哈希未提供，未声称验证 Windows/macOS。

发布源码：fa8e8e28aee0cf16db8d3e2122f9c8d1966a3bf6；运行代码与已验收的 5d459ef 一致。
远端 CI：https://github.com/SyuanVenn/obsidian-diary-weather-china-aqi/actions/runs/47067931705
main.js SHA256：16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6

附带 SHA256SUMS.txt 和 provenance.json 用于校验与来源追溯。provenance.json 是非加密构建元数据，本次不声称 Sigstore 证明。

源码归档仅省略审计证据目录以控制构建大小，源码、测试、锁文件和许可证均完整；全部审计证据仍保存在 Git 仓库中。
