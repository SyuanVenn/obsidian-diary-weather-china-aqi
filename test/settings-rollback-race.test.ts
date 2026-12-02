import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "../src/main";
import type { PluginSettings } from "../src/settings";
import type { CityLocation } from "../src/types";
import { deferred } from "./harness/deferred";
import type { Deferred } from "./harness/deferred";
import { SyntheticVault } from "./harness/syntheticVault";

/**
 * REPAIR-004 regression coverage: rollbackCityCacheMigration() must be
 * serialized with every other settings write. A snapshot queued before the
 * rollback may still land first, but the rollback must land last; a snapshot
 * created after the rollback must observe the rolled-back state.
 */

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

interface WriteGate {
	readonly started: Deferred<void>;
	readonly release: Deferred<void>;
}

interface DiskHarness {
	readonly writes: PluginSettings[];
	readonly calls: number;
	blockNext(): WriteGate;
	blockCall(callNumber: number): WriteGate;
	failNext(): void;
	failCall(callNumber: number): void;
	save(data: unknown): Promise<void>;
}

function createDisk(): DiskHarness {
	const state = {
		writes: [] as PluginSettings[],
		calls: 0,
		gate: null as WriteGate | null,
		failNextWrite: false,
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
		blockNext() {
			state.gate = newGate();
			return state.gate;
		},
		blockCall(callNumber) {
			const gate = newGate();
			state.blockCalls.set(callNumber, gate);
			return gate;
		},
		failNext() {
			state.failNextWrite = true;
		},
		failCall(callNumber) {
			state.failCalls.add(callNumber);
		},
		async save(data: unknown) {
			const call = ++state.calls;
			const gate = state.blockCalls.get(call) ?? state.gate;
			if (gate) {
				if (state.gate === gate) {
					state.gate = null;
				}
				gate.started.resolve();
				await gate.release.promise;
			}
			const fail = state.failNextWrite || state.failCalls.has(call);
			state.failNextWrite = false;
			if (fail) {
				throw new Error("mock disk failure");
			}
			state.writes.push(structuredClone(data) as PluginSettings);
		},
	};
}

async function createPlugin(
	loaded: unknown,
	disk: DiskHarness = createDisk(),
): Promise<{ plugin: DiaryWeatherPlugin; disk: DiskHarness }> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(loaded);
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();
	return { plugin, disk };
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
	provider: "open-meteo",
	providerId: 1816670,
};

const GUANGZHOU: CityLocation = {
	name: "广州",
	lat: 23.1291,
	lon: 113.2644,
	timezone: "Asia/Shanghai",
};

function legacyRaw(extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		defaultCity: "上海",
		savedLocations: { 上海: { ...SHANGHAI } },
		...extra,
	};
}

function cityView(settings: PluginSettings): unknown {
	return structuredClone({
		cityCacheVersion: settings.cityCacheVersion,
		cityCacheBackup: settings.cityCacheBackup ?? null,
		cityAliases: { ...settings.cityAliases },
		cityRecords: { ...settings.cityRecords },
		savedLocations: { ...settings.savedLocations },
	});
}

function lastWrite(disk: DiskHarness): PluginSettings {
	const write = disk.writes[disk.writes.length - 1];
	assert.ok(write, "expected at least one successful disk write");
	return write;
}

function assertMemoryMatchesDiskMemory(plugin: DiaryWeatherPlugin, disk: DiskHarness): void {
	assert.deepEqual(cityView(plugin.settings), cityView(lastWrite(disk)));
}

function assertPersistedRollback(disk: DiskHarness): PluginSettings {
	const write = lastWrite(disk);
	assert.equal(write.cityCacheVersion, 0, "the rollback must be the last persisted state");
	assert.equal(write.cityCacheBackup, null);
	assert.deepEqual(write.cityAliases, {});
	assert.deepEqual(write.cityRecords, {});
	assert.deepEqual(write.savedLocations, { 上海: { ...SHANGHAI } });
	return write;
}

test("rollback is not undone by an in-flight settings save (QA-NB-1)", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1, "load migration must have run");

	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;

	const rollingBack = plugin.rollbackCityCacheMigration();
	gate.release.resolve();

	assert.equal(await saving, true);
	assert.equal(await rollingBack, true);

	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assert.deepEqual(plugin.settings.cityAliases, {});
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("rollback is not undone by an in-flight city selection", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1);

	const gate = disk.blockNext();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	await gate.started.promise;

	const rollingBack = plugin.rollbackCityCacheMigration();
	gate.release.resolve();

	assert.equal(await selecting, true);
	assert.equal(await rollingBack, true);

	assertPersistedRollback(disk);
	// The in-flight selection landed before the rollback and is superseded by it.
	assert.deepEqual(lastWrite(disk).savedLocations, { 上海: { ...SHANGHAI } });
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assert.deepEqual(plugin.settings.cityAliases, {});
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("rollback is not undone by an in-flight automatic cache write", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1);
	const internals = plugin as unknown as {
		cacheLocation(
			name: string,
			location: CityLocation,
			version: number,
		): Promise<CityLocation | null>;
	};

	const gate = disk.blockNext();
	const caching = internals.cacheLocation(
		"广州",
		GUANGZHOU,
		plugin.getSettingsVersion(),
	);
	await gate.started.promise;

	const rollingBack = plugin.rollbackCityCacheMigration();
	gate.release.resolve();

	assert.deepEqual(await caching, GUANGZHOU);
	assert.equal(await rollingBack, true);

	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a settings edit made after rollback starts is persisted after the rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());

	const gate = disk.blockNext();
	const firstSave = plugin.saveSettings();
	await gate.started.promise;

	const rollingBack = plugin.rollbackCityCacheMigration();
	plugin.settings.weatherKey = "新天气";
	const secondSave = plugin.saveSettings();
	gate.release.resolve();

	assert.deepEqual(
		await Promise.all([firstSave, rollingBack, secondSave]),
		[true, true, true],
	);

	const write = assertPersistedRollback(disk);
	assert.equal(write.weatherKey, "新天气", "a later non-cache edit must not be dropped");
	assert.equal(plugin.settings.weatherKey, "新天气");
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a settings edit made after rollback starts survives a queued city selection", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());

	const gate = disk.blockNext();
	const firstSave = plugin.saveSettings();
	await gate.started.promise;

	const rollingBack = plugin.rollbackCityCacheMigration();
	plugin.settings.diaryFolder = "日记";
	const editing = plugin.saveSettings();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	gate.release.resolve();

	assert.deepEqual(
		await Promise.all([firstSave, rollingBack, editing, selecting]),
		[true, true, true, true],
	);

	const write = lastWrite(disk);
	assert.equal(write.diaryFolder, "日记");
	assert.equal(write.cityCacheVersion, 1, "a selection made after rollback keeps normal semantics");
	assert.ok("北京" in write.cityAliases);
	assert.equal(write.savedLocations["上海"].lat, SHANGHAI.lat, "legacy mirror must survive");
	assert.equal(plugin.settings.diaryFolder, "日记");
	assert.ok("北京" in plugin.settings.cityAliases);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("consecutive rollbacks only apply while a snapshot still exists", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const afterLoad = disk.writes.length;

	assert.equal(await plugin.rollbackCityCacheMigration(), true);
	assert.equal(disk.writes.length, afterLoad + 1);
	assert.equal(lastWrite(disk).cityCacheVersion, 0);

	assert.equal(await plugin.rollbackCityCacheMigration(), false);
	assert.equal(disk.writes.length, afterLoad + 1, "a no-op rollback must not write");
	assert.equal(plugin.settings.cityCacheVersion, 0);
});

test("a settings save queued during a failed rollback waits for a queued retry", async () => {
	const disk = createDisk();
	// call 1 is the load migration; call 2 is the first rollback, call 3 the retry.
	disk.failCall(2);
	const retryGate = disk.blockCall(3);
	const { plugin } = await createPlugin(legacyRaw(), disk);

	const failed = plugin.rollbackCityCacheMigration();
	// Starting while only the failed rollback is known: it must not snapshot the
	// pre-retry state and overwrite the successful retry that is still queued.
	const saving = plugin.saveSettings();
	const retry = plugin.rollbackCityCacheMigration();

	await retryGate.started.promise;
	retryGate.release.resolve();

	assert.equal(await failed, false);
	assert.equal(await retry, true);
	assert.equal(await saving, true);

	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("concurrent rollback calls have a deterministic single winner", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const afterLoad = disk.writes.length;

	const first = plugin.rollbackCityCacheMigration();
	const second = plugin.rollbackCityCacheMigration();

	assert.deepEqual(await Promise.all([first, second]), [true, false]);
	assert.equal(disk.writes.length, afterLoad + 1, "only the valid rollback may write");
	assert.equal(lastWrite(disk).cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheVersion, 0);
});

test("a failed rollback write restores state, then retry succeeds", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const loadWrite = lastWrite(disk);
	const before = cityView(plugin.settings);

	disk.failNext();
	assert.equal(await plugin.rollbackCityCacheMigration(), false);

	assert.equal(disk.writes.length, 1, "the failed rollback must not persist");
	assert.equal(plugin.settings.cityCacheVersion, 1);
	assert.ok(plugin.settings.cityCacheBackup, "the snapshot must remain available for retry");
	assert.deepEqual(cityView(plugin.settings), before);
	assert.deepEqual(cityView(plugin.settings), cityView(loadWrite));

	// The queue keeps working after the failure.
	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(lastWrite(disk).diaryFolder, "日记");

	assert.equal(await plugin.rollbackCityCacheMigration(), true);
	const write = assertPersistedRollback(disk);
	assert.equal(write.diaryFolder, "日记");
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("rollback still applies after an in-flight settings save fails", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());

	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;

	disk.failNext();
	const rollingBack = plugin.rollbackCityCacheMigration();
	gate.release.resolve();

	await assert.rejects(saving, /mock disk failure/);
	assert.equal(await rollingBack, true);

	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("rollback preserves unrelated and unknown settings keys", async () => {
	const raw = legacyRaw({
		futureSchema: { keep: true },
		weatherKey: "天气",
		dateKey: "日期",
	});
	const { plugin, disk } = await createPlugin(raw);
	assert.equal(plugin.settings.cityCacheVersion, 1);

	plugin.settings.diaryFolder = "自定义";
	assert.equal(await plugin.rollbackCityCacheMigration(), true);

	const write = lastWrite(disk);
	assert.equal(write.cityCacheVersion, 0);
	assert.deepEqual((write as unknown as Record<string, unknown>).futureSchema, { keep: true });
	assert.equal(write.weatherKey, "天气");
	assert.equal(write.dateKey, "日期");
	assert.equal(write.diaryFolder, "自定义");
	assert.equal(write.defaultCity, "上海");
	assert.deepEqual(write.savedLocations, { 上海: { ...SHANGHAI } });
});

// ---------------------------------------------------------------------------
// QA-R4-1: saves issued in the same synchronous turn as a rollback must not be
// overtaken by it. Registration order decides who lands last, not whether the
// save happened to yield at its barrier check.
// ---------------------------------------------------------------------------

test("a same-turn settings save cannot be overtaken by a rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1);

	const saving = plugin.saveSettings();
	const rollingBack = plugin.rollbackCityCacheMigration();

	assert.deepEqual(await Promise.all([saving, rollingBack]), [true, true]);
	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a same-turn city selection cannot be overtaken by a rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1);

	const selecting = plugin.saveCityChoice(BEIJING, false);
	const rollingBack = plugin.rollbackCityCacheMigration();

	assert.deepEqual(await Promise.all([selecting, rollingBack]), [true, true]);
	assertPersistedRollback(disk);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.deepEqual(plugin.settings.cityAliases, {});
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("two same-turn rollbacks still win over a save started before them", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const afterLoad = disk.writes.length;

	const saving = plugin.saveSettings();
	const first = plugin.rollbackCityCacheMigration();
	const second = plugin.rollbackCityCacheMigration();

	const [saved, ...rollbacks] = await Promise.all([saving, first, second]);
	assert.equal(saved, true);
	assert.deepEqual(rollbacks, [true, false], "only the valid rollback may write");
	assert.equal(disk.writes.length, afterLoad + 2, "the save then the valid rollback");
	assertPersistedRollback(disk);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a same-turn save after a rollback keeps its edit and lands after the rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());

	const rollingBack = plugin.rollbackCityCacheMigration();
	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();

	assert.deepEqual(await Promise.all([rollingBack, saving]), [true, true]);
	const write = assertPersistedRollback(disk);
	assert.equal(write.weatherKey, "新天气");
	assert.equal(plugin.settings.weatherKey, "新天气");
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a one-microtask-later rollback still lands after the earlier save", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());

	const saving = plugin.saveSettings();
	await Promise.resolve();
	const rollingBack = plugin.rollbackCityCacheMigration();

	assert.deepEqual(await Promise.all([saving, rollingBack]), [true, true]);
	assertPersistedRollback(disk);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a same-turn save queued behind an in-flight write still precedes the rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const gate = disk.blockNext();
	const inFlight = plugin.saveSettings();
	await gate.started.promise;

	plugin.settings.diaryFolder = "日记";
	const queued = plugin.saveSettings();
	const rollingBack = plugin.rollbackCityCacheMigration();
	gate.release.resolve();

	assert.deepEqual(
		await Promise.all([inFlight, queued, rollingBack]),
		[true, true, true],
	);
	const write = assertPersistedRollback(disk);
	assert.equal(
		write.diaryFolder,
		"日记",
		"a save started before the rollback must still persist its edit",
	);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a failed same-turn rollback still lets the earlier save land and a retry apply", async () => {
	const disk = createDisk();
	// call 1 = load migration, call 2 = earlier save, call 3 = first rollback,
	// call 4 = retry.
	disk.failCall(3);
	const { plugin } = await createPlugin(legacyRaw(), disk);

	const saving = plugin.saveSettings();
	const failed = plugin.rollbackCityCacheMigration();
	const retry = plugin.rollbackCityCacheMigration();

	assert.deepEqual(
		await Promise.all([saving, failed, retry]),
		[true, false, true],
	);
	assertPersistedRollback(disk);
	assertMemoryMatchesDiskMemory(plugin, disk);
});

test("a save without a pending rollback bumps the version synchronously", async () => {
	const { plugin } = await createPlugin(legacyRaw());
	const before = plugin.getSettingsVersion();

	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	assert.equal(
		plugin.getSettingsVersion(),
		before + 1,
		"no rollback barrier means no deferral before enqueueing the snapshot",
	);

	assert.equal(await saving, true);
});
