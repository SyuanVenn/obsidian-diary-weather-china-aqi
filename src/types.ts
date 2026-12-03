/** 地理编码提供方标识。城市记录以提供方 ID 为身份来源。 */
export const CITY_PROVIDER = "open-meteo-geocoding";

/**
 * 城市坐标。savedLocations 仍以用户输入的城市名（别名）为键，作为旧版读取镜像。
 * provider/providerId/admin1/country 只在显式选择或新写入时存在。
 */
export interface CityLocation {
	name: string;
	lat: number;
	lon: number;
	timezone: string;
	/** 记录来自哪个提供方；缺省表示旧缓存或手工写入。 */
	provider?: string;
	/** 提供方城市 ID（Open-Meteo 地理编码即 GeoNames ID）。 */
	providerId?: number;
	admin1?: string;
	country?: string;
}

/** 城市缓存记录：身份由 provider + providerId + 地区/国家 + 坐标共同确定。 */
export interface CityRecord extends CityLocation {
	provider: string;
	providerId: number;
}

/** 迁移前快照，用于失败回滚。 */
export interface CityCacheSnapshot {
	savedLocations: Record<string, CityLocation>;
	cityRecords: Record<string, CityRecord>;
	cityAliases: Record<string, string>;
	cityCacheVersion: number;
}

/** Geocoding API 的候选结果，保留行政区与国家用于之后的城市搜索弹窗。 */
export interface GeoCandidate extends CityLocation {
	/** GeoNames 提供方 ID；缺失或非法时整条响应按解析失败处理。 */
	id: number;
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

export type AqiStandard = "HJ 633-2026" | "HJ 633-2012" | "unsupported";

export type PollutantAqiStatus = "valid" | "missing";

export interface PollutantAqiResult {
	label: string;
	/** 已按适用标准修约的浓度；不可用时为 null。 */
	concentration: number | null;
	iaqi: number | null;
	status: PollutantAqiStatus;
	validHours: number;
	expectedHours: number;
	/** 仅 O3：有效 8 小时窗口数。 */
	validWindows?: number;
	expectedWindows?: number;
	/** 缺失/降级原因，便于接入层说明。 */
	reason?: string;
}

export interface AqiCoverage {
	expectedHours: number;
	o3ValidWindows: number;
	o3ExpectedWindows: number;
}

export interface AqiQuality {
	outOfOrder: boolean;
	duplicateHours: number;
	invalidTimestamps: number;
	crossDayValues: number;
	lengthMismatch: boolean;
	negativeValues: number;
	invalidValues: number;
	unitIssues: string[];
	/** Open-Meteo 的空气质量小时值是模式瞬时值，不是实测小时均值。 */
	providerSampleType: "instantaneous-model";
}

/** 按适用国标计算后的当日 AQI。value 为 null 表示 AQI 不可用（NA）。 */
export interface AqiResult {
	value: number | null;
	standard: AqiStandard;
	category: string | null;
	primaryPollutants: string[];
	missing: string[];
	perPollutant: Record<string, PollutantAqiResult>;
	coverage: AqiCoverage;
	quality: AqiQuality;
	source: "open-meteo-cams-model";
	notes: string[];
}

/* --------------------------------------------------------------------------
 * Phase 4 provenance（字段来源）
 * 这些类型只描述写入笔记 Frontmatter 的持久化结构；不包含明文坐标。
 * ------------------------------------------------------------------------ */

export type ProvenanceState = "forecast" | "provisional" | "historical-model";

export type ProvenanceOrigin = "observed" | "adopted-match";

/** 地点身份：alias 是请求时使用的地点文本/默认城市名；identity 是带时区的 SHA-256 摘要。 */
export interface ProvenanceLocation {
	alias: string;
	/** 请求解析时的来源，不是“字段当前是否仍为空”。 */
	resolvedFrom: "note" | "default";
	name: string;
	provider: string;
	providerId: number;
	admin1?: string;
	country?: string;
	timezone: string;
	identity: string;
}

/** 能诚实写出的来源事实。model 恒为 null：响应未报告具体模型。 */
export interface ProvenanceSource {
	provider: "open-meteo";
	endpoint: "forecast" | "archive" | "air-quality";
	dataset: "weather" | "cams";
	model: null;
	sampleType: "daily-model" | "instantaneous-model";
	measurement: "model";
}

export interface WeatherProvenanceCoverage {
	kind: "weather-daily";
	expectedDays: 1;
	validDays: 1;
	fields: string[];
}

export interface AqiProvenanceCoverage {
	kind: "aqi-daily";
	expectedHours: number;
	o3ValidWindows: number;
	o3ExpectedWindows: number;
	missing: string[];
	perPollutant: Record<
		string,
		{ validHours: number; expectedHours: number; status: "valid" | "missing" }
	>;
}

export type ProvenanceCoverage =
	| WeatherProvenanceCoverage
	| AqiProvenanceCoverage;

export interface ProvenancePending {
	since: string;
	lastAttemptAt: string;
	reasonKind: string;
}

/** 仅 adopted-match 记录：证明“本次新抓取值与旧字段匹配”，不证明原始来源。 */
export interface AdoptedMatch {
	endpoint: "forecast" | "archive" | "air-quality";
	fetchedAt: string;
	date: string;
	identity: string;
	value: string;
}

export interface FieldProvenance {
	fieldKey: string;
	value: string;
	valueSha256?: string;
	date: string;
	location: ProvenanceLocation;
	source: ProvenanceSource;
	standard: string | null;
	fetchedAt: string;
	state: ProvenanceState;
	stateBasis: "plugin-policy" | "endpoint+plugin-policy";
	coverage: ProvenanceCoverage;
	templateSha256: string;
	provenanceOrigin: ProvenanceOrigin;
	adoptedAt?: string;
	matchedAgainst?: AdoptedMatch;
	pending?: ProvenancePending;
	previous?: Omit<FieldProvenance, "previous" | "pending">;
	/** 自动归档更新回滚后写入，阻止下一次自动更新立刻覆盖回滚结果。 */
	rollbackSuppressedAt?: string;
	/** 允许保留未来版本/用户添加的未知键。 */
	[key: string]: unknown;
}

export interface ProvenanceNamespace {
	schemaVersion: number;
	writer: typeof PROVENANCE_WRITER;
	writerVersion?: string;
	weather?: FieldProvenance;
	aqi?: FieldProvenance;
	[key: string]: unknown;
}

export const PROVENANCE_WRITER = "diary-weather-china-aqi";
export const PROVENANCE_WRITER_VERSION = "0.2.3";
export const CURRENT_PROVENANCE_SCHEMA = 1;
