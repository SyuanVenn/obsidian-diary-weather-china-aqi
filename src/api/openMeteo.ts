import { requestUrl } from "obsidian";
import { describeWeatherCode } from "../core/weatherCodes";
import { POLLUTANT_KEYS } from "../types";
import type { AirQualityData, CityLocation, GeoCandidate, WeatherData } from "../types";

const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

const REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_TIMEZONE = "Asia/Shanghai";

type QueryValue = string | number;

interface GeocodingApiResponse {
	results?: Array<{
		name?: string;
		latitude?: number;
		longitude?: number;
		timezone?: string;
		admin1?: string;
		country?: string;
	}>;
}

interface WeatherApiResponse {
	daily?: {
		time?: string[];
		weather_code?: Array<number | null>;
		temperature_2m_max?: Array<number | null>;
		temperature_2m_min?: Array<number | null>;
	};
}

interface AirQualityApiResponse {
	hourly?: Partial<Record<string, Array<number | null>> | undefined> & {
		time?: string[];
	};
	hourly_units?: Record<string, string>;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = window.setTimeout(() => {
			reject(new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`));
		}, timeoutMs);

		promise.then(
			(value) => {
				window.clearTimeout(timer);
				resolve(value);
			},
			(error: unknown) => {
				window.clearTimeout(timer);
				reject(error);
			},
		);
	});
}

function describeRequestError(error: unknown): string {
	if (typeof error === "object" && error !== null && "status" in error) {
		const { status, json } = error as { status?: unknown; json?: unknown };
		if (typeof status === "number") {
			const reason =
				typeof json === "object" && json !== null && "reason" in json
					? (json as { reason?: unknown }).reason
					: undefined;
			return typeof reason === "string"
				? `请求失败（HTTP ${status}）：${reason}`
				: `请求失败（HTTP ${status}）`;
		}
	}
	if (error instanceof Error) {
		return error.message;
	}
	return String(error);
}

/** 统一走 Obsidian 的 requestUrl，避免桌面端与移动端的 CORS 差异。 */
async function requestJson<T>(url: string, params: Record<string, QueryValue>): Promise<T> {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		query.set(key, String(value));
	}

	try {
		const response = await withTimeout(
			requestUrl({ url: `${url}?${query.toString()}`, method: "GET" }),
			REQUEST_TIMEOUT_MS,
		);
		return response.json as T;
	} catch (error) {
		throw new Error(describeRequestError(error));
	}
}

/** 目标日期早于「今天 - 5 天」时走历史归档接口，否则走预报接口。 */
export function isArchiveDate(dateISO: string, todayISO: string): boolean {
	const cutoff = window.moment(todayISO, "YYYY-MM-DD", true).subtract(5, "days");
	return dateISO < cutoff.format("YYYY-MM-DD");
}

export async function geocodeCity(name: string): Promise<GeoCandidate[]> {
	const data = await requestJson<GeocodingApiResponse>(GEOCODING_URL, {
		name,
		count: 5,
		language: "zh",
		format: "json",
	});

	const candidates: GeoCandidate[] = [];
	for (const result of data.results ?? []) {
		if (
			typeof result.name !== "string" ||
			typeof result.latitude !== "number" ||
			typeof result.longitude !== "number" ||
			typeof result.timezone !== "string"
		) {
			continue;
		}
		candidates.push({
			name: result.name,
			lat: result.latitude,
			lon: result.longitude,
			timezone: result.timezone,
			admin1: result.admin1,
			country: result.country,
		});
	}
	return candidates;
}

export async function fetchWeather(
	location: CityLocation,
	dateISO: string,
	todayISO: string = window.moment().format("YYYY-MM-DD"),
): Promise<WeatherData> {
	const url = isArchiveDate(dateISO, todayISO) ? ARCHIVE_URL : FORECAST_URL;
	const data = await requestJson<WeatherApiResponse>(url, {
		latitude: location.lat,
		longitude: location.lon,
		daily: "weather_code,temperature_2m_max,temperature_2m_min",
		timezone: location.timezone || DEFAULT_TIMEZONE,
		start_date: dateISO,
		end_date: dateISO,
	});

	const daily = data.daily;
	const index = daily?.time?.indexOf(dateISO) ?? -1;
	if (!daily || index < 0) {
		throw new Error("该日期没有天气数据");
	}

	const code = daily.weather_code?.[index];
	const tmax = daily.temperature_2m_max?.[index];
	const tmin = daily.temperature_2m_min?.[index];
	if (
		typeof code !== "number" ||
		!Number.isFinite(code) ||
		typeof tmax !== "number" ||
		!Number.isFinite(tmax) ||
		typeof tmin !== "number" ||
		!Number.isFinite(tmin)
	) {
		throw new Error("天气数据不完整");
	}

	return {
		code,
		condition: describeWeatherCode(code),
		tmax: Math.round(tmax),
		tmin: Math.round(tmin),
	};
}

export async function fetchAirQuality(
	location: CityLocation,
	dateISO: string,
): Promise<AirQualityData> {
	const data = await requestJson<AirQualityApiResponse>(AIR_QUALITY_URL, {
		latitude: location.lat,
		longitude: location.lon,
		hourly: POLLUTANT_KEYS.join(","),
		timezone: location.timezone || DEFAULT_TIMEZONE,
		start_date: dateISO,
		end_date: dateISO,
	});

	const hourly = data.hourly ?? {};
	const series: AirQualityData["series"] = {};
	for (const key of POLLUTANT_KEYS) {
		const values = hourly[key];
		if (values) {
			series[key] = values;
		}
	}

	return {
		times: hourly.time ?? [],
		series,
		units: data.hourly_units ?? {},
	};
}
