import type { App, TFile } from "obsidian";
import { fetchAirQuality, fetchWeather, geocodeCity } from "../api/openMeteo";
import type { PluginSettings } from "../settings";
import type { AqiResult, CityLocation, WeatherData } from "../types";
import { computeDailyAqi } from "./aqi";

export interface FillDeps {
	app: App;
	settings: PluginSettings;
	saveSettings: () => Promise<void>;
}

export interface FillResult {
	/** 实际写入的 Frontmatter 属性名。 */
	updated: string[];
	/** 需要在界面上提示的降级/失败信息。 */
	notices: string[];
}

/**
 * 解析日期、地点，拉取天气与 AQI，并通过 processFrontMatter 写回当前笔记。
 * 天气与 AQI 独立请求、独立降级：一边失败不影响另一边写入。
 */
export async function fillNote(
	deps: FillDeps,
	file: TFile,
	force: boolean,
): Promise<FillResult> {
	const { app, settings } = deps;
	const frontmatter: Record<string, unknown> =
		app.metadataCache.getFileCache(file)?.frontmatter ?? {};

	const dateISO = resolveNoteDate(file, frontmatter, settings);
	if (!dateISO) {
		throw new Error(
			`无法解析日期：请填写「${settings.dateKey}」属性，或让文件名符合格式 ${settings.dateFormat}`,
		);
	}

	const day = window.moment(dateISO, "YYYY-MM-DD", true);
	const today = window.moment().startOf("day");
	if (day.diff(today, "days") > 15) {
		throw new Error("超出天气预报日期范围（未来 15 天以外）");
	}

	const locationName = resolveLocationName(frontmatter, settings);
	if (!locationName) {
		throw new Error(
			`笔记没有「${settings.locationKey}」属性，且插件未设置默认城市`,
		);
	}

	const location = await resolveCityLocation(deps, locationName);

	const existingWeather = readField(frontmatter, settings.weatherKey);
	const existingAqi = readField(frontmatter, settings.aqiKey);

	const notices: string[] = [];
	const updated: string[] = [];

	let weatherText: string | null = null;
	let aqiText: string | null = null;

	if (force || !existingWeather) {
		try {
			const weather = await fetchWeather(location, dateISO);
			weatherText = renderTemplate(
				settings.weatherTemplate,
				weatherTemplateValues(weather),
			);
		} catch (error) {
			notices.push(`天气获取失败：${toErrorMessage(error)}`);
		}
	}

	if (force || !existingAqi) {
		try {
			const airQuality = await fetchAirQuality(location, dateISO);
			const aqi = computeDailyAqi(airQuality, dateISO);
			if (aqi.value === null) {
				notices.push(
					`AQI 不可用：${aqi.notes.join("；") || "没有可用的污染物数据"}`,
				);
			} else {
				aqiText = renderTemplate(settings.aqiTemplate, aqiTemplateValues(aqi));
				if (aqi.missing.length > 0) {
					notices.push(`AQI 为部分结果，缺项：${aqi.missing.join("、")}`);
				} else {
					for (const note of aqi.notes) {
						notices.push(`AQI 说明：${note}`);
					}
				}
			}
		} catch (error) {
			notices.push(`AQI 获取失败：${toErrorMessage(error)}`);
		}
	}

	const locationMissing = !readField(frontmatter, settings.locationKey);
	if (locationMissing || weatherText !== null || aqiText !== null) {
		await app.fileManager.processFrontMatter(file, (fm) => {
			// 地点只在为空时补全，强制刷新也保留已有地点。
			if (isFieldBlank(fm[settings.locationKey])) {
				fm[settings.locationKey] = locationName;
				updated.push(settings.locationKey);
			}

			if (weatherText !== null && (force || isFieldBlank(fm[settings.weatherKey]))) {
				fm[settings.weatherKey] = weatherText;
				updated.push(settings.weatherKey);
			}

			if (aqiText !== null && (force || isFieldBlank(fm[settings.aqiKey]))) {
				fm[settings.aqiKey] = aqiText;
				updated.push(settings.aqiKey);
			}
		});
	}

	return { updated, notices };
}

/** 优先读 Frontmatter 日期字段，其次按文件名格式严格解析。 */
function resolveNoteDate(
	file: TFile,
	frontmatter: Record<string, unknown>,
	settings: PluginSettings,
): string | null {
	const fromFrontmatter = parseDateValue(frontmatter[settings.dateKey]);
	if (fromFrontmatter) {
		return fromFrontmatter;
	}

	const fromFilename = window.moment(file.basename, settings.dateFormat, true);
	return fromFilename.isValid() ? fromFilename.format("YYYY-MM-DD") : null;
}

function parseDateValue(value: unknown): string | null {
	if (value === undefined || value === null) {
		return null;
	}

	if (value instanceof Date) {
		const parsed = window.moment(value);
		return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
	}

	const text = String(value).trim();
	if (!text) {
		return null;
	}

	const parsed = window.moment(text, ["YYYY-MM-DD", window.moment.ISO_8601], true);
	return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

/** 地点优先取笔记属性，为空时回落到默认城市。 */
function resolveLocationName(
	frontmatter: Record<string, unknown>,
	settings: PluginSettings,
): string | null {
	const fromNote = readField(frontmatter, settings.locationKey);
	if (fromNote) {
		return fromNote;
	}

	const fallback = settings.defaultCity.trim();
	return fallback || null;
}

/** 先查本地缓存；未命中则调用 Geocoding 取第一条结果并写回缓存。 */
async function resolveCityLocation(
	deps: FillDeps,
	name: string,
): Promise<CityLocation> {
	const cached = deps.settings.savedLocations[name];
	if (isUsableLocation(cached)) {
		return cached;
	}

	const candidates = await geocodeCity(name);
	const first = candidates[0];
	if (!first) {
		throw new Error(`未找到城市「${name}」，请在设置中手动添加该地点`);
	}

	const location: CityLocation = {
		name: first.name || name,
		lat: first.lat,
		lon: first.lon,
		timezone: first.timezone,
	};
	deps.settings.savedLocations[name] = location;
	await deps.saveSettings();
	return location;
}

/** 手工改过或旧版本留下的缓存可能缺字段，不可用时就重新查询。 */
function isUsableLocation(value: CityLocation | undefined): value is CityLocation {
	return (
		value !== undefined &&
		Number.isFinite(value.lat) &&
		Number.isFinite(value.lon) &&
		typeof value.timezone === "string" &&
		value.timezone.trim().length > 0
	);
}

/** 替换 {{placeholder}}；未知占位符原样保留。 */
export function renderTemplate(
	template: string,
	values: Record<string, string | number>,
): string {
	return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, key: string) => {
		const value = values[key];
		return value === undefined ? placeholder : String(value);
	});
}

function weatherTemplateValues(weather: WeatherData): Record<string, string | number> {
	return {
		condition: weather.condition,
		tmin: weather.tmin,
		tmax: weather.tmax,
	};
}

function aqiTemplateValues(aqi: AqiResult): Record<string, string | number> {
	return {
		aqi: aqi.value ?? 0,
		category: aqi.category ?? "未知",
		primary: aqi.primaryPollutants.length > 0 ? aqi.primaryPollutants.join("/") : "无",
	};
}

function readField(frontmatter: Record<string, unknown>, key: string): string | null {
	const value = frontmatter[key];
	if (isFieldBlank(value)) {
		return null;
	}
	return String(value).trim();
}

/** YAML 中 `天气:` 会被解析为 null，也算空值。 */
export function isFieldBlank(value: unknown): boolean {
	if (value === undefined || value === null) {
		return true;
	}
	if (typeof value === "string") {
		return value.trim().length === 0;
	}
	return false;
}

export function toErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
