/** WMO 天气码中文映射，与 weather.py 保持一致。 */
export const WEATHER_CODES: Readonly<Record<number, string>> = {
	0: "晴",
	1: "大部晴",
	2: "多云",
	3: "阴",
	45: "雾",
	48: "雾凇",
	51: "小毛毛雨",
	53: "毛毛雨",
	55: "大毛毛雨",
	56: "冻毛毛雨",
	57: "强冻毛毛雨",
	61: "小雨",
	63: "中雨",
	65: "大雨",
	66: "冻雨",
	67: "强冻雨",
	71: "小雪",
	73: "中雪",
	75: "大雪",
	77: "雪粒",
	80: "小阵雨",
	81: "中阵雨",
	82: "大阵雨",
	85: "小阵雪",
	86: "大阵雪",
	95: "雷雨",
	96: "雷雨伴小冰雹",
	99: "雷雨伴大冰雹",
};

/** 未命中映射时降级为「天气码{code}」。 */
export function describeWeatherCode(code: number): string {
	return WEATHER_CODES[code] ?? `天气码${code}`;
}
