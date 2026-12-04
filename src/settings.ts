import { PluginSettingTab, Setting, requireApiVersion } from "obsidian";
import type { App, SettingDefinitionItem, SettingGroupItem } from "obsidian";
import type DiaryWeatherPlugin from "./main";
import type { CityCacheSnapshot, CityLocation, CityRecord } from "./types";
import { removeCityAlias } from "./core/cityCache";
import { CitySearchModal } from "./ui/citySearchModal";
import { FolderSuggest } from "./ui/folderSuggest";

export interface PluginSettings {
	/** 留空时仅允许手动命令，不启用自动填充与批量扫描。 */
	diaryFolder: string;
	dateFormat: string;
	defaultCity: string;
	/** 旧版别名缓存镜像；保留以兼容旧数据与设置页读取。 */
	savedLocations: Record<string, CityLocation>;
	/** 规范化城市记录，键为 provider + providerId + 地区/国家 + 坐标。 */
	cityRecords: Record<string, CityRecord>;
	/** 别名（用户输入城市名）到城市记录键的独立映射。 */
	cityAliases: Record<string, string>;
	/** 0 表示旧格式待迁移，1 表示已规范化。 */
	cityCacheVersion: number;
	/** 一次性迁移前的快照；迁移成功或无需迁移时为 null。 */
	cityCacheBackup: CityCacheSnapshot | null;
	dateKey: string;
	locationKey: string;
	weatherKey: string;
	aqiKey: string;
	weatherTemplate: string;
	aqiTemplate: string;
	autoFillOnCreate: boolean;
	autoFillDelayMs: number;
	/** 是否在写入字段时维护来源命名空间；默认关闭，升级不改变现有笔记。 */
	provenanceEnabled: boolean;
	/** 来源命名空间属性名；须与四个字段名互异。 */
	provenanceKey: string;
	/** 天气达到归档资格后是否自动更新；默认关闭。 */
	autoUpdateWeatherArchive: boolean;
	/** AQI 自动归档更新；默认关闭，P4.2 不启用（归档可用性未验证）。 */
	autoUpdateAqiArchive: boolean;
	/** data.json 设置 schema 版本，与 cityCacheVersion 独立；0 表示待迁移。 */
	settingsSchemaVersion: number;
}

/** 当前设置 schema 版本。迁移只改配置，不扫描或重写笔记。 */
export const CURRENT_SETTINGS_SCHEMA = 1;

export const DEFAULT_SETTINGS: PluginSettings = {
	diaryFolder: "",
	dateFormat: "YYYY-MM-DD",
	defaultCity: "",
	savedLocations: {},
	cityRecords: {},
	cityAliases: {},
	cityCacheVersion: 0,
	cityCacheBackup: null,
	dateKey: "日期",
	locationKey: "地点",
	weatherKey: "天气",
	aqiKey: "AQI",
	weatherTemplate: "{{condition}}（{{tmin}}~{{tmax}}℃）",
	aqiTemplate: "{{aqi}}（{{category}}）",
	autoFillOnCreate: false,
	autoFillDelayMs: 1500,
	provenanceEnabled: false,
	provenanceKey: "diary_weather_meta",
	autoUpdateWeatherArchive: false,
	autoUpdateAqiArchive: false,
	settingsSchemaVersion: 0,
};

type TextSettingKey =
	| "dateFormat"
	| "dateKey"
	| "locationKey"
	| "weatherKey"
	| "aqiKey"
	| "weatherTemplate"
	| "aqiTemplate"
	| "provenanceKey";

export class DiaryWeatherSettingTab extends PluginSettingTab {
	private readonly plugin: DiaryWeatherPlugin;

	constructor(app: App, plugin: DiaryWeatherPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/** Obsidian 1.13+ uses these definitions for rendering and settings search. */
	getSettingDefinitions(): SettingDefinitionItem[] {
		const issues = this.plugin.getSettingsIssues();
		const definitions: SettingDefinitionItem[] = [];
		if (issues.length > 0) {
			definitions.push({
				name: "配置有误",
				searchable: false,
				render: (setting) => {
				setting.settingEl.addClass("diary-weather-settings-error");
				setting.setDesc("天气/AQI 写入已禁用");
				const list = setting.settingEl.createEl("ul");
				for (const issue of issues) {
					list.createEl("li", { text: issue.field + "：" + issue.message });
				}
				},
			});
		}
		definitions.push(
			{
				type: "group",
				heading: "日记与城市",
				items: [
					{
						name: "日记文件夹",
						desc: "批量补全与新建日记自动填充的目标文件夹，留空则仅允许手动命令。",
						render: (setting) => {
							setting.addText((text) => {
								text.setValue(asDisplayText(this.plugin.settings.diaryFolder))
									.onChange(async (value) => {
										this.plugin.settings.diaryFolder = value;
										await this.plugin.saveSettings();
									});
								new FolderSuggest(this.app, text.inputEl, (folder) => {
									this.plugin.settings.diaryFolder = folder.path;
									text.setValue(folder.path);
									void this.plugin.saveSettings();
								});
							});
						},
					},
					{
						name: "默认城市",
						desc: "笔记没有地点属性时使用；可按省/市/区县选择或搜索名称，未收录的地点会回退到联网查询。",
						render: (setting) => {
							setting.addText((text) => {
								text.setPlaceholder("例如：上海 / Shanghai")
									.setValue(asDisplayText(this.plugin.settings.defaultCity))
									.onChange(async (value) => {
										this.plugin.settings.defaultCity = value;
										await this.plugin.saveSettings();
									});
							}).addButton((button) => {
								button.setButtonText("选择城市").onClick(() => {
									new CitySearchModal(this.app, this.plugin, {
										setAsDefault: true,
										onChanged: () => this.refreshSettings(),
									}).open();
								});
							});
						},
					},
					{
						name: "文件名日期格式",
						desc: "按 Moment.js 格式严格解析文件名中的日期。",
						render: (setting) => this.renderTextField(setting, "dateFormat", "YYYY-MM-DD"),
					},
				],
			},
			{
				type: "group",
				heading: "Frontmatter 属性名",
				items: [
					{ name: "日期", desc: "优先读取该属性中的日期。", render: (setting) => this.renderTextField(setting, "dateKey", "日期") },
					{ name: "地点", desc: "笔记中的城市名。", render: (setting) => this.renderTextField(setting, "locationKey", "地点") },
					{ name: "天气", desc: "天气写入的属性名。", render: (setting) => this.renderTextField(setting, "weatherKey", "天气") },
					{ name: "AQI", desc: "AQI 写入的属性名。", render: (setting) => this.renderTextField(setting, "aqiKey", "AQI") },
				],
			},
			{
				type: "group",
				heading: "输出模板",
				items: [
					{ name: "天气模板", desc: "支持 {{condition}}、{{tmin}}、{{tmax}}。", render: (setting) => this.renderTextField(setting, "weatherTemplate", "{{condition}}（{{tmin}}~{{tmax}}℃）") },
					{ name: "AQI 模板", desc: "支持 {{aqi}}、{{category}}、{{primary}}。", render: (setting) => this.renderTextField(setting, "aqiTemplate", "{{aqi}}（{{category}}）") },
				],
			},
			{
				type: "group",
				heading: "来源记录（Provenance）",
				items: [
					{
						name: "记录字段来源",
						desc: "默认关闭。开启后，新写入或显式刷新的天气/AQI 会在指定属性中保存来源、日期、地点身份摘要与状态；关闭不会删除已有来源信息。",
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(this.plugin.settings.provenanceEnabled === true)
									.onChange(async (value) => {
										this.plugin.settings.provenanceEnabled = value;
										if (!value) {
											this.plugin.settings.autoUpdateWeatherArchive = false;
											this.plugin.settings.autoUpdateAqiArchive = false;
										}
										await this.plugin.saveSettings();
										this.refreshSettings();
									});
							});
						},
					},
					{
						name: "来源属性名",
						desc: "默认为 diary_weather_meta，可与字段属性名分开配置。",
						render: (setting) => this.renderTextField(setting, "provenanceKey", "diary_weather_meta"),
					},
					{
						name: "天气归档自动更新",
						desc: "默认关闭。开启后，仅更新确属插件、当前值/日期/地点/模板仍匹配的天气记录；需要先开启「记录字段来源」。",
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(this.plugin.settings.autoUpdateWeatherArchive === true)
									.onChange(async (value) => {
										this.plugin.settings.autoUpdateWeatherArchive = value;
										if (value) {
											this.plugin.settings.provenanceEnabled = true;
										}
										await this.plugin.saveSettings();
										this.refreshSettings();
									});
							});
						},
					},
					{
						name: "AQI 归档自动更新（当前版本不可用）",
						desc: "已禁用：AQI 归档数据可用时间未经验证，不会按天气的 5 天延迟类推；待 P4.3 验证策略后再提供。",
						render: (setting) => {
							setting.setDisabled(true).addToggle((toggle) => {
								toggle.setValue(false).setDisabled(true);
							});
						},
					},
				],
			},
			{
				type: "group",
				heading: "自动填充",
				items: [
					{
						name: "新建日记时自动填充",
						desc: "仅对日记文件夹内的 .md 文件生效；需要先填写日记文件夹。",
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(this.plugin.settings.autoFillOnCreate === true)
									.onChange(async (value) => {
										this.plugin.settings.autoFillOnCreate = value;
										await this.plugin.saveSettings();
									});
							});
						},
					},
					{
						name: "自动填充延迟（静默窗口）",
						desc: "在元数据缓存更新且日期/地点稳定后等待的静默观测窗口（500–5000 毫秒，受限于总超时上限）。这是有界观测而非保证任意第三方模板已完成；未就绪或超时将跳过，可手动补全。",
						render: (setting) => {
							setting.addSlider((slider) => {
								slider.setLimits(500, 5000, 100)
									.setValue(
										typeof this.plugin.settings.autoFillDelayMs === "number" &&
										Number.isFinite(this.plugin.settings.autoFillDelayMs)
											? this.plugin.settings.autoFillDelayMs
											: DEFAULT_SETTINGS.autoFillDelayMs,
									)
									.onChange(async (value) => {
										this.plugin.settings.autoFillDelayMs = value;
										await this.plugin.saveSettings();
									});
							});
						},
					},
				],
			},
			{
				type: "group",
				heading: "已缓存的城市",
				items: this.cachedCityDefinitions(),
			},
		);
		return definitions;
	}

	private renderTextField(setting: Setting, key: TextSettingKey, placeholder: string): void {
		setting.addText((text) => {
			text.setPlaceholder(placeholder)
				.setValue(asDisplayText(this.plugin.settings[key]))
				.onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.plugin.saveSettings();
				});
		});
	}

	private cachedCityDefinitions(): SettingGroupItem[] {
		const saved = this.plugin.settings.savedLocations;
		if (typeof saved !== "object" || saved === null || Array.isArray(saved)) {
			return [{ name: "城市缓存格式无效", desc: "已在配置错误中列出。", searchable: false }];
		}
		const entries = Object.entries(saved).sort(([a], [b]) => a.localeCompare(b, "zh"));
		if (entries.length === 0) {
			return [{ name: "暂无缓存", desc: "点击上方「选择城市」添加。", searchable: false }];
		}
		return entries.map(([key, location]) => {
			const isDefault = this.plugin.settings.defaultCity === key;
			return {
				name: isDefault ? key + "（默认）" : key,
				desc: this.describeLocation(location),
				render: (setting: Setting) => {
					setting.addExtraButton((button) => {
						button.setIcon("trash-2").setTooltip("删除缓存").onClick(async () => {
							const next = removeCityAlias(this.plugin.settings, key);
							this.plugin.settings.savedLocations = next.savedLocations;
							this.plugin.settings.cityRecords = next.cityRecords;
							this.plugin.settings.cityAliases = next.cityAliases;
							if (isDefault) {
								this.plugin.settings.defaultCity = "";
							}
							await this.plugin.saveSettings();
							this.refreshSettings();
						});
					});
				},
			};
		});
	}

	private refreshSettings(): void {
		if (requireApiVersion("1.13.0")) {
			this.update();
		} else {
			this.display();
		}
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl).setName("日记与城市").setHeading();

		const issues = this.plugin.getSettingsIssues();
		if (issues.length > 0) {
			const warning = containerEl.createDiv({
				cls: "diary-weather-settings-error",
			});
			warning.createEl("strong", {
				text: "配置有误，天气/AQI 写入已禁用：",
			});
			const list = warning.createEl("ul");
			for (const issue of issues) {
				list.createEl("li", {
					text: `${issue.field}：${issue.message}`,
				});
			}
		}

		new Setting(containerEl)
			.setName("日记文件夹")
			.setDesc("批量补全与新建日记自动填充的目标文件夹，留空则仅允许手动命令。")
			.addText((text) => {
				text
					.setValue(asDisplayText(this.plugin.settings.diaryFolder))
					.onChange(async (value) => {
						this.plugin.settings.diaryFolder = value;
						await this.plugin.saveSettings();
					});

				new FolderSuggest(this.app, text.inputEl, (folder) => {
					this.plugin.settings.diaryFolder = folder.path;
					text.setValue(folder.path);
					void this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("默认城市")
			.setDesc("笔记没有地点属性时使用；可按省/市/区县选择或搜索名称，未收录的地点会回退到联网查询。")
			.addText((text) => {
				text
					.setPlaceholder("例如：上海 / Shanghai")
					.setValue(asDisplayText(this.plugin.settings.defaultCity))
					.onChange(async (value) => {
						this.plugin.settings.defaultCity = value;
						await this.plugin.saveSettings();
					});
			})
			.addButton((button) => {
				button.setButtonText("选择城市").onClick(() => {
					new CitySearchModal(this.app, this.plugin, {
						setAsDefault: true,
						onChanged: () => this.refreshSettings(),
					}).open();
				});
			});

		this.addText(
			"文件名日期格式",
			"按 Moment.js 格式严格解析文件名中的日期。",
			"dateFormat",
			"YYYY-MM-DD",
		);

		new Setting(containerEl).setName("Frontmatter 属性名").setHeading();

		this.addText("日期", "优先读取该属性中的日期。", "dateKey", "日期");
		this.addText("地点", "笔记中的城市名。", "locationKey", "地点");
		this.addText("天气", "天气写入的属性名。", "weatherKey", "天气");
		this.addText("AQI", "AQI 写入的属性名。", "aqiKey", "AQI");

		new Setting(containerEl).setName("输出模板").setHeading();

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

		new Setting(containerEl).setName("来源记录（Provenance）").setHeading();

		new Setting(containerEl)
			.setName("记录字段来源")
			.setDesc(
				"默认关闭。开启后，新写入或显式刷新的天气/AQI 会在指定属性中保存来源、日期、地点身份摘要与状态；关闭不会删除已有来源信息。",
			)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.provenanceEnabled === true)
					.onChange(async (value) => {
						this.plugin.settings.provenanceEnabled = value;
						if (!value) {
							this.plugin.settings.autoUpdateWeatherArchive = false;
							this.plugin.settings.autoUpdateAqiArchive = false;
						}
						await this.plugin.saveSettings();
						this.refreshSettings();
					});
			});

		this.addText(
			"来源属性名",
			"默认为 diary_weather_meta，可与字段属性名分开配置。",
			"provenanceKey",
			"diary_weather_meta",
		);

		new Setting(containerEl)
			.setName("天气归档自动更新")
			.setDesc(
				"默认关闭。开启后，仅更新确属插件、当前值/日期/地点/模板仍匹配的天气记录；需要先开启「记录字段来源」。",
			)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.autoUpdateWeatherArchive === true)
					.onChange(async (value) => {
						this.plugin.settings.autoUpdateWeatherArchive = value;
						if (value) {
							this.plugin.settings.provenanceEnabled = true;
						}
						await this.plugin.saveSettings();
						this.refreshSettings();
					});
			});

		// 当前版本不提供 AQI 自动归档更新：归档可用时间未经验证，P4.3
		// 定义并验证策略前不暴露可开启的开关，避免“能打开但无效”的入口。
		new Setting(containerEl)
			.setName("AQI 归档自动更新（当前版本不可用）")
			.setDesc(
				"已禁用：AQI 归档数据可用时间未经验证，不会按天气的 5 天延迟类推；待 P4.3 验证策略后再提供。",
			)
			.setDisabled(true)
			.addToggle((toggle) => {
				toggle.setValue(false).setDisabled(true);
			});

		new Setting(containerEl).setName("自动填充").setHeading();

		new Setting(containerEl)
			.setName("新建日记时自动填充")
			.setDesc("仅对日记文件夹内的 .md 文件生效；需要先填写日记文件夹。")
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.autoFillOnCreate === true)
					.onChange(async (value) => {
						this.plugin.settings.autoFillOnCreate = value;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("自动填充延迟（静默窗口）")
			.setDesc(
				"在元数据缓存更新且日期/地点稳定后等待的静默观测窗口（500–5000 毫秒，受限于总超时上限）。这是有界观测而非保证任意第三方模板已完成；未就绪或超时将跳过，可手动补全。",
			)
			.addSlider((slider) => {
				slider
					.setLimits(500, 5000, 100)
					.setValue(
						typeof this.plugin.settings.autoFillDelayMs === "number" &&
							Number.isFinite(this.plugin.settings.autoFillDelayMs)
							? this.plugin.settings.autoFillDelayMs
							: DEFAULT_SETTINGS.autoFillDelayMs,
					)
					.onChange(async (value) => {
						this.plugin.settings.autoFillDelayMs = value;
						await this.plugin.saveSettings();
					});
			});

		this.renderCachedLocations(containerEl);
	}

	private renderCachedLocations(containerEl: HTMLElement): void {
		new Setting(containerEl).setName("已缓存的城市").setHeading();

		const savedLocations = this.plugin.settings.savedLocations;
		if (
			typeof savedLocations !== "object" ||
			savedLocations === null ||
			Array.isArray(savedLocations)
		) {
			containerEl.createEl("p", {
				cls: "diary-weather-locations-empty",
				text: "城市缓存格式无效，已在配置错误中列出。",
			});
			return;
		}

		const entries = Object.entries(savedLocations).sort(
			([a], [b]) => a.localeCompare(b, "zh"),
		);

		if (entries.length === 0) {
			containerEl.createEl("p", {
				cls: "diary-weather-locations-empty",
				text: "暂无缓存。点击上方「选择城市」添加。",
			});
			return;
		}

		for (const [key, location] of entries) {
			const isDefault = this.plugin.settings.defaultCity === key;

			new Setting(containerEl)
				.setName(isDefault ? `${key}（默认）` : key)
				.setDesc(this.describeLocation(location))
				.addExtraButton((button) => {
					button
						.setIcon("trash-2")
						.setTooltip("删除缓存")
						.onClick(async () => {
							const next = removeCityAlias(this.plugin.settings, key);
							this.plugin.settings.savedLocations = next.savedLocations;
							this.plugin.settings.cityRecords = next.cityRecords;
							this.plugin.settings.cityAliases = next.cityAliases;
							if (isDefault) {
								this.plugin.settings.defaultCity = "";
							}
							await this.plugin.saveSettings();
							this.refreshSettings();
						});
				});
		}
	}

	private describeLocation(location: unknown): string {
		if (typeof location !== "object" || location === null) {
			return "无效的城市缓存";
		}
		const record = location as Partial<CityLocation>;
		const lat =
			typeof record.lat === "number" && Number.isFinite(record.lat)
				? record.lat.toFixed(4)
				: "?";
		const lon =
			typeof record.lon === "number" && Number.isFinite(record.lon)
				? record.lon.toFixed(4)
				: "?";
		const timezone =
			typeof record.timezone === "string" && record.timezone
				? record.timezone
				: "未知时区";
		return `${lat}, ${lon} · ${timezone}`;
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
					.setValue(asDisplayText(this.plugin.settings[key]))
					.onChange(async (value) => {
						this.plugin.settings[key] = value;
						await this.plugin.saveSettings();
					});
			});
	}
}

function asDisplayText(value: unknown): string {
	return typeof value === "string" ? value : String(value ?? "");
}
