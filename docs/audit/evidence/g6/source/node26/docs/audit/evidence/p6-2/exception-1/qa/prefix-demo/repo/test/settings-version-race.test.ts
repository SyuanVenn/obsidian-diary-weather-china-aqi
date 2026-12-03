import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "../src/main";
import type { PluginSettings } from "../src/settings";
import type { CityLocation } from "../src/types";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import type { Deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

/**
 * REPAIR-004 / QA2-R4-1 regression: a pending rollback barrier must not defer
 * the settingsVersion bump of saveSettings()/saveCityChoice().
 *
 * A cached-city fill resolves its location before the network request and does
 * not enter the settings write queue, so the configVersion guard is its only
 * protection. If the version bump waits for a slow rollback disk write, the
 * fill passes every guard and writes the pre-edit default city and weather.
 */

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

function legacyRaw(): Record<string, unknown> {
	return {
		defaultCity: "上海",
		savedLocations: { 上海: { ...SHANGHAI } },
	};
}

/** Let the fill's pending continuations run without releasing the disk gate. */
async function settle(): Promise<void> {
	await new Promise<void>((resolve) => setImmediate(resolve));
	await new Promise<void>((resolve) => setImmediate(resolve));
}

async function createPlugin(disk: DiskHarness): Promise<DiaryWeatherPlugin> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(legacyRaw());
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();
	return plugin;
}

interface CachedFill {
	plugin: DiaryWeatherPlugin;
	vault: SyntheticVault;
	file: { path: string };
	requests: TestRequests;
	disk: DiskHarness;
	weather: Deferred<{ json: unknown }>;
	run: Promise<string>;
}

/**
 * Start a fill whose location is already cached (上海), so no geocoding or
 * cache write stands between the deferred weather response and the note write.
 */
async function setupCachedFill(disk: DiskHarness): Promise<CachedFill> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	// No 地点 field: the fill must write the configured default city.
	const file = vault.createFile("2024-01-01.md", {});
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(legacyRaw());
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
	return { plugin, vault, file, requests, disk, weather, run };
}

// ---------------------------------------------------------------------------
// QA2-R4-1: saveSettings during a slow rollback disk write.
// ---------------------------------------------------------------------------
test("saveSettings invalidates a cached-city fill while a rollback is writing", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);
	assert.equal(plugin.getSettingsVersion(), 1, "load migration ran");

	// call 1 = load migration; call 2 = rollback disk write (blocked).
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	// The user edits the default city and saves while the rollback is writing.
	plugin.settings.defaultCity = "北京";
	const versionBeforeSave = plugin.getSettingsVersion();
	const saving = plugin.saveSettings();
	const versionAfterCall = plugin.getSettingsVersion();

	const problems: string[] = [];
	if (versionAfterCall !== versionBeforeSave + 1) {
		problems.push(
			`settingsVersion must be bumped synchronously even with a pending rollback: ` +
				`before=${versionBeforeSave} afterCall=${versionAfterCall}`,
		);
	}

	// Release the weather response but keep the rollback disk write blocked.
	weather.resolve({ json: weatherResponse("2024-01-01") });
	await settle();

	const duringGate = vault.frontmatter(file.path);
	if (duringGate["地点"] !== undefined) {
		problems.push(`stale fill wrote the old default city: ${JSON.stringify(duringGate["地点"])}`);
	}
	if (duringGate["天气"] !== undefined) {
		problems.push(`stale fill wrote weather: ${JSON.stringify(duringGate["天气"])}`);
	}

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const finalFrontmatter = vault.frontmatter(file.path);
	const lastWrite = disk.writes[disk.writes.length - 1];

	if (!rolled) {
		problems.push("the rollback must complete");
	}
	if (!saved) {
		problems.push("the later save must persist the user's edit");
	}
	if (status !== "conflict") {
		problems.push(`the stale fill must report conflict, got ${status}`);
	}
	if (finalFrontmatter["地点"] !== undefined) {
		problems.push(`no stale location may remain in the note: ${JSON.stringify(finalFrontmatter["地点"])}`);
	}
	if (finalFrontmatter["天气"] !== undefined) {
		problems.push(`no stale weather may remain in the note: ${JSON.stringify(finalFrontmatter["天气"])}`);
	}
	if (lastWrite?.defaultCity !== "北京") {
		problems.push(`the user's edit must not be lost, last write defaultCity=${JSON.stringify(lastWrite?.defaultCity)}`);
	}
	if (lastWrite?.cityCacheVersion !== 0) {
		problems.push(`the rollback must land before the save snapshot, cityCacheVersion=${lastWrite?.cityCacheVersion}`);
	}
	assert.deepEqual(problems, []);
});

// ---------------------------------------------------------------------------
// QA2-R4-1: saveCityChoice during a slow rollback disk write.
// ---------------------------------------------------------------------------
test("saveCityChoice invalidates a cached-city fill while a rollback is writing", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);

	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	const versionBeforeSave = plugin.getSettingsVersion();
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const versionAfterCall = plugin.getSettingsVersion();

	const problems: string[] = [];
	if (versionAfterCall !== versionBeforeSave + 1) {
		problems.push(
			`saveCityChoice must invalidate synchronously even with a pending rollback: ` +
				`before=${versionBeforeSave} afterCall=${versionAfterCall}`,
		);
	}

	weather.resolve({ json: weatherResponse("2024-01-01") });
	await settle();

	const duringGate = vault.frontmatter(file.path);
	if (duringGate["地点"] !== undefined) {
		problems.push(`stale fill wrote the old default city: ${JSON.stringify(duringGate["地点"])}`);
	}
	if (duringGate["天气"] !== undefined) {
		problems.push(`stale fill wrote weather: ${JSON.stringify(duringGate["天气"])}`);
	}

	gate.release.resolve();
	const [rolled, selected] = await Promise.all([rolling, selecting]);
	const status = await run;
	const finalFrontmatter = vault.frontmatter(file.path);
	const lastWrite = disk.writes[disk.writes.length - 1];

	if (!rolled) {
		problems.push("the rollback must complete");
	}
	if (!selected) {
		problems.push("the selection must persist");
	}
	if (status !== "conflict") {
		problems.push(`the stale fill must report conflict, got ${status}`);
	}
	if (finalFrontmatter["地点"] !== undefined) {
		problems.push(`no stale location may remain in the note: ${JSON.stringify(finalFrontmatter["地点"])}`);
	}
	if (finalFrontmatter["天气"] !== undefined) {
		problems.push(`no stale weather may remain in the note: ${JSON.stringify(finalFrontmatter["天气"])}`);
	}
	if (lastWrite?.defaultCity !== "北京") {
		problems.push(`the user's edit must not be lost, last write defaultCity=${JSON.stringify(lastWrite?.defaultCity)}`);
	}
	if (lastWrite?.cityCacheVersion !== 1) {
		problems.push(`the selection must snapshot after the rollback, cityCacheVersion=${lastWrite?.cityCacheVersion}`);
	}
	if (!("北京" in (lastWrite?.cityAliases ?? {}))) {
		problems.push("the selection must be persisted to the alias map");
	}
	assert.deepEqual(problems, []);
});

// ---------------------------------------------------------------------------
// Control: without a barrier the version bump was already synchronous.
// ---------------------------------------------------------------------------
test("saveSettings without a rollback still invalidates a cached-city fill", async () => {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);
	const versionBeforeSave = plugin.getSettingsVersion();

	plugin.settings.defaultCity = "北京";
	const saving = plugin.saveSettings();
	assert.equal(
		plugin.getSettingsVersion(),
		versionBeforeSave + 1,
		"no barrier means no deferral",
	);

	weather.resolve({ json: weatherResponse("2024-01-01") });
	await settle();
	const duringFill = vault.frontmatter(file.path);
	assert.equal(duringFill["地点"], undefined);
	assert.equal(duringFill["天气"], undefined);

	assert.equal(await saving, true);
	assert.equal(await run, "conflict");
});

// ---------------------------------------------------------------------------
// Existing protection: a geocoding fill commits its cache through the settings
// queue, so it observes the rollback/version change and must not write.
// ---------------------------------------------------------------------------
test("geocoding fills stay protected by the settings queue during a rollback", async () => {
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
				{
					id: 1796236,
					name: "广州",
					latitude: GUANGZHOU.lat,
					longitude: GUANGZHOU.lon,
					timezone: GUANGZHOU.timezone,
				},
			],
		},
	});
	await settle();
	const duringGate = vault.frontmatter(file.path);
	assert.equal(duringGate["地点"], "广州", "pre-existing note location is preserved");
	assert.equal(duringGate["天气"], undefined, "no note write during the barrier");

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	assert.equal(rolled, true);
	assert.equal(saved, true);
	assert.equal(await run, "conflict", "the geocoding fill must abort on the version change");
	assert.equal(vault.frontmatter(file.path)["地点"], "广州");
	const guangzhouWrites = disk.writes.filter(
		(write) => "广州" in (write.cityAliases ?? {}),
	).length;
	assert.equal(guangzhouWrites, 0, "a stale geocode must not commit a city cache");
});

// ---------------------------------------------------------------------------
// Ordering: a save registered before the rollback still persists after it.
// ---------------------------------------------------------------------------
test("a save registered during a blocked rollback still lands after the rollback", async () => {
	const disk = createDisk();
	const plugin = await createPlugin(disk);
	assert.equal(plugin.getSettingsVersion(), 1);

	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	assert.equal(plugin.getSettingsVersion(), 2, "the save bumps before waiting");

	gate.release.resolve();
	assert.deepEqual(await Promise.all([rolling, saving]), [true, true]);

	const lastWrite = disk.writes[disk.writes.length - 1];
	assert.equal(lastWrite?.diaryFolder, "日记");
	assert.equal(lastWrite?.cityCacheVersion, 0, "the save snapshots after the rollback");
	assert.equal(plugin.settings.cityCacheVersion, 0);
});

// ---------------------------------------------------------------------------
// Failure path: a failed rollback barrier still lets the save land, and a retry
// applies while preserving the edit.
// ---------------------------------------------------------------------------
test("a save waiting on a failed rollback still lands before a successful retry", async () => {
	const disk = createDisk();
	// call 1 = load migration; call 2 = failed rollback; call 3 = save;
	// call 4 = successful retry.
	disk.failCall(2);
	const plugin = await createPlugin(disk);

	const failed = plugin.rollbackCityCacheMigration();
	plugin.settings.defaultCity = "北京";
	const versionBeforeSave = plugin.getSettingsVersion();
	const saving = plugin.saveSettings();
	assert.equal(
		plugin.getSettingsVersion(),
		versionBeforeSave + 1,
		"a failed rollback barrier must not defer the version bump",
	);

	assert.equal(await failed, false);
	assert.equal(await saving, true);
	assert.equal(await plugin.rollbackCityCacheMigration(), true);

	const lastWrite = disk.writes[disk.writes.length - 1];
	assert.equal(lastWrite?.defaultCity, "北京");
	assert.equal(lastWrite?.cityCacheVersion, 0);
	assert.equal(
		plugin.getSettingsVersion(),
		versionBeforeSave + 2,
		"the save and the successful retry both bump the version",
	);
});
