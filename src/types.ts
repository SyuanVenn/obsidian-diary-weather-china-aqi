/** 城市坐标。savedLocations 以用户输入的城市名（或设置里的默认城市）为键。 */
export interface CityLocation {
	name: string;
	lat: number;
	lon: number;
	timezone: string;
}

/** Geocoding API 的候选结果，保留行政区与国家用于之后的城市搜索弹窗。 */
export interface GeoCandidate extends CityLocation {
	admin1?: string;
	country?: string;
}

/** 单日天气，数值已四舍五入为整数，与 weather.py 输出一致。 */
export interface WeatherData {
	code: number;
	condition: string;
	tmax: number;
	tmin: number;
}

export const POLLUTANT_KEYS = [
	"pm2_5",
	"pm10",
	"sulphur_dioxide",
	"nitrogen_dioxide",
	"carbon_monoxide",
	"ozone",
] as const;

export type PollutantKey = (typeof POLLUTANT_KEYS)[number];

/** AirQuality API 的逐小时数据，times 为 ISO 时间字符串。 */
export interface AirQualityData {
	times: readonly string[];
	series: Partial<Record<PollutantKey, ReadonlyArray<number | null> | null>>;
	units: Record<string, string>;
}

export interface PollutantDetail {
	concentration: number;
	iaqi: number;
}

/** 按 HJ 633-2012 聚合后的当日 AQI。 */
export interface AqiData {
	aqi: number;
	category: string;
	primaryPollutants: string[];
	pollutants: Record<string, PollutantDetail>;
}
