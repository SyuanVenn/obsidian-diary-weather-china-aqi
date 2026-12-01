import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import { TestRequests, airQualityResponse, startDateOf, weatherResponse } from "./harness/fixtures";
import DiaryWeatherPlugin from "../src/main";
import { CitySearchModal } from "../src/ui/citySearchModal";
import type { GeoCandidate } from "../src/types";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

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
	return { json: { results: [{ name: "上海", latitude, longitude: 121, timezone }] } };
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
	const manual = { name: "上海", lat: 30, lon: 120, timezone: "Asia/Shanghai" };
	const modal = new CitySearchModal(plugin.app, plugin, { setAsDefault: false });
	await (modal as unknown as { choose(candidate: GeoCandidate): Promise<void> }).choose(manual);
	geo.resolve(geocodeResponse());
	assert.equal(await pending, "conflict");

	assert.deepEqual(plugin.settings.savedLocations["上海"], manual);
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

	assert.equal(await run(), "failed");
	assert.deepEqual(Object.keys(plugin.settings.savedLocations), []);
	assert.deepEqual(plugin.getSettingsIssues(), []);
	geo = geocodeResponse(31, "Bad/Timezone");
	assert.equal(await run(), "failed");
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
	const attempted = { name: "上海", lat: 91, lon: 121, timezone: "Asia/Shanghai" };

	await chooser.choose({ ...attempted, name: "__proto__", lat: 31 });
	await chooser.choose(attempted);
	assert.deepEqual(structuredClone(plugin.settings), before);
	assert.deepEqual(plugin.getSettingsIssues(), []);

	(plugin as unknown as PluginInternals).saveData = async () => { throw new Error("mock disk error"); };
	await chooser.choose({ ...attempted, lat: 31 });
	assert.deepEqual(structuredClone(plugin.settings), before);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});
