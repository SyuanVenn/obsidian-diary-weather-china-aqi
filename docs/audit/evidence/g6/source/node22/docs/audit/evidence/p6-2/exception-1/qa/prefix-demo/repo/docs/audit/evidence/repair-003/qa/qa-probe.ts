/**
 * Exploratory probes for REPAIR-003 independent QA. Not assertions-first:
 * prints the observed state so edge cases can be classified in the report.
 */
import DiaryWeatherPlugin from "../diary-repair003-qa/src/main";
import { cityIdentityKey } from "../diary-repair003-qa/src/core/cityCache";
import { SyntheticVault } from "../diary-repair003-qa/test/harness/syntheticVault";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function deferred<T>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((res) => (resolve = res));
	return { promise, resolve };
}

async function make(loaded: unknown, failAt = new Set<number>(), blockAt = new Set<number>()) {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never) as any;
	const writes: any[] = [];
	let calls = 0;
	const gates = new Map<number, { started: ReturnType<typeof deferred<void>>; release: ReturnType<typeof deferred<void>> }>();
	for (const n of blockAt) gates.set(n, { started: deferred<void>(), release: deferred<void>() });
	plugin.loadData = async () => clone(loaded);
	plugin.saveData = async (data: unknown) => {
		calls++;
		const gate = gates.get(calls);
		if (gate) {
			gate.started.resolve();
			await gate.release.promise;
		}
		if (failAt.has(calls)) throw new Error("probe disk failure");
		writes.push(clone(data));
	};
	await plugin.onload();
	return { plugin, writes, gates, callCount: () => calls };
}

function cityView(settings: any) {
	return clone({
		version: settings.cityCacheVersion,
		backup: settings.cityCacheBackup,
		aliases: settings.cityAliases,
		records: settings.cityRecords,
		savedLocations: settings.savedLocations,
	});
}

const shanghai = { name: "上海", lat: 31.2222, lon: 121.4581, timezone: "Asia/Shanghai" };
const beijing = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo",
	providerId: 1816670,
};

async function main() {
	const out: Record<string, unknown> = {};

	// Probe 1: rollback while a queued settings save is already in flight.
	{
		const legacy = { savedLocations: { 上海: shanghai } };
		const h = await make(legacy, new Set(), new Set([2]));
		const save = h.plugin.saveSettings(); // call 2 blocks
		await h.gates.get(2)!.started.promise;
		const rolled = await h.plugin.rollbackCityCacheMigration(); // direct save, call 3
		h.gates.get(2)!.release.resolve();
		const saveResult = await save;
		out.rollbackDuringInflightSave = {
			rolledBack: rolled,
			saveResult,
			lastDisk: cityView(h.writes[h.writes.length - 1]),
			memory: cityView(h.plugin.settings),
			diskWrites: h.writes.map((w) => cityView(w)),
		};
	}

	// Probe 2: rollback while a queued city selection is in flight.
	{
		const legacy = { savedLocations: { 上海: shanghai } };
		const h = await make(legacy, new Set(), new Set([2]));
		const city = h.plugin.saveCityChoice(beijing, false);
		await h.gates.get(2)!.started.promise;
		const rolled = await h.plugin.rollbackCityCacheMigration();
		h.gates.get(2)!.release.resolve();
		const cityResult = await city;
		out.rollbackDuringInflightCity = {
			rolledBack: rolled,
			cityResult,
			lastDisk: cityView(h.writes[h.writes.length - 1]),
			memory: cityView(h.plugin.settings),
		};
	}

	// Probe 3: rollback then an automatic cache write in the same session.
	{
		const legacy = { savedLocations: { 上海: shanghai } };
		const h = await make(legacy);
		const rolled = await h.plugin.rollbackCityCacheMigration();
		const cached = await h.plugin.cacheLocation("广州", {
			name: "广州",
			lat: 23.1291,
			lon: 113.2644,
			timezone: "Asia/Shanghai",
		}, h.plugin.getSettingsVersion());
		out.rollbackThenAutoCache = {
			rolledBack: rolled,
			cached,
			lastDisk: cityView(h.writes[h.writes.length - 1]),
		};
	}

	// Probe 4: rollback suppresses only this session; reload migrates again.
	{
		const legacy = { savedLocations: { 上海: shanghai } };
		const h = await make(legacy);
		await h.plugin.rollbackCityCacheMigration();
		h.plugin.settings.diaryFolder = "日记";
		await h.plugin.saveSettings();
		const disk = h.writes[h.writes.length - 1];
		const reloaded = await make(disk);
		out.rollbackAcrossReload = {
			diskAfterRollbackAndSave: cityView(disk),
			reloadWrites: reloaded.writes.length,
			reloadMemory: cityView(reloaded.plugin.settings),
		};
	}

	// Probe 5: unknown keys that collide with Object.prototype names.
	{
		const raw: any = {
			dateKey: "",
			savedLocations: { 上海: shanghai },
			hasOwnProperty: { tag: "hop" },
			toString: { tag: "str" },
			valueOf: "not-a-function",
		};
		const h = await make(raw);
		h.plugin.settings.dateKey = "日期";
		await h.plugin.saveSettings();
		await h.plugin.saveCityChoice(beijing, false);
		const disk = h.writes[h.writes.length - 1];
		out.prototypeNamedUnknownKeys = {
			hasOwnProperty: disk.hasOwnProperty,
			toString: disk.toString,
			valueOf: disk.valueOf,
			version: disk.cityCacheVersion,
			hasBackup: Boolean(disk.cityCacheBackup),
		};
	}

	// Probe 6: rollback after a same-session deferred migration + city selection.
	{
		const raw = { dateKey: "", savedLocations: { 上海: shanghai } };
		const h = await make(raw);
		h.plugin.settings.dateKey = "日期";
		await h.plugin.saveSettings();
		await h.plugin.saveCityChoice(beijing, false);
		const rolled = await h.plugin.rollbackCityCacheMigration();
		out.rollbackAfterDeferredMigrationAndSelection = {
			rolledBack: rolled,
			lastDisk: cityView(h.writes[h.writes.length - 1]),
			memory: cityView(h.plugin.settings),
		};
	}

	// Probe 7: failed save reports conflicts although nothing was persisted.
	{
		const existing = {
			provider: "open-meteo",
			providerId: 999,
			name: "上海",
			lat: 30,
			lon: 120,
			timezone: "Asia/Shanghai",
		};
		const key = cityIdentityKey(existing);
		const raw: any = {
			dateKey: "",
			savedLocations: { 上海: shanghai },
			cityRecords: { [key]: existing },
			cityAliases: { 上海: key },
		};
		const h = await make(raw, new Set([1]));
		h.plugin.settings.dateKey = "日期";
		const failed = await h.plugin.saveSettings().then(() => false, () => true);
		out.failedSaveConflictReporting = {
			failed,
			conflicts: h.plugin.getCityCacheMigrationConflicts(),
			writes: h.writes.length,
			memory: cityView(h.plugin.settings),
		};
	}

	process.stdout.write(JSON.stringify(out, null, 2) + "\n");
}

void main();
