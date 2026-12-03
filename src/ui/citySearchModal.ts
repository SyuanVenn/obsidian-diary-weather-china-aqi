import { Modal, Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { geocodeCity } from "../api/openMeteo";
import {
	divisionAncestor,
	divisionPath,
	divisionToCityLocation,
	getCities,
	getCounties,
	getDivision,
	getProvinces,
	searchDivisions,
} from "../core/chinaDivisions";
import type { ChinaDivision } from "../core/chinaDivisions";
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

type CityTab = "cascade" | "search";

/**
 * 城市选择弹窗。
 *
 * 左侧/上方按省-市-区县选择内置的中国行政区（GeoNames ADM1/ADM2/ADM3），
 * 区县以下不再细分；「按名称搜索」同时覆盖内置中文名/拼音和 Open-Meteo
 * 地理编码回退，用于海外城市或内置数据未覆盖的地点。
 */
export class CitySearchModal extends Modal {
	private readonly plugin: DiaryWeatherPlugin;
	private readonly options: CitySearchModalOptions;

	private query = "";
	private results: GeoCandidate[] = [];
	private requestToken = 0;
	private searchTimer: number | null = null;
	private setAsDefault: boolean;
	private activeTab: CityTab = "cascade";

	private selectedProvinceId: number | null = null;
	private selectedCityId: number | null = null;
	private selectedCountyId: number | null = null;
	private aliasTouched = false;

	private statusEl!: HTMLElement;
	private resultsEl!: HTMLElement;
	private inputEl!: HTMLInputElement;
	private provinceSelect!: HTMLSelectElement;
	private citySelect!: HTMLSelectElement;
	private countySelect!: HTMLSelectElement;
	private selectionEl!: HTMLElement;
	private aliasInput!: HTMLInputElement;
	private saveButton!: HTMLButtonElement;
	private cascadeTab!: HTMLButtonElement;
	private searchTab!: HTMLButtonElement;
	private cascadePane!: HTMLElement;
	private searchPane!: HTMLElement;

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
		contentEl.createEl("h2", { text: "选择城市" });

		const tabs = contentEl.createDiv({ cls: "diary-weather-city-tabs" });
		this.cascadeTab = tabs.createEl("button", {
			cls: "diary-weather-city-tab is-active",
			text: "按行政区选择",
		});
		this.cascadeTab.type = "button";
		this.cascadeTab.addEventListener("click", () => this.switchTab("cascade"));
		this.searchTab = tabs.createEl("button", {
			cls: "diary-weather-city-tab",
			text: "按名称搜索",
		});
		this.searchTab.type = "button";
		this.searchTab.addEventListener("click", () => this.switchTab("search"));

		this.cascadePane = contentEl.createDiv({
			cls: "diary-weather-city-pane",
		});
		this.searchPane = contentEl.createDiv({
			cls: "diary-weather-city-pane",
		});
		this.renderCascade(this.cascadePane);
		this.renderSearch(this.searchPane);
		this.renderDefaultToggle(contentEl);

		this.populateProvinces();
		this.switchTab("cascade");
		this.preselectDefaultCity();
		window.setTimeout(() => {
			if (this.activeTab === "search") {
				this.inputEl.focus();
			} else {
				this.provinceSelect.focus();
			}
		}, 0);
	}

	onClose(): void {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = null;
		}
		// 让仍在路上的请求结果失效，避免写回已关闭的弹窗。
		this.requestToken++;
		this.results = [];
		this.contentEl.empty();
	}

	/* ------------------------------------------------------------------ */
	/* 行政区级联                                                          */
	/* ------------------------------------------------------------------ */

	private renderCascade(container: HTMLElement): void {
		container.createDiv({
			cls: "diary-weather-city-meta",
			text: "本页仅覆盖中国大陆的省级 / 地级 / 县级行政区；港澳台与海外请用「按名称搜索」。先选省份，再选城市；区/县可选，选「使用城市本级」则使用城市坐标。",
		});

		const provinceRow = this.createSelectRow(container, "省份");
		this.provinceSelect = provinceRow;
		this.provinceSelect.addEventListener("change", () =>
			this.onProvinceChange(),
		);

		const cityRow = this.createSelectRow(container, "城市 / 地区");
		this.citySelect = cityRow;
		this.citySelect.disabled = true;
		this.citySelect.addEventListener("change", () => this.onCityChange());

		const countyRow = this.createSelectRow(container, "区 / 县");
		this.countySelect = countyRow;
		this.countySelect.disabled = true;
		this.countySelect.addEventListener("change", () => this.onCountyChange());

		this.selectionEl = container.createDiv({
			cls: "diary-weather-city-selection",
		});
		this.selectionEl.setText("请选择省份和城市；需要时再选择区/县。");

		const aliasRow = container.createDiv({ cls: "diary-weather-city-row" });
		const aliasLabel = aliasRow.createEl("label", { text: "缓存名称" });
		aliasLabel.setAttr("for", "diary-weather-city-alias");
		this.aliasInput = aliasRow.createEl("input", {
			cls: "diary-weather-city-input",
			attr: {
				id: "diary-weather-city-alias",
				placeholder: "默认使用所选名称",
				type: "text",
			},
		});
		this.aliasInput.addEventListener("input", () => {
			this.aliasTouched = true;
		});
		container.createDiv({
			cls: "diary-weather-city-meta",
			text: "笔记「地点」属性需要与缓存名称一致；默认使用所选名称。",
		});

		const actions = container.createDiv({ cls: "diary-weather-city-actions" });
		this.saveButton = actions.createEl("button", {
			cls: "mod-cta",
			text: "保存此城市",
		});
		this.saveButton.type = "button";
		this.saveButton.disabled = true;
		this.saveButton.addEventListener("click", () => void this.saveSelection());
	}

	private createSelectRow(
		parent: HTMLElement,
		labelText: string,
	): HTMLSelectElement {
		const row = parent.createDiv({ cls: "diary-weather-city-row" });
		row.createEl("label", { text: labelText });
		const select = row.createEl("select", { cls: "dropdown" });
		select.setAttr("aria-label", labelText);
		return select;
	}

	private addPlaceholder(select: HTMLSelectElement, text: string): void {
		const option = select.createEl("option", { text });
		option.value = "";
	}

	private populateProvinces(): void {
		this.provinceSelect.empty();
		this.addPlaceholder(this.provinceSelect, "请选择省份");
		for (const province of getProvinces()) {
			const option = this.provinceSelect.createEl("option", {
				text: province.fullName,
			});
			option.value = String(province.id);
		}
		this.provinceSelect.value = "";
		this.provinceSelect.disabled = getProvinces().length === 0;
	}

	private populateCities(provinceId: number | null): void {
		this.citySelect.empty();
		this.countySelect.empty();
		this.citySelect.value = "";
		this.countySelect.value = "";
		this.citySelect.disabled = true;
		this.countySelect.disabled = true;
		if (provinceId === null) {
			return;
		}
		this.addPlaceholder(this.citySelect, "请选择城市 / 地区");
		const cities = getCities(provinceId);
		for (const city of cities) {
			const option = this.citySelect.createEl("option", {
				text: city.fullName,
			});
			option.value = String(city.id);
		}
		this.citySelect.value = "";
		this.citySelect.disabled = cities.length === 0;
	}

	private populateCounties(cityId: number | null): void {
		this.countySelect.empty();
		this.countySelect.value = "";
		this.selectedCountyId = null;
		if (cityId === null) {
			this.countySelect.disabled = true;
			return;
		}
		this.addPlaceholder(this.countySelect, "使用城市本级");
		const counties = getCounties(cityId);
		for (const county of counties) {
			const option = this.countySelect.createEl("option", {
				text: county.fullName,
			});
			option.value = String(county.id);
		}
		this.countySelect.value = "";
		this.countySelect.disabled = counties.length === 0;
	}

	private onProvinceChange(): void {
		this.selectedProvinceId = this.parseSelectedId(
			this.provinceSelect.value,
		);
		this.selectedCityId = null;
		this.selectedCountyId = null;
		this.aliasTouched = false;
		this.populateCities(this.selectedProvinceId);
		this.updateSelection();
	}

	private onCityChange(): void {
		this.selectedCityId = this.parseSelectedId(this.citySelect.value);
		this.selectedCountyId = null;
		this.aliasTouched = false;
		this.populateCounties(this.selectedCityId);
		this.updateSelection();
	}

	private onCountyChange(): void {
		this.selectedCountyId = this.parseSelectedId(this.countySelect.value);
		this.updateSelection();
	}

	private parseSelectedId(value: string): number | null {
		const id = Number(value);
		return Number.isInteger(id) && id > 0 ? id : null;
	}

	private currentLeaf(): ChinaDivision | undefined {
		if (this.selectedCountyId !== null) {
			return getDivision(this.selectedCountyId);
		}
		if (this.selectedCityId !== null) {
			return getDivision(this.selectedCityId);
		}
		return undefined;
	}

	private updateSelection(): void {
		const leaf = this.currentLeaf();
		this.selectionEl.empty();
		if (!leaf) {
			this.selectionEl.setText("请选择省份和城市；需要时再选择区/县。");
			this.saveButton.disabled = true;
			if (!this.aliasTouched) {
				this.aliasInput.value = "";
			}
			return;
		}
		this.selectionEl.createDiv({
			cls: "diary-weather-city-selected",
			text: leaf.name,
		});
		this.selectionEl.createDiv({
			cls: "diary-weather-city-meta",
			text: divisionPath(leaf),
		});
		this.selectionEl.createDiv({
			cls: "diary-weather-city-meta",
			text: `${leaf.lat.toFixed(4)}, ${leaf.lon.toFixed(4)} · ${leaf.timezone}`,
		});
		this.saveButton.disabled = false;
		if (!this.aliasTouched) {
			this.aliasInput.value = leaf.name;
		}
	}

	private async saveSelection(): Promise<void> {
		const leaf = this.currentLeaf();
		if (!leaf) {
			return;
		}
		const alias = this.aliasInput.value.trim() || leaf.name;
		await this.persist(divisionToCityLocation(leaf), alias);
	}

	private selectDivisionInCascade(division: ChinaDivision): void {
		const province = divisionAncestor(division, 1);
		const city =
			division.level === 2
				? division
				: divisionAncestor(division, 2);
		const county = division.level === 3 ? division : null;
		if (!province || !city) {
			return;
		}
		this.selectedProvinceId = province.id;
		this.selectedCityId = city.id;
		this.aliasTouched = false;
		this.provinceSelect.value = String(province.id);
		this.populateCities(province.id);
		this.citySelect.value = String(city.id);
		this.populateCounties(city.id);
		this.selectedCountyId = county?.id ?? null;
		this.countySelect.value = county ? String(county.id) : "";
		this.updateSelection();
		this.switchTab("cascade");
	}

	private preselectDefaultCity(): void {
		const defaultCity = this.plugin.settings.defaultCity.trim();
		if (!defaultCity) {
			return;
		}
		const [preset] = searchDivisions(defaultCity, 1);
		if (preset) {
			this.selectDivisionInCascade(preset);
		}
	}

	/* ------------------------------------------------------------------ */
	/* 名称搜索                                                            */
	/* ------------------------------------------------------------------ */

	private renderSearch(container: HTMLElement): void {
		const row = container.createDiv({
			cls: "diary-weather-city-search-row",
		});
		this.inputEl = row.createEl("input", {
			cls: "diary-weather-city-input",
			attr: {
				placeholder: "例如：上海 / Shanghai",
				type: "text",
			},
		});
		this.inputEl.addEventListener("input", () => {
			this.query = this.inputEl.value;
			this.scheduleSearch();
		});
		this.inputEl.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void this.search();
			}
		});
		const searchButton = row.createEl("button", {
			cls: "mod-cta",
			text: "搜索",
		});
		searchButton.type = "button";
		searchButton.addEventListener("click", () => void this.search());

		this.statusEl = container.createDiv({
			cls: "diary-weather-city-status",
		});
		this.statusEl.setText("中文名、拼音或英文名都可以；先查内置行政区，找不到再联网。");
		this.resultsEl = container.createDiv({
			cls: "diary-weather-city-results",
		});
	}

	private renderDefaultToggle(container: HTMLElement): void {
		new Setting(container)
			.setName("同时设为默认城市")
			.setDesc("选中候选后，一并写入设置里的默认城市。")
			.addToggle((toggle) => {
				toggle.setValue(this.setAsDefault).onChange((value) => {
					this.setAsDefault = value;
				});
			});
	}

	private switchTab(tab: CityTab): void {
		this.activeTab = tab;
		const cascadeActive = tab === "cascade";
		this.cascadePane.hidden = !cascadeActive;
		this.searchPane.hidden = cascadeActive;
		this.cascadeTab.classList.toggle("is-active", cascadeActive);
		this.searchTab.classList.toggle("is-active", !cascadeActive);
		if (!cascadeActive) {
			window.setTimeout(() => {
				if (this.activeTab === "search") {
					this.inputEl.focus();
				}
			}, 0);
		}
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
		// 本地结果或空查询也要让在途的网络搜索失效，避免旧响应覆盖新结果。
		this.requestToken++;

		const query = this.query.trim();
		if (!query) {
			this.results = [];
			this.resultsEl.empty();
			this.statusEl.setText(
				"中文名、拼音或英文名都可以；先查内置行政区，找不到再联网。",
			);
			return;
		}

		const local = searchDivisions(query, 20);
		if (local.length > 0) {
			this.results = [];
			this.renderLocalResults(query, local);
			return;
		}
		await this.searchNetwork(query);
	}

	private renderLocalResults(
		query: string,
		divisions: readonly ChinaDivision[],
	): void {
		this.resultsEl.empty();
		this.statusEl.setText(
			`本地找到 ${divisions.length} 个行政区，点击后在「按行政区选择」中确认。`,
		);
		for (const division of divisions) {
			const button = this.resultsEl.createEl("button", {
				cls: "diary-weather-city-result",
			});
			button.type = "button";
			button.createDiv({ text: division.name });
			button.createDiv({
				cls: "diary-weather-city-meta",
				text: divisionPath(division),
			});
			button.createDiv({
				cls: "diary-weather-city-meta",
				text: `(${division.lat.toFixed(4)}, ${division.lon.toFixed(4)}) [${division.timezone}]`,
			});
			button.addEventListener("click", () =>
				this.selectDivisionInCascade(division),
			);
		}
		const fallback = this.resultsEl.createEl("button", {
			cls: "diary-weather-city-network",
			text: "本地没有想要的结果？使用 Open-Meteo 网络搜索",
		});
		fallback.type = "button";
		fallback.addEventListener("click", () => void this.searchNetwork(query));
	}

	private async searchNetwork(query: string): Promise<void> {
		const token = ++this.requestToken;
		this.resultsEl.empty();
		this.statusEl.setText(`本地未找到，正在通过网络搜索「${query}」…`);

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
			button.type = "button";
			button.createDiv({ text: label });
			button.createDiv({
				cls: "diary-weather-city-meta",
				text: `(${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}) [${candidate.timezone}]`,
			});
			button.addEventListener("click", () => void this.choose(candidate));
		}
	}

	/** 网络候选的原有保存路径；内置行政区走 saveSelection。 */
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
		await this.persist(location, key);
	}

	private async persist(location: CityLocation, alias: string): Promise<boolean> {
		try {
			const saved = await this.plugin.saveCityChoice(
				location,
				this.setAsDefault,
				alias,
			);
			if (!saved) {
				new Notice("保存城市失败：城市数据或配置无效，或设置已更新。");
				return false;
			}
		} catch (error) {
			new Notice(`保存城市失败：${toErrorMessage(error)}`);
			return false;
		}

		new Notice(
			this.setAsDefault
				? `已缓存「${alias}」并设为默认城市。`
				: `已缓存「${alias}」。`,
		);
		this.options.onChanged?.();
		this.close();
		return true;
	}
}
