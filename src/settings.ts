import { PluginSettingTab, Setting } from "obsidian";
import type { App } from "obsidian";
import type DiaryWeatherPlugin from "./main";
import type { CityLocation } from "./types";

export interface PluginSettings {
	/** 留空时仅允许手动命令，不启用自动填充与批量扫描。 */
	diaryFolder: string;
	dateFormat: string;
	defaultCity: string;
	savedLocations: Record<string, CityLocation>;
	dateKey: string;
	locationKey: string;
	weatherKey: string;
	aqiKey: string;
	weatherTemplate: string;
	aqiTemplate: string;
	autoFillOnCreate: boolean;
	autoFillDelayMs: number;
}

export const DEFAULT_SETTINGS: PluginSettings = {
	diaryFolder: "",
	dateFormat: "YYYY-MM-DD",
	defaultCity: "",
	savedLocations: {},
	dateKey: "日期",
	locationKey: "地点",
	weatherKey: "天气",
	aqiKey: "AQI",
	weatherTemplate: "{{condition}}（{{tmin}}~{{tmax}}℃）",
	aqiTemplate: "{{aqi}}（{{category}}）",
	autoFillOnCreate: false,
	autoFillDelayMs: 1500,
};

type TextSettingKey =
	| "diaryFolder"
	| "dateFormat"
	| "defaultCity"
	| "dateKey"
	| "locationKey"
	| "weatherKey"
	| "aqiKey"
	| "weatherTemplate"
	| "aqiTemplate";

export class DiaryWeatherSettingTab extends PluginSettingTab {
	private readonly plugin: DiaryWeatherPlugin;

	constructor(app: App, plugin: DiaryWeatherPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Diary Weather & China AQI" });

		this.addText(
			"日记文件夹",
			"批量补全与新建日记自动填充的目标文件夹，留空则仅允许手动命令。",
			"diaryFolder",
			"例如：20_Areas/日记",
		);
		this.addText(
			"文件名日期格式",
			"按 Moment.js 格式严格解析文件名中的日期。",
			"dateFormat",
			"YYYY-MM-DD",
		);
		this.addText(
			"默认城市",
			"笔记没有地点属性时使用；未收录的城市会在首次使用时自动查询并缓存。",
			"defaultCity",
			"例如：上海",
		);

		containerEl.createEl("h3", { text: "Frontmatter 属性名" });

		this.addText("日期", "优先读取该属性中的日期。", "dateKey", "日期");
		this.addText("地点", "笔记中的城市名。", "locationKey", "地点");
		this.addText("天气", "天气写入的属性名。", "weatherKey", "天气");
		this.addText("AQI", "AQI 写入的属性名。", "aqiKey", "AQI");

		containerEl.createEl("h3", { text: "输出模板" });

		this.addText(
			"天气模板",
			"支持 {{condition}}、{{tmin}}、{{tmax}}。",
			"weatherTemplate",
			"{{condition}}（{{tmin}}~{{tmax}}℃）",
		);
		this.addText(
			"AQI 模板",
			"支持 {{aqi}}、{{category}}、{{primary}}。",
			"aqiTemplate",
			"{{aqi}}（{{category}}）",
		);
	}

	private addText(
		name: string,
		desc: string,
		key: TextSettingKey,
		placeholder = "",
	): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(desc)
			.addText((text) => {
				text.setPlaceholder(placeholder)
					.setValue(this.plugin.settings[key])
					.onChange(async (value) => {
						this.plugin.settings[key] = value;
						await this.plugin.saveSettings();
					});
			});
	}
}
