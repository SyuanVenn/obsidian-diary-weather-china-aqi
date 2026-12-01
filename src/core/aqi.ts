import { POLLUTANT_KEYS } from "../types";
import type {
	AirQualityData,
	AqiQuality,
	AqiResult,
	AqiStandard,
	PollutantAqiResult,
	PollutantKey,
} from "../types";

const IAQI_LEVELS: readonly number[] = [0, 50, 100, 150, 200, 300, 400, 500];
const IAQI_LEVELS_O3: readonly number[] = [0, 50, 100, 150, 200, 300];

const O3_1H_2012_BP: readonly number[] = [0, 160, 200, 300, 400, 800, 1000, 1200];

const DAILY_VALID_HOURS = 20;
const O3_WINDOW_VALID_HOURS = 6;
const O3_MIN_VALID_WINDOWS = 14;
const O3_EXCEPTION_LIMIT = 160;
const O3_WINDOW_COUNT = 17;
const O3_UPPER_BOUND = 800;

const AQI_CATEGORIES: ReadonlyArray<readonly [number, string]> = [
	[50, "优"],
	[100, "良"],
	[150, "轻度污染"],
	[200, "中度污染"],
	[300, "重度污染"],
	[Number.POSITIVE_INFINITY, "严重污染"],
];

interface PollutantConfig {
	label: string;
	bp: readonly number[];
	levels: readonly number[];
	avg: "24h" | "8h";
}

interface StandardConfig {
	id: Exclude<AqiStandard, "unsupported">;
	concentrationRounding: "gb-t-8170" | "none";
	/** HJ 633-2012 日报还包含 O3 日最大 1 小时平均，共 7 项指标。 */
	includeO3OneHour: boolean;
	expectedIndicators: number;
	pollutants: Readonly<Record<PollutantKey, PollutantConfig>>;
}

/**
 * HJ 633-2026，2026-03-01 实施。
 * 表 3 的日均断点；O3 为日最大 8 小时平均。
 * 注意：GB 3095-2026 的 2031 年终期限值（PM10 100、PM2.5 50）不是 HJ 633 表 3 断点。
 */
const CONFIG_2026: StandardConfig = {
	id: "HJ 633-2026",
	concentrationRounding: "gb-t-8170",
	includeO3OneHour: false,
	expectedIndicators: 6,
	pollutants: {
		pm2_5: {
			label: "PM2.5",
			bp: [0, 35, 60, 115, 150, 250, 350, 500],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		pm10: {
			label: "PM10",
			bp: [0, 50, 120, 250, 350, 420, 500, 600],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		sulphur_dioxide: {
			label: "SO2",
			bp: [0, 50, 150, 475, 800, 1600, 2100, 2620],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		nitrogen_dioxide: {
			label: "NO2",
			bp: [0, 40, 80, 180, 280, 565, 750, 940],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		carbon_monoxide: {
			label: "CO",
			bp: [0, 2, 4, 14, 24, 36, 48, 60],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		ozone: {
			label: "O3",
			bp: [0, 100, 160, 215, 265, 800],
			levels: IAQI_LEVELS_O3,
			avg: "8h",
		},
	},
};

/** HJ 633-2012，2016-01-01 至 2026-02-28 适用。 */
const CONFIG_2012: StandardConfig = {
	id: "HJ 633-2012",
	// HJ 633-2012 未在正文规定 GB/T 8170 浓度修约；旧日期保留未修约日均值。
	concentrationRounding: "none",
	includeO3OneHour: true,
	expectedIndicators: 7,
	pollutants: {
		pm2_5: {
			label: "PM2.5",
			bp: [0, 35, 75, 115, 150, 250, 350, 500],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		pm10: {
			label: "PM10",
			bp: [0, 50, 150, 250, 350, 420, 500, 600],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		sulphur_dioxide: {
			label: "SO2",
			bp: [0, 50, 150, 475, 800, 1600, 2100, 2620],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		nitrogen_dioxide: {
			label: "NO2",
			bp: [0, 40, 80, 180, 280, 565, 750, 940],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		carbon_monoxide: {
			label: "CO",
			bp: [0, 2, 4, 14, 24, 36, 48, 60],
			levels: IAQI_LEVELS,
			avg: "24h",
		},
		ozone: {
			label: "O3",
			bp: [0, 100, 160, 215, 265, 800],
			levels: IAQI_LEVELS_O3,
			avg: "8h",
		},
	},
};

interface TimeIndex {
	hourIndices: Map<number, number[]>;
	outOfOrder: boolean;
	duplicateHours: number;
	invalidTimestamps: number;
	crossDayValues: number;
}

interface NormalizedPollutant {
	slots: Array<number | null>;
	validHours: number;
	lengthMismatch: boolean;
	negativeValues: number;
	invalidValues: number;
	unitIssue?: string;
}

interface O3Result {
	concentration: number | null;
	iaqi: number | null;
	validHours: number;
	validWindows: number;
	reason?: string;
	notes: string[];
}

function isValidIsoDate(dateISO: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO);
	if (!match) {
		return false;
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
}

/** 日期决定适用的标准；早于 HJ 633-2012 实施日的日期无适用标准。 */
export function standardForDate(dateISO: string): AqiStandard {
	if (!isValidIsoDate(dateISO)) {
		throw new Error(`无效日期：${dateISO}`);
	}
	if (dateISO < "2016-01-01") {
		return "unsupported";
	}
	if (dateISO < "2026-03-01") {
		return "HJ 633-2012";
	}
	return "HJ 633-2026";
}

/**
 * GB/T 8170-2008 数值修约：四舍六入五成双。
 * 只对最终日浓度修约一次，不对小时值逐级修约。
 */
export function roundHalfEven(value: number, decimals = 0): number {
	if (!Number.isFinite(value)) {
		throw new Error(`无法修约非有限数：${value}`);
	}

	const factor = 10 ** decimals;
	const scaled = value * factor;
	const lower = Math.floor(scaled);
	const fraction = scaled - lower;
	// Allow for floating-point noise from averaging and scaling near a tie.
	const epsilon = 4 * Number.EPSILON * Math.abs(scaled);

	if (fraction > 0.5 + epsilon) {
		return (lower + 1) / factor;
	}
	if (fraction < 0.5 - epsilon) {
		return lower / factor;
	}
	return (lower % 2 === 0 ? lower : lower + 1) / factor;
}

/**
 * HJ 633 分段线性插值；IAQI 结果向上进位取整。
 * 用极小容差避免 100.0000000001 这类浮点误差被误进位。
 */
export function calcIaqi(
	concentration: number,
	breakpoints: readonly number[],
	levels: readonly number[],
): number {
	if (!Number.isFinite(concentration)) {
		throw new Error(`无法计算非有限浓度：${concentration}`);
	}
	if (breakpoints.length !== levels.length || breakpoints.length < 2) {
		throw new Error("IAQI 断点与档位数量不匹配");
	}

	if (concentration <= breakpoints[0]) {
		return levels[0];
	}

	for (let i = 1; i < breakpoints.length; i++) {
		if (concentration <= breakpoints[i]) {
			const loBp = breakpoints[i - 1];
			const hiBp = breakpoints[i];
			const loLevel = levels[i - 1];
			const hiLevel = levels[i];
			const value =
				((hiLevel - loLevel) / (hiBp - loBp)) * (concentration - loBp) + loLevel;
			return Math.ceil(value - 1e-9);
		}
	}

	// Beyond the last breakpoint the plugin keeps the top IAQI as a cap.
	// HJ 633-2026 Table 3 explicitly caps daily O3; other caps are plugin policy.
	return levels[levels.length - 1];
}

function mean(values: readonly number[]): number {
	let total = 0;
	for (const value of values) {
		total += value;
	}
	return total / values.length;
}

function categorize(aqi: number): string {
	return AQI_CATEGORIES.find(([limit]) => aqi <= limit)?.[1] ?? "严重污染";
}

function parseHourLabel(label: string): { dateISO: string; hour: number } | null {
	const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):00(?::00(?:\.0+)?)?$/.exec(
		label,
	);
	if (!match) {
		return null;
	}

	const hour = Number(match[2]);
	if (hour > 23) {
		return null;
	}

	return { dateISO: match[1], hour };
}

function buildTimeIndex(times: readonly string[], dateISO: string): TimeIndex {
	const hourIndices = new Map<number, number[]>();
	let previousHour = -1;
	let outOfOrder = false;
	let duplicateHours = 0;
	let invalidTimestamps = 0;
	let crossDayValues = 0;

	for (let index = 0; index < times.length; index++) {
		const parsed = parseHourLabel(times[index]);
		if (!parsed) {
			invalidTimestamps++;
			continue;
		}
		if (parsed.dateISO !== dateISO) {
			crossDayValues++;
			continue;
		}
		if (parsed.hour < previousHour) {
			outOfOrder = true;
		}
		previousHour = parsed.hour;

		const existing = hourIndices.get(parsed.hour);
		if (existing) {
			existing.push(index);
			duplicateHours++;
		} else {
			hourIndices.set(parsed.hour, [index]);
		}
	}

	return {
		hourIndices,
		outOfOrder,
		duplicateHours,
		invalidTimestamps,
		crossDayValues,
	};
}

function normalizeUnit(unit: string | undefined): string {
	return (unit ?? "")
		.toLowerCase()
		.replace(/μ/g, "µ")
		.replace(/\s+/g, "")
		.replace(/\/m(?:³|\^3)$/, "/m3");
}

function unitFactor(
	key: PollutantKey,
	label: string,
	unit: string | undefined,
): { factor: number; issue?: string } {
	const normalized = normalizeUnit(unit);
	const isMicrogramsPerCubicMeter = normalized === "µg/m3" || normalized === "ug/m3";

	if (key === "carbon_monoxide") {
		if (!normalized) {
			return { factor: 1, issue: "CO 缺少单位，未参与计算" };
		}
		if (isMicrogramsPerCubicMeter) {
			return { factor: 0.001 };
		}
		if (normalized === "mg/m3") {
			return { factor: 1 };
		}
		return { factor: 1, issue: `CO 单位无法识别：${unit}` };
	}

	if (!normalized) {
		// Open-Meteo 空气质量接口的默认单位是 µg/m³；缺失时按接口约定处理并记录。
		return { factor: 1 };
	}
	if (isMicrogramsPerCubicMeter) {
		return { factor: 1 };
	}
	return { factor: 1, issue: `${label} 单位无法识别：${unit}` };
}

function normalizePollutant(
	data: AirQualityData,
	timeIndex: TimeIndex,
	key: PollutantKey,
	config: PollutantConfig,
): NormalizedPollutant {
	const slots: Array<number | null> = Array.from({ length: 24 }, () => null);
	const series = data.series[key];
	const lengthMismatch =
		series !== undefined &&
		series !== null &&
		series.length !== data.times.length;

	if (series === undefined || series === null) {
		return {
			slots,
			validHours: 0,
			lengthMismatch: false,
			negativeValues: 0,
			invalidValues: 0,
		};
	}

	const unit = unitFactor(key, config.label, data.units[key]);
	if (unit.issue) {
		return {
			slots,
			validHours: 0,
			lengthMismatch,
			negativeValues: 0,
			invalidValues: 0,
			unitIssue: unit.issue,
		};
	}

	let negativeValues = 0;
	let invalidValues = 0;

	for (let hour = 0; hour < 24; hour++) {
		const indices = timeIndex.hourIndices.get(hour);
		if (!indices) {
			continue;
		}

		for (const index of indices) {
			if (index >= series.length) {
				continue;
			}
			const raw = series[index];
			if (raw === null || raw === undefined) {
				continue;
			}
			if (typeof raw !== "number" || !Number.isFinite(raw)) {
				invalidValues++;
				continue;
			}
			if (raw < 0) {
				negativeValues++;
				continue;
			}
			slots[hour] = raw * unit.factor;
			break;
		}
	}

	const validHours = slots.filter((value) => value !== null).length;
	return {
		slots,
		validHours,
		lengthMismatch,
		negativeValues,
		invalidValues,
		unitIssue: unit.issue,
	};
}

function computeO3(
	slots: Array<number | null>,
	standard: Exclude<AqiStandard, "unsupported">,
): O3Result {
	const windowMeans: number[] = [];
	for (let start = 0; start <= 16; start++) {
		const values = slots
			.slice(start, start + 8)
			.filter((value): value is number => value !== null);
		if (values.length >= O3_WINDOW_VALID_HOURS) {
			windowMeans.push(mean(values));
		}
	}

	const validWindows = windowMeans.length;
	const validHours = slots.filter((value) => value !== null).length;
	if (validWindows === 0) {
		return {
			concentration: null,
			iaqi: null,
			validHours,
			validWindows,
			reason: "没有有效的 8 小时平均窗口",
			notes: [],
		};
	}

	const max8h = Math.max(...windowMeans);
	const exception =
		validWindows < O3_MIN_VALID_WINDOWS && max8h > O3_EXCEPTION_LIMIT;

	if (validWindows < O3_MIN_VALID_WINDOWS && !exception) {
		return {
			concentration: null,
			iaqi: null,
			validHours,
			validWindows,
			reason: `有效 8 小时窗口不足（${validWindows}/${O3_MIN_VALID_WINDOWS}）`,
			notes: [],
		};
	}

	const notes: string[] = [];
	if (exception) {
		notes.push(
			`O3 仅有 ${validWindows} 个有效 8 小时窗口，日最大 8 小时浓度 ${max8h} 超过 ${O3_EXCEPTION_LIMIT} µg/m³，按 HJ 663 6.1.2 例外判定有效`,
		);
	}

	if (standard === "HJ 633-2026") {
		const concentration = roundHalfEven(max8h, 0);
		return {
			concentration,
			iaqi: calcIaqi(
				concentration,
				CONFIG_2026.pollutants.ozone.bp,
				CONFIG_2026.pollutants.ozone.levels,
			),
			validHours,
			validWindows,
			notes,
		};
	}

	if (max8h > O3_UPPER_BOUND) {
		notes.push(
			"O3 8 小时浓度高于 800 µg/m³，按 HJ 633-2012 改用 1 小时平均浓度计算 IAQI",
		);
		return {
			concentration: null,
			iaqi: null,
			validHours,
			validWindows,
			reason: "O3 8 小时浓度高于 800 µg/m³，按 HJ 633-2012 改用 1 小时平均",
			notes,
		};
	}

	return {
		concentration: max8h,
		iaqi: calcIaqi(
			max8h,
			CONFIG_2012.pollutants.ozone.bp,
			CONFIG_2012.pollutants.ozone.levels,
		),
		validHours,
		validWindows,
		notes,
	};
}

function emptyQuality(): AqiQuality {
	return {
		outOfOrder: false,
		duplicateHours: 0,
		invalidTimestamps: 0,
		crossDayValues: 0,
		lengthMismatch: false,
		negativeValues: 0,
		invalidValues: 0,
		unitIssues: [],
		providerSampleType: "instantaneous-model",
	};
}

function unsupportedResult(): AqiResult {
	const perPollutant: Record<string, PollutantAqiResult> = {};
	for (const key of POLLUTANT_KEYS) {
		const label = CONFIG_2026.pollutants[key].label;
		perPollutant[label] = {
			label,
			concentration: null,
			iaqi: null,
			status: "missing",
			validHours: 0,
			expectedHours: 24,
			reason: "无适用标准",
		};
	}

	return {
		value: null,
		standard: "unsupported",
		category: null,
		primaryPollutants: [],
		missing: Object.keys(perPollutant),
		perPollutant,
		coverage: {
			expectedHours: 24,
			o3ValidWindows: 0,
			o3ExpectedWindows: O3_WINDOW_COUNT,
		},
		quality: emptyQuality(),
		source: "open-meteo-cams-model",
		notes: ["该日期早于 HJ 633-2012 实施日期（2016-01-01），无适用 AQI 标准"],
	};
}

/**
 * 由 AirQuality API 的逐小时数据计算某一天的国标 AQI。
 * 日期决定适用标准；数据无效时返回 NA（value = null），不以 0 冒充。
 */
export function computeDailyAqi(
	data: AirQualityData,
	dateISO: string,
): AqiResult {
	const standard = standardForDate(dateISO);
	if (standard === "unsupported") {
		return unsupportedResult();
	}

	const config = standard === "HJ 633-2026" ? CONFIG_2026 : CONFIG_2012;
	const timeIndex = buildTimeIndex(data.times, dateISO);
	const quality: AqiQuality = {
		outOfOrder: timeIndex.outOfOrder,
		duplicateHours: timeIndex.duplicateHours,
		invalidTimestamps: timeIndex.invalidTimestamps,
		crossDayValues: timeIndex.crossDayValues,
		lengthMismatch: false,
		negativeValues: 0,
		invalidValues: 0,
		unitIssues: [],
		providerSampleType: "instantaneous-model",
	};

	const perPollutant: Record<string, PollutantAqiResult> = {};
	const notes: string[] = [];
	let o3ValidWindows = 0;

	for (const key of POLLUTANT_KEYS) {
		const pollutantConfig = config.pollutants[key];
		const normalized = normalizePollutant(
			data,
			timeIndex,
			key,
			pollutantConfig,
		);

		quality.lengthMismatch ||= normalized.lengthMismatch;
		quality.negativeValues += normalized.negativeValues;
		quality.invalidValues += normalized.invalidValues;
		if (normalized.unitIssue) {
			quality.unitIssues.push(normalized.unitIssue);
		}

		if (key === "ozone") {
			const o3 = computeO3(normalized.slots, standard);
			o3ValidWindows = o3.validWindows;
			notes.push(...o3.notes);

			perPollutant[pollutantConfig.label] = {
				label: pollutantConfig.label,
				concentration: o3.concentration,
				iaqi: o3.iaqi,
				status: o3.iaqi === null ? "missing" : "valid",
				validHours: o3.validHours,
				expectedHours: 24,
				validWindows: o3.validWindows,
				expectedWindows: O3_WINDOW_COUNT,
				reason: o3.reason,
			};

			if (config.includeO3OneHour) {
				const validOneHour = normalized.slots.filter(
					(value): value is number => value !== null,
				);
				if (validOneHour.length === 0) {
					perPollutant["O3-1h"] = {
						label: "O3-1h",
						concentration: null,
						iaqi: null,
						status: "missing",
						validHours: 0,
						expectedHours: 24,
						reason: "没有有效的 1 小时平均数据",
					};
				} else {
					const maxOneHour = Math.max(...validOneHour);
					perPollutant["O3-1h"] = {
						label: "O3-1h",
						concentration: maxOneHour,
						iaqi: calcIaqi(maxOneHour, O3_1H_2012_BP, IAQI_LEVELS),
						status: "valid",
						validHours: validOneHour.length,
						expectedHours: 24,
					};
				}
			}
			continue;
		}

		if (normalized.validHours < DAILY_VALID_HOURS) {
			perPollutant[pollutantConfig.label] = {
				label: pollutantConfig.label,
				concentration: null,
				iaqi: null,
				status: "missing",
				validHours: normalized.validHours,
				expectedHours: 24,
				reason: `有效小时数不足（${normalized.validHours}/${DAILY_VALID_HOURS}）`,
			};
			continue;
		}

		const validValues = normalized.slots.filter(
			(value): value is number => value !== null,
		);
		const rawMean = mean(validValues);
		const concentration =
			config.concentrationRounding === "gb-t-8170"
				? roundHalfEven(
						rawMean,
						key === "carbon_monoxide" ? 1 : 0,
					)
				: rawMean;
		const iaqi = calcIaqi(
			concentration,
			pollutantConfig.bp,
			pollutantConfig.levels,
		);

		perPollutant[pollutantConfig.label] = {
			label: pollutantConfig.label,
			concentration,
			iaqi,
			status: "valid",
			validHours: normalized.validHours,
			expectedHours: 24,
		};
	}

	const entries = Object.values(perPollutant);
	const missing = entries
		.filter((entry) => entry.status === "missing")
		.map((entry) => entry.label);
	const available = entries.filter(
		(entry): entry is PollutantAqiResult & { iaqi: number } =>
			entry.iaqi !== null,
	);

	let value: number | null = null;
	if (available.length === 0) {
		notes.push("所有污染物均无有效数据，AQI 不可用");
	} else {
		const maxIaqi = Math.max(...available.map((entry) => entry.iaqi));
		if (available.length === config.expectedIndicators) {
			value = maxIaqi;
		} else if (maxIaqi > 100) {
			value = maxIaqi;
			notes.push(`AQI 为部分结果，缺项：${missing.join("、")}`);
		} else {
			notes.push(
				`缺项：${missing.join("、")}；可用污染物最大 IAQI 为 ${maxIaqi}（≤100），AQI 不可用`,
			);
		}
	}

	const category = value === null ? null : categorize(value);
	const primaryPollutants =
		value !== null && value > 50
			? Array.from(
					new Set(
						available
							.filter((entry) => entry.iaqi === value)
							.map((entry) =>
								entry.label === "O3-1h" ? "O3" : entry.label,
							),
					),
				)
			: [];

	return {
		value,
		standard,
		category,
		primaryPollutants,
		missing,
		perPollutant,
		coverage: {
			expectedHours: 24,
			o3ValidWindows,
			o3ExpectedWindows: O3_WINDOW_COUNT,
		},
		quality,
		source: "open-meteo-cams-model",
		notes,
	};
}
