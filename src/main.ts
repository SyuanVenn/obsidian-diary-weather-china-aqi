import { Modal, Notice, Plugin } from "obsidian";
import type { TFile } from "obsidian";
import { clearRequestQueueCache } from "./api/requestQueue";
import {
	autoUpdateWeatherNote,
	fillNote,
	toErrorMessage,
} from "./core/noteProcessor";
import type { AutoUpdateResult, FillStatus } from "./core/noteProcessor";
import { planBatchFill } from "./core/batchPlanner";
import type { BatchPlan, BatchPlanRow } from "./core/batchPlanner";
import {
	DEFAULT_BATCH_DELAY_MS,
	emptyBatchResult,
	runBatchPlan,
} from "./core/batchRunner";
import type { BatchProgressSnapshot, BatchResult } from "./core/batchRunner";
import { BatchPreviewModal } from "./ui/batchPreviewModal";
import { BatchProgressModal } from "./ui/batchProgressModal";
import {
	cityIdentityKey,
	cityLocationFromRecord,
	cityRecordFromLocation,
	cloneCityCacheSnapshot,
	planCityMigration,
	rollbackCityCache,
	withCitySelection,
} from "./core/cityCache";
import type { CityCacheMigrationPlan } from "./core/cityCache";
import {
	assertValidSettings,
	validateSettings,
	type SettingsValidationIssue,
} from "./core/settingsValidation";
import { DEFAULT_SETTINGS, DiaryWeatherSettingTab } from "./settings";
import type { PluginSettings } from "./settings";
import {
	adoptLegacyFields,
	migrateNoteProvenance,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
} from "./core/provenanceActions";
import type {
	AdoptionPreview,
	AdoptionResult,
	AdoptionSelection,
	NoteMigrationResult,
	ProvenanceActionDeps,
	ProvenanceActionResult,
	RollbackPreview,
} from "./core/provenanceActions";
import { ProvenancePreviewModal } from "./ui/provenancePreviewModal";
import {
	describeSettingsMigrationIssue,
	planSettingsMigration,
} from "./core/settingsMigration";
import { canonicalProvenanceJson } from "./core/provenance";
import {
	TaskLifecycleManager,
	TaskToken,
	isCancelledError,
} from "./core/taskLifecycle";
import type { TaskKind } from "./core/taskLifecycle";
import {
	AutoFillReadinessCoordinator,
	describeAutoFillSkipReason,
	normalizeDiaryFolderPath,
} from "./core/autoFillReadiness";
import type { CityLocation } from "./types";

export type { BatchPlan, BatchPlanRow, BatchProgressSnapshot, BatchResult };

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

function mergeSettingsData(data: unknown): PluginSettings {
	const result: PluginSettings = {
		...DEFAULT_SETTINGS,
		savedLocations: {},
	};

	if (!isPlainObject(data)) {
		return result;
	}

	for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof PluginSettings>) {
		if (!Object.prototype.hasOwnProperty.call(data, key)) {
			continue;
		}
		if (
			key === "savedLocations" ||
			key === "cityRecords" ||
			key === "cityAliases"
		) {
			const value = data[key];
			if (isPlainObject(value)) {
				const copy = Object.create(null) as Record<string, unknown>;
				for (const [name, entry] of Object.entries(value)) {
					copy[name] = entry;
				}
				(result as unknown as Record<string, unknown>)[key] = copy;
			} else {
				(result as unknown as Record<string, unknown>)[key] = value;
			}
		} else {
			(result as unknown as Record<string, unknown>)[key] = data[key];
		}
	}

	// 未知键可能来自更新版本的插件或用户数据；保留以免一次保存丢字段。
	// 使用 defineProperty 写入，避免 "__proto__" 等名字触发原型 setter。
	for (const key of Object.keys(data)) {
		if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
			continue;
		}
		Object.defineProperty(result, key, {
			value: data[key],
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}

	return result;
}

interface CitySettingsChange {
	/** 缓存别名（savedLocations/cityAliases 的键），可与 location.name 不同。 */
	name: string;
	location: CityLocation;
	setAsDefault: boolean;
}

/** 已同步登记、尚未成功落盘的显式用户意图（4.7.4(c)）。 */
interface PendingSettingsIntent {
	seq: number;
	kind: "explicit-settings" | "explicit-city";
	patch?: Record<string, unknown>;
	city?: CitySettingsChange;
}

const CITY_SYSTEM_KEYS = [
	"savedLocations",
	"cityRecords",
	"cityAliases",
	"cityCacheVersion",
	"cityCacheBackup",
] as const;

/** 只由迁移/缓存/回滚屏障或城市选择拥有的系统键。 */
const SETTINGS_SYSTEM_KEYS = [
	...CITY_SYSTEM_KEYS,
	"settingsSchemaVersion",
] as const;

/**
 * `explicit-settings` 允许拥有的用户键：全部非缓存键（含 defaultCity）。
 * 城市缓存与迁移版本键永远不属于普通设置保存。
 */
const USER_PATCH_KEYS = (
	Object.keys(DEFAULT_SETTINGS) as Array<keyof PluginSettings>
).filter(
	(key) =>
		!(SETTINGS_SYSTEM_KEYS as readonly string[]).includes(key as string),
);

function settingValueEqual(left: unknown, right: unknown): boolean {
	return canonicalProvenanceJson(left) === canonicalProvenanceJson(right);
}

/**
 * 以 lastCommitted 为基线重放未执行的显式意图，得到投影基线。
 * 包含 `explicit-city` 对缓存与 `defaultCity` 的效果，用于迁移/回滚资格判定。
 */
function projectPendingIntents(
	base: PluginSettings,
	intents: readonly PendingSettingsIntent[],
): PluginSettings {
	let projected = copySettings(base);
	for (const intent of intents) {
		if (intent.patch) {
			projected = applySettingsPatch(projected, intent.patch);
		}
		if (intent.kind === "explicit-city" && intent.city) {
			projected = withCitySelection(projected, {
				alias: intent.city.name,
				location: intent.city.location,
				setAsDefault: intent.city.setAsDefault,
			});
		}
	}
	return projected;
}

/**
 * 计算 live 用户字段补丁所用的投影基线（仅重放来源于 live 草稿的 `patch` 意图）。
 *
 * `explicit-city` 的 `setAsDefault: true` 在 saveData 成功前尚未发布到 `this.settings.defaultCity`，
 * 因此不能投影到本基线中；否则并发的 `saveSettings()` 或 `saveCityChoice(..., false)`
 * 会把未更新的 `this.settings.defaultCity` 误判为用户主动改回旧值。
 */
function projectUserPatchBaseline(
	base: PluginSettings,
	intents: readonly PendingSettingsIntent[],
): PluginSettings {
	let projected = copySettings(base);
	for (const intent of intents) {
		if (intent.patch) {
			projected = applySettingsPatch(projected, intent.patch);
		}
	}
	return projected;
}

function filterValidUserPatch(
	baseline: PluginSettings,
	rawPatch: Record<string, unknown>,
): Record<string, unknown> {
	const entries = Object.entries(rawPatch);
	if (entries.length === 0) {
		return {};
	}
	if (validateSettings(applySettingsPatch(baseline, rawPatch)).length === 0) {
		return rawPatch;
	}
	const valid: Record<string, unknown> = {};
	for (const [key, value] of entries) {
		const candidate = applySettingsPatch(baseline, {
			...valid,
			[key]: value,
		});
		if (validateSettings(candidate).length === 0) {
			valid[key] = value;
		}
	}
	return valid;
}

function computeSettingsPatch(
	live: PluginSettings,
	baseline: PluginSettings,
): Record<string, unknown> {
	const patch: Record<string, unknown> = {};
	for (const key of USER_PATCH_KEYS) {
		if (!settingValueEqual(live[key], baseline[key])) {
			// 冻结为独立副本：调用后的 live 变化不得改变已登记意图。
			patch[key] = cloneSettingValue(live[key]);
		}
	}
	return patch;
}

function applySettingsPatch(
	base: PluginSettings,
	patch: Record<string, unknown>,
): PluginSettings {
	const next = copySettings(base);
	for (const [key, value] of Object.entries(patch)) {
		(next as unknown as Record<string, unknown>)[key] =
			cloneSettingValue(value);
	}
	return next;
}

function uniqueStrings(...groups: string[][]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const group of groups) {
		for (const entry of group) {
			if (seen.has(entry)) {
				continue;
			}
			seen.add(entry);
			result.push(entry);
		}
	}
	return result;
}

function copyMap<T>(value: Record<string, T>): Record<string, T> {
	return isPlainObject(value) ? { ...value } : value;
}

/**
 * JSON 兼容存储数据的按值深拷贝（原型安全，无新依赖）。
 * - 普通对象用 defineProperty 写入，`__proto__` 等只作为自有数据键；
 * - 数组逐项复制；Date 复制实例；
 * - 非普通对象保持引用（不属于 JSON 配置数据）。
 */
function cloneSettingValue<T>(
	value: T,
	seen: Map<object, unknown> = new Map(),
): T {
	if (value === null || typeof value !== "object") {
		return value;
	}
	if (value instanceof Date) {
		return new Date(value.getTime()) as unknown as T;
	}
	if (seen.has(value as object)) {
		return seen.get(value as object) as T;
	}
	if (Array.isArray(value)) {
		const copy: unknown[] = [];
		seen.set(value as object, copy);
		for (const entry of value) {
			copy.push(cloneSettingValue(entry, seen));
		}
		return copy as unknown as T;
	}
	if (isPlainObject(value)) {
		const copy: Record<string, unknown> = {};
		seen.set(value as object, copy);
		for (const [key, entry] of Object.entries(value)) {
			defineEntry(copy, key, cloneSettingValue(entry, seen));
		}
		return copy as unknown as T;
	}
	return value;
}

/** 每次写入/比较都用独立副本：live 草稿、持久基线与冻结 payload 互不共享。 */
function copySettings(settings: PluginSettings): PluginSettings {
	return cloneSettingValue(settings);
}

function cachedLocation(settings: PluginSettings, name: string): CityLocation | undefined {
	return Object.prototype.hasOwnProperty.call(settings.savedLocations, name)
		? settings.savedLocations[name]
		: undefined;
}

function hasOwn(target: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(target, key);
}

function defineEntry<T>(target: Record<string, T>, key: string, value: T): void {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		configurable: true,
		writable: true,
	});
}

/**
 * 将已成功落盘的迁移结果合并进目标设置（实时设置或排队快照）。
 * 只补缺失项：并发写入已经更新的记录、别名、快照优先，避免过期回写。
 */
function mergeCityMigrationInto(
	target: PluginSettings,
	next: CityCacheMigrationPlan["next"],
): void {
	if (isPlainObject(target.cityRecords) && isPlainObject(next.cityRecords)) {
		const records = copyMap(target.cityRecords);
		let changed = false;
		for (const [key, record] of Object.entries(next.cityRecords)) {
			if (!hasOwn(records, key)) {
				defineEntry(records, key, record);
				changed = true;
			}
		}
		if (changed) {
			target.cityRecords = records;
		}
	}
	if (isPlainObject(target.cityAliases) && isPlainObject(next.cityAliases)) {
		const aliases = copyMap(target.cityAliases);
		let changed = false;
		for (const [alias, key] of Object.entries(next.cityAliases)) {
			if (!hasOwn(aliases, alias)) {
				defineEntry(aliases, alias, key);
				changed = true;
			}
		}
		if (changed) {
			target.cityAliases = aliases;
		}
	}
	if (target.cityCacheBackup == null && next.cityCacheBackup) {
		target.cityCacheBackup = cloneCityCacheSnapshot(next.cityCacheBackup);
	}
	target.cityCacheVersion = Math.max(
		typeof target.cityCacheVersion === "number" ? target.cityCacheVersion : 0,
		next.cityCacheVersion,
	);
}

export default class DiaryWeatherPlugin extends Plugin {
	settings!: PluginSettings;

	/** 统一任务生命周期与基于 TFile 对象身份的文件锁（旧世代 finally 绝不解锁新世代）。 */
	private readonly lifecycle = new TaskLifecycleManager();
	private readonly openModals = new Set<Modal>();
	private readonly previewGenerations = new WeakMap<object, number>();
	private readonly consumedBatchPlans = new WeakSet<BatchPlan>();
	private readonly eventDetachers: Array<() => void> = [];
	private autoFillCoordinator: AutoFillReadinessCoordinator | null = null;
	private settingsWrites: Promise<void> = Promise.resolve();
	private batchRunning = false;
	private batchPreviewOpen = false;
	private settingsIssues: SettingsValidationIssue[] = [];
	private settingsVersion = 1;
	private cityCacheMigrationConflicts: string[] = [];
	/** 迁移冲突只在对应 saveData 成功后发布；失败时留在这里等待重试。 */
	private pendingMigrationConflicts: string[] = [];
	/** 显式回滚后，本会话不再自动补跑旧缓存迁移，避免立刻抵消回滚。 */
	private cityCacheMigrationSuppressed = false;

	/**
	 * 4.7.4 串行写入协议：
	 * - `lastCommittedSettings` 是最近一次成功落盘的精确配置，是唯一 diff 基线；
	 * - `settings`（live）只是 UI 草稿，绝不整份写回；
	 * - `pendingIntents` 保存已登记但尚未落盘的显式用户意图，用于计算投影基线。
	 */
	private lastCommittedSettings!: PluginSettings;
	private nextSettingsSeq = 1;
	private barrierEpochIssued = 0;
	private committedBarrierEpoch = 0;
	private readonly pendingIntents: PendingSettingsIntent[] = [];
	private pendingRetryPatch: Record<string, unknown> = {};
	private pendingRollbackCount = 0;

	async onload(): Promise<void> {
		this.cleanupLifecycle();
		const loadGen = this.lifecycle.startGeneration();

		await this.loadSettings();
		if (!this.lifecycle.isGenerationCurrent(loadGen)) {
			return;
		}

		this.addSettingTab(new DiaryWeatherSettingTab(this.app, this));

		this.addCommand({
			id: "fill-current-note",
			name: "填充当前笔记的天气与 AQI",
			checkCallback: (checking: boolean) => this.handleCommand(checking, false),
		});

		this.addCommand({
			id: "force-refresh-current-note",
			name: "强制刷新当前笔记的天气与 AQI",
			checkCallback: (checking: boolean) => this.handleCommand(checking, true),
		});

		this.addCommand({
			id: "fill-diary-folder",
			name: "批量补全日记文件夹缺失的天气与 AQI",
			callback: () => void this.openBatchPreview(),
		});

		this.addCommand({
			id: "cancel-running-tasks",
			name: "取消正在进行的天气与 AQI 任务",
			checkCallback: (checking: boolean) => this.handleCancelCommand(checking),
		});

		// P4.2 最小可操作触发：只处理当前笔记、只评估一次、复用文件对象锁。
		// 不添加定时器、批量扫描或打开笔记触发。
		this.addCommand({
			id: "update-current-note-archived-weather",
			name: "更新当前笔记的归档天气来源",
			checkCallback: (checking: boolean) => this.handleArchiveCommand(checking),
		});

		// P4.3 显式单文件命令：预览 → 用户确认 → 同一文件锁内重新校验后写入。
		// 没有批量入口，也不会在自动流程中隐式采用旧字段。
		this.addCommand({
			id: "adopt-legacy-provenance-current-note",
			name: "采用当前笔记旧字段的来源记录（预览后确认）",
			checkCallback: (checking: boolean) =>
				this.handleProvenanceCommand(checking, "adopt"),
		});
		this.addCommand({
			id: "rollback-provenance-current-note",
			name: "回滚当前笔记的来源记录（预览后确认）",
			checkCallback: (checking: boolean) =>
				this.handleProvenanceCommand(checking, "rollback"),
		});
		this.addCommand({
			id: "remove-provenance-current-note",
			name: "移除当前笔记的来源记录（预览后确认）",
			checkCallback: (checking: boolean) =>
				this.handleProvenanceCommand(checking, "remove"),
		});

		this.autoFillCoordinator = new AutoFillReadinessCoordinator({
			app: this.app,
			lifecycle: this.lifecycle,
			getSettings: () => this.settings,
			getSettingsVersion: () => this.getSettingsVersion(),
			hasSettingsIssues: () => this.settingsIssues.length > 0,
			getDiaryFolderPath: () => this.getDiaryFolderPath(),
			onDispatch: (file, token) =>
				this.runFill(file, false, true, token).then(() => undefined),
			onSkip: (file, reason) => {
				if (this.lifecycle.isLoaded()) {
					console.warn(
						`[Diary Weather] ${file.path}: ${describeAutoFillSkipReason(reason)}`,
					);
				}
			},
		});

		const metadataChangedRef = this.app.metadataCache.on(
			"changed",
			(file, data, cache) =>
				this.autoFillCoordinator?.handleMetadataChanged(file, data, cache),
		);
		this.registerEvent(metadataChangedRef);
		this.eventDetachers.push(() =>
			this.app.metadataCache.offref?.(metadataChangedRef),
		);

		const metadataDeletedRef = this.app.metadataCache.on(
			"deleted",
			(file) => this.autoFillCoordinator?.handleDelete(file),
		);
		this.registerEvent(metadataDeletedRef);
		this.eventDetachers.push(() =>
			this.app.metadataCache.offref?.(metadataDeletedRef),
		);

		const createRef = this.app.vault.on("create", (file) =>
			this.autoFillCoordinator?.handleCreate(file),
		);
		this.registerEvent(createRef);
		this.eventDetachers.push(() => this.app.vault.offref?.(createRef));

		const deleteRef = this.app.vault.on("delete", (file) =>
			this.autoFillCoordinator?.handleDelete(file),
		);
		this.registerEvent(deleteRef);
		this.eventDetachers.push(() => this.app.vault.offref?.(deleteRef));

		const renameRef = this.app.vault.on("rename", (file) =>
			this.autoFillCoordinator?.handleRename(file),
		);
		this.registerEvent(renameRef);
		this.eventDetachers.push(() => this.app.vault.offref?.(renameRef));

		this.register(() => {
			this.cleanupLifecycle();
		});

		if (this.settingsIssues.length > 0) {
			new Notice(
				"配置有误，天气/AQI 写入已禁用。请在插件设置中修复后重试。",
			);
		}
	}

	onunload(): void {
		this.cleanupLifecycle();
	}

	/** 严格先使 generation 失效，再清理任务/定时器/等待器/监听器/弹窗/请求缓存；完全幂等。 */
	private cleanupLifecycle(): void {
		this.lifecycle.invalidateAndUnload();
		this.autoFillCoordinator?.reset("plugin-unloaded");
		this.autoFillCoordinator = null;
		for (const modal of Array.from(this.openModals)) {
			modal.close();
		}
		this.openModals.clear();

		for (const detach of this.eventDetachers.splice(0)) {
			try {
				detach();
			} catch {
				// 卸载清理必须尽力完成全部监听器注销。
			}
		}
		this.batchRunning = false;
		this.batchPreviewOpen = false;
		clearRequestQueueCache();
	}

	cancelActiveTasks(reason = "user-cancelled"): number {
		const count = this.lifecycle.cancelAll(reason);
		for (const modal of Array.from(this.openModals)) {
			modal.close();
		}
		this.openModals.clear();
		if (count > 0 && this.lifecycle.isLoaded() && reason === "user-cancelled") {
			new Notice(`已取消 ${count} 个进行中的天气与 AQI 任务。`);
		}
		return count;
	}

	getActiveTaskCount(): number {
		return this.lifecycle.activeTaskCount();
	}

	getGeneration(): number {
		return this.lifecycle.generation;
	}

	createTaskToken(kind: TaskKind = "fill", label?: string): TaskToken {
		return this.lifecycle.createTask(kind, label);
	}

	private handleCancelCommand(checking: boolean): boolean {
		if (this.lifecycle.activeTaskCount() === 0) {
			return false;
		}
		if (!checking) {
			this.cancelActiveTasks("user-cancelled");
		}
		return true;
	}

	getSettingsIssues(): SettingsValidationIssue[] {
		return this.settingsIssues.map((issue) => ({ ...issue }));
	}

	getSettingsVersion(): number {
		return this.settingsVersion;
	}

	private handleCommand(checking: boolean, force: boolean): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== "md") {
			return false;
		}
		if (!checking) {
			void this.runFill(file, force);
		}
		return true;
	}

	private handleArchiveCommand(checking: boolean): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== "md") {
			return false;
		}
		if (!checking) {
			void this.runArchiveUpdate(file);
		}
		return true;
	}

	/**
	 * 单笔记天气归档自动更新入口。与手动填充共用文件对象锁，因此同一文件
	 * 不会同时被两条路径写入；关闭开关时只返回 skipped，不发起请求。
	 */
	async runArchiveUpdate(
		file: TFile,
		quiet = false,
		parentToken?: TaskToken,
	): Promise<AutoUpdateResult["status"]> {
		const token = parentToken
			? parentToken.createChild("archive-update", file.path)
			: this.lifecycle.createTask("archive-update", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return "cancelled";
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			token.dispose();
			if (!quiet && this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}
		try {
			if (this.settingsIssues.length > 0) {
				if (!quiet && this.lifecycle.isGenerationCurrent(token.generation)) {
					new Notice("配置有误，天气/AQI 写入已禁用。请先在设置页修复。");
				}
				return "failed";
			}

			const result = await autoUpdateWeatherNote(
				{
					app: this.app,
					settings: this.settings,
					cacheLocation: (name, location, version, cacheToken) =>
						this.cacheLocation(name, location, version, cacheToken ?? token),
					getSettingsVersion: () => this.getSettingsVersion(),
					token,
				},
				file,
			);

			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				if (quiet) {
					for (const notice of result.notices) {
						console.warn(`[Diary Weather] ${file.path}: ${notice}`);
					}
				} else {
					for (const notice of result.notices) {
						new Notice(notice);
					}
					if (result.status === "updated") {
						new Notice(
							`已更新归档天气：${result.updated.join("、")}`,
						);
					}
				}
			}
			return result.status;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return "cancelled";
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				if (quiet) {
					console.error(
						`[Diary Weather] ${file.path}: ${toErrorMessage(error)}`,
					);
				} else {
					new Notice(`天气归档更新失败：${toErrorMessage(error)}`);
				}
			}
			return "failed";
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	private actionDeps(token?: TaskToken): ProvenanceActionDeps {
		return {
			app: this.app,
			settings: this.settings,
			getSettingsVersion: () => this.getSettingsVersion(),
			...(token ? { token } : {}),
		};
	}

	private handleProvenanceCommand(
		checking: boolean,
		kind: "adopt" | "rollback" | "remove",
	): boolean {
		const file = this.app.workspace.getActiveFile();
		if (!file || file.extension !== "md") {
			return false;
		}
		if (!checking) {
			if (kind === "adopt") {
				void this.runAdoptionPreview(file);
			} else if (kind === "rollback") {
				void this.runRollbackPreview(file);
			} else {
				void this.runRemovalPreview(file);
			}
		}
		return true;
	}

	private trackModal(modal: Modal): void {
		this.openModals.add(modal);
	}

	/** 采用预览；取消时零写入。 */
	async runAdoptionPreview(
		file: TFile,
		parentToken?: TaskToken,
	): Promise<"previewed" | "busy" | "failed" | "skipped" | "refused" | "cancelled"> {
		const token = parentToken
			? parentToken.createChild("adopt-preview", file.path)
			: this.lifecycle.createTask("adopt-preview", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return "cancelled";
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			token.dispose();
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}
		let previewReady: AdoptionPreview | null = null;
		try {
			const result = await previewLegacyAdoption(this.actionDeps(token), file);
			if (result.status === "cancelled" || token.isCancelled()) {
				return "cancelled";
			}
			if (result.status !== "ready") {
				if (this.lifecycle.isGenerationCurrent(token.generation)) {
					new Notice(`无法采用旧字段：${result.reason}`);
				}
				return result.status;
			}
			previewReady = result.preview;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return "cancelled";
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice(`采用预览失败：${toErrorMessage(error)}`);
			}
			return "failed";
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}

		if (!this.lifecycle.isGenerationCurrent(token.generation)) {
			return "cancelled";
		}
		const preview = previewReady;
		const modalToken = this.lifecycle.createTask("adopt-confirm", file.path);
		if (modalToken.isCancelled()) {
			modalToken.dispose();
			return "cancelled";
		}
		this.previewGenerations.set(preview, modalToken.generation);

		const lines = [
			`日期：${preview.date}；地点：${preview.alias}（来自城市缓存，不触发地理编码）`,
			"匹配方式：对同一日期/地点重新抓取，只有新渲染值与当前字段完全相等时才可标记 adopted-match。",
			"旧字段的原始作者与原始来源未知；采用记录只证明本次匹配，不证明历史来源。",
			...preview.fields.map(
				(field) =>
					`${field.fieldKey}：当前「${field.currentValue}」 / 新抓取「${field.renderedValue}」${
						field.eligible
							? "（可匹配）"
							: `（跳过：${field.reason ?? "不匹配"}）`
					}`,
			),
		];
		const modal = new ProvenancePreviewModal(this.app, {
			title: "采用旧字段来源",
			lines,
			choices: preview.fields.map((field) => ({
				key: field.field,
				label: field.fieldKey,
				checked: field.eligible,
				disabled: !field.eligible,
				description: field.eligible
					? "新抓取渲染值与当前值完全相等"
					: field.reason,
			})),
			confirmLabel: "确认采用",
			token: modalToken,
			onConfirm: (selected) => {
				if (modalToken.isCancelled()) {
					return;
				}
				const selection: AdoptionSelection = {
					weather: selected.includes("weather"),
					aqi: selected.includes("aqi"),
				};
				return this.confirmAdoption(file, preview, selection, modalToken).then(
					() => undefined,
				);
			},
			onCancel: () => {
				modalToken.cancel("user-cancelled");
			},
			onClose: () => {
				this.openModals.delete(modal);
				modalToken.dispose();
			},
		});
		this.trackModal(modal);
		modal.open();
		return "previewed";
	}

	async confirmAdoption(
		file: TFile,
		preview: AdoptionPreview,
		selection: AdoptionSelection,
		modalToken?: TaskToken,
	): Promise<AdoptionResult> {
		const previewGen = this.previewGenerations.get(preview);
		if (previewGen !== undefined && !this.lifecycle.isGenerationCurrent(previewGen)) {
			modalToken?.cancel("generation-invalidated");
			return { status: "cancelled", written: [], notices: [] };
		}
		const token = modalToken ?? this.lifecycle.createTask("adopt-confirm", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return { status: "cancelled", written: [], notices: [] };
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			if (!modalToken) {
				token.dispose();
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return { status: "failed", written: [], notices: ["笔记正忙"] };
		}
		try {
			const result = await adoptLegacyFields(
				this.actionDeps(token),
				file,
				preview,
				selection,
			);
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				for (const notice of result.notices) {
					new Notice(notice);
				}
			}
			return result;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return { status: "cancelled", written: [], notices: [] };
			}
			throw error;
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	/** 回滚预览；普通强制刷新没有历史值，因此只对存在一层 previous 的记录可用。 */
	async runRollbackPreview(
		file: TFile,
	): Promise<"previewed" | "busy" | "failed" | "skipped" | "refused" | "cancelled"> {
		if (!this.lifecycle.isLoaded()) {
			return "cancelled";
		}
		if (this.lifecycle.hasFileLock(file)) {
			new Notice("该笔记正在处理中，请稍候。");
			return "busy";
		}
		const result = previewProvenanceRollback(this.actionDeps(), file);
		if (result.status !== "ready") {
			new Notice(`无法回滚：${result.reason}`);
			return result.status;
		}
		const preview = result.preview;
		const modalToken = this.lifecycle.createTask("rollback-confirm", file.path);
		if (modalToken.isCancelled()) {
			modalToken.dispose();
			return "cancelled";
		}
		this.previewGenerations.set(preview, modalToken.generation);

		const modal = new ProvenancePreviewModal(this.app, {
			title: "回滚来源记录",
			lines: [
				"仅当当前字段值仍精确等于新记录、来源命名空间未被改写且存在一层 previous 时才允许回滚。",
				"回滚会恢复旧值与旧记录，并抑制该字段后续自动更新；普通强制刷新不保存历史值。",
				...preview.fields.map(
					(field) =>
						`${field.fieldKey}：当前「${field.currentValue}」→ 恢复「${field.previousValue}」`,
				),
			],
			choices: preview.fields.map((field) => ({
				key: field.field,
				label: field.fieldKey,
				checked: true,
			})),
			confirmLabel: "确认回滚",
			token: modalToken,
			onConfirm: (selected) => {
				if (modalToken.isCancelled()) {
					return;
				}
				return this.confirmRollback(
					file,
					preview,
					{
						weather: selected.includes("weather"),
						aqi: selected.includes("aqi"),
					},
					modalToken,
				).then(() => undefined);
			},
			onCancel: () => {
				modalToken.cancel("user-cancelled");
			},
			onClose: () => {
				this.openModals.delete(modal);
				modalToken.dispose();
			},
		});
		this.trackModal(modal);
		modal.open();
		return "previewed";
	}

	async confirmRollback(
		file: TFile,
		preview: RollbackPreview,
		selection: { weather?: boolean; aqi?: boolean },
		modalToken?: TaskToken,
	): Promise<ProvenanceActionResult> {
		const previewGen = this.previewGenerations.get(preview);
		if (previewGen !== undefined && !this.lifecycle.isGenerationCurrent(previewGen)) {
			modalToken?.cancel("generation-invalidated");
			return { status: "cancelled", written: [], notices: [] };
		}
		const token = modalToken ?? this.lifecycle.createTask("rollback-confirm", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return { status: "cancelled", written: [], notices: [] };
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			if (!modalToken) {
				token.dispose();
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return { status: "failed", written: [], notices: ["笔记正忙"] };
		}
		try {
			const result = await rollbackProvenanceFields(
				this.actionDeps(token),
				file,
				preview,
				selection,
			);
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				for (const notice of result.notices) {
					new Notice(notice);
				}
			}
			return result;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return { status: "cancelled", written: [], notices: [] };
			}
			throw error;
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	/** 移除来源记录预览：不改动天气/AQI 值，也不删除其它字段记录或未知键。 */
	async runRemovalPreview(
		file: TFile,
	): Promise<"previewed" | "busy" | "failed" | "skipped" | "refused" | "cancelled"> {
		if (!this.lifecycle.isLoaded()) {
			return "cancelled";
		}
		if (this.lifecycle.hasFileLock(file)) {
			new Notice("该笔记正在处理中，请稍候。");
			return "busy";
		}
		const result = previewProvenanceRemoval(this.actionDeps(), file);
		if (result.status !== "ready") {
			new Notice(`无法移除来源记录：${result.reason}`);
			return result.status;
		}
		const modalToken = this.lifecycle.createTask("remove-confirm", file.path);
		if (modalToken.isCancelled()) {
			modalToken.dispose();
			return "cancelled";
		}
		this.previewGenerations.set(result.preview, modalToken.generation);

		const modal = new ProvenancePreviewModal(this.app, {
			title: "移除来源记录",
			lines: [
				"只移除当前值仍与记录一致的字段来源；天气/AQI 值本身保持不变。",
				"其它字段记录与未知命名空间键会保留；不会删除外来数据。",
				...result.fields.map(
					(field) => `${field.fieldKey}：移除来源记录「${field.value}」`,
				),
			],
			choices: result.fields.map((field) => ({
				key: field.field,
				label: field.fieldKey,
				checked: true,
			})),
			confirmLabel: "确认移除",
			token: modalToken,
			onConfirm: (selected) => {
				if (modalToken.isCancelled()) {
					return;
				}
				return this.confirmRemoval(
					file,
					result.preview,
					{
						weather: selected.includes("weather"),
						aqi: selected.includes("aqi"),
					},
					modalToken,
				).then(() => undefined);
			},
			onCancel: () => {
				modalToken.cancel("user-cancelled");
			},
			onClose: () => {
				this.openModals.delete(modal);
				modalToken.dispose();
			},
		});
		this.trackModal(modal);
		modal.open();
		return "previewed";
	}

	async confirmRemoval(
		file: TFile,
		preview: {
			filePath: string;
			basename: string;
			settingsVersion: number;
			namespaceCanonical: string;
		},
		selection: { weather?: boolean; aqi?: boolean },
		modalToken?: TaskToken,
	): Promise<ProvenanceActionResult> {
		const previewGen = this.previewGenerations.get(preview);
		if (previewGen !== undefined && !this.lifecycle.isGenerationCurrent(previewGen)) {
			modalToken?.cancel("generation-invalidated");
			return { status: "cancelled", written: [], notices: [] };
		}
		const token = modalToken ?? this.lifecycle.createTask("remove-confirm", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return { status: "cancelled", written: [], notices: [] };
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			if (!modalToken) {
				token.dispose();
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return { status: "failed", written: [], notices: ["笔记正忙"] };
		}
		try {
			const result = await removeProvenanceFields(
				this.actionDeps(token),
				file,
				preview,
				selection,
			);
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				for (const notice of result.notices) {
					new Notice(notice);
				}
			}
			return result;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return { status: "cancelled", written: [], notices: [] };
			}
			throw error;
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	/** 显式单文件来源命名空间迁移（共用统一生命周期与文件锁）。 */
	async runMigrateProvenance(
		file: TFile,
		parentToken?: TaskToken,
	): Promise<NoteMigrationResult | { status: "busy" }> {
		const token = parentToken
			? parentToken.createChild("migrate", file.path)
			: this.lifecycle.createTask("migrate", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return { status: "cancelled", reason: "任务已取消" };
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			token.dispose();
			return { status: "busy" };
		}
		try {
			return await migrateNoteProvenance(this.actionDeps(token), file);
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	private async runFill(
		file: TFile,
		force: boolean,
		quiet = false,
		parentToken?: TaskToken,
	): Promise<FillStatus> {
		const token = parentToken
			? parentToken.createChild(force ? "force-fill" : "fill", file.path)
			: this.lifecycle.createTask(force ? "force-fill" : "fill", file.path);
		if (token.isCancelled()) {
			token.dispose();
			return "cancelled";
		}
		if (!this.lifecycle.tryAcquireFileLock(file, token)) {
			token.dispose();
			if (!quiet && this.lifecycle.isGenerationCurrent(token.generation)) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}
		try {
			if (this.settingsIssues.length > 0) {
				if (!quiet && this.lifecycle.isGenerationCurrent(token.generation)) {
					new Notice("配置有误，天气/AQI 写入已禁用。请先在设置页修复。");
				}
				return "failed";
			}

			const result = await fillNote(
				{
					app: this.app,
					settings: this.settings,
					cacheLocation: (name, location, version, cacheToken) =>
						this.cacheLocation(name, location, version, cacheToken ?? token),
					getSettingsVersion: () => this.getSettingsVersion(),
					token,
				},
				file,
				force,
			);

			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				if (quiet) {
					for (const notice of result.notices) {
						console.warn(`[Diary Weather] ${file.path}: ${notice}`);
					}
				} else {
					for (const notice of result.notices) {
						new Notice(notice);
					}
					if (result.updated.length > 0) {
						new Notice(`已写入：${result.updated.join("、")}`);
					} else if (
						result.status === "unchanged" &&
						result.notices.length === 0
					) {
						new Notice("天气与 AQI 已有内容，无需更新。");
					}
				}
			}

			return result.status;
		} catch (error) {
			if (isCancelledError(error) || token.isCancelled()) {
				return "cancelled";
			}
			if (this.lifecycle.isGenerationCurrent(token.generation)) {
				if (quiet) {
					console.error(
						`[Diary Weather] ${file.path}: ${toErrorMessage(error)}`,
					);
				} else {
					new Notice(`天气/AQI 填充失败：${toErrorMessage(error)}`);
				}
			}
			return "failed";
		} finally {
			this.lifecycle.releaseFileLock(file, token);
			token.dispose();
		}
	}

	/**
	 * 用户命令入口（fill-diary-folder）：先执行只读干跑规划并打开预览弹窗，
	 * 仅在用户显式确认当前选中计划后才开启进度弹窗并执行。
	 */
	async openBatchPreview(options?: {
		concurrency?: number;
		delayMs?: number;
		pageSize?: number;
		yieldChunk?: () => Promise<void>;
		chunkSize?: number;
	}): Promise<"previewed" | "empty" | "cancelled" | "aborted"> {
		if (!this.lifecycle.isLoaded()) {
			return "cancelled";
		}
		if (this.settingsIssues.length > 0) {
			new Notice("配置有误，批量补全已取消。请先在设置页修复。");
			return "aborted";
		}
		const issues = validateSettings(this.settings);
		if (issues.length > 0) {
			this.settingsIssues = issues;
			new Notice(
				`配置有误，批量补全已取消：${issues
					.map((issue) => `${issue.field}：${issue.message}`)
					.join("；")}`,
			);
			return "aborted";
		}
		const folder = this.getDiaryFolderPath();
		if (!folder) {
			new Notice("请先在插件设置中填写日记文件夹。");
			return "aborted";
		}
		if (this.batchRunning || this.batchPreviewOpen) {
			new Notice("批量补全或预览正在进行中，请稍候。");
			return "aborted";
		}

		const planToken = this.lifecycle.createTask("batch-plan", folder);
		if (planToken.isCancelled()) {
			planToken.dispose();
			return "cancelled";
		}
		this.batchPreviewOpen = true;

		let planRes;
		try {
			planRes = await planBatchFill({
				app: this.app,
				settings: this.settings,
				getSettingsVersion: () => this.getSettingsVersion(),
				generation: planToken.generation,
				token: planToken,
				isFileBusy: (file) => this.lifecycle.hasFileLock(file),
				yieldChunk: options?.yieldChunk,
				chunkSize: options?.chunkSize,
			});
		} finally {
			planToken.dispose();
		}

		if (
			planRes.status === "cancelled" ||
			!this.lifecycle.isGenerationCurrent(planToken.generation)
		) {
			this.batchPreviewOpen = false;
			return "cancelled";
		}
		if (planRes.status === "aborted") {
			this.batchPreviewOpen = false;
			new Notice(`批量预览已中止：${planRes.reason}`);
			return "aborted";
		}
		const plan = planRes.plan;
		if (plan.rows.length === 0) {
			this.batchPreviewOpen = false;
			new Notice("日记文件夹里没有需要补全的笔记。");
			return "empty";
		}

		const previewToken = this.lifecycle.createTask("batch-preview", folder);
		if (
			previewToken.isCancelled() ||
			!this.lifecycle.isGenerationCurrent(plan.generation)
		) {
			this.batchPreviewOpen = false;
			previewToken.dispose();
			return "cancelled";
		}
		this.previewGenerations.set(plan, previewToken.generation);

		const modal = new BatchPreviewModal(this.app, {
			plan,
			token: previewToken,
			pageSize: options?.pageSize,
			onConfirm: (selectedRowIds) => {
				if (
					previewToken.isCancelled() ||
					!this.lifecycle.isGenerationCurrent(previewToken.generation)
				) {
					return;
				}
				return this.executeBatchPlan(plan, selectedRowIds, {
					previewToken,
					previewGeneration: previewToken.generation,
					concurrency: options?.concurrency,
					delayMs: options?.delayMs,
				}).then(() => undefined);
			},
			onCancel: () => {
				previewToken.cancel("user-cancelled");
			},
			onClose: () => {
				this.openModals.delete(modal);
				this.batchPreviewOpen = false;
				previewToken.dispose();
			},
		});
		this.trackModal(modal);
		modal.open();
		return "previewed";
	}

	/**
	 * 执行已确认的批量预览计划：绑定实时进度/取消弹窗，对每篇选中笔记逐一复验。
	 * 阻止重复确认、重放旧计划、已取消会话或跨世代复活。
	 */
	async executeBatchPlan(
		plan: BatchPlan,
		selectedRowIds: readonly number[],
		options: {
			previewToken?: TaskToken;
			previewGeneration?: number;
			concurrency?: number;
			delayMs?: number;
			showProgressModal?: boolean;
		} = {},
	): Promise<BatchResult> {
		const recordedGen =
			this.previewGenerations.get(plan) ?? options.previewGeneration;
		if (
			!this.lifecycle.isLoaded() ||
			(recordedGen !== undefined &&
				!this.lifecycle.isGenerationCurrent(recordedGen)) ||
			!this.lifecycle.isGenerationCurrent(plan.generation) ||
			options.previewToken?.isCancelled()
		) {
			return emptyBatchResult("cancelled");
		}
		if (this.consumedBatchPlans.has(plan)) {
			return emptyBatchResult("aborted");
		}
		if (this.batchRunning) {
			new Notice("批量补全正在进行中，请稍候。");
			return emptyBatchResult("aborted");
		}

		const selectedSet = new Set<number>(selectedRowIds);
		const selectedRows = plan.rows.filter(
			(row) => row.eligible && selectedSet.has(row.rowId),
		);
		if (selectedRows.length === 0) {
			this.consumedBatchPlans.add(plan);
			return emptyBatchResult("completed", 0, 0);
		}

		const batchToken = this.lifecycle.createTask(
			"batch",
			plan.config.diaryFolder,
		);
		if (batchToken.isCancelled()) {
			batchToken.dispose();
			return emptyBatchResult(
				"cancelled",
				selectedRows.length,
				selectedRows.length,
			);
		}

		this.consumedBatchPlans.add(plan);
		this.batchRunning = true;

		const showModal = options.showProgressModal !== false;
		let progressModal: BatchProgressModal | null = null;
		if (showModal) {
			progressModal = new BatchProgressModal(this.app, {
				total: selectedRows.length,
				token: batchToken,
				onClose: () => {
					if (progressModal) {
						this.openModals.delete(progressModal);
					}
				},
			});
			this.trackModal(progressModal);
			progressModal.open();
		}

		let result: BatchResult;
		try {
			result = await runBatchPlan(
				{
					app: this.app,
					lifecycle: this.lifecycle,
					getSettings: () => this.settings,
					getSettingsVersion: () => this.getSettingsVersion(),
					cacheLocation: (name, location, version, cacheToken) =>
						this.cacheLocation(
							name,
							location,
							version,
							cacheToken ?? batchToken,
						),
				},
				{
					plan,
					selectedRows,
					batchToken,
					concurrency: options.concurrency,
					delayMs: options.delayMs ?? DEFAULT_BATCH_DELAY_MS,
					onProgress: (snapshot) => {
						if (
							progressModal &&
							this.lifecycle.isGenerationCurrent(batchToken.generation)
						) {
							progressModal.updateProgress(snapshot);
						}
					},
				},
			);
		} finally {
			this.batchRunning = false;
			batchToken.dispose();
		}

		if (this.lifecycle.isGenerationCurrent(batchToken.generation)) {
			this.notifyBatchSummary(result);
		}
		return result;
	}

	/**
	 * 显式编程接口（保留供兼容及非 UI 自动化测试）：
	 * 仍执行完整干跑规划与逐篇复验，但不通过 UI 绕过预览确认要求。
	 */
	async runBatch(
		parentToken?: TaskToken,
		options?: { concurrency?: number; delayMs?: number },
	): Promise<BatchResult> {
		if (!this.lifecycle.isLoaded()) {
			return emptyBatchResult("cancelled");
		}
		if (this.settingsIssues.length > 0) {
			new Notice("配置有误，批量补全已取消。请先在设置页修复。");
			return emptyBatchResult("aborted");
		}
		const issues = validateSettings(this.settings);
		if (issues.length > 0) {
			this.settingsIssues = issues;
			new Notice(
				`配置有误，批量补全已取消：${issues
					.map((issue) => `${issue.field}：${issue.message}`)
					.join("；")}`,
			);
			return emptyBatchResult("aborted");
		}

		const folder = this.getDiaryFolderPath();
		if (!folder) {
			new Notice("请先在插件设置中填写日记文件夹。");
			return emptyBatchResult("aborted");
		}
		if (this.batchRunning) {
			new Notice("批量补全正在进行中，请稍候。");
			return emptyBatchResult("aborted");
		}

		const batchToken = parentToken
			? parentToken.createChild("batch", folder)
			: this.lifecycle.createTask("batch", folder);
		if (batchToken.isCancelled()) {
			batchToken.dispose();
			return emptyBatchResult("cancelled");
		}

		const planRes = await planBatchFill({
			app: this.app,
			settings: this.settings,
			getSettingsVersion: () => this.getSettingsVersion(),
			generation: batchToken.generation,
			token: batchToken,
			isFileBusy: (file) => this.lifecycle.hasFileLock(file),
		});
		if (
			planRes.status === "cancelled" ||
			batchToken.isCancelled() ||
			!this.lifecycle.isGenerationCurrent(batchToken.generation)
		) {
			batchToken.dispose();
			return emptyBatchResult("cancelled");
		}
		if (planRes.status === "aborted") {
			batchToken.dispose();
			new Notice(`批量补全已取消：${planRes.reason}`);
			return emptyBatchResult("aborted");
		}

		const eligibleRows = planRes.plan.rows.filter((row) => row.eligible);
		if (eligibleRows.length === 0) {
			batchToken.dispose();
			new Notice("日记文件夹里没有需要补全的笔记。");
			return emptyBatchResult("completed");
		}

		this.batchRunning = true;
		const progress = new Notice(`正在补全：0/${eligibleRows.length}…`, 0);
		let result: BatchResult;
		try {
			result = await runBatchPlan(
				{
					app: this.app,
					lifecycle: this.lifecycle,
					getSettings: () => this.settings,
					getSettingsVersion: () => this.getSettingsVersion(),
					cacheLocation: (name, location, version, cacheToken) =>
						this.cacheLocation(
							name,
							location,
							version,
							cacheToken ?? batchToken,
						),
				},
				{
					plan: planRes.plan,
					selectedRows: eligibleRows,
					batchToken,
					concurrency: options?.concurrency,
					delayMs: options?.delayMs ?? DEFAULT_BATCH_DELAY_MS,
					onProgress: (snapshot) => {
						if (snapshot.currentPath && snapshot.status === "running") {
							const activeIndex = Math.min(
								snapshot.total,
								snapshot.processed + 1,
							);
							progress.setMessage(
								`正在补全：${activeIndex}/${snapshot.total}…`,
							);
						}
					},
				},
			);
		} finally {
			this.batchRunning = false;
			progress.hide();
			batchToken.dispose();
		}

		if (this.lifecycle.isGenerationCurrent(batchToken.generation)) {
			this.notifyBatchSummary(result);
		}
		return result;
	}

	private notifyBatchSummary(result: BatchResult): void {
		const summary = `成功 ${result.success} 篇，部分 ${result.partial} 篇，失败 ${result.failed} 篇，冲突 ${result.conflict} 篇，跳过 ${result.skipped} 篇，取消 ${result.cancelled} 篇，无需更新 ${result.unchanged} 篇，未开始 ${result.notStarted} 篇（实际提交 ${result.committedFiles} 篇 / ${result.committedFields} 字段）。`;
		if (result.status === "cancelled") {
			new Notice(`批量补全已取消：${summary}`, 8000);
		} else {
			new Notice(`批量补全完成：${summary}`, 8000);
		}
	}

	private getDiaryFolderPath(): string | null {
		return normalizeDiaryFolderPath(this.settings.diaryFolder);
	}

	private async loadSettings(): Promise<void> {
		const data: unknown = await this.loadData();
		const shapeIssues: SettingsValidationIssue[] = [];
		this.settingsIssues = [];
		this.cityCacheMigrationConflicts = [];
		this.pendingMigrationConflicts = [];
		this.pendingRetryPatch = {};
		this.pendingRollbackCount = 0;
		if (data !== null && !isPlainObject(data)) {
			shapeIssues.push({
				field: "settings",
				message: "设置数据必须是对象",
			});
		}
		this.settings = mergeSettingsData(data);
		this.lastCommittedSettings = copySettings(this.settings);

		// 配置无效时保持 data.json 原样，等待用户在会话内修复后再迁移。
		// 全新安装（没有 data.json）不额外写盘，首次保存时再写入版本。
		if (
			data !== null &&
			isPlainObject(data) &&
			validateSettings(this.settings).length === 0
		) {
			await this.migrateLoadedSettings();
		}
		this.settingsIssues = [
			...shapeIssues,
			...this.settingsIssues,
			...validateSettings(this.settings),
		];
		this.settingsVersion = 1;
	}

	/**
	 * 在加载时一次性提交城市缓存与 settingsSchemaVersion 迁移。
	 * 两类迁移共享同一快照、同一次 saveData；失败时磁盘保持原样，
	 * 不发布任何“已迁移”的冲突或版本事实。
	 */
	private async migrateLoadedSettings(): Promise<void> {
		const { next, cityPlan, settingsPlan } = this.migratedBase(
			this.settings,
		);
		const migrationApplied = cityPlan?.applied === true;
		if (!migrationApplied && !settingsPlan.changed) {
			return;
		}
		try {
			await this.saveData(copySettings(next));
		} catch (error) {
			const migrationIssue = describeSettingsMigrationIssue(settingsPlan);
			this.pendingMigrationConflicts = [
				...(cityPlan?.conflicts ?? []),
			];
			this.settingsIssues.push({
				field: cityPlan !== null ? "cityCache" : "settingsSchema",
				message: `设置迁移失败，已保留原数据：${toErrorMessage(error)}${
					migrationIssue ? `；${migrationIssue}` : ""
				}`,
			});
			return;
		}
		this.settings = next;
		this.lastCommittedSettings = copySettings(next);
		this.publishMigrationConflicts(cityPlan?.conflicts ?? []);
	}

	/** 在当前基线上应用尚未完成的配置迁移；只返回新对象，不修改入参。 */
	private migratedBase(base: PluginSettings): {
		next: PluginSettings;
		cityPlan: CityCacheMigrationPlan | null;
		settingsPlan: ReturnType<typeof planSettingsMigration>;
	} {
		let next = copySettings(base);
		let cityPlan: CityCacheMigrationPlan | null = null;
		if (!this.cityCacheMigrationSuppressed) {
			const plan = planCityMigration(next);
			if (plan.applied) {
				cityPlan = plan;
				next = { ...next, ...plan.next };
			} else if (plan.conflicts.length > 0) {
				// 没有可迁移别名时仍保留冲突，供成功落盘后如实报告。
				cityPlan = plan;
			}
		}
		const settingsPlan = planSettingsMigration(next);
		if (settingsPlan.changed) {
			next = settingsPlan.next;
		}
		return { next, cityPlan, settingsPlan };
	}

	private migrationNeeded(base: PluginSettings): boolean {
		if (
			!this.cityCacheMigrationSuppressed &&
			planCityMigration(base).applied
		) {
			return true;
		}
		return planSettingsMigration(base).changed;
	}

	getCityCacheMigrationConflicts(): string[] {
		return [...this.cityCacheMigrationConflicts];
	}

	/**
	 * 恢复迁移前快照；仅用于城市缓存字段，不触碰笔记。
	 * 回滚是同步预留世代的屏障条目，按调用顺序排在已入队写入之后，
	 * 因此旧快照不可能在回滚落盘之后再把迁移结果写回磁盘。
	 *
	 * 回滚屏障本身只拥有 `CITY_SYSTEM_KEYS`；若调用时 live 中已存在合法的非缓存草稿，
	 * 先作为独立的 `explicit-settings` 显式意图登记并在屏障前提交，
	 * 不在屏障内隐式携带非缓存补丁，也不因无关的非法草稿阻断缓存回滚。
	 */
	async rollbackCityCacheMigration(): Promise<boolean> {
		const patchBaseline = projectUserPatchBaseline(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		const rawPatch = computeSettingsPatch(this.settings, patchBaseline);
		const validPatch = filterValidUserPatch(patchBaseline, rawPatch);
		const fullBaseline = projectPendingIntents(
			this.lastCommittedSettings,
			this.pendingIntents,
		);

		let preIntent: PendingSettingsIntent | null = null;
		const preEpoch = this.barrierEpochIssued;
		let preLiveAtCall: PluginSettings | null = null;
		if (
			Object.keys(validPatch).length > 0 &&
			(this.pendingRollbackCount > 0 ||
				rollbackCityCache(fullBaseline) !== null)
		) {
			const preSeq = this.reserveSettingsSeq();
			preIntent = {
				seq: preSeq,
				kind: "explicit-settings",
				patch: validPatch,
			};
			this.pendingIntents.push(preIntent);
			preLiveAtCall = copySettings(this.settings);
		}

		// 屏障在入队前同步推进“已发出”世代；失败不回退、不复用。
		this.barrierEpochIssued += 1;
		const epochAtCall = this.barrierEpochIssued;
		this.pendingRollbackCount += 1;

		let preFailed = false;
		if (preIntent && preLiveAtCall) {
			const capturedIntent = preIntent;
			const capturedLive = preLiveAtCall;
			void this.enqueueSettingsWrite(async () => {
				if (rollbackCityCache(this.lastCommittedSettings) === null) {
					return true;
				}
				try {
					return await this.runExplicitSettings({
						seq: capturedIntent.seq,
						epochAtCall: preEpoch,
						patch: capturedIntent.patch ?? {},
						liveAtCall: capturedLive,
					});
				} catch {
					preFailed = true;
					return false;
				} finally {
					this.removeIntent(capturedIntent);
				}
			}).catch(() => {
				preFailed = true;
				this.removeIntent(capturedIntent);
			});
		}

		return this.enqueueSettingsWrite(async () => {
			try {
				if (preFailed) {
					return false;
				}
				const base = copySettings(this.lastCommittedSettings);
				const restored = rollbackCityCache(base);
				if (!restored) {
					return false;
				}
				try {
					await this.saveData(copySettings(restored));
				} catch {
					this.recoverCacheSystemKeys(restored, base);
					return false;
				}
				this.lastCommittedSettings = copySettings(restored);
				if (epochAtCall > this.committedBarrierEpoch) {
					this.committedBarrierEpoch = epochAtCall;
				}
				this.publishRollback(restored, base);
				this.settingsVersion++;
				this.autoFillCoordinator?.invalidatePending("settings-changed");
				this.settingsIssues = validateSettings(this.settings);
				this.cityCacheMigrationSuppressed = true;
				return true;
			} finally {
				this.pendingRollbackCount -= 1;
			}
		});
	}

	/**
	 * 只把仍与权威基线（包含已排队条目效果）一致的城市字段发布到 live；
	 * 用户其它非缓存草稿保持不动。
	 */
	private publishRollback(
		next: PluginSettings,
		base: PluginSettings,
	): void {
		if (!this.cityCityFieldsEqual(this.settings, base)) {
			return;
		}
		this.settings.savedLocations = cloneSettingValue(next.savedLocations);
		this.settings.cityRecords = cloneSettingValue(next.cityRecords);
		this.settings.cityAliases = cloneSettingValue(next.cityAliases);
		this.settings.cityCacheVersion = next.cityCacheVersion;
		this.settings.cityCacheBackup =
			cloneCityCacheSnapshot(next.cityCacheBackup);
	}

	private cityCityFieldsEqual(left: PluginSettings, right: PluginSettings): boolean {
		return CITY_SYSTEM_KEYS.every((key) =>
			settingValueEqual(left[key], right[key]),
		);
	}

	private reserveSettingsSeq(): number {
		return this.nextSettingsSeq++;
	}

	private removeIntent(intent: PendingSettingsIntent): void {
		const index = this.pendingIntents.indexOf(intent);
		if (index >= 0) {
			this.pendingIntents.splice(index, 1);
		}
	}

	/** 迁移冲突只在 saveData 成功后发布，绝不提前呈现为既成事实。 */
	private publishMigrationConflicts(conflicts: string[]): void {
		this.cityCacheMigrationConflicts = uniqueStrings(
			this.cityCacheMigrationConflicts,
			conflicts,
		);
	}

	private recoverCacheSystemKeys(
		staged: PluginSettings,
		base: PluginSettings,
	): void {
		for (const key of CITY_SYSTEM_KEYS) {
			if (settingValueEqual(this.settings[key], staged[key])) {
				(this.settings as unknown as Record<string, unknown>)[key] =
					cloneSettingValue(base[key]);
			}
		}
	}

	/**
	 * 失败恢复：只回退该事务拥有的系统键中仍等于暂存值的项，
	 * 绝不 Object.assign 整份旧设置，也不回退用户自己的草稿键。
	 */
	private recoverSystemKeys(staged: PluginSettings, base: PluginSettings): void {
		for (const key of SETTINGS_SYSTEM_KEYS) {
			if (settingValueEqual(this.settings[key], staged[key])) {
				(this.settings as unknown as Record<string, unknown>)[key] =
					cloneSettingValue(base[key]);
			}
		}
	}

	private hasNewerPendingPatchOwner(key: string, seq: number): boolean {
		return this.pendingIntents.some(
			(intent) =>
				intent.seq > seq &&
				intent.patch !== undefined &&
				hasOwn(intent.patch, key),
		);
	}

	/**
	 * 4.7.4(e) 失败恢复：
	 * - owned 系统键若仍等于暂存值，回退为执行前基线值；
	 * - 若已有更新的排队显式意图拥有同一用户键，则不覆盖其草稿或重试值；
	 * - owned 用户补丁键若仍等于暂存值（失败窗口内无更新的 live 编辑），回退为执行前基线值
	 *   并在 `pendingRetryPatch` 保留显式待重试意图；
	 * - 若失败窗口内用户已在 live 写入更新的值，保留 live 更新值并清除该键旧重试值。
	 */
	private recoverOwnedKeys(
		seq: number,
		stagedSystem: PluginSettings,
		stagedPatch: PluginSettings,
		base: PluginSettings,
		patchKeys: readonly string[],
	): void {
		this.recoverSystemKeys(stagedSystem, base);
		for (const key of patchKeys) {
			if (this.hasNewerPendingPatchOwner(key, seq)) {
				continue;
			}
			const typed = key as keyof PluginSettings;
			if (settingValueEqual(this.settings[typed], stagedPatch[typed])) {
				(this.settings as unknown as Record<string, unknown>)[key] =
					cloneSettingValue(base[typed]);
				this.pendingRetryPatch[key] = cloneSettingValue(stagedPatch[typed]);
			} else {
				delete this.pendingRetryPatch[key];
			}
		}
	}

	/**
	 * 合成包含待重试意图的用户设置视图；当 `stageIntoLive` 为真（校验已通过，
	 * 即将入队执行显式重试）时，同步把未被更新草稿覆盖的重试值暂存进 `this.settings`，
	 * 使并发操作把其视为当前已暂存意图而非“用户回退到基线”。
	 */
	private resolveEffectiveLiveSettings(
		patchBaseline: PluginSettings,
		stageIntoLive: boolean,
	): PluginSettings {
		const effectiveLive = copySettings(this.settings);
		for (const key of USER_PATCH_KEYS) {
			if (!hasOwn(this.pendingRetryPatch, key)) {
				continue;
			}
			if (!settingValueEqual(this.settings[key], patchBaseline[key])) {
				if (stageIntoLive) {
					delete this.pendingRetryPatch[key];
				}
				continue;
			}
			const stagedValue = cloneSettingValue(this.pendingRetryPatch[key]);
			(effectiveLive as unknown as Record<string, unknown>)[key] =
				stagedValue;
			if (stageIntoLive) {
				(this.settings as unknown as Record<string, unknown>)[key] =
					cloneSettingValue(stagedValue);
			}
		}
		return effectiveLive;
	}

	private clearCommittedRetryPatch(keys: readonly string[]): void {
		for (const key of keys) {
			delete this.pendingRetryPatch[key];
		}
	}

	private publishPatchKeys(
		patch: Record<string, unknown>,
		next: PluginSettings,
		liveAtCall: PluginSettings,
	): void {
		for (const key of Object.keys(patch)) {
			const typed = key as keyof PluginSettings;
			if (settingValueEqual(this.settings[typed], liveAtCall[typed])) {
				(this.settings as unknown as Record<string, unknown>)[key] =
					cloneSettingValue(next[typed]);
			}
		}
	}

	/**
	 * 设置页调用：先同步递增配置版本并校验，再登记不可变意图并排队。
	 * 失败时返回拒绝（磁盘错误）或 false（配置无效），绝不报成功。
	 */
	async saveSettings(): Promise<boolean> {
		// 版本必须同步递增：缓存命中的填充不经过设置队列，只能靠版本号失效。
		this.settingsVersion++;
		this.autoFillCoordinator?.invalidatePending("settings-changed");
		const patchBaseline = projectUserPatchBaseline(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		const previewLive = this.resolveEffectiveLiveSettings(
			patchBaseline,
			false,
		);
		this.settingsIssues = validateSettings(previewLive);
		if (this.settingsIssues.length > 0) {
			return false;
		}
		const effectiveLive = this.resolveEffectiveLiveSettings(
			patchBaseline,
			true,
		);

		const seq = this.reserveSettingsSeq();
		const fullBaseline = projectPendingIntents(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		const patch = computeSettingsPatch(effectiveLive, patchBaseline);
		let epochAtCall = this.barrierEpochIssued;
		if (this.migrationNeeded(fullBaseline)) {
			this.barrierEpochIssued += 1;
			epochAtCall = this.barrierEpochIssued;
		}
		const intent: PendingSettingsIntent = {
			seq,
			kind: "explicit-settings",
			patch,
		};
		this.pendingIntents.push(intent);
		const liveAtCall = copySettings(this.settings);
		try {
			return await this.enqueueSettingsWrite(() =>
				this.runExplicitSettings({
					seq,
					epochAtCall,
					patch,
					liveAtCall,
				}),
			);
		} finally {
			this.removeIntent(intent);
		}
	}

	async saveCityChoice(
		location: CityLocation,
		setAsDefault: boolean,
		alias = location.name,
	): Promise<boolean> {
		// 结构损坏时必须保持原版本（与既有语义一致），因此先做纯同步结构检查。
		if (
			!isPlainObject(this.settings.savedLocations) ||
			!isPlainObject(this.settings.cityRecords) ||
			!isPlainObject(this.settings.cityAliases)
		) {
			return false;
		}
		const trimmedAlias = alias.trim();
		if (!trimmedAlias) {
			return false;
		}
		this.settingsVersion++;
		this.autoFillCoordinator?.invalidatePending("settings-changed");
		// 同步入口冻结嵌套地点对象；调用方之后修改原对象不得改变 payload。
		const frozenLocation = cloneSettingValue(location);
		const change: CitySettingsChange = {
			name: trimmedAlias,
			location: frozenLocation,
			setAsDefault,
		};
		const patchBaseline = projectUserPatchBaseline(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		const previewLive = this.resolveEffectiveLiveSettings(
			patchBaseline,
			false,
		);
		const nextPreview = withCitySelection(previewLive, {
			alias: change.name,
			location: change.location,
			setAsDefault: change.setAsDefault,
		});
		if (validateSettings(nextPreview).length > 0) {
			return false;
		}
		const effectiveLive = this.resolveEffectiveLiveSettings(
			patchBaseline,
			true,
		);

		const seq = this.reserveSettingsSeq();
		const fullBaseline = projectPendingIntents(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		// 显式选择同样携带用户已在 live 中、尚未落盘的非缓存草稿；
		// 否则排队中的修复会在城市写入时被旧基线判为非法。
		const patch = computeSettingsPatch(effectiveLive, patchBaseline);
		let epochAtCall = this.barrierEpochIssued;
		if (this.migrationNeeded(fullBaseline)) {
			this.barrierEpochIssued += 1;
			epochAtCall = this.barrierEpochIssued;
		}
		const intent: PendingSettingsIntent = {
			seq,
			kind: "explicit-city",
			city: change,
			patch,
		};
		this.pendingIntents.push(intent);
		const liveAtCall = copySettings(this.settings);
		try {
			return await this.enqueueSettingsWrite(() =>
				this.runCityChoice({
					seq,
					epochAtCall,
					change,
					patch,
					liveAtCall,
				}),
			);
		} finally {
			this.removeIntent(intent);
		}
	}

	private async runExplicitSettings(entry: {
		seq: number;
		epochAtCall: number;
		patch: Record<string, unknown>;
		liveAtCall: PluginSettings;
	}): Promise<boolean> {
		const base = copySettings(this.lastCommittedSettings);
		const withPatch = applySettingsPatch(base, entry.patch);
		const { next, cityPlan, settingsPlan } = this.migratedBase(withPatch);
		assertValidSettings(next);
		try {
			await this.saveData(copySettings(next));
		} catch (error) {
			this.recoverOwnedKeys(
				entry.seq,
				next,
				next,
				base,
				Object.keys(entry.patch),
			);
			if (cityPlan) {
				this.pendingMigrationConflicts = uniqueStrings(
					this.pendingMigrationConflicts,
					cityPlan.conflicts,
				);
			}
			throw error;
		}
		this.lastCommittedSettings = copySettings(next);
		this.clearCommittedRetryPatch(Object.keys(entry.patch));
		if (entry.epochAtCall > this.committedBarrierEpoch) {
			this.committedBarrierEpoch = entry.epochAtCall;
		}
		this.publishExplicitSettings(
			entry.patch,
			next,
			entry.liveAtCall,
			cityPlan,
			settingsPlan.changed,
		);
		this.publishMigrationConflicts([
			...(cityPlan?.conflicts ?? []),
			...this.pendingMigrationConflicts,
		]);
		this.pendingMigrationConflicts = [];
		this.settingsIssues = validateSettings(this.settings);
		return true;
	}

	private publishExplicitSettings(
		patch: Record<string, unknown>,
		next: PluginSettings,
		liveAtCall: PluginSettings,
		cityPlan: CityCacheMigrationPlan | null,
		schemaChanged: boolean,
	): void {
		this.publishPatchKeys(patch, next, liveAtCall);
		if (cityPlan?.applied) {
			mergeCityMigrationInto(this.settings, cityPlan.next);
		}
		if (
			schemaChanged &&
			settingValueEqual(
				this.settings.settingsSchemaVersion,
				liveAtCall.settingsSchemaVersion,
			)
		) {
			this.settings.settingsSchemaVersion = next.settingsSchemaVersion;
		}
	}

	private async runCityChoice(entry: {
		seq: number;
		epochAtCall: number;
		change: CitySettingsChange;
		patch: Record<string, unknown>;
		liveAtCall: PluginSettings;
	}): Promise<boolean> {
		const base = copySettings(this.lastCommittedSettings);
		const withPatch = applySettingsPatch(base, entry.patch);
		const { next: migrated, cityPlan } = this.migratedBase(withPatch);
		const next = withCitySelection(migrated, {
			alias: entry.change.name,
			location: entry.change.location,
			setAsDefault: entry.change.setAsDefault,
		});
		assertValidSettings(next);
		try {
			await this.saveData(copySettings(next));
		} catch (error) {
			this.recoverOwnedKeys(
				entry.seq,
				next,
				withPatch,
				base,
				Object.keys(entry.patch),
			);
			if (cityPlan) {
				this.pendingMigrationConflicts = uniqueStrings(
					this.pendingMigrationConflicts,
					cityPlan.conflicts,
				);
			}
			throw error;
		}
		this.lastCommittedSettings = copySettings(next);
		const committedKeys = entry.change.setAsDefault
			? [...Object.keys(entry.patch), "defaultCity"]
			: Object.keys(entry.patch);
		this.clearCommittedRetryPatch(committedKeys);
		if (entry.epochAtCall > this.committedBarrierEpoch) {
			this.committedBarrierEpoch = entry.epochAtCall;
		}
		this.publishPatchKeys(entry.patch, next, entry.liveAtCall);
		this.publishCityChange(entry.change, next, base, entry.liveAtCall, cityPlan);
		this.publishMigrationConflicts([
			...(cityPlan?.conflicts ?? []),
			...this.pendingMigrationConflicts,
		]);
		this.pendingMigrationConflicts = [];
		this.settingsIssues = validateSettings(this.settings);
		this.settingsVersion++;
		return true;
	}

	/**
	 * 把一次城市选择的结果增量发布到 live：只写本次别名/记录/默认城市，
	 * 不覆盖用户在同一别名上的更新草稿，也不整份替换 live。
	 */
	private publishCityChange(
		change: CitySettingsChange,
		next: PluginSettings,
		base: PluginSettings,
		liveAtCall: PluginSettings,
		cityPlan: CityCacheMigrationPlan | null,
	): void {
		if (cityPlan?.applied) {
			mergeCityMigrationInto(this.settings, cityPlan.next);
		}
		const record = cityRecordFromLocation(change.name, change.location);
		const key = cityIdentityKey(record);
		const liveAlias = isPlainObject(this.settings.savedLocations)
			? cachedLocation(this.settings, change.name)
			: undefined;
		const callAlias = isPlainObject(liveAtCall.savedLocations)
			? cachedLocation(liveAtCall, change.name)
			: undefined;
		const baseAlias = isPlainObject(base.savedLocations)
			? cachedLocation(base, change.name)
			: undefined;
		if (
			settingValueEqual(liveAlias, callAlias) ||
			settingValueEqual(liveAlias, baseAlias)
		) {
			if (isPlainObject(this.settings.savedLocations)) {
				this.settings.savedLocations = {
					...this.settings.savedLocations,
					[change.name]: cityLocationFromRecord(record),
				};
			}
			if (isPlainObject(this.settings.cityRecords)) {
				const records = { ...this.settings.cityRecords };
				Object.defineProperty(records, key, {
					value: record,
					enumerable: true,
					configurable: true,
					writable: true,
				});
				this.settings.cityRecords = records;
			}
			if (isPlainObject(this.settings.cityAliases)) {
				const aliases = { ...this.settings.cityAliases };
				Object.defineProperty(aliases, change.name, {
					value: key,
					enumerable: true,
					configurable: true,
					writable: true,
				});
				this.settings.cityAliases = aliases;
			}
			this.settings.cityCacheVersion = Math.max(
				this.settings.cityCacheVersion ?? 0,
				next.cityCacheVersion,
			);
		}
		if (
			change.setAsDefault &&
			(settingValueEqual(this.settings.defaultCity, liveAtCall.defaultCity) ||
				settingValueEqual(this.settings.defaultCity, base.defaultCity))
		) {
			this.settings.defaultCity = change.name;
		}
		if (
			settingValueEqual(
				this.settings.settingsSchemaVersion,
				liveAtCall.settingsSchemaVersion,
			)
		) {
			this.settings.settingsSchemaVersion = next.settingsSchemaVersion;
		}
	}

	private enqueueSettingsWrite<Result>(write: () => Promise<Result>): Promise<Result> {
		const result = this.settingsWrites.then(write);
		this.settingsWrites = result.then(() => undefined, () => undefined);
		return result;
	}

	/**
	 * 自动缓存写入：允许跳过的只有“已过期且无显式意图”的纯缓存工作。
	 * 显式设置/城市选择永远不会因世代旧而被丢弃。
	 */
	private cacheLocation(
		name: string,
		location: CityLocation,
		version: number,
		token?: TaskToken,
	): Promise<CityLocation | null> {
		if (token?.isCancelled() || !this.lifecycle.isLoaded()) {
			return Promise.resolve(null);
		}
		// 自动缓存同样在同步入口冻结传入地点，避免排队期间被调用方改写。
		const frozenLocation = cloneSettingValue(location);
		const baseline = projectPendingIntents(
			this.lastCommittedSettings,
			this.pendingIntents,
		);
		let epochAtCall = this.barrierEpochIssued;
		if (this.migrationNeeded(baseline)) {
			this.barrierEpochIssued += 1;
			epochAtCall = this.barrierEpochIssued;
		}
		const liveAtCall = copySettings(this.settings);
		const queued = this.enqueueSettingsWrite(async () => {
			// 纯过期自动缓存：任务取消、插件已卸载、版本失效或被后成功屏障取代时静默跳过。
			if (
				token?.isCancelled() ||
				!this.lifecycle.isLoaded() ||
				version !== this.settingsVersion ||
				epochAtCall < this.committedBarrierEpoch
			) {
				return null;
			}
			const existing =
				cachedLocation(this.settings, name) ??
				cachedLocation(this.lastCommittedSettings, name);
			if (existing) {
				return cloneSettingValue(existing);
			}

			const base = copySettings(this.lastCommittedSettings);
			const { next: migrated, cityPlan } = this.migratedBase(base);
			const next = withCitySelection(migrated, {
				alias: name,
				location: frozenLocation,
				setAsDefault: false,
			});
			assertValidSettings(next);
			try {
				await this.saveData(copySettings(next));
			} catch (error) {
				this.recoverSystemKeys(next, base);
				if (cityPlan) {
					this.pendingMigrationConflicts = uniqueStrings(
						this.pendingMigrationConflicts,
						cityPlan.conflicts,
					);
				}
				throw error;
			}
			this.lastCommittedSettings = copySettings(next);
			if (epochAtCall > this.committedBarrierEpoch) {
				this.committedBarrierEpoch = epochAtCall;
			}
			this.publishCityChange(
				{ name, location: frozenLocation, setAsDefault: false },
				next,
				base,
				liveAtCall,
				cityPlan,
			);
			this.publishMigrationConflicts([
				...(cityPlan?.conflicts ?? []),
				...this.pendingMigrationConflicts,
			]);
			this.pendingMigrationConflicts = [];
			return version === this.settingsVersion ? frozenLocation : null;
		});
		if (!token) {
			return queued;
		}
		if (token.isCancelled()) {
			return Promise.resolve(null);
		}
		return new Promise<CityLocation | null>((resolve, reject) => {
			let settled = false;
			const unsubscribe = token.onCancel(() => {
				if (settled) {
					return;
				}
				settled = true;
				resolve(null);
			});
			queued.then(
				(value) => {
					if (settled) {
						return;
					}
					settled = true;
					unsubscribe();
					resolve(value);
				},
				(error: unknown) => {
					if (settled) {
						return;
					}
					settled = true;
					unsubscribe();
					reject(error instanceof Error ? error : new Error(String(error)));
				},
			);
		});
	}
}
