import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/main";
import type { PluginSettings } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/settings";
import type { CityLocation } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/types";
import { deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import type { Deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import { SyntheticVault } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/syntheticVault";
import { FakeClock, installWindow } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/clock";
import { TestRequests, airQualityResponse, startDateOf, weatherResponse } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/fixtures";

const VARIANT = "candidate85f7faf";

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
): Promise<{ plugin: DiaryWeatherPlugin; disk: DiskHarness; vault: SyntheticVault }> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(loaded);
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();
	return { plugin, disk, vault };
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

/** Records a probe outcome; used by the comparison runner, not as an assertion. */
function record(name: string, ok: boolean, detail: string): void {
	console.log(`PROBE_RESULT ${VARIANT} ${name} ${ok ? "PASS" : "FAIL"} :: ${detail}`);
}

function tryRecord(name: string, fn: () => void): void {
	try {
		fn();
		record(name, true, "ok");
	} catch (error) {
		record(name, false, error instanceof Error ? error.message : String(error));
	}
}

// ---------------------------------------------------------------------------
// P0: version bump timing without any rollback (candidate vs baseline)
// ---------------------------------------------------------------------------
test("P0 unconditional await defers settingsVersion increment by one microtask", async () => {
	const { plugin } = await createPlugin(legacyRaw());
	const before = plugin.getSettingsVersion();
	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	const immediate = plugin.getSettingsVersion();
	await saving;
	const after = plugin.getSettingsVersion();
	record(
		"P0-version-bump-timing",
		true,
		`before=${before} immediateAfterCall=${immediate} afterAwait=${after}`,
	);
	// Baseline increments synchronously (immediate == before+1); candidate defers it.
});

// ---------------------------------------------------------------------------
// P1: every ordering of saveSettings vs rollback
// ---------------------------------------------------------------------------
test("P1a same-turn saveSettings then rollback leaves rollback as last write", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	assert.equal(plugin.settings.cityCacheVersion, 1);
	const saving = plugin.saveSettings();
	const rolling = plugin.rollbackCityCacheMigration();
	const [saved, rolled] = await Promise.all([saving, rolling]);
	const last = lastWrite(disk);
	const sequence = disk.writes
		.map(
			(write, index) =>
				`#${index + 1}{v=${write.cityCacheVersion},backup=${write.cityCacheBackup ? "yes" : "null"},aliases=[${Object.keys(write.cityAliases).join(",")}]}`,
		)
		.join(" -> ");
	const detail = `save=${saved} rollback=${rolled} lastVersion=${last.cityCacheVersion} backup=${last.cityCacheBackup ? "yes" : "null"} memVersion=${plugin.settings.cityCacheVersion} writes=${disk.writes.length} sequence=${sequence}`;
	tryRecord("P1a-save-then-rollback-same-turn", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0, "rollback must be the last persisted state");
		assert.equal(last.cityCacheBackup, null);
		assert.deepEqual(last.savedLocations, { 上海: { ...SHANGHAI } });
		assert.deepEqual(cityView(plugin.settings), cityView(last), "memory must match disk");
	});
	console.log(`DETAIL P1a ${detail}`);
});

test("P1b microtask-separated saveSettings then rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const saving = plugin.saveSettings();
	await Promise.resolve();
	const rolling = plugin.rollbackCityCacheMigration();
	const [saved, rolled] = await Promise.all([saving, rolling]);
	const last = lastWrite(disk);
	tryRecord("P1b-save-then-rollback-next-microtask", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P1c in-flight (blocked) saveSettings then rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;
	const rolling = plugin.rollbackCityCacheMigration();
	gate.release.resolve();
	const [saved, rolled] = await Promise.all([saving, rolling]);
	const last = lastWrite(disk);
	tryRecord("P1c-in-flight-save-then-rollback", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P1d rollback then saveSettings (same turn) persists edit after rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const rolling = plugin.rollbackCityCacheMigration();
	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const last = lastWrite(disk);
	tryRecord("P1d-rollback-then-save", () => {
		assert.equal(rolled, true);
		assert.equal(saved, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.weatherKey, "新天气");
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P1e saveSettings while rollback disk write is blocked", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(legacyRaw(), disk);
	// call 1 = load migration; call 2 = rollback (blocked)
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;
	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();
	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const last = lastWrite(disk);
	tryRecord("P1e-save-during-rollback-write", () => {
		assert.equal(rolled, true);
		assert.equal(saved, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.weatherKey, "新天气");
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

// ---------------------------------------------------------------------------
// P2: every ordering of saveCityChoice vs rollback
// ---------------------------------------------------------------------------
test("P2a same-turn saveCityChoice then rollback leaves rollback as last write", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const rolling = plugin.rollbackCityCacheMigration();
	const [selected, rolled] = await Promise.all([selecting, rolling]);
	const last = lastWrite(disk);
	console.log(
		`DETAIL P2a selected=${selected} rolled=${rolled} lastVersion=${last.cityCacheVersion} lastAliases=${JSON.stringify(Object.keys(last.cityAliases))} sequence=${disk.writes.map((w) => `v${w.cityCacheVersion}[${Object.keys(w.cityAliases).join(",")}]`).join(" -> ")}`,
	);
	tryRecord("P2a-select-then-rollback-same-turn", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(last.savedLocations, { 上海: { ...SHANGHAI } });
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P2b in-flight (blocked) saveCityChoice then rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const gate = disk.blockNext();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	await gate.started.promise;
	const rolling = plugin.rollbackCityCacheMigration();
	gate.release.resolve();
	const [selected, rolled] = await Promise.all([selecting, rolling]);
	const last = lastWrite(disk);
	tryRecord("P2b-in-flight-select-then-rollback", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P2c rollback then saveCityChoice (same turn) keeps normal semantics", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const rolling = plugin.rollbackCityCacheMigration();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const [rolled, selected] = await Promise.all([rolling, selecting]);
	const last = lastWrite(disk);
	tryRecord("P2c-rollback-then-select", () => {
		assert.equal(rolled, true);
		assert.equal(selected, true);
		assert.equal(last.cityCacheVersion, 1);
		assert.ok("北京" in last.cityAliases);
		assert.equal(last.cityCacheBackup, null);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P2d saveCityChoice while rollback disk write is blocked", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(legacyRaw(), disk);
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;
	const selecting = plugin.saveCityChoice(BEIJING, false);
	gate.release.resolve();
	const [rolled, selected] = await Promise.all([rolling, selecting]);
	const last = lastWrite(disk);
	tryRecord("P2d-select-during-rollback-write", () => {
		assert.equal(rolled, true);
		assert.equal(selected, true);
		assert.equal(last.cityCacheVersion, 1);
		assert.ok("北京" in last.cityAliases);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

// ---------------------------------------------------------------------------
// P3: automatic cache writes vs rollback
// ---------------------------------------------------------------------------
function autoCache(plugin: DiaryWeatherPlugin, name: string, location: CityLocation, version: number) {
	return (plugin as unknown as {
		cacheLocation(n: string, l: CityLocation, v: number): Promise<CityLocation | null>;
	}).cacheLocation(name, location, version);
}

test("P3a auto cache in flight then rollback", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const version = plugin.getSettingsVersion();
	const gate = disk.blockNext();
	const caching = autoCache(plugin, "广州", GUANGZHOU, version);
	await gate.started.promise;
	const rolling = plugin.rollbackCityCacheMigration();
	gate.release.resolve();
	const [cached, rolled] = await Promise.all([caching, rolling]);
	const last = lastWrite(disk);
	tryRecord("P3a-cache-then-rollback", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
	console.log(`DETAIL P3a cached=${JSON.stringify(cached)} rolled=${rolled}`);
});

test("P3b rollback then auto cache (same turn): stale task skips cache write", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const version = plugin.getSettingsVersion();
	const writesBefore = disk.writes.length;
	const rolling = plugin.rollbackCityCacheMigration();
	const caching = autoCache(plugin, "广州", GUANGZHOU, version);
	const [rolled, cached] = await Promise.all([rolling, caching]);
	const last = lastWrite(disk);
	tryRecord("P3b-rollback-then-cache-skips", () => {
		assert.equal(rolled, true);
		assert.equal(cached, null, "stale automatic cache task must not commit");
		assert.equal(disk.writes.length, writesBefore + 1, "only the rollback may write");
		assert.equal(last.cityCacheVersion, 0);
	});
	console.log(`DETAIL P3b cached=${JSON.stringify(cached)} writes=${disk.writes.length}`);
});

// ---------------------------------------------------------------------------
// P4: failure, retries, consecutive and concurrent rollbacks
// ---------------------------------------------------------------------------
test("P4a failed rollback restores consistent state and can be retried", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const before = cityView(plugin.settings);
	disk.failNext();
	const failed = await plugin.rollbackCityCacheMigration();
	const consistent = JSON.stringify(cityView(plugin.settings)) === JSON.stringify(before);
	const backupKept = plugin.settings.cityCacheBackup !== null;
	const retry = await plugin.rollbackCityCacheMigration();
	const last = lastWrite(disk);
	tryRecord("P4a-failed-rollback-retry", () => {
		assert.equal(failed, false);
		assert.equal(consistent, true);
		assert.equal(backupKept, true);
		assert.equal(retry, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P4b failed rollback then queued save + retry (same turn)", async () => {
	const disk = createDisk();
	disk.failCall(2); // call 1 = load migration, call 2 = first rollback
	const { plugin } = await createPlugin(legacyRaw(), disk);
	plugin.settings.weatherKey = "新天气";
	const failed = plugin.rollbackCityCacheMigration();
	const saving = plugin.saveSettings();
	const retry = plugin.rollbackCityCacheMigration();
	const [f, s, r] = await Promise.all([failed, saving, retry]);
	const last = lastWrite(disk);
	tryRecord("P4b-failed-rollback-save-retry", () => {
		assert.equal(f, false);
		assert.equal(r, true);
		assert.equal(s, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.weatherKey, "新天气");
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P4c consecutive rollbacks: only first applies, second writes nothing", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const afterLoad = disk.writes.length;
	const first = await plugin.rollbackCityCacheMigration();
	const afterFirst = disk.writes.length;
	const second = await plugin.rollbackCityCacheMigration();
	tryRecord("P4c-consecutive-rollback", () => {
		assert.equal(first, true);
		assert.equal(second, false);
		assert.equal(afterFirst, afterLoad + 1);
		assert.equal(disk.writes.length, afterLoad + 1);
		assert.equal(lastWrite(disk).cityCacheVersion, 0);
	});
});

test("P4d concurrent rollbacks: exactly one winner", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const afterLoad = disk.writes.length;
	const results = await Promise.all([
		plugin.rollbackCityCacheMigration(),
		plugin.rollbackCityCacheMigration(),
	]);
	tryRecord("P4d-concurrent-rollback", () => {
		assert.deepEqual(results, [true, false]);
		assert.equal(disk.writes.length, afterLoad + 1);
	});
});

test("P4e upstream in-flight save fails, rollback still applies", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;
	disk.failNext();
	const rolling = plugin.rollbackCityCacheMigration();
	gate.release.resolve();
	await assert.rejects(saving, /mock disk failure/);
	const rolled = await rolling;
	const last = lastWrite(disk);
	tryRecord("P4e-upstream-save-fails", () => {
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

// ---------------------------------------------------------------------------
// P5: post-rollback edits, suppression, unknown keys, non-cache edits
// ---------------------------------------------------------------------------
test("P5a post-rollback settings + city edits complete and persist", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const rolled = await plugin.rollbackCityCacheMigration();
	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const [saved, selected] = await Promise.all([saving, selecting]);
	const last = lastWrite(disk);
	tryRecord("P5a-post-rollback-edits", () => {
		assert.equal(rolled, true);
		assert.equal(saved, true);
		assert.equal(selected, true);
		assert.equal(last.diaryFolder, "日记");
		assert.equal(last.cityCacheVersion, 1);
		assert.ok("北京" in last.cityAliases);
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
});

test("P5b rollback preserves unknown keys and non-cache edits", async () => {
	const raw = legacyRaw({ futureSchema: { keep: true }, weatherKey: "天气" });
	const { plugin, disk } = await createPlugin(raw);
	plugin.settings.diaryFolder = "自定义";
	const rolled = await plugin.rollbackCityCacheMigration();
	const write = lastWrite(disk) as unknown as Record<string, unknown>;
	tryRecord("P5b-unknown-keys", () => {
		assert.equal(rolled, true);
		assert.equal(write.cityCacheVersion, 0);
		assert.deepEqual(write.futureSchema, { keep: true });
		assert.equal(write.weatherKey, "天气");
		assert.equal(write.diaryFolder, "自定义");
		assert.deepEqual(write.savedLocations, { 上海: { ...SHANGHAI } });
	});
});

test("P5c same-session suppression: saved edit after rollback does not re-migrate", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const rolled = await plugin.rollbackCityCacheMigration();
	plugin.settings.diaryFolder = "日记";
	const saved = await plugin.saveSettings();
	const last = lastWrite(disk);
	tryRecord("P5c-suppression", () => {
		assert.equal(rolled, true);
		assert.equal(saved, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.equal(last.cityCacheBackup, null);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(last.savedLocations, { 上海: { ...SHANGHAI } });
	});
});

// ---------------------------------------------------------------------------
// P6: note-fill / late geocoding interleaved with a same-turn settings edit
// ---------------------------------------------------------------------------
async function setupFill() {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 地点: "上海" });
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	await plugin.onload();
	const run = () => (plugin as unknown as { runFill(f: unknown, force: boolean): Promise<string> })
		.runFill(file, false);
	return { requests, vault, file, plugin, run };
}

function geocodeResponse(latitude = 31) {
	return {
		json: {
			results: [{ id: 1796236, name: "上海", latitude, longitude: 121, timezone: "Asia/Shanghai" }],
		},
	};
}

function mockData(url: string) {
	const date = startDateOf(url);
	return { json: url.includes("air-quality") ? airQualityResponse(date) : weatherResponse(date) };
}

test("P6a geocode resolves and settings save begins in the same turn", async () => {
	const { requests, vault, file, plugin, run } = await setupFill();
	const geo = deferred<{ json: unknown }>();
	requests.handler = async (url) => (url.includes("geocoding") ? geo.promise : mockData(url));
	const pending = run();
	await new Promise<void>((resolve) => setImmediate(resolve));

	// Same synchronous turn: release geocoding, then start a settings save.
	geo.resolve(geocodeResponse());
	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();

	const status = await pending;
	await saving;
	const fm = vault.frontmatter(file.path);
	const aliases = Object.keys(plugin.settings.cityAliases);
	tryRecord("P6a-late-geocode-same-turn", () => {
		assert.equal(status, "conflict", "stale fill must not write the note");
		assert.equal(fm["天气"], undefined, "no weather written by stale fill");
		assert.equal(aliases.length, 0, "stale fill must not commit a city cache");
	});
	console.log(`DETAIL P6a status=${status} aliases=${JSON.stringify(aliases)} weather=${JSON.stringify(fm["天气"])}`);
});

test("P6b geocode resolves after save begins (separate turns)", async () => {
	const { requests, vault, file, plugin, run } = await setupFill();
	const geo = deferred<{ json: unknown }>();
	requests.handler = async (url) => (url.includes("geocoding") ? geo.promise : mockData(url));
	const pending = run();
	await new Promise<void>((resolve) => setImmediate(resolve));

	plugin.settings.weatherKey = "新天气";
	const saving = await plugin.saveSettings();
	geo.resolve(geocodeResponse());
	const status = await pending;
	const fm = vault.frontmatter(file.path);
	tryRecord("P6b-late-geocode-after-save", () => {
		assert.equal(saving, true);
		assert.equal(status, "conflict");
		assert.equal(fm["天气"], undefined);
	});
});

// ---------------------------------------------------------------------------
// P7: no unhandled rejection / hang after failed rollback
// ---------------------------------------------------------------------------
test("P7 rollback failure produces no unhandled rejection and clears barrier", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const unhandled: unknown[] = [];
	const handler = (reason: unknown) => unhandled.push(reason);
	process.on("unhandledRejection", handler);
	try {
		disk.failNext();
		const failed = await plugin.rollbackCityCacheMigration();
		// Let all microtasks settle.
		await new Promise<void>((resolve) => setImmediate(resolve));
		const pending = (plugin as unknown as { pendingSettingsRollback: unknown }).pendingSettingsRollback;
		tryRecord("P7-failed-rollback-clean", () => {
			assert.equal(failed, false);
			assert.equal(unhandled.length, 0, "no unhandled rejection");
			assert.equal(pending, null, "barrier must be cleared");
		});
	} finally {
		process.off("unhandledRejection", handler);
	}
});

// ---------------------------------------------------------------------------
// P0b: delayed version bump can let a cache task enqueued first commit
// (same-turn contrivance; baseline bumps version synchronously)
// ---------------------------------------------------------------------------
test("P0b auto cache enqueued just before a same-turn settings save", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const version = plugin.getSettingsVersion();
	const writesBefore = disk.writes.length;
	const caching = autoCache(plugin, "广州", GUANGZHOU, version);
	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();
	const [cached, saved] = await Promise.all([caching, saving]);
	console.log(
		`DETAIL P0b cached=${JSON.stringify(cached)} saved=${saved} writes=${disk.writes.length - writesBefore} aliases=${JSON.stringify(Object.keys(plugin.settings.cityAliases))}`,
	);
	record(
		"P0b-cache-then-save-same-turn",
		true,
		`cached=${cached ? "committed" : "skipped"} extraWrites=${disk.writes.length - writesBefore}`,
	);
});

// ---------------------------------------------------------------------------
// P4f: a failed rollback keeps non-cache edits made during its disk write
// ---------------------------------------------------------------------------
test("P4f failed rollback preserves a non-cache edit made during the write", async () => {
	const disk = createDisk();
	const { plugin } = await createPlugin(legacyRaw(), disk);
	const gate = disk.blockCall(2); // call 1 = load migration, call 2 = rollback
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;
	plugin.settings.diaryFolder = "日记";
	disk.failNext();
	gate.release.resolve();
	const failed = await rolling;
	const memory = {
		version: plugin.settings.cityCacheVersion,
		backup: plugin.settings.cityCacheBackup !== null,
		diaryFolder: plugin.settings.diaryFolder,
	};
	plugin.settings.weatherKey = "天气";
	const saved = await plugin.saveSettings();
	const last = lastWrite(disk);
	tryRecord("P4f-failed-rollback-keeps-edit", () => {
		assert.equal(failed, false);
		assert.equal(memory.version, 1, "failed rollback restores migrated state");
		assert.equal(memory.backup, true, "backup retained for retry");
		assert.equal(memory.diaryFolder, "日记", "non-cache edit survives failure restore");
		assert.equal(saved, true);
		assert.equal(last.cityCacheVersion, 1);
		assert.equal(last.diaryFolder, "日记");
	});
	console.log(`DETAIL P4f ${JSON.stringify(memory)}`);
});

test("P3c queued auto cache then rollback (queue busy)", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const version = plugin.getSettingsVersion();
	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;
	const caching = autoCache(plugin, "广州", GUANGZHOU, version);
	const rolling = plugin.rollbackCityCacheMigration();
	gate.release.resolve();
	const [saved, cached, rolled] = await Promise.all([saving, caching, rolling]);
	const last = lastWrite(disk);
	tryRecord("P3c-queued-cache-then-rollback", () => {
		assert.equal(saved, true);
		assert.equal(rolled, true);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
	console.log(`DETAIL P3c cached=${JSON.stringify(cached)} sequence=${disk.writes.map((w) => `v${w.cityCacheVersion}[${Object.keys(w.cityAliases).join(",")}]`).join(" -> ")}`);
});

test("P3d rollback then queued auto cache (queue busy)", async () => {
	const { plugin, disk } = await createPlugin(legacyRaw());
	const version = plugin.getSettingsVersion();
	const gate = disk.blockNext();
	const saving = plugin.saveSettings();
	await gate.started.promise;
	const rolling = plugin.rollbackCityCacheMigration();
	const caching = autoCache(plugin, "广州", GUANGZHOU, version);
	gate.release.resolve();
	const [saved, cached, rolled] = await Promise.all([saving, caching, rolling]);
	const last = lastWrite(disk);
	tryRecord("P3d-rollback-then-queued-cache", () => {
		assert.equal(saved, true);
		assert.equal(rolled, true);
		assert.equal(cached, null);
		assert.equal(last.cityCacheVersion, 0);
		assert.deepEqual(last.cityAliases, {});
		assert.deepEqual(cityView(plugin.settings), cityView(last));
	});
	console.log(`DETAIL P3d cached=${JSON.stringify(cached)} sequence=${disk.writes.map((w) => `v${w.cityCacheVersion}[${Object.keys(w.cityAliases).join(",")}]`).join(" -> ")}`);
});
