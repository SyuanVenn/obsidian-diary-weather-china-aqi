import { POLLUTANT_KEYS } from "../types";
import type { AqiData, AirQualityData, PollutantDetail, PollutantKey } from "../types";

const IAQI_LEVELS: readonly number[] = [0, 50, 100, 150, 200, 300, 400, 500];

interface PollutantConfig {
	label: string;
	bp: readonly number[];
	levels: readonly number[];
	avg: "24h" | "8h";
}

/** 国标 HJ 633-2012 断点表，顺序与 weather.py 的 POLLUTANTS 一致。 */
export const POLLUTANTS: Readonly<Record<PollutantKey, PollutantConfig>> = {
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
		levels: [0, 50, 100, 150, 200, 300],
		avg: "8h",
	},
};

const AQI_CATEGORIES: ReadonlyArray<readonly [number, string]> = [
	[50, "优"],
	[100, "良"],
	[150, "轻度污染"],
	[200, "中度污染"],
	[300, "重度污染"],
	[Number.POSITIVE_INFINITY, "严重污染"],
];

/**
 * 分段线性插值：
 * IAQI = floor((Ihi - Ilo) / (BPhi - BPlo) * (C - BPlo) + Ilo + 0.5 + 1e-9)
 * 超过最高断点时取最高档位上限。
 */
export function calcIaqi(
	concentration: number,
	breakpoints: readonly number[],
	levels: readonly number[],
): number {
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
			return Math.floor(value + 0.5 + 1e-9);
		}
	}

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

/**
 * 由 AirQuality API 的逐小时数据计算某一天的国标 AQI。
 * 严格对齐 weather.py 的日浓度聚合规则与插值方式。
 */
export function computeDailyAqi(data: AirQualityData, dateISO: string): AqiData {
	const indices: number[] = [];
	for (let i = 0; i < data.times.length; i++) {
		if (data.times[i].slice(0, 10) === dateISO) {
			indices.push(i);
		}
	}
	if (indices.length === 0) {
		throw new Error("该日期没有空气质量数据");
	}

	const pollutants: Record<string, PollutantDetail> = {};
	const iaqis = new Map<string, number>();

	for (const key of POLLUTANT_KEYS) {
		const config = POLLUTANTS[key];
		const series = data.series[key] ?? [];

		let values: number[] = [];
		for (const index of indices) {
			const value = index < series.length ? series[index] : null;
			if (typeof value === "number" && Number.isFinite(value)) {
				values.push(value);
			}
		}

		// CO 单位换算：µg/m³ -> mg/m³。统一希腊字母 μ 与微符号 µ 后再判断。
		if (key === "carbon_monoxide") {
			const unit = (data.units[key] ?? "").replace(/μ/g, "µ");
			if (unit.includes("µg") && !unit.includes("mg")) {
				values = values.map((value) => value / 1000);
			}
		}

		let concentration: number;
		if (config.avg === "24h") {
			if (values.length < 18) {
				continue;
			}
			concentration = mean(values);
		} else {
			if (values.length < 8) {
				continue;
			}
			let maxEightHourMean = Number.NEGATIVE_INFINITY;
			for (let i = 0; i <= values.length - 8; i++) {
				maxEightHourMean = Math.max(maxEightHourMean, mean(values.slice(i, i + 8)));
			}
			concentration = maxEightHourMean;
		}

		const iaqi = calcIaqi(concentration, config.bp, config.levels);
		pollutants[config.label] = { concentration, iaqi };
		iaqis.set(config.label, iaqi);
	}

	if (iaqis.size === 0) {
		throw new Error("没有可用的污染物数据");
	}

	const aqi = Math.max(...Array.from(iaqis.values()));
	const primaryPollutants =
		aqi > 50
			? Array.from(iaqis.entries())
					.filter(([, value]) => value === aqi)
					.map(([label]) => label)
			: [];

	return {
		aqi,
		category: categorize(aqi),
		primaryPollutants,
		pollutants,
	};
}
