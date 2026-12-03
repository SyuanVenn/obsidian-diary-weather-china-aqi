/**
 * New independent QA2 adversarial & counterexample probes for P4.3 candidate c647871ecada69e43f8e665843b460483fb02b3c.
 * Zero worker test imports; uses only production source + shared synthetic harness.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as YAML from "yaml";
import { Modal, Notice } from "obsidian";
import type { TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p43-qa3/src/main";
import type { PluginSettings } from "/tmp/diary-p43-qa3/src/settings";
import {
	autoUpdateWeatherNote,
	fillNote,
} from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import {
	isFieldProvenance,
	ownershipOf,
	provenanceOriginIsTrusted,
	readProvenance,
} from "/tmp/diary-p43-qa3/src/core/provenance";
import {
	adoptLegacyFields,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
} from "/tmp/diary-p43-qa3/src/core/provenanceActions";
import type { ProvenanceActionDeps } from "/tmp/diary-p43-qa3/src/core/provenanceActions";
import type { ProvenancePreviewOptions } from "/tmp/diary-p43-qa3/src/ui/provenancePreviewModal";
import type {
	CityLocation,
	CityRecord,
	ProvenanceNamespace,
} from "/tmp/diary-p43-qa3/src/types";
import { cityIdentityKey } from "/tmp/diary-p43-qa3/src/core/cityCache";

import { FakeClock, installWindow } from "/tmp/diary-p43-qa3/test/harness/clock";
import { deferred } from "/tmp/diary-p43-qa3/test/harness/deferred";
import type { Deferred } from "/tmp/diary-p43-qa3/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p43-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p43-qa3/test/harness/syntheticVault";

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
	cacheLocation(
		name: string,
		location: CityLocation,
		version: number,
	): Promise<CityLocation | null>;
	runFill(file: TFile, force: boolean, quiet?: boolean): Promise<string>;
	runArchiveUpdate(file: TFile, quiet?: boolean): Promise<string>;
	lastCommittedSettings: PluginSettings;
	committedBarrierEpoch: number;
	barrierEpochIssued: number;
}

const BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1816670,
};

const GUANGZHOU: CityLocation = {
	name: "广州",
	lat: 23.1291,
	lon: 113.2644,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1809858,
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

function captureOpenedModals(fn: () => void): ProvenancePreviewOptions[] {
	const opened: ProvenancePreviewOptions[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: { options?: ProvenancePreviewOptions }) {
		if (this.options) {
			opened.push(this.options);
		}
	};
	try {
		fn();
	} finally {
		Modal.prototype.open = origOpen;
	}
	return opened;
}

function getCommand(plugin: DiaryWeatherPlugin, id: string) {
	const commands = (
		plugin as unknown as {
			commands: Array<{
				id: string;
				name: string;
				checkCallback?: (checking: boolean) => boolean;
			}>;
		}
	).commands;
	const cmd = commands.find((c) => c.id === id);
	assert.ok(cmd, `missing command ${id}`);
	return cmd;
}

async function flushMicrotasks(ticks = 12): Promise<void> {
	for (let i = 0; i < ticks; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
	await new Promise<void>((resolve) => setTimeout(resolve, 15));
}

/* ========================================================================== */
/* QA2-1 & QA2-2 & QA2-3: 4.7.4(e)/T2 failure recovery, newer edits, revert   */
/* ========================================================================== */

test("QA2-1: 4.7.4(e)/T2 newer edit during EACH failure window (s1 and s2) survives in live, disk/lastCommitted stay distinct, retry persists latest", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(null, { disk });
	const gate1 = disk.blockCall(1);
	const gate2 = disk.blockCall(2);
	disk.failCall(1);
	disk.failCall(2);

	plugin.settings.dateKey = "D1";
	const s1 = plugin.saveSettings();
	await gate1.started.promise;

	// Newer edit during s1's failure window
	plugin.settings.dateKey = "D2";
	plugin.settings.weatherKey = "W2";
	const s2 = plugin.saveSettings();
	gate1.release.resolve();

	await assert.rejects(s1, /mock disk error on call 1/);
	assert.equal(plugin.settings.dateKey, "D2", "s1 must keep newer D2");
	assert.equal(plugin.settings.weatherKey, "W2");

	// Newer edit during s2's failure window
	await gate2.started.promise;
	plugin.settings.dateKey = "D3";
	gate2.release.resolve();

	await assert.rejects(s2, /mock disk error on call 2/);
	assert.equal(disk.writes.length, 0);
	assert.equal(internals.lastCommittedSettings.dateKey, "日期");
	assert.equal(internals.lastCommittedSettings.weatherKey, "天气");
	// dateKey had a newer edit (D3 !== s2's staged D2) -> retained!
	// weatherKey had NO newer edit in s2's window (W2 === s2's staged W2) -> reverted to baseline!
	assert.equal(plugin.settings.dateKey, "D3", "newer edit during s2 survives");
	assert.equal(plugin.settings.weatherKey, "天气", "owned key without newer edit in s2 reverts to baseline");

	// Retry persists BOTH D3 and pendingRetryPatch W2
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	assert.equal(disk.writes[0].dateKey, "D3");
	assert.equal(disk.writes[0].weatherKey, "W2");
	assert.equal(plugin.settings.dateKey, "D3");
	assert.equal(plugin.settings.weatherKey, "W2");
	assert.equal(internals.lastCommittedSettings.dateKey, "D3");
	assert.equal(internals.lastCommittedSettings.weatherKey, "W2");
});

test("QA2-2: explicit user revert during/after failure clears retry intent and writes committed value", async () => {
	// Case A: revert while failed tx was blocked -> revert wins
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(null, { disk });
		const gate = disk.blockCall(1);
		disk.failCall(1);

		plugin.settings.dateKey = "D1";
		const s1 = plugin.saveSettings();
		await gate.started.promise;

		// User explicitly reverts live back to committed value "日期" during s1's window
		plugin.settings.dateKey = "日期";
		gate.release.resolve();
		await assert.rejects(s1, /mock disk error on call 1/);
		assert.equal(plugin.settings.dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");

		// Subsequent unrelated saveSettings must NOT resurrect D1!
		plugin.settings.diaryFolder = "日记";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes.length, 1);
		assert.equal(disk.writes[0].dateKey, "日期");
		assert.equal(disk.writes[0].diaryFolder, "日记");
	}

	// Case B: s1 fails with no newer edit -> pendingRetryPatch holds D1; user starts retry s2, then cancels/reverts while s2 pending
	{
		const disk = createDisk();
		const { plugin } = await createPluginHarness(null, { disk });
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk error on call 1/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate2 = disk.blockCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		// Explicit revert assignment while retry s2 (staging D1 into live) is pending
		plugin.settings.dateKey = "日期";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();
		assert.deepEqual(await Promise.all([s2, s3]), [true, true]);
		assert.equal(disk.writes[0].dateKey, "D1");
		assert.equal(disk.writes[1].dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");
		plugin.settings.diaryFolder = "AfterRevert";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[2].dateKey, "日期", "subsequent save must not resurrect D1");
	}
});

/* ========================================================================== */
/* QA2-3: B1 + B2 + NB2 deeper counterexamples                                 */
/* ========================================================================== */

test("QA2-3: B1 multi-way concurrent saveCityChoice + saveSettings + failed first setAsDefault", async () => {
	// 1) Concurrent saveCityChoice(BEIJING, true) + saveSettings(diaryFolder) + saveCityChoice(GUANGZHOU, false) + saveSettings(weatherTemplate)
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		const gate = disk.blockCall(disk.calls + 1);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s2 = plugin.saveSettings();
		const c2 = plugin.saveCityChoice(GUANGZHOU, false);
		plugin.settings.weatherTemplate = "{{condition}}!";
		const s3 = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c1, s2, c2, s3]), [true, true, true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "北京");
		assert.equal(last.diaryFolder, "日记");
		assert.equal(last.weatherTemplate, "{{condition}}!");
		assert.ok("北京" in last.cityAliases);
		assert.ok("广州" in last.cityAliases);
		assert.equal(plugin.settings.defaultCity, "北京");
		assert.equal(internals.lastCommittedSettings.defaultCity, "北京");
	}

	// 2) Failed first saveCityChoice(BEIJING, true) + concurrent saveSettings + saveCityChoice(GUANGZHOU, false) -> defaultCity stays 上海
	{
		const disk = createDisk();
		const { plugin } = await createPluginHarness(LEGACY_RAW, { disk });
		const failCall = disk.calls + 1;
		const gate = disk.blockCall(failCall);
		disk.failCall(failCall);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s2 = plugin.saveSettings();
		const c2 = plugin.saveCityChoice(GUANGZHOU, false);
		gate.release.resolve();

		await assert.rejects(c1, /mock disk error/);
		assert.deepEqual(await Promise.all([s2, c2]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "上海");
		assert.equal(last.diaryFolder, "日记");
		assert.ok("广州" in last.cityAliases);
		assert.equal("北京" in last.cityAliases, false);
	}
});

test("QA2-4: B2 mixed valid + invalid live drafts, pre-intent failure, barrier failure, and deferred migration conflicts", async () => {
	// 1) Mixed valid (diaryFolder='Valid') + invalid (weatherKey='') in live during rollback -> valid saved, invalid untouched and not persisted
	{
		const disk = createDisk();
		const { plugin } = await createPluginHarness(LEGACY_RAW, { disk });
		plugin.settings.diaryFolder = "Valid";
		plugin.settings.weatherKey = "";
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.diaryFolder, "Valid");
		assert.equal(last.weatherKey, "天气");
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.equal(plugin.settings.weatherKey, "");
	}

	// 2) Pre-intent succeeds, rollback barrier saveData fails -> pre-intent committed, cache stays v1+backup, retry rollback succeeds
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		plugin.settings.diaryFolder = "Draft1";
		// load wrote call 1; preIntent is call 2; rollback barrier is call 3
		disk.failCall(3);
		assert.equal(await plugin.rollbackCityCacheMigration(), false);
		assert.equal(internals.lastCommittedSettings.diaryFolder, "Draft1");
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 1);
		assert.ok(internals.lastCommittedSettings.cityCacheBackup);
		assert.equal(internals.committedBarrierEpoch, 0);
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
		assert.equal(internals.lastCommittedSettings.cityCacheBackup, null);
	}

	// 3) Pre-intent fails at saveData -> rollback returns false, cache stays v1+backup, diaryFolder saved in pendingRetryPatch
	{
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });
		plugin.settings.diaryFolder = "Draft1";
		disk.failCall(2); // preIntent fails
		assert.equal(await plugin.rollbackCityCacheMigration(), false);
		assert.equal(internals.lastCommittedSettings.diaryFolder, "");
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 1);
		assert.equal(plugin.settings.diaryFolder, "", "owned preIntent reverted to baseline on failure");
		// Retry saveSettings persists Draft1
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].diaryFolder, "Draft1");
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
	}

	// 4) Deferred migration conflict notice + stale pure auto-cache vs pre-barrier explicit replay
	{
		const existing: CityRecord = {
			provider: "open-meteo-geocoding",
			providerId: 999,
			name: "上海",
			lat: 30,
			lon: 120,
			timezone: "Asia/Shanghai",
		};
		const key = cityIdentityKey(existing);
		const raw = {
			savedLocations: {
				上海: { ...SHANGHAI },
				北京: { ...BEIJING },
			},
			cityRecords: { [key]: existing },
			cityAliases: { 上海: key },
		};
		const disk = createDisk();
		disk.failCall(1); // load migration fails
		const { plugin, internals } = await createPluginHarness(raw, { disk });
		assert.deepEqual(plugin.getCityCacheMigrationConflicts(), [], "no conflict published on failed load");
		plugin.settings.dateKey = "D1";
		// First saveSettings migrates & succeeds, publishing conflict once
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(plugin.getCityCacheMigrationConflicts().length, 1);
		// Second saveSettings does not duplicate conflict notice
		plugin.settings.dateKey = "D2";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(plugin.getCityCacheMigrationConflicts().length, 1);

		// Pre-barrier explicit saveSettings vs stale auto-cache:
		const gate = disk.blockCall(disk.calls + 1);
		plugin.settings.diaryFolder = "PreBarrier";
		const sPre = plugin.saveSettings();
		await gate.started.promise;
		const staleVer = plugin.getSettingsVersion();
		const rb = plugin.rollbackCityCacheMigration();
		const autoStale = internals.cacheLocation("广州", GUANGZHOU, staleVer);
		gate.release.resolve();

		assert.deepEqual(await Promise.all([sPre, rb]), [true, true]);
		assert.equal(await autoStale, null, "stale auto-cache after barrier skips");
		assert.equal(disk.writes[disk.writes.length - 1].diaryFolder, "PreBarrier");
		assert.equal(disk.writes[disk.writes.length - 1].cityCacheVersion, 0);
	}
});

test("QA2-5: NB2 cacheLocation never returns mutable alias to lastCommittedSettings or live", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(LEGACY_RAW, { disk });

	// 1) Hit via this.settings
	const fromLive = await internals.cacheLocation("上海", { ...SHANGHAI }, plugin.getSettingsVersion());
	assert.ok(fromLive);
	fromLive.lat = 11.11;
	assert.equal(plugin.settings.savedLocations["上海"].lat, SHANGHAI.lat);
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].lat, SHANGHAI.lat);

	// 2) Fallback hit via lastCommittedSettings
	plugin.settings.savedLocations = {};
	const fromCommitted = await internals.cacheLocation("上海", { ...SHANGHAI }, plugin.getSettingsVersion());
	assert.ok(fromCommitted);
	fromCommitted.lat = 22.22;
	fromCommitted.timezone = "UTC";
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].lat, SHANGHAI.lat);
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].timezone, "Asia/Shanghai");

	// 3) Fresh miss write: mutate input AND returned value
	const input: CityLocation = { ...BEIJING };
	const promise = internals.cacheLocation("北京", input, plugin.getSettingsVersion());
	input.lat = 0;
	const written = await promise;
	assert.ok(written);
	written.lat = -90;
	assert.equal(internals.lastCommittedSettings.savedLocations["北京"].lat, BEIJING.lat);
	assert.equal(plugin.settings.savedLocations["北京"].lat, BEIJING.lat);
});

/* ========================================================================== */
/* QA2-6 & QA2-7: B3 adoption + B4 rollback deep counterexamples              */
/* ========================================================================== */

test("QA2-6: B3 deferred hash/fetch changes, partial selection, untrusted missing markers, and processFrontMatter throw", async () => {
	// 1) Deferred hash: mutating provenanceKey/weatherKey/dateFormat/provenanceEnabled during FIRST hash await blocks preview
	for (const mutate of [
		(s: PluginSettings) => { s.provenanceEnabled = false; },
		(s: PluginSettings) => { s.weatherKey = "天气2"; },
		(s: PluginSettings) => { s.provenanceKey = "other_meta"; },
		(s: PluginSettings) => { s.dateFormat = "YYYY/MM/DD"; },
		(s: PluginSettings) => { s.weatherTemplate = "{{condition}}!"; },
		(s: PluginSettings) => { s.savedLocations["上海"].timezone = "UTC"; },
	]) {
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airQualityResponse(DATE) : weatherResponse(DATE),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海", 天气: WEATHER });
		const settings = testSettings({ provenanceEnabled: true });
		const hashGate = deferred<string>();
		const deps: ProvenanceActionDeps = {
			app: vault.createApp(file),
			settings,
			getSettingsVersion: () => 1, // deliberately unchanged!
			now: () => new Date(clock.now()).toISOString(),
			hash: async () => hashGate.promise,
		};
		const p = previewLegacyAdoption(deps, file);
		await new Promise<void>((r) => setImmediate(r));
		mutate(settings);
		hashGate.resolve("a".repeat(64));
		const res = await p;
		assert.notEqual(res.status, "ready", "settings mutation during hash must block preview even without version bump");
		assert.equal(vault.frontmatter(file.path)[META], undefined);
	}

	// 2) Partial adoption preserves existing valid AQI record & unknown nested keys; processFrontMatter throw leaves note intact
	{
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airQualityResponse(DATE) : weatherResponse(DATE),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海" });
		const app = vault.createApp(file);
		const settings = testSettings({ provenanceEnabled: true });
		const fillDeps: FillDeps = {
			app,
			settings,
			cacheLocation: async (_n, loc) => loc,
			getSettingsVersion: () => 1,
		};
		// First populate AQI only via partial failure
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse(DATE) };
			throw new Error("weather down");
		};
		await fillNote(fillDeps, file, false);
		const fmWithAqi = vault.frontmatter(file.path);
		const nsWithAqi = fmWithAqi[META] as ProvenanceNamespace;
		nsWithAqi.unknownTop = { nested: "keep" };
		vault.setFrontmatter(file.path, { ...fmWithAqi, 天气: WEATHER, [META]: nsWithAqi });

		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airQualityResponse(DATE) : weatherResponse(DATE),
		});
		const actionDeps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => 1,
			now: () => new Date(clock.now()).toISOString(),
		};
		const prev = await previewLegacyAdoption(actionDeps, file);
		assert.equal(prev.status, "ready");
		if (prev.status !== "ready") return;

		// Throw in processFrontMatter -> zero mutation & failed status
		const origPfm = app.fileManager.processFrontMatter;
		app.fileManager.processFrontMatter = async () => {
			throw new Error("disk full");
		};
		const beforeThrow = structuredClone(vault.frontmatter(file.path));
		const failed = await adoptLegacyFields(actionDeps, file, prev.preview, { weather: true });
		assert.equal(failed.status, "failed");
		assert.deepEqual(vault.frontmatter(file.path), beforeThrow);
		app.fileManager.processFrontMatter = origPfm;

		// Succeed -> adopted weather, preserved AQI record & unknownTop, and no old value/date/location mutation
		const ok = await adoptLegacyFields(actionDeps, file, prev.preview, { weather: true });
		assert.equal(ok.status, "adopted");
		const after = vault.frontmatter(file.path);
		const nsAfter = after[META] as ProvenanceNamespace;
		assert.equal(nsAfter.weather?.provenanceOrigin, "adopted-match");
		assert.ok(nsAfter.aqi);
		assert.deepEqual(nsAfter.unknownTop, { nested: "keep" });
		assert.equal(after.天气, WEATHER);
		assert.equal(after.AQI, AQI);
	}

	// 3) Adopted-match missing adoptedAt/matchedAgainst stays untrusted
	{
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airQualityResponse(DATE) : weatherResponse(DATE),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海", 天气: WEATHER });
		const app = vault.createApp(file);
		const settings = testSettings({ provenanceEnabled: true, autoUpdateWeatherArchive: true });
		const actionDeps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => 1,
			now: () => new Date(clock.now()).toISOString(),
		};
		const prev = await previewLegacyAdoption(actionDeps, file);
		assert.equal(prev.status, "ready");
		if (prev.status !== "ready") return;
		await adoptLegacyFields(actionDeps, file, prev.preview, { weather: true });
		const fm = vault.frontmatter(file.path);
		const ns = structuredClone(fm[META]) as ProvenanceNamespace;
		delete ns.weather?.adoptedAt;
		vault.setFrontmatter(file.path, { ...fm, [META]: ns });
		assert.equal(isFieldProvenance(ns.weather), true);
		assert.equal(provenanceOriginIsTrusted(ns.weather!), false);
		assert.equal(ownershipOf(ns.weather, WEATHER, "天气").kind, "user");
		clock.advance(6 * DAY_MS);
		const reqBefore = requests.calls.length;
		const fillDeps: FillDeps = {
			app,
			settings,
			cacheLocation: async (_n, loc) => loc,
			getSettingsVersion: () => 1,
		};
		assert.equal((await autoUpdateWeatherNote(fillDeps, file)).status, "skipped");
		assert.equal(requests.calls.length, reqBefore, "untrusted adopted-match triggers zero requests");
	}
});

test("QA2-7: B4 rollback custom dateFormat, YAMLDate UTC alignment, concurrent lock across adoption/archive/rollback, and throw safety", async () => {
	// 1) Custom dateFormat YYYY年MM月DD日 from basename (no 日期 frontmatter) + rename during modal
	{
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("archive-api")
				? weatherResponse(startDateOf(url), { tmax: 5, tmin: 1.2 })
				: url.includes("air-quality")
					? airQualityResponse(startDateOf(url))
					: weatherResponse(startDateOf(url)),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile("2024年01月01日.md", { 地点: "上海" });
		const app = vault.createApp(file);
		const settings = testSettings({
			dateFormat: "YYYY年MM月DD日",
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
		});
		const fillDeps: FillDeps = {
			app,
			settings,
			cacheLocation: async (_n, loc) => loc,
			getSettingsVersion: () => 1,
		};
		assert.equal((await fillNote(fillDeps, file, false)).status, "success");
		clock.advance(6 * DAY_MS);
		assert.equal((await autoUpdateWeatherNote(fillDeps, file)).status, "updated");

		const actionDeps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => 1,
			now: () => new Date(clock.now()).toISOString(),
		};
		const prev = previewProvenanceRollback(actionDeps, file);
		assert.equal(prev.status, "ready");
		if (prev.status !== "ready") return;

		// Change dateFormat without bumping settingsVersion -> conflict
		settings.dateFormat = "YYYY-MM-DD";
		assert.equal((await rollbackProvenanceFields(actionDeps, file, prev.preview, { weather: true })).status, "conflict");
		settings.dateFormat = "YYYY年MM月DD日";

		// Rename file to different date -> conflict
		vault.renameFile(file.path, "2024年01月02日.md");
		assert.equal((await rollbackProvenanceFields(actionDeps, file, prev.preview, { weather: true })).status, "conflict");
		vault.renameFile(file.path, "2024年01月01日.md");

		// processFrontMatter throw -> failed, zero mutation
		const beforeThrow = structuredClone(vault.frontmatter(file.path));
		const origPfm = app.fileManager.processFrontMatter;
		app.fileManager.processFrontMatter = async () => {
			throw new Error("write fail");
		};
		assert.equal((await rollbackProvenanceFields(actionDeps, file, prev.preview, { weather: true })).status, "failed");
		assert.deepEqual(vault.frontmatter(file.path), beforeThrow);
		app.fileManager.processFrontMatter = origPfm;

		// Clean rollback succeeds & YAML Date round-trip
		vault.setFrontmatter(file.path, { ...beforeThrow, 日期: new Date("2024-01-01T00:00:00.000Z") });
		const prev2 = previewProvenanceRollback(actionDeps, file);
		assert.equal(prev2.status, "ready");
		if (prev2.status !== "ready") return;
		const applied = await rollbackProvenanceFields(actionDeps, file, prev2.preview, { weather: true });
		assert.equal(applied.status, "applied");
		assert.equal(vault.frontmatter(file.path).天气, WEATHER);
		const dumped = YAML.stringify(vault.frontmatter(file.path));
		const reparsed = YAML.parse(dumped) as Record<string, unknown>;
		assert.equal(readProvenance(reparsed, META).kind, "plugin");
		assert.equal(previewProvenanceRemoval(actionDeps, file).status, "ready");
	}

	// 2) File lock across adoption preview/confirm, archive update, and rollback/removal
	{
		const h = await createPluginHarness(
			{
				...LEGACY_RAW,
				provenanceEnabled: true,
				autoUpdateWeatherArchive: true,
				settingsSchemaVersion: 1,
				cityCacheVersion: 1,
			},
			{
				files: { "2024-01-01.md": { 日期: DATE, 地点: "上海" } },
				activePath: "2024-01-01.md",
			},
		);
		assert.equal(await h.internals.runFill(h.activeFile!, false), "success");
		h.clock.advance(6 * DAY_MS);
		assert.equal(await h.internals.runArchiveUpdate(h.activeFile!), "updated");

		const rollbackCmd = getCommand(h.plugin, "rollback-provenance-current-note");
		const modals = captureOpenedModals(() => {
			rollbackCmd.checkCallback?.(false);
		});
		assert.equal(modals.length, 1);

		// While adoption preview holds file lock on activeFile, confirmRollback is rejected as busy!
		const adoptGate = deferred<{ json: unknown }>();
		const origHandler = h.requests.handler;
		h.requests.handler = async () => adoptGate.promise;
		// Add legacy AQI field only so adoption preview fetches AQI and holds lock
		const fm = h.vault.frontmatter("2024-01-01.md");
		const ns = structuredClone(fm[META]) as ProvenanceNamespace;
		delete ns.aqi;
		h.vault.setFrontmatter("2024-01-01.md", { ...fm, [META]: ns });

		const adopting = h.plugin.runAdoptionPreview(h.activeFile!);
		await flushMicrotasks();
		await modals[0].onConfirm(["weather"]);
		assert.ok(Notice.instances.some((n) => String(n.message).includes("正在处理中")));
		// Weather must not be rolled back while lock is held
		assert.equal(h.vault.frontmatter("2024-01-01.md").天气, "晴（1~5℃）");
		h.requests.handler = origHandler;
		adoptGate.reject(new Error("cancelled"));
		await adopting;
	}
});

test("QA2-8: removal throw safety, simultaneous settings+city migration interleaving, and negative-TZ YAMLDate rollback", async () => {
	// 1) removeProvenanceFields processFrontMatter throw -> zero writes, truthful failed
	{
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airQualityResponse(DATE) : weatherResponse(DATE),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海" });
		const app = vault.createApp(file);
		const settings = testSettings({ provenanceEnabled: true });
		await fillNote(
			{ app, settings, cacheLocation: async (_n, l) => l, getSettingsVersion: () => 1 },
			file,
			false,
		);
		const actionDeps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => 1,
		};
		const prev = previewProvenanceRemoval(actionDeps, file);
		assert.equal(prev.status, "ready");
		if (prev.status !== "ready") return;
		const before = structuredClone(vault.frontmatter(file.path));
		app.fileManager.processFrontMatter = async () => {
			throw new Error("rm fail");
		};
		const res = await removeProvenanceFields(actionDeps, file, prev.preview, { weather: true });
		assert.equal(res.status, "failed");
		assert.deepEqual(vault.frontmatter(file.path), before);
	}

	// 2) Simultaneous settingsSchemaVersion=0 and cityCacheVersion=0 migration with dangerous/unknown keys -> single saveData
	{
		const raw = {
			...JSON.parse('{"__proto__":{"polluted":true},"constructor":{"c":1}}'),
			savedLocations: { 上海: { ...SHANGHAI } },
			unknownObj: { deep: [1, 2, { x: "ok" }] },
		};
		const disk = createDisk();
		const { plugin, internals } = await createPluginHarness(raw, { disk });
		assert.equal(disk.writes.length, 1, "both migrations commit in a single saveData");
		assert.equal(disk.writes[0].settingsSchemaVersion, 1);
		assert.equal(disk.writes[0].cityCacheVersion, 1);
		assert.ok(disk.writes[0].cityCacheBackup);
		assert.equal(plugin.settings.settingsSchemaVersion, 1);
		assert.equal(internals.lastCommittedSettings.settingsSchemaVersion, 1);
		assert.deepEqual(
			(disk.writes[0] as unknown as Record<string, unknown>).unknownObj,
			{ deep: [1, 2, { x: "ok" }] },
		);
		assert.equal(({} as Record<string, unknown>).polluted, undefined);
	}

	// 3) YAMLDate parsed from YAML string (`日期: 2024-01-01`) works with rollback
	{
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url) => ({
			json: url.includes("archive-api")
				? weatherResponse(startDateOf(url), { tmax: 5, tmin: 1.2 })
				: url.includes("air-quality")
					? airQualityResponse(startDateOf(url))
					: weatherResponse(startDateOf(url)),
		});
		const vault = new SyntheticVault();
		const parsed = YAML.parse("日期: 2024-01-01\n地点: 上海\n") as Record<string, unknown>;
		const file = vault.createFile(`${DATE}.md`, parsed);
		const app = vault.createApp(file);
		const settings = testSettings({ provenanceEnabled: true, autoUpdateWeatherArchive: true });
		const fillDeps: FillDeps = {
			app,
			settings,
			cacheLocation: async (_n, l) => l,
			getSettingsVersion: () => 1,
		};
		assert.equal((await fillNote(fillDeps, file, false)).status, "success");
		clock.advance(6 * DAY_MS);
		assert.equal((await autoUpdateWeatherNote(fillDeps, file)).status, "updated");

		// Replace 日期 with an actual Date object (as some YAML 1.1 parsers produce for `2024-01-01`)
		const fm = vault.frontmatter(file.path);
		vault.setFrontmatter(file.path, { ...fm, 日期: new Date("2024-01-01T00:00:00.000Z") });
		const actionDeps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => 1,
			now: () => new Date(clock.now()).toISOString(),
		};
		const prev = previewProvenanceRollback(actionDeps, file);
		assert.equal(prev.status, "ready");
		if (prev.status !== "ready") return;
		const res = await rollbackProvenanceFields(actionDeps, file, prev.preview, { weather: true });
		assert.equal(res.status, "applied");
		assert.equal(vault.frontmatter(file.path).天气, WEATHER);
	}
});

test("QA2-9: concurrent unrelated saveSettings during in-flight pendingRetryPatch retry must NOT revert retry or desync live", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(null, { disk });
	disk.failCall(1);
	plugin.settings.dateKey = "D1";
	await assert.rejects(plugin.saveSettings(), /mock disk error on call 1/);
	assert.equal(plugin.settings.dateKey, "日期");

	// Start retry s2 (carries pendingRetryPatch.dateKey = "D1") and block at saveData call 2
	const gate2 = disk.blockCall(2);
	const s2 = plugin.saveSettings();
	await gate2.started.promise;

	// While s2 is pending, edit an UNRELATED key diaryFolder and call s3
	plugin.settings.diaryFolder = "日记";
	const s3 = plugin.saveSettings();
	gate2.release.resolve();

	assert.deepEqual(await Promise.all([s2, s3]), [true, true]);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.diaryFolder, "日记");
	assert.equal(last.dateKey, "D1", "unrelated saveSettings during pending retry must NOT revert D1 to 日期");
	assert.equal(internals.lastCommittedSettings.dateKey, "D1");
	assert.equal(plugin.settings.dateKey, "D1");
});
