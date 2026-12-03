# P3.1 独立资料核对

以下核对仅访问官方文档和开源服务端，没有发送数据请求。

- 天气预报最多 16 天，空气质量网关最多 7 天，均含当天。空气质量网关的范围不保证某个模型可提供远期数据。中国等非欧洲区域的 CAMS 全球模式约 5 天，历史覆盖公布为 2022 年 8 月起。欧洲另有 2013 年起的再分析。`past_days` 参数与显式日期的范围不同。 [天气预报](https://open-meteo.com/en/docs#api-documentation) · [空气质量数据源](https://open-meteo.com/en/docs/air-quality-api#data-sources)
- 官方服务端公开实现用 UTC 日期限制显式区间。天气归档最低 1940-01-01，空气质量最低 2013-01-01，预报近期回溯另有限制。地点日期和网关上限可能在跨午夜时不同。 [服务端日期范围](https://github.com/open-meteo/open-meteo/blob/236b8fd9f761eb20a0435cec677248d7726c80a0/Sources/App/Controllers/ForecastapiController.swift#L182-L275)
- ERA5/ERA5-Land 通常延迟 5 天。2017 年起的 ECMWF IFS 每 6 小时更新，文档未注明延迟。插件继续使用原有近期预报与较早归档的路由策略，不能从路由推断某天一定有数据。 [历史天气数据源](https://open-meteo.com/en/docs/historical-weather-api#data-sources)
- 文档说明日界采用请求时刻的固定偏移。公开实现实际读取时还会把非整小时偏移向整小时截断。应覆盖上海跨午夜、纽约夏令时切换及实际历史日期偏移与响应偏移不一致。 [服务端时间区间](https://github.com/open-meteo/open-meteo/blob/236b8fd9f761eb20a0435cec677248d7726c80a0/Sources/App/Helper/ForecastapiQuery.swift#L386-L442)
- 成功响应包含时区、偏移、单位、时间数组和长度对齐数据列。模型缺测为 `null`。地理编码可省略可选空字段，也可返回空行政区名。 [JSON 输出](https://github.com/open-meteo/open-meteo/blob/236b8fd9f761eb20a0435cec677248d7726c80a0/Sources/App/Helper/Writer/JsonWriter.swift#L69-L172) · [地理编码响应](https://open-meteo.com/en/docs/geocoding-api#json-return-object)
