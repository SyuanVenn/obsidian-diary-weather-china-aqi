# Diary Weather & China AQI

为 Obsidian 日记自动填充天气与中国国标空气质量指数（HJ 633-2012）的插件。

数据来自 [Open-Meteo](https://open-meteo.com/)，无需 API Key。所有网络请求通过 Obsidian 内置 `requestUrl` 发起，Frontmatter 读写通过 `processFrontMatter` 完成，支持桌面端与移动端。

## 功能

- 按笔记日期获取单日天气：天气状况、最低温、最高温。
- 按逐小时污染物浓度计算国标 AQI，并给分级与首要污染物。
- 自动识别日期：优先读取 Frontmatter 日期字段，其次按文件名日期格式解析。
- 自动识别地点：优先读取 Frontmatter 地点字段，为空时使用默认城市；未缓存的城市自动调用 Geocoding 并缓存。
- 历史日期自动切换归档接口，未来日期超出预报范围时直接提示，不发无效请求。
- 天气与 AQI 独立请求、独立降级，单边失败不会回滚另一边。
- 天气与 AQI 输出模板可自定义。
- 设置页提供日记文件夹路径补全、城市搜索弹窗，以及缓存城市的查看与删除。

## 命令

- **填充当前笔记的天气与 AQI**：仅写入为空的字段，保留已有值。
- **强制刷新当前笔记的天气与 AQI**：覆盖天气与 AQI，保留地点。

## 安装

1. 下载或构建得到 `main.js` 与 `manifest.json`。
2. 放入 vault 的 `.obsidian/plugins/diary-weather-china-aqi/` 目录。
3. 在 Obsidian 设置 → 第三方插件中启用。

## 开发

```bash
npm install
npm run build
```

`npm run build` 会先运行 `tsc -noEmit` 做类型检查，再由 esbuild 生成 `main.js`。

### 算法约定

- 日浓度聚合：PM2.5、PM10、SO2、NO2、CO 取当日 24 小时均值，有效小时数不足 18 时跳过；O3 取连续 8 小时滑动平均的最大值，有效小时数不足 8 时跳过。
- IAQI 使用分段线性插值并对结果四舍五入取整；超过最高断点时取最高档位上限。
- CO 返回单位为 µg/m³ 时转换为 mg/m³ 后再参与计算。
- AQI 取所有有效污染物 IAQI 的最大值，大于 50 时记录并列最大者为首要污染物。

## 数据源

- 地理编码：`https://geocoding-api.open-meteo.com/v1/search`
- 天气预报：`https://api.open-meteo.com/v1/forecast`
- 历史天气：`https://archive-api.open-meteo.com/v1/archive`
- 空气质量：`https://air-quality-api.open-meteo.com/v1/air-quality`

## 许可

MIT
