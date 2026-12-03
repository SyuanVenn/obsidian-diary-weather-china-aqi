import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "../src/main";
import {
	CURRENT_SETTINGS_SCHEMA,
	DEFAULT_SETTINGS,
} from "../src/settings";
import type { PluginSettings } from "../src/settings";
import {
	describeSettingsMigrationIssue,
	planSettingsMigration,
} from "../src/core/settingsMigration";
import { cityIdentityKey } from "../src/core/cityCache";
import type { CityLocation, CityRecord } from "../src/types";
import { deferred } from "./harness/deferred";
import type { Deferred } from "./harness/deferred";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	cacheLocation(
		name: string,
		location: CityLocation,
		version: number,
	): Promise<CityLocation | null>;
	lastCommittedSettings: PluginSettings;
}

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
	const newGate = (): WriteGate => ({
		started: deferred<void>(),
		release: deferred<void>(),
	});
	return {
		get writes() {
			return state.writes;
		},
		get calls() {
			return state.calls;
		},
		blockCall(callNumber) {
			const gate = newGate();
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
				throw new Error("mock disk failure");
			}
			state.writes.push(structuredClone(data) as PluginSettings);
		},
	};
}

const SHANGHAI = {
	name: "上海",
	lat: 31.2222,
	lon: 121.4581,
	timezone: "Asia/Shanghai",
};

const BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
};

const LEGACY_RAW = {
	defaultCity: "上海",
	savedLocations: { 上海: { ...SHANGHAI } },
};

async function createPlugin(
	loaded: unknown,
	disk: DiskHarness = createDisk(),
): Promise<{ plugin: DiaryWeatherPlugin; disk: DiskHarness; vault: SyntheticVault }> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () =>
		loaded === null ? null : structuredClone(loaded);
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();
	return { plugin, disk, vault };
}

function baseSettings(): PluginSettings {
	return {
		...DEFAULT_SETTINGS,
		savedLocations: {},
		cityRecords: {},
		cityAliases: {},
	};
}

/* -------------------------------------------------------------------------- */
/* Pure migration plan                                                        */
/* -------------------------------------------------------------------------- */

test("planSettingsMigration is pure and idempotent", () => {
	const original = {
		...baseSettings(),
		settingsSchemaVersion: 0,
		futureTop: { keep: true },
	} as PluginSettings & { futureTop: unknown };
	const plan = planSettingsMigration(original);
	assert.equal(plan.changed, true);
	assert.equal(plan.status, "migrated");
	assert.equal(plan.fromVersion, 0);
	assert.equal(plan.next.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(
		(original as unknown as Record<string, unknown>).settingsSchemaVersion,
		0,
		"input must not be mutated",
	);
	assert.deepEqual(
		(plan.next as unknown as Record<string, unknown>).futureTop,
		{ keep: true },
		"unknown keys survive",
	);

	const again = planSettingsMigration(plan.next);
	assert.equal(again.changed, false);
	assert.equal(again.status, "current");
	assert.equal(again.next, plan.next, "no second save for a current schema");

	const future = planSettingsMigration({
		...baseSettings(),
		settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA + 1,
	});
	assert.equal(future.changed, false);
	assert.equal(future.status, "future");
	assert.match(describeSettingsMigrationIssue(future) ?? "", /更新版本/);

	for (const bad of [-1, 1.5, "1", null]) {
		const invalid = planSettingsMigration({
			...baseSettings(),
			settingsSchemaVersion: bad as unknown as number,
		});
		assert.equal(invalid.changed, false);
		assert.equal(invalid.status, "invalid");
		assert.ok(describeSettingsMigrationIssue(invalid));
	}
});

/* -------------------------------------------------------------------------- */
/* Load / reload / failure                                                    */
/* -------------------------------------------------------------------------- */

test("load migrates an old config once and reload writes nothing", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin({ defaultCity: "北京" }, disk);

	assert.equal(plugin.settings.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(disk.writes.length, 1, "exactly one migration write");
	assert.equal(disk.writes[0].settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(disk.writes[0].cityCacheVersion, 0);
	assert.equal(disk.writes[0].cityCacheBackup, null);

	const disk2 = createDisk();
	const { plugin: reloaded } = await createPlugin(disk.writes[0], disk2);
	assert.equal(reloaded.settings.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(disk2.writes.length, 0, "current schema must not be written again");
});

test("city and settings migrations share one write and preserve unknown keys", async () => {
	// Object literal `__proto__:` is special syntax, so build the dangerous own
	// key through JSON parsing + spread (the same shape a real data.json has).
	const raw = {
		...LEGACY_RAW,
		futureSchema: { keep: true },
		...JSON.parse('{"__proto__":{"polluted":true}}'),
	};
	const disk = createDisk();
	const { plugin } = await createPlugin(raw, disk);

	assert.equal(disk.writes.length, 1);
	const write = disk.writes[0];
	assert.equal(write.cityCacheVersion, 1);
	assert.ok(write.cityCacheBackup, "version 1 always carries a backup");
	assert.equal(write.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.ok("上海" in write.cityAliases);
	assert.deepEqual(
		(write as unknown as Record<string, unknown>).futureSchema,
		{ keep: true },
	);
	const descriptor = Object.getOwnPropertyDescriptor(write, "__proto__");
	assert.ok(descriptor, "dangerous top-level keys stay own data properties");
	assert.equal(Object.getPrototypeOf(write), Object.prototype);

	const disk2 = createDisk();
	await createPlugin(write, disk2);
	assert.equal(disk2.writes.length, 0);
});

test("a future or invalid settings schema is reported, not downgraded or written", async () => {
	for (const loaded of [
		{ settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA + 1, dateKey: "日期" },
		{ settingsSchemaVersion: -3 },
		{ settingsSchemaVersion: 1.5 },
	]) {
		const disk = createDisk();
		const { plugin } = await createPlugin(loaded, disk);
		assert.equal(disk.writes.length, 0);
		assert.ok(
			plugin
				.getSettingsIssues()
				.some((issue) => issue.field === "settingsSchemaVersion"),
			JSON.stringify(loaded),
		);
		assert.equal(await plugin.saveSettings(), false);
		assert.equal(disk.writes.length, 0, "never overwrite a newer config");
	}
});

test("failed load migration keeps the original config and retries on the next save", async () => {
	const disk = createDisk();
	disk.failCall(1);
	const { plugin } = await createPlugin(LEGACY_RAW, disk);

	assert.equal(disk.writes.length, 0);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.settingsSchemaVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "cityCache"),
	);

	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	const write = disk.writes[0];
	assert.equal(write.cityCacheVersion, 1);
	assert.ok(write.cityCacheBackup);
	assert.equal(write.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(write.diaryFolder, "日记");
});

/* -------------------------------------------------------------------------- */
/* F11: conflicts only after a committed write                                */
/* -------------------------------------------------------------------------- */

test("migration conflicts are not published until the write succeeds (F11)", async () => {
	const existing: CityRecord = {
		provider: "open-meteo-geocoding",
		providerId: 999,
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	};
	const existingKey = cityIdentityKey(existing);
	const raw = {
		dateKey: "",
		savedLocations: { 上海: { ...SHANGHAI } },
		cityRecords: { [existingKey]: existing },
		cityAliases: { 上海: existingKey },
	};
	const disk = createDisk();
	const { plugin } = await createPlugin(raw, disk);
	assert.deepEqual(plugin.getCityCacheMigrationConflicts(), []);

	plugin.settings.dateKey = "日期";
	disk.failCall(1);
	await assert.rejects(plugin.saveSettings(), /mock disk failure/);
	assert.deepEqual(
		plugin.getCityCacheMigrationConflicts(),
		[],
		"failed write must not present conflicts as committed",
	);

	assert.equal(await plugin.saveSettings(), true);
	assert.ok(
		plugin
			.getCityCacheMigrationConflicts()
			.some((conflict) => conflict.includes("上海")),
	);
});

/* -------------------------------------------------------------------------- */
/* Failed save: per-owned-key recovery, newer drafts, retry (F14)             */
/* -------------------------------------------------------------------------- */

test("a failed save keeps newer live edits and retries with them (F14)", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(null, disk);
	const gate = disk.blockCall(1);
	disk.failCall(1);

	plugin.settings.diaryFolder = "A";
	const saving = plugin.saveSettings();
	await gate.started.promise;

	// Failure handling window: same key edited again, plus an unrelated key.
	plugin.settings.diaryFolder = "B";
	plugin.settings.weatherKey = "新天气";
	gate.release.resolve();

	await assert.rejects(saving, /mock disk failure/);
	assert.equal(plugin.settings.diaryFolder, "B");
	assert.equal(plugin.settings.weatherKey, "新天气");

	assert.equal(await plugin.saveSettings(), true);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.diaryFolder, "B");
	assert.equal(last.weatherKey, "新天气");
	assert.equal(last.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
});

test("editing a key back to the committed value while an intent is pending stays explicit", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(null, disk);
	const gate = disk.blockCall(1);
	disk.failCall(1);

	plugin.settings.diaryFolder = "A";
	const first = plugin.saveSettings();
	await gate.started.promise;

	// The first intent is still pending and projected; reverting live to the
	// committed value must therefore produce a non-empty explicit patch.
	plugin.settings.diaryFolder = "";
	const second = plugin.saveSettings();
	gate.release.resolve();

	await assert.rejects(first, /mock disk failure/);
	assert.equal(await second, true);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.diaryFolder, "", "the revert is explicit and persisted");
});

test("failed migration restores owned staged keys when no newer live edit exists and retries via pending intent (4.7.4(e))", async () => {
	const raw = {
		dateKey: "",
		savedLocations: { 上海: { ...SHANGHAI } },
	};
	const disk = createDisk();
	// call 1 is the (failed) deferred migration write after the dateKey fix.
	disk.failCall(1);
	const { plugin } = await createPlugin(raw, disk);

	plugin.settings.dateKey = "日期";
	await assert.rejects(plugin.saveSettings(), /mock disk failure/);
	// Per approved 4.7.4(e)/T2: when no newer live edit occurred during the
	// failure window, owned staged keys matching staged values revert in live
	// while an explicit pending retry intent preserves retry via saveSettings().
	assert.equal(plugin.settings.dateKey, "", "owned staged key reverted when no newer edit occurred");
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assert.deepEqual({ ...plugin.settings.cityRecords }, {});
	assert.deepEqual({ ...plugin.settings.savedLocations }, raw.savedLocations);

	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	assert.equal(disk.writes[0].dateKey, "日期");
	assert.equal(disk.writes[0].cityCacheVersion, 1);
	assert.ok(disk.writes[0].cityCacheBackup);
	assert.equal(plugin.settings.dateKey, "日期");
});

test("failed save reverts owned keys without newer edits while preserving unrelated and newer drafts (4.7.4(e)/T2)", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(null, disk);
	const gate = disk.blockCall(1);
	disk.failCall(1);

	plugin.settings.dateKey = "D1";
	plugin.settings.diaryFolder = "F1";
	const saving = plugin.saveSettings();
	await gate.started.promise;

	// Newer edit on dateKey only + unowned edit on weatherKey; diaryFolder has no newer edit.
	plugin.settings.dateKey = "D2";
	plugin.settings.weatherKey = "W2";
	gate.release.resolve();

	await assert.rejects(saving, /mock disk failure/);
	assert.equal(plugin.settings.dateKey, "D2", "newer same-key live edit retained");
	assert.equal(plugin.settings.weatherKey, "W2", "unowned live draft untouched");
	assert.equal(plugin.settings.diaryFolder, "", "owned key without newer edit restored");

	// When the user then leaves diaryFolder at ""? Retry intent replays F1 unless user edits diaryFolder.
	plugin.settings.diaryFolder = "F2";
	assert.equal(await plugin.saveSettings(), true);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.dateKey, "D2");
	assert.equal(last.weatherKey, "W2");
	assert.equal(last.diaryFolder, "F2");
});

/* -------------------------------------------------------------------------- */
/* Barrier pending: explicit edits and city choice are replayed               */
/* -------------------------------------------------------------------------- */

test("a pending rollback barrier does not drop a later save or city choice", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(LEGACY_RAW, disk);
	assert.equal(plugin.settings.cityCacheVersion, 1);
	const loadWrites = disk.writes.length;

	const gate = disk.blockCall(disk.calls + 1);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	const selecting = plugin.saveCityChoice(BEIJING, true);
	gate.release.resolve();

	assert.deepEqual(
		await Promise.all([rolling, saving, selecting]),
		[true, true, true],
	);

	const writes = disk.writes.slice(loadWrites);
	const rollbackIndex = writes.findIndex((write) => write.cityCacheVersion === 0);
	assert.ok(rollbackIndex >= 0, "the rollback must land");
	const editWrite = writes.findIndex(
		(write) => write.diaryFolder === "日记",
	);
	assert.ok(editWrite > rollbackIndex, "the explicit edit lands after the rollback");
	const office = writes[writes.length - 1];
	assert.equal(office.diaryFolder, "日记", "explicit edit is not dropped");
	assert.ok("北京" in office.cityAliases, "explicit city choice is not dropped");
	assert.equal(office.defaultCity, "北京");
	assert.equal(plugin.settings.defaultCity, "北京");
	assert.equal(plugin.settings.diaryFolder, "日记");
	// D9 boundary: a city selection after rollback keeps the existing
	// session-scoped semantics (version 1), even without a migration backup.
	assert.equal(office.cityCacheVersion, 1);
	assert.equal(office.cityCacheBackup, null);
});

test("a city selection freezes its nested location at synchronous call time", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(null, disk);
	const gate = disk.blockCall(1);
	// A preceding write keeps the queue busy while the selection is captured.
	const first = plugin.saveSettings();
	await gate.started.promise;

	const location: CityLocation = {
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	};
	const selecting = plugin.saveCityChoice(location, false);
	// The caller mutates the same object before the selection entry executes.
	location.lat = 39.9;
	location.lon = 116.4;
	location.name = "北京";
	gate.release.resolve();

	assert.equal(await first, true);
	assert.equal(await selecting, true);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.savedLocations["上海"].lat, 30);
	assert.equal(last.savedLocations["上海"].lon, 120);
	assert.equal(last.cityRecords[last.cityAliases["上海"]].lat, 30);
});

test("unknown object-valued settings are stored by value, not aliased to live drafts", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin({ futureSchema: { keep: true } }, disk);
	const live = plugin.settings as unknown as {
		futureSchema: { keep: boolean };
	};
	assert.deepEqual(live.futureSchema, { keep: true });

	live.futureSchema.keep = false;
	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);

	const last = disk.writes[disk.writes.length - 1] as unknown as {
		futureSchema: { keep: boolean };
	};
	assert.deepEqual(
		last.futureSchema,
		{ keep: true },
		"persisted payload must not observe a later live mutation",
	);
	assert.equal(
		live.futureSchema.keep,
		false,
		"the live draft is not silently rewritten",
	);
});

test("unknown keys are preserved from the committed baseline; known-key deletion is rejected", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin({ futureSchema: { keep: true } }, disk);
	const live = plugin.settings as unknown as Record<string, unknown>;
	delete live.futureSchema;
	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	let last = disk.writes[disk.writes.length - 1] as unknown as Record<
		string,
		unknown
	>;
	assert.deepEqual(last.futureSchema, { keep: true });
	assert.equal(live.futureSchema, undefined, "live draft is not rewritten");

	const writesBefore = disk.writes.length;
	delete live.diaryFolder;
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(disk.writes.length, writesBefore);
	last = disk.writes[disk.writes.length - 1] as unknown as Record<
		string,
		unknown
	>;
	assert.equal(last.diaryFolder, "日记");
});

test("stale automatic cache work may skip; explicit choices never do", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(LEGACY_RAW, disk);
	const internals = plugin as unknown as PluginInternals;

	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	const staleVersion = plugin.getSettingsVersion();
	plugin.settings.diaryFolder = "日记2";
	const selecting = plugin.saveCityChoice(BEIJING, false);

	const stale = internals.cacheLocation(
		"广州",
		{ name: "广州", lat: 23.1, lon: 113.2, timezone: "Asia/Shanghai" },
		staleVersion,
	);
	assert.equal(await stale, null, "pure stale auto-cache write is skipped");
	assert.deepEqual(await Promise.all([saving, selecting]), [true, true]);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.diaryFolder, "日记2");
	assert.ok("北京" in last.cityAliases);
});

/* -------------------------------------------------------------------------- */
/* Migration never touches notes                                              */
/* -------------------------------------------------------------------------- */

test("settings migration only changes config and never scans or rewrites notes", async () => {
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		天气: "手写天气",
	});
	const app = vault.createApp();
	let processed = 0;
	const original = app.fileManager.processFrontMatter.bind(app.fileManager);
	app.fileManager.processFrontMatter = async (target, mutate) => {
		processed++;
		return original(target, mutate);
	};
	const disk = createDisk();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as PluginInternals).loadData = async () =>
		structuredClone(LEGACY_RAW);
	(plugin as unknown as PluginInternals).saveData = (data) => disk.save(data);
	await plugin.onload();

	assert.equal(disk.writes.length, 1);
	assert.equal(processed, 0, "no note was read-modified-written");
	assert.deepEqual(vault.frontmatter(file.path), {
		日期: "2024-01-01",
		天气: "手写天气",
	});
});

/* -------------------------------------------------------------------------- */
/* Rework regressions: B1, B2, NB2                                            */
/* -------------------------------------------------------------------------- */

test("B1: concurrent saveSettings or saveCityChoice(false) never reverts in-flight setAsDefault=true", async () => {
	// 1) Concurrent saveSettings() on unrelated key
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const gate = disk.blockCall(disk.calls + 1);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s2 = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c1, s2]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "北京");
		assert.equal(last.diaryFolder, "日记");
		assert.equal(plugin.settings.defaultCity, "北京");
	}

	// 2) Concurrent saveCityChoice(false)
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const gate = disk.blockCall(disk.calls + 1);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		const guangzhou: CityLocation = {
			name: "广州",
			lat: 23.1291,
			lon: 113.2644,
			timezone: "Asia/Shanghai",
		};
		const c2 = plugin.saveCityChoice(guangzhou, false);
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c1, c2]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "北京");
		assert.ok("广州" in last.cityAliases);
	}

	// 3) Failed first saveCityChoice(true) + concurrent unrelated saveSettings() keeps committed defaultCity
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const failCall = disk.calls + 1;
		const gate = disk.blockCall(failCall);
		disk.failCall(failCall);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s2 = plugin.saveSettings();
		gate.release.resolve();

		await assert.rejects(c1, /mock disk failure/);
		assert.equal(await s2, true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.defaultCity, "上海");
		assert.equal(last.diaryFolder, "日记");
	}

	// 4) Newer explicit user defaultCity edit wins during in-flight saveCityChoice(true), and later explicit revert works
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const gate = disk.blockCall(disk.calls + 1);
		const c1 = plugin.saveCityChoice(BEIJING, true);
		await gate.started.promise;

		plugin.settings.defaultCity = "广州";
		const s2 = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c1, s2]), [true, true]);
		assert.equal(disk.writes[disk.writes.length - 1].defaultCity, "广州");

		plugin.settings.defaultCity = "上海";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].defaultCity, "上海");
	}
});

test("B2: rollback barrier owns only CITY_SYSTEM_KEYS; valid pre-rollback drafts are separate explicit intents and invalid drafts do not block rollback", async () => {
	// 1) Pre-rollback valid draft + live revert during blocked rollback -> revert wins
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		plugin.settings.diaryFolder = "Draft1";
		const gate = disk.blockCall(disk.calls + 1);
		const rolling = plugin.rollbackCityCacheMigration();
		await gate.started.promise;

		plugin.settings.diaryFolder = "";
		const reverting = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([rolling, reverting]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.diaryFolder, "");
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
	}

	// 2) Unrelated invalid draft must not block rollback and must not be persisted
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		plugin.settings.weatherKey = "";
		assert.equal(await plugin.saveSettings(), false);
		assert.equal(await plugin.rollbackCityCacheMigration(), true);

		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.equal(last.weatherKey, "天气", "invalid live draft must not be persisted");
		assert.equal(plugin.settings.weatherKey, "", "invalid live draft stays in live");
	}
});

test("NB2: cacheLocation fallback returns a deep clone isolated from lastCommittedSettings", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(LEGACY_RAW, disk);
	const internals = plugin as unknown as PluginInternals;

	// Clear live savedLocations so cacheLocation falls back to lastCommittedSettings.
	plugin.settings.savedLocations = {};
	const loc = await internals.cacheLocation(
		"上海",
		{ ...SHANGHAI },
		plugin.getSettingsVersion(),
	);
	assert.ok(loc);
	loc.lat = 0;
	loc.lon = 0;
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].lat, SHANGHAI.lat);
	assert.equal(internals.lastCommittedSettings.savedLocations["上海"].lon, SHANGHAI.lon);
});

/* -------------------------------------------------------------------------- */
/* QA2-B1 regressions: pendingRetryPatch concurrency, explicit revert,        */
/* saveCityChoice(false), multiple failures, barriers, and unknown/deleted    */
/* -------------------------------------------------------------------------- */

test("QA2-B1: concurrent unrelated saveSettings, no-op save, and saveCityChoice(false) during pendingRetryPatch retry preserve retried key", async () => {
	// 1) Unrelated saveSettings() during in-flight retry
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate2 = disk.blockCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;
		assert.equal(plugin.settings.dateKey, "D1");

		plugin.settings.diaryFolder = "日记";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		assert.deepEqual(await Promise.all([s2, s3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D1");
		assert.equal(last.diaryFolder, "日记");
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");
	}

	// 2) No-edit no-op saveSettings() during in-flight retry preserves retried key
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate2 = disk.blockCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		assert.deepEqual(await Promise.all([s2, s3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D1");
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");
	}

	// 3) Concurrent saveCityChoice(false) during in-flight saveSettings() retry
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const internals = plugin as unknown as PluginInternals;
		const failCall = disk.calls + 1;
		disk.failCall(failCall);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate = disk.blockCall(disk.calls + 1);
		const s2 = plugin.saveSettings();
		await gate.started.promise;
		const c3 = plugin.saveCityChoice(BEIJING, false);
		gate.release.resolve();

		assert.deepEqual(await Promise.all([s2, c3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D1");
		assert.equal(last.defaultCity, "上海");
		assert.ok("北京" in last.cityAliases);
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");
	}
});

test("QA2-B1: explicit user revert assignment during pendingRetryPatch retry wins and never resurrects retried value", async () => {
	// 1) Explicit revert assignment while retry s2 succeeds -> synchronized at baseline
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate2 = disk.blockCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		plugin.settings.dateKey = "日期";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		assert.deepEqual(await Promise.all([s2, s3]), [true, true]);
		assert.equal(disk.writes[0].dateKey, "D1");
		assert.equal(disk.writes[1].dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");

		plugin.settings.diaryFolder = "AfterRevert";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[2].dateKey, "日期");
		assert.equal(disk.writes[2].diaryFolder, "AfterRevert");
	}

	// 2) Explicit revert s3 fails after retry s2 succeeded -> live reverts to D1, next save completes revert to 日期
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);

		const gate2 = disk.blockCall(2);
		disk.failCall(3);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		plugin.settings.dateKey = "日期";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		assert.equal(await s2, true);
		await assert.rejects(s3, /mock disk failure/);
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");

		assert.equal(await plugin.saveSettings(), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");
	}

	// 3) Retry s2 fails while explicit revert s3 succeeds -> synchronized at 日期, no resurrection
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);

		const gate2 = disk.blockCall(2);
		disk.failCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		plugin.settings.dateKey = "日期";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		await assert.rejects(s2, /mock disk failure/);
		assert.equal(await s3, true);
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");

		plugin.settings.diaryFolder = "Check";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].dateKey, "日期");
	}
});

test("QA2-B1: saveCityChoice(false/true) retry staging, concurrent saves, and defaultCity protection", async () => {
	// 1) saveCityChoice(BEIJING, false) retries pendingRetryPatch; concurrent saveSettings(diaryFolder) does not revert
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);

		const gate = disk.blockCall(disk.calls + 1);
		const c2 = plugin.saveCityChoice(BEIJING, false);
		await gate.started.promise;
		assert.equal(plugin.settings.dateKey, "D1");

		plugin.settings.diaryFolder = "日记";
		const s3 = plugin.saveSettings();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c2, s3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D1");
		assert.equal(last.diaryFolder, "日记");
		assert.equal(last.defaultCity, "上海");
		assert.ok("北京" in last.cityAliases);
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");
	}

	// 2) Explicit revert during in-flight saveCityChoice(BEIJING, false) retry via saveCityChoice(GUANGZHOU, false)
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);

		const gate = disk.blockCall(disk.calls + 1);
		const c2 = plugin.saveCityChoice(BEIJING, false);
		await gate.started.promise;

		plugin.settings.dateKey = "日期";
		const guangzhou: CityLocation = {
			name: "广州",
			lat: 23.1291,
			lon: 113.2644,
			timezone: "Asia/Shanghai",
		};
		const c3 = plugin.saveCityChoice(guangzhou, false);
		gate.release.resolve();

		assert.deepEqual(await Promise.all([c2, c3]), [true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "日期");
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");

		plugin.settings.diaryFolder = "After";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].dateKey, "日期");
	}

	// 3) Failed defaultCity edit followed by saveCityChoice(BEIJING, true) does not resurrect old defaultCity
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const internals = plugin as unknown as PluginInternals;
		disk.failCall(disk.calls + 1);
		plugin.settings.defaultCity = "广州";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.defaultCity, "上海");

		// Failing saveCityChoice(BEIJING, true) restores baseline 上海 and keeps 广州 retryable
		disk.failCall(disk.calls + 1);
		await assert.rejects(plugin.saveCityChoice(BEIJING, true), /mock disk failure/);
		assert.equal(plugin.settings.defaultCity, "上海");

		// Succeeding saveCityChoice(BEIJING, true) sets 北京 and clears stale 广州 retry
		assert.equal(await plugin.saveCityChoice(BEIJING, true), true);
		assert.equal(plugin.settings.defaultCity, "北京");
		assert.equal(internals.lastCommittedSettings.defaultCity, "北京");

		plugin.settings.diaryFolder = "Next";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].defaultCity, "北京");
	}
});

test("QA2-B1: multiple failed transactions, concurrent failure/newer-edit, and retry failure recovery", async () => {
	// 1) Multiple failed transactions accumulate pendingRetryPatch and restore live without newer edits
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		disk.failCall(2);
		plugin.settings.weatherKey = "W1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");
		assert.equal(plugin.settings.weatherKey, "天气");

		// Next retry fails with newer edit on dateKey only and explicit revert on weatherKey
		const gate3 = disk.blockCall(3);
		disk.failCall(3);
		const s3 = plugin.saveSettings();
		await gate3.started.promise;
		assert.equal(plugin.settings.dateKey, "D1");
		assert.equal(plugin.settings.weatherKey, "W1");

		plugin.settings.dateKey = "D2";
		plugin.settings.weatherKey = "天气";
		gate3.release.resolve();
		await assert.rejects(s3, /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "D2");
		assert.equal(plugin.settings.weatherKey, "天气");

		assert.equal(await plugin.saveSettings(), true);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D2");
		assert.equal(last.weatherKey, "天气");
	}

	// 2) Failed retry s2 with concurrent unrelated s3 preserves pendingRetryPatch for s4
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);

		const gate2 = disk.blockCall(2);
		disk.failCall(2);
		const s2 = plugin.saveSettings();
		await gate2.started.promise;

		plugin.settings.diaryFolder = "日记";
		const s3 = plugin.saveSettings();
		gate2.release.resolve();

		await assert.rejects(s2, /mock disk failure/);
		assert.equal(await s3, true);
		assert.equal(disk.writes[0].diaryFolder, "日记");
		assert.equal(disk.writes[0].dateKey, "日期");
		assert.equal(plugin.settings.dateKey, "日期");

		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[1].dateKey, "D1");
		assert.equal(disk.writes[1].diaryFolder, "日记");
		assert.equal(plugin.settings.dateKey, "D1");
	}

	// 3) Earlier tx s1 failing while newer tx s2 owns the same key does not desync s2
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(null, disk);
		const internals = plugin as unknown as PluginInternals;
		const gate1 = disk.blockCall(1);
		disk.failCall(1);
		plugin.settings.dateKey = "D1";
		const s1 = plugin.saveSettings();
		await gate1.started.promise;

		plugin.settings.dateKey = "D2";
		const s2 = plugin.saveSettings();
		// Unsaved live edit back to D1 after s2 was queued
		plugin.settings.dateKey = "D1";
		gate1.release.resolve();

		await assert.rejects(s1, /mock disk failure/);
		assert.equal(await s2, true);
		assert.equal(disk.writes[0].dateKey, "D2");
		assert.equal(internals.lastCommittedSettings.dateKey, "D2");
		assert.equal(plugin.settings.dateKey, "D1", "unsaved draft after s2 survives");
	}
});

test("QA2-B1: rollback/migration barriers and unknown/deep/deleted keys with pendingRetryPatch", async () => {
	// 1) Pending retry preserved across rollback, and pre-rollback edit clears stale retry
	{
		const raw = {
			...LEGACY_RAW,
			unknownTop: { deep: [1, { keep: "yes" }] },
			...JSON.parse('{"__proto__":{"polluted":false}}'),
		};
		const disk = createDisk();
		const { plugin } = await createPlugin(raw, disk);
		const internals = plugin as unknown as PluginInternals;

		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		// Rollback preserves pendingRetryPatch.dateKey = D1
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
		assert.equal(internals.lastCommittedSettings.dateKey, "日期");

		// Deleted known key fails validation without wiping pendingRetryPatch.dateKey
		const liveRecord = plugin.settings as unknown as Record<string, unknown>;
		delete liveRecord.diaryFolder;
		assert.equal(await plugin.saveSettings(), false);
		assert.equal(plugin.settings.dateKey, "日期");

		// Restoring deleted key lets retry succeed with unknown/deep/__proto__ preserved
		plugin.settings.diaryFolder = "";
		assert.equal(await plugin.saveSettings(), true);
		const last = disk.writes[disk.writes.length - 1] as unknown as Record<string, unknown>;
		assert.equal(last.dateKey, "D1");
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(last.unknownTop, { deep: [1, { keep: "yes" }] });
		assert.ok(Object.getOwnPropertyDescriptor(last, "__proto__"));
	}

	// 1b) Pre-rollback live edit commits via rollback preIntent and clears stale pendingRetryPatch
	{
		const disk = createDisk();
		const { plugin } = await createPlugin(LEGACY_RAW, disk);
		const internals = plugin as unknown as PluginInternals;

		disk.failCall(disk.calls + 1);
		plugin.settings.dateKey = "D4";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		plugin.settings.dateKey = "D5";
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(internals.lastCommittedSettings.dateKey, "D5");
		assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
		assert.equal(plugin.settings.dateKey, "D5");

		plugin.settings.diaryFolder = "AfterRollback";
		assert.equal(await plugin.saveSettings(), true);
		assert.equal(disk.writes[disk.writes.length - 1].dateKey, "D5");
		assert.equal(disk.writes[disk.writes.length - 1].diaryFolder, "AfterRollback");
	}

	// 2) Deferred migration + pendingRetryPatch + concurrent rollback barrier and unrelated save
	{
		const raw = {
			...LEGACY_RAW,
			unknownObj: { nested: [1, 2, { ok: true }] },
		};
		const disk = createDisk();
		disk.failCall(1); // load migration fails -> v0 + schema 0
		const { plugin } = await createPlugin(raw, disk);
		const internals = plugin as unknown as PluginInternals;

		disk.failCall(2); // s1 fails -> pendingRetryPatch.dateKey = D1
		plugin.settings.dateKey = "D1";
		await assert.rejects(plugin.saveSettings(), /mock disk failure/);
		assert.equal(plugin.settings.dateKey, "日期");

		const gate = disk.blockCall(3);
		const s2 = plugin.saveSettings();
		await gate.started.promise;
		plugin.settings.diaryFolder = "日记";
		const s3 = plugin.saveSettings();
		const rb = plugin.rollbackCityCacheMigration();
		gate.release.resolve();

		assert.deepEqual(await Promise.all([s2, s3, rb]), [true, true, true]);
		const last = disk.writes[disk.writes.length - 1];
		assert.equal(last.dateKey, "D1");
		assert.equal(last.diaryFolder, "日记");
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.equal(last.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
		assert.deepEqual(
			(last as unknown as Record<string, unknown>).unknownObj,
			{ nested: [1, 2, { ok: true }] },
		);
		assert.equal(internals.lastCommittedSettings.dateKey, "D1");
		assert.equal(plugin.settings.dateKey, "D1");
	}
});
