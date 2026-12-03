import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/main";
import type { PluginSettings } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/settings";
import { deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import type { Deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import { SyntheticVault } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/syntheticVault";
import { FakeClock, installWindow } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/clock";
import { TestRequests, airQualityResponse, startDateOf, weatherResponse } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/fixtures";

const VARIANT = "candidate85f7faf";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	runFill(file: unknown, force: boolean): Promise<string>;
}

interface WriteGate {
	readonly started: Deferred<void>;
	readonly release: Deferred<void>;
}

interface DiskHarness {
	readonly writes: PluginSettings[];
	readonly calls: number;
	blockCall(callNumber: number): WriteGate;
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
		async save(data: unknown) {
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

const BEIJING = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo",
	providerId: 1816670,
};

function legacyRaw(): Record<string, unknown> {
	return {
		defaultCity: "上海",
		savedLocations: { 上海: { ...SHANGHAI } },
	};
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

interface FillSetup {
	plugin: DiaryWeatherPlugin;
	vault: SyntheticVault;
	file: { path: string };
	requests: TestRequests;
	disk: DiskHarness;
	weather: Deferred<{ json: unknown }>;
	run: Promise<string>;
}

/**
 * Start a fill whose location is already cached (上海), so no geocoding /
 * cacheLocation queue hop stands between the network fetch and the note write.
 * The weather response is deferred so the test can control the interleaving.
 */
async function setupCachedFill(disk: DiskHarness, raw = legacyRaw()): Promise<{
	plugin: DiaryWeatherPlugin;
	vault: SyntheticVault;
	file: { path: string };
	requests: TestRequests;
	weather: Deferred<{ json: unknown }>;
	run: Promise<string>;
}> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	// No 地点 field: the fill must write the configured default city.
	const file = vault.createFile("2024-01-01.md", {});
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(raw);
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();

	const weather = deferred<{ json: unknown }>();
	requests.handler = async (url) => {
		if (url.includes("geocoding")) {
			return { json: { results: [] } };
		}
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return weather.promise;
	};

	const run = internals.runFill(file, false);
	// Let the fill reach the deferred weather request.
	await new Promise<void>((resolve) => setImmediate(resolve));
	return { plugin, vault, file, requests, weather, run };
}

// ---------------------------------------------------------------------------
// Q1: with a pending rollback barrier, saveSettings waits for the rollback
// before bumping settingsVersion. Does an old fill observe the stale version
// and write to the note?
// ---------------------------------------------------------------------------
test("Q1 pending rollback barrier: stale fill writes the old default city", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);

	// call 1 = load migration; call 2 = rollback disk write (blocked).
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	// The user edits settings and saves while the rollback is still writing.
	plugin.settings.defaultCity = "北京";
	const versionBeforeSave = plugin.getSettingsVersion();
	const saving = plugin.saveSettings();
	const versionAfterCall = plugin.getSettingsVersion();

	// Release the in-flight weather request while settingsVersion is unchanged.
	weather.resolve({
		json: weatherResponse("2024-01-01"),
	});
	await new Promise<void>((resolve) => setImmediate(resolve));
	await new Promise<void>((resolve) => setImmediate(resolve));

	const duringGate = vault.frontmatter(file.path);

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const finalFm = vault.frontmatter(file.path);
	const lastWrite = disk.writes[disk.writes.length - 1];

	console.log(
		`DETAIL Q1 versionBeforeSave=${versionBeforeSave} versionAfterSaveCall=${versionAfterCall} ` +
			`rolled=${rolled} saved=${saved} status=${status} ` +
			`locationDuringGate=${JSON.stringify(duringGate["地点"])} ` +
			`weatherDuringGate=${JSON.stringify(duringGate["天气"])} ` +
			`finalLocation=${JSON.stringify(finalFm["地点"])} ` +
			`lastWriteDefaultCity=${JSON.stringify(lastWrite?.defaultCity)} writeCities=${disk.writes.map((w) => w.defaultCity).join(",")}`,
	);
	tryRecord("Q1-pending-rollback-stale-note-write", () => {
		// The save must invalidate in-flight work at call time, even when a
		// rollback barrier is currently pending.
		assert.equal(
			versionAfterCall,
			versionBeforeSave + 1,
			"settingsVersion must be bumped synchronously even with a pending rollback",
		);
		// The stale fill must not write the pre-edit default city.
		assert.equal(
			duringGate["地点"],
			undefined,
			"stale fill wrote the old default city while saveSettings was waiting",
		);
		assert.equal(duringGate["天气"], undefined, "stale fill wrote weather");
		assert.equal(status, "conflict", "fill must report conflict");
		assert.equal(rolled, true);
		assert.equal(saved, true);
	});
});

// ---------------------------------------------------------------------------
// Q0 control: identical fill + settings edit + save, but no rollback barrier.
// The save must invalidate the fill synchronously.
// ---------------------------------------------------------------------------
test("Q0 no barrier: same fill + settings save aborts the fill", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);

	plugin.settings.defaultCity = "北京";
	const saving = plugin.saveSettings();
	const immediateAfterCall = plugin.getSettingsVersion();

	weather.resolve({
		json: weatherResponse("2024-01-01"),
	});
	await new Promise<void>((resolve) => setImmediate(resolve));
	await new Promise<void>((resolve) => setImmediate(resolve));

	const fm = vault.frontmatter(file.path);
	const saved = await saving;
	const status = await run;
	console.log(
		`DETAIL Q0 immediateAfterCall=${immediateAfterCall} saved=${saved} status=${status} ` +
			`location=${JSON.stringify(fm["地点"])} weather=${JSON.stringify(fm["天气"])}`,
	);
	tryRecord("Q0-no-barrier-fill-aborts", () => {
		assert.equal(immediateAfterCall, 2, "version must bump synchronously without a barrier");
		assert.equal(fm["地点"], undefined, "no stale note write");
		assert.equal(fm["天气"], undefined, "no stale note write");
		assert.equal(status, "conflict");
		assert.equal(saved, true);
	});
});

// ---------------------------------------------------------------------------
// Q2: fully-cached fill + pending rollback barrier, but the save is delayed by
// one macrotask only (gate released after one tick). Does the fill still get
// through the version check in that window?
// ---------------------------------------------------------------------------
test("Q2 pending rollback barrier, one-tick release: window characterization", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);

	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	const saving = plugin.saveSettings();

	weather.resolve({
		json: weatherResponse("2024-01-01"),
	});
	// Release the rollback write almost immediately, then let everything settle.
	await Promise.resolve();
	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const fm = vault.frontmatter(file.path);
	console.log(
		`DETAIL Q2 rolled=${rolled} saved=${saved} status=${status} ` +
			`location=${JSON.stringify(fm["地点"])} weather=${JSON.stringify(fm["天气"])}`,
	);
	record(
		"Q2-one-tick-window",
		true,
		`status=${status} locationWritten=${fm["地点"] !== undefined} weatherWritten=${fm["天气"] !== undefined}`,
	);
});

// ---------------------------------------------------------------------------
// Q3: geocoding path under the same pending-rollback barrier. The cache write
// is a settings-queue task, so it should be serialized behind the rollback and
// observe the version change; the note must stay untouched.
// ---------------------------------------------------------------------------
test("Q3 pending rollback barrier: geocoding fill stays protected", async () => {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 地点: "广州" });
	const disk = createDisk();
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(legacyRaw());
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();

	const geo = deferred<{ json: unknown }>();
	requests.handler = async (url) => {
		if (url.includes("geocoding")) {
			return geo.promise;
		}
		const date = startDateOf(url);
		return {
			json: url.includes("air-quality")
				? airQualityResponse(date)
				: weatherResponse(date),
		};
	};
	const run = internals.runFill(file, false);
	await new Promise<void>((resolve) => setImmediate(resolve));

	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.weatherKey = "新天气";
	const saving = plugin.saveSettings();

	geo.resolve({
		json: {
			results: [
				{ id: 1796236, name: "广州", latitude: 23.12, longitude: 113.26, timezone: "Asia/Shanghai" },
			],
		},
	});
	await new Promise<void>((resolve) => setImmediate(resolve));
	await new Promise<void>((resolve) => setImmediate(resolve));
	const duringGate = vault.frontmatter(file.path);

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const finalFm = vault.frontmatter(file.path);
	const guangzhouWrites = disk.writes.filter(
		(write) => "广州" in (write.cityAliases ?? {}),
	).length;
	console.log(
		`DETAIL Q3 rolled=${rolled} saved=${saved} status=${status} ` +
			`locationDuringGate=${JSON.stringify(duringGate["地点"])} ` +
			`weatherDuringGate=${JSON.stringify(duringGate["天气"])} ` +
			`finalLocation=${JSON.stringify(finalFm["地点"])} guangzhouWrites=${guangzhouWrites}`,
	);
	tryRecord("Q3-geocode-path-protected", () => {
		assert.equal(duringGate["地点"], "广州", "pre-existing note location is preserved");
		assert.equal(duringGate["天气"], undefined, "no note write during the barrier");
		assert.equal(status, "conflict", "geocoding fill must abort on the version change");
		assert.equal(finalFm["地点"], "广州", "note location preserved");
		assert.equal(guangzhouWrites, 0, "stale geocode must not commit a city cache");
		assert.equal(rolled, true);
		assert.equal(saved, true);
	});
});

// ---------------------------------------------------------------------------
// Q1b: same pending-barrier window, but the user action is saveCityChoice.
// The version bump sits behind the same barrier.
// ---------------------------------------------------------------------------
test("Q1b pending rollback barrier: saveCityChoice also delays invalidation", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);

	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	const versionBeforeSave = plugin.getSettingsVersion();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const versionAfterCall = plugin.getSettingsVersion();

	weather.resolve({
		json: weatherResponse("2024-01-01"),
	});
	await new Promise<void>((resolve) => setImmediate(resolve));
	await new Promise<void>((resolve) => setImmediate(resolve));
	const duringGate = vault.frontmatter(file.path);

	gate.release.resolve();
	const [rolled, selected] = await Promise.all([rolling, selecting]);
	const status = await run;
	console.log(
		`DETAIL Q1b versionBeforeSave=${versionBeforeSave} versionAfterCall=${versionAfterCall} ` +
			`rolled=${rolled} selected=${selected} status=${status} ` +
			`locationDuringGate=${JSON.stringify(duringGate["地点"])} ` +
			`weatherDuringGate=${JSON.stringify(duringGate["天气"])}`,
	);
	tryRecord("Q1b-saveCityChoice-delays-invalidation", () => {
		assert.equal(
			versionAfterCall,
			versionBeforeSave + 1,
			"saveCityChoice must invalidate synchronously even with a pending rollback",
		);
		assert.equal(duringGate["地点"], undefined, "stale fill wrote the old default city");
		assert.equal(duringGate["天气"], undefined, "stale fill wrote weather");
		assert.equal(status, "conflict");
		assert.equal(rolled, true);
		assert.equal(selected, true);
	});
});
