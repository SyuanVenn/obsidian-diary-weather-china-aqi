import { TFile, normalizePath } from "obsidian";
import type { App, CachedMetadata, TAbstractFile } from "obsidian";
import type { PluginSettings } from "../settings";
import {
	createBoundedFrontmatterSnapshot,
	createBoundedFrontmatterSnapshotWithFields,
	createBoundedValueSnapshot,
	readVerifiedFrontmatterField,
} from "./boundedSnapshot";
import {
	isFieldBlank,
	parseDateValue,
	resolveFilenameDate,
} from "./noteProcessor";
import { readProvenance } from "./provenance";
import { isForbiddenObjectKey } from "./settingsValidation";
import { TaskLifecycleManager, currentEpochNowMs } from "./taskLifecycle";
import type { TaskToken } from "./taskLifecycle";

export const AUTO_FILL_QUIET_MIN_MS = 500;
export const AUTO_FILL_QUIET_MAX_MS = 5000;
export const AUTO_FILL_DEFAULT_QUIET_MS = 1500;
export const AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS = 8000;
export const AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS = 15000;
export const AUTO_FILL_ABSOLUTE_DEADLINE_MULTIPLIER = 3;

const UNRESOLVED_TEMPLATE_PATTERN = /\{\{|\}\}|<%|%>|\$\{/;

export type AutoFillReadinessStatus = "ready" | "not-ready" | "already-filled";

export interface AutoFillReadinessAssessment {
	status: AutoFillReadinessStatus;
	reason: string;
	dateISO?: string;
	dateSource?: "frontmatter" | "filename";
	locationName?: string;
	locationSource?: "note" | "default";
	needsWeather?: boolean;
	needsAqi?: boolean;
}

export interface AutoFillCoordinatorDeps {
	app: App;
	lifecycle: TaskLifecycleManager;
	getSettings: () => PluginSettings;
	getSettingsVersion: () => number;
	hasSettingsIssues: () => boolean;
	getDiaryFolderPath: () => string | null;
	onDispatch: (file: TFile, token: TaskToken) => Promise<void>;
	onSkip?: (file: TFile, reason: string) => void;
}

interface PendingAutoFillEntry {
	file: TFile;
	token: TaskToken;
	generation: number;
	initialPath: string;
	initialBasename: string;
	initialFolder: string;
	settingsVersion: number;
	configDigest: string;
	quietWindowMs: number;
	createdAt: number;
	deadlineAt: number;
	hasSeenMetadataChanged: boolean;
	lastRelevantChangeAt: number | null;
	lastFrontmatterCanonical: string | null;
	lastStatus: AutoFillReadinessStatus;
	lastReason: string;
	cancelTimer: () => void;
	unsubscribeCancel: () => void;
}

/** 将 autoFillDelayMs 钳位到受支持的静默观测窗口范围 [500, 5000]。 */
export function clampAutoFillQuietWindowMs(delayMs: number): number {
	if (typeof delayMs !== "number" || !Number.isFinite(delayMs)) {
		return AUTO_FILL_DEFAULT_QUIET_MS;
	}
	return Math.min(
		AUTO_FILL_QUIET_MAX_MS,
		Math.max(AUTO_FILL_QUIET_MIN_MS, Math.trunc(delayMs)),
	);
}

/**
 * 基于静默窗口计算有界绝对超时上限：至少 8 秒（覆盖慢于旧固定延迟的模板写入），
 * 且按 3 倍静默窗口封顶于 15 秒，确保连续变化绝不无限延后。
 */
export function computeAutoFillAbsoluteDeadlineMs(quietWindowMs: number): number {
	const clamped = clampAutoFillQuietWindowMs(quietWindowMs);
	return Math.min(
		AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS,
		Math.max(
			AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS,
			clamped * AUTO_FILL_ABSOLUTE_DEADLINE_MULTIPLIER,
		),
	);
}

/** 规范化目标日记目录；留空返回 null（仅允许手动命令）。 */
export function normalizeDiaryFolderPath(rawFolder: string): string | null {
	const raw = typeof rawFolder === "string" ? rawFolder.trim() : "";
	if (!raw) {
		return null;
	}
	const normalized = normalizePath(raw);
	if (normalized === "/") {
		return "/";
	}
	const stripped = normalized.replace(/^\/+/, "").replace(/\/+$/, "");
	return stripped.length > 0 ? stripped : null;
}

/** 严格目录与 Markdown 扩展名校验：排除空目录、兄弟前缀目录与非 .md 文件。 */
export function isEligibleAutoFillPath(
	filePath: string,
	extension: string,
	folder: string | null,
): boolean {
	if (!folder || extension !== "md") {
		return false;
	}
	if (folder === "/") {
		return true;
	}
	const normalized = normalizePath(filePath);
	return normalized.startsWith(`${folder}/`);
}

/** 检测常见未解析模板占位符（Mustache/核心模板、Templater、JS 模板插值）。 */
export function hasUnresolvedTemplateMarker(value: unknown): boolean {
	return typeof value === "string" && UNRESOLVED_TEMPLATE_PATTERN.test(value);
}

/**
 * 为 Frontmatter 生成有界深层规范化快照：不依赖对象引用相等，可感知原地/嵌套突变。
 * 对循环引用、超限或不支持的值一律返回 null（fail-closed），绝不抛错。
 */
export function canonicalFrontmatterSnapshot(
	frontmatter: unknown,
): string | null {
	return createBoundedFrontmatterSnapshot(frontmatter).canonical;
}

function autoFillConfigDigest(
	settings: PluginSettings,
	folder: string,
): string {
	const snap = createBoundedValueSnapshot({
		autoFillOnCreate: settings.autoFillOnCreate,
		diaryFolder: folder,
		dateFormat: settings.dateFormat,
		defaultCity: settings.defaultCity,
		dateKey: settings.dateKey,
		locationKey: settings.locationKey,
		weatherKey: settings.weatherKey,
		aqiKey: settings.aqiKey,
		provenanceEnabled: settings.provenanceEnabled,
		provenanceKey: settings.provenanceKey,
		autoFillDelayMs: clampAutoFillQuietWindowMs(settings.autoFillDelayMs),
	});
	return snap.ok && snap.canonical !== null
		? snap.canonical
		: "__invalid_auto_fill_config__";
}

/**
 * 纯函数评估新建笔记当前是否具备安全自动填充所需的元数据事实。
 * 不触发任何网络或地理编码；对未解析模板或非法类型绝不静默兜底覆盖。
 */
export function assessNoteAutoFillReadiness(
	file: Pick<TFile, "path" | "basename" | "extension">,
	cache: CachedMetadata | null | undefined,
	settings: PluginSettings,
): AutoFillReadinessAssessment {
	if (file.extension !== "md") {
		return { status: "not-ready", reason: "not-markdown" };
	}
	if (!cache) {
		return { status: "not-ready", reason: "missing-frontmatter" };
	}
	let rawFrontmatter: unknown;
	try {
		rawFrontmatter = cache.frontmatter;
	} catch {
		return { status: "not-ready", reason: "unsafe-frontmatter" };
	}
	if (rawFrontmatter === undefined || rawFrontmatter === null) {
		return { status: "not-ready", reason: "missing-frontmatter" };
	}
	const snap = createBoundedFrontmatterSnapshotWithFields(rawFrontmatter);
	if (!snap.ok || !snap.topLevelCanonicals) {
		return { status: "not-ready", reason: "unsafe-frontmatter" };
	}

	try {
		const frontmatter = rawFrontmatter as Record<string, unknown>;
		const topLevelCanonicals = snap.topLevelCanonicals;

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

		if (
			!dateRead.ok ||
			!locationRead.ok ||
			!weatherRead.ok ||
			!aqiRead.ok ||
			(provFieldRead !== null && !provFieldRead.ok)
		) {
			return { status: "not-ready", reason: "unsafe-frontmatter" };
		}

		// 1. 日期事实：若 dateKey 非空，必须本身合法且不含模板标记，绝不静默回退文件名。
		const rawDate = dateRead.value;
		let dateISO: string;
		let dateSource: "frontmatter" | "filename";
		if (!isFieldBlank(rawDate)) {
			if (hasUnresolvedTemplateMarker(rawDate)) {
				return { status: "not-ready", reason: "unresolved-template-date" };
			}
			const parsedDate = parseDateValue(rawDate);
			if (!parsedDate) {
				return { status: "not-ready", reason: "invalid-date-field" };
			}
			dateISO = parsedDate;
			dateSource = "frontmatter";
		} else {
			const fromFilename = resolveFilenameDate(
				file.basename,
				settings.dateFormat,
			);
			if (!fromFilename) {
				return { status: "not-ready", reason: "missing-or-invalid-date" };
			}
			dateISO = fromFilename;
			dateSource = "filename";
		}

		// 2. 地点事实：若 locationKey 非空，必须是合法非模板字符串；仅空白时允许 defaultCity。
		const rawLocation = locationRead.value;
		let locationName: string;
		let locationSource: "note" | "default";
		if (!isFieldBlank(rawLocation)) {
			if (typeof rawLocation !== "string") {
				return { status: "not-ready", reason: "invalid-location-type" };
			}
			if (hasUnresolvedTemplateMarker(rawLocation)) {
				return { status: "not-ready", reason: "unresolved-template-location" };
			}
			const trimmed = rawLocation.trim();
			if (!trimmed || isForbiddenObjectKey(trimmed)) {
				return { status: "not-ready", reason: "invalid-location" };
			}
			locationName = trimmed;
			locationSource = "note";
		} else {
			const defaultCity = settings.defaultCity.trim();
			if (!defaultCity) {
				return { status: "not-ready", reason: "missing-location" };
			}
			if (
				hasUnresolvedTemplateMarker(defaultCity) ||
				isForbiddenObjectKey(defaultCity)
			) {
				return { status: "not-ready", reason: "invalid-default-location" };
			}
			locationName = defaultCity;
			locationSource = "default";
		}

		// 3. 目标字段与来源字段：未解析模板标记或损坏来源不得就绪。
		const rawWeather = weatherRead.value;
		if (hasUnresolvedTemplateMarker(rawWeather)) {
			return { status: "not-ready", reason: "unresolved-template-weather" };
		}

		const rawAqi = aqiRead.value;
		if (hasUnresolvedTemplateMarker(rawAqi)) {
			return { status: "not-ready", reason: "unresolved-template-aqi" };
		}

		if (provFieldRead !== null) {
			const rawProv = provFieldRead.value;
			if (hasUnresolvedTemplateMarker(rawProv)) {
				return {
					status: "not-ready",
					reason: "unresolved-template-provenance",
				};
			}
			if (rawProv !== undefined) {
				const detachedProvContainer: Record<string, unknown> = {};
				Object.defineProperty(detachedProvContainer, settings.provenanceKey, {
					value: rawProv,
					enumerable: true,
					configurable: true,
					writable: true,
				});
				const provRead = readProvenance(
					detachedProvContainer,
					settings.provenanceKey,
				);
				if (provRead.kind !== "absent" && provRead.kind !== "plugin") {
					return { status: "not-ready", reason: "invalid-provenance" };
				}
			}
		}

		const needsWeather = isFieldBlank(rawWeather);
		const needsAqi = isFieldBlank(rawAqi);
		if (!needsWeather && !needsAqi) {
			return {
				status: "already-filled",
				reason: "already-filled",
				dateISO,
				dateSource,
				locationName,
				locationSource,
				needsWeather: false,
				needsAqi: false,
			};
		}

		return {
			status: "ready",
			reason: "ready",
			dateISO,
			dateSource,
			locationName,
			locationSource,
			needsWeather,
			needsAqi,
		};
	} catch {
		return { status: "not-ready", reason: "unsafe-frontmatter" };
	}
}

export function describeAutoFillSkipReason(reason: string): string {
	switch (reason) {
		case "no-metadata-changed-event":
			return "未收到元数据更新事件（metadataCache changed），跳过自动填充，请手动重试";
		case "missing-frontmatter":
			return "笔记缺少有效的 Frontmatter 元数据，跳过自动填充，请手动重试";
		case "unresolved-template-date":
		case "unresolved-template-location":
		case "unresolved-template-weather":
		case "unresolved-template-aqi":
		case "unresolved-template-provenance":
			return "检测到未解析的模板占位符，跳过自动填充，请手动重试";
		case "invalid-date-field":
		case "missing-or-invalid-date":
			return "无法确定有效日期，跳过自动填充，请手动重试";
		case "invalid-location-type":
		case "invalid-location":
		case "missing-location":
		case "invalid-default-location":
			return "无法确定有效地点，跳过自动填充，请手动重试";
		case "invalid-provenance":
			return "来源命名空间不可用或与现有结构冲突，跳过自动填充";
		case "unsafe-frontmatter":
			return "Frontmatter 元数据超出大小/深度限制或包含不支持的值，跳过自动填充，请手动重试";
		case "readiness-unstable-timeout":
			return "元数据在超时上限内未稳定，跳过自动填充，请手动重试";
		case "already-filled":
			return "天气与 AQI 已有内容，跳过自动填充";
		default:
			return "元数据未就绪或已超时，跳过自动填充，请手动重试";
	}
}

/**
 * 新建日记自动填充的元数据就绪协调器：
 * - 仅由符合目录/扩展名条件的 `vault.on("create")` 建立按 TFile 身份去重的上下文；
 * - 严格等待真实 `metadataCache.on("changed")` 与静默稳定窗口；
 * - 对每篇新建笔记维护单一单次定时器，受从首次 create 起算的有界绝对超时封顶；
 * - 支持取消、配置变更失效、重命名/删除/路径替换防护与卸载幂等清理。
 */
export class AutoFillReadinessCoordinator {
	private readonly deps: AutoFillCoordinatorDeps;
	private readonly pending = new Map<TFile, PendingAutoFillEntry>();
	private readonly inFlight = new Set<TFile>();
	private completed = new WeakSet<TFile>();

	constructor(deps: AutoFillCoordinatorDeps) {
		this.deps = deps;
	}

	pendingCount(): number {
		return this.pending.size;
	}

	handleCreate(file: TAbstractFile): void {
		if (!this.deps.lifecycle.isLoaded() || this.deps.hasSettingsIssues()) {
			return;
		}
		const settings = this.deps.getSettings();
		if (settings.autoFillOnCreate !== true) {
			return;
		}
		if (!(file instanceof TFile)) {
			return;
		}
		const folder = this.deps.getDiaryFolderPath();
		if (!isEligibleAutoFillPath(file.path, file.extension, folder)) {
			return;
		}
		if (
			this.pending.has(file) ||
			this.inFlight.has(file) ||
			this.completed.has(file)
		) {
			return;
		}

		const token = this.deps.lifecycle.createTask("auto-fill", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return;
		}

		const now = currentEpochNowMs();
		const quietWindowMs = clampAutoFillQuietWindowMs(settings.autoFillDelayMs);
		const deadlineAt = now + computeAutoFillAbsoluteDeadlineMs(quietWindowMs);

		const entry: PendingAutoFillEntry = {
			file,
			token,
			generation: token.generation,
			initialPath: file.path,
			initialBasename: file.basename,
			initialFolder: folder as string,
			settingsVersion: this.deps.getSettingsVersion(),
			configDigest: autoFillConfigDigest(settings, folder as string),
			quietWindowMs,
			createdAt: now,
			deadlineAt,
			hasSeenMetadataChanged: false,
			lastRelevantChangeAt: null,
			lastFrontmatterCanonical: null,
			lastStatus: "not-ready",
			lastReason: "no-metadata-changed-event",
			cancelTimer: () => {},
			unsubscribeCancel: () => {},
		};

		entry.unsubscribeCancel = token.onCancel(() => {
			if (this.pending.get(file) === entry) {
				this.pending.delete(file);
			}
			entry.cancelTimer();
		});

		this.pending.set(file, entry);
		this.scheduleNextWake(entry, now);
	}

	handleMetadataChanged(
		file: TFile,
		_data: string,
		cache: CachedMetadata | null | undefined,
	): void {
		const entry = this.pending.get(file);
		if (!entry) {
			return;
		}
		if (!this.isEntryEnvironmentValid(entry)) {
			this.abortEntry(entry, "environment-invalidated");
			return;
		}

		const now = currentEpochNowMs();
		if (now >= entry.deadlineAt) {
			this.finishWithSkip(
				entry,
				entry.hasSeenMetadataChanged
					? entry.lastReason
					: "no-metadata-changed-event",
			);
			return;
		}

		let canonical: string | null = null;
		let assessment: AutoFillReadinessAssessment;
		try {
			const settings = this.deps.getSettings();
			if (!cache) {
				assessment = assessNoteAutoFillReadiness(file, cache, settings);
			} else {
				const rawFm = cache.frontmatter;
				const snap = createBoundedFrontmatterSnapshot(rawFm);
				assessment = assessNoteAutoFillReadiness(
					file,
					{ frontmatter: rawFm } as CachedMetadata,
					settings,
				);
				canonical =
					snap.ok && assessment.reason !== "unsafe-frontmatter"
						? snap.canonical
						: null;
			}
		} catch {
			canonical = null;
			assessment = { status: "not-ready", reason: "unsafe-frontmatter" };
		}
		const isFirstEvent = !entry.hasSeenMetadataChanged;
		const factsChanged =
			isFirstEvent ||
			canonical === null ||
			entry.lastFrontmatterCanonical === null ||
			canonical !== entry.lastFrontmatterCanonical;

		entry.hasSeenMetadataChanged = true;
		entry.lastStatus = assessment.status;
		entry.lastReason = assessment.reason;

		if (factsChanged) {
			entry.lastFrontmatterCanonical = canonical;
			entry.lastRelevantChangeAt = now;
			this.scheduleNextWake(entry, now);
		}
	}

	handleDelete(file: TAbstractFile): void {
		if (!(file instanceof TFile)) {
			return;
		}
		const entry = this.pending.get(file);
		if (entry) {
			this.abortEntry(entry, "file-deleted");
		}
	}

	handleRename(file: TAbstractFile): void {
		if (!(file instanceof TFile)) {
			return;
		}
		const entry = this.pending.get(file);
		if (entry) {
			this.abortEntry(entry, "file-renamed");
		}
	}

	/** 配置变更或关闭自动填充时，使全部待就绪上下文立即失效且不可复活。 */
	invalidatePending(reason = "settings-changed"): void {
		const entries = Array.from(this.pending.values());
		this.pending.clear();
		for (const entry of entries) {
			entry.unsubscribeCancel();
			entry.cancelTimer();
			entry.token.cancel(reason);
		}
	}

	/** 卸载/重载重置：清理全部待就绪状态、定时器与弱历史。 */
	reset(reason = "plugin-unloaded"): void {
		this.invalidatePending(reason);
		this.inFlight.clear();
		this.completed = new WeakSet<TFile>();
	}

	private isEntryEnvironmentValid(entry: PendingAutoFillEntry): boolean {
		if (
			entry.token.isCancelled() ||
			!this.deps.lifecycle.isGenerationCurrent(entry.generation)
		) {
			return false;
		}
		if (this.deps.hasSettingsIssues()) {
			return false;
		}
		const settings = this.deps.getSettings();
		if (settings.autoFillOnCreate !== true) {
			return false;
		}
		if (this.deps.getSettingsVersion() !== entry.settingsVersion) {
			return false;
		}
		const folder = this.deps.getDiaryFolderPath();
		if (!folder || folder !== entry.initialFolder) {
			return false;
		}
		if (autoFillConfigDigest(settings, folder) !== entry.configDigest) {
			return false;
		}
		const file = entry.file;
		if (
			file.path !== entry.initialPath ||
			file.basename !== entry.initialBasename ||
			!isEligibleAutoFillPath(file.path, file.extension, folder)
		) {
			return false;
		}
		if (this.deps.app.vault.getAbstractFileByPath(entry.initialPath) !== file) {
			return false;
		}
		return true;
	}

	private scheduleNextWake(entry: PendingAutoFillEntry, now: number): void {
		entry.cancelTimer();
		let nextWakeAt = entry.deadlineAt;
		if (
			entry.hasSeenMetadataChanged &&
			(entry.lastStatus === "ready" || entry.lastStatus === "already-filled") &&
			entry.lastRelevantChangeAt !== null
		) {
			const quietAt = entry.lastRelevantChangeAt + entry.quietWindowMs;
			if (quietAt <= entry.deadlineAt) {
				nextWakeAt = quietAt;
			}
		}
		entry.cancelTimer = entry.token.scheduleTimeout(
			() => this.onTimerWake(entry),
			Math.max(0, nextWakeAt - now),
		);
	}

	private onTimerWake(entry: PendingAutoFillEntry): void {
		if (this.pending.get(entry.file) !== entry) {
			return;
		}
		if (!this.isEntryEnvironmentValid(entry)) {
			this.abortEntry(entry, "environment-invalidated");
			return;
		}

		const now = currentEpochNowMs();
		if (!entry.hasSeenMetadataChanged) {
			if (now >= entry.deadlineAt) {
				this.finishWithSkip(entry, "no-metadata-changed-event");
			} else {
				this.scheduleNextWake(entry, now);
			}
			return;
		}

		let latestSnapOk = false;
		let latestCanonical: string | null = null;
		let latestAssessment: AutoFillReadinessAssessment;
		try {
			const settings = this.deps.getSettings();
			const latestCache = this.deps.app.metadataCache.getFileCache(entry.file);
			if (!latestCache) {
				latestAssessment = assessNoteAutoFillReadiness(
					entry.file,
					latestCache,
					settings,
				);
			} else {
				const latestRawFm = latestCache.frontmatter;
				const latestSnap = createBoundedFrontmatterSnapshot(latestRawFm);
				latestAssessment = assessNoteAutoFillReadiness(
					entry.file,
					{ frontmatter: latestRawFm } as CachedMetadata,
					settings,
				);
				latestSnapOk =
					latestSnap.ok && latestAssessment.reason !== "unsafe-frontmatter";
				latestCanonical = latestSnapOk ? latestSnap.canonical : null;
			}
		} catch {
			latestSnapOk = false;
			latestCanonical = null;
			latestAssessment = { status: "not-ready", reason: "unsafe-frontmatter" };
		}

		if (!latestSnapOk || latestCanonical === null) {
			entry.lastFrontmatterCanonical = null;
			entry.lastRelevantChangeAt = now;
			entry.lastStatus = latestAssessment.status;
			entry.lastReason = latestAssessment.reason;
			if (now < entry.deadlineAt) {
				this.scheduleNextWake(entry, now);
			} else {
				this.finishWithSkip(entry, latestAssessment.reason);
			}
			return;
		}

		// 捕获隐式原地/嵌套突变（未触发 changed 事件但最新缓存已改变）。
		if (
			entry.lastFrontmatterCanonical === null ||
			latestCanonical !== entry.lastFrontmatterCanonical
		) {
			entry.lastFrontmatterCanonical = latestCanonical;
			entry.lastRelevantChangeAt = now;
			entry.lastStatus = latestAssessment.status;
			entry.lastReason = latestAssessment.reason;
			if (now < entry.deadlineAt) {
				this.scheduleNextWake(entry, now);
			} else {
				this.finishWithSkip(entry, "readiness-unstable-timeout");
			}
			return;
		}

		const quietElapsed =
			entry.lastRelevantChangeAt !== null &&
			now >= entry.lastRelevantChangeAt + entry.quietWindowMs;

		if (!quietElapsed) {
			if (now >= entry.deadlineAt) {
				this.finishWithSkip(
					entry,
					latestAssessment.status === "ready"
						? "readiness-unstable-timeout"
						: latestAssessment.reason,
				);
			} else {
				this.scheduleNextWake(entry, now);
			}
			return;
		}

		if (latestAssessment.status === "ready") {
			this.dispatchEntry(entry);
			return;
		}

		if (latestAssessment.status === "already-filled") {
			this.completed.add(entry.file);
			this.finishWithSkip(entry, "already-filled");
			return;
		}

		if (now < entry.deadlineAt) {
			entry.lastStatus = latestAssessment.status;
			entry.lastReason = latestAssessment.reason;
			this.scheduleNextWake(entry, now);
			return;
		}

		this.finishWithSkip(entry, latestAssessment.reason);
	}

	private dispatchEntry(entry: PendingAutoFillEntry): void {
		this.pending.delete(entry.file);
		entry.unsubscribeCancel();
		entry.cancelTimer();
		this.completed.add(entry.file);
		this.inFlight.add(entry.file);
		void this.deps.onDispatch(entry.file, entry.token).finally(() => {
			this.inFlight.delete(entry.file);
			entry.token.dispose();
		});
	}

	private finishWithSkip(entry: PendingAutoFillEntry, reason: string): void {
		this.pending.delete(entry.file);
		entry.unsubscribeCancel();
		entry.cancelTimer();
		entry.token.dispose();
		this.deps.onSkip?.(entry.file, reason);
	}

	private abortEntry(entry: PendingAutoFillEntry, reason: string): void {
		this.pending.delete(entry.file);
		entry.unsubscribeCancel();
		entry.cancelTimer();
		entry.token.cancel(reason);
	}
}
