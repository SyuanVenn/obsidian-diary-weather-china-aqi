# 上游即时检查（不扩大合同范围）

1. 已定位 F1 测试等待：test/note-provenance.test.ts 的 async startFill 返回 pending Promise；调用方 await startFill 会被 JavaScript 自动展平，等到天气完成，因而永远到不了 weather.resolve。返回 { pending }，调用方解构即可；旧 write-safety harness 已有相同包装。此项是测试同步错误，不能作为产品失败或产品修复证据。
2. 对 autoUpdateWeatherNote，核实所有快照（settingsVersion、path/basename/file identity、namespace canonical）必须在第一个 hash await 前固定。当前预查版本在 await cityIdentityDigest 之后才读 configVersion 并创建文件快照；若摘要等待期间用户重选同名城市坐标/时区或重命名使用文件名日期的笔记，可能接受旧地点/日期。请先建立 deferred-hash 回归，再按同一原合同最小修复。
3. 核实 writer/schemaVersion 合法但 weather: {} 或其它 plain-object 缺必需字段时的 namespace 分类。只验证 weather 是 plain object 不能代表有效记录；合同 D4 要求受损记录阻断整篇写入，不静默用新数据覆盖。unknown keys 保留与已知字段结构有效性要分开。

这些是当前未提交实现的预查提示；请自行复现并在报告里区分已证实缺陷、测试同步错误和未复现项。完成原合同并交付固定候选SHA后停止，仍由独立QA验收。
