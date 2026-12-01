import { Notice, Plugin, TFile, normalizePath } from "obsidian";
import type { TAbstractFile } from "obsidian";
import { fillNote, isFieldBlank, toErrorMessage } from "./core/noteProcessor";
import { DEFAULT_SETTINGS, DiaryWeatherSettingTab } from "./settings";
import type { PluginSettings } from "./settings";

const BATCH_DELAY_MS = 500;
const AUTO_FILL_MIN_DELAY_MS = 500;
const AUTO_FILL_MAX_DELAY_MS = 5000;
const METADATA_WAIT_TIMEOUT_MS = 3000;
const METADATA_POLL_MS = 200;

type FillOutcome = "updated" | "unchanged" | "failed" | "busy";

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isPathInFolder(path: string, folder: string): boolean {
	if (folder === "/") {
		return true;
	}
	return path.startsWith(`${folder}/`);
}

export default class DiaryWeatherPlugin extends Plugin {
	settings!: PluginSettings;

	/** 记录正在处理的文件路径，防止连点命令或自动触发重叠。 */
	private readonly processing = new Set<string>();
	private readonly autoFillTimers = new Set<number>();
	private batchRunning = false;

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
		if (!this.settings.autoFillOnCreate) {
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
	): Promise<FillOutcome> {
		if (this.processing.has(file.path)) {
			if (!quiet) {
				new Notice("该笔记正在处理中，请稍候。");
			}
			return "busy";
		}

		this.processing.add(file.path);
		try {
			const result = await fillNote(
				{
					app: this.app,
					settings: this.settings,
					saveSettings: () => this.saveSettings(),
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
				} else if (result.notices.length === 0) {
					new Notice("天气与 AQI 已有内容，无需更新。");
				}
			}

			return result.updated.length > 0 ? "updated" : "unchanged";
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
			this.processing.delete(file.path);
		}
	}

	private async runBatch(): Promise<void> {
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
		let updated = 0;
		let failed = 0;
		let skipped = 0;

		try {
			for (let i = 0; i < files.length; i++) {
				const file = files[i];
				progress.setMessage(`正在补全：${i + 1}/${files.length}…`);

				const outcome = await this.runFill(file, false, true);
				if (outcome === "updated") {
					updated++;
				} else if (outcome === "failed") {
					failed++;
				} else if (outcome === "busy") {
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

		const unchanged = files.length - updated - failed - skipped;
		new Notice(
			`批量补全完成：更新 ${updated} 篇，失败 ${failed} 篇，跳过 ${skipped} 篇，无需更新 ${unchanged} 篇。`,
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
		const data = (await this.loadData()) as Partial<PluginSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
		this.settings.savedLocations = Object.assign(
			{},
			data?.savedLocations ?? {},
		);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
