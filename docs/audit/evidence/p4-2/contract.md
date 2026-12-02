# P4.2 / attempt 1 / Worker 合同

- repository/base/branch/worktree: 本仓库；7720b60350d37ffc9618790e630b3151fe87fb03；audit/p4-2；/tmp/diary-p42-worker。
- prerequisites: P4.1 技术与产品门禁 PASS；G02–G3 及 REPAIR-004 PASS。产品批准记录 docs/audit/evidence/p4-1/product-approval.md，维护者明确回复“批准。”。不再请求这些决定的确认。
- objective/audit IDs: TASKS.md Phase 4 / A06、A07；实现每字段来源、所有权与天气归档生命周期。严格按 docs/audit/designs/phase-4-provenance-draft.md 和 phase-4-decision-brief.md 的已批准推荐选择。
- current baseline: REPAIR-004 已实际集成并验证 190 项测试；设计中“运行中/待批准”为审查时历史背景。以当前 STATE/批准记录为准，不重复修既有回滚竞态。

## 范围与权限

允许现有文件：src/types.ts、src/settings.ts、src/main.ts（新入口/依赖接线与最小设置适配，保留190测试中的版本/队列保护）、src/core/noteProcessor.ts、src/core/settingsValidation.ts、src/core/cityCache.ts（只读身份接口，不改旧缓存格式/迁移策略）、src/api/openMeteo.ts（实际路由/地点当地日元信息适配，不改端点、范围/校验/队列行为）。
允许按需要新建：src/core/provenance.ts、src/core/provenanceHash.ts、src/core/provenanceLifecycle.ts。
测试允许：test/provenance.test.ts、test/provenance-lifecycle.test.ts、test/note-provenance.test.ts、test/main-provenance.test.ts；test/harness/{clock,fixtures,syntheticVault}.ts、test/stubs/obsidian.ts 的最小支持；既有 write-safety/main-settings/settings-validation/open-meteo/city-cache 测试的必要新增断言。不得放宽旧断言。
禁止修改：AQI算法 src/core/aqi.ts、requestQueue、Phase5调度/取消/模板触发/批量预览、已有用户模板语义、命令ID与中文默认属性、城市缓存持久格式/重载策略、原任务书/调度STATE/QUEUE、集成分支、包依赖/锁文件（如确有必要先报告，不擅加依赖）。不得 push/发布，不操作真实 Vault，不访问实时天气/地理编码 API。Python仅uv。
P4.3 负责 settingsSchemaVersion 迁移、显式旧字段采用/预览/回滚UI与正式文档；P4.2 不提前实现或伪称完成那些内容。字段 provenance 的 previous 数据与回滚所需纯函数可先建立。

## 已批准行为（不可自行重选）

1. provenanceEnabled=false；provenanceKey=diary_weather_meta 可改名且与四字段键互异/非空/危险键校验。天气归档开关 false，AQI自动更新 false 且归档可用性不明时不自动更新。开启选项须在设置页可发现、可关闭；关闭时不创建/删除/改写已有元信息，保留旧填充行为。
2. 开启后新写入/显式force刷新成功的字段，在同一 processFrontMatter 事务写值与对应 observed 来源。已有非空无来源字段归用户，不补记录；单项写入只为该项写记录。source实际端点、model=null、CAMS为模型瞬时估算；AQI标准/coverage复用真实AqiResult，不编造模型。
3. identity=SHA-256(canonical(cityIdentityKey(record)+timezone))；不在笔记或日志保存明文坐标/原始identity字符串。resolveCachedCity目前丢provider等字段，新增稳定身份查询/解析合同而不破坏旧缓存读取。SHA-256原生WebCrypto优先、纯TypeScript等价后备，无Node运行时依赖，已知答案/Unicode/长字符串/无crypto向量。
4. namespace碰撞、损坏、foreign writer、更高schema：整篇conflict且不写地点/天气/AQI/元信息；尽量在请求前识别。保留命名空间及每字段记录未知键，不通过对象展开危险键污染原型。
5. 值/元信息/配置/日期/地点/文件身份均参与快照与回调内复验；同步别处改元信息不能产生孤立记录。精确值比较，空白编辑也不得自动覆盖。force仍不覆盖请求窗口内新编辑或非文本值。
6. 天气state按实际route和地点日界：未来forecast；当日及T-5内provisional；archive historical-model；T-6才有归档资格。AQI按已批准日期策略分类但不声称最终稳定/官方实测。fetchedAt为接受响应时UTC，不能取设备当地日期代替地点日界。
7. 天气自动归档仅更新确属插件、当前精确值/日期/地点身份/模板仍匹配的forecast/provisional记录。默认城市正常填充把地点补入后视为已固定，不要求地点继续为空；改默认城市不应阻断已固定笔记。自动更新无缓存身份时跳过，不静默地理编码。
8. 最小可操作触发按设计4.4.4：提供单笔记命令/路径，经现有文件对象锁，只有启用对应开关才按资格更新。不要添加定时器、扫描旧笔记、batch强刷或note-open触发（这些不在本任务）。保留已有手动填充与force命令语义。新入口必须有测试证明实际可调用，不只暴露未接线纯函数。
9. 归档成功：值+record同事务，previous仅一层且不递归previous/pending；未知键保留，state变historical-model，重复执行不重复请求/重写。失败：保留旧值/来源，安全条件仍满足时只记脱敏pending原因与UTC时刻；冲突、配置变更、元信息已变时不得为了写pending绕过快照保护。结果状态必须准确反映值/元信息是否实际写入。
10. 旧字段采用留P4.3；定义类型时保留 observed/adopted-match 区别和缺标记=不可信。不要用值相等伪造旧字段原始来源。D9批准保留既有会话级缓存回滚/重载，不引入持久标记；P4.3再实现已审配置协议。

## 实施与验收

先核实实际文件/基线，列最小计划；先写真实失败回归再实现并保存before日志（不使用不存在API导致的编译错误冒充业务反例）。新功能可先用测试失败证明未实现，但明确区分测试入口缺失/行为缺失。使用合成Vault/假时钟/deferred，不触碰真实数据。
覆盖设计矩阵 P4.2 对应 A1-A7、B1-B10、C1-C12、D1-D9、F1/F2/F6/F7，以及未知键、安全键、raw空白编辑、namespace同步竞态、配置修改/文件改名、两接口独立失败、metadata-only pending准确报告。
额外关注：Date与ISO经YAML往返仍可读取；metadata malformed不能宽松地当用户授权；template/identity hash在crypto无效或缺失时仍强身份；回调内不await；路由来源来自实际请求而不是请求结束后的日期推测。
运行 npm ci、npm run typecheck、npm test、npm run build；记录真实退出码/数量、main.js SHA256与bundle仅依赖obsidian检查。不要重复无理由跑同一测试，也不得吞掉异常或削弱断言。

## 交付

全部日志/报告到 /tmp/diary-p42-evidence/：tests-before.txt、npm-ci.txt、typecheck.txt、tests.txt、build.txt、main.js.sha256、report.md、result.json。report列设计条款/矩阵覆盖、未实现但属于P4.3的范围、残余风险、回滚说明。只在audit/p4-2提交允许路径候选，最终提交完成后不再amend已交付候选。
result.json: task_id=P4.2、attempt=1、base_sha、candidate_sha、status CANDIDATE_READY|FAILED|BLOCKED、changed_files、checks[{command,exit_code,result,evidence}]、acceptance、findings、decisions_required。未执行exit_code=null；作者无最终PASS权。完成后停止，由上游派独立QA。若允许路径不足，先报告具体必要性；不要自行扩大。
