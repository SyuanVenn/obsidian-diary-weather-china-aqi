import type { App, TFile } from "obsidian";
import {
	fetchAirQuality,
	fetchWeather,
	localTodayISO,
} from "../api/openMeteo";
import type { WeatherFetchResult } from "../api/openMeteo";
import type { PluginSettings } from "../settings";
import {
	CURRENT_PROVENANCE_SCHEMA,
	PROVENANCE_WRITER,
	PROVENANCE_WRITER_VERSION,
} from "../types";
import type {
	AqiProvenanceCoverage,
	AqiResult,
	FieldProvenance,
	ProvenanceCoverage,
	ProvenanceLocation,
	ProvenanceNamespace,
	ProvenanceSource,
	ProvenanceState,
	WeatherProvenanceCoverage,
} from "../types";
import { computeDailyAqi } from "./aqi";
import { cityIdentityKey, resolveCachedCityRecord } from "./cityCache";
import type { ResolvedCachedCity } from "./cityCache";
import { renderTemplate } from "./noteProcessor";
import {
	aqiState,
	buildFieldProvenance,
	buildProvenanceLocation,
	canonicalProvenanceJson,
	migrateProvenanceNamespace,
	normalizeDateOnly,
	ownershipOf,
	planRollback,
	provenanceOriginIsTrusted,
	readProvenance,
	weatherState,
} from "./provenance";
import type { HashText, ProvenanceRead } from "./provenance";
import { sha256Hex, sha256HexPure } from "./provenanceHash";
import { TaskCancelledError, isCancelledError } from "./taskLifecycle";
import type { TaskToken } from "./taskLifecycle";

export interface ProvenanceActionDeps {
	app: App;
	settings: PluginSettings;
	getSettingsVersion: () => number;
	token?: TaskToken;
	now?: () => string;
	hash?: HashText;
}

export type ProvenanceField = "weather" | "aqi";

export class ProvenanceActionConflict extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ProvenanceActionConflict";
	}
}

export interface AdoptionFieldSnapshot {
	field: ProvenanceField;
	fieldKey: string;
	/** 当前字段的精确文本（不做 trim）。 */
	currentValue: string;
	renderedValue: string;
	source: ProvenanceSource;
	standard: string | null;
	state: ProvenanceState;
	coverage: ProvenanceCoverage;
	fetchedAt: string;
	eligible: boolean;
	reason?: string;
}

export interface AdoptionPreview {
	filePath: string;
	basename: string;
	settingsVersion: number;
	provenanceEnabled: boolean;
	date: string;
	alias: string;
	locationText: string;
	cityIdentityKey: string;
	location: ProvenanceLocation;
	namespace: ProvenanceNamespace | null;
	namespaceCanonical: string;
	dateKey: string;
	locationKey: string;
	weatherKey: string;
	aqiKey: string;
	provenanceKey: string;
	dateFormat: string;
	weatherTemplate: string;
	aqiTemplate: string;
	fields: AdoptionFieldSnapshot[];
}

export type AdoptionPreviewResult =
	| { status: "ready"; preview: AdoptionPreview }
	| { status: "refused" | "skipped" | "failed" | "cancelled"; reason: string };

export interface AdoptionSelection {
	weather?: boolean;
	aqi?: boolean;
}

export interface AdoptionResult {
	status: "adopted" | "cancelled" | "conflict" | "failed" | "refused";
	written: string[];
	notices: string[];
}

function splitFrontmatter(
	app: App,
	file: TFile,
): Record<string, unknown> {
	return app.metadataCache.getFileCache(file)?.frontmatter ?? {};
}

function rawText(value: unknown): string | null {
	return typeof value === "string" ? value : null;
}

function nonEmptyText(value: unknown): string | null {
	const text = rawText(value);
	return text !== null && text.trim().length > 0 ? text : null;
}

function locationTextOf(frontmatter: Record<string, unknown>, key: string): string | null {
	return nonEmptyText(frontmatter[key]);
}

function parseDateValue(value: unknown): string | null {
	if (value === undefined || value === null) {
		return null;
	}
	if (value instanceof Date) {
		return Number.isNaN(value.getTime())
			? null
			: value.toISOString().slice(0, 10);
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

function matchesFile(app: App, file: TFile, path: string, basename: string): boolean {
	return (
		file.path === path &&
		file.basename === basename &&
		app.vault.getAbstractFileByPath(path) === file
	);
}

function weatherTemplateValues(weather: WeatherFetchResult): Record<string, string | number> {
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
		primary:
			aqi.primaryPollutants.length > 0
				? aqi.primaryPollutants.join("/")
				: "无",
	};
}

function weatherSource(route: "forecast" | "archive"): ProvenanceSource {
	return {
		provider: "open-meteo",
		endpoint: route,
		dataset: "weather",
		model: null,
		sampleType: "daily-model",
		measurement: "model",
	};
}

function aqiSource(): ProvenanceSource {
	return {
		provider: "open-meteo",
		endpoint: "air-quality",
		dataset: "cams",
		model: null,
		sampleType: "instantaneous-model",
		measurement: "model",
	};
}

function weatherCoverage(): WeatherProvenanceCoverage {
	return {
		kind: "weather-daily",
		expectedDays: 1,
		validDays: 1,
		fields: ["weather_code", "temperature_2m_max", "temperature_2m_min"],
	};
}

function aqiCoverage(aqi: AqiResult): AqiProvenanceCoverage {
	const perPollutant: AqiProvenanceCoverage["perPollutant"] = {};
	for (const [label, entry] of Object.entries(aqi.perPollutant)) {
		perPollutant[label] = {
			validHours: entry.validHours,
			expectedHours: entry.expectedHours,
			status: entry.status,
		};
	}
	return {
		kind: "aqi-daily",
		expectedHours: aqi.coverage.expectedHours,
		o3ValidWindows: aqi.coverage.o3ValidWindows,
		o3ExpectedWindows: aqi.coverage.o3ExpectedWindows,
		missing: [...aqi.missing],
		perPollutant,
	};
}

function setFrontmatterEntry(
	frontmatter: Record<string, unknown>,
	key: string,
	value: unknown,
): void {
	Object.defineProperty(frontmatter, key, {
		value,
		enumerable: true,
		configurable: true,
		writable: true,
	});
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function namespaceBase(read: ProvenanceRead): ProvenanceNamespace | null {
	return read.kind === "plugin" ? read.namespace : null;
}

function hasFieldRecord(
	namespace: ProvenanceNamespace | null,
	field: ProvenanceField,
): boolean {
	return namespace !== null && namespace[field] !== undefined;
}

/**
 * 显式单文件采用预览：只读取、只抓取用于匹配的数据，不写任何字段。
 * 旧字段必须是非空精确文本，且新渲染值与之逐字节相等才可标记 adopted-match。
 */
export async function previewLegacyAdoption(
	deps: ProvenanceActionDeps,
	file: TFile,
): Promise<AdoptionPreviewResult> {
	const { app, settings, token } = deps;
	if (token?.isCancelled()) {
		return { status: "cancelled", reason: "任务已取消" };
	}
	if (!settings.provenanceEnabled) {
		return { status: "refused", reason: "未开启来源记录，无法采用旧字段" };
	}
	// 所有设置、文件身份与快照必须在第一个 await（hash/网络请求）前同步冻结。
	const settingsVersion = deps.getSettingsVersion();
	const filePath = file.path;
	const basename = file.basename;
	const dateKey = settings.dateKey;
	const locationKey = settings.locationKey;
	const weatherKey = settings.weatherKey;
	const aqiKey = settings.aqiKey;
	const provenanceKey = settings.provenanceKey;
	const dateFormat = settings.dateFormat;
	const weatherTemplate = settings.weatherTemplate;
	const aqiTemplate = settings.aqiTemplate;

	const frontmatter = splitFrontmatter(app, file);
	const dateISO = resolveNoteDate(file, frontmatter, settings);
	if (!dateISO) {
		return { status: "failed", reason: "无法解析日期" };
	}
	const locationText = locationTextOf(frontmatter, locationKey);
	if (!locationText) {
		return {
			status: "refused",
			reason: "地点字段为空；采用命令要求笔记已明确地点，不使用默认城市",
		};
	}
	const alias = locationText.trim();
	const resolvedCached: ResolvedCachedCity | undefined =
		resolveCachedCityRecord(settings, alias);
	if (!resolvedCached) {
		return {
			status: "refused",
			reason: `地点「${alias}」不在城市缓存中；采用命令不触发地理编码`,
		};
	}
	const cachedRecord = { ...resolvedCached.record };
	const cachedLocation = { ...resolvedCached.location };
	const expectedCityIdentityKey = cityIdentityKey(cachedRecord);

	const read = readProvenance(frontmatter, provenanceKey);
	if (read.kind !== "absent" && read.kind !== "plugin") {
		return { status: "refused", reason: `来源属性不可用：${read.reason}` };
	}
	const namespace = namespaceBase(read);
	const namespaceCanonical = canonicalProvenanceJson(
		frontmatter[provenanceKey],
	);

	const weatherRaw = rawText(frontmatter[weatherKey]);
	const aqiRaw = rawText(frontmatter[aqiKey]);
	const weatherCandidate =
		weatherRaw !== null &&
		weatherRaw.trim().length > 0 &&
		!hasFieldRecord(namespace, "weather");
	const aqiCandidate =
		aqiRaw !== null &&
		aqiRaw.trim().length > 0 &&
		!hasFieldRecord(namespace, "aqi");
	if (!weatherCandidate && !aqiCandidate) {
		return {
			status: "skipped",
			reason: "没有可采用的旧字段（字段为空、非文本或已有来源记录）",
		};
	}

	const now = deps.now ?? (() => window.moment().toISOString());
	const hash = deps.hash ?? sha256Hex;
	const provenanceLocation = await buildProvenanceLocation({
		alias,
		resolvedFrom: "note",
		record: cachedRecord,
		hash,
	});
	if (token?.isCancelled()) {
		return { status: "cancelled", reason: "任务已取消" };
	}
	const localToday = localTodayISO(cachedLocation);
	const fields: AdoptionFieldSnapshot[] = [];

	if (weatherCandidate) {
		if (token?.isCancelled()) {
			return { status: "cancelled", reason: "任务已取消" };
		}
		try {
			const weather = await fetchWeather(cachedLocation, dateISO, { signal: token });
			if (token?.isCancelled()) {
				return { status: "cancelled", reason: "任务已取消" };
			}
			const rendered = renderTemplate(
				weatherTemplate,
				weatherTemplateValues(weather),
			);
			fields.push({
				field: "weather",
				fieldKey: weatherKey,
				currentValue: weatherRaw,
				renderedValue: rendered,
				source: weatherSource(weather.route),
				standard: null,
				state: weatherState(dateISO, localToday, weather.route),
				coverage: weatherCoverage(),
				fetchedAt: now(),
				eligible: rendered.length > 0 && rendered === weatherRaw,
				...(rendered !== weatherRaw
					? { reason: "新抓取渲染值与旧字段不相等，无法确认匹配" }
					: {}),
			});
		} catch (error) {
			if (token?.isCancelled() || isCancelledError(error)) {
				return { status: "cancelled", reason: "任务已取消" };
			}
			return {
				status: "failed",
				reason: `天气匹配抓取失败：${toErrorMessage(error)}`,
			};
		}
	}

	if (token?.isCancelled()) {
		return { status: "cancelled", reason: "任务已取消" };
	}

	if (aqiCandidate) {
		try {
			const airQuality = await fetchAirQuality(cachedLocation, dateISO, { signal: token });
			if (token?.isCancelled()) {
				return { status: "cancelled", reason: "任务已取消" };
			}
			const aqi = computeDailyAqi(airQuality, dateISO);
			if (aqi.value === null) {
				fields.push({
					field: "aqi",
					fieldKey: aqiKey,
					currentValue: aqiRaw,
					renderedValue: "",
					source: aqiSource(),
					standard: null,
					state: aqiState(dateISO, localToday),
					coverage: aqiCoverage(aqi),
					fetchedAt: now(),
					eligible: false,
					reason: "AQI 不可用，无法匹配旧字段",
				});
			} else {
				const rendered = renderTemplate(
					aqiTemplate,
					aqiTemplateValues(aqi),
				);
				fields.push({
					field: "aqi",
					fieldKey: aqiKey,
					currentValue: aqiRaw,
					renderedValue: rendered,
					source: aqiSource(),
					standard: aqi.standard === "unsupported" ? null : aqi.standard,
					state: aqiState(dateISO, localToday),
					coverage: aqiCoverage(aqi),
					fetchedAt: now(),
					eligible: rendered.length > 0 && rendered === aqiRaw,
					...(rendered !== aqiRaw
						? { reason: "新抓取渲染值与旧字段不相等，无法确认匹配" }
						: {}),
				});
			}
		} catch (error) {
			if (token?.isCancelled() || isCancelledError(error)) {
				return { status: "cancelled", reason: "任务已取消" };
			}
			return {
				status: "failed",
				reason: `AQI 匹配抓取失败：${toErrorMessage(error)}`,
			};
		}
	}

	if (token?.isCancelled()) {
		return { status: "cancelled", reason: "任务已取消" };
	}

	if (!fields.some((field) => field.eligible)) {
		return {
			status: "skipped",
			reason: fields.map((field) => field.reason).filter(Boolean).join("；"),
		};
	}

	const preview: AdoptionPreview = {
		filePath,
		basename,
		settingsVersion,
		provenanceEnabled: true,
		date: dateISO,
		alias,
		locationText,
		cityIdentityKey: expectedCityIdentityKey,
		location: provenanceLocation,
		namespace,
		namespaceCanonical,
		dateKey,
		locationKey,
		weatherKey,
		aqiKey,
		provenanceKey,
		dateFormat,
		weatherTemplate,
		aqiTemplate,
		fields,
	};

	if (!settings.provenanceEnabled) {
		return {
			status: "refused",
			reason: "来源记录已在预览抓取期间关闭，未生成采用预览",
		};
	}
	try {
		verifyAdoptionSnapshot(deps, file, preview, splitFrontmatter(app, file), {
			weather: fields.some((field) => field.field === "weather" && field.eligible),
			aqi: fields.some((field) => field.field === "aqi" && field.eligible),
		});
	} catch (error) {
		if (error instanceof ProvenanceActionConflict) {
			return { status: "failed", reason: error.message };
		}
		throw error;
	}

	return { status: "ready", preview };
}

function verifyAdoptionSnapshot(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: AdoptionPreview,
	frontmatter: Record<string, unknown>,
	selection: AdoptionSelection,
): void {
	const { app, settings } = deps;
	if (!settings.provenanceEnabled || !preview.provenanceEnabled) {
		throw new ProvenanceActionConflict("来源记录已关闭，未写入");
	}
	if (deps.getSettingsVersion() !== preview.settingsVersion) {
		throw new ProvenanceActionConflict("插件设置在预览后已变化，未写入");
	}
	if (
		settings.dateKey !== preview.dateKey ||
		settings.locationKey !== preview.locationKey ||
		settings.weatherKey !== preview.weatherKey ||
		settings.aqiKey !== preview.aqiKey ||
		settings.provenanceKey !== preview.provenanceKey ||
		settings.dateFormat !== preview.dateFormat
	) {
		throw new ProvenanceActionConflict("插件字段配置在预览后已变化，未写入");
	}
	if (!matchesFile(app, file, preview.filePath, preview.basename)) {
		throw new ProvenanceActionConflict("笔记已被删除或重命名，未写入");
	}
	if (resolveNoteDate(file, frontmatter, settings) !== preview.date) {
		throw new ProvenanceActionConflict("笔记日期在预览后已变化，未写入");
	}
	if (locationTextOf(frontmatter, settings.locationKey) !== preview.locationText) {
		throw new ProvenanceActionConflict("笔记地点在预览后已变化，未写入");
	}
	const currentCached = resolveCachedCityRecord(settings, preview.alias);
	if (
		!currentCached ||
		cityIdentityKey(currentCached.record) !== preview.cityIdentityKey ||
		currentCached.record.timezone !== preview.location.timezone
	) {
		throw new ProvenanceActionConflict("城市缓存身份在预览后已变化，未写入");
	}
	if (settings.weatherTemplate !== preview.weatherTemplate) {
		throw new ProvenanceActionConflict("天气模板在预览后已变化，未写入");
	}
	if (settings.aqiTemplate !== preview.aqiTemplate) {
		throw new ProvenanceActionConflict("AQI 模板在预览后已变化，未写入");
	}
	if (
		canonicalProvenanceJson(frontmatter[settings.provenanceKey]) !==
		preview.namespaceCanonical
	) {
		throw new ProvenanceActionConflict("来源属性在预览后已变化，未写入");
	}
	for (const field of preview.fields) {
		if (!field.eligible || !selection[field.field]) {
			continue;
		}
		const current = rawText(frontmatter[field.fieldKey]);
		if (current !== field.currentValue) {
			throw new ProvenanceActionConflict(
				`「${field.fieldKey}」在预览后已变化，未写入`,
			);
		}
	}
}

/**
 * 确认采用：重新验证文件身份/设置/日期/地点/值/命名空间/模板后，
 * 只写入 adopted-match 记录，不改动用户字段、地点或日期。
 */
export async function adoptLegacyFields(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: AdoptionPreview,
	selection: AdoptionSelection,
): Promise<AdoptionResult> {
	const { app, settings, token } = deps;
	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}
	const selected = preview.fields.filter(
		(field) => field.eligible && selection[field.field] === true,
	);
	if (selected.length === 0) {
		return { status: "cancelled", written: [], notices: [] };
	}
	try {
		verifyAdoptionSnapshot(
			deps,
			file,
			preview,
			splitFrontmatter(app, file),
			selection,
		);
	} catch (error) {
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`校验采用快照失败：${toErrorMessage(error)}`],
		};
	}

	const now = deps.now ?? (() => window.moment().toISOString());
	const hash = deps.hash ?? sha256Hex;
	const adoptedAt = now();

	const updates: { weather?: FieldProvenance; aqi?: FieldProvenance } = {};
	for (const field of selected) {
		if (token?.isCancelled()) {
			return { status: "cancelled", written: [], notices: [] };
		}
		const template =
			field.field === "weather"
				? preview.weatherTemplate
				: preview.aqiTemplate;
		const record = await buildFieldProvenance({
			fieldKey: field.fieldKey,
			value: field.currentValue,
			date: preview.date,
			location: preview.location,
			source: field.source,
			standard: field.standard,
			fetchedAt: field.fetchedAt,
			state: field.state,
			stateBasis:
				field.field === "weather"
					? "endpoint+plugin-policy"
					: "plugin-policy",
			coverage: field.coverage,
			template,
			provenanceOrigin: "adopted-match",
			adoptedAt,
			matchedAgainst: {
				endpoint: field.source.endpoint,
				fetchedAt: field.fetchedAt,
				date: preview.date,
				identity: preview.location.identity,
				value: field.currentValue,
			},
			hash,
		});
		if (token?.isCancelled()) {
			return { status: "cancelled", written: [], notices: [] };
		}
		updates[field.field] = record;
	}

	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}

	// 所有 await 完成后才进入事务；回调内只做同步比较与写入。
	const before = splitFrontmatter(app, file);
	try {
		verifyAdoptionSnapshot(deps, file, preview, before, selection);
	} catch (error) {
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`校验采用快照失败：${toErrorMessage(error)}`],
		};
	}

	const written: string[] = [];
	let committed = false;
	try {
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未写入");
			}
			verifyAdoptionSnapshot(deps, file, preview, fm, selection);
			const read = readProvenance(fm, settings.provenanceKey);
			const base = namespaceBase(read);
			setFrontmatterEntry(
				fm,
				settings.provenanceKey,
				mergeNamespace(base, updates),
			);
			for (const field of selected) {
				written.push(field.fieldKey);
			}
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed && written.length === 0) {
			return { status: "cancelled", written: [], notices: [] };
		}
		if (error instanceof ProvenanceActionConflict) {
			return {
				status: "conflict",
				written: [],
				notices: [error.message],
			};
		}
		return {
			status: "failed",
			written: [],
			notices: [`写入采用记录失败：${toErrorMessage(error)}`],
		};
	}

	return {
		status: "adopted",
		written,
		notices: [
			`已采用匹配记录：${written.join("、")}。这仅证明本次新抓取值与旧字段匹配，旧字段的原始作者与原始来源仍未知。`,
		],
	};
}

function mergeNamespace(
	base: ProvenanceNamespace | null,
	updates: { weather?: FieldProvenance; aqi?: FieldProvenance },
): ProvenanceNamespace {
	// 只合并本次字段，保留其它字段记录与所有未知键。
	const namespace: Record<string, unknown> = {};
	if (base) {
		for (const [key, value] of Object.entries(base)) {
			Object.defineProperty(namespace, key, {
				value,
				enumerable: true,
				configurable: true,
				writable: true,
			});
		}
	}
	Object.defineProperty(namespace, "schemaVersion", {
		value: CURRENT_PROVENANCE_SCHEMA,
		enumerable: true,
		configurable: true,
		writable: true,
	});
	Object.defineProperty(namespace, "writer", {
		value: PROVENANCE_WRITER,
		enumerable: true,
		configurable: true,
		writable: true,
	});
	if (namespace.writerVersion === undefined) {
		Object.defineProperty(namespace, "writerVersion", {
			value: PROVENANCE_WRITER_VERSION,
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	if (updates.weather !== undefined) {
		Object.defineProperty(namespace, "weather", {
			value: updates.weather,
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	if (updates.aqi !== undefined) {
		Object.defineProperty(namespace, "aqi", {
			value: updates.aqi,
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	return namespace as ProvenanceNamespace;
}

export interface RollbackFieldPlan {
	field: ProvenanceField;
	fieldKey: string;
	currentValue: string;
	previousValue: string;
	date: string;
	locationAlias: string;
	locationResolvedFrom: "note" | "default";
	locationIdentity: string;
	locationTimezone: string;
	templateSha256: string;
}

export interface RollbackPreview {
	filePath: string;
	basename: string;
	settingsVersion: number;
	provenanceEnabled: boolean;
	date: string | null;
	dateKey: string;
	locationKey: string;
	weatherKey: string;
	aqiKey: string;
	provenanceKey: string;
	dateFormat: string;
	weatherTemplate: string;
	aqiTemplate: string;
	namespaceCanonical: string;
	fields: RollbackFieldPlan[];
}

export type RollbackPreviewResult =
	| { status: "ready"; preview: RollbackPreview }
	| { status: "skipped" | "refused"; reason: string };

function noteLocationMatchesRecord(
	settings: PluginSettings,
	frontmatter: Record<string, unknown>,
	location: Pick<ProvenanceLocation, "alias" | "resolvedFrom">,
): boolean {
	const rawLocation = frontmatter[settings.locationKey];
	if (typeof rawLocation === "string") {
		const trimmed = rawLocation.trim();
		if (trimmed.length > 0) {
			return trimmed === location.alias;
		}
		return (
			location.resolvedFrom === "default" &&
			settings.defaultCity.trim() === location.alias
		);
	}
	if (rawLocation === undefined || rawLocation === null) {
		return (
			location.resolvedFrom === "default" &&
			settings.defaultCity.trim() === location.alias
		);
	}
	return false;
}

function validateRollbackRecordContext(
	file: TFile,
	settings: PluginSettings,
	frontmatter: Record<string, unknown>,
	field: ProvenanceField,
	record: FieldProvenance,
): string | null {
	const currentDate = resolveNoteDate(file, frontmatter, settings);
	const recordDate = normalizeDateOnly(record.date);
	if (!currentDate || !recordDate || currentDate !== recordDate) {
		return "笔记当前日期与来源记录不一致，拒绝回滚";
	}
	if (!noteLocationMatchesRecord(settings, frontmatter, record.location)) {
		return "笔记当前地点与来源记录不一致，拒绝回滚";
	}
	const cached = resolveCachedCityRecord(settings, record.location.alias);
	if (!cached) {
		return `地点「${record.location.alias}」不在城市缓存中；回滚不触发地理编码`;
	}
	const identity = sha256HexPure(
		JSON.stringify([
			cityIdentityKey(cached.record),
			cached.record.timezone,
		]),
	);
	if (
		identity !== record.location.identity ||
		cached.record.timezone !== record.location.timezone
	) {
		return "城市缓存身份与来源记录不一致，拒绝回滚";
	}
	const template =
		field === "weather" ? settings.weatherTemplate : settings.aqiTemplate;
	if (sha256HexPure(template) !== record.templateSha256) {
		return "字段模板与来源记录不一致，拒绝回滚";
	}
	return null;
}

function rollbackPlans(
	file: TFile,
	namespace: ProvenanceNamespace,
	settings: PluginSettings,
	frontmatter: Record<string, unknown>,
): { plans: RollbackFieldPlan[]; mismatchReason: string | null } {
	const plans: RollbackFieldPlan[] = [];
	let mismatchReason: string | null = null;
	for (const [field, fieldKey] of [
		["weather", settings.weatherKey],
		["aqi", settings.aqiKey],
	] as Array<[ProvenanceField, string]>) {
		const record = namespace[field] as FieldProvenance | undefined;
		if (record === undefined) {
			continue;
		}
		if (ownershipOf(record, frontmatter[fieldKey], fieldKey).kind !== "plugin") {
			continue;
		}
		const previous = record.previous as FieldProvenance | undefined;
		if (previous === undefined || !provenanceOriginIsTrusted(previous)) {
			continue;
		}
		const text = rawText(frontmatter[fieldKey]);
		if (text === null) {
			continue;
		}
		const mismatch = validateRollbackRecordContext(
			file,
			settings,
			frontmatter,
			field,
			record,
		);
		if (mismatch !== null) {
			mismatchReason ??= mismatch;
			continue;
		}
		const recordDate = normalizeDateOnly(record.date);
		if (!recordDate) {
			mismatchReason ??= "来源记录日期无效，拒绝回滚";
			continue;
		}
		plans.push({
			field,
			fieldKey,
			currentValue: text,
			previousValue: previous.value,
			date: recordDate,
			locationAlias: record.location.alias,
			locationResolvedFrom: record.location.resolvedFrom,
			locationIdentity: record.location.identity,
			locationTimezone: record.location.timezone,
			templateSha256: record.templateSha256,
		});
	}
	return { plans, mismatchReason };
}

export function previewProvenanceRollback(
	deps: ProvenanceActionDeps,
	file: TFile,
): RollbackPreviewResult {
	const { app, settings } = deps;
	const frontmatter = splitFrontmatter(app, file);
	const read = readProvenance(frontmatter, settings.provenanceKey);
	if (read.kind !== "plugin") {
		return {
			status: read.kind === "absent" ? "skipped" : "refused",
			reason:
				read.kind === "absent"
					? "笔记没有来源记录"
					: read.reason,
		};
	}
	const { plans, mismatchReason } = rollbackPlans(
		file,
		read.namespace,
		settings,
		frontmatter,
	);
	if (plans.length === 0) {
		if (mismatchReason !== null) {
			return { status: "refused", reason: mismatchReason };
		}
		return {
			status: "skipped",
			reason: "没有可回滚的一层 previous；普通强制刷新不保存历史值",
		};
	}
	return {
		status: "ready",
		preview: {
			filePath: file.path,
			basename: file.basename,
			settingsVersion: deps.getSettingsVersion(),
			provenanceEnabled: settings.provenanceEnabled,
			date: resolveNoteDate(file, frontmatter, settings),
			dateKey: settings.dateKey,
			locationKey: settings.locationKey,
			weatherKey: settings.weatherKey,
			aqiKey: settings.aqiKey,
			provenanceKey: settings.provenanceKey,
			dateFormat: settings.dateFormat,
			weatherTemplate: settings.weatherTemplate,
			aqiTemplate: settings.aqiTemplate,
			namespaceCanonical: canonicalProvenanceJson(
				frontmatter[settings.provenanceKey],
			),
			fields: plans,
		},
	};
}

export interface ProvenanceActionResult {
	status: "applied" | "cancelled" | "conflict" | "failed";
	written: string[];
	notices: string[];
}

function verifyNamespaceSnapshot(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: { filePath: string; basename: string; settingsVersion: number; namespaceCanonical: string },
	frontmatter: Record<string, unknown>,
): void {
	if (deps.getSettingsVersion() !== preview.settingsVersion) {
		throw new ProvenanceActionConflict("插件设置在预览后已变化，未写入");
	}
	if (!matchesFile(deps.app, file, preview.filePath, preview.basename)) {
		throw new ProvenanceActionConflict("笔记已被删除或重命名，未写入");
	}
	if (
		canonicalProvenanceJson(
			frontmatter[deps.settings.provenanceKey],
		) !== preview.namespaceCanonical
	) {
		throw new ProvenanceActionConflict("来源属性在预览后已变化，未写入");
	}
}

function verifyRollbackSnapshot(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: RollbackPreview,
	frontmatter: Record<string, unknown>,
	selected: readonly RollbackFieldPlan[],
): void {
	const { settings } = deps;
	verifyNamespaceSnapshot(deps, file, preview, frontmatter);
	if (settings.provenanceEnabled !== preview.provenanceEnabled) {
		throw new ProvenanceActionConflict("来源记录开关在预览后已变化，未回滚");
	}
	if (
		settings.dateKey !== preview.dateKey ||
		settings.locationKey !== preview.locationKey ||
		settings.weatherKey !== preview.weatherKey ||
		settings.aqiKey !== preview.aqiKey ||
		settings.provenanceKey !== preview.provenanceKey ||
		settings.dateFormat !== preview.dateFormat ||
		settings.weatherTemplate !== preview.weatherTemplate ||
		settings.aqiTemplate !== preview.aqiTemplate
	) {
		throw new ProvenanceActionConflict("插件设置在预览后已变化，未回滚");
	}
	const currentDate = resolveNoteDate(file, frontmatter, settings);
	if (!currentDate || currentDate !== preview.date) {
		throw new ProvenanceActionConflict("笔记日期在预览后已变化，未回滚");
	}
	const read = readProvenance(frontmatter, settings.provenanceKey);
	if (read.kind !== "plugin") {
		throw new ProvenanceActionConflict("来源属性已不可用，未回滚");
	}
	for (const field of selected) {
		const record = read.namespace[field.field];
		if (record === undefined) {
			throw new ProvenanceActionConflict(
				`没有「${field.fieldKey}」来源记录，未回滚`,
			);
		}
		if (normalizeDateOnly(record.date) !== field.date) {
			throw new ProvenanceActionConflict("来源记录日期与预览不一致，未回滚");
		}
		if (
			record.location.alias !== field.locationAlias ||
			record.location.resolvedFrom !== field.locationResolvedFrom ||
			record.location.identity !== field.locationIdentity ||
			record.location.timezone !== field.locationTimezone ||
			record.templateSha256 !== field.templateSha256
		) {
			throw new ProvenanceActionConflict("来源记录快照在预览后已变化，未回滚");
		}
		const mismatch = validateRollbackRecordContext(
			file,
			settings,
			frontmatter,
			field.field,
			record,
		);
		if (mismatch !== null) {
			throw new ProvenanceActionConflict(mismatch);
		}
	}
}

export async function rollbackProvenanceFields(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: RollbackPreview,
	selection: { weather?: boolean; aqi?: boolean },
): Promise<ProvenanceActionResult> {
	const { app, settings, token } = deps;
	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}
	const selected = preview.fields.filter(
		(field) => selection[field.field] === true,
	);
	if (selected.length === 0) {
		return { status: "cancelled", written: [], notices: [] };
	}
	const now = deps.now ?? (() => window.moment().toISOString());
	const suppressedAt = now();
	const before = splitFrontmatter(app, file);
	try {
		verifyRollbackSnapshot(deps, file, preview, before, selected);
	} catch (error) {
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`校验回滚快照失败：${toErrorMessage(error)}`],
		};
	}

	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}

	const written: string[] = [];
	let committed = false;
	try {
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未回滚");
			}
			verifyRollbackSnapshot(deps, file, preview, fm, selected);
			const read = readProvenance(fm, settings.provenanceKey);
			if (read.kind !== "plugin") {
				throw new ProvenanceActionConflict("来源属性已不可用，未回滚");
			}
			let namespace: ProvenanceNamespace = read.namespace;
			for (const field of selected) {
				const record = namespace[field.field];
				if (record === undefined) {
					throw new ProvenanceActionConflict(
						`没有「${field.fieldKey}」来源记录，未回滚`,
					);
				}
				const planned = planRollback(
					record,
					fm[field.fieldKey],
					suppressedAt,
				);
				if (planned === null) {
					throw new ProvenanceActionConflict(
						`「${field.fieldKey}」当前值或来源记录已变化，拒绝回滚`,
					);
				}
				setFrontmatterEntry(fm, field.fieldKey, planned.record.value);
				namespace = mergeNamespace(
					namespace,
					field.field === "weather"
						? { weather: planned.record }
						: { aqi: planned.record },
				);
				written.push(field.fieldKey);
			}
			setFrontmatterEntry(fm, settings.provenanceKey, namespace);
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed && written.length === 0) {
			return { status: "cancelled", written: [], notices: [] };
		}
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`回滚失败：${toErrorMessage(error)}`],
		};
	}
	return {
		status: "applied",
		written,
		notices: [`已回滚：${written.join("、")}。已抑制后续自动更新。`],
	};
}

export function previewProvenanceRemoval(
	deps: ProvenanceActionDeps,
	file: TFile,
): { status: "ready"; fields: Array<{ field: ProvenanceField; fieldKey: string; value: string }>; preview: { filePath: string; basename: string; settingsVersion: number; namespaceCanonical: string } } | { status: "skipped" | "refused"; reason: string } {
	const { app, settings } = deps;
	const frontmatter = splitFrontmatter(app, file);
	const read = readProvenance(frontmatter, settings.provenanceKey);
	if (read.kind !== "plugin") {
		return {
			status: read.kind === "absent" ? "skipped" : "refused",
			reason:
				read.kind === "absent" ? "笔记没有来源记录" : read.reason,
		};
	}
	const fields: Array<{ field: ProvenanceField; fieldKey: string; value: string }> = [];
	for (const [field, fieldKey] of [
		["weather", settings.weatherKey],
		["aqi", settings.aqiKey],
	] as Array<[ProvenanceField, string]>) {
		const record = read.namespace[field];
		if (record === undefined) {
			continue;
		}
		if (ownershipOf(record, frontmatter[fieldKey], fieldKey).kind !== "plugin") {
			continue;
		}
		fields.push({ field, fieldKey, value: record.value });
	}
	if (fields.length === 0) {
		return {
			status: "skipped",
			reason: "没有可移除的插件来源记录（当前值已不匹配或记录不可信）",
		};
	}
	return {
		status: "ready",
		fields,
		preview: {
			filePath: file.path,
			basename: file.basename,
			settingsVersion: deps.getSettingsVersion(),
			namespaceCanonical: canonicalProvenanceJson(
				frontmatter[settings.provenanceKey],
			),
		},
	};
}

export async function removeProvenanceFields(
	deps: ProvenanceActionDeps,
	file: TFile,
	preview: { filePath: string; basename: string; settingsVersion: number; namespaceCanonical: string },
	selection: { weather?: boolean; aqi?: boolean },
): Promise<ProvenanceActionResult> {
	const { app, settings, token } = deps;
	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}
	const before = splitFrontmatter(app, file);
	try {
		verifyNamespaceSnapshot(deps, file, preview, before);
	} catch (error) {
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`校验移除快照失败：${toErrorMessage(error)}`],
		};
	}
	const selectedFields: ProvenanceField[] = [];
	for (const field of ["weather", "aqi"] as const) {
		if (selection[field] !== true) {
			continue;
		}
		const record = before[settings.provenanceKey];
		if (!isPlainObject(record)) {
			continue;
		}
		selectedFields.push(field);
	}
	if (selectedFields.length === 0) {
		return { status: "cancelled", written: [], notices: [] };
	}

	if (token?.isCancelled()) {
		return { status: "cancelled", written: [], notices: [] };
	}

	const written: string[] = [];
	let committed = false;
	try {
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未移除");
			}
			verifyNamespaceSnapshot(deps, file, preview, fm);
			const read = readProvenance(fm, settings.provenanceKey);
			if (read.kind !== "plugin") {
				throw new ProvenanceActionConflict("来源属性已不可用，未移除");
			}
			const namespace: Record<string, unknown> = {};
			for (const [key, value] of Object.entries(read.namespace)) {
				Object.defineProperty(namespace, key, {
					value,
					enumerable: true,
					configurable: true,
					writable: true,
				});
			}
			for (const field of selectedFields) {
				const fieldKey =
					field === "weather" ? settings.weatherKey : settings.aqiKey;
				const record = read.namespace[field];
				if (
					record === undefined ||
					ownershipOf(record, fm[fieldKey], fieldKey).kind !== "plugin"
				) {
					throw new ProvenanceActionConflict(
						`「${fieldKey}」当前值或来源记录已变化，拒绝移除`,
					);
				}
				delete namespace[field];
				written.push(fieldKey);
			}
			// 不删除命名空间属性，保留其它字段记录与未知键；绝不触碰字段值。
			setFrontmatterEntry(fm, settings.provenanceKey, namespace);
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed && written.length === 0) {
			return { status: "cancelled", written: [], notices: [] };
		}
		if (error instanceof ProvenanceActionConflict) {
			return { status: "conflict", written: [], notices: [error.message] };
		}
		return {
			status: "failed",
			written: [],
			notices: [`移除来源记录失败：${toErrorMessage(error)}`],
		};
	}
	return {
		status: "applied",
		written,
		notices: [`已移除来源记录：${written.join("、")}。天气/AQI 值与其它记录保持不变。`],
	};
}

export type NoteMigrationResult =
	| { status: "absent" | "unchanged" }
	| { status: "migrated" }
	| { status: "refused" | "failed" | "cancelled"; reason: string };

/**
 * 显式迁移单篇笔记的来源命名空间。
 *
 * 当前 schemaVersion 1 是纯无操作：不产生写入。更高/外来/损坏结构拒绝；
 * 没有命名空间的旧字段不属于迁移对象（不猜测来源）。
 */
export async function migrateNoteProvenance(
	deps: ProvenanceActionDeps,
	file: TFile,
): Promise<NoteMigrationResult> {
	if (deps.token?.isCancelled()) {
		return { status: "cancelled", reason: "任务已取消" };
	}
	const frontmatter = splitFrontmatter(deps.app, file);
	const read = readProvenance(
		frontmatter,
		deps.settings.provenanceKey,
	);
	if (read.kind === "absent") {
		return { status: "absent" };
	}
	const raw = frontmatter[deps.settings.provenanceKey];
	const plan = migrateProvenanceNamespace(raw);
	if (!plan.ok) {
		return { status: "refused", reason: plan.reason };
	}
	if (!plan.changed) {
		return { status: "unchanged" };
	}
	const result = await writeMigrationTransaction(
		deps,
		file,
		canonicalProvenanceJson(raw),
		plan.value,
	);
	if (result.ok) {
		return { status: "migrated" };
	}
	if (result.cancelled) {
		return { status: "cancelled", reason: result.reason };
	}
	return { status: "failed", reason: result.reason };
}

/**
 * 受保护的迁移写入：事务内重新核对快照，回调抛错则不提交。
 * 供 migrateNoteProvenance 与合成失败测试共用。
 */
export async function writeMigrationTransaction(
	deps: ProvenanceActionDeps,
	file: TFile,
	expectedCanonical: string,
	next: ProvenanceNamespace,
): Promise<{ ok: true } | { ok: false; reason: string; cancelled?: boolean }> {
	if (deps.token?.isCancelled()) {
		return { ok: false, reason: "任务已取消", cancelled: true };
	}
	const path = file.path;
	const basename = file.basename;
	const version = deps.getSettingsVersion();
	let committed = false;
	try {
		await deps.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (deps.token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未写入");
			}
			if (
				!matchesFile(deps.app, file, path, basename) ||
				deps.getSettingsVersion() !== version ||
				canonicalProvenanceJson(
					fm[deps.settings.provenanceKey],
				) !== expectedCanonical
			) {
				throw new ProvenanceActionConflict(
					"来源属性或笔记在迁移期间已变化，未写入",
				);
			}
			const check = migrateProvenanceNamespace(next);
			if (!check.ok) {
				throw new ProvenanceActionConflict(check.reason);
			}
			setFrontmatterEntry(
				fm,
				deps.settings.provenanceKey,
				check.value,
			);
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed) {
			return { ok: false, reason: toErrorMessage(error), cancelled: true };
		}
		return { ok: false, reason: toErrorMessage(error) };
	}
	return { ok: true };
}

function toErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
