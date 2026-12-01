import { TFile } from "obsidian";
import type { App } from "obsidian";
import { fetchAirQuality, fetchWeather, geocodeCity } from "../api/openMeteo";
import type { PluginSettings } from "../settings";
import type { AqiResult, CityLocation, WeatherData } from "../types";
import { computeDailyAqi } from "./aqi";
import {
	assertValidSettings,
	isForbiddenObjectKey,
} from "./settingsValidation";

export interface FillDeps {
	app: App;
	settings: PluginSettings;
	/** 仅用于写回城市缓存；不得递增配置版本。 */
	saveSettings: () => Promise<void>;
	getSettingsVersion: () => number;
}

export type FillStatus =
	| "success"
	| "partial"
	| "unchanged"
	| "failed"
	| "conflict"
	| "busy"
	| "cancelled";

export type FieldOutcome =
	| "written"
	| "preserved"
	| "missing"
	| "failed"
	| "conflict";

export interface FieldResult {
	key: string;
	outcome: FieldOutcome;
	reason?: string;
}

export interface FillResult {
	status: FillStatus;
	/** 实际写入的 Frontmatter 属性名。 */
	updated: string[];
	/** 按属性名记录逐字段结果。 */
	fields: Record<string, FieldResult>;
	/** 需要在界面上提示的降级/失败/冲突信息。 */
	notices: string[];
}

type FieldKind = "blank" | "text" | "number" | "boolean" | "complex";

interface FieldState {
	kind: FieldKind;
	/** 仅 text 时保存 trim 后的值。 */
	text: string | null;
	raw: unknown;
}

interface NoteSnapshot {
	file: TFile;
	path: string;
	basename: string;
	configVersion: number;
	dateField: FieldState;
	locationField: FieldState;
	weatherField: FieldState;
	aqiField: FieldState;
	dateISO: string;
	locationName: string;
	location: CityLocation;
}

interface PlannedField {
	key: string;
	value: string;
	original: FieldState;
}

interface FillPlan {
	location: PlannedField | null;
	weather: PlannedField | null;
	aqi: PlannedField | null;
}

function getFieldState(
	frontmatter: Record<string, unknown>,
	key: string,
): FieldState {
	const hasKey = Object.prototype.hasOwnProperty.call(frontmatter, key);
	const raw = hasKey ? frontmatter[key] : undefined;

	if (!hasKey || raw === undefined || raw === null) {
		return { kind: "blank", text: null, raw };
	}
	if (typeof raw === "string") {
		const text = raw.trim();
		return text.length > 0
			? { kind: "text", text, raw }
			: { kind: "blank", text: null, raw };
	}
	if (typeof raw === "number") {
		return { kind: "number", text: null, raw };
	}
	if (typeof raw === "boolean") {
		return { kind: "boolean", text: null, raw };
	}
	return { kind: "complex", text: null, raw };
}

function stableValue(value: unknown): string {
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}

function sameFieldState(left: FieldState, right: FieldState): boolean {
	if (left.kind === "blank" || right.kind === "blank") {
		return left.kind === "blank" && right.kind === "blank";
	}
	if (left.kind !== right.kind) {
		return false;
	}
	if (left.kind === "text") {
		return left.text === right.text;
	}
	if (left.kind === "number" || left.kind === "boolean") {
		return Object.is(left.raw, right.raw);
	}
	return stableValue(left.raw) === stableValue(right.raw);
}

function isTextValueWritable(
	current: FieldState,
	original: FieldState,
	force: boolean,
): boolean {
	if (current.kind === "number" || current.kind === "boolean" || current.kind === "complex") {
		return false;
	}

	if (!force) {
		return current.kind === "blank" && original.kind === "blank";
	}

	if (current.kind === "blank") {
		return original.kind === "blank" || original.kind === "text";
	}

	return (
		current.kind === "text" &&
		original.kind === "text" &&
		current.text === original.text
	);
}

function createFieldResult(
	key: string,
	outcome: FieldOutcome,
	reason?: string,
): FieldResult {
	return { key, outcome, ...(reason ? { reason } : {}) };
}

function buildFields(
	settings: PluginSettings,
	results: {
		location: FieldResult;
		weather: FieldResult;
		aqi: FieldResult;
	},
): Record<string, FieldResult> {
	return {
		[settings.locationKey]: results.location,
		[settings.weatherKey]: results.weather,
		[settings.aqiKey]: results.aqi,
	};
}

/**
 * 解析日期、地点，拉取天气与 AQI，并通过 processFrontMatter 写回当前笔记。
 *
 * 写入分四步：读取快照 → 网络查询 → 生成写入计划 → 提交前重新验证。
 * 天气与 AQI 独立请求、独立降级；源字段或设置变化时整篇不写。
 */
export async function fillNote(
	deps: FillDeps,
	file: TFile,
	force: boolean,
): Promise<FillResult> {
	const { app, settings } = deps;
	assertValidSettings(settings);

	const frontmatter: Record<string, unknown> =
		app.metadataCache.getFileCache(file)?.frontmatter ?? {};
	const dateField = getFieldState(frontmatter, settings.dateKey);
	const dateResolution = resolveNoteDate(file, frontmatter, settings);
	if (!dateResolution) {
		throw new Error(
			`无法解析日期：请填写「${settings.dateKey}」属性，或让文件名符合格式 ${settings.dateFormat}`,
		);
	}
	const dateISO = dateResolution;

	const day = window.moment(dateISO, "YYYY-MM-DD", true);
	const today = window.moment().startOf("day");
	if (day.diff(today, "days") > 15) {
		throw new Error("超出天气预报日期范围（未来 15 天以外）");
	}

	const locationField = getFieldState(frontmatter, settings.locationKey);
	let locationName: string;
	if (locationField.kind === "text") {
		locationName = locationField.text as string;
	} else if (locationField.kind === "blank") {
		locationName = settings.defaultCity.trim();
		if (!locationName) {
			throw new Error(
				`笔记没有「${settings.locationKey}」属性，且插件未设置默认城市`,
			);
		}
	} else {
		throw new Error(
			`地点属性「${settings.locationKey}」不是文本，无法确定城市`,
		);
	}

	// 网络查询前固定快照：文件身份、配置版本和目标字段原值。
	const weatherField = getFieldState(frontmatter, settings.weatherKey);
	const aqiField = getFieldState(frontmatter, settings.aqiKey);
	const configVersion = deps.getSettingsVersion();
	const snapshotPath = file.path;
	const snapshotBasename = file.basename;

	const location = await resolveCityLocation(deps, locationName);

	const snapshot: NoteSnapshot = {
		file,
		path: snapshotPath,
		basename: snapshotBasename,
		configVersion,
		dateField,
		locationField,
		weatherField,
		aqiField,
		dateISO,
		locationName,
		location,
	};
	const notices: string[] = [];
	const updated: string[] = [];

	const weatherFetch = shouldFetchTarget(weatherField, force);
	const aqiFetch = shouldFetchTarget(aqiField, force);

	let weatherText: string | null = null;
	let aqiText: string | null = null;
	let weatherFailure: string | null = null;
	let aqiFailure: string | null = null;
	let aqiMissing: string | null = null;

	if (weatherFetch) {
		try {
			const weather = await fetchWeather(location, dateISO);
			weatherText = renderTemplate(
				settings.weatherTemplate,
				weatherTemplateValues(weather),
			);
		} catch (error) {
			weatherFailure = toErrorMessage(error);
			notices.push(`天气获取失败：${weatherFailure}`);
		}
	}

	if (aqiFetch) {
		try {
			const airQuality = await fetchAirQuality(location, dateISO);
			const aqi = computeDailyAqi(airQuality, dateISO);
			if (aqi.value === null) {
				aqiMissing = aqi.notes.join("；") || "没有可用的污染物数据";
				notices.push(`AQI 不可用：${aqiMissing}`);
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
			aqiFailure = toErrorMessage(error);
			notices.push(`AQI 获取失败：${aqiFailure}`);
		}
	}

	const plan: FillPlan = {
		location:
			locationField.kind === "blank"
				? {
						key: settings.locationKey,
						value: locationName,
						original: locationField,
					}
				: null,
		weather:
			weatherText !== null
				? {
						key: settings.weatherKey,
						value: weatherText,
						original: weatherField,
					}
				: null,
		aqi:
			aqiText !== null
				? {
						key: settings.aqiKey,
						value: aqiText,
						original: aqiField,
					}
				: null,
	};

	const initialFields = {
		location: createFieldResult(
			settings.locationKey,
			"preserved",
			plan.location ? "待提交" : "已有地点",
		),
		weather: createInitialTargetResult(
			settings.weatherKey,
			weatherFetch,
			weatherText,
			weatherFailure,
			weatherField,
		),
		aqi: createInitialTargetResult(
			settings.aqiKey,
			aqiFetch,
			aqiText,
			aqiFailure ?? aqiMissing,
			aqiField,
		),
	};
	if (aqiMissing !== null) {
		initialFields.aqi = createFieldResult(
			settings.aqiKey,
			"missing",
			aqiMissing,
		);
	}

	const hasPlannedWrite =
		plan.location !== null || plan.weather !== null || plan.aqi !== null;

	if (!hasPlannedWrite) {
		return finalizeFillResult(
			buildFields(settings, initialFields),
			updated,
			notices,
		);
	}

	// 预检查文件身份与配置版本，避免明显过期时进入 processFrontMatter。
	const currentFile = app.vault.getAbstractFileByPath(snapshot.path);
	if (
		!currentFile ||
		!(currentFile instanceof TFile) ||
		currentFile !== snapshot.file ||
		currentFile.path !== snapshot.path ||
		currentFile.basename !== snapshot.basename
	) {
		return conflictResult(
			buildFields(settings, initialFields),
			notices,
			"笔记已被删除或重命名，未写入",
		);
	}
	if (deps.getSettingsVersion() !== snapshot.configVersion) {
		return conflictResult(
			buildFields(settings, initialFields),
			notices,
			"插件设置在请求期间已变化，未写入",
		);
	}

	const fields: Record<string, FieldResult> = buildFields(settings, {
		location: plan.location
			? createFieldResult(settings.locationKey, "preserved", "待提交")
			: createFieldResult(settings.locationKey, "preserved", "已有地点"),
		weather: plan.weather
			? createFieldResult(settings.weatherKey, "preserved", "待提交")
			: initialFields.weather,
		aqi: plan.aqi
			? createFieldResult(settings.aqiKey, "preserved", "待提交")
			: initialFields.aqi,
	});

	let sourceConflict: string | null = null;

	try {
		await app.fileManager.processFrontMatter(file, (fm) => {
			if (deps.getSettingsVersion() !== snapshot.configVersion) {
				sourceConflict = "插件设置在请求期间已变化，未写入";
				return;
			}

			const currentDate = getFieldState(fm, settings.dateKey);
			const currentLocation = getFieldState(fm, settings.locationKey);
			if (!sameFieldState(currentDate, snapshot.dateField)) {
				sourceConflict = "笔记日期属性在请求期间被修改，未写入";
				return;
			}
			if (!sameFieldState(currentLocation, snapshot.locationField)) {
				sourceConflict = "笔记地点属性在请求期间被修改，未写入";
				return;
			}

			if (plan.location && plan.location.original.kind === "blank") {
				if (currentLocation.kind === "blank") {
					fm[plan.location.key] = plan.location.value;
					updated.push(plan.location.key);
					fields[plan.location.key] = createFieldResult(
						plan.location.key,
						"written",
					);
				} else {
					fields[plan.location.key] = createFieldResult(
						plan.location.key,
						"conflict",
						"地点在请求期间被修改",
					);
				}
			}

			if (plan.weather) {
				const current = getFieldState(fm, plan.weather.key);
				if (
					isTextValueWritable(
						current,
						plan.weather.original,
						force,
					)
				) {
					fm[plan.weather.key] = plan.weather.value;
					updated.push(plan.weather.key);
					fields[plan.weather.key] = createFieldResult(
						plan.weather.key,
						"written",
					);
				} else {
					fields[plan.weather.key] = createFieldResult(
						plan.weather.key,
						"conflict",
						"天气字段在请求期间被修改或类型不支持",
					);
				}
			}

			if (plan.aqi) {
				const current = getFieldState(fm, plan.aqi.key);
				if (
					isTextValueWritable(current, plan.aqi.original, force)
				) {
					fm[plan.aqi.key] = plan.aqi.value;
					updated.push(plan.aqi.key);
					fields[plan.aqi.key] = createFieldResult(
						plan.aqi.key,
						"written",
					);
				} else {
					fields[plan.aqi.key] = createFieldResult(
						plan.aqi.key,
						"conflict",
						"AQI 字段在请求期间被修改或类型不支持",
					);
				}
			}
		});
	} catch (error) {
		const stillExists = app.vault.getAbstractFileByPath(snapshot.path);
		if (!stillExists) {
			return conflictResult(
				fields,
				notices,
				`笔记已被删除或重命名：${toErrorMessage(error)}`,
			);
		}
		throw error;
	}

	if (sourceConflict !== null) {
		return conflictResult(fields, notices, sourceConflict);
	}

	for (const field of Object.values(fields)) {
		if (field.outcome === "conflict") {
			notices.push(`冲突：「${field.key}」在请求期间被修改，未覆盖`);
		}
	}

	return finalizeFillResult(fields, updated, notices);
}

function shouldFetchTarget(field: FieldState, force: boolean): boolean {
	if (field.kind === "blank") {
		return true;
	}
	if (!force) {
		return false;
	}
	return field.kind === "text";
}

function createInitialTargetResult(
	key: string,
	fetchRequired: boolean,
	text: string | null,
	failure: string | null,
	original: FieldState,
): FieldResult {
	if (text !== null) {
		return createFieldResult(key, "preserved", "待提交");
	}
	if (failure !== null) {
		return createFieldResult(key, "failed", failure);
	}
	if (fetchRequired) {
		return createFieldResult(key, "failed", "没有生成写入值");
	}
	if (original.kind === "blank") {
		return createFieldResult(key, "preserved");
	}
	if (original.kind === "text") {
		return createFieldResult(key, "preserved", "已有值");
	}
	return createFieldResult(key, "preserved", "非文本值不覆盖");
}

function finalizeFillResult(
	fields: Record<string, FieldResult>,
	updated: string[],
	notices: string[],
): FillResult {
	const outcomes = Object.values(fields).map((field) => field.outcome);
	const hasFailure = outcomes.some(
		(outcome) => outcome === "failed" || outcome === "missing",
	);
	const hasConflict = outcomes.some((outcome) => outcome === "conflict");

	let status: FillStatus;
	if (updated.length > 0) {
		status = hasFailure || hasConflict ? "partial" : "success";
	} else if (hasConflict) {
		status = "conflict";
	} else if (hasFailure) {
		status = "failed";
	} else {
		status = "unchanged";
	}

	return { status, updated, fields, notices };
}

function conflictResult(
	fields: Record<string, FieldResult>,
	notices: string[],
	reason: string,
): FillResult {
	const fieldMap: Record<string, FieldResult> = {};
	for (const key of Object.keys(fields)) {
		fieldMap[key] = createFieldResult(key, "conflict", reason);
	}
	if (!notices.some((notice) => notice.includes("冲突"))) {
		notices.push(`冲突：${reason}`);
	}
	return {
		status: "conflict",
		updated: [],
		fields: fieldMap,
		notices,
	};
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

	if (typeof value !== "string") {
		return null;
	}

	const text = value.trim();
	if (!text) {
		return null;
	}

	const parsed = window.moment(text, ["YYYY-MM-DD", window.moment.ISO_8601], true);
	return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

/** 先查本地缓存；未命中则调用 Geocoding 取第一条结果并写回缓存。 */
async function resolveCityLocation(
	deps: FillDeps,
	name: string,
): Promise<CityLocation> {
	if (isForbiddenObjectKey(name)) {
		throw new Error(`地点名「${name}」不可用作缓存键`);
	}

	const hasCached = Object.prototype.hasOwnProperty.call(
		deps.settings.savedLocations,
		name,
	);
	const cached = hasCached ? deps.settings.savedLocations[name] : undefined;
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
	Object.defineProperty(deps.settings.savedLocations, name, {
		value: location,
		enumerable: true,
		configurable: true,
		writable: true,
	});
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
