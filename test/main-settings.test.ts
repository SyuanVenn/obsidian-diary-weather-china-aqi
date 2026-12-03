import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { Setting as ObsidianSetting, SettingGroup, TFile } from "obsidian";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import { TestRequests, airQualityResponse, startDateOf, weatherResponse } from "./harness/fixtures";
import DiaryWeatherPlugin from "../src/main";
import { DiaryWeatherSettingTab } from "../src/settings";
import { Setting, SyntheticElement } from "./stubs/obsidian";
import { CitySearchModal } from "../src/ui/citySearchModal";
import type { GeoCandidate } from "../src/types";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

test("settings page renders all sections as Obsidian Setting headings", async () => {
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	await plugin.onload();
	const tab = new DiaryWeatherSettingTab(app, plugin);
	(tab as unknown as { containerEl: SyntheticElement }).containerEl = new SyntheticElement();
	Setting.headings = [];
	tab.display();
	assert.deepEqual(Setting.headings, [
		"日记与城市",
		"Frontmatter 属性名",
		"输出模板",
		"来源记录（Provenance）",
		"自动填充",
		"已缓存的城市",
	]);
});

test("declarative settings expose searchable controls while retaining the old display path", async () => {
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	await plugin.onload();
	const tab = new DiaryWeatherSettingTab(app, plugin);
	const definitions = tab.getSettingDefinitions();
	const headings: string[] = [];
	const names: string[] = [];
	const layout: string[] = [];
	for (const definition of definitions) {
		if ("type" in definition && definition.type === "group") {
			headings.push(definition.heading ?? "");
			layout.push(definition.heading ?? "");
			for (const item of definition.items ?? []) {
				names.push(item.name);
				if (item.name !== "暂无缓存") {
					layout.push(item.name);
				}
			}
		}
	}
	assert.deepEqual(headings, [
		"日记与城市",
		"Frontmatter 属性名",
		"输出模板",
		"来源记录（Provenance）",
		"自动填充",
		"已缓存的城市",
	]);
	for (const name of [
		"日记文件夹",
		"默认城市",
		"文件名日期格式",
		"天气模板",
		"AQI 模板",
		"记录字段来源",
		"天气归档自动更新",
		"新建日记时自动填充",
		"暂无缓存",
	]) {
		assert.ok(names.includes(name), name);
	}
	(tab as unknown as { containerEl: SyntheticElement }).containerEl = new SyntheticElement();
	Setting.names = [];
	tab.display();
	assert.deepEqual(Setting.names, layout);
});

test("declarative text control still saves through plugin settings", async () => {
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	await plugin.onload();
	const tab = new DiaryWeatherSettingTab(app, plugin);
	const group = tab.getSettingDefinitions().find(
		(definition) => "type" in definition && definition.type === "group" && definition.heading === "输出模板",
	);
	assert.ok(group && "items" in group);
	const item = group.items?.find((entry) => "name" in entry && entry.name === "天气模板");
	assert.ok(item && "render" in item && item.render);
	let change: ((value: string) => Promise<void>) | undefined;
	const text = {
		setPlaceholder() { return this; },
		setValue() { return this; },
		onChange(callback: (value: string) => Promise<void>) {
			change = callback;
			return this;
		},
	};
	const setting = { addText(callback: (component: typeof text) => void) { callback(text); return this; } };
	item.render(setting as unknown as ObsidianSetting, {} as SettingGroup);
	assert.ok(change);
	await change("{{condition}} · {{tmax}}℃");
	assert.equal(plugin.settings.weatherTemplate, "{{condition}} · {{tmax}}℃");
});

async function createPlugin(
	loaded: unknown,
): Promise<{ plugin: DiaryWeatherPlugin; saved: { value: unknown } }> {
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const saved = { value: null as unknown };

	(plugin as unknown as PluginInternals).loadData = async () => loaded;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		saved.value = data;
	};

	await plugin.onload();
	return { plugin, saved };
}

test("malformed saved settings are reported and never overwritten", async () => {
	const dangerousLocations = JSON.parse(
		'{"__proto__":{"name":"x","lat":1,"lon":2,"timezone":"UTC"}}',
	);
	const { plugin, saved } = await createPlugin({
		dateKey: "",
		savedLocations: dangerousLocations,
	});

	const issues = plugin.getSettingsIssues();
	assert.ok(issues.some((issue) => issue.field === "dateKey"));
	assert.ok(
		issues.some((issue) => issue.field.startsWith("savedLocations")),
	);
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(saved.value, null);
});

test("non-object saved settings are reported", async () => {
	const { plugin } = await createPlugin([]);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "settings"),
	);
	assert.equal(await plugin.saveSettings(), true);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});

test("invalid settings edits are not persisted; fixing them re-enables saving", async () => {
	const { plugin, saved } = await createPlugin(null);
	assert.deepEqual(plugin.getSettingsIssues(), []);

	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(saved.value, null);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "weatherKey"),
	);

	plugin.settings.weatherKey = "天气";
	assert.equal(await plugin.saveSettings(), true);
	assert.notEqual(saved.value, null);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});

test("a settings version bump is observable even when saving fails", async () => {
	const { plugin } = await createPlugin(null);
	const before = plugin.getSettingsVersion();

	plugin.settings.weatherKey = "";
	await plugin.saveSettings();

	assert.equal(plugin.getSettingsVersion(), before + 1);
});

test("path validation rejects absolute input even when surrounded by spaces", async () => {
	const { plugin, saved } = await createPlugin(null);
	plugin.settings.diaryFolder = " /Diary ";

	assert.equal(await plugin.saveSettings(), false);
	assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "diaryFolder"));
	assert.equal(saved.value, null);
});

async function setupCacheFill() {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 地点: "上海" });
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	await plugin.onload();
	const run = (target: TFile = file) =>
		(plugin as unknown as { runFill(file: TFile, force: boolean): Promise<string> })
			.runFill(target, false);
	return { file, run, plugin, requests, vault };
}

function geocodeResponse(latitude = 31, timezone = "Asia/Shanghai") {
	return {
		json: {
			results: [{ id: 1796236, name: "上海", latitude, longitude: 121, timezone }],
		},
	};
}

function mockDataResponse(url: string) {
	const date = startDateOf(url);
	return {
		json: url.includes("air-quality") ? airQualityResponse(date) : weatherResponse(date),
	};
}

test("late automatic geocoding preserves a manually saved city", async () => {
	const { run, plugin, requests, vault, file } = await setupCacheFill();
	const geo = deferred<{ json: unknown }>();
	requests.handler = async (url) =>
		url.includes("geocoding") ? geo.promise : mockDataResponse(url);
	const save = plugin as unknown as PluginInternals;
	const persisted: unknown[] = [];
	save.saveData = async (data) => {
		persisted.push(structuredClone(data));
	};

	const pending = run();
	await new Promise<void>((resolve) => setImmediate(resolve));
	const manual = {
		id: 1796236,
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	};
	const modal = new CitySearchModal(plugin.app, plugin, { setAsDefault: false });
	await (modal as unknown as { choose(candidate: GeoCandidate): Promise<void> }).choose(manual);
	geo.resolve(geocodeResponse());
	assert.equal(await pending, "conflict");

	assert.deepEqual(plugin.settings.savedLocations["上海"], {
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	});
	assert.equal(persisted.length, 1);
	assert.equal(requests.weatherCalls().length, 0);
	assert.deepEqual(vault.frontmatter(file.path), { 地点: "上海" });
});

test("invalid geocoding and rejected cache saves leave live settings usable", async () => {
	const { run, plugin, requests, vault, file } = await setupCacheFill();
	let geo = geocodeResponse(91);
	requests.handler = async (url) =>
		url.includes("geocoding") ? geo : mockDataResponse(url);
	const save = plugin as unknown as PluginInternals;

	assert.equal(await run(), "skipped");
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), []);
	assert.deepEqual(plugin.getSettingsIssues(), []);
	geo = geocodeResponse(31, "Bad/Timezone");
	assert.equal(await run(), "skipped");
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), []);
	assert.deepEqual(plugin.getSettingsIssues(), []);

	geo = geocodeResponse();
	save.saveData = async () => { throw new Error("mock disk error"); };
	assert.equal(await run(), "failed");
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), []);
	assert.deepEqual(plugin.getSettingsIssues(), []);
	assert.deepEqual(vault.frontmatter(file.path), { 地点: "上海" });

	save.saveData = async () => {};
	assert.equal(await run(), "success");
	assert.equal(plugin.settings.savedLocations["上海"].lat, 31);
});

test("concurrent cache saves publish only persisted locations in order", async () => {
	const { run, plugin, requests, vault } = await setupCacheFill();
	const second = vault.createFile("2024-01-02.md", { 地点: "北京" });
	requests.handler = async (url) =>
		url.includes("geocoding") ? geocodeResponse() : mockDataResponse(url);
	const firstSave = deferred<void>();
	const persisted: unknown[] = [];
	const save = plugin as unknown as PluginInternals;
	save.saveData = async (data) => {
		const snapshot = structuredClone(data);
		if (persisted.length === 0 && !(snapshot as typeof plugin.settings).savedLocations["北京"]) {
			await firstSave.promise;
		}
		persisted.push(snapshot);
	};

	const firstRun = run();
	const secondRun = run(second);
	await new Promise<void>((resolve) => setImmediate(resolve));
	const beforePersist = Object.keys(plugin.settings.savedLocations);
	firstSave.resolve();
	assert.deepEqual(await Promise.all([firstRun, secondRun]), ["success", "success"]);
	assert.deepEqual(beforePersist, []);
	assert.deepEqual(persisted.map((value) => Object.keys((value as typeof plugin.settings).savedLocations)), [
		["上海"], ["上海", "北京"],
	]);
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), ["上海", "北京"]);
});

test("invalid or unpersisted manual city selections leave existing settings intact", async () => {
	const { plugin } = await createPlugin({
		defaultCity: "北京",
		savedLocations: { 北京: { name: "北京", lat: 39, lon: 116, timezone: "Asia/Shanghai" } },
	});
	const before = structuredClone(plugin.settings);
	const modal = new CitySearchModal(plugin.app, plugin);
	const chooser = modal as unknown as { choose(candidate: GeoCandidate): Promise<void> };
	const attempted = {
		id: 1796236,
		name: "上海",
		lat: 91,
		lon: 121,
		timezone: "Asia/Shanghai",
	};

	await chooser.choose({ ...attempted, name: "__proto__", lat: 31 });
	await chooser.choose(attempted);
	assert.deepEqual(structuredClone(plugin.settings), before);
	assert.deepEqual(plugin.getSettingsIssues(), []);

	(plugin as unknown as PluginInternals).saveData = async () => { throw new Error("mock disk error"); };
	await chooser.choose({ ...attempted, lat: 31 });
	assert.deepEqual(structuredClone(plugin.settings), before);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});

const MANUAL_SHANGHAI = { name: "上海", lat: 30, lon: 120, timezone: "Asia/Shanghai" };
const MANUAL_BEIJING = { name: "北京", lat: 39, lon: 116, timezone: "Asia/Shanghai" };

function pauseFirstSave(plugin: DiaryWeatherPlugin, rejectSecond = false) {
	const started = deferred<void>();
	const release = deferred<void>();
	const persisted: Array<typeof plugin.settings> = [];
	let saves = 0;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		const snapshot = structuredClone(data) as typeof plugin.settings;
		saves++;
		if (saves === 1) {
			started.resolve();
			await release.promise;
		} else if (saves === 2 && rejectSecond) {
			throw new Error("mock disk error");
		}
		persisted.push(snapshot);
	};
	return { started, release, persisted };
}

test("a started auto-cache write stays published after a later invalid draft", async () => {
	const { file, run, plugin, requests, vault } = await setupCacheFill();
	requests.handler = async (url) =>
		url.includes("geocoding") ? geocodeResponse() : mockDataResponse(url);
	const { started, release, persisted } = pauseFirstSave(plugin);

	const pending = run();
	await started.promise;
	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	release.resolve();
	assert.equal(await pending, "conflict");

	assert.equal(persisted.length, 1);
	assert.equal(persisted[0].weatherKey, "天气");
	assert.deepEqual(plugin.settings.savedLocations, persisted[0].savedLocations);
	assert.equal(plugin.settings.savedLocations["上海"].lat, 31);
	assert.equal(plugin.settings.weatherKey, "");
	assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "weatherKey"));
	assert.deepEqual(vault.frontmatter(file.path), { 地点: "上海" });
	assert.equal(requests.weatherCalls().length, 0);
});

test("a started manual choice reports persisted success after a later invalid draft", async () => {
	const { plugin } = await createPlugin(null);
	const { started, release, persisted } = pauseFirstSave(plugin);
	const pending = plugin.saveCityChoice(MANUAL_SHANGHAI, true);

	await started.promise;
	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	release.resolve();

	assert.equal(await pending, true);
	assert.equal(persisted.length, 1);
	assert.equal(persisted[0].weatherKey, "天气");
	assert.deepEqual(plugin.settings.savedLocations, persisted[0].savedLocations);
	assert.equal(plugin.settings.defaultCity, persisted[0].defaultCity);
	assert.equal(plugin.settings.defaultCity, "上海");
	assert.equal(plugin.settings.weatherKey, "");
	assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "weatherKey"));
});

test("a later rejected manual choice leaves an earlier persisted choice published", async () => {
	const { plugin } = await createPlugin(null);
	const { started, release, persisted } = pauseFirstSave(plugin, true);
	const first = plugin.saveCityChoice(MANUAL_SHANGHAI, true);

	await started.promise;
	const second = assert.rejects(plugin.saveCityChoice(MANUAL_BEIJING, true), /mock disk error/);
	release.resolve();
	await second;

	assert.equal(await first, true);
	assert.equal(persisted.length, 1);
	assert.deepEqual(plugin.settings.savedLocations, { 上海: MANUAL_SHANGHAI });
	assert.deepEqual(plugin.settings.savedLocations, persisted[0].savedLocations);
	assert.equal(plugin.settings.defaultCity, "上海");
});

test("successive manual choices retain both cities and apply the newer explicit default", async () => {
	const { plugin } = await createPlugin({ defaultCity: "北京" });
	const { started, release, persisted } = pauseFirstSave(plugin);
	const first = plugin.saveCityChoice(MANUAL_SHANGHAI, true);

	await started.promise;
	const second = plugin.saveCityChoice(MANUAL_BEIJING, true);
	release.resolve();

	assert.deepEqual(await Promise.all([first, second]), [true, true]);
	assert.deepEqual(plugin.settings.savedLocations, { 上海: MANUAL_SHANGHAI, 北京: MANUAL_BEIJING });
	assert.deepEqual(plugin.settings.savedLocations, persisted[1].savedLocations);
	assert.equal(plugin.settings.defaultCity, "北京");
	assert.equal(persisted[1].defaultCity, "北京");
});

test("a queued general save retains the persisted city and a newer explicit default", async () => {
	const { plugin } = await createPlugin(null);
	const { started, release, persisted } = pauseFirstSave(plugin);
	const city = plugin.saveCityChoice(MANUAL_SHANGHAI, true);

	await started.promise;
	plugin.settings.defaultCity = "广州";
	plugin.settings.weatherKey = "新天气";
	const edited = plugin.saveSettings();
	release.resolve();

	assert.deepEqual(await Promise.all([city, edited]), [true, true]);
	assert.deepEqual(plugin.settings.savedLocations, { 上海: MANUAL_SHANGHAI });
	assert.deepEqual(plugin.settings.savedLocations, persisted[1].savedLocations);
	assert.equal(plugin.settings.defaultCity, "广州");
	assert.equal(persisted[1].defaultCity, "广州");
	assert.equal(persisted[1].weatherKey, "新天气");
});

test("an automatic cache that became stale before starting skips persistence", async () => {
	const { run, plugin, requests } = await setupCacheFill();
	requests.handler = async (url) =>
		url.includes("geocoding") ? geocodeResponse() : mockDataResponse(url);
	const { started, release, persisted } = pauseFirstSave(plugin);

	plugin.settings.weatherKey = "新天气";
	const settingsSave = plugin.saveSettings();
	await started.promise;
	const fill = run();
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(requests.geoCalls().length, 1);
	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	release.resolve();

	assert.deepEqual(await Promise.all([settingsSave, fill]), [true, "conflict"]);
	assert.equal(persisted.length, 1);
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), []);
	assert.equal(requests.weatherCalls().length, 0);
});

for (const malformed of [null, []]) {
	test(`manual city selection preserves malformed loaded cache ${JSON.stringify(malformed)}`, async () => {
		const raw = { defaultCity: "北京", savedLocations: malformed };
		const before = structuredClone(raw);
		const { plugin, saved } = await createPlugin(raw);
		const version = plugin.getSettingsVersion();

		assert.equal(await plugin.saveCityChoice(MANUAL_SHANGHAI, true), false);
		assert.equal(saved.value, null);
		assert.equal(plugin.settings.defaultCity, "北京");
		assert.deepEqual(plugin.settings.savedLocations, before.savedLocations);
		assert.deepEqual(raw, before);
		assert.equal(plugin.getSettingsVersion(), version);
		assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "savedLocations"));
	});
}

test("settings writes preserve unknown top-level keys", async () => {
	const raw = {
		dateKey: "",
		savedLocations: {
			上海: { name: "上海", lat: 31.2222, lon: 121.4581, timezone: "Asia/Shanghai" },
		},
		futureSchema: { keep: true },
	};
	const { plugin, saved } = await createPlugin(raw);
	const version = plugin.getSettingsVersion();

	plugin.settings.dateKey = "日期";
	assert.equal(await plugin.saveSettings(), true);
	const persisted = saved.value as Record<string, unknown>;
	assert.deepEqual(persisted.futureSchema, { keep: true });
	assert.equal((persisted as { cityCacheVersion: number }).cityCacheVersion, 1);
	assert.deepEqual(plugin.getSettingsIssues(), []);
	assert.equal(plugin.getSettingsVersion(), version + 1);
});
