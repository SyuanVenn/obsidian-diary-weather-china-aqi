import { Notice, Plugin } from "obsidian";
import type { TFile } from "obsidian";
import { fillNote, toErrorMessage } from "./core/noteProcessor";
import { DEFAULT_SETTINGS, DiaryWeatherSettingTab } from "./settings";
import type { PluginSettings } from "./settings";

export default class DiaryWeatherPlugin extends Plugin {
	settings!: PluginSettings;

	/** 记录正在处理的文件路径，防止连点命令或自动触发重叠。 */
	private readonly processing = new Set<string>();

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

	private async runFill(file: TFile, force: boolean): Promise<void> {
		if (this.processing.has(file.path)) {
			new Notice("该笔记正在处理中，请稍候。");
			return;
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

			for (const notice of result.notices) {
				new Notice(notice);
			}

			if (result.updated.length > 0) {
				new Notice(`已写入：${result.updated.join("、")}`);
			} else if (result.notices.length === 0) {
				new Notice("天气与 AQI 已有内容，无需更新。");
			}
		} catch (error) {
			new Notice(`天气/AQI 填充失败：${toErrorMessage(error)}`);
		} finally {
			this.processing.delete(file.path);
		}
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
