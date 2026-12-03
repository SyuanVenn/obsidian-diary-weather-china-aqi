# P4.2 independent QA + Reviewer / attempt 2

- candidate SHA: 7b7117fe8b31b984bc3c0e1db6bb314ba11f2573; task base: 7720b60350d37ffc9618790e630b3151fe87fb03; detached worktree: /tmp/diary-p42-qa2。
- role: 独立QA+Reviewer，非本候选实现者；只读tracked，禁止修改源码/测试/状态/提交/merge/push/release/真实Vault/实时API。新反例与日志仅 /tmp/diary-p42-qa2-evidence。npm依赖与ignored构建允许。Python仅uv。
- inputs: /tmp/diary-p42-contract.md；/tmp/diary-p42-r1-evidence/result.json；原TASKS Phase4；已批准brief与product-approval；canonical来源设计与实际源码。执行后停止，不调度下游。

## 验证与审查

1. 核实实际SHA/工作区和diff范围，记录所有变更。运行npm ci、npm run typecheck、npm test、npm run build，保存真实退出码/日志/main.js SHA256；确认无运行时Node依赖、包新增、队列或AQI算法越界。候选190项旧测试必须完整保留，文档/P4.3事项不能冒充已实现。
2. 按原设计A/B/C/D/F矩阵逐项核对P4.2范围，不能仅引用现有测试。独立合成反例应从实现者之外构建，证明核心安全语义。可复用harness但不要把作者测试文件直接import当独立证据。假时钟固定绝对UTC毫秒，比较设备时区不同时地点日界/来源/抓取时间。
3. 哈希：硬编码已知答案（空串/abc）、独立Node crypto仅在开发测试中对照Unicode/长字符串/实际身份；无crypto原生路径仍正确且不泄露明文coords/identity原串。身份包括provider、地区/国家/坐标以及timezone；旧providerId0、同名城市、默认城市写回后的固定地点均可复验。
4. 数据来源：weather实际forecast/archive端点不是请求结束后重猜；T-5/T-6边界；AQI模型/覆盖率/标准来自真实结果，model未知保持null。NA不写AQI记录，单项失败/部分缺项分别报告。metadata关闭不触碰已有namespace，也不改变旧字符串格式。
5. 安全：namespace字符串/数组/foreign writer/非法或未来schema/非法record结构不得宽松降级为“可写”；开启时整篇冲突，零写入（含地点），尽可能零外部请求。危险键/未知键/嵌套未知子键无原型污染，未知键不丢。日期/ISO经代表性YAML往返仍能读。
6. 事务：值与对应metadata同一次processFrontMatter；异步等待期间用户改值、仅改空白、日期/地点、设置/模板、namespace（含原地nested mutation）、文件改名/删除均需正确conflict，无孤立/陈旧record。force只能覆盖快照未变化的文本；0/false/复杂值不覆盖。设置版本保护与REPAIR-004不回退。
7. 所有权/归档：旧非空无record永不自动认领；record缺provenanceOrigin不是可信owned；value/hash/date/location/template任一不匹配跳过、不地理编码。开启天气归档后只更新forecast/provisional且到达T-6的匹配字段，historical-model重复执行无无意义请求。actual可操作单笔记命令经统一文件对象锁，默认不触发timer/batch/note-open扫描。用户能找到新设置并关闭。
8. 自动更新失败保留旧值，只在同一快照仍可写时记录脱敏pending；设置变更或namespace冲突不得为了pending绕过保护。成功previous恰好一层，清掉pending，不遗留伪造原始来源。metadata-only写入要准确报告，不能伪称天气/AQI值已写。AQI自动更新保持关闭，不能把历史CAMS值当最终观测。

## 上游预查提示（以最终候选重新核实，不预设结论）

- 将 hash 第一次调用用 deferred 挂起，在等待时改同名城市缓存坐标/时区并递增配置版本，或改名使用文件名日期的笔记，再释放。快照版本/文件身份/namespace canonical 必须在任何 hash await 之前固定；不能在异步摘要后才快照，从而接受旧日期或旧城市。
- 在 namespace writer/schemaVersion 合法的情况下放入 weather: {}、{fieldKey:...} 等 plain-object 畸形记录，而不只测试 weather 为字符串。核实正常填充/force不会把受损记录静默改造成插件拥有；字段源类型/coverage/standard 是否需要连贯校验。
- 对 namespace 的 nested object 原地修改（不替换顶层），核实源快照没有共享可变引用而漏掉同步冲突。

## 交付

输出 /tmp/diary-p42-qa2-evidence/verdict.json 与 report.md：verdict PASS|FAIL|BLOCKED、reviewed_sha、checks command/exit_code/result/evidence、逐项acceptance（含未实现而属于P4.3的清晰边界）、blocking_findings（最小独立反例/原任务条款/严重性/新回归或既有）、scope_violations、notes。未执行exit_code=null。不能虚构移动端/真实Obsidian/真实网络结果。发现缺陷仅报告，不自行修复。完整任务不因实现者声称PASS而放宽。

## Rework verification
Read /tmp/diary-p42-r1-contract.md and original independent /tmp/diary-p42-qa-evidence/verdict.json. Verify P4.2-QA-B1 and N1–N4 individually, rerun original13 acceptance+7 adversarial against THIS checkout (adapt absolute imports). Check source/type coherence does not reject valid records or create owner authority for missing adopted markers. Add independent malformed-known-field and valid current-YAML/optional-absent/previous/pending counterexamples beyond author coverage. Original 190 assertions cannot be weakened; 262 total author suite expected. Review entire P4.2 diff against7720b60 plus focused rework diff4c3d65a..7b7117f. Source fixes limited to validator/blank-location/disabled AQI UI/existing key-cap compatibility plus tests; do not demand P4.3 features prematurely. Worker-authored resolved claims do not establish PASS.
