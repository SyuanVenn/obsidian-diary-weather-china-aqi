/**
 * QA3 independent minimal counterexample probe.
 * Deliberately written from scratch (not imported from probe-template or
 * probe2-template) to test the QA2-R4-1 acceptance focus and its neighbours.
 */
import DiaryWeatherPlugin from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/main";
import type { PluginSettings } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/settings";
import type { CityLocation } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/src/types";
import { deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import type { Deferred } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/deferred";
import { SyntheticVault } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/syntheticVault";
import { FakeClock, installWindow } from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "/tmp/diary-repair004-qa3-evidence/roots/candidate85f7faf/test/harness/fixtures";

const VARIANT = "candidate85f7faf";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	runFill(file: unknown, force: boolean): Promise<string>;
}

interface Gate {
	readonly started: Deferred<void>;
	readonly release: Deferred<void>;
}

interface Disk {
	readonly writes: PluginSettings[];
	readonly calls: number;
	blockCall(n: number): Gate;
	failCall(n: number): void;
	save(data: unknown): Promise<void>;
}

function createDisk(): Disk {
	const state = {
		writes: [] as PluginSettings[],
		calls: 0,
		failCalls: new Set<number>(),
		gates: new Map<number, Gate>(),
	};
	return {
		get writes() {
			return state.writes;
		},
		get calls() {
			return state.calls;
		},
		blockCall(n) {
			const gate: Gate = { started: deferred<void>(), release: deferred<void>() };
			state.gates.set(n, gate);
			return gate;
		},
		failCall(n) {
			state.failCalls.add(n);
		},
		async save(data: unknown) {
			const call = ++state.calls;
			const gate = state.gates.get(call);
			if (gate) {
				state.gates.delete(call);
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

function legacyRaw(extra: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		defaultCity: "上海",
		savedLocations: { 上海: { ...SHANGHAI } },
		...extra,
	};
}

function settle(): Promise<void> {
	return new Promise<void>((resolve) => setImmediate(resolve));
}
async function settleTwice(): Promise<void> {
	await settle();
	await settle();
}

async function createPlugin(
	raw: Record<string, unknown>,
	disk: Disk,
): Promise<DiaryWeatherPlugin> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(raw);
	internals.saveData = (data) => disk.save(data);
	await plugin.onload();
	return plugin;
}

interface CachedFill {
	plugin: DiaryWeatherPlugin;
	vault: SyntheticVault;
	file: { path: string };
	weather: Deferred<{ json: unknown }>;
	run: Promise<string>;
}

async function setupCachedFill(disk: Disk): Promise<CachedFill> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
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
	await settle();
	return { plugin, vault, file, weather, run };
}

function lastWrite(disk: Disk): PluginSettings | undefined {
	return disk.writes[disk.writes.length - 1];
}

function record(name: string, problems: string[], detail = ""): void {
	const ok = problems.length === 0;
	const suffix = ok ? "ok" : problems.join(" | ");
	console.log(`PROBE_RESULT ${VARIANT} ${name} ${ok ? "PASS" : "FAIL"} :: ${suffix}${detail ? ` [${detail}]` : ""}`);
}

// I1: rollback disk write blocked; saveSettings must invalidate immediately,
// the stale fill must not write, and the save snapshot must wait for the gate.
async function i1(): Promise<void> {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);
	const p: string[] = [];
	const before = plugin.getSettingsVersion();
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	const saving = plugin.saveSettings();
	const afterCall = plugin.getSettingsVersion();
	const callsAfterSaveCall = disk.calls;

	weather.resolve({ json: weatherResponse("2024-01-01") });
	await settleTwice();
	const duringGate = vault.frontmatter(file.path);
	const callsWhileGateHeld = disk.calls;

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const last = lastWrite(disk);

	if (afterCall !== before + 1) p.push(`version not bumped synchronously: before=${before} afterCall=${afterCall}`);
	if (callsAfterSaveCall !== 2) p.push(`save wrote before the barrier: callsAfterSaveCall=${callsAfterSaveCall}`);
	if (duringGate["地点"] !== undefined) p.push(`stale 地点 written: ${JSON.stringify(duringGate["地点"])}`);
	if (duringGate["天气"] !== undefined) p.push(`stale 天气 written: ${JSON.stringify(duringGate["天气"])}`);
	if (callsWhileGateHeld !== 2) p.push(`save snapshot started before gate release: calls=${callsWhileGateHeld}`);
	if (!rolled) p.push("rollback did not complete");
	if (!saved) p.push("save did not complete");
	if (status !== "conflict") p.push(`stale fill status=${status}`);
	const final = vault.frontmatter(file.path);
	if (final["地点"] !== undefined) p.push(`final note has 地点=${JSON.stringify(final["地点"])}`);
	if (final["天气"] !== undefined) p.push(`final note has 天气=${JSON.stringify(final["天气"])}`);
	if (last?.defaultCity !== "北京") p.push(`edit lost: last defaultCity=${JSON.stringify(last?.defaultCity)}`);
	if (last?.cityCacheVersion !== 0) p.push(`rollback not last: cityCacheVersion=${last?.cityCacheVersion}`);
	if (last?.cityCacheBackup != null) p.push("backup resurrected on disk");
	record("I1-saveSettings-during-slow-rollback", p, `status=${status} version=${before}->${afterCall}`);
}

// I1b: the old weather response is already resolved before saveSettings is
// called; the save call must still invalidate the pending fill synchronously.
async function i1b(): Promise<void> {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);
	const p: string[] = [];
	const before = plugin.getSettingsVersion();
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	weather.resolve({ json: weatherResponse("2024-01-01") });
	// Weather continuation is now queued but has not run; save in the same turn.
	const saving = plugin.saveSettings();
	const afterCall = plugin.getSettingsVersion();
	await settleTwice();
	const duringGate = vault.frontmatter(file.path);

	gate.release.resolve();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const status = await run;
	const last = lastWrite(disk);

	if (afterCall !== before + 1) p.push(`version not bumped synchronously: ${before}->${afterCall}`);
	if (duringGate["地点"] !== undefined) p.push(`stale 地点 written: ${JSON.stringify(duringGate["地点"])}`);
	if (duringGate["天气"] !== undefined) p.push(`stale 天气 written: ${JSON.stringify(duringGate["天气"])}`);
	if (!rolled || !saved) p.push(`rolled=${rolled} saved=${saved}`);
	if (status !== "conflict") p.push(`status=${status}`);
	if (last?.cityCacheVersion !== 0) p.push(`rollback not last: cityCacheVersion=${last?.cityCacheVersion}`);
	record("I1b-weather-resolved-first-then-save", p, `status=${status} version=${before}->${afterCall}`);
}

// I2: same as I1 for saveCityChoice.
async function i2(): Promise<void> {
	const disk = createDisk();
	const { plugin, vault, file, weather, run } = await setupCachedFill(disk);
	const p: string[] = [];
	const before = plugin.getSettingsVersion();
	const gate = disk.blockCall(2);
	const rolling = plugin.rollbackCityCacheMigration();
	await gate.started.promise;

	plugin.settings.defaultCity = "北京";
	const selecting = plugin.saveCityChoice(BEIJING, false);
	const afterCall = plugin.getSettingsVersion();
	const callsAfterCall = disk.calls;

	weather.resolve({ json: weatherResponse("2024-01-01") });
	await settleTwice();
	const duringGate = vault.frontmatter(file.path);
	const callsWhileGateHeld = disk.calls;

	gate.release.resolve();
	const [rolled, selected] = await Promise.all([rolling, selecting]);
	const status = await run;
	const last = lastWrite(disk);

	if (afterCall !== before + 1) p.push(`version not bumped synchronously: ${before}->${afterCall}`);
	if (callsAfterCall !== 2) p.push(`selection wrote before the barrier: calls=${callsAfterCall}`);
	if (duringGate["地点"] !== undefined) p.push(`stale 地点 written: ${JSON.stringify(duringGate["地点"])}`);
	if (duringGate["天气"] !== undefined) p.push(`stale 天气 written: ${JSON.stringify(duringGate["天气"])}`);
	if (callsWhileGateHeld !== 2) p.push(`selection snapshot started before gate: calls=${callsWhileGateHeld}`);
	if (!rolled || !selected) p.push(`rolled=${rolled} selected=${selected}`);
	if (status !== "conflict") p.push(`status=${status}`);
	if (last?.cityCacheVersion !== 1) p.push(`selection snapshot not after rollback: v=${last?.cityCacheVersion}`);
	if (!("北京" in (last?.cityAliases ?? {}))) p.push("selection alias missing");
	if (last?.defaultCity !== "北京") p.push(`non-cache edit lost: defaultCity=${JSON.stringify(last?.defaultCity)}`);
	record("I2-saveCityChoice-during-slow-rollback", p, `status=${status} version=${before}->${afterCall}`);
}

// I3: same-turn saveSettings then rollback: rollback must be the last write.
async function i3(): Promise<void> {
	const disk = createDisk();
	const plugin = await createPlugin(legacyRaw(), disk);
	const p: string[] = [];
	const writesBefore = disk.writes.length;
	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	const rolling = plugin.rollbackCityCacheMigration();
	const [saved, rolled] = await Promise.all([saving, rolling]);
	const last = lastWrite(disk);
	const after = disk.writes.length;
	if (!saved || !rolled) p.push(`saved=${saved} rolled=${rolled}`);
	if (after !== writesBefore + 2) p.push(`expected 2 writes, got ${after - writesBefore}`);
	if (last?.cityCacheVersion !== 0) p.push(`rollback not last: v=${last?.cityCacheVersion}`);
	if (last?.cityCacheBackup != null) p.push("backup present on disk");
	if (last?.diaryFolder !== "日记") p.push(`edit lost: diaryFolder=${JSON.stringify(last?.diaryFolder)}`);
	if (plugin.settings.cityCacheVersion !== 0) p.push(`memory v=${plugin.settings.cityCacheVersion}`);
	record("I3-save-then-rollback-same-turn", p);
}

// I4: same-turn rollback then save: snapshot created after the rollback.
async function i4(): Promise<void> {
	const disk = createDisk();
	const plugin = await createPlugin(legacyRaw(), disk);
	const p: string[] = [];
	const writesBefore = disk.writes.length;
	plugin.settings.diaryFolder = "日记";
	const rolling = plugin.rollbackCityCacheMigration();
	const saving = plugin.saveSettings();
	const [rolled, saved] = await Promise.all([rolling, saving]);
	const last = lastWrite(disk);
	if (!rolled || !saved) p.push(`rolled=${rolled} saved=${saved}`);
	if (disk.writes.length !== writesBefore + 2) p.push(`expected 2 writes, got ${disk.writes.length - writesBefore}`);
	if (last?.cityCacheVersion !== 0) p.push(`last v=${last?.cityCacheVersion}`);
	if (last?.diaryFolder !== "日记") p.push("edit lost");
	record("I4-rollback-then-save-same-turn", p);
}

// I5: failed rollback then save then successful retry.
async function i5(): Promise<void> {
	const disk = createDisk();
	disk.failCall(2); // call 1 = load migration, call 2 = first rollback
	const plugin = await createPlugin(legacyRaw(), disk);
	const p: string[] = [];
	const before = plugin.getSettingsVersion();
	plugin.settings.defaultCity = "北京";
	const failed = plugin.rollbackCityCacheMigration();
	const saving = plugin.saveSettings();
	const [f, s] = await Promise.all([failed, saving]);
	const retry = await plugin.rollbackCityCacheMigration();
	const last = lastWrite(disk);
	if (f !== false) p.push(`failed rollback returned ${f}`);
	if (s !== true) p.push(`save returned ${s}`);
	if (retry !== true) p.push(`retry returned ${retry}`);
	if (last?.cityCacheVersion !== 0) p.push(`last v=${last?.cityCacheVersion}`);
	if (last?.defaultCity !== "北京") p.push("edit lost");
	if (plugin.settings.cityCacheVersion !== 0) p.push(`memory v=${plugin.settings.cityCacheVersion}`);
	if (plugin.getSettingsVersion() !== before + 2) p.push(`version=${plugin.getSettingsVersion()} expected ${before + 2}`);
	record("I5-failed-rollback-save-retry", p);
}

// I6: unknown keys and non-cache edits survive the rollback, and a save after
// the rollback persists them.
async function i6(): Promise<void> {
	const disk = createDisk();
	const plugin = await createPlugin(
		legacyRaw({ futureSchema: { keep: true }, weatherKey: "天气" }),
		disk,
	);
	const p: string[] = [];
	plugin.settings.diaryFolder = "自定义";
	const rolled = await plugin.rollbackCityCacheMigration();
	const rollbackWrite = lastWrite(disk) as unknown as Record<string, unknown>;
	if (!rolled) p.push("rollback failed");
	if (rollbackWrite.cityCacheVersion !== 0) p.push(`rollback v=${rollbackWrite.cityCacheVersion}`);
	if (JSON.stringify(rollbackWrite.futureSchema) !== JSON.stringify({ keep: true })) p.push("unknown key lost");
	if (rollbackWrite.weatherKey !== "天气") p.push("weatherKey lost");
	if (rollbackWrite.diaryFolder !== "自定义") p.push("non-cache edit lost");
	const saved = await plugin.saveSettings();
	const last = lastWrite(disk) as unknown as Record<string, unknown>;
	if (!saved) p.push("post-rollback save failed");
	if (JSON.stringify(last.futureSchema) !== JSON.stringify({ keep: true })) p.push("unknown key lost on save");
	if (last.diaryFolder !== "自定义") p.push("non-cache edit lost on save");
	if (last.cityCacheVersion !== 0) p.push(`re-migrated after rollback: v=${last.cityCacheVersion}`);
	record("I6-unknown-keys-and-edits", p);
}

// I7: consecutive and concurrent rollbacks remain single-winner.
async function i7(): Promise<void> {
	const disk = createDisk();
	const plugin = await createPlugin(legacyRaw(), disk);
	const p: string[] = [];
	const base = disk.writes.length;
	const first = await plugin.rollbackCityCacheMigration();
	const second = await plugin.rollbackCityCacheMigration();
	if (first !== true || second !== false) p.push(`consecutive=${first},${second}`);
	if (disk.writes.length !== base + 1) p.push(`consecutive writes=${disk.writes.length - base}`);

	const disk2 = createDisk();
	const plugin2 = await createPlugin(legacyRaw(), disk2);
	const base2 = disk2.writes.length;
	const results = await Promise.all([
		plugin2.rollbackCityCacheMigration(),
		plugin2.rollbackCityCacheMigration(),
	]);
	if (JSON.stringify(results) !== JSON.stringify([true, false])) p.push(`concurrent=${JSON.stringify(results)}`);
	if (disk2.writes.length !== base2 + 1) p.push(`concurrent writes=${disk2.writes.length - base2}`);
	record("I7-consecutive-concurrent-rollback", p);
}

async function main(): Promise<void> {
	const probes = [i1, i1b, i2, i3, i4, i5, i6, i7];
	for (const probe of probes) {
		try {
			await probe();
		} catch (error) {
			console.log(
				`PROBE_RESULT ${VARIANT} ${probe.name}-threw FAIL :: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
			);
		}
	}
}

void main();
