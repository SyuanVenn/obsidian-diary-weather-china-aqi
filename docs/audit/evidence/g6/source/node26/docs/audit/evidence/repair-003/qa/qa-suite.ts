/**
 * REPAIR-003 independent QA counterexamples.
 *
 * This suite is deliberately written by the reviewer, not the worker, and does
 * not import any repository test. It receives the code under test through
 * `register`, so the exact same assertions can be run against the candidate and
 * against the f0cda85 baseline. Synthetic data only; no Vault or network.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";

export interface QaDeps {
	DiaryWeatherPlugin: any;
	SyntheticVault: any;
	DEFAULT_SETTINGS: any;
	CITY_PROVIDER: string;
	resolveCachedCity: (settings: any, alias: string) => any;
	cityIdentityKey: (record: any) => string;
	planCityMigration: (settings: any) => any;
}

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

interface Deferred<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

interface Control {
	calls: number;
	failAtCall: number | null;
	blockArmed: boolean;
	started: Deferred<void> | null;
	release: Deferred<void> | null;
}

interface Harness {
	plugin: any;
	writes: any[];
	control: Control;
}

async function createPlugin(
	deps: QaDeps,
	loaded: unknown,
	configure?: (control: Control) => void,
): Promise<Harness> {
	const vault = new deps.SyntheticVault();
	const plugin = new deps.DiaryWeatherPlugin(vault.createApp(), {} as never);
	const writes: any[] = [];
	const control: Control = {
		calls: 0,
		failAtCall: null,
		blockArmed: false,
		started: null,
		release: null,
	};
	configure?.(control);

	plugin.loadData = async () => clone(loaded);
	plugin.saveData = async (data: unknown) => {
		control.calls++;
		const call = control.calls;
		if (control.blockArmed) {
			control.blockArmed = false;
			control.started!.resolve();
			await control.release!.promise;
		}
		if (control.failAtCall === call) {
			throw new Error("synthetic disk failure");
		}
		writes.push(clone(data));
	};

	await plugin.onload();
	return { plugin, writes, control };
}

/** Arm the *next* saveData call to block until release.resolve(). */
function blockNext(control: Control): void {
	control.blockArmed = true;
	control.started = deferred<void>();
	control.release = deferred<void>();
}

function cityFields(settings: any): unknown {
	return clone({
		savedLocations: settings.savedLocations,
		cityRecords: settings.cityRecords,
		cityAliases: settings.cityAliases,
		cityCacheVersion: settings.cityCacheVersion,
		cityCacheBackup: settings.cityCacheBackup,
	});
}

const LEGACY_SHANGHAI = {
	name: "上海",
	lat: 31.2222,
	lon: 121.4581,
	timezone: "Asia/Shanghai",
};

const SELECTED_BEIJING = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo",
	providerId: 1816670,
};

const SELECTED_GUANGZHOU = {
	name: "广州",
	lat: 23.1291,
	lon: 113.2644,
	timezone: "Asia/Shanghai",
	provider: "open-meteo",
	providerId: 1809858,
};

function deferredRaw() {
	return {
		dateKey: "",
		savedLocations: { 上海: { ...LEGACY_SHANGHAI } },
	};
}

export function register(deps: QaDeps, label: string): void {
	const prefix = `[${label}]`;

	test(`${prefix} NB-1 exact sequence: invalid load -> fix+save -> select -> reload -> rollback`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		assert.equal(h.writes.length, 0, "deferred migration must not write while config invalid");
		assert.equal(h.plugin.settings.cityCacheVersion, 0);
		assert.ok(h.plugin.getSettingsIssues().some((i: any) => i.field === "dateKey"));

		h.plugin.settings.dateKey = "日期";
		assert.equal(await h.plugin.saveSettings(), true);
		assert.equal(await h.plugin.saveCityChoice(SELECTED_BEIJING, false), true);

		const disk = h.writes[h.writes.length - 1];
		assert.equal(disk.cityCacheVersion, 1);
		assert.ok(disk.cityCacheBackup, "version 1 must carry the pre-migration snapshot");
		assert.deepEqual(disk.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.deepEqual(disk.cityCacheBackup.cityAliases, {});
		assert.deepEqual(disk.cityCacheBackup.cityRecords, {});
		assert.equal(disk.cityCacheBackup.cityCacheVersion, 0);
		assert.ok("上海" in disk.cityAliases, "legacy alias must be migrated");
		assert.ok("北京" in disk.cityAliases);
		assert.equal(disk.cityRecords[disk.cityAliases["上海"]].provider, "legacy-cache");
		assert.equal(
			disk.cityRecords[disk.cityAliases["北京"]].providerId,
			1816670,
		);
		assert.equal(deps.resolveCachedCity(disk, "上海").lat, 31.2222);
		assert.equal(deps.resolveCachedCity(disk, "北京").lat, 39.9042);
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(disk));

		const reload = await createPlugin(deps, disk);
		assert.equal(reload.writes.length, 0, "a completed migration must be idempotent on reload");
		assert.equal(reload.plugin.settings.cityCacheVersion, 1);

		assert.equal(await reload.plugin.rollbackCityCacheMigration(), true);
		const restored = reload.writes[reload.writes.length - 1];
		assert.equal(restored.cityCacheVersion, 0);
		assert.equal(restored.cityCacheBackup, null);
		assert.deepEqual(restored.savedLocations, raw.savedLocations);
		assert.deepEqual(restored.cityRecords, {});
		assert.deepEqual(restored.cityAliases, {});
	});

	test(`${prefix} selection before save also completes the deferred migration`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		assert.equal(await h.plugin.saveCityChoice(SELECTED_BEIJING, false), true);
		const first = h.writes[h.writes.length - 1];
		assert.equal(first.cityCacheVersion, 1);
		assert.ok(first.cityCacheBackup);
		assert.deepEqual(first.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.ok("上海" in first.cityAliases);
		assert.ok("北京" in first.cityAliases);

		assert.equal(await h.plugin.saveSettings(), true);
		const second = h.writes[h.writes.length - 1];
		assert.deepEqual(second.cityCacheBackup, first.cityCacheBackup);
		assert.deepEqual(second.cityAliases, first.cityAliases);
		assert.deepEqual(second.cityRecords, first.cityRecords);

		const reload = await createPlugin(deps, second);
		assert.equal(reload.writes.length, 0);
	});

	test(`${prefix} failed save is retried in-session without losing the selection`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		h.control.failAtCall = 1;
		await assert.rejects(h.plugin.saveSettings(), /synthetic disk failure/);
		assert.equal(h.writes.length, 0);
		assert.equal(h.plugin.settings.cityCacheVersion, 0);
		assert.equal(h.plugin.settings.cityCacheBackup, null);
		assert.deepEqual(clone(h.plugin.settings.cityAliases), {});

		assert.equal(await h.plugin.saveCityChoice(SELECTED_BEIJING, false), true);
		const afterSelection = h.writes[h.writes.length - 1];
		assert.equal(afterSelection.cityCacheVersion, 1);
		assert.ok(afterSelection.cityCacheBackup);
		assert.deepEqual(afterSelection.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.ok("上海" in afterSelection.cityAliases);
		assert.ok("北京" in afterSelection.cityAliases);

		assert.equal(await h.plugin.saveSettings(), true);
		const retried = h.writes[h.writes.length - 1];
		assert.deepEqual(retried.cityCacheBackup, afterSelection.cityCacheBackup);
		assert.deepEqual(retried.cityAliases, afterSelection.cityAliases);
	});

	test(`${prefix} failed city write while a settings save is queued publishes no stale city`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		blockNext(h.control);
		const citySave = h.plugin.saveCityChoice(SELECTED_BEIJING, false);
		await h.control.started!.promise;

		const settingsSave = h.plugin.saveSettings();
		h.control.failAtCall = 1; // first saveData call after release is the city write
		h.control.release!.resolve();

		await assert.rejects(citySave, /synthetic disk failure/);
		assert.equal(await settingsSave, true);

		const disk = h.writes[h.writes.length - 1];
		assert.equal(disk.cityCacheVersion, 1);
		assert.ok(disk.cityCacheBackup);
		assert.deepEqual(disk.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.ok("上海" in disk.cityAliases);
		assert.equal("北京" in disk.cityAliases, false, "failed city must not be published");
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(disk));

		assert.equal(await h.plugin.saveCityChoice(SELECTED_BEIJING, false), true);
		const retried = h.writes[h.writes.length - 1];
		assert.ok("北京" in retried.cityAliases);
		assert.deepEqual(retried.cityCacheBackup, disk.cityCacheBackup);
	});

	test(`${prefix} automatic cache write after a deferred save keeps backup and city`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		blockNext(h.control);
		const settingsSave = h.plugin.saveSettings();
		await h.control.started!.promise;

		const version = h.plugin.getSettingsVersion();
		const cacheSave = h.plugin.cacheLocation("广州", SELECTED_GUANGZHOU, version);
		h.control.release!.resolve();
		assert.equal(await settingsSave, true);
		assert.deepEqual(await cacheSave, SELECTED_GUANGZHOU);

		assert.equal(h.writes.length, 2);
		for (const snapshot of h.writes) {
			assert.equal(snapshot.cityCacheVersion, 1);
			assert.ok(snapshot.cityCacheBackup);
			assert.deepEqual(snapshot.cityCacheBackup.savedLocations, raw.savedLocations);
			assert.ok("上海" in snapshot.cityAliases);
		}
		const disk = h.writes[h.writes.length - 1];
		assert.ok("广州" in disk.cityAliases);
		assert.ok("广州" in disk.savedLocations);
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(disk));
	});

	test(`${prefix} queued settings save does not lose a newer live edit`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		blockNext(h.control);
		const first = h.plugin.saveSettings();
		await h.control.started!.promise;

		h.plugin.settings.diaryFolder = "20_Areas/新目录";
		const second = h.plugin.saveSettings();
		h.control.release!.resolve();
		assert.deepEqual(await Promise.all([first, second]), [true, true]);

		const disk = h.writes[h.writes.length - 1];
		assert.equal(disk.diaryFolder, "20_Areas/新目录");
		assert.equal(disk.cityCacheVersion, 1);
		assert.ok(disk.cityCacheBackup);
		assert.deepEqual(disk.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.equal(h.plugin.settings.diaryFolder, "20_Areas/新目录");
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(disk));
	});

	test(`${prefix} conflicting existing alias is preserved and reported in the deferred flow`, async () => {
		const existing = {
			provider: "open-meteo",
			providerId: 999,
			name: "上海",
			lat: 30,
			lon: 120,
			timezone: "Asia/Shanghai",
		};
		const existingKey = deps.cityIdentityKey(existing);
		const raw = {
			dateKey: "",
			savedLocations: {
				上海: { ...LEGACY_SHANGHAI },
				北京: {
					name: "北京",
					lat: 39.9042,
					lon: 116.4074,
					timezone: "Asia/Shanghai",
				},
			},
			cityRecords: { [existingKey]: existing },
			cityAliases: { 上海: existingKey },
		};
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";
		assert.equal(await h.plugin.saveSettings(), true);

		const disk = h.writes[h.writes.length - 1];
		assert.equal(disk.cityAliases["上海"], existingKey, "conflict must not be overwritten");
		assert.deepEqual(disk.cityRecords[existingKey], existing);
		assert.ok("北京" in disk.cityAliases);
		assert.ok(
			h.plugin
				.getCityCacheMigrationConflicts()
				.some((conflict: string) => conflict.includes("上海")),
			"conflict must be surfaced",
		);
		assert.deepEqual(disk.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.deepEqual(disk.cityCacheBackup.cityAliases, { 上海: existingKey });
	});

	test(`${prefix} rollback then same-session save does not re-migrate`, async () => {
		const raw = {
			defaultCity: "上海",
			savedLocations: { 上海: { ...LEGACY_SHANGHAI } },
		};
		const h = await createPlugin(deps, raw);
		assert.equal(h.plugin.settings.cityCacheVersion, 1, "valid legacy load migrates");
		assert.equal(await h.plugin.rollbackCityCacheMigration(), true);
		assert.equal(h.plugin.settings.cityCacheVersion, 0);

		h.plugin.settings.diaryFolder = "日记";
		assert.equal(await h.plugin.saveSettings(), true);
		const disk = h.writes[h.writes.length - 1];
		assert.equal(disk.cityCacheVersion, 0, "rollback must not be immediately undone");
		assert.equal(disk.cityCacheBackup, null);
		assert.deepEqual(disk.cityAliases, {});
		assert.deepEqual(disk.cityRecords, {});
		assert.deepEqual(disk.savedLocations, raw.savedLocations);

		// Explicit selection after rollback still works and keeps the legacy mirror.
		assert.equal(await h.plugin.saveCityChoice(SELECTED_BEIJING, false), true);
		const after = h.writes[h.writes.length - 1];
		assert.ok("北京" in after.cityAliases);
		assert.equal("上海" in after.cityAliases, false, "rollback state must not be re-migrated");
		assert.deepEqual(after.savedLocations["上海"], raw.savedLocations["上海"]);
		assert.equal(deps.resolveCachedCity(after, "上海").lat, 31.2222);
	});

	test(`${prefix} unknown and dangerous top-level keys survive save without pollution`, async () => {
		const raw: any = {
			dateKey: "",
			savedLocations: { 上海: { ...LEGACY_SHANGHAI } },
			futureSchema: { keep: true },
		};
		Object.defineProperty(raw, "__proto__", {
			value: { polluted: 123 },
			enumerable: true,
			configurable: true,
			writable: true,
		});
		Object.defineProperty(raw, "constructor", {
			value: { tag: "c" },
			enumerable: true,
			configurable: true,
			writable: true,
		});
		Object.defineProperty(raw, "prototype", {
			value: { tag: "p" },
			enumerable: true,
			configurable: true,
			writable: true,
		});
		const h = await createPlugin(deps, raw);
		const settings = h.plugin.settings;
		assert.equal(Object.getPrototypeOf(settings), Object.prototype);
		assert.equal(settings.polluted, undefined);
		assert.equal(({} as any).polluted, undefined);
		assert.equal(Object.prototype.hasOwnProperty.call(settings, "__proto__"), true);
		assert.equal(Object.prototype.hasOwnProperty.call(settings, "constructor"), true);
		assert.deepEqual(Object.getOwnPropertyDescriptor(settings, "__proto__")!.value, {
			polluted: 123,
		});

		settings.dateKey = "日期";
		assert.equal(await h.plugin.saveSettings(), true);
		const disk = h.writes[h.writes.length - 1];
		assert.equal(Object.getPrototypeOf(disk), Object.prototype);
		assert.equal(({} as any).polluted, undefined);
		assert.equal(Object.prototype.hasOwnProperty.call(disk, "__proto__"), true);
		assert.deepEqual(Object.getOwnPropertyDescriptor(disk, "__proto__")!.value, {
			polluted: 123,
		});
		assert.deepEqual(disk.constructor, { tag: "c" });
		assert.deepEqual(disk.prototype, { tag: "p" });
		assert.deepEqual(disk.futureSchema, { keep: true });
		assert.equal(disk.cityCacheVersion, 1);
		assert.ok(disk.cityCacheBackup);
		assert.ok("上海" in disk.cityAliases);
		assert.equal(JSON.stringify(disk).includes('"__proto__"'), true);
	});

	test(`${prefix} concurrent selection-first then save both carry the migration snapshot`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		// Both are invoked before either queued write starts.
		const citySave = h.plugin.saveCityChoice(SELECTED_BEIJING, false);
		const settingsSave = h.plugin.saveSettings();
		assert.deepEqual(await Promise.all([citySave, settingsSave]), [true, true]);

		assert.equal(h.writes.length, 2);
		for (const snapshot of h.writes) {
			assert.equal(snapshot.cityCacheVersion, 1);
			assert.ok(snapshot.cityCacheBackup);
			assert.deepEqual(snapshot.cityCacheBackup.savedLocations, raw.savedLocations);
			assert.ok("上海" in snapshot.cityAliases);
			assert.ok("北京" in snapshot.cityAliases);
		}
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(h.writes[1]));
	});

	test(`${prefix} stale automatic cache write is skipped after a settings version bump`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw);
		h.plugin.settings.dateKey = "日期";

		const staleVersion = h.plugin.getSettingsVersion();
		blockNext(h.control);
		const settingsSave = h.plugin.saveSettings();
		await h.control.started!.promise;
		const staleCache = h.plugin.cacheLocation(
			"广州",
			SELECTED_GUANGZHOU,
			staleVersion,
		);
		h.control.release!.resolve();
		assert.equal(await settingsSave, true);
		assert.equal(await staleCache, null, "a stale auto cache must not persist");

		assert.equal(h.writes.length, 1);
		assert.equal(h.writes[0].cityCacheVersion, 1);
		assert.equal("广州" in h.writes[0].cityAliases, false);
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(h.writes[0]));
	});

	test(`${prefix} second write failure neither loses the city nor corrupts the backup`, async () => {
		const raw = deferredRaw();
		const h = await createPlugin(deps, raw, (control) => {
			control.failAtCall = 2;
		});
		h.plugin.settings.dateKey = "日期";

		const citySave = h.plugin.saveCityChoice(SELECTED_BEIJING, false);
		const settingsSave = h.plugin.saveSettings();
		assert.equal(await citySave, true);
		await assert.rejects(settingsSave, /synthetic disk failure/);

		assert.equal(h.writes.length, 1);
		const disk = h.writes[0];
		assert.equal(disk.cityCacheVersion, 1);
		assert.ok(disk.cityCacheBackup);
		assert.deepEqual(disk.cityCacheBackup.savedLocations, raw.savedLocations);
		assert.ok("上海" in disk.cityAliases);
		assert.ok("北京" in disk.cityAliases);
		assert.deepEqual(cityFields(h.plugin.settings), cityFields(disk));
	});

	test(`${prefix} unknown keys survive the migration-failure compensation path`, async () => {
		const raw = JSON.parse(
			'{"savedLocations":{"上海":{"name":"上海","lat":31.2222,"lon":121.4581,"timezone":"Asia/Shanghai"}},"__proto__":{"polluted":1},"futureSchema":{"keep":true}}',
		);
		// The first load-time migration write fails; the compensation write must
		// preserve the unknown keys and must not poison prototypes.
		const h = await createPlugin(deps, raw, (control) => {
			control.failAtCall = 1;
		});

		assert.equal(h.writes.length, 1, "compensation write should persist the pre-migration state");
		assert.equal(Object.prototype.hasOwnProperty.call(h.writes[0], "__proto__"), true);
		assert.deepEqual(h.writes[0].futureSchema, { keep: true });
		assert.equal(Object.getPrototypeOf(h.writes[0]), Object.prototype);
		assert.equal(({} as any).polluted, undefined);
		assert.equal(h.plugin.settings.cityCacheVersion, 0);
		assert.equal(h.plugin.settings.polluted, undefined);
		assert.equal(({} as any).polluted, undefined);
		assert.equal(Object.prototype.hasOwnProperty.call(h.plugin.settings, "__proto__"), true);
		assert.deepEqual(h.plugin.settings.futureSchema, { keep: true });
		assert.ok(
			h.plugin.getSettingsIssues().some((i: any) => i.field === "cityCache"),
			"failure must be reported",
		);
	});
}
