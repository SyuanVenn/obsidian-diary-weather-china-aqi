# P3.1 · 第一次执行 · Worker

- 本地分支 `audit/p3-1`，基线 `db75b57d519f2c5da6da36977d428d5191dc1791`。G02 在 `804140c2545eb2d8e1b30d175a8087b7d50db21a` 通过，102 项测试。验收见 [G02 记录](../../reports/g02.md)。
- 执行 A09/A11 中的 API 能力与响应校验部分，依据 `docs/audit/TASKS.md` 的 Phase 3 条目 1、2 和相关时区约束。只允许 `src/api/openMeteo.ts`、必要的同目录 API 校验或日期模块、`src/core/noteProcessor.ts` 的 API 调用与过期通用日期限制、必要的 `src/types.ts` 接口适配、API 回归测试及必要的 test harness/fixture 修改、`docs/audit/open-meteo-capabilities.md`。
- 根据天气预报、历史天气、空气质量和地理编码正式文档，记录来源、每接口日期范围、模型能达到的上下限与延迟、单位与时间标签、结构错误与无数据分类。举出文档承诺与地方模型覆盖之间的差别。API 最大预测跨度包含当天，不把 Air Quality 网关的最大参数值当作 CAMS 各域可用性保证。地理区域覆盖或延迟不确定时保留明示边界，由服务端正常无数据或错误结果决定。
- 按地点时区判定当地日期，移除天气与空气质量共用的设备时区未来 15 天门禁。天气与 AQI 独立判定日期范围并保持独立降级；避免发明显无效请求。城市解析和缓存身份留在 P3.3。对于上游固定偏移日界及 DST，验证可验证的偏移与当地日期；不能可靠对应的易歧义日期应明确降级并记录适用边界，不承诺实际 23/25 小时已变为中国标准 24 小时。保留无歧义地点的既有使用方式。
- 校验 HTTP 状态、返回 JSON 对象与错误包络、天气日数组、目标日期、数值和单位、空气质量时标/数组一致性/污染物与单位、地理编码形态/坐标/时区。允许正式格式中可缺的值及合理的局部缺测。按状态区分结构错误、无数据、HTTP 和其他传输错误。继续只允许硬编码 Open-Meteo HTTPS 路由，不记录原始 URL、坐标、城市查询或服务端原始内容。为 P3.2 保留机器可读 HTTP 状态和必要的 Retry-After 信息，不实现队列、自动重试、去重或取消。
- 官方来源为 [天气预报](https://open-meteo.com/en/docs)、[历史天气](https://open-meteo.com/en/docs/historical-weather-api)、[空气质量](https://open-meteo.com/en/docs/air-quality-api)、[地理编码](https://open-meteo.com/en/docs/geocoding-api)。仅访问文档，不请求实时数据接口，不操作真实 Vault。
- 先运行失败回归。覆盖天气与 AQI 不同日期范围、地点与设备跨日、DST 原则、畸形包络/数组/日期/坐标/单位、正常局部缺测或无结果，以及 HTTP 状态。执行 `npm ci`、`npm run typecheck`、`npm test`、`npm run build`，保存日志和前后差异，返回允许路径内提交 SHA。
- 禁止修改调度状态、集成分支、请求重试与队列、身份迁移、模板或 note 写入语义、真实数据、push 和发布。不能确定的产品政策需报告上游。完成后停止，由上游安排独立验收。
