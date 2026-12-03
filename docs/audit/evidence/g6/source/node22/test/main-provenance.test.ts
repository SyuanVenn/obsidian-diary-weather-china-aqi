import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import { DEFAULT_SETTINGS } from "../src/settings";
import { validateSettings } from "../src/core/settingsValidation";
import { FakeClock, installWindow } from "./harness/clock";
import { SHANGHAI, TestRequests, airQualityResponse, weatherResponse } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	runFill(file: TFile, force: boolean): Promise<string>;
}
interface RegisteredCommand {
	id: string;
	name: string;
	callback?: () => unknown;
	checkCallback?: (checking: boolean) => boolean;
}

const DAY_MS = 86_400_000;
const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);

function archiveAwareHandler(url: string) {
	const date = new URL(url).searchParams.get("start_date") ?? "";
	if (url.includes("air-quality")) {
		return { json: airQualityResponse(date) };
	}
	if (url.includes("archive-api")) {
		return { json: weatherResponse(date, { tmax: 5, tmin: 1.2 }) };
	}
	return { json: weatherResponse(date) };
}

async function createPlugin(
	loaded: unknown,
	options: {
		note?: { path: string; frontmatter: Record<string, unknown> };
		clock?: number;
	} = {},
): Promise<{
	plugin: DiaryWeatherPlugin;
	saved: { value: unknown };
	vault: SyntheticVault;
	requests: TestRequests;
	clock: FakeClock;
	file: TFile | undefined;
}> {
	const clock = new FakeClock(options.clock ?? CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => archiveAwareHandler(url);

	const vault = new SyntheticVault();
	const file = options.note
		? vault.createFile(options.note.path, options.note.frontmatter)
		: undefined;
	const app = vault.createApp(file);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const saved = { value: null as unknown };
	(plugin as unknown as PluginInternals).loadData = async () => loaded;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		saved.value = data;
	};
	await plugin.onload();
	return { plugin, saved, vault, requests, clock, file };
}

function commandsOf(plugin: DiaryWeatherPlugin): RegisteredCommand[] {
	return (plugin as unknown as { commands: RegisteredCommand[] }).commands;
}

async function until(
	predicate: () => boolean,
	label: string,
): Promise<void> {
	const deadline = Date.now() + 2000;
	while (!predicate()) {
		if (Date.now() > deadline) {
			throw new Error(`Timed out waiting for ${label}`);
		}
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}

test("the archive command is registered without changing existing command ids", async () => {
	const { plugin } = await createPlugin(null);
	const ids = commandsOf(plugin).map((command) => command.id);
	for (const id of [
		"fill-current-note",
		"force-refresh-current-note",
		"fill-diary-folder",
	]) {
		assert.ok(ids.includes(id), `missing existing command ${id}`);
	}
	assert.ok(ids.includes("update-current-note-archived-weather"));
	const command = commandsOf(plugin).find(
		(entry) => entry.id === "update-current-note-archived-weather",
	);
	assert.ok(command?.checkCallback);
	// 没有活动笔记时命令不可用。
	assert.equal(command.checkCallback(true), false);
});

test("the command is wired to the single-note archive path", async () => {
	const { plugin, file } = await createPlugin(null, {
		note: {
			path: "2024-01-01.md",
			frontmatter: { 日期: "2024-01-01", 地点: "上海" },
		},
	});
	assert.ok(file);
	const command = commandsOf(plugin).find(
		(entry) => entry.id === "update-current-note-archived-weather",
	);
	assert.ok(command?.checkCallback);
	let called: TFile | null = null;
	(
		plugin as unknown as {
			runArchiveUpdate(target: TFile): Promise<string>;
		}
	).runArchiveUpdate = async (target: TFile) => {
		called = target;
		return "skipped";
	};

	assert.equal(command.checkCallback(false), true);
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(called, file);
});

test("invoking the command updates only a matching archived record", async () => {
	const { plugin, requests, clock, vault, file } = await createPlugin(
		{
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			savedLocations: { 上海: { ...SHANGHAI } },
		},
		{
			note: {
				path: "2024-01-01.md",
				frontmatter: { 日期: "2024-01-01", 地点: "上海" },
			},
		},
	);
	assert.ok(file);

	// 先在预报窗口内填充，生成 provisional 来源记录。
	const internals = plugin as unknown as PluginInternals;
	assert.equal(await internals.runFill(file, false), "success");
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
	const meta = vault.frontmatter(file.path)["diary_weather_meta"] as Record<
		string,
		unknown
	>;
	assert.equal((meta.weather as Record<string, unknown>).state, "provisional");

	// 进入归档资格后，通过真实命令入口更新。
	clock.advance(6 * DAY_MS);
	const command = commandsOf(plugin).find(
		(entry) => entry.id === "update-current-note-archived-weather",
	);
	assert.ok(command?.checkCallback);
	assert.equal(command.checkCallback(false), true);
	await until(
		() => vault.frontmatter(file.path)["天气"] === "晴（1~5℃）",
		"command-driven archive update",
	);

	const updated = vault.frontmatter(file.path)["diary_weather_meta"] as Record<
		string,
		unknown
	>;
	const weather = updated.weather as Record<string, unknown>;
	assert.equal(weather.state, "historical-model");
	assert.equal(weather.value, "晴（1~5℃）");
	assert.ok(requests.weatherCalls().some((url) => url.includes("archive-api")));
});

test("provenance settings default off and persist with unknown keys intact", async () => {
	assert.equal(DEFAULT_SETTINGS.provenanceEnabled, false);
	assert.equal(DEFAULT_SETTINGS.provenanceKey, "diary_weather_meta");
	assert.equal(DEFAULT_SETTINGS.autoUpdateWeatherArchive, false);
	assert.equal(DEFAULT_SETTINGS.autoUpdateAqiArchive, false);

	const { plugin, saved } = await createPlugin({
		futureSchema: { keep: true },
	});
	assert.equal(plugin.settings.provenanceEnabled, false);
	plugin.settings.provenanceEnabled = true;
	plugin.settings.provenanceKey = "custom_meta";
	assert.equal(await plugin.saveSettings(), true);
	const persisted = saved.value as Record<string, unknown>;
	assert.equal(persisted.provenanceEnabled, true);
	assert.equal(persisted.provenanceKey, "custom_meta");
	assert.deepEqual(persisted.futureSchema, { keep: true });
});

test("invalid provenance settings are rejected and never persisted", async () => {
	const { plugin, saved } = await createPlugin(null);
	plugin.settings.provenanceEnabled = true;
	plugin.settings.provenanceKey = "天气";
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(saved.value, null);
	assert.ok(
		plugin
			.getSettingsIssues()
			.some((issue) => issue.field === "provenanceKey"),
	);

	plugin.settings.provenanceKey = "__proto__";
	assert.equal(await plugin.saveSettings(), false);
	plugin.settings.provenanceKey = "diary_weather_meta";
	plugin.settings.provenanceEnabled = false;
	plugin.settings.autoUpdateWeatherArchive = true;
	assert.equal(await plugin.saveSettings(), false);
	assert.ok(
		validateSettings(plugin.settings).some(
			(issue) => issue.field === "autoUpdateWeatherArchive",
		),
	);

	plugin.settings.autoUpdateWeatherArchive = false;
	assert.equal(await plugin.saveSettings(), true);
	assert.notEqual(saved.value, null);
});

test("the archive path is a no-op when the feature switches are off", async () => {
	const { plugin, requests, clock, vault, file } = await createPlugin(
		{ savedLocations: { 上海: { ...SHANGHAI } } },
		{
			note: {
				path: "2024-01-01.md",
				frontmatter: { 日期: "2024-01-01", 地点: "上海" },
			},
		},
	);
	assert.ok(file);
	const internals = plugin as unknown as PluginInternals;
	await internals.runFill(file, false);
	clock.advance(6 * DAY_MS);
	const calls = requests.weatherCalls().length;
	const status = await (
		plugin as unknown as {
			runArchiveUpdate(target: TFile): Promise<string>;
		}
	).runArchiveUpdate(file);
	assert.equal(status, "skipped");
	assert.equal(requests.weatherCalls().length, calls);
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
});
