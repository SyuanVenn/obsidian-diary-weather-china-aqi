import { requestUrl } from "obsidian";
import { describeWeatherCode } from "../core/weatherCodes";
import { POLLUTANT_KEYS } from "../types";
import type { AirQualityData, CityLocation, GeoCandidate, WeatherData } from "../types";
import { defaultRequestQueue, RequestQueueError } from "./requestQueue";
import type { Attempt, RequestSignal, RetryDecision } from "./requestQueue";

const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

const REQUEST_TIMEOUT_MS = 15_000;
const DAY_MS = 86_400_000;
const WEATHER_FORECAST_DAYS = 16;
const AIR_QUALITY_FORECAST_DAYS = 7;
const FORECAST_PAST_DAYS = 5;
const FIRST_ARCHIVE_DATE = "1940-01-01";
const FIRST_AIR_QUALITY_DATE = "2013-01-01";

type Endpoint = typeof GEOCODING_URL | typeof FORECAST_URL | typeof ARCHIVE_URL | typeof AIR_QUALITY_URL;
type QueryValue = string | number;
type JsonObject = Record<string, unknown>;
type ErrorKind =
	| "http"
	| "network"
	| "timeout"
	| "invalid-input"
	| "invalid-response"
	| "no-data"
	| "date-out-of-range"
	| "unsupported-local-time"
	| "cancelled"
	| "circuit-open";

/** 可选的请求控制。signal 只取消逻辑任务；底层 requestUrl 不支持中止。 */
export interface OpenMeteoRequestOptions {
	signal?: RequestSignal;
}

export class OpenMeteoError extends Error {
	/** Number of HTTP attempts made before this error was reported. */
	attempts = 1;

	constructor(
		readonly kind: ErrorKind,
		message: string,
		readonly status?: number,
		readonly retryAfter?: string,
	) {
		super(message);
		this.name = "OpenMeteoError";
	}
}

function invalidResponse(detail: string): never {
	throw new OpenMeteoError("invalid-response", `Open-Meteo 响应无效（${detail}）`);
}

function isObject(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectField(value: unknown, label: string): JsonObject {
	if (!isObject(value)) {
		return invalidResponse(label);
	}
	return value;
}

function numericRange(value: unknown, min: number, max: number): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function hasCoordinates(latitude: unknown, longitude: unknown): boolean {
	return numericRange(latitude, -90, 90) && numericRange(longitude, -180, 180);
}

function formatterFor(timezone: unknown): Intl.DateTimeFormat | undefined {
	if (typeof timezone !== "string" || !timezone || timezone.trim() !== timezone || /^[+-]/.test(timezone)) {
		return undefined;
	}
	try {
		return new Intl.DateTimeFormat("en-GB", {
			timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
			hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
		});
	} catch {
		return undefined;
	}
}

function dateStamp(date: string): number {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		return NaN;
	}
	const timestamp = Date.parse(`${date}T00:00:00Z`);
	return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date
		? timestamp
		: NaN;
}

/** 把 IANA 时区的本地时钟读数编码成 UTC 数值，便于做日历和偏移计算。 */
function wallClock(formatter: Intl.DateTimeFormat, timestamp: number): number {
	const parts = new Map(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
	return Date.parse(
		`${parts.get("year")}-${parts.get("month")}-${parts.get("day")}T${parts.get("hour")}:${parts.get("minute")}:${parts.get("second")}Z`,
	);
}

function offsetAt(formatter: Intl.DateTimeFormat, timestamp: number): number {
	const wholeSecond = Math.floor(timestamp / 1000);
	return wallClock(formatter, wholeSecond * 1000) / 1000 - wholeSecond;
}

interface LocalDate {
	day: number;
	today: number;
	utcToday: number;
	zone: Intl.DateTimeFormat;
}

/**
 * 地点当地的“今天”（YYYY-MM-DD）。状态/归档资格必须用它，而不是设备日期。
 * 时区来自解析出的城市记录；与请求路由使用同一套当地日界计算。
 */
export function localTodayISO(location: CityLocation): string {
	const zone = formatterFor(location.timezone);
	if (!zone || !hasCoordinates(location.lat, location.lon)) {
		throw new OpenMeteoError("invalid-input", "地点坐标或时区无效");
	}
	const now = window.moment().valueOf();
	return new Date(Math.floor(wallClock(zone, now) / DAY_MS) * DAY_MS)
		.toISOString()
		.slice(0, 10);
}

function localDate(location: CityLocation, date: string): LocalDate {
	const zone = formatterFor(location.timezone);
	const day = dateStamp(date);
	if (!zone || !hasCoordinates(location.lat, location.lon) || !Number.isFinite(day)) {
		throw new OpenMeteoError("invalid-input", "日期、地点坐标或时区无效");
	}
	const now = window.moment().valueOf();
	return {
		day,
		today: Math.floor(wallClock(zone, now) / DAY_MS) * DAY_MS,
		utcToday: Math.floor(now / DAY_MS) * DAY_MS,
		zone,
	};
}

function checkDateRange(
	date: LocalDate,
	firstDate: string,
	forecastDays: number,
	label: string,
): void {
	const latestToday = Math.min(date.today, date.utcToday);
	if (date.day < dateStamp(firstDate) || date.day > latestToday + (forecastDays - 1) * DAY_MS) {
		throw new OpenMeteoError("date-out-of-range", `超出${label}日期范围`);
	}
}

const MAX_LOCAL_OFFSET_HOURS = 14;

/** 当地零点在夏令时回拨时会重复；这里取该日最早的一次日界。 */
function earliestLocalMidnight(zone: Intl.DateTimeFormat, day: number): number | undefined {
	let earliest: number | undefined;
	for (let hours = -MAX_LOCAL_OFFSET_HOURS; hours <= MAX_LOCAL_OFFSET_HOURS; hours++) {
		const offset = hours * 3600;
		const candidate = day - offset * 1000;
		if (
			wallClock(zone, candidate) === day &&
			offsetAt(zone, candidate) === offset &&
			(earliest === undefined || candidate < earliest)
		) {
			earliest = candidate;
		}
	}
	return earliest;
}

/** 搜索日界终点的上界；超过 26 小时的日期一律无法核实。 */
const MAX_LOCAL_DAY_MS = 26 * 3_600_000;

/**
 * 当地日期离开 day 的第一瞬间。下一个零点可能因午夜春季调时或跨日界线跳过整日
 * 而不存在，但「本地日期不再属于 day」的边界瞬间仍然唯一，可据此推导日界终点。
 */
function localDayEnd(zone: Intl.DateTimeFormat, day: number, start: number): number | undefined {
	const nextDate = day + DAY_MS;
	let inside = Math.floor(start / 1000);
	let outside = inside + MAX_LOCAL_DAY_MS / 1000;
	if (wallClock(zone, outside * 1000) < nextDate) {
		return undefined;
	}
	while (outside - inside > 1) {
		const middle = Math.floor((inside + outside) / 2);
		if (wallClock(zone, middle * 1000) < nextDate) {
			inside = middle;
		} else {
			outside = middle;
		}
	}
	return outside * 1000;
}

/**
 * 提供方按请求时的固定整小时偏移读取日和小时数据，因此只有介于当地零点与本地日期
 * 切换瞬间之间、恰好 24 小时且全程保持同一整小时偏移的日期才能核实。23/25 小时日、
 * 重复零点、缺失的起始零点以及被跳过的日期都拒绝，避免把固定 24 小时响应错配到实际
 * 日长不同的日期。
 */
function localDayOffset({ day, zone }: LocalDate): number {
	const start = earliestLocalMidnight(zone, day);
	const end = start === undefined ? undefined : localDayEnd(zone, day, start);
	if (start === undefined || end === undefined || end - start !== DAY_MS) {
		throw new OpenMeteoError("unsupported-local-time", "无法核实该日期的当地日界");
	}
	const offset = offsetAt(zone, start);
	if (!Number.isFinite(offset) || offset % 3600 !== 0) {
		throw new OpenMeteoError("unsupported-local-time", "无法核实该日期的当地日界");
	}
	for (let timestamp = start; timestamp < end; timestamp += 3_600_000) {
		if (offsetAt(zone, timestamp) !== offset) {
			throw new OpenMeteoError("unsupported-local-time", "无法核实该日期的当地日界");
		}
	}
	return offset;
}

/**
 * 不看地点，仅用预测接口的 UTC 外界限判断日期是否对天气和空气质量都已确定越界。
 * 天气窗口最宽（UTC 当天起 16 天），归档下限是 1940-01-01；两者之外无需城市即可拒绝。
 */
export function isDateBeyondAllForecastGateways(dateISO: string): boolean {
	const day = dateStamp(dateISO);
	if (!Number.isFinite(day)) {
		return false;
	}
	const utcToday = Math.floor(window.moment().valueOf() / DAY_MS) * DAY_MS;
	const latestForecastDay = utcToday + (WEATHER_FORECAST_DAYS - 1) * DAY_MS;
	return day < dateStamp(FIRST_ARCHIVE_DATE) || day > latestForecastDay;
}

function withTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
): { promise: Promise<T>; cancel: () => void } {
	let timer: number | undefined;
	const wrapped = new Promise<T>((resolve, reject) => {
		timer = window.setTimeout(() => {
			timer = undefined;
			reject(new OpenMeteoError("timeout", `请求超时（${Math.round(timeoutMs / 1000)} 秒）`));
		}, timeoutMs);

		promise.then(
			(value) => {
				if (timer !== undefined) {
					window.clearTimeout(timer);
					timer = undefined;
				}
				resolve(value);
			},
			(error: unknown) => {
				if (timer !== undefined) {
					window.clearTimeout(timer);
					timer = undefined;
				}
				reject(error instanceof Error ? error : new Error(String(error)));
			},
		);
	});
	return {
		promise: wrapped,
		cancel: () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
				timer = undefined;
			}
		},
	};
}

function httpError(status: number, headers: unknown): OpenMeteoError {
	const header = isObject(headers)
		? Object.entries(headers).find(([name]) => name.toLowerCase() === "retry-after")?.[1]
		: undefined;
	const value = typeof header === "string" ? header.trim() : "";
	const retryAfter = /^\d+$/.test(value) ||
		/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
		? value
		: undefined;
	return new OpenMeteoError("http", `请求失败（HTTP ${status}）`, status, retryAfter);
}

function requestUrlFor(url: Endpoint, params: Record<string, QueryValue>): string {
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		query.set(key, String(value));
	}
	return `${url}?${query.toString()}`;
}

/** 校验单次响应的 HTTP 状态和 JSON envelope；不转发供应商正文。 */
function responseJson(response: Awaited<ReturnType<typeof requestUrl>>): JsonObject {
	if (!numericRange(response.status, 100, 599) || !Number.isInteger(response.status)) {
		return invalidResponse("HTTP 状态");
	}
	if (response.status < 200 || response.status >= 300) {
		throw httpError(response.status, response.headers);
	}

	let json: unknown;
	try {
		json = response.json;
	} catch {
		return invalidResponse("JSON");
	}
	const data = objectField(json, "JSON 对象");
	if (data.error !== undefined && typeof data.error !== "boolean") {
		return invalidResponse("错误标记");
	}
	if (data.error === true) {
		return invalidResponse(typeof data.reason === "string" ? "返回错误" : "错误格式");
	}
	return data;
}

/**
 * 单次 HTTP 尝试。result 用于逻辑结果与超时；settled 只在底层网络真正结束时
 * resolve，因此超时后的迟到响应会继续占用并发槽位。
 */
function networkAttempt<T>(
	url: Endpoint,
	params: Record<string, QueryValue>,
	parse: (data: JsonObject) => T,
): Attempt<T> {
	// 同步发起请求，保持既有调用时序（队列派发后立即占用网络层）。
	let started: Promise<Awaited<ReturnType<typeof requestUrl>>>;
	try {
		started = Promise.resolve(
			requestUrl({ url: requestUrlFor(url, params), method: "GET", throw: false }),
		);
	} catch (error) {
		started = Promise.reject(error instanceof Error ? error : new Error(String(error)));
	}
	const network = started.catch((error: unknown) => {
		if (error instanceof OpenMeteoError) {
			throw error;
		}
		if (isObject(error) && numericRange(error.status, 100, 599) && Number.isInteger(error.status)) {
			throw httpError(error.status, error.headers);
		}
		throw new OpenMeteoError("network", "无法连接 Open-Meteo");
	});
	const settled = network.then(() => undefined, () => undefined);
	const timed = withTimeout(network, REQUEST_TIMEOUT_MS);
	const result = timed.promise.then(responseJson).then(parse);
	return { result, settled, cancelTimeout: timed.cancel };
}

/** 429 优先使用 Retry-After；400 与其他 4xx 永不重试；5xx/网络错误有限重试。 */
function classifyRequestError(error: unknown): RetryDecision {
	if (!(error instanceof OpenMeteoError)) {
		return { retry: false };
	}
	if (error.kind === "network") {
		return { retry: true, countCircuit: true };
	}
	if (error.kind === "timeout") {
		// 超时后底层请求可能仍在进行，重试会与占用中的槽位冲突。
		return { retry: false, countCircuit: true };
	}
	if (error.kind !== "http" || error.status === undefined) {
		return { retry: false };
	}
	if (error.status === 429) {
		return { retry: true, retryAfter: error.retryAfter, pauseQuota: true };
	}
	if (error.status >= 500 && error.status <= 599) {
		return { retry: true, retryAfter: error.retryAfter, countCircuit: true };
	}
	return { retry: false };
}

/**
 * 固定 HTTPS 端点，保留 HTTP 状态。解析与结构校验在队列任务内执行，
 * 因此只有验证成功的结果才会进入缓存。错误不转发供应商正文或请求参数。
 */
async function requestJson<T>(
	url: Endpoint,
	params: Record<string, QueryValue>,
	parse: (data: JsonObject) => T,
	options: OpenMeteoRequestOptions = {},
): Promise<T> {
	try {
		return await defaultRequestQueue.run(
			requestUrlFor(url, params),
			() => networkAttempt(url, params, parse),
			{
				signal: options.signal,
				classify: classifyRequestError,
				annotateFailure: (error, attempts) => {
					if (error instanceof OpenMeteoError) {
						error.attempts = attempts;
					}
				},
			},
		);
	} catch (error) {
		if (error instanceof RequestQueueError) {
			if (error.kind === "cancelled") {
				throw new OpenMeteoError(
					"cancelled",
					"请求已取消（仅取消逻辑任务，底层网络请求无法中止）",
				);
			}
			if (error.kind === "circuit-open") {
				throw new OpenMeteoError("circuit-open", "Open-Meteo 请求连续失败，暂时熔断");
			}
		}
		throw error;
	}
}

function validateResponseLocation(data: JsonObject, date: LocalDate, offset: number): void {
	const timezone = formatterFor(data.timezone);
	if (
		!hasCoordinates(data.latitude, data.longitude) || !timezone ||
		!numericRange(data.utc_offset_seconds, -50_400, 50_400) ||
		!Number.isInteger(data.utc_offset_seconds)
	) {
		invalidResponse("坐标、时区或偏移");
	}
	if (
		data.utc_offset_seconds !== offset ||
		timezone.resolvedOptions().timeZone !== date.zone.resolvedOptions().timeZone
	) {
		throw new OpenMeteoError("unsupported-local-time", "响应时区或偏移与所请求当地日期不一致");
	}
}

export async function geocodeCity(
	name: string,
	options: OpenMeteoRequestOptions = {},
): Promise<GeoCandidate[]> {
	return requestJson(
		GEOCODING_URL,
		{ name, count: 5, language: "zh", format: "json" },
		(data) => {
			// GeoNames 无匹配时可以省略 results。
			if (data.results === undefined) {
				return [];
			}
			if (!Array.isArray(data.results)) {
				return invalidResponse("地理编码结果列表");
			}

			const candidates: GeoCandidate[] = [];
			for (const entry of data.results) {
				const result = objectField(entry, "地理编码候选");
				const { id, name, latitude, longitude, timezone, admin1, country } = result;
				if (
					typeof id !== "number" || !Number.isInteger(id) || id < 1 ||
					typeof name !== "string" || !name.trim() ||
					!numericRange(latitude, -90, 90) || !numericRange(longitude, -180, 180) ||
					(admin1 !== undefined && typeof admin1 !== "string") ||
					(country !== undefined && typeof country !== "string")
				) {
					return invalidResponse("地理编码候选字段");
				}
				if (timezone === undefined) {
					continue;
				}
				if (typeof timezone !== "string" || !formatterFor(timezone)) {
					return invalidResponse("地理编码候选时区");
				}
				candidates.push({
					id,
					name,
					lat: latitude,
					lon: longitude,
					timezone,
					admin1,
					country,
				});
			}
			return candidates;
		},
		options,
	);
}

function timesField(value: unknown, label: string): readonly unknown[] {
	if (!Array.isArray(value)) {
		return invalidResponse(label);
	}
	return value;
}

function finiteSeries(value: unknown, length: number, label: string): readonly (number | null)[] {
	const samples: unknown[] = Array.isArray(value) ? value : [];
	if (
		!Array.isArray(value) || samples.length !== length ||
		!samples.every((sample) =>
			sample === null || (typeof sample === "number" && Number.isFinite(sample)),
		)
	) {
		return invalidResponse(label);
	}
	return samples as (number | null)[];
}

export interface WeatherFetchResult extends WeatherData {
	/** 实际请求使用的端点；provenance 只根据它写 source，不做请求后推断。 */
	route: "forecast" | "archive";
}

export async function fetchWeather(
	location: CityLocation,
	dateISO: string,
	options: OpenMeteoRequestOptions = {},
): Promise<WeatherFetchResult> {
	const date = localDate(location, dateISO);
	checkDateRange(date, FIRST_ARCHIVE_DATE, WEATHER_FORECAST_DAYS, "天气预报");
	const offset = localDayOffset(date);
	// 保留既有五天归档分界，基于地点日历而非设备日历。
	const url = date.day < date.today - FORECAST_PAST_DAYS * DAY_MS ? ARCHIVE_URL : FORECAST_URL;
	const route: WeatherFetchResult["route"] = url === ARCHIVE_URL ? "archive" : "forecast";
	return requestJson(
		url,
		{
			latitude: location.lat,
			longitude: location.lon,
			daily: "weather_code,temperature_2m_max,temperature_2m_min",
			temperature_unit: "celsius",
			timezone: location.timezone,
			start_date: dateISO,
			end_date: dateISO,
		},
		(data) => {
			validateResponseLocation(data, date, offset);
			const daily = objectField(data.daily, "天气日数据");
			const units = objectField(data.daily_units, "天气日数据单位");
			if (
				units.time !== "iso8601" || units.weather_code !== "wmo code" ||
				units.temperature_2m_max !== "°C" || units.temperature_2m_min !== "°C"
			) {
				return invalidResponse("天气日数据单位");
			}

			const times = timesField(daily.time, "天气日期列表");
			if (times.length > 1 || (times.length === 1 && times[0] !== dateISO)) {
				return invalidResponse("天气目标日期");
			}
			const [code] = finiteSeries(daily.weather_code, times.length, "天气代码");
			const [tmax] = finiteSeries(daily.temperature_2m_max, times.length, "天气最高温");
			const [tmin] = finiteSeries(daily.temperature_2m_min, times.length, "天气最低温");
			if (code == null || tmax == null || tmin == null) {
				throw new OpenMeteoError("no-data", "该日期没有完整的天气数据");
			}
			if (!Number.isInteger(code) || code < 0 || tmin > tmax) {
				return invalidResponse("天气代码或温度范围");
			}
			return {
				code,
				condition: describeWeatherCode(code),
				tmax: Math.round(tmax),
				tmin: Math.round(tmin),
				route,
			};
		},
		options,
	);
}

function hourlyTimes(value: unknown, dateISO: string): string[] {
	const times = timesField(value, "空气质量时间列表");
	const result: string[] = [];
	let previous = -1;
	for (const time of times) {
		const match = typeof time === "string" ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):00(?::00(?:\.0+)?)?$/.exec(time) : null;
		const hour = Number(match?.[2]);
		if (typeof time !== "string" || !match || match[1] !== dateISO || hour > 23 || hour <= previous) {
			return invalidResponse("空气质量目标日期或整点时标");
		}
		previous = hour;
		result.push(time);
	}
	return result;
}

export async function fetchAirQuality(
	location: CityLocation,
	dateISO: string,
	options: OpenMeteoRequestOptions = {},
): Promise<AirQualityData> {
	const date = localDate(location, dateISO);
	checkDateRange(date, FIRST_AIR_QUALITY_DATE, AIR_QUALITY_FORECAST_DAYS, "空气质量");
	const offset = localDayOffset(date);
	return requestJson(
		AIR_QUALITY_URL,
		{
			latitude: location.lat,
			longitude: location.lon,
			hourly: POLLUTANT_KEYS.join(","),
			timezone: location.timezone,
			start_date: dateISO,
			end_date: dateISO,
		},
		(data) => {
			validateResponseLocation(data, date, offset);
			const hourly = objectField(data.hourly, "空气质量小时数据");
			const rawUnits = objectField(data.hourly_units, "空气质量小时单位");
			if (rawUnits.time !== "iso8601") {
				return invalidResponse("空气质量时间单位");
			}

			const times = hourlyTimes(hourly.time, dateISO);
			const series: AirQualityData["series"] = {};
			const units: AirQualityData["units"] = {};
			let hasSample = false;
			for (const key of POLLUTANT_KEYS) {
				const values = hourly[key];
				const unit = rawUnits[key];
				if (unit !== undefined &&
					unit !== "µg/m³" && unit !== "μg/m³" &&
					!(key === "carbon_monoxide" && unit === "mg/m³")
				) {
					return invalidResponse("污染物浓度单位");
				}
				if (values === undefined || values === null) {
					continue;
				}
				if (typeof unit !== "string") {
					return invalidResponse("缺少污染物浓度单位");
				}
				const samples = finiteSeries(values, times.length, "污染物浓度数组");
				series[key] = samples;
				units[key] = unit;
				hasSample ||= samples.some((value) => value !== null);
			}
			if (!hasSample) {
				throw new OpenMeteoError("no-data", "该日期没有空气质量数据");
			}
			return { times, series, units };
		},
		options,
	);
}
