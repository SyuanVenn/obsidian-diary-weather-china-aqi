import { Notice, Plugin, TFile, normalizePath } from "obsidian";
import type { TAbstractFile } from "obsidian";
import { fillNote, isFieldBlank, toErrorMessage } from "./core/noteProcessor";
import type { FillStatus } from "./core/noteProcessor";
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
		if (key === "savedLocations") {
			const value = data[key];
			if (isPlainObject(value)) {
				const copy = Object.create(null) as Record<string, unknown>;
				for (const [name, entry] of Object.entries(value)) {
					copy[name] = entry;
				}
				result.savedLocations = copy as PluginSettings["savedLocations"];
			} else {
				result.savedLocations = value as PluginSettings["savedLocations"];
			}
		} else {
			(result as unknown as Record<string, unknown>)[key] = data[key];
		}
	}

	return result;
}

export default class DiaryWeatherPlugin extends Plugin {
	settings!: PluginSettings;

	/** 记录正在处理的文件对象，重命名不会释放文件锁。 */
	private readonly processing = new Set<TFile>();
	private settingsWrites: Promise<void> = Promise.resolve();
	private readonly autoFillTimers = new Set<number>();
	private batchRunning = false;
	private settingsIssues: SettingsValidationIssue[] = [];
	private settingsVersion = 1;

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
		this.settingsIssues.push(...validateSettings(this.settings));
		this.settingsVersion = 1;
	}

	/** 设置页调用：先递增配置版本，再校验；无效时不覆盖已有 data.json。 */
	async saveSettings(): Promise<boolean> {
		this.settingsVersion++;
		this.settingsIssues = validateSettings(this.settings);
		if (this.settingsIssues.length > 0) {
			return false;
		}
		const snapshot = { ...this.settings, savedLocations: { ...this.settings.savedLocations } };
		await this.enqueueSettingsWrite(() => this.saveData(snapshot));
		return true;
	}

	async saveCityChoice(location: CityLocation, setAsDefault: boolean): Promise<boolean> {
		const name = location.name;
		const savedLocations = { ...this.settings.savedLocations, [name]: location };
		const defaultCity = setAsDefault ? name : this.settings.defaultCity;
		const snapshot = { ...this.settings, savedLocations, defaultCity };
		if (validateSettings(snapshot).length > 0) {
			return false;
		}

		const version = ++this.settingsVersion;
		return this.enqueueSettingsWrite(async () => {
			if (version !== this.settingsVersion) {
				return false;
			}
			await this.saveData(snapshot);
			if (version !== this.settingsVersion) {
				return false;
			}
			this.settings.savedLocations = savedLocations;
			this.settings.defaultCity = defaultCity;
			this.settingsIssues = [];
			this.settingsVersion++;
			return true;
		});
	}

	private enqueueSettingsWrite<Result>(write: () => Promise<Result>): Promise<Result> {
		const result = this.settingsWrites.then(write);
		this.settingsWrites = result.then(() => undefined, () => undefined);
		return result;
	}

	/** 自动缓存只发布当前版本已持久化的地点，不递增配置版本。 */
	private cacheLocation(
		name: string,
		location: CityLocation,
		version: number,
	): Promise<CityLocation | null> {
		return this.enqueueSettingsWrite(async () => {
			if (version !== this.settingsVersion) {
				return null;
			}
			if (Object.prototype.hasOwnProperty.call(this.settings.savedLocations, name)) {
				return this.settings.savedLocations[name];
			}

			const savedLocations = { ...this.settings.savedLocations, [name]: location };
			const snapshot = { ...this.settings, savedLocations };
			assertValidSettings(snapshot);
			await this.saveData(snapshot);
			if (version !== this.settingsVersion) {
				return null;
			}
			this.settings.savedLocations = savedLocations;
			return location;
		});
	}
}
