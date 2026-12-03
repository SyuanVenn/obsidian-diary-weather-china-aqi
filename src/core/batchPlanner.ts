import { normalizePath } from "obsidian";
import type { App, TFile } from "obsidian";
import {
	isDateBeyondAllForecastGateways,
	localTodayISO,
} from "../api/openMeteo";
import type { PluginSettings } from "../settings";
import type { CityRecord } from "../types";
import {
	hasUnresolvedTemplateMarker,
	isEligibleAutoFillPath,
	normalizeDiaryFolderPath,
} from "./autoFillReadiness";
import {
	boundedValueDigest,
	createBoundedFrontmatterSnapshot,
	createBoundedFrontmatterSnapshotWithFields,
	readVerifiedFrontmatterField,
} from "./boundedSnapshot";
import type { VerifiedFieldRead } from "./boundedSnapshot";
import {
	cityIdentityKey,
	resolveCachedCityRecord,
} from "./cityCache";
import {
	isFieldBlank,
	parseDateValue,
	resolveFilenameDate,
} from "./noteProcessor";
import { readProvenance } from "./provenance";
import { sha256HexPure } from "./provenanceHash";
import { isForbiddenObjectKey } from "./settingsValidation";
import { currentEpochNowMs } from "./taskLifecycle";
import type { TaskToken } from "./taskLifecycle";

/** 规划阶段每扫描多少篇笔记让出一次事件循环，以保证取消/卸载响应。 */
export const BATCH_PLAN_YIELD_CHUNK_SIZE = 50;

const DAY_MS = 86_400_000;
const FIRST_ARCHIVE_DATE = "1940-01-01";
const FIRST_AIR_QUALITY_DATE = "2013-01-01";
const WEATHER_FORECAST_DAYS = 16;
const AIR_QUALITY_FORECAST_DAYS = 7;

export type BatchRowDisposition = "eligible" | "skip" | "conflict";

export interface CompactFieldSnapshot {
	kind: "blank" | "text" | "number" | "boolean" | "complex";
	text: string | null;
	rawDigest: string;
}

export interface BatchConfigSnapshot {
	settingsVersion: number;
	diaryFolder: string;
	dateFormat: string;
	defaultCity: string;
	dateKey: string;
	locationKey: string;
	weatherKey: string;
	aqiKey: string;
	weatherTemplate: string;
	aqiTemplate: string;
	provenanceEnabled: boolean;
	provenanceKey: string;
	configDigest: string;
}

export interface BatchRowPrecondition {
	file: TFile;
	path: string;
	basename: string;
	extension: string;
	dateISO: string;
	dateSource: "frontmatter" | "filename";
	locationName: string;
	locationSource: "note" | "default";
	cityStatus: "cached" | "requires-lookup";
	knownCityIdentityKey: string | null;
	knownCityTimezone: string | null;
	dateField: CompactFieldSnapshot;
	locationField: CompactFieldSnapshot;
	weatherField: CompactFieldSnapshot;
	aqiField: CompactFieldSnapshot;
	provenanceDigest: string | null;
	provenanceReadKind: "absent" | "plugin" | "ignored";
	allowedWriteKeys: readonly string[];
	willWriteWeather: boolean;
	willWriteAqi: boolean;
	willCompleteLocation: boolean;
	willWriteProvenance: boolean;
}

export interface BatchRequestEstimate {
	geocoding: number;
	weather: number;
	aqi: number;
	total: number;
	uncertain: boolean;
}

export interface BatchPlanRow {
	rowId: number;
	file: TFile;
	path: string;
	basename: string;
	disposition: BatchRowDisposition;
	eligible: boolean;
	reasonCode: string;
	reasonText: string;
	dateISO: string | null;
	dateSource: "frontmatter" | "filename" | null;
	locationName: string | null;
	locationSource: "note" | "default" | null;
	cityStatus: "cached" | "requires-lookup" | "none";
	intendedFields: readonly string[];
	willCompleteLocation: boolean;
	willWriteProvenance: boolean;
	estimatedRequests: BatchRequestEstimate;
	precondition: BatchRowPrecondition | null;
}

export interface BatchEstimateSummary {
	totalSelected: number;
	geocoding: number;
	weather: number;
	aqi: number;
	total: number;
	uniqueGeocodingCities: number;
	uniqueWeatherPairs: number;
	uniqueAqiPairs: number;
	uncertainRows: number;
	willCompleteLocationRows: number;
	willWriteProvenanceRows: number;
	disclaimer: string;
}

export interface BatchPlanSummary {
	totalInFolder: number;
	eligibleCount: number;
	skippedCount: number;
	conflictCount: number;
	exclusionCounts: Record<string, number>;
	estimatedRequests: BatchEstimateSummary;
}

export interface BatchPlan {
	planId: number;
	generation: number;
	createdAt: number;
	config: BatchConfigSnapshot;
	rows: BatchPlanRow[];
	summary: BatchPlanSummary;
}

export interface BatchPlanDeps {
	app: App;
	settings: PluginSettings;
	getSettingsVersion: () => number;
	generation: number;
	token?: TaskToken;
	isFileBusy?: (file: TFile) => boolean;
	yieldChunk?: () => Promise<void>;
	chunkSize?: number;
}

export type BatchPlanResult =
	| { status: "ready"; plan: BatchPlan }
	| { status: "cancelled" }
	| { status: "aborted"; reason: string };

let nextPlanId = 1;

const EMPTY_TOP_LEVEL_CANONICALS: ReadonlyMap<string, string> = new Map();

function hasOwn(target: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(target, key);
}

function defaultYield(): Promise<void> {
	if (typeof window !== "undefined" && window.document) {
		return new Promise((resolve) => window.setTimeout(resolve, 0));
	}
	return Promise.resolve();
}

function dateStampUTC(dateISO: string): number {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
		return NaN;
	}
	const ts = Date.parse(`${dateISO}T00:00:00Z`);
	return Number.isFinite(ts) && new Date(ts).toISOString().slice(0, 10) === dateISO
		? ts
		: NaN;
}

function estimateCachedDateCapabilities(
	dateISO: string,
	localToday: string,
): { weatherAvailable: boolean; aqiAvailable: boolean } {
	const day = dateStampUTC(dateISO);
	const localDay = dateStampUTC(localToday);
	const now = currentEpochNowMs();
	const utcToday = Math.floor(now / DAY_MS) * DAY_MS;
	const latestToday = Math.min(localDay, utcToday);
	if (!Number.isFinite(day) || !Number.isFinite(latestToday)) {
		return { weatherAvailable: false, aqiAvailable: false };
	}
	const weatherAvailable =
		day >= dateStampUTC(FIRST_ARCHIVE_DATE) &&
		day <= latestToday + (WEATHER_FORECAST_DAYS - 1) * DAY_MS;
	const aqiAvailable =
		day >= dateStampUTC(FIRST_AIR_QUALITY_DATE) &&
		day <= latestToday + (AIR_QUALITY_FORECAST_DAYS - 1) * DAY_MS;
	return { weatherAvailable, aqiAvailable };
}

function compactSnapshotFromVerifiedRead(
	read: VerifiedFieldRead,
): CompactFieldSnapshot | null {
	if (!read.ok || read.digest === null) {
		return null;
	}
	const raw = read.value;
	if (!read.present || raw === undefined || raw === null) {
		return { kind: "blank", text: null, rawDigest: read.digest };
	}
	if (typeof raw === "string") {
		const text = raw.trim();
		return text.length > 0
			? { kind: "text", text, rawDigest: read.digest }
			: { kind: "blank", text: null, rawDigest: read.digest };
	}
	if (typeof raw === "number") {
		return { kind: "number", text: null, rawDigest: read.digest };
	}
	if (typeof raw === "boolean") {
		return { kind: "boolean", text: null, rawDigest: read.digest };
	}
	return { kind: "complex", text: null, rawDigest: read.digest };
}

function readDetachedProvenance(
	rawProv: unknown,
	provenanceKey: string,
): ReturnType<typeof readProvenance> {
	const detachedContainer: Record<string, unknown> = {};
	if (rawProv !== undefined) {
		Object.defineProperty(detachedContainer, provenanceKey, {
			value: rawProv,
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	return readProvenance(detachedContainer, provenanceKey);
}

export function compactFieldSnapshot(
	frontmatter: Record<string, unknown>,
	key: string,
): CompactFieldSnapshot | null {
	let hasKey = false;
	let raw: unknown = undefined;
	try {
		hasKey = hasOwn(frontmatter, key);
		raw = hasKey ? frontmatter[key] : undefined;
	} catch {
		return null;
	}
	const digestRes = boundedValueDigest(raw);
	if (!digestRes.ok || digestRes.digest === null) {
		return null;
	}

	if (!hasKey || raw === undefined || raw === null) {
		return { kind: "blank", text: null, rawDigest: digestRes.digest };
	}
	if (typeof raw === "string") {
		const text = raw.trim();
		return text.length > 0
			? { kind: "text", text, rawDigest: digestRes.digest }
			: { kind: "blank", text: null, rawDigest: digestRes.digest };
	}
	if (typeof raw === "number") {
		return { kind: "number", text: null, rawDigest: digestRes.digest };
	}
	if (typeof raw === "boolean") {
		return { kind: "boolean", text: null, rawDigest: digestRes.digest };
	}
	return { kind: "complex", text: null, rawDigest: digestRes.digest };
}

export function sameCompactFieldSnapshot(
	left: CompactFieldSnapshot,
	right: CompactFieldSnapshot,
): boolean {
	return (
		left.kind === right.kind &&
		left.text === right.text &&
		left.rawDigest === right.rawDigest
	);
}

export function computeBatchConfigSnapshot(
	settings: PluginSettings,
	settingsVersion: number,
	folder: string,
): BatchConfigSnapshot | null {
	const configFields = {
		diaryFolder: folder,
		dateFormat: settings.dateFormat,
		defaultCity: settings.defaultCity.trim(),
		dateKey: settings.dateKey,
		locationKey: settings.locationKey,
		weatherKey: settings.weatherKey,
		aqiKey: settings.aqiKey,
		weatherTemplate: settings.weatherTemplate,
		aqiTemplate: settings.aqiTemplate,
		provenanceEnabled: settings.provenanceEnabled,
		provenanceKey: settings.provenanceKey,
	};
	const digest = boundedValueDigest(configFields);
	if (!digest.ok || digest.digest === null) {
		return null;
	}
	return {
		settingsVersion,
		...configFields,
		configDigest: digest.digest,
	};
}

function makeNonEligibleRow(params: {
	rowId: number;
	file: TFile;
	disposition: "skip" | "conflict";
	reasonCode: string;
	reasonText: string;
	dateISO?: string | null;
	dateSource?: "frontmatter" | "filename" | null;
	locationName?: string | null;
	locationSource?: "note" | "default" | null;
	cityStatus?: "cached" | "requires-lookup" | "none";
}): BatchPlanRow {
	return {
		rowId: params.rowId,
		file: params.file,
		path: params.file.path,
		basename: params.file.basename,
		disposition: params.disposition,
		eligible: false,
		reasonCode: params.reasonCode,
		reasonText: params.reasonText,
		dateISO: params.dateISO ?? null,
		dateSource: params.dateSource ?? null,
		locationName: params.locationName ?? null,
		locationSource: params.locationSource ?? null,
		cityStatus: params.cityStatus ?? "none",
		intendedFields: [],
		willCompleteLocation: false,
		willWriteProvenance: false,
		estimatedRequests: {
			geocoding: 0,
			weather: 0,
			aqi: 0,
			total: 0,
			uncertain: false,
		},
		precondition: null,
	};
}

function assessBatchRow(params: {
	rowId: number;
	file: TFile;
	app: App;
	settings: PluginSettings;
	isFileBusy?: (file: TFile) => boolean;
}): BatchPlanRow {
	const { rowId, file, app, settings, isFileBusy } = params;

	// 1. 严格保留现有日期文件名过滤语义，不擅自扩大到非日记笔记。
	const filenameDate = resolveFilenameDate(file.basename, settings.dateFormat);
	if (!filenameDate) {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "skip",
			reasonCode: "non-date-filename",
			reasonText: `文件名不符合日期格式 ${settings.dateFormat}`,
		});
	}

	// 2. 元数据缓存检查 + 有界快照校验（绝不读正文、绝不因畸形/超大元数据或陷阱抛错）。
	let rawFrontmatter: unknown = undefined;
	try {
		const cache = app.metadataCache.getFileCache(file);
		rawFrontmatter = cache?.frontmatter;
	} catch {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "conflict",
			reasonCode: "unsafe-frontmatter",
			reasonText: "读取 Frontmatter 元数据时发生异常",
			dateISO: filenameDate,
			dateSource: "filename",
		});
	}

	let frontmatter: Record<string, unknown> = {};
	let topLevelCanonicals: ReadonlyMap<string, string> = EMPTY_TOP_LEVEL_CANONICALS;
	if (rawFrontmatter !== undefined) {
		const fmSnap = createBoundedFrontmatterSnapshotWithFields(rawFrontmatter);
		if (!fmSnap.ok || !fmSnap.topLevelCanonicals) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "unsafe-frontmatter",
				reasonText: `Frontmatter 超出安全限制或包含不支持的值（${fmSnap.reason ?? fmSnap.status}）`,
				dateISO: filenameDate,
				dateSource: "filename",
			});
		}
		frontmatter = rawFrontmatter as Record<string, unknown>;
		topLevelCanonicals = fmSnap.topLevelCanonicals;
	}

	if (isFileBusy?.(file)) {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "conflict",
			reasonCode: "file-busy",
			reasonText: "笔记正在处理中（文件锁占用）",
			dateISO: filenameDate,
			dateSource: "filename",
		});
	}

	try {
		// 3. 解析并冻结相关字段快照（date/location/weather/aqi/provenance），消除重读变化与可变对象间隙。
		const dateRead = readVerifiedFrontmatterField(
			frontmatter,
			settings.dateKey,
			topLevelCanonicals,
		);
		const locationRead = readVerifiedFrontmatterField(
			frontmatter,
			settings.locationKey,
			topLevelCanonicals,
		);
		const weatherRead = readVerifiedFrontmatterField(
			frontmatter,
			settings.weatherKey,
			topLevelCanonicals,
		);
		const aqiRead = readVerifiedFrontmatterField(
			frontmatter,
			settings.aqiKey,
			topLevelCanonicals,
		);
		const provFieldRead = settings.provenanceEnabled
			? readVerifiedFrontmatterField(
					frontmatter,
					settings.provenanceKey,
					topLevelCanonicals,
			  )
			: null;

		const dateField = compactSnapshotFromVerifiedRead(dateRead);
		const locationField = compactSnapshotFromVerifiedRead(locationRead);
		const weatherField = compactSnapshotFromVerifiedRead(weatherRead);
		const aqiField = compactSnapshotFromVerifiedRead(aqiRead);
		if (
			!dateField ||
			!locationField ||
			!weatherField ||
			!aqiField ||
			(provFieldRead !== null &&
				(!provFieldRead.ok || provFieldRead.digest === null))
		) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "unsafe-frontmatter",
				reasonText: "关键字段超出快照安全限制或包含不支持的值",
				dateISO: filenameDate,
				dateSource: "filename",
			});
		}

		// 4. 检测未解析模板标记。
		const rawDate = dateRead.value;
		const rawLocation = locationRead.value;
		const rawWeather = weatherRead.value;
		const rawAqi = aqiRead.value;

		if (
			hasUnresolvedTemplateMarker(rawDate) ||
			hasUnresolvedTemplateMarker(rawLocation) ||
			hasUnresolvedTemplateMarker(rawWeather) ||
			hasUnresolvedTemplateMarker(rawAqi) ||
			(provFieldRead !== null &&
				hasUnresolvedTemplateMarker(provFieldRead.value))
		) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "unresolved-template",
				reasonText: "存在未解析模板占位符，跳过写入",
			});
		}

		// 5. 日期事实解析（dateKey 非空但无效时阻断，不回退文件名）。
		let dateISO: string;
		let dateSource: "frontmatter" | "filename";
		if (!isFieldBlank(rawDate)) {
			const parsed = parseDateValue(rawDate);
			if (!parsed) {
				return makeNonEligibleRow({
					rowId,
					file,
					disposition: "conflict",
					reasonCode: "invalid-date",
					reasonText: `日期属性「${settings.dateKey}」无效`,
				});
			}
			dateISO = parsed;
			dateSource = "frontmatter";
		} else {
			dateISO = filenameDate;
			dateSource = "filename";
		}

		// 6. 检查目标字段（默认非强刷：保留已填写/0/false/复杂/用户旧值）。
		const willWriteWeather = weatherField.kind === "blank";
		const willWriteAqi = aqiField.kind === "blank";
		if (!willWriteWeather && !willWriteAqi) {
			const hasProtectedNonText =
				weatherField.kind === "number" ||
				weatherField.kind === "boolean" ||
				weatherField.kind === "complex" ||
				aqiField.kind === "number" ||
				aqiField.kind === "boolean" ||
				aqiField.kind === "complex";
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "skip",
				reasonCode: "already-filled",
				reasonText: hasProtectedNonText
					? "天气与 AQI 已有内容或受保护的复杂/非文本值（保留原值）"
					: "天气与 AQI 已有内容（默认模式不覆盖）",
				dateISO,
				dateSource,
			});
		}

		// 7. 来源命名空间校验（开启时冲突/外来/损坏/高版本 fail-closed；关闭时不读写元数据）。
		let provenanceDigest: string | null = null;
		let provenanceReadKind: "absent" | "plugin" | "ignored" = "ignored";
		if (provFieldRead !== null) {
			const provRead = readDetachedProvenance(
				provFieldRead.value,
				settings.provenanceKey,
			);
			if (provRead.kind !== "absent" && provRead.kind !== "plugin") {
				return makeNonEligibleRow({
					rowId,
					file,
					disposition: "conflict",
					reasonCode: "provenance-conflict",
					reasonText: `来源属性「${settings.provenanceKey}」${provRead.reason}`,
					dateISO,
					dateSource,
				});
			}
			provenanceDigest = provFieldRead.digest;
			provenanceReadKind = provRead.kind;
		}

	// 8. 地点事实与只读缓存查询。
	let locationName: string;
	let locationSource: "note" | "default";
	if (locationField.kind === "text") {
		locationName = locationField.text as string;
		if (isForbiddenObjectKey(locationName)) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "invalid-location",
				reasonText: "地点名包含不安全键名",
				dateISO,
				dateSource,
			});
		}
		locationSource = "note";
	} else if (locationField.kind === "blank") {
		const defCity = settings.defaultCity.trim();
		if (!defCity) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "skip",
				reasonCode: "missing-location",
				reasonText: `缺少「${settings.locationKey}」属性且未设置默认城市`,
				dateISO,
				dateSource,
			});
		}
		if (
			hasUnresolvedTemplateMarker(defCity) ||
			isForbiddenObjectKey(defCity)
		) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "invalid-location",
				reasonText: "默认城市配置无效",
				dateISO,
				dateSource,
			});
		}
		locationName = defCity;
		locationSource = "default";
	} else {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "conflict",
			reasonCode: "invalid-location",
			reasonText: `地点属性「${settings.locationKey}」不是文本`,
			dateISO,
			dateSource,
		});
	}

	// 9. 纯日期范围与城市缓存能力评估（零网络）。
	if (isDateBeyondAllForecastGateways(dateISO)) {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "skip",
			reasonCode: "date-out-of-range",
			reasonText: "日期超出天气预报与历史归档范围",
			dateISO,
			dateSource,
			locationName,
			locationSource,
		});
	}

	const cached = resolveCachedCityRecord(settings, locationName);
	let cityStatus: "cached" | "requires-lookup";
	let knownCityIdentityKey: string | null = null;
	let knownCityTimezone: string | null = null;
	let estWeather = willWriteWeather ? 1 : 0;
	let estAqi = willWriteAqi ? 1 : 0;
	let estGeo = 0;
	let uncertain = false;

	if (cached) {
		cityStatus = "cached";
		knownCityIdentityKey = cityIdentityKey(cached.record);
		knownCityTimezone = cached.record.timezone;
		let localToday: string;
		try {
			localToday = localTodayISO(cached.location);
		} catch {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "conflict",
				reasonCode: "invalid-city-timezone",
				reasonText: "已缓存城市时区无效，无法核实当地日界",
				dateISO,
				dateSource,
				locationName,
				locationSource,
				cityStatus: "cached",
			});
		}
		const caps = estimateCachedDateCapabilities(dateISO, localToday);
		if (!caps.weatherAvailable) {
			estWeather = 0;
		}
		if (!caps.aqiAvailable) {
			estAqi = 0;
		}
		if (
			(!willWriteWeather || !caps.weatherAvailable) &&
			(!willWriteAqi || !caps.aqiAvailable)
		) {
			return makeNonEligibleRow({
				rowId,
				file,
				disposition: "skip",
				reasonCode: "date-out-of-range",
				reasonText: "日期超出该地点可用天气与 AQI 范围",
				dateISO,
				dateSource,
				locationName,
				locationSource,
				cityStatus: "cached",
			});
		}
	} else {
		cityStatus = "requires-lookup";
		estGeo = 1;
		uncertain = true;
	}

	const willCompleteLocation = locationSource === "default";
	const willWriteProvenance = settings.provenanceEnabled;
	const intendedFields: string[] = [];
	if (willCompleteLocation) {
		intendedFields.push(settings.locationKey);
	}
	if (willWriteWeather) {
		intendedFields.push(settings.weatherKey);
	}
	if (willWriteAqi) {
		intendedFields.push(settings.aqiKey);
	}
	const allowedWriteKeys = [...intendedFields];
	if (willWriteProvenance) {
		allowedWriteKeys.push(settings.provenanceKey);
	}

	const reasonParts: string[] = ["可安全填充"];
	if (willCompleteLocation) {
		reasonParts.push(`将补全默认地点「${locationName}」`);
	}
	if (willWriteProvenance) {
		reasonParts.push(`将记录来源「${settings.provenanceKey}」`);
	}
	if (cityStatus === "requires-lookup") {
		reasonParts.push("城市未缓存（执行时需查询地理编码，多候选将跳过）");
	}

	return {
		rowId,
		file,
		path: file.path,
		basename: file.basename,
		disposition: "eligible",
		eligible: true,
		reasonCode: "ready",
		reasonText: reasonParts.join("；"),
		dateISO,
		dateSource,
		locationName,
		locationSource,
		cityStatus,
		intendedFields,
		willCompleteLocation,
		willWriteProvenance,
		estimatedRequests: {
			geocoding: estGeo,
			weather: estWeather,
			aqi: estAqi,
			total: estGeo + estWeather + estAqi,
			uncertain,
		},
		precondition: {
			file,
			path: file.path,
			basename: file.basename,
			extension: file.extension,
			dateISO,
			dateSource,
			locationName,
			locationSource,
			cityStatus,
			knownCityIdentityKey,
			knownCityTimezone,
			dateField,
			locationField,
			weatherField,
			aqiField,
			provenanceDigest,
			provenanceReadKind,
			allowedWriteKeys,
			willWriteWeather,
			willWriteAqi,
			willCompleteLocation,
			willWriteProvenance,
		},
	};
	} catch {
		return makeNonEligibleRow({
			rowId,
			file,
			disposition: "conflict",
			reasonCode: "unsafe-frontmatter",
			reasonText: "读取或校验 Frontmatter 元数据时发生异常",
			dateISO: filenameDate,
			dateSource: "filename",
		});
	}
}

export function computeBatchEstimateSummary(
	rows: readonly BatchPlanRow[],
	selectedRowIds?: ReadonlySet<number>,
): BatchEstimateSummary {
	const geoCities = new Set<string>();
	const weatherPairs = new Set<string>();
	const aqiPairs = new Set<string>();
	let totalSelected = 0;
	let uncertainRows = 0;
	let willCompleteLocationRows = 0;
	let willWriteProvenanceRows = 0;

	for (const row of rows) {
		if (!row.eligible || !row.precondition) {
			continue;
		}
		if (selectedRowIds && !selectedRowIds.has(row.rowId)) {
			continue;
		}
		totalSelected += 1;
		if (row.willCompleteLocation) {
			willCompleteLocationRows += 1;
		}
		if (row.willWriteProvenance) {
			willWriteProvenanceRows += 1;
		}
		if (row.estimatedRequests.uncertain) {
			uncertainRows += 1;
		}
		const cityKey =
			row.precondition.knownCityIdentityKey ??
			`lookup:${row.precondition.locationName}`;
		if (row.estimatedRequests.geocoding > 0) {
			geoCities.add(row.precondition.locationName);
		}
		if (row.estimatedRequests.weather > 0) {
			weatherPairs.add(`${cityKey}|${row.precondition.dateISO}`);
		}
		if (row.estimatedRequests.aqi > 0) {
			aqiPairs.add(`${cityKey}|${row.precondition.dateISO}`);
		}
	}

	const geocoding = geoCities.size;
	const weather = weatherPairs.size;
	const aqi = aqiPairs.size;
	return {
		totalSelected,
		geocoding,
		weather,
		aqi,
		total: geocoding + weather + aqi,
		uniqueGeocodingCities: geocoding,
		uniqueWeatherPairs: weather,
		uniqueAqiPairs: aqi,
		uncertainRows,
		willCompleteLocationRows,
		willWriteProvenanceRows,
		disclaimer:
			"请求数为只读预检估算（实际数量受本地缓存、队列去重、失败重试、上游接口可用性及多候选城市跳过影响）。",
	};
}

/**
 * 只读合作式批量规划：
 * - 零网络请求、零笔记/配置写入、不读取笔记正文；
 * - 严格限定在目标日记文件夹（或 "/" 根目录）内的 .md 文件；
 * - 按块让出事件循环，支持 1000+ 文件期间即时响应取消/卸载。
 */
export async function planBatchFill(
	deps: BatchPlanDeps,
): Promise<BatchPlanResult> {
	const { app, settings, token } = deps;
	if (token?.isCancelled()) {
		return { status: "cancelled" };
	}

	const folder = normalizeDiaryFolderPath(settings.diaryFolder);
	if (!folder) {
		return { status: "aborted", reason: "未配置日记文件夹" };
	}

	const settingsVersion = deps.getSettingsVersion();
	const config = computeBatchConfigSnapshot(settings, settingsVersion, folder);
	if (!config) {
		return { status: "aborted", reason: "当前配置无法生成安全快照" };
	}

	const inFolderFiles: TFile[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (isEligibleAutoFillPath(file.path, file.extension, folder)) {
			inFolderFiles.push(file);
		}
	}
	inFolderFiles.sort((a, b) => a.path.localeCompare(b.path));

	const yieldFn = deps.yieldChunk ?? defaultYield;
	const chunkSize = Math.max(1, deps.chunkSize ?? BATCH_PLAN_YIELD_CHUNK_SIZE);
	const rows: BatchPlanRow[] = [];
	const exclusionCounts: Record<string, number> = {};
	let eligibleCount = 0;
	let skippedCount = 0;
	let conflictCount = 0;

	for (let i = 0; i < inFolderFiles.length; i++) {
		if (token?.isCancelled()) {
			return { status: "cancelled" };
		}
		if (deps.getSettingsVersion() !== config.settingsVersion) {
			return { status: "aborted", reason: "预览规划期间配置发生变化" };
		}

		const row = assessBatchRow({
			rowId: i,
			file: inFolderFiles[i],
			app,
			settings,
			isFileBusy: deps.isFileBusy,
		});
		rows.push(row);

		if (row.disposition === "eligible") {
			eligibleCount += 1;
		} else {
			if (row.disposition === "skip") {
				skippedCount += 1;
			} else {
				conflictCount += 1;
			}
			exclusionCounts[row.reasonCode] =
				(exclusionCounts[row.reasonCode] ?? 0) + 1;
		}

		if ((i + 1) % chunkSize === 0 && i + 1 < inFolderFiles.length) {
			await yieldFn();
			if (token?.isCancelled()) {
				return { status: "cancelled" };
			}
		}
	}

	const estimatedRequests = computeBatchEstimateSummary(rows);
	return {
		status: "ready",
		plan: {
			planId: nextPlanId++,
			generation: deps.generation,
			createdAt: currentEpochNowMs(),
			config,
			rows,
			summary: {
				totalInFolder: rows.length,
				eligibleCount,
				skippedCount,
				conflictCount,
				exclusionCounts,
				estimatedRequests,
			},
		},
	};
}

/**
 * 复验单行是否仍与预览计划快照一致（执行前 + processFrontMatter 事务内共同调用）。
 */
export function revalidateBatchRowFrontmatter(
	frontmatter: Record<string, unknown>,
	config: BatchConfigSnapshot,
	precondition: BatchRowPrecondition,
): string | null {
	try {
		const fmSnap = createBoundedFrontmatterSnapshotWithFields(frontmatter);
		if (!fmSnap.ok || !fmSnap.topLevelCanonicals) {
			return "笔记 Frontmatter 超出安全限制或包含不支持的值，已跳过写入";
		}

		const topLevelCanonicals = fmSnap.topLevelCanonicals;
		const currentDate = compactSnapshotFromVerifiedRead(
			readVerifiedFrontmatterField(frontmatter, config.dateKey, topLevelCanonicals),
		);
		const currentLocation = compactSnapshotFromVerifiedRead(
			readVerifiedFrontmatterField(
				frontmatter,
				config.locationKey,
				topLevelCanonicals,
			),
		);
		const currentWeather = compactSnapshotFromVerifiedRead(
			readVerifiedFrontmatterField(
				frontmatter,
				config.weatherKey,
				topLevelCanonicals,
			),
		);
		const currentAqi = compactSnapshotFromVerifiedRead(
			readVerifiedFrontmatterField(frontmatter, config.aqiKey, topLevelCanonicals),
		);
		if (!currentDate || !currentLocation || !currentWeather || !currentAqi) {
			return "笔记字段快照无效，已跳过写入";
		}

		if (!sameCompactFieldSnapshot(currentDate, precondition.dateField)) {
			return "笔记日期属性自预览后已变化，未写入";
		}
		if (!sameCompactFieldSnapshot(currentLocation, precondition.locationField)) {
			return "笔记地点属性自预览后已变化，未写入";
		}
		if (!sameCompactFieldSnapshot(currentWeather, precondition.weatherField)) {
			return "天气字段自预览后已变化，未写入";
		}
		if (!sameCompactFieldSnapshot(currentAqi, precondition.aqiField)) {
			return "AQI 字段自预览后已变化，未写入";
		}

		if (config.provenanceEnabled) {
			const provFieldRead = readVerifiedFrontmatterField(
				frontmatter,
				config.provenanceKey,
				topLevelCanonicals,
			);
			if (!provFieldRead.ok || provFieldRead.digest === null) {
				return "来源属性超出安全限制或包含不支持的值，已跳过写入";
			}
			const provRead = readDetachedProvenance(
				provFieldRead.value,
				config.provenanceKey,
			);
			const readKind =
				provRead.kind === "absent" || provRead.kind === "plugin"
					? provRead.kind
					: "conflict";
			if (readKind !== precondition.provenanceReadKind) {
				return "来源命名空间自预览后已冲突或变化，未写入";
			}
			if (provFieldRead.digest !== precondition.provenanceDigest) {
				return "来源属性自预览后已变化，未写入";
			}
		}

		return null;
	} catch {
		return "笔记 Frontmatter 读取或校验失败，已跳过写入";
	}
}

function batchCityFullIdentity(record: CityRecord): string {
	return sha256HexPure(
		JSON.stringify([cityIdentityKey(record), record.timezone]),
	);
}

export function revalidateBatchRowPrecondition(params: {
	app: App;
	settings: PluginSettings;
	settingsVersion: number;
	config: BatchConfigSnapshot;
	precondition: BatchRowPrecondition;
	batchResolvedCities: ReadonlyMap<string, string>;
	frontmatter?: unknown;
	hasFrontmatter?: boolean;
}): string | null {
	const {
		app,
		settings,
		settingsVersion,
		config,
		precondition,
		batchResolvedCities,
	} = params;

	if (settingsVersion !== config.settingsVersion) {
		return "插件设置自预览后已变化，未写入";
	}
	const liveFolder = normalizeDiaryFolderPath(settings.diaryFolder);
	if (liveFolder !== config.diaryFolder) {
		return "日记文件夹设置自预览后已变化，未写入";
	}
	const liveConfig = computeBatchConfigSnapshot(
		settings,
		settingsVersion,
		liveFolder,
	);
	if (!liveConfig || liveConfig.configDigest !== config.configDigest) {
		return "插件配置或模板自预览后已变化，未写入";
	}

	const file = precondition.file;
	if (
		file.path !== precondition.path ||
		file.basename !== precondition.basename ||
		file.extension !== precondition.extension ||
		!isEligibleAutoFillPath(file.path, file.extension, config.diaryFolder) ||
		normalizePath(file.path) !== normalizePath(precondition.path)
	) {
		return "笔记路径或文件名自预览后已变化，未写入";
	}
	if (app.vault.getAbstractFileByPath(precondition.path) !== file) {
		return "笔记已被删除、移动或替换为新文件，未写入";
	}

	let rawFm: unknown;
	try {
		rawFm = params.hasFrontmatter
			? params.frontmatter
			: app.metadataCache.getFileCache(file)?.frontmatter;
	} catch {
		return "笔记 Frontmatter 读取失败，已跳过写入";
	}
	if (rawFm !== undefined) {
		const fmSnap = createBoundedFrontmatterSnapshot(rawFm);
		if (!fmSnap.ok) {
			return "笔记 Frontmatter 超出安全限制或包含不支持的值，已跳过写入";
		}
	}
	const fm: Record<string, unknown> =
		rawFm !== undefined ? (rawFm as Record<string, unknown>) : {};
	const fmErr = revalidateBatchRowFrontmatter(fm, config, precondition);
	if (fmErr !== null) {
		return fmErr;
	}

	const cached = resolveCachedCityRecord(settings, precondition.locationName);
	if (precondition.cityStatus === "cached") {
		if (!cached) {
			return "已知城市缓存已移除，未写入";
		}
		if (
			cityIdentityKey(cached.record) !== precondition.knownCityIdentityKey ||
			cached.record.timezone !== precondition.knownCityTimezone
		) {
			return "已知城市缓存身份自预览后已改变，禁止静默切换目标";
		}
	} else {
		if (cached) {
			const batchKey = batchResolvedCities.get(precondition.locationName);
			if (
				batchKey === undefined ||
				batchKey !== batchCityFullIdentity(cached.record)
			) {
				return "城市缓存自预览后被外部修改，未写入";
			}
		}
	}

	return null;
}

export function validateBatchCityResolution(
	precondition: BatchRowPrecondition,
	alias: string,
	record: CityRecord,
	batchResolvedCities: Map<string, string>,
): string | null {
	if (alias !== precondition.locationName) {
		return "城市别名与预览快照不一致，禁止静默重定位";
	}
	const resolvedKey = cityIdentityKey(record);
	if (precondition.cityStatus === "cached") {
		if (
			resolvedKey !== precondition.knownCityIdentityKey ||
			record.timezone !== precondition.knownCityTimezone
		) {
			return "城市身份与预览快照不一致，禁止静默重定位";
		}
		return null;
	}
	const fullIdentity = batchCityFullIdentity(record);
	const existing = batchResolvedCities.get(alias);
	if (existing !== undefined) {
		if (existing !== fullIdentity) {
			return "城市解析身份与批内已确立身份不一致，禁止静默重定位";
		}
		return null;
	}
	batchResolvedCities.set(alias, fullIdentity);
	return null;
}
