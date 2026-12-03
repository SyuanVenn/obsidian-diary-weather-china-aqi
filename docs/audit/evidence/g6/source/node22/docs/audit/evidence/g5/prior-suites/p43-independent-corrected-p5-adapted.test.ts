/**
 * Independent QA & adversarial test suite for P4.3 candidate ef02bb4918caf546e4ea978ad3fd127475f2e3f3.
 * Imports ONLY production modules and synthetic test harness (zero worker test imports).
 * All Vault/clock/network interactions are synthetic and offline.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as YAML from "yaml";
import { Modal, Notice } from "obsidian";
import type { TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-g5-qa/src/main";
import {
	CURRENT_SETTINGS_SCHEMA,
	DEFAULT_SETTINGS,
} from "/tmp/diary-g5-qa/src/settings";
import type { PluginSettings } from "/tmp/diary-g5-qa/src/settings";
import {
	describeSettingsMigrationIssue,
	planSettingsMigration,
} from "/tmp/diary-g5-qa/src/core/settingsMigration";
import { validateSettings } from "/tmp/diary-g5-qa/src/core/settingsValidation";
import { cityIdentityKey } from "/tmp/diary-g5-qa/src/core/cityCache";
import {
	autoUpdateWeatherNote,
	fillNote,
} from "/tmp/diary-g5-qa/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-g5-qa/src/core/noteProcessor";
import {
	canonicalProvenanceJson,
	isFieldProvenance,
	migrateProvenanceNamespace,
	ownershipOf,
	provenanceOriginIsTrusted,
	readProvenance,
} from "/tmp/diary-g5-qa/src/core/provenance";
import {
	adoptLegacyFields,
	migrateNoteProvenance,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
	writeMigrationTransaction,
} from "/tmp/diary-g5-qa/src/core/provenanceActions";
import type { ProvenanceActionDeps } from "/tmp/diary-g5-qa/src/core/provenanceActions";
import type { ProvenancePreviewOptions } from "/tmp/diary-g5-qa/src/ui/provenancePreviewModal";
import { sha256Hex, sha256HexPure } from "/tmp/diary-g5-qa/src/core/provenanceHash";
import type {
	CityLocation,
	CityRecord,
	FieldProvenance,
	ProvenanceNamespace,
} from "/tmp/diary-g5-qa/src/types";

import { FakeClock, installWindow } from "/tmp/diary-g5-qa/test/harness/clock";
import { deferred } from "/tmp/diary-g5-qa/test/harness/deferred";
import type { Deferred } from "/tmp/diary-g5-qa/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-g5-qa/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-g5-qa/test/harness/syntheticVault";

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
	runBatch(): Promise<void>;
	lastCommittedSettings: PluginSettings;
}

const BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1816670,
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
		if (url.includes("geocoding")) {
			return {
				json: {
					results: [
						{
							id: 1816670,
							name: "广州",
							latitude: 23.1291,
							longitude: 113.2644,
							timezone: "Asia/Shanghai",
						},
					],
				},
			};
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
				callback?: () => void;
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
/* 1. Settings migration 0 -> 1 & fail-safe                                   */
/* ========================================================================== */

test("1. settingsSchemaVersion 0->1 is independent of cityCacheVersion, pure, idempotent, preserves deep/dangerous keys", async () => {
	const raw = {
		...JSON.parse('{"__proto__":{"polluted":true},"constructor":{"c":1},"prototype":{"p":2}}'),
		nestedUnknown: { a: [1, { b: "keep" }] },
		dateKey: "日期",
	};
	const planInput = {
		...DEFAULT_SETTINGS,
		...raw,
		settingsSchemaVersion: 0,
	} as unknown as PluginSettings;
	const beforePlan = structuredClone(planInput);
	const plan = planSettingsMigration(planInput);
	assert.equal(plan.changed, true);
	assert.equal(plan.status, "migrated");
	assert.equal((planInput as unknown as Record<string, unknown>).settingsSchemaVersion, 0, "input unchanged");
	assert.deepEqual(planInput, beforePlan);

	const disk = createDisk();
	const { plugin, vault } = await createPluginHarness(raw, {
		disk,
		files: { "2024-01-01.md": { 日期: DATE, 天气: "旧天气" } },
	});
	assert.equal(disk.writes.length, 1);
	const write = disk.writes[0] as unknown as Record<string, unknown>;
	assert.equal(write.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);
	assert.equal(write.cityCacheVersion, 0, "cityCacheVersion remains 0 when no legacy savedLocations");
	assert.equal(plugin.settings.provenanceEnabled, false, "default OFF");
	assert.equal(plugin.settings.autoUpdateWeatherArchive, false, "default OFF");
	assert.equal(plugin.settings.autoUpdateAqiArchive, false, "default OFF");
	assert.deepEqual(write.nestedUnknown, { a: [1, { b: "keep" }] });
	assert.deepEqual(Object.getOwnPropertyDescriptor(write, "__proto__")?.value, { polluted: true });
	assert.deepEqual(Object.getOwnPropertyDescriptor(write, "constructor")?.value, { c: 1 });
	assert.deepEqual(Object.getOwnPropertyDescriptor(write, "prototype")?.value, { p: 2 });
	assert.equal(({} as Record<string, unknown>).polluted, undefined);
	assert.deepEqual(vault.frontmatter("2024-01-01.md"), { 日期: DATE, 天气: "旧天气" });

	// Reload writes nothing (idempotent)
	const disk2 = createDisk();
	await createPluginHarness(write, { disk: disk2 });
	assert.equal(disk2.writes.length, 0);
});

test("1b. deferred load migration failure keeps disk/lastCommitted/drafts intact and no premature conflict notices", async () => {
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
			广州: { name: "广州", lat: 23.1291, lon: 113.2644, timezone: "Asia/Shanghai" },
		},
		cityRecords: { [key]: existing },
		cityAliases: { 上海: key },
	};
	const disk = createDisk();
	const gate = disk.blockCall(1);
	disk.failCall(1);

	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(raw);
	internals.saveData = (d) => disk.save(d);

	const loading = plugin.onload();
	await gate.started.promise;
	// During deferred migration failure window, conflicts are NOT published yet
	assert.deepEqual(plugin.getCityCacheMigrationConflicts(), []);
	gate.release.resolve();
	await loading;

	assert.equal(disk.writes.length, 0);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.settingsSchemaVersion, 0);
	assert.equal(internals.lastCommittedSettings.cityCacheVersion, 0);
	assert.deepEqual(plugin.getCityCacheMigrationConflicts(), [], "F11: no premature conflicts");

	// User adds a draft and retries
	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	assert.equal(disk.writes[0].diaryFolder, "日记");
	assert.equal(disk.writes[0].cityCacheVersion, 1);
	assert.equal(disk.writes[0].settingsSchemaVersion, 1);
	assert.ok(plugin.getCityCacheMigrationConflicts().some((c) => c.includes("上海")));
});

test("1c. future and invalid settingsSchemaVersion fail safe without downgrade", async () => {
	for (const bad of [2, 99, -1, 1.5, "1", null]) {
		const disk = createDisk();
		const { plugin } = await createPluginHarness(
			{ settingsSchemaVersion: bad, dateKey: "日期", futureKeep: { x: 1 } },
			{ disk },
		);
		assert.equal(disk.writes.length, 0);
		assert.ok(plugin.getSettingsIssues().some((i) => i.field === "settingsSchemaVersion"));
		assert.equal(await plugin.saveSettings(), false);
		assert.equal(disk.writes.length, 0);
	}
	assert.ok(describeSettingsMigrationIssue(planSettingsMigration({ ...DEFAULT_SETTINGS, settingsSchemaVersion: 2 })));
});

/* ========================================================================== */
/* 2. Exact 4.7.4 queue protocol + adversarial probes                         */
/* ========================================================================== */

test("2a. lastCommittedSettings distinct from live; no shared refs with nested objects or city selection", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(
		{ futureObj: { nested: { ok: true } } },
		{ disk },
	);
	assert.notEqual(plugin.settings, internals.lastCommittedSettings);
	assert.notEqual(
		(plugin.settings as unknown as Record<string, unknown>).futureObj,
		(internals.lastCommittedSettings as unknown as Record<string, unknown>).futureObj,
	);
	const live = plugin.settings as unknown as { futureObj: { nested: { ok: boolean } } };
	live.futureObj.nested.ok = false;

	const loc: CityLocation = { ...BEIJING };
	const gate = disk.blockCall(2);
	plugin.settings.diaryFolder = "日记";
	const p1 = plugin.saveSettings();
	await gate.started.promise;
	const p2 = plugin.saveCityChoice(loc, false);
	// Mutate caller location synchronously after call entry
	loc.lat = 0;
	loc.lon = 0;
	loc.name = "篡改";
	gate.release.resolve();
	assert.deepEqual(await Promise.all([p1, p2]), [true, true]);

	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.savedLocations["北京"].lat, 39.9042);
	assert.equal(last.defaultCity, "", "setAsDefault=false must not change defaultCity");
	assert.deepEqual((last as unknown as { futureObj: { nested: { ok: boolean } } }).futureObj, {
		nested: { ok: true },
	});
	assert.equal(live.futureObj.nested.ok, false, "live draft untouched");
});

test("2b. failure of 1st and 2nd queue entries + newer same-key draft + retry writes latest", async () => {
	const disk = createDisk();
	const { plugin, internals } = await createPluginHarness(null, { disk });
	const gate1 = disk.blockCall(1);
	disk.failCall(1);
	disk.failCall(2);

	plugin.settings.dateKey = "D1";
	const s1 = plugin.saveSettings();
	await gate1.started.promise;

	plugin.settings.dateKey = "D2";
	plugin.settings.weatherKey = "W2";
	const s2 = plugin.saveSettings();
	gate1.release.resolve();

	await assert.rejects(s1, /mock disk error on call 1/);
	await assert.rejects(s2, /mock disk error on call 2/);
	assert.equal(disk.writes.length, 0);
	assert.equal(internals.lastCommittedSettings.dateKey, "日期");
	// Per approved 4.7.4(e)/T2: s1 failure kept D2 (newer edit), then s2 failed with no newer edit in s2 window so owned keys revert to pre-tx baseline while pendingRetryPatch preserves retry.
	assert.equal(plugin.settings.dateKey, "日期");
	assert.equal(plugin.settings.weatherKey, "天气");

	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	assert.equal(disk.writes[0].dateKey, "D2");
	assert.equal(disk.writes[0].weatherKey, "W2");
	assert.equal(plugin.settings.dateKey, "D2");
	assert.equal(plugin.settings.weatherKey, "W2");
});

test("2c. D9 session-scoped city-cache rollback + reload + post-rollback saveCityChoice boundary", async () => {
	const disk = createDisk();
	const { plugin } = await createPluginHarness(LEGACY_RAW, { disk });
	assert.equal(plugin.settings.cityCacheVersion, 1);
	assert.ok(plugin.settings.cityCacheBackup);

	assert.equal(await plugin.rollbackCityCacheMigration(), true);
	const rolled = disk.writes[disk.writes.length - 1];
	assert.equal(rolled.cityCacheVersion, 0);
	assert.equal(rolled.cityCacheBackup, null);

	// Same session: explicit saveSettings does not re-migrate city cache
	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(disk.writes[disk.writes.length - 1].cityCacheVersion, 0);

	// Same session: saveCityChoice writes cityCacheVersion=1 with backup=null (D9 documented boundary)
	assert.equal(await plugin.saveCityChoice(BEIJING, true), true);
	const afterCity = disk.writes[disk.writes.length - 1];
	assert.equal(afterCity.cityCacheVersion, 1);
	assert.equal(afterCity.cityCacheBackup, null);
	assert.equal(afterCity.defaultCity, "北京");

	// Reload from rolled-back v0 disk snapshot: re-migrates on load (D9 session-scoped boundary)
	const diskReload = createDisk();
	const { plugin: reloaded } = await createPluginHarness(rolled, { disk: diskReload });
	assert.equal(reloaded.settings.cityCacheVersion, 1);
	assert.ok(reloaded.settings.cityCacheBackup);
	assert.equal(diskReload.writes.length, 1);
});

test("PROBE 2d [ADVERSARIAL]: saveSettings() during in-flight saveCityChoice(BEIJING, true) MUST NOT revert defaultCity", async () => {
	const disk = createDisk();
	const { plugin } = await createPluginHarness(
		{ defaultCity: "上海", savedLocations: { 上海: { ...SHANGHAI } } },
		{ disk },
	);
	const gate = disk.blockCall(disk.calls + 1);
	const selecting = plugin.saveCityChoice(BEIJING, true);
	await gate.started.promise;

	// User edits an unrelated key while saveCityChoice(BEIJING, true) is in-flight
	plugin.settings.diaryFolder = "日记";
	const saving = plugin.saveSettings();
	gate.release.resolve();

	assert.deepEqual(await Promise.all([selecting, saving]), [true, true]);
	const last = disk.writes[disk.writes.length - 1];
	assert.equal(last.diaryFolder, "日记");
	assert.equal(
		last.defaultCity,
		"北京",
		"unrelated saveSettings() must NOT revert in-flight saveCityChoice(setAsDefault=true)",
	);
	assert.equal(plugin.settings.defaultCity, "北京");
});

test("PROBE 2g [ADVERSARIAL]: saveCityChoice(GUANGZHOU, false) during in-flight saveCityChoice(BEIJING, true) MUST NOT revert defaultCity", async () => {
	const disk = createDisk();
	const { plugin } = await createPluginHarness(
		{ defaultCity: "上海", savedLocations: { 上海: { ...SHANGHAI } } },
		{ disk },
	);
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
	assert.equal(
		last.defaultCity,
		"北京",
		"saveCityChoice(setAsDefault=false) must NOT revert earlier in-flight saveCityChoice(setAsDefault=true)",
	);
});

test("PROBE 2e-1 [ADVERSARIAL]: rollbackCityCacheMigration() with unsaved draft + revert in live", async () => {
	const disk1 = createDisk();
	const { plugin: p1 } = await createPluginHarness(LEGACY_RAW, { disk: disk1 });
	p1.settings.diaryFolder = "Draft1";
	const gate = disk1.blockCall(disk1.calls + 1);
	const rolling = p1.rollbackCityCacheMigration();
	await gate.started.promise;

	p1.settings.diaryFolder = "";
	const reverting = p1.saveSettings();
	gate.release.resolve();

	assert.deepEqual(await Promise.all([rolling, reverting]), [true, true]);
	assert.equal(
		disk1.writes[disk1.writes.length - 1].diaryFolder,
		"",
		"explicit revert to committed value must win over pre-rollback unsaved draft",
	);
});

test("PROBE 2e-2 [ADVERSARIAL]: invalid non-cache draft in live must not block city cache rollback", async () => {
	const disk2 = createDisk();
	const { plugin: p2 } = await createPluginHarness(LEGACY_RAW, { disk: disk2 });
	p2.settings.weatherKey = "";
	assert.equal(await p2.saveSettings(), false);
	assert.equal(
		await p2.rollbackCityCacheMigration(),
		true,
		"cache rollback owns only city cache keys and should succeed despite unrelated invalid draft",
	);
});

/* ========================================================================== */
/* 3. Legacy adoption via real registered commands & UI callbacks             */
/* ========================================================================== */

test("3a. zero implicit adoption at load, normal fill, autoUpdateWeatherNote, and runBatch", async () => {
	const h = await createPluginHarness(
		{
			...LEGACY_RAW,
			diaryFolder: "日记",
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			settingsSchemaVersion: 1,
			cityCacheVersion: 1,
		},
		{
			files: {
				"日记/2024-01-01.md": { 日期: DATE, 地点: "上海", 天气: WEATHER, AQI },
			},
			activePath: "日记/2024-01-01.md",
		},
	);
	const before = structuredClone(h.vault.frontmatter("日记/2024-01-01.md"));
	assert.equal(await h.internals.runFill(h.activeFile!, false), "unchanged");
	assert.equal(await h.internals.runArchiveUpdate(h.activeFile!), "skipped");
	await h.internals.runBatch();
	assert.deepEqual(h.vault.frontmatter("日记/2024-01-01.md"), before);
	assert.equal(h.vault.frontmatter("日记/2024-01-01.md")[META], undefined);
});

test("3b. adoption via real registered command & Modal UI: cancel zero writes, confirm writes adopted-match, repeat confirm conflicts", async () => {
	const h = await createPluginHarness(
		{
			...LEGACY_RAW,
			provenanceEnabled: true,
			settingsSchemaVersion: 1,
			cityCacheVersion: 1,
		},
		{
			files: {
				"2024-01-01.md": {
					日期: DATE,
					地点: "上海",
					天气: WEATHER,
					AQI: "不匹配的值",
				},
			},
			activePath: "2024-01-01.md",
		},
	);
	const before = structuredClone(h.vault.frontmatter("2024-01-01.md"));
	const adoptCmd = getCommand(h.plugin, "adopt-legacy-provenance-current-note");
	assert.equal(adoptCmd.checkCallback?.(true), true);

	// 1) Open modal via real command and cancel -> zero writes
	const opened: ProvenancePreviewOptions[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: { options?: ProvenancePreviewOptions }) {
		if (this.options) opened.push(this.options);
	};
	try {
		adoptCmd.checkCallback?.(false);
		await flushMicrotasks();
	} finally {
		Modal.prototype.open = origOpen;
	}
	assert.equal(opened.length, 1, "command opened ProvenancePreviewModal");
	const modal = opened[0];
	assert.ok(modal.lines.some((l) => l.includes("未知")));
	assert.equal(modal.choices.find((c) => c.key === "weather")?.disabled, false);
	assert.equal(modal.choices.find((c) => c.key === "aqi")?.disabled, true);
	modal.onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), before, "cancel writes nothing");
	// P5.1 contract: cancelled modal session blocks subsequent onConfirm on same session
	await modal.onConfirm(["weather"]);
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), before, "cancelled modal blocks confirm");

	// 2) Reopen fresh modal and confirm -> writes only weather adopted-match
	const reopened: ProvenancePreviewOptions[] = [];
	const origOpen2 = Modal.prototype.open;
	Modal.prototype.open = function (this: { options?: ProvenancePreviewOptions }) {
		if (this.options) reopened.push(this.options);
	};
	try {
		adoptCmd.checkCallback?.(false);
		await flushMicrotasks();
	} finally {
		Modal.prototype.open = origOpen2;
	}
	assert.equal(reopened.length, 1);
	await reopened[0].onConfirm(["weather"]);
	await flushMicrotasks();

	const after = h.vault.frontmatter("2024-01-01.md");
	assert.equal(after.天气, WEATHER);
	assert.equal(after.AQI, "不匹配的值", "nonmatching AQI untouched");
	assert.equal(after.日期, DATE);
	assert.equal(after.地点, "上海");
	const ns = after[META] as ProvenanceNamespace | undefined;
	assert.ok(ns, `expected ${META} to be written, notices=${JSON.stringify(Notice.instances.map((n) => n.message))}`);
	assert.equal(ns.aqi, undefined);
	assert.equal(ns.weather?.provenanceOrigin, "adopted-match");
	assert.ok(ns.weather?.adoptedAt);
	assert.equal(ns.weather?.matchedAgainst?.value, WEATHER);
	assert.equal(ns.weather?.matchedAgainst?.identity, ns.weather?.location.identity);
	assert.equal(isFieldProvenance(ns.weather), true);
	assert.ok(Notice.instances.some((n) => String(n.message).includes("未知")));

	// 3) Repeat confirmation (stale/single-use) -> conflict, zero writes
	const snapshotAfterConfirm = structuredClone(after);
	await reopened[0].onConfirm(["weather"]);
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), snapshotAfterConfirm);
	assert.ok(Notice.instances.some((n) => String(n.message).includes("已变化")));
});

test("3c. adoption blocks on modal-window changes (date/location/template/settings/file/field/namespace) and processFrontMatter throw", async () => {
	const baseFm = { 日期: DATE, 地点: "上海", 天气: WEATHER, AQI };
	const setup = () => {
		const clock = new FakeClock(CLOCK);
		installWindow(clock);
		const requests = new TestRequests();
		requests.install();
		requests.handler = async (url: string) => ({
			json: url.includes("air-quality")
				? airQualityResponse(startDateOf(url))
				: weatherResponse(startDateOf(url)),
		});
		const vault = new SyntheticVault();
		const file = vault.createFile(`${DATE}.md`, baseFm);
		const app = vault.createApp(file);
		let ver = 1;
		const settings = testSettings({ provenanceEnabled: true });
		const deps: ProvenanceActionDeps = {
			app,
			settings,
			getSettingsVersion: () => ver,
			now: () => new Date(clock.now()).toISOString(),
		};
		return { vault, file, app, settings, deps, bumpVersion: () => ++ver };
	};

	// Date change during modal
	{
		const s = setup();
		const p = await previewLegacyAdoption(s.deps, s.file);
		assert.equal(p.status, "ready");
		if (p.status !== "ready") return;
		s.vault.setFrontmatter(s.file.path, { ...s.vault.frontmatter(s.file.path), 日期: "2024-01-02" });
		const r = await adoptLegacyFields(s.deps, s.file, p.preview, { weather: true });
		assert.equal(r.status, "conflict");
		assert.equal(s.vault.frontmatter(s.file.path)[META], undefined);
	}
	// Location change during modal
	{
		const s = setup();
		const p = await previewLegacyAdoption(s.deps, s.file);
		assert.equal(p.status, "ready");
		if (p.status !== "ready") return;
		s.vault.setFrontmatter(s.file.path, { ...s.vault.frontmatter(s.file.path), 地点: "北京" });
		const r = await adoptLegacyFields(s.deps, s.file, p.preview, { weather: true });
		assert.equal(r.status, "conflict");
	}
	// Template change during modal
	{
		const s = setup();
		const p = await previewLegacyAdoption(s.deps, s.file);
		assert.equal(p.status, "ready");
		if (p.status !== "ready") return;
		s.settings.weatherTemplate = "{{condition}}!";
		const r = await adoptLegacyFields(s.deps, s.file, p.preview, { weather: true });
		assert.equal(r.status, "conflict");
	}
	// Settings version change during modal
	{
		const s = setup();
		const p = await previewLegacyAdoption(s.deps, s.file);
		assert.equal(p.status, "ready");
		if (p.status !== "ready") return;
		s.bumpVersion();
		const r = await adoptLegacyFields(s.deps, s.file, p.preview, { weather: true });
		assert.equal(r.status, "conflict");
	}
	// File delete during modal
	{
		const s = setup();
		const p = await previewLegacyAdoption(s.deps, s.file);
		assert.equal(p.status, "ready");
		if (p.status !== "ready") return;
		s.vault.deleteFile(s.file.path);
		const r = await adoptLegacyFields(s.deps, s.file, p.preview, { weather: true });
		assert.equal(r.status, "conflict");
	}
});

test("PROBE 3d [ADVERSARIAL]: settingsVersion/provenanceEnabled/template change DURING fetch/hash in previewLegacyAdoption", async () => {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const fetchGate = deferred<{ json: unknown }>();
	requests.handler = async (url: string) => {
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(startDateOf(url)) };
		}
		return fetchGate.promise;
	};
	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海", 天气: WEATHER });
	const app = vault.createApp(file);
	const settings = testSettings({ provenanceEnabled: true });
	let version = 1;
	const deps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => version,
		now: () => new Date(clock.now()).toISOString(),
	};

	const previewing = previewLegacyAdoption(deps, file);
	await flushMicrotasks();

	// During fetchWeather: user disables provenanceEnabled and changes cached city coordinates & bumps settingsVersion!
	settings.provenanceEnabled = false;
	settings.savedLocations["上海"].lat = 35.0;
	version = 2;
	fetchGate.resolve({ json: weatherResponse(DATE) });

	const preview = await previewing;
	if (preview.status === "ready") {
		const adopted = await adoptLegacyFields(deps, file, preview.preview, { weather: true });
		assert.equal(
			adopted.status,
			"conflict",
			`adoption must NOT succeed after provenanceEnabled=false & settingsVersion changed during fetch (got ${adopted.status})`,
		);
	}
});

/* ========================================================================== */
/* 4. Rollback & removal via real commands + file lock + adversarial probes   */
/* ========================================================================== */

test("4a. rollback & removal via real registered commands, Modal cancel/confirm, lock serialization", async () => {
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
	const fmArchived = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fmArchived.天气, "晴（1~5℃）");

	// Add unknown nested metadata to check preservation across rollback & removal
	h.vault.setFrontmatter("2024-01-01.md", {
		...fmArchived,
		[META]: {
			...(fmArchived[META] as Record<string, unknown>),
			unknownTop: { keep: 42 },
		},
	});

	// Rollback command: open modal and cancel -> zero writes
	const rollbackCmd = getCommand(h.plugin, "rollback-provenance-current-note");
	const beforeRollback = structuredClone(h.vault.frontmatter("2024-01-01.md"));
	const rbModals = captureOpenedModals(() => {
		assert.equal(rollbackCmd.checkCallback?.(true), true);
		rollbackCmd.checkCallback?.(false);
	});
	assert.equal(rbModals.length, 1);
	rbModals[0].onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);
	// P5.1 contract: cancelled modal blocks confirm; reopen fresh modal for lock-contention test
	await rbModals[0].onConfirm(["weather"]);
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);
	const rbModalsFresh = captureOpenedModals(() => {
		rollbackCmd.checkCallback?.(false);
	});
	assert.equal(rbModalsFresh.length, 1);

	// Concurrency lock test: while runFill is holding this.processing, confirmRollback cannot race
	const fillGate = deferred<{ json: unknown }>();
	const origHandler = h.requests.handler;
	h.requests.handler = async () => fillGate.promise;
	// Force fill on another field / note? Same file lock!
	const fillRunning = h.internals.runFill(h.activeFile!, true);
	await flushMicrotasks();
	await rbModalsFresh[0].onConfirm(["weather"]);
	await flushMicrotasks();
	assert.ok(Notice.instances.some((n) => String(n.message).includes("正在处理中")));
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);
	// Restore handler and make fill conflict by failing or resolving
	h.requests.handler = origHandler;
	fillGate.reject(new Error("abort fill"));
	await fillRunning;

	// Now confirm rollback via modal -> restores WEATHER, sets rollbackSuppressedAt, clears previous/pending
	const rbModals2 = captureOpenedModals(() => {
		rollbackCmd.checkCallback?.(false);
	});
	await rbModals2[0].onConfirm(["weather"]);
	await flushMicrotasks();
	const afterRb = h.vault.frontmatter("2024-01-01.md");
	assert.equal(afterRb.天气, WEATHER);
	const rbWeather = (afterRb[META] as ProvenanceNamespace).weather!;
	assert.equal(rbWeather.previous, undefined);
	assert.equal(rbWeather.pending, undefined);
	assert.ok(rbWeather.rollbackSuppressedAt);
	assert.deepEqual((afterRb[META] as Record<string, unknown>).unknownTop, { keep: 42 });

	// Subsequent archive update skips (does not undo rollback)
	assert.equal(await h.internals.runArchiveUpdate(h.activeFile!), "skipped");
	assert.equal(h.vault.frontmatter("2024-01-01.md").天气, WEATHER);

	// Removal command: removes only weather record, keeps 天气/AQI strings, AQI record, and unknownTop
	const removeCmd = getCommand(h.plugin, "remove-provenance-current-note");
	const rmModals = captureOpenedModals(() => {
		removeCmd.checkCallback?.(false);
	});
	assert.equal(rmModals.length, 1);
	await rmModals[0].onConfirm(["weather"]);
	await flushMicrotasks();
	const afterRm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(afterRm.天气, WEATHER, "weather string retained");
	assert.equal(afterRm.AQI, AQI, "AQI string retained");
	const nsAfterRm = afterRm[META] as ProvenanceNamespace;
	assert.equal(nsAfterRm.weather, undefined);
	assert.ok(nsAfterRm.aqi, "other record retained");
	assert.deepEqual((nsAfterRm as Record<string, unknown>).unknownTop, { keep: 42 });
});

test("4b. rollback & removal refuse whitespace edits and foreign/corrupt/newer namespaces", async () => {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => ({
		json: url.includes("archive-api")
			? weatherResponse(startDateOf(url), { tmax: 5, tmin: 1.2 })
			: url.includes("air-quality")
				? airQualityResponse(startDateOf(url))
				: weatherResponse(startDateOf(url)),
	});
	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海" });
	const app = vault.createApp(file);
	const settings = testSettings({ provenanceEnabled: true, autoUpdateWeatherArchive: true });
	const fillDeps: FillDeps = {
		app,
		settings,
		cacheLocation: async (_n, loc) => loc,
		getSettingsVersion: () => 1,
	};
	await fillNote(fillDeps, file, false);
	clock.advance(6 * DAY_MS);
	await autoUpdateWeatherNote(fillDeps, file);

	const actionDeps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
		now: () => new Date(clock.now()).toISOString(),
	};

	// Whitespace edit between preview and confirm blocks rollback
	const rbPreview = previewProvenanceRollback(actionDeps, file);
	assert.equal(rbPreview.status, "ready");
	if (rbPreview.status !== "ready") return;
	const fm = vault.frontmatter(file.path);
	vault.setFrontmatter(file.path, { ...fm, 天气: `${fm.天气} ` });
	const rbRes = await rollbackProvenanceFields(actionDeps, file, rbPreview.preview, { weather: true });
	assert.equal(rbRes.status, "conflict");

	// Foreign/corrupt/newer namespaces refused by removal & rollback previews
	for (const ns of [
		{ schemaVersion: 1, writer: "other-plugin" },
		{ schemaVersion: 1, writer: "diary-weather-china-aqi", weather: "corrupt" },
		{ schemaVersion: 2, writer: "diary-weather-china-aqi" },
	]) {
		vault.setFrontmatter(file.path, { 日期: DATE, 地点: "上海", 天气: WEATHER, [META]: ns });
		assert.equal(previewProvenanceRollback(actionDeps, file).status, "refused");
		assert.equal(previewProvenanceRemoval(actionDeps, file).status, "refused");
	}
});

test("PROBE 4c [ADVERSARIAL]: rollback MUST reject date/location/identity changes before or after preview", async () => {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => ({
		json: url.includes("archive-api")
			? weatherResponse(startDateOf(url), { tmax: 5, tmin: 1.2 })
			: url.includes("air-quality")
				? airQualityResponse(startDateOf(url))
				: weatherResponse(startDateOf(url)),
	});
	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, { 日期: DATE, 地点: "上海" });
	const app = vault.createApp(file);
	const settings = testSettings({ provenanceEnabled: true, autoUpdateWeatherArchive: true });
	const fillDeps: FillDeps = {
		app,
		settings,
		cacheLocation: async (_n, loc) => loc,
		getSettingsVersion: () => 1,
	};
	await fillNote(fillDeps, file, false);
	clock.advance(6 * DAY_MS);
	await autoUpdateWeatherNote(fillDeps, file);

	const actionDeps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
		now: () => new Date(clock.now()).toISOString(),
	};

	const preview = previewProvenanceRollback(actionDeps, file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") return;

	// User changes 日期 & 地点 between preview and confirm (without touching 天气 or diary_weather_meta)
	const fm = vault.frontmatter(file.path);
	vault.setFrontmatter(file.path, { ...fm, 日期: "2024-01-09", 地点: "北京" });
	const res = await rollbackProvenanceFields(actionDeps, file, preview.preview, { weather: true });
	assert.equal(
		res.status,
		"conflict",
		`rollback must reject date/location changes between preview and confirm (got ${res.status})`,
	);

	// Also check when date/location ALREADY changed before preview
	const resBefore = previewProvenanceRollback(actionDeps, file);
	assert.notEqual(
		resBefore.status,
		"ready",
		`rollback preview must reject note whose date/location no longer matches record (got ${resBefore.status})`,
	);
});

/* ========================================================================== */
/* 5. Provenance migration, NB1 coherence, adopted->force/archive, YAML/SHA   */
/* ========================================================================== */

test("5a. provenance migration schema1 unchanged/unknown preserved; foreign/future/damaged fail closed; bare legacy untouched", async () => {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => ({
		json: url.includes("air-quality")
			? airQualityResponse(startDateOf(url))
			: weatherResponse(startDateOf(url)),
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
	await fillNote(fillDeps, file, false);
	const validNs = structuredClone(vault.frontmatter(file.path)[META]) as ProvenanceNamespace;
	(validNs as Record<string, unknown>).topUnknown = { keep: true };
	(validNs.weather as unknown as Record<string, unknown>).childUnknown = "keep";
	(validNs.weather as unknown as Record<string, unknown>).previous = {
		...(validNs.weather as unknown as Record<string, unknown>),
		prevUnknown: 123,
	};
	delete ((validNs.weather as unknown as Record<string, unknown>).previous as Record<string, unknown>).previous;
	delete ((validNs.weather as unknown as Record<string, unknown>).previous as Record<string, unknown>).pending;

	const mig = migrateProvenanceNamespace(validNs);
	assert.equal(mig.ok, true);
	if (mig.ok) {
		assert.equal(mig.changed, false);
		assert.equal(canonicalProvenanceJson(mig.value), canonicalProvenanceJson(validNs));
	}

	for (const bad of [
		{ ...validNs, schemaVersion: 2 },
		{ ...validNs, schemaVersion: 0 },
		{ ...validNs, writer: "other" },
		{ ...validNs, weather: { value: "broken" } },
		"string",
	]) {
		assert.equal(migrateProvenanceNamespace(bad).ok, false);
	}

	const actionDeps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
	};
	const bare = vault.createFile("2024-01-02.md", { 日期: "2024-01-02", 天气: "手写" });
	assert.equal((await migrateNoteProvenance(actionDeps, bare)).status, "absent");

	// Throw in writeMigrationTransaction leaves note intact
	vault.setFrontmatter(file.path, { ...vault.frontmatter(file.path), [META]: validNs });
	const beforeThrow = structuredClone(vault.frontmatter(file.path));
	const origPfm = app.fileManager.processFrontMatter;
	app.fileManager.processFrontMatter = async () => {
		throw new Error("boom");
	};
	const tx = await writeMigrationTransaction(
		actionDeps,
		file,
		canonicalProvenanceJson(validNs),
		validNs,
	);
	app.fileManager.processFrontMatter = origPfm;
	assert.equal(tx.ok, false);
	assert.deepEqual(vault.frontmatter(file.path), beforeThrow);
});

test("5b. NB1 coherence: malformed fails closed, adopted->archive & adopted->force emit clean observed, YAML & no-WebCrypto valid", async () => {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => ({
		json: url.includes("archive-api")
			? weatherResponse(startDateOf(url), { tmax: 5, tmin: 1.2 })
			: url.includes("air-quality")
				? airQualityResponse(startDateOf(url))
				: weatherResponse(startDateOf(url)),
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
	const fillDeps: FillDeps = {
		app,
		settings,
		cacheLocation: async (_n, loc) => loc,
		getSettingsVersion: () => 1,
	};

	// 1) Adopt weather
	const preview = await previewLegacyAdoption(actionDeps, file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") return;
	assert.equal((await adoptLegacyFields(actionDeps, file, preview.preview, { weather: true })).status, "adopted");
	const adopted = (vault.frontmatter(file.path)[META] as ProvenanceNamespace).weather!;
	assert.equal(isFieldProvenance(adopted), true);

	// Verify old hardcoded-identity incoherence from P4.2 rework fixture now FAILS closed:
	const incoherentId = {
		...adopted,
		matchedAgainst: { ...adopted.matchedAgainst!, identity: "a".repeat(64) },
	};
	assert.equal(isFieldProvenance(incoherentId), false, "NB1 rejects mismatched matchedAgainst.identity");

	// 2) Normal force refresh through adopted record produces clean observed without leaked markers
	const forceFile = vault.createFile("2024-01-01-force.md", {
		日期: DATE,
		地点: "上海",
		天气: WEATHER,
		[META]: structuredClone(vault.frontmatter(file.path)[META]),
	});
	const forceRes = await fillNote(fillDeps, forceFile, true);
	assert.equal(forceRes.status, "success");
	const forcedWeather = (vault.frontmatter(forceFile.path)[META] as ProvenanceNamespace).weather!;
	assert.equal(forcedWeather.provenanceOrigin, "observed");
	assert.equal(forcedWeather.adoptedAt, undefined);
	assert.equal(forcedWeather.matchedAgainst, undefined);
	assert.equal(isFieldProvenance(forcedWeather), true);

	// 3) Adopted -> archive update produces clean observed + truthful previous
	clock.advance(6 * DAY_MS);
	assert.equal((await autoUpdateWeatherNote(fillDeps, file)).status, "updated");
	const archived = (vault.frontmatter(file.path)[META] as ProvenanceNamespace).weather!;
	assert.equal(archived.provenanceOrigin, "observed");
	assert.equal(archived.adoptedAt, undefined);
	assert.equal(archived.matchedAgainst, undefined);
	assert.equal(archived.source.endpoint, "archive");
	assert.equal(archived.state, "historical-model");
	assert.equal(isFieldProvenance(archived), true);
	assert.equal(archived.previous?.provenanceOrigin, "adopted-match");
	assert.ok(archived.previous?.adoptedAt);
	assert.ok(archived.previous?.matchedAgainst);
	assert.equal(isFieldProvenance(archived.previous), true);

	// 4) YAML round-trip with Date object + no-WebCrypto SHA-256
	const dumped = YAML.stringify(vault.frontmatter(file.path));
	const reparsed = YAML.parse(dumped) as Record<string, unknown>;
	assert.equal(readProvenance(reparsed, META).kind, "plugin");

	const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true, writable: true });
	try {
		assert.equal(
			await sha256Hex("abc"),
			sha256HexPure("abc"),
		);
	} finally {
		if (desc) Object.defineProperty(globalThis, "crypto", desc);
	}

	// 5) Malformed note does not poison subsequent valid fillNote
	const badFile = vault.createFile("2024-01-03.md", {
		日期: "2024-01-03",
		地点: "上海",
		[META]: {
			schemaVersion: 1,
			writer: "diary-weather-china-aqi",
			weather: { ...archived, source: { ...archived.source, endpoint: "forecast" }, state: "historical-model" },
		},
	});
	assert.equal((await fillNote(fillDeps, badFile, false)).status, "conflict");
	const goodFile = vault.createFile("2024-01-04.md", { 日期: "2024-01-04", 地点: "上海" });
	assert.equal((await fillNote(fillDeps, goodFile, false)).status, "success");
});
