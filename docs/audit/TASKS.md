# 分阶段任务书

本文件配合 AGENTS-remediation.md 使用。文件名和类型名均为建议；Agent 先核实 checkout 再选最小改动。不要求为每个建议新建一个模块。

## Phase 0 — 基线与测试基础（先执行）

1. 记录 git status --short、git rev-parse HEAD、git log -1、git ls-files、node/npm 版本，核实 package.json、lockfile、manifest、versions、PRD、README、src、weather.py。
2. 建立问题台账 A01–A17：路径/行号、复现步骤、证据、影响、状态。检查 Python 脚本是否仍受支持、是否共享用户字段、是否绕过 Obsidian 写入保护；确认其维护策略，禁止静默删除。
3. npm ci、npm run build；记录原始失败，不先修业务。增加开发专用测试框架和 typecheck/test 脚本，固定依赖，复用构建工具；模拟 Obsidian 的 requestUrl/processFrontMatter、时间与文件事件。测试默认离线且不读实际 Vault。
4. 建立 synthetic fixtures、fake clock、deferred promise、临时 Vault 及基线测试：已有字段保留、强制刷新语义、天气/AQI 独立失败、模板输出。记录架构与 data flow。
5. 交付 docs/audit/baseline.md、issue-register.md、测试配置。门禁：可重复运行测试和构建；若基线失败须说明，不进入依赖任务。

## Phase 1 — AQI（A01/A02/A03）

主要范围 src/core/aqi.ts、types、必要的数据适配、测试；不要改调度/UI。核对正式标准：HJ 633—2026 https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/jcffbz/202602/t20260225_1144441.shtml；HJ 663—2026 https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/jcffbz/202602/t20260225_1144459.shtml；GB 3095—2026 https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqhjzlbz/202602/t20260225_1144419.shtml；核对 GB/T 8170 正式修约规则以及旧标准原文。
1. 将算法版本、断点、单位、浓度修约、IAQI 取整、越界策略独立为纯函数/表。不要把 GB 3095 的未来过渡限值直接当 HJ 633 表3断点。新版从 2026-03-01 起生效。历史日期默认按当日标准是产品策略，不是标准强制。旧算法也须复核，无法确认的历史区间明确标为不支持。
2. 新版日均断点（IAQI 0/50/100/150/200/300/400/500）：PM2.5 0/35/60/115/150/250/350/500；PM10 0/50/120/250/350/420/500/600；SO2 0/50/150/475/800/1600/2100/2620；NO2 0/40/80/180/280/565/750/940；CO 0/2/4/14/24/36/48/60（mg/m³）；O3 日最大8小时 0/100/160/215/265/800（高于800按IAQI 300）。非 CO 单位 μg/m³。正式表3复核后落地。标准未明确覆盖的异常/极端输入不可自行宣布符合标准；记录策略及测试。
3. 正规化带时间戳的小时数据；保持缺测空位；检测重复、跨日、乱序、长度不一致；时区以目标地点和明确日界为准，确认 API 小时样本是瞬时值还是均值、时间标签含义，不能冒充实测小时均值。CO 按响应单位换算，不猜单位。非有限/负数无效，0 是有效数值。
4. 新版日均项目至少20个有效小时；臭氧自然日17个连续8小时窗口，单窗口至少6个有效小时，日最大值至少14个有效窗口；不足14而日最大8小时浓度超过适用浓度限值时按 HJ 663 6.1.2 例外处理。注明所选限值与依据，区分模型近似。标准修约后的浓度用于插值；IAQI 向上取整，测试浮点边界与并列首要污染物。
5. 新版缺失污染物：完整时计算最大IAQI；缺失且最大IAQI>100时允许部分结果并标注缺项；缺失且最大IAQI<=100时 AQI NA；全缺无 AQI。不套用没有三年监测证据的5.3.2例外。预测采用同等保守规则是插件策略，注明与日报规定区别。
6. 输出结构化结果：value nullable, standard, coverage, missing, primaryPollutants, perPollutant, source/quality；不把NA写成0。接入层保留旧模板行为，模型估算声明清晰。Python若继续受支持，使用共同测试向量并实现等价逻辑；若计划弃用，需维护者批准并隔离入口。
验收：所有断点及±边界、75 PM2.5→114（新版）、CO单位、0、NaN、Infinity、负值、臭氧5/6个有效小时、13/14个有效窗口及超限例外、缺失时100/101、全缺、并列污染物、2026-02-28/03-01、跨日/错位/重复；旧版与新版分别测试。不得使用生产函数自身生成期望值。

## Phase 2 — 写入安全（A04/A05/A08/A13）

范围 settings.ts、noteProcessor.ts、types、main 最小必要适配。1. 校验配置字段非空、互异、防特殊对象键（__proto__/constructor/prototype）、运行时类型、路径、模板、经纬度与时区；错误明确提示且禁止写入，保留原始配置供修复。2. 将处理拆成读取快照→网络查询→计划写入→提交；快照包括文件身份、日期/地点解析结果、配置版本、目标属性原值。3. 在 processFrontMatter 同一回调内重新验证当前来源与目标属性，冲突时不写；force 只授权覆盖目标天气/AQI，不授权覆盖等待期间的新用户修改。笔记删除/重命名有明确跳过策略；重命名影响文件名解析时一定冲突。4. 区分 absent/空字符串/null 与 false/0/复杂值，不覆盖非空值或非预期类型。天气/AQI 独立结果；地点写入须与确定地点一致。5. 同一文件任务互斥（覆盖所有入口）；区分 success/partial/unchanged/failed/conflict/busy/cancelled，附每字段结果。6. 测试真实或代表性 YAML round-trip；不得声称 processFrontMatter 保证字节级格式不变；正文保持不变。
验收：重复/空/危险键配置、恶意或畸形保存配置、用户中途改日期/地点/目标、文件删除/重命名、双任务并发、force 冲突、两个API全失败、单项成功、0字段、YAML注释/特殊字符。报告必须准确反映写入情况。

## Phase 3 — 网络与地点（A09/A11）

范围 openMeteo.ts、地理编码 UI、types、配置迁移接口。1. 对照 https://open-meteo.com/en/docs/air-quality-api 和 https://open-meteo.com/en/docs/historical-weather-api 以及天气/地理编码官方文档，建立独立 API capability 表（来源、支持日期、滞后、时区、单位、错误）。不得用同一未来15天限制，也不猜测所有历史都可用。2. 校验 HTTP、响应对象、error/reason、单位、日期、数组长度、坐标、有限数；结构错误与无数据分开。3. 全局有限并发队列，初始建议1–2个请求；按实际配额限制速率，429/Retry-After优先，有限退避+抖动，400不重试。底层不支持 abort 时只取消逻辑任务，不声称取消网络；超时未结束请求仍计入限额，必要时熔断。4. 请求去重、有限 TTL/LRU、失败不作永久缓存。5. 城市缓存采用 provider ID+地区/国家/坐标，别名独立；多候选人工选定，后台无交互时跳过；旧缓存冲突不自动覆盖，迁移可恢复。6. 日界使用地点时区，处理设备时区不同/夏令时；明确仅支持中国时区还是一般全球时区。所有 API 仍 HTTPS 白名单，无任意 URL、日志不含私密信息。
验收：HTTP400/429/500/timeout、Retry-After日期和秒、并发上限、迟到响应、不同 API 日期支持、畸形 JSON、同名城市、旧缓存、设备跨日、夏令时策略。

## Phase 4 — 来源与生命周期（A06/A07）

1. 在不改变用户现有天气/AQI字段格式的前提下，设计每字段 provenance：value snapshot/hash、date、location identity、source/model、standard、fetchedAt、state、coverage。默认建议在有命名空间的可配置属性中持久化（或有明确同步语义的本地存储）；碰撞检测。2. 区分 forecast、provisional、historical-model、manual/legacy-unknown；历史模型仍不是实测，归档日期不等于官方观测。3. 自动更新默认关闭；只更新明确由插件写入、当前值仍与记录一致、已到归档可用时间的临时值；归档 API 失败保留旧值并标为待更新。4. 旧笔记不批量重写，不推测旧字段来源；显式用户授权、预览、仅限目标文件后可迁移。5. 区分天气预报归档与空气质量模型历史可用性，来源记录和日志不泄露私密数据；配置迁移 schemaVersion 幂等、保留未知键。6. 文档标注 CAMS 模型估算，非监测站官方 AQI。
验收：当天早晨→次日→历史可用、归档延迟、预报与历史不同、用户手改后绝不自动覆盖、旧笔记不动、重复迁移、迁移失败保留旧配置、来源准确。

## Phase 5 — 调度与取消（A10/A12）

1. 调度器统一手动/自动/批量入口，任务具有 generation/cancellation token；在每个 await 之后、排队前、processFrontMatter 回调内验证取消状态；插件卸载时取消队列、定时器、事件与未来写入。不能撤销已完成写入，需明确报告。2. 新建文件触发等待 metadata changed + 有界去抖/超时；不把固定延迟或 cache 存在当作模板完成保证。只在日期/地点稳定、必要属性齐备时写入；不能判断时跳过，允许手动重试。3. 批量 dry run 列路径/日期/地点/拟更新字段/请求估算/冲突；dry run 不发外部请求，执行前再次检查快照。4. 用户可取消、进度准确、错误细分；按文件独立提交，默认不全量强刷。5. 路径严格限定目标目录和 markdown；空目录配置保持现有语义。测试用假时间和 deferred promises，卸载后等待中的任务不能再修改笔记。
验收：取消前/中/提交后、卸载重载、模板慢写、重复 create/change、多个触发、目录边界、批量部分失败、取消后统计与已完成写入准确、1000条合成任务资源有界。

## Phase 6 — 隐私、CI、发布（A14–A17）

1. README/PRD/隐私文档一致：发送城市名、坐标、日期、时区、连接元数据；何时请求、批量风险、缓存位置/清除；不发送正文、不遥测须以源码验证。2. Open-Meteo/CAMS 署名与服务条款核实；无权自行选择代码许可证，维护者决定。补 manifest 作者、版本与最低版本，校验 versions.json；独立 Python 脚本若保留，文档和测试同步。3. CI: npm ci→typecheck→test→build→依赖扫描；最小权限 contents:read、锁定第三方 action SHA、避免不可信 PR 读取 secrets、发布工作流独立。记录 npm audit 实际结果、区分开发/运行依赖，不执行 npm audit fix --force。4. 用干净目录及锁文件构建、记录产物 SHA256、依赖和 Node 版本；验证没有 Node 专属 API、没有无关 bundle。5. 依据 https://docs.obsidian.md/plugins/releasing/submit-plugin 检查发布附件 main.js、manifest.json、styles.css（如使用）、版本标签、许可证。发布前需维护者批准。
验收：CI 真正运行并通过、依赖风险记录、文档准确、发布产物与源码可追溯，未实测移动端不得宣称完全兼容。

## Phase 7 — 独立审查与发布门禁

Reviewer 不修改实现：从 clean checkout 运行测试/build，审阅所有 diff；对照 A01–A17 台账，逐条判 PASS/FAIL/BLOCKED/NA，验证标准 fixture、写入原子检查、超时/取消、旧配置和笔记保护、Python 入口策略、网络/隐私。使用合成 Vault 演练升级、取消、降级：旧版到新版、回滚插件及配置、恢复已修改字段（只在当前值仍匹配插件写入时），不覆盖升级后用户编辑。桌面和 iOS/Android 实机测试由有设备人员签字；未完成标 BLOCKED（针对相应平台发布）。发布候选版无未解决 P1、无未经授权的数据迁移、无已知未处置高风险漏洞。版本/许可/公开发布由维护者批准。最终提供 SHA、测试日志、证据、残余风险及回滚手册。
