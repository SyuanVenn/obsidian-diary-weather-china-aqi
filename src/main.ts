import { Notice, Plugin, TFile, normalizePath } from "obsidian";
import type { TAbstractFile } from "obsidian";
import {
	autoUpdateWeatherNote,
	fillNote,
	isFieldBlank,
	toErrorMessage,
} from "./core/noteProcessor";
import type { FillStatus } from "./core/noteProcessor";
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
import type { CityLocation } from "./types";

const BATCH_DELAY_MS = 500;
const AUTO_FILL_MIN_DELAY_MS = 500;
const AUTO_FILL_MAX_DELAY_MS = 5000;
const METADATA_WAIT_TIMEOUT_MS = 3000;
const METADATA_POLL_MS = 200;

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isPathInFolder(path: string, folder: string): boolean {
	if (folder === "/") {
		return true;
	}
	return path.startsWith(`${folder}/`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (
		typeof value !== "object" ||
		value === null ||
		Array.isArray(value)
	) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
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
	name: string;
	location: CityLocation;
	setAsDefault: boolean;
}

function copyMap<T>(value: Record<string, T>): Record<string, T> {
	return isPlainObject(value) ? { ...value } : value;
}

function copySettings(settings: PluginSettings): PluginSettings {
	return {
		...settings,
		savedLocations: copyMap(settings.savedLocations),
		cityRecords: copyMap(settings.cityRecords),
		cityAliases: copyMap(settings.cityAliases),
		cityCacheBackup: cloneCityCacheSnapshot(settings.cityCacheBackup),
	};
}

/** 只恢复城市缓存字段，保留回滚期间用户对其它设置的就地编辑。 */
function restoreCityCacheFields(target: PluginSettings, source: PluginSettings): void {
	target.savedLocations = source.savedLocations;
	target.cityRecords = source.cityRecords;
	target.cityAliases = source.cityAliases;
	target.cityCacheVersion = source.cityCacheVersion;
	target.cityCacheBackup = cloneCityCacheSnapshot(source.cityCacheBackup);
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

	/** 记录正在处理的文件对象，重命名不会释放文件锁。 */
	private readonly processing = new Set<TFile>();
	private settingsWrites: Promise<void> = Promise.resolve();
	private readonly pendingSettingsSnapshots = new Set<PluginSettings>();
	private readonly autoFillTimers = new Set<number>();
	private batchRunning = false;
	private settingsIssues: SettingsValidationIssue[] = [];
	private settingsVersion = 1;
	private cityCacheMigrationConflicts: string[] = [];
	/** 显式回滚后，本会话不再自动补跑旧缓存迁移，避免立刻抵消回滚。 */
	private cityCacheMigrationSuppressed = false;
	/**
	 * 排队中的回滚屏障。回滚在队列内执行，晚于它的快照必须等回滚落盘后再创建，
	 * 否则会用回滚前的设置覆盖磁盘。
	 */
	private pendingSettingsRollback: Promise<void> | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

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
			callback: () => void this.runBatch(),
		});

		// P4.2 最小可操作触发：只处理当前笔记、只评估一次、复用文件对象锁。
		// 不添加定时器、批量扫描或打开笔记触发。
		this.addCommand({
			id: "update-current-note-archived-weather",
			name: "更新当前笔记的归档天气来源",
			checkCallback: (checking: boolean) => this.handleArchiveCommand(checking),
		});

		this.registerEvent(
			this.app.vault.on("create", (file) => this.handleFileCreated(file)),
		);

		this.register(() => {
			for (const timer of this.autoFillTimers) {
				window.clearTimeout(timer);
			}
			this.autoFillTimers.clear();
		});

		if (this.settingsIssues.length > 0) {
			new Notice(
				"配置有误，天气/AQI 写入已禁用。请在插件设置中修复后重试。",
			);
		}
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
	): Promise<"updated" | "unchanged" | "skipped" | "failed" | "conflict" | "busy"> {
		if (this.processing.has(file)) {
			if (!quiet) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}
		if (this.settingsIssues.length > 0) {
			if (!quiet) {
				new Notice("配置有误，天气/AQI 写入已禁用。请先在设置页修复。");
			}
			return "failed";
		}

		this.processing.add(file);
		try {
			const result = await autoUpdateWeatherNote(
				{
					app: this.app,
					settings: this.settings,
					cacheLocation: (name, location, version) =>
						this.cacheLocation(name, location, version),
					getSettingsVersion: () => this.getSettingsVersion(),
				},
				file,
			);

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
			return result.status;
		} catch (error) {
			if (quiet) {
				console.error(
					`[Diary Weather] ${file.path}: ${toErrorMessage(error)}`,
				);
			} else {
				new Notice(`天气归档更新失败：${toErrorMessage(error)}`);
			}
			return "failed";
		} finally {
			this.processing.delete(file);
		}
	}

	private handleFileCreated(file: TAbstractFile): void {
		if (this.settingsIssues.length > 0) {
			return;
		}
		if (!this.settings.autoFillOnCreate) {
			return;
		}
		if (!(file instanceof TFile) || file.extension !== "md") {
			return;
		}

		const folder = this.getDiaryFolderPath();
		if (!folder || !isPathInFolder(file.path, folder)) {
			return;
		}

		const delay = Math.min(
			AUTO_FILL_MAX_DELAY_MS,
			Math.max(AUTO_FILL_MIN_DELAY_MS, this.settings.autoFillDelayMs),
		);

		const timer = window.setTimeout(() => {
			this.autoFillTimers.delete(timer);
			void this.autoFillCreatedFile(file);
		}, delay);
		this.autoFillTimers.add(timer);
	}

	private async autoFillCreatedFile(file: TFile): Promise<void> {
		// 延迟期间设置可能被改动，触发时再确认一次。
		if (this.settingsIssues.length > 0 || !this.settings.autoFillOnCreate) {
			return;
		}
		const folder = this.getDiaryFolderPath();
		if (!folder || !isPathInFolder(file.path, folder)) {
			return;
		}
		if (!(this.app.vault.getAbstractFileByPath(file.path) instanceof TFile)) {
			return;
		}
		// 新文件的元数据可能还没进缓存，贸然填充会读不到笔记里的地点。
		if (!(await this.waitForMetadataCache(file))) {
			console.warn(
				`[Diary Weather] ${file.path}: 元数据缓存未就绪，跳过自动填充`,
			);
			return;
		}

		await this.runFill(file, false);
	}

	private async waitForMetadataCache(file: TFile): Promise<boolean> {
		const deadline = Date.now() + METADATA_WAIT_TIMEOUT_MS;
		while (Date.now() < deadline) {
			if (this.app.metadataCache.getFileCache(file)) {
				return true;
			}
			await sleep(METADATA_POLL_MS);
		}
		return this.app.metadataCache.getFileCache(file) !== null;
	}

	private async runFill(
		file: TFile,
		force: boolean,
		quiet = false,
	): Promise<FillStatus> {
		if (this.processing.has(file)) {
			if (!quiet) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}
		if (this.settingsIssues.length > 0) {
			if (!quiet) {
				new Notice("配置有误，天气/AQI 写入已禁用。请先在设置页修复。");
			}
			return "failed";
		}

		this.processing.add(file);
		try {
			const result = await fillNote(
				{
					app: this.app,
					settings: this.settings,
					cacheLocation: (name, location, version) => this.cacheLocation(name, location, version),
					getSettingsVersion: () => this.getSettingsVersion(),
				},
				file,
				force,
			);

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

			return result.status;
		} catch (error) {
			if (quiet) {
				console.error(
					`[Diary Weather] ${file.path}: ${toErrorMessage(error)}`,
				);
			} else {
				new Notice(`天气/AQI 填充失败：${toErrorMessage(error)}`);
			}
			return "failed";
		} finally {
			this.processing.delete(file);
		}
	}

	private async runBatch(): Promise<void> {
		if (this.settingsIssues.length > 0) {
			new Notice("配置有误，批量补全已取消。请先在设置页修复。");
			return;
		}
		const issues = validateSettings(this.settings);
		if (issues.length > 0) {
			this.settingsIssues = issues;
			new Notice(
				`配置有误，批量补全已取消：${issues
					.map((issue) => `${issue.field}：${issue.message}`)
					.join("；")}`,
			);
			return;
		}

		const folder = this.getDiaryFolderPath();
		if (!folder) {
			new Notice("请先在插件设置中填写日记文件夹。");
			return;
		}
		if (this.batchRunning) {
			new Notice("批量补全正在进行中，请稍候。");
			return;
		}

		const files = this.collectBatchFiles(folder);
		if (files.length === 0) {
			new Notice("日记文件夹里没有需要补全的笔记。");
			return;
		}

		this.batchRunning = true;
		const progress = new Notice(`正在补全：0/${files.length}…`, 0);
		let success = 0;
		let partial = 0;
		let failed = 0;
		let conflict = 0;
		let skipped = 0;
		let unchanged = 0;
		let cancelled = 0;

		try {
			for (let i = 0; i < files.length; i++) {
				const file = files[i];
				progress.setMessage(`正在补全：${i + 1}/${files.length}…`);

				const status = await this.runFill(file, false, true);
				if (status === "success") {
					success++;
				} else if (status === "partial") {
					partial++;
				} else if (status === "failed") {
					failed++;
				} else if (status === "conflict") {
					conflict++;
				} else if (status === "busy") {
					skipped++;
				} else if (status === "unchanged") {
					unchanged++;
				} else if (status === "cancelled") {
					cancelled++;
				} else if (status === "skipped") {
					skipped++;
				}

				if (i < files.length - 1) {
					await sleep(BATCH_DELAY_MS);
				}
			}
		} finally {
			this.batchRunning = false;
			progress.hide();
		}

		new Notice(
			`批量补全完成：成功 ${success} 篇，部分 ${partial} 篇，失败 ${failed} 篇，冲突 ${conflict} 篇，跳过 ${skipped} 篇，取消 ${cancelled} 篇，无需更新 ${unchanged} 篇。`,
			8000,
		);
	}

	private collectBatchFiles(folder: string): TFile[] {
		const { dateFormat, weatherKey, aqiKey } = this.settings;
		const files: TFile[] = [];

		for (const file of this.app.vault.getMarkdownFiles()) {
			if (!isPathInFolder(file.path, folder)) {
				continue;
			}
			if (!window.moment(file.basename, dateFormat, true).isValid()) {
				continue;
			}

			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const weatherBlank = isFieldBlank(frontmatter?.[weatherKey]);
			const aqiBlank = isFieldBlank(frontmatter?.[aqiKey]);
			if (!weatherBlank && !aqiBlank) {
				continue;
			}

			files.push(file);
		}

		files.sort((a, b) => a.path.localeCompare(b.path));
		return files;
	}

	private getDiaryFolderPath(): string | null {
		const raw = this.settings.diaryFolder.trim();
		if (!raw) {
			return null;
		}

		const normalized = normalizePath(raw);
		if (normalized === "/") {
			return "/";
		}
		return normalized.replace(/^\/+/, "").replace(/\/+$/, "");
	}

	private async loadSettings(): Promise<void> {
		const data = await this.loadData();
		this.settingsIssues = [];
		if (data !== null && !isPlainObject(data)) {
			this.settingsIssues.push({
				field: "settings",
				message: "设置数据必须是对象",
			});
		}
		this.settings = mergeSettingsData(data);
		await this.migrateCityCache();
		this.settingsIssues.push(...validateSettings(this.settings));
		this.settingsVersion = 1;
	}

	/**
	 * 一次性迁移旧 savedLocations 到 provider 身份记录 + 别名索引。
	 * 迁移前快照写入 cityCacheBackup；写入失败时保留原设置并报告错误。
	 * 只处理插件自身的城市缓存，不触碰任何笔记。
	 */
	private async migrateCityCache(): Promise<void> {
		// 其他配置无效时保持 data.json 原样，等待用户修复后再迁移。
		if (validateSettings(this.settings).length > 0) {
			return;
		}
		const plan = planCityMigration(this.settings);
		this.cityCacheMigrationConflicts = plan.conflicts;
		if (!plan.applied) {
			return;
		}

		const before = copySettings(this.settings);
		Object.assign(this.settings, plan.next);
		try {
			await this.saveData(copySettings(this.settings));
		} catch (error) {
			Object.assign(this.settings, before);
			this.settingsIssues.push({
				field: "cityCache",
				message: `城市缓存迁移失败，已保留原数据：${toErrorMessage(error)}`,
			});
			try {
				await this.saveData(copySettings(before));
			} catch {
				// 原数据仍在内存中；再次写入失败时保持旧状态，等待下次加载重试。
			}
		}
	}

	getCityCacheMigrationConflicts(): string[] {
		return [...this.cityCacheMigrationConflicts];
	}

	/**
	 * 恢复迁移前快照；仅用于城市缓存字段，不触碰笔记。
	 * 回滚本身也进入设置写入队列：它严格排在已入队快照之后执行，
	 * 从而保证旧快照不可能在回滚落盘之后再把迁移结果写回磁盘。
	 */
	async rollbackCityCacheMigration(): Promise<boolean> {
		const rollback = this.enqueueSettingsWrite(async () => {
			// 在队列内读取当前设置，已完成的迁移（包括排队期间落盘的迁移）都可回滚。
			const restored = rollbackCityCache(this.settings);
			if (!restored) {
				return false;
			}
			const issues = validateSettings(restored);
			if (issues.length > 0) {
				return false;
			}
			const before = copySettings(this.settings);
			Object.assign(this.settings, restored);
			try {
				await this.saveData(copySettings(this.settings));
			} catch {
				restoreCityCacheFields(this.settings, before);
				return false;
			}
			this.settingsVersion++;
			this.settingsIssues = issues;
			this.cityCacheMigrationSuppressed = true;
			return true;
		});

		// 回滚失败不是未捕获异常：同步保存调用只需等待它结束，再按当前状态快照。
		const barrier = rollback.then(
			() => undefined,
			() => undefined,
		);
		this.pendingSettingsRollback = barrier;
		void barrier.then(() => {
			if (this.pendingSettingsRollback === barrier) {
				this.pendingSettingsRollback = null;
			}
		});
		return rollback;
	}

	/**
	 * 计算待执行的旧缓存迁移，并返回应用后的设置副本。
	 * 入参可以是实时设置，也可以是即将落盘的队列快照；不修改入参。
	 */
	private prepareCityCacheMigration(source: PluginSettings): {
		settings: PluginSettings;
		plan: CityCacheMigrationPlan | null;
	} {
		if (this.cityCacheMigrationSuppressed) {
			return { settings: source, plan: null };
		}
		const plan = planCityMigration(source);
		if (!plan.applied) {
			return { settings: source, plan };
		}
		return { settings: { ...source, ...plan.next }, plan };
	}

	private recordMigrationConflicts(conflicts: string[]): void {
		for (const conflict of conflicts) {
			if (!this.cityCacheMigrationConflicts.includes(conflict)) {
				this.cityCacheMigrationConflicts.push(conflict);
			}
		}
	}

	/** 迁移成功后发布到实时设置与仍在排队的快照，避免后续写入回退版本。 */
	private publishCityMigration(
		plan: CityCacheMigrationPlan | null,
		targets: Iterable<PluginSettings> = [
			...this.pendingSettingsSnapshots,
			this.settings,
		],
	): void {
		if (!plan?.applied) {
			return;
		}
		for (const target of targets) {
			mergeCityMigrationInto(target, plan.next);
		}
	}

	/** 设置页调用：先递增配置版本，再校验；无效时不覆盖已有 data.json。 */
	async saveSettings(): Promise<boolean> {
		// 版本在调用时同步递增：排队回滚的落盘可能很慢，而缓存命中的填充不经过
		// 设置队列，只能靠版本号失效。等待屏障只推迟快照创建，不推迟失效。
		this.settingsVersion++;
		// 只在确实存在排队回滚时让步。普通保存必须保持同步递增版本并立即入队，
		// 否则同一同步轮内先发出的保存会被随后登记的回滚抢先，旧快照反而最后落盘。
		while (this.pendingSettingsRollback) {
			await this.pendingSettingsRollback;
		}
		this.settingsIssues = validateSettings(this.settings);
		if (this.settingsIssues.length > 0) {
			return false;
		}
		// 之前因其他配置无效而推迟的旧缓存迁移，在配置修复后的第一次保存补跑。
		const migration = this.prepareCityCacheMigration(this.settings);
		this.recordMigrationConflicts(migration.plan?.conflicts ?? []);
		await this.enqueueSettingsSnapshot(async (snapshot) => {
			await this.saveData(snapshot);
			this.publishCityMigration(migration.plan);
		}, migration.settings);
		return true;
	}

	async saveCityChoice(location: CityLocation, setAsDefault: boolean): Promise<boolean> {
		// 结构损坏时必须保持原版本（与既有语义一致），因此先做纯同步的结构检查。
		if (
			!isPlainObject(this.settings.savedLocations) ||
			!isPlainObject(this.settings.cityRecords) ||
			!isPlainObject(this.settings.cityAliases)
		) {
			return false;
		}
		// 版本在调用时同步递增：与 saveSettings 相同，等待回滚屏障只推迟快照创建，
		// 不得推迟在途填充对设置变化的感知。
		this.settingsVersion++;
		// 无待执行回滚时不得多让出一个 microtask。
		while (this.pendingSettingsRollback) {
			await this.pendingSettingsRollback;
		}
		const change = { name: location.name, location, setAsDefault };
		const next = withCitySelection(this.settings, {
			alias: change.name,
			location,
			setAsDefault,
		});
		if (validateSettings(next).length > 0) {
			return false;
		}

		await this.enqueueSettingsSnapshot(async (snapshot) => {
			await this.persistCity(snapshot, change);
			this.settingsIssues = validateSettings(this.settings);
			this.settingsVersion++;
		});
		return true;
	}

	private enqueueSettingsSnapshot(
		write: (snapshot: PluginSettings) => Promise<void>,
		source: PluginSettings = this.settings,
	): Promise<void> {
		const snapshot = copySettings(source);
		this.pendingSettingsSnapshots.add(snapshot);
		return this.enqueueSettingsWrite(() => {
			this.pendingSettingsSnapshots.delete(snapshot);
			return write(snapshot);
		});
	}

	private enqueueSettingsWrite<Result>(write: () => Promise<Result>): Promise<Result> {
		const result = this.settingsWrites.then(write);
		this.settingsWrites = result.then(() => undefined, () => undefined);
		return result;
	}

	/** 过期任务不会启动自动缓存写入，且不能用已提交缓存继续写笔记。 */
	private cacheLocation(
		name: string,
		location: CityLocation,
		version: number,
	): Promise<CityLocation | null> {
		return this.enqueueSettingsWrite(async () => {
			if (version !== this.settingsVersion) {
				return null;
			}
			const existing = cachedLocation(this.settings, name);
			if (existing) {
				return existing;
			}

			await this.persistCity(copySettings(this.settings), { name, location, setAsDefault: false });
			return version === this.settingsVersion ? location : null;
		});
	}

	private async persistCity(before: PluginSettings, change: CitySettingsChange): Promise<void> {
		// 选城市同样可能发生在配置修复后的同一会话：先补跑被推迟的迁移，
		// 否则会把版本直接置 1 而丢掉迁移快照。
		const migration = this.prepareCityCacheMigration(before);
		const snapshot = withCitySelection(migration.settings, {
			alias: change.name,
			location: change.location,
			setAsDefault: change.setAsDefault,
		});
		assertValidSettings(snapshot);
		await this.saveData(snapshot);

		this.recordMigrationConflicts(migration.plan?.conflicts ?? []);
		this.publishCityMigration(migration.plan);

		// 只发布落盘的字段。后续队列和实时草稿中显式变更的字段优先。
		const record = cityRecordFromLocation(change.name, change.location);
		const key = cityIdentityKey(record);
		const previousLocation = cachedLocation(before, change.name);
		let mergeLocation = true;
		let mergeDefault = change.setAsDefault;
		for (const settings of [...this.pendingSettingsSnapshots, this.settings]) {
			mergeLocation &&= isPlainObject(settings.savedLocations) &&
				cachedLocation(settings, change.name) === previousLocation;
			if (mergeLocation) {
				settings.savedLocations = {
					...settings.savedLocations,
					[change.name]: cityLocationFromRecord(record),
				};
				if (isPlainObject(settings.cityRecords)) {
					settings.cityRecords = { ...settings.cityRecords };
					Object.defineProperty(settings.cityRecords, key, {
						value: record,
						enumerable: true,
						configurable: true,
						writable: true,
					});
				}
				if (isPlainObject(settings.cityAliases)) {
					settings.cityAliases = { ...settings.cityAliases };
					Object.defineProperty(settings.cityAliases, change.name, {
						value: key,
						enumerable: true,
						configurable: true,
						writable: true,
					});
				}
				settings.cityCacheVersion = Math.max(
					settings.cityCacheVersion ?? 0,
					1,
				);
			}
			mergeDefault &&= settings.defaultCity === before.defaultCity;
			if (mergeDefault) {
				settings.defaultCity = change.name;
			}
		}
	}
}
