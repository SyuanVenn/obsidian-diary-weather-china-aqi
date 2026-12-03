# 上游数据源、署名与服务条款说明

本文档区分**上游数据许可/署名/服务条款**与**本插件自身代码许可证**，并记录对 Open-Meteo、CAMS 与 GeoNames 一手官方页面核验的事实。本插件当前默认不需填写 API Key 即可使用，但这**不代表**无限制使用或已获商业 API 授权；本插件自身代码已按维护者批准采用 **MIT** 许可证（见根目录 [LICENSE](../LICENSE)，`Copyright (c) 2026 SyuanVenn`，公开作者 `SyuanVenn`），但该代码许可仅适用于本插件客户端源码，不改变任何上游 API 数据许可与服务条款。

## 1. 三个不同层面的法律与许可边界

1. **上游 API 数据许可与署名要求（CC BY 4.0 等）**：由 Open-Meteo、Copernicus（CAMS / C3S）及 GeoNames 等数据提供方规定，约束插件及用户对所获取气象、空气质量与地名数据的使用与署名。
2. **Open-Meteo 服务端源码许可（AGPLv3+）**：约束 Open-Meteo 服务端软件本身的修改、分发，以及通过计算机网络向用户提供修改版服务端远程交互服务时的对应源码提供义务（见 GNU AGPLv3 第 13 条）；该服务端许可独立于 API 数据的 CC BY 4.0 许可，也不决定本插件客户端源码的许可证。
3. **本插件源码许可证（已批准 MIT）**：维护者已正式批准采用 **MIT** 许可证（`Copyright (c) 2026 SyuanVenn`，公开作者 `SyuanVenn`），仓库根目录已补齐标准 [LICENSE](../LICENSE) 全文并与 `package.json`（`"license": "MIT"`）及 `manifest.json` 保持一致。该 MIT 许可仅覆盖本插件客户端源码，不取代或放宽上游 Open-Meteo API 数据的 CC BY 4.0 许可、免费端点的非商业使用限制，也不影响 Open-Meteo 服务端的 AGPLv3+ 许可边界。

## 2. 官方一手来源核验记录

| 对象 | 官方来源 URL | 检索时间（UTC） | HTTP 状态 | 核验摘要 |
| --- | --- | --- | --- | --- |
| Open-Meteo 使用条款与隐私 | https://open-meteo.com/en/terms | 2026-12-02T17:36:29Z | 200 | 免费 API **仅限非商业用途**；速率限制 `< 10,000` 次/日、`5,000` 次/小时、`600` 次/分钟（对比表另列 `300,000` 次/月）；须接受 CC BY 4.0；不保证准确性、完整性与持续可用性，Open-Meteo 免责并保留封禁滥用应用/IP 权利。 |
| Open-Meteo 许可与上游来源 | https://open-meteo.com/en/licence | 2026-12-02T17:36:29Z | 200 | API 数据按 **CC BY 4.0** 提供，须给出适当署名、提供许可链接并说明任何修改，不得暗示背书；示例署名包含 `Weather data by Open-Meteo.com` 链接。Open-Meteo 服务端代码为 AGPLv3+。上游来源包含多国气象局（DWD、ECMWF、NOAA NCEP、CMA 等）、C3S、CAMS 及 GeoNames。 |
| Open-Meteo 商业方案与定价 | https://open-meteo.com/en/pricing | 2026-12-02T17:36:31Z | 200 | 商业用途或更高调用配额需订阅付费 API（使用专用域名 `customer-api.open-meteo.com` 与 `apikey` 参数）或自行托管开源服务端；CC BY 4.0 署名要求同样适用于付费获取的数据。 |
| Open-Meteo 天气预报 API 文档 | https://open-meteo.com/en/docs | 2026-12-02T17:36:30Z | 200 | `/v1/forecast` 自动拼接/优先选用高分辨率数值预报模式（`best_match`），全球骨干含 ICON、GFS、IFS 等；属于数值模式输出并内插/对齐到小时或日序列。 |
| Open-Meteo 历史天气 API 文档 | https://open-meteo.com/en/docs/historical-weather-api | 2026-12-02T17:36:30Z | 200 | `/v1/archive` 整合 ERA5（1940 起，0.25°）、ERA5-Land（1950 起，0.1°）及 ECMWF IFS（2017 起，9 km）再分析/模式数据；要求注明 C3S 归属（*Generated using Copernicus Climate Change Service information*）及对应数据集引用。 |
| Open-Meteo 空气质量 API 文档 | https://open-meteo.com/en/docs/air-quality-api | 2026-12-02T17:36:31Z | 200 | `/v1/air-quality` 基于 CAMS 欧洲预报/再分析（0.1°/~11 km）与 CAMS 全球大气成分预报（0.4°/~45 km，3 小时原始步长）；文档明确要求所有用户对 **CAMS ENSEMBLE data provider** 与 **Open-Meteo** 给出清晰署名。 |
| Open-Meteo 地理编码 API 文档 | https://open-meteo.com/en/docs/geocoding-api | 2026-12-02T17:36:30Z | 200 | `/v1/search` 地点数据基于 **GeoNames**（CC BY），文档要求署名 GeoNames。 |
| Copernicus ADS 全球 CAMS 数据集 | https://ads.atmosphere.copernicus.eu/datasets/cams-global-atmospheric-composition-forecasts?tab=overview | 2026-12-02T17:38:52Z | 200 | 标注 **CC-BY licence**、DOI `10.24381/04a0b097`，说明其为基于物理与化学方程及排放边界条件的全球大气模式预报，非地面站点直接实测。 |
| ECMWF CAMS 区域空气质量文档 | https://confluence.ecmwf.int/display/CKB/CAMS+Regional%3A+European+air+quality+analysis+and+forecast+data+documentation | 2026-12-02T17:38:48Z | 200 | 要求按 Copernicus 产品许可给出清晰可见署名并引用具体数据集，且说明多模式集合/再分析特性与适用边界。 |
| GeoNames 官网 | https://www.geonames.org/ | 2026-12-02T17:38:56Z | 200 | 地理地名数据库主页，供 Open-Meteo Geocoding API 索引并赋予唯一数字 ID。 |
| GeoNames 国家数据导出 | https://download.geonames.org/export/dump/ | 2026-12-03 | 200 | 按国家提供地名 dump；插件内置索引从 `CN.zip` 的 `CN.txt` 生成。GeoNames 数据按 **CC BY 4.0** 提供，须署名；衍生索引的生成脚本、快照哈希与裁剪规则见 [城市与行政区搜索](city-search.md)。 |

## 3. “免 API Key”与商业使用限制

- **免 API Key ≠ 无限制 / 可商用**：本插件当前调用的公开端点无需用户申请或填写 API Key，仅因为使用的是 Open-Meteo **免费非商业层级**。
- 根据 Open-Meteo 官方《Terms of Use》：
  - 免费端点**仅允许非商业用途**（如个人用途、非营利开源应用且无订阅/广告等），并受限于单 IP/应用级别的频率上限（`< 10,000` 次/日、`5,000` 次/小时、`600` 次/分钟、`300,000` 次/月）。
  - 商业产品、含付费订阅/广告的服务或商业实体内部未公开研究等属于**商业用途**，须向 Open-Meteo 购买商业订阅（`customer-api.open-meteo.com`）或依据 AGPLv3+ 许可条款自托管开源服务端（若对服务端作出修改并提供远程网络交互服务，须履行 AGPLv3+ 对应源码提供义务）。
- 本插件当前**未实现**商业 API Key 输入、付费代理或自托管端点配置；文档仅客观披露上述上游条款与当前代码事实，不涉及商业化产品策略变更。若未来计划新增商业付费或自托管配置，须由维护者另行立项决策。

## 4. 数值模式数据与官方监测站实测的区别

- **天气数据**：预报与历史归档均来自数值气象模式或再分析网格产品（如 ECMWF IFS、DWD ICON、NOAA GFS、ERA5 / ERA5-Land），坐标对应网格单元或插值输出，与用户所在位置气象站的局部实测可能存在偏差。
- **空气质量（AQI）数据**：来自 **Copernicus Atmosphere Monitoring Service (CAMS)** 数值模式（中国及亚洲区域通常使用约 45 km 网格、原始 3 小时步长的 CAMS 全球大气成分模式输出），经 Open-Meteo 对齐为逐小时序列后，由本插件在本地按中国 HJ 633-2026 / HJ 633-2012 规则进行修约、滑动窗口与 IAQI 聚合。
- 因此，插件生成的 AQI 为**基于 CAMS 模式瞬时值的本地计算估算值**，**不是**中国生态环境部 / 中国环境监测总站地面监测站点的实测小时均值或官方空气质量日报。

## 5. 建议署名文本（供展示于 README 与发布页）

根据 CC BY 4.0 及 Open-Meteo / CAMS / C3S / GeoNames 一手文档要求，应在 [README.md](../README.md) 及插件发布说明中保留以下规范署名（本插件代码许可证为 [MIT](../LICENSE)，与下列上游数据署名与服务条款边界相互独立、同时适用）：

> **数据来源与署名（Attribution）**
> - 天气预报、历史天气、空气质量与地理编码接口由 [Open-Meteo.com](https://open-meteo.com/) 提供（数据基于 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可；免费公开接口仅限非商业用途）。
> - 空气质量数据包含 **Copernicus Atmosphere Monitoring Service (CAMS)** 信息（CAMS ENSEMBLE data provider / [Copernicus ADS](https://ads.atmosphere.copernicus.eu/)，CC BY，DOI: `10.24381/04a0b097`）；本插件在本地依据中国国家标准（HJ 633-2026 / HJ 633-2012）将 CAMS 模式逐小时结果聚合计算为日 AQI，已对原始数据作单位换算与统计加工，非官方地面监测站实测值。
> - 历史天气数据包含 **Copernicus Climate Change Service (C3S)** 信息（ERA5 / ERA5-Land / ECMWF IFS）。
> - 城市搜索与内置省/市/区县行政区索引使用 [GeoNames](https://www.geonames.org/) 数据（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）；内置索引由 GeoNames CN dump 生成，仅保留省级至县级的名称、坐标、时区与 GeoNames ID，并作行政区后缀归一化与名称裁剪。
