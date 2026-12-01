import { Modal, Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { geocodeCity } from "../api/openMeteo";
import { toErrorMessage } from "../core/noteProcessor";
import type DiaryWeatherPlugin from "../main";
import { CITY_PROVIDER } from "../types";
import type { CityLocation, GeoCandidate } from "../types";

export interface CitySearchModalOptions {
	/** 选中后是否同时写入默认城市，默认 true。 */
	setAsDefault?: boolean;
	/** 缓存或默认城市变化后的回调，用于刷新设置页。 */
	onChanged?: () => void;
}

/**
 * 城市搜索弹窗：查询 Open-Meteo Geocoding，点击候选后写入 savedLocations。
 */
export class CitySearchModal extends Modal {
	private readonly plugin: DiaryWeatherPlugin;
	private readonly options: CitySearchModalOptions;

	private query = "";
	private results: GeoCandidate[] = [];
	private requestToken = 0;
	private searchTimer: number | null = null;
	private setAsDefault: boolean;

	private statusEl!: HTMLElement;
	private resultsEl!: HTMLElement;
	private inputEl!: HTMLInputElement;

	constructor(
		app: App,
		plugin: DiaryWeatherPlugin,
		options: CitySearchModalOptions = {},
	) {
		super(app);
		this.plugin = plugin;
		this.options = options;
		this.setAsDefault = options.setAsDefault ?? true;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: "搜索城市" });

		new Setting(contentEl)
			.setName("城市名")
			.setDesc("支持中文或英文，数据来自 Open-Meteo Geocoding。")
			.addText((text) => {
				this.inputEl = text.inputEl;
				text.setPlaceholder("例如：上海").onChange((value) => {
					this.query = value;
					this.scheduleSearch();
				});
				text.inputEl.addEventListener("keydown", (event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						void this.search();
					}
				});
			})
			.addButton((button) => {
				button.setButtonText("搜索").setCta().onClick(() => void this.search());
			});

		new Setting(contentEl)
			.setName("同时设为默认城市")
			.setDesc("选中候选后，一并写入设置里的默认城市。")
			.addToggle((toggle) => {
				toggle.setValue(this.setAsDefault).onChange((value) => {
					this.setAsDefault = value;
				});
			});

		this.statusEl = contentEl.createDiv({ cls: "diary-weather-city-status" });
		this.statusEl.setText("输入城市名开始搜索。");
		this.resultsEl = contentEl.createDiv({ cls: "diary-weather-city-results" });

		window.setTimeout(() => this.inputEl.focus(), 0);
	}

	onClose(): void {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = null;
		}
		// 让仍在路上的请求结果失效，避免写回已关闭的弹窗。
		this.requestToken++;
		this.contentEl.empty();
	}

	private scheduleSearch(): void {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
		}
		this.searchTimer = window.setTimeout(() => {
			this.searchTimer = null;
			void this.search();
		}, 450);
	}

	private async search(): Promise<void> {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = null;
		}

		const query = this.query.trim();
		if (!query) {
			this.results = [];
			this.resultsEl.empty();
			this.statusEl.setText("输入城市名开始搜索。");
			return;
		}

		const token = ++this.requestToken;
		this.resultsEl.empty();
		this.statusEl.setText(`正在搜索「${query}」…`);

		try {
			const candidates = await geocodeCity(query);
			if (token !== this.requestToken) {
				return;
			}
			this.results = candidates;
			this.renderResults();
		} catch (error) {
			if (token !== this.requestToken) {
				return;
			}
			this.results = [];
			this.resultsEl.empty();
			this.statusEl.setText(`搜索失败：${toErrorMessage(error)}`);
		}
	}

	private renderResults(): void {
		this.resultsEl.empty();
		if (this.results.length === 0) {
			this.statusEl.setText("没有找到匹配的城市。");
			return;
		}

		this.statusEl.setText(
			this.results.length > 1
				? `找到 ${this.results.length} 个候选，请核对地区后手动选择。`
				: "找到 1 个候选，点击选择。",
		);

		for (const candidate of this.results) {
			const label = [candidate.name, candidate.admin1, candidate.country]
				.filter(Boolean)
				.join(", ");

			const button = this.resultsEl.createEl("button", {
				cls: "diary-weather-city-result",
			});
			button.createDiv({ text: label });
			button.createDiv({
				cls: "diary-weather-city-meta",
				text: `(${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}) [${candidate.timezone}]`,
			});
			button.addEventListener("click", () => void this.choose(candidate));
		}
	}

	private async choose(candidate: GeoCandidate): Promise<void> {
		const key = candidate.name;
		// 城市身份来自提供方 ID + 地区/国家 + 坐标；别名只作为独立索引。
		const location: CityLocation = {
			name: key,
			lat: candidate.lat,
			lon: candidate.lon,
			timezone: candidate.timezone,
			provider: CITY_PROVIDER,
			providerId: candidate.id,
			...(candidate.admin1 !== undefined ? { admin1: candidate.admin1 } : {}),
			...(candidate.country !== undefined ? { country: candidate.country } : {}),
		};

		try {
			const saved = await this.plugin.saveCityChoice(location, this.setAsDefault);
			if (!saved) {
				new Notice("保存城市失败：城市数据或配置无效，或设置已更新。");
				return;
			}
		} catch (error) {
			new Notice(`保存城市失败：${toErrorMessage(error)}`);
			return;
		}

		new Notice(
			this.setAsDefault
				? `已缓存「${key}」并设为默认城市。`
				: `已缓存「${key}」。`,
		);
		this.options.onChanged?.();
		this.close();
	}
}
