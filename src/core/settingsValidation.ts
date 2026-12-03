import { CURRENT_SETTINGS_SCHEMA } from "../settings";
import type { PluginSettings } from "../settings";

export interface SettingsValidationIssue {
	field: string;
	message: string;
}

export class SettingsValidationError extends Error {
	readonly issues: SettingsValidationIssue[];

	constructor(issues: SettingsValidationIssue[]) {
		super(
			`配置有误：${issues
				.map((issue) => `${issue.field}：${issue.message}`)
				.join("；")}`,
		);
		this.name = "SettingsValidationError";
		this.issues = issues;
	}
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const DAILY_FILL_MIN_DELAY_MS = 500;
const DAILY_FILL_MAX_DELAY_MS = 5000;

export function isForbiddenObjectKey(value: string): boolean {
	return FORBIDDEN_KEYS.has(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (
		typeof value !== "object" ||
		value === null ||
		Array.isArray(value)
	) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function hasControlCharacters(value: string): boolean {
	return Array.from(value).some((character) => {
		const code = character.charCodeAt(0);
		return code <= 31 || code === 127;
	});
}

function isValidTimezone(value: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

function validateFolderPath(
	value: unknown,
	add: (field: string, message: string) => void,
): void {
	if (typeof value !== "string") {
		add("diaryFolder", "必须是字符串");
		return;
	}
	if (hasControlCharacters(value)) {
		add("diaryFolder", "不能包含控制字符");
	}
	const path = value.trim();
	if (path === "" || path === "/") {
		return;
	}
	if (path.startsWith("/")) {
		add("diaryFolder", "必须是 vault 相对路径");
	}
	if (path.includes("\\")) {
		add("diaryFolder", "路径必须使用 / 分隔");
	}
	const segments = path.split("/");
	if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
		add("diaryFolder", "不能包含空段、. 或 ..");
	}
}

function validatePropertyKey(
	field: string,
	value: unknown,
	add: (field: string, message: string) => void,
	maxLength?: number,
): string | null {
	if (typeof value !== "string") {
		add(field, "必须是字符串");
		return null;
	}
	if (value.length === 0 || value.trim().length === 0) {
		add(field, "不能为空");
		return null;
	}
	if (value !== value.trim()) {
		add(field, "不能有首尾空白");
		return null;
	}
	if (hasControlCharacters(value)) {
		add(field, "不能包含控制字符");
		return null;
	}
	if (FORBIDDEN_KEYS.has(value)) {
		add(field, "不能使用 __proto__、constructor 或 prototype");
		return null;
	}
	// 历史字段名从未有长度上限；只对新增的 provenanceKey 施加建议上限，
	// 避免升级后把原本可用的旧配置判为无效。
	if (maxLength !== undefined && value.length > maxLength) {
		add(field, `不能超过 ${maxLength} 个字符`);
		return null;
	}
	return value;
}

function validateCoordinate(
	field: string,
	value: unknown,
	min: number,
	max: number,
	add: (field: string, message: string) => void,
): void {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		add(field, "必须是有限数字");
		return;
	}
	if (value < min || value > max) {
		add(field, `必须在 ${min} 到 ${max} 之间`);
	}
}

function validateSavedLocations(
	value: unknown,
	add: (field: string, message: string) => void,
): void {
	if (!isPlainObject(value)) {
		add("savedLocations", "必须是城市对象");
		return;
	}

	for (const [name, entry] of Object.entries(value)) {
		const field = `savedLocations.${name}`;
		if (name.length === 0 || name.trim().length === 0) {
			add(field, "城市名不能为空");
		}
		if (FORBIDDEN_KEYS.has(name)) {
			add(field, "城市名不能使用危险对象键");
		}
		if (!isPlainObject(entry)) {
			add(field, "城市缓存必须是对象");
			continue;
		}

		if (typeof entry.name !== "string" || entry.name.trim().length === 0) {
			add(`${field}.name`, "城市名必须是非空字符串");
		}
		validateCoordinate(`${field}.lat`, entry.lat, -90, 90, add);
		validateCoordinate(`${field}.lon`, entry.lon, -180, 180, add);
		if (typeof entry.timezone !== "string" || entry.timezone.trim().length === 0) {
			add(`${field}.timezone`, "时区必须是非空字符串");
		} else if (!isValidTimezone(entry.timezone)) {
			add(`${field}.timezone`, `时区无效：${entry.timezone}`);
		}
	}
}

function validateCityRecords(
	value: unknown,
	add: (field: string, message: string) => void,
): void {
	if (!isPlainObject(value)) {
		add("cityRecords", "必须是城市记录对象");
		return;
	}
	for (const [key, entry] of Object.entries(value)) {
		const field = `cityRecords.${key}`;
		if (key.length === 0 || FORBIDDEN_KEYS.has(key)) {
			add(field, "城市记录键无效");
		}
		if (!isPlainObject(entry)) {
			add(field, "城市记录必须是对象");
			continue;
		}
		if (typeof entry.provider !== "string" || entry.provider.trim().length === 0) {
			add(`${field}.provider`, "提供方必须是非空字符串");
		}
		if (
			typeof entry.providerId !== "number" ||
			!Number.isInteger(entry.providerId) ||
			entry.providerId < 0
		) {
			add(`${field}.providerId`, "提供方 ID 必须是非负整数");
		}
		if (typeof entry.name !== "string" || entry.name.trim().length === 0) {
			add(`${field}.name`, "城市名必须是非空字符串");
		}
		validateCoordinate(`${field}.lat`, entry.lat, -90, 90, add);
		validateCoordinate(`${field}.lon`, entry.lon, -180, 180, add);
		if (typeof entry.timezone !== "string" || entry.timezone.trim().length === 0) {
			add(`${field}.timezone`, "时区必须是非空字符串");
		} else if (!isValidTimezone(entry.timezone)) {
			add(`${field}.timezone`, `时区无效：${entry.timezone}`);
		}
		if (entry.admin1 !== undefined && typeof entry.admin1 !== "string") {
			add(`${field}.admin1`, "行政区必须是字符串");
		}
		if (entry.country !== undefined && typeof entry.country !== "string") {
			add(`${field}.country`, "国家必须是字符串");
		}
	}
}

function validateCityAliases(
	value: unknown,
	add: (field: string, message: string) => void,
): void {
	if (!isPlainObject(value)) {
		add("cityAliases", "必须是别名对象");
		return;
	}
	for (const [alias, key] of Object.entries(value)) {
		const field = `cityAliases.${alias}`;
		if (alias.length === 0 || alias.trim().length === 0) {
			add(field, "别名不能为空");
		}
		if (FORBIDDEN_KEYS.has(alias)) {
			add(field, "别名不能使用危险对象键");
		}
		if (typeof key !== "string" || key.trim().length === 0) {
			add(field, "必须指向城市记录键");
		}
	}
}

function validateCityCacheBackup(
	value: unknown,
	add: (field: string, message: string) => void,
): void {
	if (value === null) {
		return;
	}
	if (!isPlainObject(value)) {
		add("cityCacheBackup", "必须是对象或 null");
		return;
	}
	if (
		!isPlainObject(value.savedLocations) ||
		!isPlainObject(value.cityRecords) ||
		!isPlainObject(value.cityAliases)
	) {
		add("cityCacheBackup", "快照必须包含城市缓存对象");
	}
	if (
		typeof value.cityCacheVersion !== "number" ||
		!Number.isInteger(value.cityCacheVersion) ||
		value.cityCacheVersion < 0
	) {
		add("cityCacheBackup.cityCacheVersion", "版本必须是非负整数");
	}
}

/**
 * 运行时校验插件配置。返回空数组表示可安全执行写入。
 * 不修改传入对象；原始 data.json 由调用方保留。
 */
export function validateSettings(
	settings: PluginSettings,
): SettingsValidationIssue[] {
	const issues: SettingsValidationIssue[] = [];
	const add = (field: string, message: string): void => {
		issues.push({ field, message });
	};

	if (!isPlainObject(settings)) {
		add("settings", "设置数据必须是对象");
		return issues;
	}

	validateFolderPath(settings.diaryFolder, add);

	if (typeof settings.dateFormat !== "string" || settings.dateFormat.trim().length === 0) {
		add("dateFormat", "必须是非空字符串");
	} else if (hasControlCharacters(settings.dateFormat)) {
		add("dateFormat", "不能包含控制字符");
	}

	if (typeof settings.defaultCity !== "string") {
		add("defaultCity", "必须是字符串");
	} else if (hasControlCharacters(settings.defaultCity)) {
		add("defaultCity", "不能包含控制字符");
	}

	const propertyKeys: Array<[string, unknown]> = [
		["dateKey", settings.dateKey],
		["locationKey", settings.locationKey],
		["weatherKey", settings.weatherKey],
		["aqiKey", settings.aqiKey],
		["provenanceKey", settings.provenanceKey],
	];
	const seenKeys = new Map<string, string[]>();
	for (const [field, value] of propertyKeys) {
		const key = validatePropertyKey(
			field,
			value,
			add,
			field === "provenanceKey" ? 128 : undefined,
		);
		if (key !== null) {
			const existing = seenKeys.get(key) ?? [];
			existing.push(field);
			seenKeys.set(key, existing);
		}
	}
	for (const [key, fields] of seenKeys) {
		if (fields.length > 1) {
			for (const field of fields) {
				add(field, `属性名「${key}」与另一个属性名重复`);
			}
		}
	}

	for (const [field, value] of [
		["weatherTemplate", settings.weatherTemplate],
		["aqiTemplate", settings.aqiTemplate],
	] as Array<[string, unknown]>) {
		if (typeof value !== "string" || value.trim().length === 0) {
			add(field, "必须是非空字符串");
		}
	}

	if (typeof settings.autoFillOnCreate !== "boolean") {
		add("autoFillOnCreate", "必须是布尔值");
	}

	if (typeof settings.provenanceEnabled !== "boolean") {
		add("provenanceEnabled", "必须是布尔值");
	}
	if (typeof settings.autoUpdateWeatherArchive !== "boolean") {
		add("autoUpdateWeatherArchive", "必须是布尔值");
	}
	if (typeof settings.autoUpdateAqiArchive !== "boolean") {
		add("autoUpdateAqiArchive", "必须是布尔值");
	}
	if (
		(settings.autoUpdateWeatherArchive === true ||
			settings.autoUpdateAqiArchive === true) &&
		settings.provenanceEnabled !== true
	) {
		const field =
			settings.autoUpdateWeatherArchive === true
				? "autoUpdateWeatherArchive"
				: "autoUpdateAqiArchive";
		add(field, "开启自动归档更新前必须先开启来源记录");
	}

	if (
		typeof settings.autoFillDelayMs !== "number" ||
		!Number.isFinite(settings.autoFillDelayMs) ||
		!Number.isInteger(settings.autoFillDelayMs) ||
		settings.autoFillDelayMs < DAILY_FILL_MIN_DELAY_MS ||
		settings.autoFillDelayMs > DAILY_FILL_MAX_DELAY_MS
	) {
		add(
			"autoFillDelayMs",
			`必须是 ${DAILY_FILL_MIN_DELAY_MS} 到 ${DAILY_FILL_MAX_DELAY_MS} 之间的整数`,
		);
	}

	validateSavedLocations(settings.savedLocations, add);

	if (
		typeof settings.cityCacheVersion !== "number" ||
		!Number.isInteger(settings.cityCacheVersion) ||
		settings.cityCacheVersion < 0
	) {
		add("cityCacheVersion", "必须是非负整数");
	}

	if (
		typeof settings.settingsSchemaVersion !== "number" ||
		!Number.isInteger(settings.settingsSchemaVersion) ||
		settings.settingsSchemaVersion < 0
	) {
		add("settingsSchemaVersion", "必须是非负整数");
	} else if (settings.settingsSchemaVersion > CURRENT_SETTINGS_SCHEMA) {
		// 不静默降级：更高版本的配置可能含未知语义，写入会破坏它们。
		add(
			"settingsSchemaVersion",
			"由更新版本的插件写入，拒绝降级保存；请升级插件后再编辑",
		);
	}
	validateCityRecords(settings.cityRecords, add);
	validateCityAliases(settings.cityAliases, add);
	validateCityCacheBackup(settings.cityCacheBackup, add);

	return issues;
}

export function assertValidSettings(settings: PluginSettings): void {
	const issues = validateSettings(settings);
	if (issues.length > 0) {
		throw new SettingsValidationError(issues);
	}
}
