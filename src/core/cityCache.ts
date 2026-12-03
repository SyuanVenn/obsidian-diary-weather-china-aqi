import type {
	CityCacheSnapshot,
	CityLocation,
	CityRecord,
} from "../types";
import { CITY_PROVIDER } from "../types";
import type { PluginSettings } from "../settings";

export { CITY_PROVIDER };

export const MANUAL_PROVIDER = "manual";
export const LEGACY_PROVIDER = "legacy-cache";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type LocationMap = Record<string, CityLocation>;
type RecordMap = Record<string, CityRecord>;
type AliasMap = Record<string, string>;

export interface CitySelectionChange {
	alias: string;
	location: CityLocation;
	setAsDefault: boolean;
}

export interface CityCacheMigrationPlan {
	applied: boolean;
	next: Pick<
		PluginSettings,
		| "savedLocations"
		| "cityRecords"
		| "cityAliases"
		| "cityCacheVersion"
		| "cityCacheBackup"
	>;
	conflicts: string[];
	migratedAliases: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function hasOwn(value: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(value, key);
}

function isValidTimezone(value: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

/** 安全写入自有属性，避免 "__proto__" 等名字触发原型 setter。 */
function setEntry<T>(target: Record<string, T>, key: string, value: T): void {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		configurable: true,
		writable: true,
	});
}

function cloneMap<T>(value: unknown): Record<string, T> {
	if (!isPlainObject(value)) {
		return {};
	}
	const copy: Record<string, T> = {};
	for (const [key, entry] of Object.entries(value)) {
		setEntry(copy, key, (isPlainObject(entry) ? { ...entry } : entry) as T);
	}
	return copy;
}

function cloneLocationMap(value: unknown): LocationMap {
	return cloneMap<CityLocation>(value);
}

function cloneRecordMap(value: unknown): RecordMap {
	return cloneMap<CityRecord>(value);
}

function cloneAliasMap(value: unknown): AliasMap {
	if (!isPlainObject(value)) {
		return {};
	}
	const copy: AliasMap = {};
	for (const [alias, key] of Object.entries(value)) {
		setEntry(copy, alias, key as string);
	}
	return copy;
}

function cacheVersion(value: unknown): number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0
		? value
		: 0;
}

/**
 * 城市身份键：提供方 + 提供方 ID + 地区/国家 + 坐标。
 * 别名不参与身份，因此同一别名可以重新指向另一条记录而不影响旧记录。
 */
export function cityIdentityKey(record: CityRecord): string {
	return [
		record.provider,
		String(record.providerId),
		record.admin1 ?? "",
		record.country ?? "",
		record.lat.toFixed(6),
		record.lon.toFixed(6),
	]
		.map((part) => encodeURIComponent(part))
		.join("|");
}

export function isUsableLocation(value: unknown): value is CityLocation {
	if (!isPlainObject(value)) {
		return false;
	}
	const location = value as Partial<CityLocation>;
	return (
		typeof location.name === "string" &&
		location.name.trim().length > 0 &&
		typeof location.lat === "number" &&
		Number.isFinite(location.lat) &&
		location.lat >= -90 &&
		location.lat <= 90 &&
		typeof location.lon === "number" &&
		Number.isFinite(location.lon) &&
		location.lon >= -180 &&
		location.lon <= 180 &&
		typeof location.timezone === "string" &&
		location.timezone.trim().length > 0 &&
		isValidTimezone(location.timezone)
	);
}

export function isUsableCityRecord(value: unknown): value is CityRecord {
	if (!isUsableLocation(value)) {
		return false;
	}
	const record = value as Partial<CityRecord>;
	return (
		typeof record.provider === "string" &&
		record.provider.trim().length > 0 &&
		typeof record.providerId === "number" &&
		Number.isInteger(record.providerId) &&
		record.providerId >= 0
	);
}

export function cityRecordFromLocation(
	alias: string,
	location: CityLocation,
	defaultProvider = MANUAL_PROVIDER,
): CityRecord {
	const provider =
		typeof location.provider === "string" && location.provider.trim()
			? location.provider
			: typeof location.providerId === "number" &&
				  Number.isInteger(location.providerId)
				? CITY_PROVIDER
				: defaultProvider;
	return {
		provider,
		providerId:
			typeof location.providerId === "number" &&
			Number.isInteger(location.providerId) &&
			location.providerId >= 0
				? location.providerId
				: 0,
		name: location.name.trim() || alias,
		lat: location.lat,
		lon: location.lon,
		timezone: location.timezone,
		...(typeof location.admin1 === "string" ? { admin1: location.admin1 } : {}),
		...(typeof location.country === "string" ? { country: location.country } : {}),
	};
}

/** 设置页与旧数据兼容层只需要基础字段；提供方身份留在 cityRecords。 */
export function cityLocationFromRecord(record: CityLocation): CityLocation {
	return {
		name: record.name,
		lat: record.lat,
		lon: record.lon,
		timezone: record.timezone,
	};
}

export interface ResolvedCachedCity {
	/** 供请求使用的显示地点（旧结构，不含提供方身份）。 */
	location: CityLocation;
	/** 稳定身份记录：provider/providerId/admin1/country/坐标。 */
	record: CityRecord;
}

/**
 * 先按别名索引解析提供方记录；旧缓存仍可从 savedLocations 镜像读取。
 * 返回同一条记录的身份，供 provenance 摘要使用；不改变旧缓存读取或持久格式。
 * 时区只来自解析出的记录，不使用设备时区。
 */
export function resolveCachedCityRecord(
	settings: PluginSettings,
	alias: string,
): ResolvedCachedCity | undefined {
	const aliases = isPlainObject(settings.cityAliases) ? settings.cityAliases : null;
	const records = isPlainObject(settings.cityRecords) ? settings.cityRecords : null;
	if (aliases && records && hasOwn(aliases, alias)) {
		const key = aliases[alias];
		if (typeof key === "string" && hasOwn(records, key)) {
			const record = records[key];
			if (isUsableCityRecord(record)) {
				return {
					location: cityLocationFromRecord(record),
					record,
				};
			}
		}
	}

	const locations = isPlainObject(settings.savedLocations)
		? settings.savedLocations
		: null;
	if (locations && hasOwn(locations, alias)) {
		const location = locations[alias];
		if (isUsableLocation(location)) {
			return {
				location: cityLocationFromRecord(location),
				record: cityRecordFromLocation(alias, location, LEGACY_PROVIDER),
			};
		}
	}
	return undefined;
}

export function resolveCachedCity(
	settings: PluginSettings,
	alias: string,
): CityLocation | undefined {
	return resolveCachedCityRecord(settings, alias)?.location;
}

function sameRecord(left: CityRecord, right: CityRecord): boolean {
	return (
		left.provider === right.provider &&
		left.providerId === right.providerId &&
		left.name === right.name &&
		left.lat === right.lat &&
		left.lon === right.lon &&
		left.timezone === right.timezone &&
		(left.admin1 ?? "") === (right.admin1 ?? "") &&
		(left.country ?? "") === (right.country ?? "")
	);
}

function currentState(settings: PluginSettings): CityCacheMigrationPlan["next"] {
	return {
		savedLocations: cloneLocationMap(settings.savedLocations),
		cityRecords: cloneRecordMap(settings.cityRecords),
		cityAliases: cloneAliasMap(settings.cityAliases),
		cityCacheVersion: cacheVersion(settings.cityCacheVersion),
		cityCacheBackup: cloneCityCacheSnapshot(settings.cityCacheBackup),
	};
}

/**
 * 一次性迁移旧 savedLocations。已有别名映射或同身份记录时不覆盖，只报告冲突。
 * 迁移成功时在 cityCacheBackup 中保存迁移前快照；重复执行不产生新变化。
 */
export function planCityMigration(
	settings: PluginSettings,
): CityCacheMigrationPlan {
	const state = currentState(settings);
	if (state.cityCacheVersion >= 1) {
		return { applied: false, next: state, conflicts: [], migratedAliases: [] };
	}

	if (!isPlainObject(settings.savedLocations)) {
		return { applied: false, next: state, conflicts: [], migratedAliases: [] };
	}
	const legacyEntries = Object.entries(settings.savedLocations);
	if (legacyEntries.length === 0) {
		return { applied: false, next: state, conflicts: [], migratedAliases: [] };
	}

	const records = state.cityRecords;
	const aliases = state.cityAliases;
	const conflicts: string[] = [];
	const migratedAliases: string[] = [];

	for (const [alias, location] of legacyEntries) {
		if (alias.trim().length === 0 || FORBIDDEN_KEYS.has(alias)) {
			conflicts.push(`旧城市缓存别名「${alias}」无效，未迁移`);
			continue;
		}
		if (!isUsableLocation(location)) {
			conflicts.push(`旧城市缓存「${alias}」缺少有效坐标或时区，未迁移`);
			continue;
		}

		const record = cityRecordFromLocation(alias, location, LEGACY_PROVIDER);
		const key = cityIdentityKey(record);
		if (hasOwn(aliases, alias) && aliases[alias] !== key) {
			conflicts.push(`别名「${alias}」已指向其他城市记录，保留现有映射`);
			continue;
		}
		if (hasOwn(records, key) && !sameRecord(records[key], record)) {
			conflicts.push(`城市记录「${key}」已存在且内容不同，保留现有记录`);
			continue;
		}
		if (!hasOwn(records, key)) {
			setEntry(records, key, record);
		}
		setEntry(aliases, alias, key);
		migratedAliases.push(alias);
	}

	if (migratedAliases.length === 0) {
		return { applied: false, next: state, conflicts, migratedAliases };
	}

	const snapshot: CityCacheSnapshot = {
		savedLocations: cloneLocationMap(settings.savedLocations),
		cityRecords: cloneRecordMap(settings.cityRecords),
		cityAliases: cloneAliasMap(settings.cityAliases),
		cityCacheVersion: cacheVersion(settings.cityCacheVersion),
	};

	return {
		applied: true,
		next: {
			savedLocations: state.savedLocations,
			cityRecords: records,
			cityAliases: aliases,
			cityCacheVersion: 1,
			cityCacheBackup: snapshot,
		},
		conflicts,
		migratedAliases,
	};
}

/** 用迁移前快照恢复城市缓存字段；没有快照时返回 null。 */
export function rollbackCityCache(
	settings: PluginSettings,
): PluginSettings | null {
	const backup = settings.cityCacheBackup;
	if (!isPlainObject(backup)) {
		return null;
	}
	if (
		!isPlainObject(backup.savedLocations) ||
		!isPlainObject(backup.cityRecords) ||
		!isPlainObject(backup.cityAliases)
	) {
		return null;
	}
	return {
		...settings,
		savedLocations: cloneLocationMap(backup.savedLocations),
		cityRecords: cloneRecordMap(backup.cityRecords),
		cityAliases: cloneAliasMap(backup.cityAliases),
		cityCacheVersion: cacheVersion(backup.cityCacheVersion),
		cityCacheBackup: null,
	};
}

/**
 * 写入一次显式城市选择：记录按身份键保存，别名独立指向该键。
 * savedLocations 继续保存旧版镜像，便于旧设置页与旧数据读取。
 */
export function withCitySelection(
	settings: PluginSettings,
	change: CitySelectionChange,
): PluginSettings {
	const record = cityRecordFromLocation(
		change.alias,
		change.location,
		MANUAL_PROVIDER,
	);
	const key = cityIdentityKey(record);

	const savedLocations = cloneLocationMap(settings.savedLocations);
	setEntry(savedLocations, change.alias, cityLocationFromRecord(record));

	const cityRecords = cloneRecordMap(settings.cityRecords);
	setEntry(cityRecords, key, record);

	const cityAliases = cloneAliasMap(settings.cityAliases);
	setEntry(cityAliases, change.alias, key);

	return {
		...settings,
		savedLocations,
		cityRecords,
		cityAliases,
		cityCacheVersion: 1,
		defaultCity: change.setAsDefault ? change.alias : settings.defaultCity,
	};
}

/** 删除别名；只有当没有其他别名引用该记录时才删除记录。 */
export function removeCityAlias(
	settings: PluginSettings,
	alias: string,
): PluginSettings {
	const savedLocations = cloneLocationMap(settings.savedLocations);
	delete savedLocations[alias];

	const cityAliases = cloneAliasMap(settings.cityAliases);
	const key = hasOwn(cityAliases, alias) ? cityAliases[alias] : undefined;
	delete cityAliases[alias];

	const cityRecords = cloneRecordMap(settings.cityRecords);
	if (
		typeof key === "string" &&
		hasOwn(cityRecords, key) &&
		!Object.values(cityAliases).includes(key)
	) {
		delete cityRecords[key];
	}

	return { ...settings, savedLocations, cityRecords, cityAliases };
}

export function cloneCityCacheSnapshot(
	snapshot: CityCacheSnapshot | null | undefined,
): CityCacheSnapshot | null {
	if (!isPlainObject(snapshot)) {
		return null;
	}
	return {
		savedLocations: cloneLocationMap(snapshot.savedLocations),
		cityRecords: cloneRecordMap(snapshot.cityRecords),
		cityAliases: cloneAliasMap(snapshot.cityAliases),
		cityCacheVersion: cacheVersion(snapshot.cityCacheVersion),
	};
}
