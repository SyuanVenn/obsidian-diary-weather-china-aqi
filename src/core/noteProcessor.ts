import type { App, TFile } from "obsidian";
import {
	OpenMeteoError,
	fetchAirQuality,
	fetchWeather,
	geocodeCity,
	isDateBeyondAllForecastGateways,
	localTodayISO,
} from "../api/openMeteo";
import type { WeatherFetchResult } from "../api/openMeteo";
import type { PluginSettings } from "../settings";
import type {
	AqiProvenanceCoverage,
	AqiResult,
	CityLocation,
	CityRecord,
	FieldProvenance,
	GeoCandidate,
	ProvenanceLocation,
	ProvenanceNamespace,
	ProvenancePending,
	ProvenanceSource,
	WeatherData,
	WeatherProvenanceCoverage,
} from "../types";
import { computeDailyAqi } from "./aqi";
import {
	CITY_PROVIDER,
	cityIdentityKey,
	cityRecordFromLocation,
	resolveCachedCityRecord,
} from "./cityCache";
import type { ResolvedCachedCity } from "./cityCache";
import {
	aqiState,
	buildFieldProvenance,
	buildProvenanceLocation,
	cityIdentityDigest,
	isFieldProvenance,
	isWeatherArchiveEligible,
	matchesOwnedValue,
	mergeProvenanceNamespace,
	normalizeDateOnly,
	normalizeIsoTimestamp,
	provenanceOriginIsTrusted,
	readProvenance,
	stripForPrevious,
	weatherState,
	withPending,
} from "./provenance";
import type { HashText, ProvenanceRead } from "./provenance";
import { sha256Hex } from "./provenanceHash";
import {
	TaskCancelledError,
	isCancelledError,
} from "./taskLifecycle";
import type { TaskToken } from "./taskLifecycle";
import {
	boundedValueDigest,
	createBoundedValueSnapshot,
} from "./boundedSnapshot";
import {
	assertValidSettings,
	isForbiddenObjectKey,
} from "./settingsValidation";

export interface BatchNoteGuard {
	allowedWriteKeys: ReadonlySet<string>;
	validatePreRequest: (frontmatter?: unknown) => string | null;
	validateFrontmatter?: (fm: Record<string, unknown>) => string | null;
	validateCityResolution?: (alias: string, record: CityRecord) => string | null;
	validateInTransaction: (fm: Record<string, unknown>) => string | null;
}

export interface FillDeps {
	app: App;
	settings: PluginSettings;
	/** 仅用于写回城市缓存；不得递增配置版本。 */
	cacheLocation: (
		name: string,
		location: CityLocation,
		configVersion: number,
		token?: TaskToken,
	) => Promise<CityLocation | null>;
	getSettingsVersion: () => number;
	/** 可选的任务取消与世代令牌；未传时保持既有直接调用行为。 */
	token?: TaskToken;
	/** 摘要实现；默认 WebCrypto 优先、纯 TypeScript 后备。 */
	hash?: HashText;
	/** 接受响应时的 UTC ISO 时钟；默认使用 window.moment。 */
	now?: () => string;
	/** 批量执行前置条件与允许写入字段守卫；在请求前和写入回调内同步复验。 */
	batchGuard?: BatchNoteGuard;
}

export type FillStatus =
	| "success"
	| "partial"
	| "unchanged"
	| "failed"
	| "conflict"
	| "busy"
	| "cancelled"
	/** 后台/批量场景遇到城市歧义（多候选、零结果、解析失败）时整篇跳过。 */
	| "skipped";

export type FieldOutcome =
	| "written"
	| "preserved"
	| "missing"
	| "failed"
	| "conflict"
	| "skipped";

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
}

/** 请求前的来源命名空间快照；canonical 用于检测同步方写入。 */
interface ProvenanceSnapshot {
	read: ProvenanceRead;
	canonical: string;
}

interface PlannedField {
	key: string;
	value: string;
	original: FieldState;
	provenance?: FieldProvenance;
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
	return { kind: "complex", text: null, raw: stableValue(raw) };
}

function stableValue(value: unknown): string {
	const digest = boundedValueDigest(value);
	if (digest.ok && digest.digest !== null) {
		return digest.digest;
	}
	// 不安全/不可序列化值绝不返回常量哨兵；返回唯一标记以阻止误判相等。
	return `__unsafe_value_${Math.random().toString(36)}__`;
}

function sameFieldState(left: FieldState, right: FieldState): boolean {
	return left.kind === right.kind && Object.is(left.raw, right.raw);
}

function isTextValueWritable(
	current: FieldState,
	original: FieldState,
	force: boolean,
): boolean {
	return (
		(current.kind === "blank" || (force && current.kind === "text")) &&
		sameFieldState(current, original)
	);
}

class NoteWriteConflict extends Error {}

function matchesSnapshotFile(app: App, snapshot: NoteSnapshot): boolean {
	return (
		snapshot.file.path === snapshot.path &&
		snapshot.file.basename === snapshot.basename &&
		app.vault.getAbstractFileByPath(snapshot.path) === snapshot.file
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
	const { app, settings, token, batchGuard } = deps;
	assertValidSettings(settings);
	if (token?.isCancelled()) {
		return cancelledResult(settings, []);
	}
	const notices: string[] = [];
	const hash = deps.hash ?? sha256Hex;
	const now = deps.now ?? (() => window.moment().toISOString());

	let rawFrontmatter: unknown;
	try {
		rawFrontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	} catch (error) {
		if (batchGuard) {
			return conflictResult(settings, notices, "读取笔记 Frontmatter 失败，未写入");
		}
		throw error;
	}

	if (batchGuard) {
		const preErr = batchGuard.validatePreRequest(rawFrontmatter);
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		if (preErr !== null) {
			return conflictResult(settings, notices, preErr);
		}
	}

	let frontmatter: Record<string, unknown>;
	if (batchGuard) {
		const captured: Record<string, unknown> = {};
		const sourceFm =
			rawFrontmatter !== undefined &&
			rawFrontmatter !== null &&
			typeof rawFrontmatter === "object"
				? (rawFrontmatter as Record<string, unknown>)
				: {};
		const relevantKeys = [
			settings.dateKey,
			settings.locationKey,
			settings.weatherKey,
			settings.aqiKey,
		];
		if (settings.provenanceEnabled) {
			relevantKeys.push(settings.provenanceKey);
		}
		try {
			for (const key of relevantKeys) {
				if (Object.prototype.hasOwnProperty.call(sourceFm, key)) {
					setFrontmatterEntry(captured, key, sourceFm[key]);
				}
			}
		} catch {
			return conflictResult(settings, notices, "读取笔记 Frontmatter 字段失败，未写入");
		}
		if (batchGuard.validateFrontmatter) {
			const fmErr = batchGuard.validateFrontmatter(captured);
			if (token?.isCancelled()) {
				return cancelledResult(settings, []);
			}
			if (fmErr !== null) {
				return conflictResult(settings, notices, fmErr);
			}
		}
		frontmatter = captured;
	} else {
		frontmatter = (rawFrontmatter ?? {}) as Record<string, unknown>;
	}
	const dateField = getFieldState(frontmatter, settings.dateKey);
	const dateResolution = resolveNoteDate(file, frontmatter, settings);
	if (!dateResolution) {
		throw new Error(
			`无法解析日期：请填写「${settings.dateKey}」属性，或让文件名符合格式 ${settings.dateFormat}`,
		);
	}
	const dateISO = dateResolution;

	// 城市未知时也能确定：超出天气和空气质量共同外界限的日期既无法取数，
	// 也不应为了补写默认地点而先提交地理编码。地点级范围仍由各接口独立判定。
	if (isDateBeyondAllForecastGateways(dateISO)) {
		return allGatewaysOutOfRangeResult(settings, notices);
	}

	const locationField = getFieldState(frontmatter, settings.locationKey);
	let locationName: string;
	let resolvedFrom: "note" | "default";
	if (locationField.kind === "text") {
		locationName = locationField.text as string;
		resolvedFrom = "note";
	} else if (locationField.kind === "blank") {
		locationName = settings.defaultCity.trim();
		if (!locationName) {
			throw new Error(
				`笔记没有「${settings.locationKey}」属性，且插件未设置默认城市`,
			);
		}
		resolvedFrom = "default";
	} else {
		throw new Error(
			`地点属性「${settings.locationKey}」不是文本，无法确定城市`,
		);
	}

	// 来源命名空间在请求前分类；碰撞/损坏/更高版本整篇阻断，绝不写半状态。
	let provenanceSnapshot: ProvenanceSnapshot | null = null;
	if (settings.provenanceEnabled) {
		const read = readProvenance(frontmatter, settings.provenanceKey);
		if (read.kind !== "absent" && read.kind !== "plugin") {
			notices.push(`来源记录不可用：${read.reason}`);
			return conflictResult(
				settings,
				notices,
				`来源属性「${settings.provenanceKey}」${read.reason}`,
			);
		}
		const initialProvSnap = createBoundedValueSnapshot(
			frontmatter[settings.provenanceKey],
		);
		if (!initialProvSnap.ok || initialProvSnap.canonical === null) {
			notices.push("来源记录超出安全限制或包含不支持的值");
			return conflictResult(
				settings,
				notices,
				`来源属性「${settings.provenanceKey}」超出安全限制或包含不支持的值`,
			);
		}
		provenanceSnapshot = {
			read,
			canonical: initialProvSnap.canonical,
		};
	}

	// 网络查询前固定快照：文件身份、配置版本和目标字段原值。
	const weatherField = getFieldState(frontmatter, settings.weatherKey);
	const aqiField = getFieldState(frontmatter, settings.aqiKey);
	const snapshot: NoteSnapshot = {
		file,
		path: file.path,
		basename: file.basename,
		configVersion: deps.getSettingsVersion(),
		dateField,
		locationField,
	};
	const weatherFetch = shouldFetchTarget(weatherField, force);
	const aqiFetch = shouldFetchTarget(aqiField, force);

	const resolution = await resolveCityLocation(
		deps,
		locationName,
		snapshot.configVersion,
		token,
	);
	if (resolution.kind === "cancelled" || token?.isCancelled()) {
		return cancelledResult(settings, []);
	}
	if (
		resolution.kind === "conflict" ||
		deps.getSettingsVersion() !== snapshot.configVersion
	) {
		return conflictResult(
			settings,
			notices,
			resolution.kind === "conflict" && resolution.reason
				? resolution.reason
				: "插件设置在请求期间已变化，未写入",
		);
	}
	if (resolution.kind === "skipped") {
		notices.push(`已跳过城市「${locationName}」：${resolution.reason}`);
		return skippedResult(settings, notices, resolution.reason);
	}
	if (batchGuard?.validateCityResolution) {
		const cityErr = batchGuard.validateCityResolution(
			locationName,
			resolution.record,
		);
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		if (cityErr !== null) {
			return conflictResult(settings, notices, cityErr);
		}
	}
	if (batchGuard) {
		const postResolveErr = batchGuard.validatePreRequest();
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		if (postResolveErr !== null) {
			return conflictResult(settings, notices, postResolveErr);
		}
	}
	const location = resolution.location;

	const updated: string[] = [];

	let weatherText: string | null = null;
	let weatherData: WeatherFetchResult | null = null;
	let weatherFetchedAt: string | null = null;
	let aqiText: string | null = null;
	let aqiResult: AqiResult | null = null;
	let aqiFetchedAt: string | null = null;
	let weatherFailure: string | null = null;
	let aqiFailure: string | null = null;
	let aqiMissing: string | null = null;

	if (weatherFetch) {
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		try {
			const weather = await fetchWeather(location, dateISO, { signal: token });
			if (token?.isCancelled()) {
				return cancelledResult(settings, []);
			}
			weatherData = weather;
			weatherFetchedAt = now();
			weatherText = renderTemplate(
				settings.weatherTemplate,
				weatherTemplateValues(weather),
			);
		} catch (error) {
			if (token?.isCancelled() || isCancelledError(error)) {
				return cancelledResult(settings, []);
			}
			weatherFailure = toErrorMessage(error);
			notices.push(`天气获取失败：${weatherFailure}`);
		}
	}

	if (token?.isCancelled()) {
		return cancelledResult(settings, []);
	}

	if (aqiFetch && weatherFetch && batchGuard) {
		const preAqiErr = batchGuard.validatePreRequest();
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		if (preAqiErr !== null) {
			return conflictResult(settings, notices, preAqiErr);
		}
	}

	if (aqiFetch) {
		try {
			const airQuality = await fetchAirQuality(location, dateISO, { signal: token });
			if (token?.isCancelled()) {
				return cancelledResult(settings, []);
			}
			const aqi = computeDailyAqi(airQuality, dateISO);
			if (aqi.value === null) {
				aqiMissing = aqi.notes.join("；") || "没有可用的污染物数据";
				notices.push(`AQI 不可用：${aqiMissing}`);
			} else {
				aqiResult = aqi;
				aqiFetchedAt = now();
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
			if (token?.isCancelled() || isCancelledError(error)) {
				return cancelledResult(settings, []);
			}
			aqiFailure = toErrorMessage(error);
			notices.push(`AQI 获取失败：${aqiFailure}`);
		}
	}

	if (token?.isCancelled()) {
		return cancelledResult(settings, []);
	}

	// 所有 await（哈希）都在进入 processFrontMatter 之前完成；回调内不得 await。
	let weatherProvenance: FieldProvenance | undefined;
	let aqiProvenance: FieldProvenance | undefined;
	if (
		settings.provenanceEnabled &&
		(weatherText !== null || aqiText !== null)
	) {
		const provenanceLocation: ProvenanceLocation =
			await buildProvenanceLocation({
				alias: locationName,
				resolvedFrom,
				record: resolution.record,
				hash,
			});
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		const localToday = localTodayISO(location);
		if (weatherText !== null && weatherData !== null) {
			weatherProvenance = await buildFieldProvenance({
				fieldKey: settings.weatherKey,
				value: weatherText,
				date: dateISO,
				location: provenanceLocation,
				source: weatherSource(weatherData.route),
				standard: null,
				fetchedAt: weatherFetchedAt ?? now(),
				state: weatherState(dateISO, localToday, weatherData.route),
				stateBasis: "endpoint+plugin-policy",
				coverage: weatherProvenanceCoverage(),
				template: settings.weatherTemplate,
				hash,
			});
			if (token?.isCancelled()) {
				return cancelledResult(settings, []);
			}
		}
		if (aqiText !== null && aqiResult !== null) {
			aqiProvenance = await buildFieldProvenance({
				fieldKey: settings.aqiKey,
				value: aqiText,
				date: dateISO,
				location: provenanceLocation,
				source: aqiSource(),
				standard:
					aqiResult.standard === "unsupported"
						? null
						: aqiResult.standard,
				fetchedAt: aqiFetchedAt ?? now(),
				state: aqiState(dateISO, localToday),
				stateBasis: "plugin-policy",
				coverage: aqiProvenanceCoverage(aqiResult),
				template: settings.aqiTemplate,
				hash,
			});
			if (token?.isCancelled()) {
				return cancelledResult(settings, []);
			}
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
						...(weatherProvenance !== undefined
							? { provenance: weatherProvenance }
							: {}),
					}
				: null,
		aqi:
			aqiText !== null
				? {
						key: settings.aqiKey,
						value: aqiText,
						original: aqiField,
						...(aqiProvenance !== undefined
							? { provenance: aqiProvenance }
							: {}),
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

	if (token?.isCancelled()) {
		return cancelledResult(settings, []);
	}

	// 预检查文件身份与配置版本，避免明显过期时进入 processFrontMatter。
	if (!matchesSnapshotFile(app, snapshot)) {
		return conflictResult(settings, notices, "笔记已被删除或重命名，未写入");
	}
	if (deps.getSettingsVersion() !== snapshot.configVersion) {
		return conflictResult(settings, notices, "插件设置在请求期间已变化，未写入");
	}
	if (batchGuard) {
		const preCommitErr = batchGuard.validatePreRequest();
		if (token?.isCancelled()) {
			return cancelledResult(settings, []);
		}
		if (preCommitErr !== null) {
			return conflictResult(settings, notices, preCommitErr);
		}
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

	let writtenWeatherRecord: FieldProvenance | undefined;
	let writtenAqiRecord: FieldProvenance | undefined;
	let committed = false;

	try {
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			// 回调可能排队。进入事务后先检查取消与世代，再做身份与来源校验。
			if (token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未写入");
			}
			if (!matchesSnapshotFile(app, snapshot)) {
				throw new NoteWriteConflict("笔记已被删除或重命名，未写入");
			}
			if (deps.getSettingsVersion() !== snapshot.configVersion) {
				throw new NoteWriteConflict("插件设置在请求期间已变化，未写入");
			}
			if (batchGuard) {
				const txErr = batchGuard.validateInTransaction(fm);
				if (token?.isCancelled()) {
					throw new TaskCancelledError("任务已取消，未写入");
				}
				if (txErr !== null) {
					throw new NoteWriteConflict(txErr);
				}
			}

			const currentDate = getFieldState(fm, settings.dateKey);
			const currentLocation = getFieldState(fm, settings.locationKey);
			if (!sameFieldState(currentDate, snapshot.dateField)) {
				throw new NoteWriteConflict("笔记日期属性在请求期间被修改，未写入");
			}
			if (!sameFieldState(currentLocation, snapshot.locationField)) {
				throw new NoteWriteConflict("笔记地点属性在请求期间被修改，未写入");
			}
			if (settings.provenanceEnabled && provenanceSnapshot !== null) {
				const currentProvSnap = createBoundedValueSnapshot(
					fm[settings.provenanceKey],
				);
				if (
					!currentProvSnap.ok ||
					currentProvSnap.canonical === null ||
					currentProvSnap.canonical !== provenanceSnapshot.canonical
				) {
					throw new NoteWriteConflict(
						"来源属性在请求期间被修改，未写入",
					);
				}
			}

			if (plan.location) {
				if (batchGuard && !batchGuard.allowedWriteKeys.has(plan.location.key)) {
					throw new NoteWriteConflict("超出预览允许写入的地点字段范围，未写入");
				}
				fm[plan.location.key] = plan.location.value;
				updated.push(plan.location.key);
				fields[plan.location.key] = createFieldResult(plan.location.key, "written");
			}

			if (plan.weather) {
				if (batchGuard && !batchGuard.allowedWriteKeys.has(plan.weather.key)) {
					throw new NoteWriteConflict("超出预览允许写入的天气字段范围，未写入");
				}
				const current = getFieldState(fm, plan.weather.key);
				if (!isTextValueWritable(current, plan.weather.original, force)) {
					fields[plan.weather.key] = createFieldResult(
						plan.weather.key,
						"conflict",
						"天气字段在请求期间被修改或类型不支持",
					);
				} else if (
					settings.provenanceEnabled &&
					plan.weather.provenance === undefined
				) {
					fields[plan.weather.key] = createFieldResult(
						plan.weather.key,
						"failed",
						"来源记录生成失败，天气未写入",
					);
				} else {
					fm[plan.weather.key] = plan.weather.value;
					updated.push(plan.weather.key);
					writtenWeatherRecord = plan.weather.provenance;
					fields[plan.weather.key] = createFieldResult(
						plan.weather.key,
						"written",
					);
				}
			}

			if (plan.aqi) {
				if (batchGuard && !batchGuard.allowedWriteKeys.has(plan.aqi.key)) {
					throw new NoteWriteConflict("超出预览允许写入的 AQI 字段范围，未写入");
				}
				const current = getFieldState(fm, plan.aqi.key);
				if (!isTextValueWritable(current, plan.aqi.original, force)) {
					fields[plan.aqi.key] = createFieldResult(
						plan.aqi.key,
						"conflict",
						"AQI 字段在请求期间被修改或类型不支持",
					);
				} else if (
					settings.provenanceEnabled &&
					plan.aqi.provenance === undefined
				) {
					fields[plan.aqi.key] = createFieldResult(
						plan.aqi.key,
						"failed",
						"来源记录生成失败，AQI 未写入",
					);
				} else {
					fm[plan.aqi.key] = plan.aqi.value;
					updated.push(plan.aqi.key);
					writtenAqiRecord = plan.aqi.provenance;
					fields[plan.aqi.key] = createFieldResult(
						plan.aqi.key,
						"written",
					);
				}
			}
			if (
				settings.provenanceEnabled &&
				(writtenWeatherRecord !== undefined ||
					writtenAqiRecord !== undefined)
			) {
				if (batchGuard && !batchGuard.allowedWriteKeys.has(settings.provenanceKey)) {
					throw new NoteWriteConflict("超出预览允许写入的来源字段范围，未写入");
				}
				const base =
					provenanceSnapshot?.read.kind === "plugin"
						? provenanceSnapshot.read.namespace
						: null;
				setFrontmatterEntry(
					fm,
					settings.provenanceKey,
					mergeProvenanceNamespace(base, {
						weather: writtenWeatherRecord,
						aqi: writtenAqiRecord,
					}),
				);
			}
			if (updated.length === 0) {
				throw new NoteWriteConflict();
			}
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed && updated.length === 0) {
			return cancelledResult(settings, []);
		}
		if (error instanceof NoteWriteConflict) {
			if (error.message) {
				return conflictResult(settings, notices, error.message);
			}
		} else if (!matchesSnapshotFile(app, snapshot)) {
			return conflictResult(
				settings,
				notices,
				`笔记已被删除或重命名：${toErrorMessage(error)}`,
			);
		} else {
			throw error;
		}
	}

	for (const field of Object.values(fields)) {
		if (field.outcome === "conflict") {
			notices.push(`冲突：「${field.key}」在请求期间被修改，未覆盖`);
		}
	}

	return finalizeFillResult(fields, updated, notices);
}

/** 安全写入 Frontmatter 自有属性，避免危险键触发原型 setter。 */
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

function weatherSource(
	route: "forecast" | "archive",
): ProvenanceSource {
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

function weatherProvenanceCoverage(): WeatherProvenanceCoverage {
	return {
		kind: "weather-daily",
		expectedDays: 1,
		validDays: 1,
		fields: ["weather_code", "temperature_2m_max", "temperature_2m_min"],
	};
}

function aqiProvenanceCoverage(aqi: AqiResult): AqiProvenanceCoverage {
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
	const hasSkipped = outcomes.some((outcome) => outcome === "skipped");
	if (updated.length > 0) {
		status = hasFailure || hasConflict ? "partial" : "success";
	} else if (hasSkipped) {
		status = "skipped";
	} else if (hasConflict) {
		status = "conflict";
	} else if (hasFailure) {
		status = "failed";
	} else {
		status = "unchanged";
	}

	return { status, updated, fields, notices };
}

/** 日期已确定超出所有预测接口的 UTC 外界限：不查城市、不发起请求、不写入。 */
function allGatewaysOutOfRangeResult(
	settings: PluginSettings,
	notices: string[],
): FillResult {
	const weatherReason = "超出天气预报日期范围";
	const aqiReason = "超出空气质量日期范围";
	notices.push(`天气获取失败：${weatherReason}`, `AQI 获取失败：${aqiReason}`);
	return finalizeFillResult(
		buildFields(settings, {
			location: createFieldResult(
				settings.locationKey,
				"preserved",
				"日期超出全部预测接口范围，未查询地点",
			),
			weather: createFieldResult(settings.weatherKey, "failed", weatherReason),
			aqi: createFieldResult(settings.aqiKey, "failed", aqiReason),
		}),
		[],
		notices,
	);
}

/** 城市歧义时整篇跳过：不缓存、不请求天气/AQI、不写任何字段。 */
function skippedResult(
	settings: PluginSettings,
	notices: string[],
	reason: string,
): FillResult {
	return finalizeFillResult(
		buildFields(settings, {
			location: createFieldResult(settings.locationKey, "skipped", reason),
			weather: createFieldResult(settings.weatherKey, "skipped", reason),
			aqi: createFieldResult(settings.aqiKey, "skipped", reason),
		}),
		[],
		notices,
	);
}

/** 任务在提交前被取消：不写任何字段与来源，状态为 cancelled。 */
function cancelledResult(
	settings: PluginSettings,
	notices: string[],
	reason = "任务已取消",
): FillResult {
	return {
		status: "cancelled",
		updated: [],
		fields: buildFields(settings, {
			location: createFieldResult(settings.locationKey, "skipped", reason),
			weather: createFieldResult(settings.weatherKey, "skipped", reason),
			aqi: createFieldResult(settings.aqiKey, "skipped", reason),
		}),
		notices,
	};
}

function conflictResult(
	settings: PluginSettings,
	notices: string[],
	reason: string,
): FillResult {
	const fieldMap = buildFields(settings, {
		location: createFieldResult(settings.locationKey, "conflict", reason),
		weather: createFieldResult(settings.weatherKey, "conflict", reason),
		aqi: createFieldResult(settings.aqiKey, "conflict", reason),
	});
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

/** 按文件名格式严格解析日期，返回 YYYY-MM-DD；无效则返回 null。 */
export function resolveFilenameDate(
	basename: string,
	dateFormat: string,
): string | null {
	const fromFilename = window.moment(basename, dateFormat, true);
	return fromFilename.isValid() ? fromFilename.format("YYYY-MM-DD") : null;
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

	return resolveFilenameDate(file.basename, settings.dateFormat);
}

/** 解析 Frontmatter 日期值（YYYY-MM-DD、ISO_8601 或 Date 实例）。 */
export function parseDateValue(value: unknown): string | null {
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

type CityResolution =
	| { kind: "found"; location: CityLocation; record: CityRecord }
	| { kind: "conflict"; reason?: string }
	| { kind: "cancelled" }
	| { kind: "skipped"; reason: string };

/**
 * 先查别名索引与旧镜像；未命中才调用 Geocoding。
 * 这里没有交互上下文，因此多候选、零结果或无法解析的响应一律跳过，
 * 绝不静默选择第一个候选。人工选择只通过城市搜索弹窗完成。
 */
async function resolveCityLocation(
	deps: FillDeps,
	name: string,
	configVersion: number,
	token?: TaskToken,
): Promise<CityResolution> {
	if (token?.isCancelled()) {
		return { kind: "cancelled" };
	}
	if (isForbiddenObjectKey(name)) {
		throw new Error(`地点名「${name}」不可用作缓存键`);
	}

	const cached = resolveCachedCityRecord(deps.settings, name);
	if (cached) {
		return {
			kind: "found",
			location: cached.location,
			record: cached.record,
		};
	}

	if (token?.isCancelled()) {
		return { kind: "cancelled" };
	}
	if (deps.getSettingsVersion() !== configVersion) {
		return { kind: "conflict" };
	}

	let candidates: GeoCandidate[];
	try {
		candidates = await geocodeCity(name, { signal: token });
	} catch (error) {
		if (token?.isCancelled() || isCancelledError(error)) {
			return { kind: "cancelled" };
		}
		if (deps.getSettingsVersion() !== configVersion) {
			return { kind: "conflict" };
		}
		if (
			error instanceof OpenMeteoError &&
			(error.kind === "invalid-response" || error.kind === "no-data")
		) {
			return {
				kind: "skipped",
				reason: `地理编码结果无法解析（${error.message}）`,
			};
		}
		throw error;
	}
	if (token?.isCancelled()) {
		return { kind: "cancelled" };
	}
	if (deps.getSettingsVersion() !== configVersion) {
		return { kind: "conflict" };
	}
	if (candidates.length === 0) {
		return { kind: "skipped", reason: "地理编码没有返回候选" };
	}
	if (candidates.length > 1) {
		return {
			kind: "skipped",
			reason: `地理编码返回 ${candidates.length} 个候选，请在设置中手动选择城市`,
		};
	}

	const [first] = candidates;
	const location: CityLocation = {
		name: first.name || name,
		lat: first.lat,
		lon: first.lon,
		timezone: first.timezone,
		provider: CITY_PROVIDER,
		providerId: first.id,
		...(first.admin1 !== undefined ? { admin1: first.admin1 } : {}),
		...(first.country !== undefined ? { country: first.country } : {}),
	};
	if (token?.isCancelled()) {
		return { kind: "cancelled" };
	}
	if (deps.batchGuard) {
		const preCacheErr = deps.batchGuard.validatePreRequest();
		if (token?.isCancelled()) {
			return { kind: "cancelled" };
		}
		if (preCacheErr !== null) {
			return { kind: "conflict", reason: preCacheErr };
		}
		if (deps.batchGuard.validateCityResolution) {
			const cityErr = deps.batchGuard.validateCityResolution(
				name,
				cityRecordFromLocation(name, location, CITY_PROVIDER),
			);
			if (token?.isCancelled()) {
				return { kind: "cancelled" };
			}
			if (cityErr !== null) {
				return { kind: "conflict", reason: cityErr };
			}
		}
	}
	const cachedLocation = await deps.cacheLocation(name, location, configVersion, token);
	if (token?.isCancelled()) {
		return { kind: "cancelled" };
	}
	if (!cachedLocation) {
		return { kind: "conflict" };
	}
	const postCache = resolveCachedCityRecord(deps.settings, name);
	const effectiveRecord = postCache
		? postCache.record
		: cityRecordFromLocation(
				name,
				cachedLocation.providerId !== undefined ? cachedLocation : location,
				CITY_PROVIDER,
			);
	return {
		kind: "found",
		location: postCache ? postCache.location : cachedLocation,
		record: effectiveRecord,
	};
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

export interface AutoUpdateResult {
	status:
		| "updated"
		| "unchanged"
		| "skipped"
		| "failed"
		| "conflict"
		| "busy"
		| "cancelled";
	/** 实际写入的字段值属性。 */
	updated: string[];
	/** 来源命名空间是否实际写入（成功更新或仅记录 pending）。 */
	metadataUpdated: boolean;
	/** 本次是否写入了 pending 失败标记。 */
	pendingRecorded: boolean;
	notices: string[];
	reason?: string;
}

function autoResult(
	status: AutoUpdateResult["status"],
	reason?: string,
): AutoUpdateResult {
	return {
		status,
		updated: [],
		metadataUpdated: false,
		pendingRecorded: false,
		notices: reason ? [reason] : [],
		...(reason !== undefined ? { reason } : {}),
	};
}

function pendingReasonKind(error: unknown): string {
	return error instanceof OpenMeteoError ? error.kind : "unknown";
}

/**
 * 单笔记天气归档自动更新（显式触发，不在定时器/批量/打开笔记时隐式运行）。
 *
 * 只更新同时满足以下条件的记录：来源属于本插件且结构有效、字段名/日期/地点
 * 身份/模板仍有匹配、当前值精确等于来源记录、实际归档路由可用。失败时保留
 * 旧值，安全条件仍满足才写入脱敏 pending；冲突/配置变化绝不绕过快照保护。
 */
export async function autoUpdateWeatherNote(
	deps: FillDeps,
	file: TFile,
): Promise<AutoUpdateResult> {
	const { app, settings, token } = deps;
	assertValidSettings(settings);
	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}
	const hash = deps.hash ?? sha256Hex;
	const now = deps.now ?? (() => window.moment().toISOString());

	if (!settings.provenanceEnabled) {
		return autoResult("skipped", "未开启来源记录，未执行天气归档更新");
	}
	if (!settings.autoUpdateWeatherArchive) {
		return autoResult("skipped", "天气自动归档更新未开启");
	}

	const frontmatter: Record<string, unknown> =
		app.metadataCache.getFileCache(file)?.frontmatter ?? {};
	const dateField = getFieldState(frontmatter, settings.dateKey);
	const dateISO = resolveNoteDate(file, frontmatter, settings);
	if (!dateISO) {
		return autoResult("failed", "无法解析日期，未执行天气归档更新");
	}
	const locationField = getFieldState(frontmatter, settings.locationKey);
	if (locationField.kind !== "text" && locationField.kind !== "blank") {
		return autoResult("skipped", "地点属性不是文本，未执行天气归档更新");
	}
	const weatherField = getFieldState(frontmatter, settings.weatherKey);
	if (weatherField.kind !== "text") {
		return autoResult(
			"skipped",
			weatherField.kind === "blank"
				? "天气字段为空，自动更新不填充空白"
				: "天气字段不是文本，未执行归档更新",
		);
	}

	// 所有快照必须在第一个 hash/网络 await 之前固定：设置版本、文件身份、
	// 日期/地点原值和命名空间。否则摘要等待期间改名/改设置会被当成新状态接受。
	const configVersion = deps.getSettingsVersion();
	const snapshot: NoteSnapshot = {
		file,
		path: file.path,
		basename: file.basename,
		configVersion,
		dateField,
		locationField,
	};
	const provSnap = createBoundedValueSnapshot(
		frontmatter[settings.provenanceKey],
	);
	if (!provSnap.ok || provSnap.canonical === null) {
		return autoResult(
			"conflict",
			`来源属性「${settings.provenanceKey}」超出安全限制或包含不支持的值`,
		);
	}
	const provenanceCanonical = provSnap.canonical;
	const snapshotIsCurrent = (): boolean => {
		if (deps.getSettingsVersion() !== configVersion) {
			return false;
		}
		if (!matchesSnapshotFile(app, snapshot)) {
			return false;
		}
		const current =
			app.metadataCache.getFileCache(file)?.frontmatter ?? {};
		const curProv = createBoundedValueSnapshot(current[settings.provenanceKey]);
		return (
			curProv.ok &&
			curProv.canonical !== null &&
			curProv.canonical === provenanceCanonical
		);
	};

	const read = readProvenance(frontmatter, settings.provenanceKey);
	if (read.kind === "absent") {
		return autoResult("skipped", "笔记没有来源记录");
	}
	if (read.kind !== "plugin") {
		return autoResult(
			"conflict",
			`来源属性「${settings.provenanceKey}」${read.reason}`,
		);
	}
	const record = read.namespace.weather;
	if (record === undefined) {
		return autoResult("skipped", "没有天气来源记录");
	}
	if (!isFieldProvenance(record)) {
		return autoResult("skipped", "天气来源记录损坏，归用户所有");
	}
	// 闭包（processFrontMatter 回调）不保留外层类型收窄，固定为已校验值。
	const ownedRecord: FieldProvenance = record;
	const pluginNamespace: ProvenanceNamespace = read.namespace;
	if (record.fieldKey !== settings.weatherKey) {
		return autoResult("skipped", "天气属性名已改变，不自动更新");
	}
	if (!provenanceOriginIsTrusted(record)) {
		return autoResult("skipped", "来源记录不可信，不自动更新");
	}
	if (record.rollbackSuppressedAt !== undefined) {
		return autoResult("skipped", "回滚后已抑制自动更新");
	}
	if (record.source.endpoint !== "forecast") {
		return autoResult("skipped", "来源不是预报端点，不自动更新");
	}
	if (record.state === "historical-model") {
		return autoResult("skipped", "已是归档记录，不重复更新");
	}
	if (record.state !== "forecast" && record.state !== "provisional") {
		return autoResult("skipped", "来源状态不可自动更新");
	}
	if (normalizeDateOnly(record.date) !== dateISO) {
		return autoResult("skipped", "日期与来源记录不一致，不自动更新");
	}
	if (!matchesOwnedValue(record, weatherField.raw)) {
		return autoResult("skipped", "当前天气值已改变，归用户所有");
	}

	// 地点复验：字段文本等于 alias 即视为已固定；空字符串/纯空白与
	// getFieldState 一样算空白，只在仍空白时要求默认城市未变。
	if (locationField.kind === "text") {
		if (locationField.text !== record.location.alias) {
			return autoResult("skipped", "地点已改变，不自动更新");
		}
	} else {
		if (record.location.resolvedFrom !== "default") {
			return autoResult("skipped", "地点已清空，不自动更新");
		}
		if (settings.defaultCity.trim() !== record.location.alias) {
			return autoResult("skipped", "默认城市已改变，不自动更新");
		}
	}

	const cached: ResolvedCachedCity | undefined = resolveCachedCityRecord(
		settings,
		record.location.alias,
	);
	if (!cached) {
		return autoResult("skipped", "地点缓存未命中，不触发地理编码");
	}
	const identity = await cityIdentityDigest(
		cityIdentityKey(cached.record),
		cached.record.timezone,
		hash,
	);
	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}
	if (
		identity !== record.location.identity ||
		cached.record.timezone !== record.location.timezone
	) {
		return autoResult("skipped", "地点身份不匹配，不自动更新");
	}
	if (!snapshotIsCurrent()) {
		return autoResult("conflict", "笔记或设置在请求期间已变化，未写入");
	}

	let templateSha256: string;
	try {
		templateSha256 = await hash(settings.weatherTemplate);
	} catch {
		if (token?.isCancelled()) {
			return autoResult("cancelled");
		}
		return autoResult("failed", "摘要计算失败，未执行天气归档更新");
	}
	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}
	if (templateSha256 !== record.templateSha256) {
		return autoResult("skipped", "天气模板已改变，不自动更新");
	}
	if (!snapshotIsCurrent()) {
		return autoResult("conflict", "笔记或设置在请求期间已变化，未写入");
	}

	let localToday: string;
	try {
		localToday = localTodayISO(cached.location);
	} catch {
		return autoResult("skipped", "地点时区无法核实，不自动更新");
	}
	if (!isWeatherArchiveEligible(dateISO, localToday)) {
		return autoResult("skipped", "尚未达到天气归档资格");
	}
	if (!snapshotIsCurrent()) {
		return autoResult("conflict", "笔记或设置在请求期间已变化，未写入");
	}

	const verifySnapshot = (fm: Record<string, unknown>): void => {
		if (!matchesSnapshotFile(app, snapshot)) {
			throw new NoteWriteConflict("笔记已被删除或重命名，未写入");
		}
		if (deps.getSettingsVersion() !== snapshot.configVersion) {
			throw new NoteWriteConflict("插件设置在请求期间已变化，未写入");
		}
		if (!sameFieldState(getFieldState(fm, settings.dateKey), snapshot.dateField)) {
			throw new NoteWriteConflict("笔记日期属性在请求期间被修改，未写入");
		}
		if (
			!sameFieldState(
				getFieldState(fm, settings.locationKey),
				snapshot.locationField,
			)
		) {
			throw new NoteWriteConflict("笔记地点属性在请求期间被修改，未写入");
		}
		const curProv = createBoundedValueSnapshot(fm[settings.provenanceKey]);
		if (
			!curProv.ok ||
			curProv.canonical === null ||
			curProv.canonical !== provenanceCanonical
		) {
			throw new NoteWriteConflict("来源属性在请求期间被修改，未写入");
		}
	};

	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}

	let weather: WeatherFetchResult;
	try {
		weather = await fetchWeather(cached.location, dateISO, { signal: token });
	} catch (error) {
		if (token?.isCancelled() || isCancelledError(error)) {
			return autoResult("cancelled");
		}
		if (!snapshotIsCurrent()) {
			return autoResult("conflict", "笔记或设置在请求期间已变化，未写入");
		}
		return writePending(error);
	}
	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}
	if (weather.route !== "archive") {
		return autoResult("skipped", "实际请求不是归档端点，未写入");
	}
	if (!snapshotIsCurrent()) {
		return autoResult("conflict", "笔记或设置在请求期间已变化，未写入");
	}

	const fetchedAt = now();
	const value = renderTemplate(
		settings.weatherTemplate,
		weatherTemplateValues(weather),
	);
	const newRecord = await buildFieldProvenance({
		fieldKey: settings.weatherKey,
		value,
		date: dateISO,
		location: record.location,
		source: weatherSource("archive"),
		standard: null,
		fetchedAt,
		state: "historical-model",
		stateBasis: "endpoint+plugin-policy",
		coverage: weatherProvenanceCoverage(),
		template: settings.weatherTemplate,
		hash,
	});
	if (token?.isCancelled()) {
		return autoResult("cancelled");
	}
	newRecord.previous = stripForPrevious(record);

	const updated: string[] = [];
	let metadataUpdated = false;
	let committed = false;
	try {
		await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			if (token?.isCancelled()) {
				throw new TaskCancelledError("任务已取消，未写入");
			}
			verifySnapshot(fm);
			const current = getFieldState(fm, settings.weatherKey);
			if (!matchesOwnedValue(ownedRecord, current.raw)) {
				throw new NoteWriteConflict(
					"天气字段在归档期间被修改，未写入",
				);
			}
			setFrontmatterEntry(fm, settings.weatherKey, value);
			setFrontmatterEntry(
				fm,
				settings.provenanceKey,
				mergeProvenanceNamespace(pluginNamespace, {
					weather: newRecord,
				}),
			);
			updated.push(settings.weatherKey);
			metadataUpdated = true;
			committed = true;
		});
	} catch (error) {
		if ((error instanceof TaskCancelledError || isCancelledError(error)) && !committed && updated.length === 0 && !metadataUpdated) {
			return autoResult("cancelled");
		}
		if (error instanceof NoteWriteConflict) {
			return autoResult(
				"conflict",
				error.message || "冲突，未写入",
			);
		}
		if (!matchesSnapshotFile(app, snapshot)) {
			return autoResult("conflict", "笔记已被删除或重命名，未写入");
		}
		throw error;
	}

	return {
		status: updated.length > 0 ? "updated" : "unchanged",
		updated,
		metadataUpdated,
		pendingRecorded: false,
		notices: [],
	};

	async function writePending(error: unknown): Promise<AutoUpdateResult> {
		if (token?.isCancelled()) {
			return autoResult("cancelled");
		}
		const reasonKind = pendingReasonKind(error);
		const attemptAt = now();
		let metadataUpdated = false;
		let pendingCommitted = false;
		try {
			await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
				if (token?.isCancelled()) {
					throw new TaskCancelledError("任务已取消，未写入");
				}
				verifySnapshot(fm);
				const current = getFieldState(fm, settings.weatherKey);
				if (!matchesOwnedValue(ownedRecord, current.raw)) {
					throw new NoteWriteConflict(
						"天气字段在归档期间被修改，未写入",
					);
				}
				const pending: ProvenancePending = {
					since:
						normalizeIsoTimestamp(ownedRecord.pending?.since) ??
						attemptAt,
					lastAttemptAt: attemptAt,
					reasonKind,
				};
				setFrontmatterEntry(
					fm,
					settings.provenanceKey,
					mergeProvenanceNamespace(pluginNamespace, {
						weather: withPending(ownedRecord, pending),
					}),
				);
				metadataUpdated = true;
				pendingCommitted = true;
			});
		} catch (pendingError) {
			if ((pendingError instanceof TaskCancelledError || isCancelledError(pendingError)) && !pendingCommitted && !metadataUpdated) {
				return autoResult("cancelled");
			}
			if (pendingError instanceof NoteWriteConflict) {
				return autoResult(
					"conflict",
					metadataUpdated
						? "来源属性已写入但值未更新"
						: pendingError.message || "冲突，未写入",
				);
			}
			if (!matchesSnapshotFile(app, snapshot)) {
				return autoResult(
					"conflict",
					"笔记已被删除或重命名，未写入",
				);
			}
			throw pendingError;
		}
		return {
			status: "failed",
			updated: [],
			metadataUpdated,
			pendingRecorded: metadataUpdated,
			notices: [
				`天气归档更新失败（${reasonKind}）${
					metadataUpdated ? "，已记录待更新" : "，未写入"
				}`,
			],
			reason: reasonKind,
		};
	}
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
