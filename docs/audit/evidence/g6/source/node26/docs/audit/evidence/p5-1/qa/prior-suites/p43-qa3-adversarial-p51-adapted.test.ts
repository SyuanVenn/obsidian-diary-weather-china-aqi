/**
 * New independent QA3 adversarial & counterexample probes for P4.3 final candidate a91af30181cbe5406c5f228cf083cd79d1bb3593.
 * Zero worker test imports; probes new counterexamples beyond worker tests and QA2 9 probes.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal, Notice } from "obsidian";
import type { TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p51-qa/src/main";
import { CURRENT_SETTINGS_SCHEMA } from "/tmp/diary-p51-qa/src/settings";
import type { PluginSettings } from "/tmp/diary-p51-qa/src/settings";
import type { ProvenancePreviewOptions } from "/tmp/diary-p51-qa/src/ui/provenancePreviewModal";
import type { CityLocation, ProvenanceNamespace } from "/tmp/diary-p51-qa/src/types";

import { FakeClock, installWindow } from "/tmp/diary-p51-qa/test/harness/clock";
import { deferred } from "/tmp/diary-p51-qa/test/harness/deferred";
import type { Deferred } from "/tmp/diary-p51-qa/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "/tmp/diary-p51-qa/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p51-qa/test/harness/syntheticVault";

const DAY_MS = 86_400_000;
const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const META = "diary_weather_meta";
const WEATHER = "晴（1~10℃）";
const AQI = "50（优）";

interface WriteGate {
	readonly started: Deferred<void>;
	readonly release: Deferred<void>;
}

interface DiskHarness {
	readonly writes: PluginSettings[];
	readonly calls: number;
	blockCall(callNumber: number): WriteGate;
	failCall(callNumber: number): void;
	save(data: unknown): Promise<void>;
}

function createDisk(): DiskHarness {
	const state = {
		writes: [] as PluginSettings[],
		calls: 0,
		failCalls: new Set<number>(),
		blockCalls: new Map<number, WriteGate>(),
	};
	return {
		get writes() {
			return state.writes;
		},
		get calls() {
			return state.calls;
		},
		blockCall(callNumber) {
			const gate: WriteGate = {
				started: deferred<void>(),
				release: deferred<void>(),
			};
			state.blockCalls.set(callNumber, gate);
			return gate;
		},
		failCall(callNumber) {
			state.failCalls.add(callNumber);
		},
		async save(data) {
			const call = ++state.calls;
			const gate = state.blockCalls.get(call);
			if (gate) {
				state.blockCalls.delete(call);
				gate.started.resolve();
				await gate.release.promise;
			}
			if (state.failCalls.has(call)) {
				throw new Error(`mock disk error on call ${call}`);
			}
			state.writes.push(structuredClone(data) as PluginSettings);
		},
	};
}

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	commands: Array<{ id: string; checkCallback?: (checking: boolean) => boolean }>;
	lastCommittedSettings: PluginSettings;
	pendingRetryPatch: Record<string, unknown>;
}

const BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1816670,
};

const SHENZHEN: CityLocation = {
	name: "深圳",
	lat: 22.5431,
	lon: 114.0579,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1795565,
};

const LEGACY_RAW = {
	defaultCity: "上海",
	savedLocations: { 上海: { ...SHANGHAI } },
};

async function createPluginHarness(
	loaded: unknown,
	options: {
		disk?: DiskHarness;
		files?: Record<string, Record<string, unknown>>;
		activePath?: string;
		clockMs?: number;
	} = {},
) {
	const clock = new FakeClock(options.clockMs ?? CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		if (url.includes("archive-api")) {
			return { json: weatherResponse(date, { tmax: 5, tmin: 1.2 }) };
		}
		return { json: weatherResponse(date) };
	};
	const vault = new SyntheticVault();
	let activeFile: TFile | null = null;
	if (options.files) {
		for (const [path, fm] of Object.entries(options.files)) {
			const f = vault.createFile(path, fm);
			if (!options.activePath || path === options.activePath) {
				activeFile = activeFile ?? f;
			}
		}
	}
	const app = vault.createApp(activeFile);
	const disk = options.disk ?? createDisk();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () =>
		loaded === null ? null : structuredClone(loaded);
	internals.saveData = (data) => disk.save(data);
	Notice.instances = [];
	await plugin.onload();
	return { plugin, internals, disk, vault, app, clock, requests, activeFile };
}

test("QA3-1: invalid draft validation in saveSettings and saveCityChoice does NOT stage pendingRetryPatch into live prematurely", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
	const writesBefore = disk.writes.length;

	// Fail initial edit -> live reverts to 日期, pendingRetryPatch holds D1
	disk.failCall(disk.calls + 1);
	plugin.settings.dateKey = "D1";
	await assert.rejects(plugin.saveSettings(), /mock disk error/);
	assert.equal(plugin.settings.dateKey, "日期");
	assert.equal(internals.pendingRetryPatch.dateKey, "D1");

	// Invalid draft via saveSettings() (empty weatherKey) -> must return false and NOT stage D1 into live
	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(plugin.settings.dateKey, "日期", "invalid saveSettings must not stage pendingRetryPatch into live");
	assert.equal(internals.pendingRetryPatch.dateKey, "D1", "pendingRetryPatch must stay intact");
	assert.equal(disk.writes.length, writesBefore);

	// Invalid draft via saveCityChoice() (empty weatherKey) -> must return false and NOT stage D1 into live
	assert.equal(await plugin.saveCityChoice(BEIJING, false), false);
	assert.equal(plugin.settings.dateKey, "日期", "invalid saveCityChoice must not stage pendingRetryPatch into live");
	assert.equal(internals.pendingRetryPatch.dateKey, "D1");
	assert.equal(disk.writes.length, writesBefore);

	// Invalid draft by deleting required key -> still no premature staging
	const liveRecord = plugin.settings as unknown as Record<string, unknown>;
	plugin.settings.weatherKey = "天气";
	delete liveRecord.aqiKey;
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(plugin.settings.dateKey, "日期");
	assert.equal(internals.pendingRetryPatch.dateKey, "D1");

	// Restore valid draft -> retry stages and commits D1
	plugin.settings.aqiKey = "AQI";
	assert.equal(await plugin.saveSettings(), true);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.dateKey, "D1");
	assert.equal(last.aqiKey, "AQI");
	assert.equal(plugin.settings.dateKey, "D1");
	assert.equal(internals.lastCommittedSettings.dateKey, "D1");
	assert.equal(internals.pendingRetryPatch.dateKey, undefined);
});

test("QA3-2: failing retry with concurrent newer owner / unrelated commit preserves newer owner and clears no unrelated retry", async () => {
	// Case A: failing s1 while newer s2 owns dateKey + unsaved draft D3 after s2
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(null, { disk });
		const gate1 = disk.blockCall(1);
		disk.failCall(1);

		plugin.settings.dateKey = "D1";
		const s1 = plugin.saveSettings();
		await gate1.started.promise;

		plugin.settings.dateKey = "D2";
		const s2 = plugin.saveSettings();

		// Unsaved live edit D3 after s2 was queued
		plugin.settings.dateKey = "D3";
		gate1.release.resolve();

		await assert.rejects(s1, /mock disk error on call 1/);
		assert.equal(await s2, true);
		assert.equal(disk.writes[0].dateKey, "D2");
		assert.equal(internals.lastCommittedSettings.dateKey, "D2");
		assert.equal(plugin.settings.dateKey, "D3", "unsaved D3 survives s1 failure and s2 commit");
		assert.equal(internals.pendingRetryPatch.dateKey, undefined, "s1 failure must not set stale pendingRetryPatch when s2 owns key");

		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[1].dateKey, "D3");
		assert.equal(internals.lastCommittedSettings.dateKey, "D3");
	}

	// Case B: retry s2 fails while unrelated s3 (diaryFolder) commits -> pendingRetryPatch.dateKey survives s3
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(null, { disk });
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk error on call 1/);

		const gate2 = disk.blockCall(2);
		disk.failCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		await assert.rejects(s2, /mock disk error on call 2/);
		assert.equal(await s3, true);
		assert.equal(disk.writes[0].diaryFolder, "日记");
		assert.equal(disk.writes[0].dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");
		assert.equal(internals.pendingRetryPatch.dateKey, "D1", "unrelated s3 commit must not clear pendingRetryPatch.dateKey");

		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[1].dateKey, "D1");
		assert.equal(disk.writes[1].diaryFolder, "日记");
		assert.equal(plugin.settings.dateKey, "D1");
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
	}
});

test("QA3-3: stale defaultCity retries never resurrect behind fresh saveCityChoice(true) or concurrent defaultCity edit", async () => {
	// Case A: failed defaultCity='广州' -> c2=saveCityChoice(BEIJING, true) FAILS while c3=saveCityChoice(SHENZHEN, true) queued -> SHENZHEN wins and never resurrects 广州
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		disk.failCall(disk.calls + 1);
		plugin.settings.defaultCity = "广州";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);
		assert.equal(plugin.settings.defaultCity, "上海");

		const failCall = disk.calls + 1;
		const gate = disk.blockCall(failCall);
		disk.failCall(failCall);
		const c2 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;
		assert.equal(plugin.settings.defaultCity, "广州");

		const c3 = plugin.saveCityChoice(SHENZHEN, true);
		gate.release.resolve();

		await assert.rejects(c2, /mock disk error/);
		assert.equal(await c3, true);
		assert.equal(internals.lastCommittedSettings.defaultCity, "深圳");
		assert.equal(plugin.settings.defaultCity, "深圳");
		assert.equal(internals.pendingRetryPatch.defaultCity, undefined, "c3 setAsDefault=true must clear stale defaultCity retry");

		plugin.settings.diaryFolder = "Check";
		assert.equal(await plugin.saveSettings(), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "深圳");
		assert.equal(last.diaryFolder, "Check");
	}

	// Case B: failed defaultCity='广州' -> c2=saveCityChoice(BEIJING, true) blocked, concurrent explicit defaultCity='深圳' + saveSettings() -> 深圳 wins
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		disk.failCall(disk.calls + 1);
		plugin.settings.defaultCity = "广州";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		const gate = disk.blockCall(disk.calls + 1);
		const c2 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.defaultCity = "深圳";
		const s3 = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c2, s3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "深圳");
		assert.equal(internals.lastCommittedSettings.defaultCity, "深圳");
		assert.equal(plugin.settings.defaultCity, "深圳");

		plugin.settings.diaryFolder = "Next";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].defaultCity, "深圳");
	}

	// Case C: failed defaultCity='广州' -> saveCityChoice(BEIJING, false) retries defaultCity='广州' without overwriting it with 上海
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		disk.failCall(disk.calls + 1);
		plugin.settings.defaultCity = "广州";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		assert.equal(await plugin.saveCityChoice(BEIJING, false), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "广州");
		assert.ok("北京" in last.cityAliases);
		assert.equal(internals.lastCommittedSettings.defaultCity, "广州");
		assert.equal(plugin.settings.defaultCity, "广州");
	}
});

test("QA3-4: multi-key pendingRetryPatch partial explicit revert + unsaved revert + rollback preIntent failure", async () => {
	// Case A: two keys in pendingRetryPatch (dateKey=D1, weatherKey=W1); retry s3 starts; user explicitly reverts ONLY dateKey='日期' -> weatherKey stays W1, dateKey stays 日期
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(null, { disk });
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		disk.failCall(2);
		plugin.settings.weatherKey = "W1";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		const gate3 = disk.blockCall(3);
		const s3 = plugin.saveSettings();
		await gate3.started.promise;
		assert.equal(plugin.settings.dateKey, "D1");
		assert.equal(plugin.settings.weatherKey, "W1");

		plugin.settings.dateKey = "日期";
		const s4 = plugin.saveSettings();
		gate3.release.resolve();

		assert.deepEqual(await Promise.all([s3, s4]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "日期");
		assert.equal(last.weatherKey, "W1");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.weatherKey, "W1");
		assert.equal(plugin.settings.dateKey, "日期");
		assert.equal(plugin.settings.weatherKey, "W1");

		plugin.settings.diaryFolder = "PartialRevert";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].dateKey, "日期");
		assert.equal(disk.writes[disk.writes.length - 1].weatherKey, "W1");
	}

	// Case B: retry s2 starts, user edits dateKey='日期' in live WITHOUT calling s3; s2 succeeds -> live keeps unsaved '日期', then s3 saves '日期'
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(null, { disk });
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		const gate2 = disk.blockCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;
		plugin.settings.dateKey = "日期";
		gate2.release.resolve();

		assert.equal(await s2, true);
		assert.equal(disk.writes[0].dateKey, "D1");
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "日期", "unsaved user revert must survive s2 completion");

		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[1].dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");
	}

	// Case C: rollback preIntent fails -> rollback fails atomically, newer edit preserved in pendingRetryPatch
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		// Fail dateKey=D1
		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk error/);

		// Edit dateKey=D2 and call rollbackCityCacheMigration while preIntent write fails
		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D2";
		assert.equal(await plugin.rollbackCityCacheMigration(), false);
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 1);
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");
		assert.equal(internals.pendingRetryPatch.dateKey, "D2");

		// Next rollback retries nothing for dateKey (live is baseline), commits v0, then saveSettings retries D2
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
		assert.equal(await plugin.saveSettings(), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.dateKey, "D2");
		assert.equal(last.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	}
});

test("QA3-5: real registered command callbacks + Modal UI cancel/partial-confirm/rollback + reference isolation", async () => {
	const disk = createDisk();
	const notePath = `日记/${DATE}.md`;
	const { plugin, internals, vault, clock } = await createPluginHarness(
		{
			...LEGACY_RAW,
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			unknownNested: { keep: [1, { deep: true }] },
		},
		{
			disk,
			files: {
				[notePath]: {
					地点: "上海",
					天气: WEATHER,
					AQI,
				},
			},
			activePath: notePath,
			clockMs: CLOCK,
		},
	);

	// 1) Mutating nested unknownNested or savedLocations in live must not mutate lastCommittedSettings or disk
	(plugin.settings as unknown as { unknownNested: { keep: unknown[] } }).unknownNested.keep.push("mutated");
	plugin.settings.savedLocations["上海"].lat = 99.99;
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].lat, SHANGHAI.lat);
	assert.equal(
		(internals.lastCommittedSettings as unknown as { unknownNested: { keep: unknown[] } }).unknownNested.keep.length,
		2,
	);
	plugin.settings.savedLocations["上海"].lat = SHANGHAI.lat;

	// 2) Registered command callbacks: checkCallback(true) -> true, checkCallback(false) -> opens Modal
	const adoptCmd = internals.commands.find((c) => c.id === "adopt-legacy-provenance-current-note");
	const rollbackCmd = internals.commands.find((c) => c.id === "rollback-provenance-current-note");
	const removeCmd = internals.commands.find((c) => c.id === "remove-provenance-current-note");
	assert.ok(adoptCmd?.checkCallback);
	assert.ok(rollbackCmd?.checkCallback);
	assert.ok(removeCmd?.checkCallback);
	assert.equal(adoptCmd.checkCallback(true), true);

	const opened: ProvenancePreviewOptions[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal & { options?: ProvenancePreviewOptions }) {
		if (this.options) {
			opened.push(this.options);
		}
	};
	try {
		assert.equal(adoptCmd.checkCallback(false), true);
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(opened.length, 1);
		assert.ok(opened[0].lines.some((line) => line.includes("原始作者与原始来源未知")));

		// Cancel produces zero writes AND P5.1 blocks subsequent confirm on the same cancelled session
		opened[0].onCancel?.();
		await opened[0].onConfirm(["weather"]);
		assert.equal(vault.frontmatter(notePath)[META], undefined);

		// Re-open adoption preview and confirm ONLY weather (unchecking aqi)
		assert.equal(adoptCmd.checkCallback(false), true);
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(opened.length, 2);
		await opened[1].onConfirm(["weather"]);
		const afterAdopt = vault.frontmatter(notePath)[META] as ProvenanceNamespace;
		assert.equal(afterAdopt.weather?.provenanceOrigin, "adopted-match");
		assert.equal(afterAdopt.aqi, undefined);

		// Advance clock past T-6 and run archive update -> observed historical-model with previous=adopted-match
		clock.advance(7 * DAY_MS);
		const file = vault.record(notePath).file;
		assert.equal(await plugin.runArchiveUpdate(file, true), "updated");
		assert.equal(vault.frontmatter(notePath)["天气"], "晴（1~5℃）");

		// Rollback via registered command callback restores old WEATHER and suppresses next auto-update
		assert.equal(rollbackCmd.checkCallback(false), true);
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(opened.length, 3);
		await opened[2].onConfirm(["weather"]);
		assert.equal(vault.frontmatter(notePath)["天气"], WEATHER);
		assert.equal(await plugin.runArchiveUpdate(file, true), "skipped");
		assert.equal(vault.frontmatter(notePath)["天气"], WEATHER);
		assert.ok((vault.frontmatter(notePath)[META] as ProvenanceNamespace).weather?.rollbackSuppressedAt);

		// Remove via registered command callback keeps weather string intact
		assert.equal(removeCmd.checkCallback(false), true);
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(opened.length, 4);
		await opened[3].onConfirm(["weather"]);
		const fmAfterRemove = vault.frontmatter(notePath);
		assert.equal(fmAfterRemove["天气"], WEATHER);
		assert.equal((fmAfterRemove[META] as ProvenanceNamespace).weather, undefined);
	} finally {
		Modal.prototype.open = origOpen;
	}
});
