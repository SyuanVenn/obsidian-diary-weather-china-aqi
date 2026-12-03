import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { fillNote } from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import {
	CITY_PROVIDER,
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
	rollbackCityCache,
} from "../src/core/cityCache";
import DiaryWeatherPlugin from "../src/main";
import { DEFAULT_SETTINGS } from "../src/settings";
import type { PluginSettings } from "../src/settings";
import type { CityLocation, CityRecord, GeoCandidate } from "../src/types";
import { CitySearchModal } from "../src/ui/citySearchModal";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

const TODAY = new Date(2024, 0, 2, 12, 0, 0);

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

async function createPlugin(
	loaded: unknown,
	saveData?: (data: unknown) => Promise<void>,
): Promise<{
	plugin: DiaryWeatherPlugin;
	saved: { value: unknown };
}> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const saved = { value: null as unknown };

	(plugin as unknown as PluginInternals).loadData = async () => loaded;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		saved.value = structuredClone(data);
		if (saveData) {
			await saveData(data);
		}
	};

	await plugin.onload();
	return { plugin, saved };
}

function candidate(overrides: Partial<GeoCandidate>): GeoCandidate {
	return {
		id: 1,
		name: "朝阳",
		lat: 39.9219,
		lon: 116.4436,
		timezone: "Asia/Shanghai",
		...overrides,
	};
}

const BEIJING_CHAOYANG = candidate({
	id: 1816670,
	name: "朝阳",
	lat: 39.9219,
	lon: 116.4436,
	admin1: "北京市",
	country: "中国",
});

const CHANGCHUN_CHAOYANG = candidate({
	id: 2038180,
	name: "朝阳",
	lat: 43.8333,
	lon: 125.2884,
	admin1: "吉林省",
	country: "中国",
});

test("same-name cities are cached by provider identity while one alias can be re-pointed", async () => {
	const { plugin } = await createPlugin(null);
	const modal = new CitySearchModal(plugin.app, plugin, { setAsDefault: false });
	const chooser = modal as unknown as {
		choose(value: GeoCandidate): Promise<void>;
	};

	await chooser.choose(BEIJING_CHAOYANG);
	await chooser.choose(CHANGCHUN_CHAOYANG);

	const settings = plugin.settings;
	const records = Object.values(settings.cityRecords ?? {});
	assert.equal(records.length, 2, "both provider records must survive re-pointing");

	const beijing = records.find((record) => record.providerId === 1816670);
	const changchun = records.find((record) => record.providerId === 2038180);
	assert.ok(beijing);
	assert.ok(changchun);
	assert.equal(beijing.provider, CITY_PROVIDER);
	assert.equal(beijing.admin1, "北京市");
	assert.equal(changchun.admin1, "吉林省");

	const aliasKey = settings.cityAliases["朝阳"];
	assert.equal(typeof aliasKey, "string");
	assert.equal(settings.cityRecords[aliasKey].providerId, 2038180);
	assert.equal(settings.cityRecords[aliasKey].lat, 43.8333);

	const resolved = resolveCachedCity(settings, "朝阳");
	assert.equal(resolved?.lat, 43.8333);
	assert.equal(resolved?.timezone, "Asia/Shanghai");
	assert.deepEqual(settings.savedLocations["朝阳"], {
		name: "朝阳",
		lat: 43.8333,
		lon: 125.2884,
		timezone: "Asia/Shanghai",
	});
});

test("a cached alias can differ from the record display name", async () => {
	const { plugin } = await createPlugin(null);
	const location: CityLocation = {
		name: "黄浦",
		lat: 31.224,
		lon: 121.47923,
		timezone: "Asia/Shanghai",
		provider: CITY_PROVIDER,
		providerId: 1807293,
		admin1: "上海市",
		country: "中国",
	};

	assert.equal(await plugin.saveCityChoice(location, false, "黄浦区"), true);
	assert.equal(plugin.settings.defaultCity, "");
	assert.deepEqual(plugin.settings.savedLocations["黄浦区"], {
		name: "黄浦",
		lat: 31.224,
		lon: 121.47923,
		timezone: "Asia/Shanghai",
	});
	const aliasKey = plugin.settings.cityAliases["黄浦区"];
	assert.equal(typeof aliasKey, "string");
	const record = plugin.settings.cityRecords[aliasKey];
	assert.equal(record.name, "黄浦");
	assert.equal(record.providerId, 1807293);
	assert.equal(record.admin1, "上海市");
	assert.equal(resolveCachedCity(plugin.settings, "黄浦区")?.name, "黄浦");

	assert.equal(await plugin.saveCityChoice(location, false, "   "), false);
	assert.equal(plugin.settings.cityAliases["   "], undefined);
});

interface FillHarness {
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	deps: FillDeps;
	cacheCalls: { value: number };
}

function setupFill(
	frontmatter: Record<string, unknown>,
	settings: PluginSettings,
): FillHarness {
	installWindow(new FakeClock(TODAY));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", frontmatter);
	const cacheCalls = { value: 0 };
	const deps: FillDeps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name, location) => {
			cacheCalls.value++;
			return location;
		},
		getSettingsVersion: () => 1,
	};
	return { requests, vault, file, deps, cacheCalls };
}

function dataResponse(url: string): { json: unknown } {
	const date = startDateOf(url);
	return {
		json: url.includes("air-quality")
			? airQualityResponse(date)
			: weatherResponse(date),
	};
}

test("background fill skips a city with multiple geocoding candidates", async () => {
	const settings = testSettings({ savedLocations: {} });
	const h = setupFill({ 日期: "2024-01-01", 地点: "朝阳" }, settings);
	h.requests.handler = async (url) =>
		url.includes("geocoding")
			? { json: { results: [BEIJING_CHAOYANG, CHANGCHUN_CHAOYANG] } }
			: dataResponse(url);

	const result = await fillNote(h.deps, h.file, false);

	assert.equal(result.status, "skipped");
	assert.deepEqual(result.updated, []);
	assert.equal(h.cacheCalls.value, 0);
	assert.equal(h.requests.weatherCalls().length, 0);
	assert.equal(h.requests.airCalls().length, 0);
	assert.ok(
		result.notices.some((notice) => /候选|手动选择|跳过/.test(notice)),
		`expected an ambiguity notice, got ${JSON.stringify(result.notices)}`,
	);
	assert.deepEqual(h.vault.frontmatter(h.file.path), {
		日期: "2024-01-01",
		地点: "朝阳",
	});
});

test("background fill skips a city with no geocoding results", async () => {
	const settings = testSettings({ savedLocations: {} });
	const h = setupFill({ 日期: "2024-01-01", 地点: "不存在市" }, settings);
	h.requests.handler = async (url) =>
		url.includes("geocoding") ? { json: {} } : dataResponse(url);

	const result = await fillNote(h.deps, h.file, false);

	assert.equal(result.status, "skipped");
	assert.deepEqual(result.updated, []);
	assert.equal(h.cacheCalls.value, 0);
	assert.equal(h.requests.weatherCalls().length, 0);
	assert.equal(h.requests.airCalls().length, 0);
	assert.deepEqual(h.vault.frontmatter(h.file.path), {
		日期: "2024-01-01",
		地点: "不存在市",
	});
});

test("background fill skips a city whose geocoding payload cannot be parsed", async () => {
	const settings = testSettings({ savedLocations: {} });
	const h = setupFill({ 日期: "2024-01-01", 地点: "坏数据市" }, settings);
	h.requests.handler = async (url) =>
		url.includes("geocoding")
			? { json: { results: [{ ...BEIJING_CHAOYANG, id: "not-an-id" }] } }
			: dataResponse(url);

	const result = await fillNote(h.deps, h.file, false);

	assert.equal(result.status, "skipped");
	assert.deepEqual(result.updated, []);
	assert.equal(h.cacheCalls.value, 0);
	assert.equal(h.requests.weatherCalls().length, 0);
	assert.equal(h.requests.airCalls().length, 0);
});

test("location timezone comes from the selected provider record, not the device or legacy mirror", async () => {
	const record: CityRecord = {
		provider: CITY_PROVIDER,
		providerId: 5128581,
		name: "纽约",
		lat: 40.7143,
		lon: -74.006,
		timezone: "America/New_York",
	};
	const key = cityIdentityKey(record);
	const settings = testSettings({
		savedLocations: {
			纽约: {
				name: "纽约",
				lat: 40.7143,
				lon: -74.006,
				timezone: "Asia/Shanghai",
			},
		},
		cityRecords: { [key]: record },
		cityAliases: { 纽约: key },
		cityCacheVersion: 1,
	});
	const h = setupFill({ 日期: "2024-01-02", 地点: "纽约" }, settings);

	h.requests.handler = async (url) => {
		const parsed = new URL(url);
		assert.equal(
			parsed.searchParams.get("timezone"),
			"America/New_York",
			"request must use the provider record timezone",
		);
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			const times = Array.from(
				{ length: 24 },
				(_, hour) => `${date}T${String(hour).padStart(2, "0")}:00`,
			);
			const zeros = times.map(() => 0);
			return {
				json: {
					latitude: 40.75,
					longitude: -74,
					timezone: "America/New_York",
					utc_offset_seconds: -18_000,
					hourly_units: {
						time: "iso8601",
						pm2_5: "μg/m³",
						pm10: "μg/m³",
						sulphur_dioxide: "μg/m³",
						nitrogen_dioxide: "μg/m³",
						carbon_monoxide: "mg/m³",
						ozone: "μg/m³",
					},
					hourly: {
						time: times,
						pm2_5: times.map(() => 10),
						pm10: zeros,
						sulphur_dioxide: zeros,
						nitrogen_dioxide: zeros,
						carbon_monoxide: zeros,
						ozone: zeros,
					},
				},
			};
		}
		return {
			json: {
				latitude: 40.75,
				longitude: -74,
				timezone: "America/New_York",
				utc_offset_seconds: -18_000,
				daily_units: {
					time: "iso8601",
					weather_code: "wmo code",
					temperature_2m_max: "°C",
					temperature_2m_min: "°C",
				},
				daily: {
					time: [date],
					weather_code: [1],
					temperature_2m_max: [10],
					temperature_2m_min: [0],
				},
			},
		};
	};

	const result = await fillNote(h.deps, h.file, false);

	assert.equal(result.status, "success");
	assert.ok(result.updated.includes("天气"));
	assert.equal(h.requests.weatherCalls().length, 1);
	assert.equal(h.requests.airCalls().length, 1);
});

function legacySettings(
	savedLocations: PluginSettings["savedLocations"],
): PluginSettings {
	return {
		...DEFAULT_SETTINGS,
		savedLocations,
	} as PluginSettings;
}

test("legacy cache migration is idempotent and leaves old keys readable", () => {
	const legacy = legacySettings({
		上海: {
			name: "上海",
			lat: 31.2222,
			lon: 121.4581,
			timezone: "Asia/Shanghai",
		},
	});

	const first = planCityMigration(legacy);
	assert.equal(first.applied, true);
	assert.equal(first.next.cityCacheVersion, 1);
	assert.ok(first.next.cityCacheBackup);
	assert.deepEqual(first.next.cityCacheBackup?.savedLocations, legacy.savedLocations);
	assert.equal(Object.keys(first.next.cityRecords).length, 1);
	assert.equal(Object.keys(first.next.cityAliases).length, 1);

	const applied = { ...legacy, ...first.next } as PluginSettings;
	const second = planCityMigration(applied);
	assert.equal(second.applied, false);
	assert.deepEqual(second.next.cityRecords, first.next.cityRecords);
	assert.deepEqual(second.next.cityAliases, first.next.cityAliases);

	const reapplied = { ...applied, ...second.next } as PluginSettings;
	assert.deepEqual(reapplied, applied);
	assert.deepEqual(legacy.savedLocations, applied.savedLocations);
	assert.equal(resolveCachedCity(applied, "上海")?.timezone, "Asia/Shanghai");
});

test("a migration conflict keeps the existing mapping instead of overwriting it", () => {
	const existing: CityRecord = {
		provider: CITY_PROVIDER,
		providerId: 999,
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	};
	const existingKey = cityIdentityKey(existing);
	const legacy = legacySettings({
		上海: {
			name: "上海",
			lat: 31.2222,
			lon: 121.4581,
			timezone: "Asia/Shanghai",
		},
		北京: {
			name: "北京",
			lat: 39.9042,
			lon: 116.4074,
			timezone: "Asia/Shanghai",
		},
	});
	legacy.cityRecords = { [existingKey]: existing };
	legacy.cityAliases = { 上海: existingKey };

	const plan = planCityMigration(legacy);

	assert.equal(plan.applied, true);
	assert.equal(plan.next.cityAliases["上海"], existingKey);
	assert.deepEqual(plan.next.cityRecords[existingKey], existing);
	assert.ok(plan.conflicts.some((conflict) => conflict.includes("上海")));
	assert.equal(Object.keys(plan.next.cityRecords).length, 2);
	assert.notEqual(plan.next.cityAliases["北京"], undefined);
});

test("rollback restores the pre-migration snapshot", () => {
	const legacy = legacySettings({
		上海: {
			name: "上海",
			lat: 31.2222,
			lon: 121.4581,
			timezone: "Asia/Shanghai",
		},
	});
	const plan = planCityMigration(legacy);
	const applied = { ...legacy, ...plan.next } as PluginSettings;

	const rolledBack = rollbackCityCache(applied);
	assert.ok(rolledBack);
	assert.deepEqual(rolledBack.savedLocations, legacy.savedLocations);
	assert.deepEqual(rolledBack.cityRecords, {});
	assert.deepEqual(rolledBack.cityAliases, {});
	assert.equal(rolledBack.cityCacheVersion, 0);
	assert.equal(rolledBack.cityCacheBackup, null);
});

test("plugin load migrates legacy cache, stores a snapshot, and persists it once", async () => {
	const legacy = {
		defaultCity: "上海",
		savedLocations: {
			上海: {
				name: "上海",
				lat: 31.2222,
				lon: 121.4581,
				timezone: "Asia/Shanghai",
			},
		},
	};
	const { plugin, saved } = await createPlugin(legacy);

	assert.equal(plugin.settings.cityCacheVersion, 1);
	assert.equal(Object.keys(plugin.settings.cityRecords).length, 1);
	assert.equal(Object.keys(plugin.settings.cityAliases).length, 1);
	assert.equal(plugin.settings.cityCacheBackup?.savedLocations["上海"].lat, 31.2222);
	assert.ok(saved.value, "migrated settings must be persisted");

	const persisted = saved.value as PluginSettings;
	const second = await createPlugin(persisted);
	assert.equal(second.saved.value, null, "a migrated cache must not be written again");
	assert.deepEqual(
		{ ...second.plugin.settings.cityRecords },
		{ ...persisted.cityRecords },
	);

	assert.equal(await plugin.rollbackCityCacheMigration(), true);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.deepEqual(plugin.settings.cityRecords, {});
	assert.deepEqual(plugin.settings.cityAliases, {});
	assert.deepEqual(plugin.settings.savedLocations, legacy.savedLocations);
});

test("migration leaves data.json untouched while another setting is invalid", async () => {
	const raw = {
		dateKey: "",
		savedLocations: {
			上海: {
				name: "上海",
				lat: 31.2222,
				lon: 121.4581,
				timezone: "Asia/Shanghai",
			},
		},
	};
	const { plugin, saved } = await createPlugin(raw);

	assert.equal(saved.value, null);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.deepEqual(plugin.settings.cityRecords, {});
	assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "dateKey"));
});

test("a failed migration write rolls back in memory and reports the failure", async () => {
	const legacy = {
		defaultCity: "上海",
		savedLocations: {
			上海: {
				name: "上海",
				lat: 31.2222,
				lon: 121.4581,
				timezone: "Asia/Shanghai",
			},
		},
	};
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	(plugin as unknown as PluginInternals).loadData = async () => legacy;
	(plugin as unknown as PluginInternals).saveData = async () => {
		throw new Error("mock disk failure");
	};

	await plugin.onload();

	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.deepEqual(plugin.settings.cityRecords, {});
	assert.deepEqual(plugin.settings.cityAliases, {});
	assert.deepEqual({ ...plugin.settings.savedLocations }, legacy.savedLocations);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "cityCache"),
	);
});

/* ------------------------------------------------------------------ */
/* Deferred migration after an invalid setting is fixed in-session     */
/* ------------------------------------------------------------------ */

const LEGACY_SHANGHAI_RAW = {
	dateKey: "",
	savedLocations: {
		上海: {
			name: "上海",
			lat: 31.2222,
			lon: 121.4581,
			timezone: "Asia/Shanghai",
		},
	},
};

const SELECTED_BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: CITY_PROVIDER,
	providerId: 1816670,
};

interface MutableWriteHarness {
	plugin: DiaryWeatherPlugin;
	writes: unknown[];
	state: { fail: boolean };
}

async function createPluginWithWrites(loaded: unknown): Promise<MutableWriteHarness> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const writes: unknown[] = [];
	const state = { fail: false };
	(plugin as unknown as PluginInternals).loadData = async () => loaded;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		if (state.fail) {
			throw new Error("mock disk failure");
		}
		writes.push(structuredClone(data));
	};
	await plugin.onload();
	return { plugin, writes, state };
}

test("same-session settings fix migrates before a city selection (NB-1)", async () => {
	const raw = structuredClone(LEGACY_SHANGHAI_RAW);
	const { plugin, saved } = await createPlugin(raw);
	assert.equal(saved.value, null, "invalid settings must defer migration");
	assert.equal(plugin.settings.cityCacheVersion, 0);

	plugin.settings.dateKey = "日期";
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(await plugin.saveCityChoice(SELECTED_BEIJING, false), true);

	const persisted = saved.value as unknown as PluginSettings;
	assert.equal(persisted.cityCacheVersion, 1);
	assert.ok(
		persisted.cityCacheBackup,
		"a version-1 write must carry the pre-migration snapshot",
	);
	assert.deepEqual(persisted.cityCacheBackup?.savedLocations, raw.savedLocations);
	assert.ok("上海" in persisted.cityAliases, "legacy alias must migrate");
	assert.ok("北京" in persisted.cityAliases);
	assert.equal(resolveCachedCity(persisted, "上海")?.lat, 31.2222);
	assert.equal(resolveCachedCity(persisted, "北京")?.lat, 39.9042);

	const reloaded = await createPlugin(persisted);
	assert.equal(reloaded.saved.value, null, "a completed migration must not be written again");
	assert.equal(await reloaded.plugin.rollbackCityCacheMigration(), true);
	assert.equal(reloaded.plugin.settings.cityCacheVersion, 0);
	assert.deepEqual(reloaded.plugin.settings.savedLocations, raw.savedLocations);
	assert.deepEqual(reloaded.plugin.settings.cityRecords, {});
	assert.deepEqual(reloaded.plugin.settings.cityAliases, {});
});

test("a settings save after the fix completes the deferred migration", async () => {
	const raw = structuredClone(LEGACY_SHANGHAI_RAW);
	const { plugin, saved } = await createPlugin(raw);

	plugin.settings.dateKey = "日期";
	assert.equal(await plugin.saveSettings(), true);

	const first = structuredClone(saved.value) as PluginSettings;
	assert.equal(first.cityCacheVersion, 1);
	assert.ok(first.cityCacheBackup);
	assert.deepEqual(first.cityCacheBackup?.savedLocations, raw.savedLocations);
	assert.ok("上海" in first.cityAliases);
	assert.equal(first.cityRecords[first.cityAliases["上海"]].provider, "legacy-cache");

	assert.equal(await plugin.saveSettings(), true);
	const second = saved.value as PluginSettings;
	assert.equal(second.cityCacheVersion, 1);
	assert.deepEqual(second.cityCacheBackup, first.cityCacheBackup);
	assert.deepEqual(second.cityAliases, first.cityAliases);
	assert.deepEqual(second.cityRecords, first.cityRecords);

	const reloaded = await createPlugin(second);
	assert.equal(reloaded.saved.value, null, "idempotent migration writes nothing on reload");
});

test("deferred migration keeps conflicting mappings and reports them", async () => {
	const existing: CityRecord = {
		provider: CITY_PROVIDER,
		providerId: 999,
		name: "上海",
		lat: 30,
		lon: 120,
		timezone: "Asia/Shanghai",
	};
	const existingKey = cityIdentityKey(existing);
	const raw = {
		dateKey: "",
		savedLocations: {
			上海: {
				name: "上海",
				lat: 31.2222,
				lon: 121.4581,
				timezone: "Asia/Shanghai",
			},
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
	const { plugin, saved } = await createPlugin(raw);

	plugin.settings.dateKey = "日期";
	assert.equal(await plugin.saveSettings(), true);

	const persisted = saved.value as PluginSettings;
	assert.equal(persisted.cityAliases["上海"], existingKey);
	assert.deepEqual(persisted.cityRecords[existingKey], existing);
	assert.ok(persisted.cityAliases["北京"]);
	assert.ok(
		plugin
			.getCityCacheMigrationConflicts()
			.some((conflict) => conflict.includes("上海")),
		"the kept conflict must be reported",
	);
	assert.deepEqual(persisted.cityCacheBackup?.cityAliases, { 上海: existingKey });
	assert.deepEqual(persisted.cityCacheBackup?.savedLocations, raw.savedLocations);
});

test("a failed deferred-migration write keeps the legacy cache recoverable", async () => {
	const raw = structuredClone(LEGACY_SHANGHAI_RAW);
	const { plugin, writes, state } = await createPluginWithWrites(raw);

	plugin.settings.dateKey = "日期";
	state.fail = true;
	await assert.rejects(plugin.saveSettings(), /mock disk failure/);
	await assert.rejects(plugin.saveCityChoice(SELECTED_BEIJING, false), /mock disk failure/);

	assert.equal(writes.length, 0);
	assert.equal(plugin.settings.cityCacheVersion, 0);
	assert.equal(plugin.settings.cityCacheBackup, null);
	assert.deepEqual({ ...plugin.settings.cityRecords }, {});
	assert.deepEqual({ ...plugin.settings.cityAliases }, {});
	assert.deepEqual({ ...plugin.settings.savedLocations }, raw.savedLocations);

	state.fail = false;
	assert.equal(await plugin.saveSettings(), true);
	assert.equal(writes.length, 1);
	const persisted = writes[0] as PluginSettings;
	assert.equal(persisted.cityCacheVersion, 1);
	assert.ok(persisted.cityCacheBackup);
	assert.deepEqual(persisted.cityCacheBackup?.savedLocations, raw.savedLocations);
	assert.ok("上海" in persisted.cityAliases);
});

test("rollback is not undone by a later settings save or city selection", async () => {
	const legacy = {
		defaultCity: "上海",
		savedLocations: {
			上海: {
				name: "上海",
				lat: 31.2222,
				lon: 121.4581,
				timezone: "Asia/Shanghai",
			},
		},
	};
	const { plugin, saved } = await createPlugin(legacy);
	assert.equal(plugin.settings.cityCacheVersion, 1);
	assert.equal(await plugin.rollbackCityCacheMigration(), true);
	assert.equal(plugin.settings.cityCacheVersion, 0);

	plugin.settings.diaryFolder = "日记";
	assert.equal(await plugin.saveSettings(), true);
	let persisted = saved.value as PluginSettings;
	assert.equal(persisted.cityCacheVersion, 0, "rollback must not be immediately re-migrated");
	assert.equal(persisted.cityCacheBackup, null);
	assert.deepEqual(persisted.cityAliases, {});
	assert.deepEqual(persisted.cityRecords, {});
	assert.deepEqual(persisted.savedLocations, legacy.savedLocations);

	assert.equal(await plugin.saveCityChoice(SELECTED_BEIJING, false), true);
	persisted = saved.value as PluginSettings;
	assert.equal(persisted.cityAliases["上海"], undefined);
	assert.ok("北京" in persisted.cityAliases);
	assert.deepEqual(persisted.savedLocations["上海"], legacy.savedLocations["上海"]);
	assert.equal(resolveCachedCity(persisted, "上海")?.lat, 31.2222);
});

test("concurrent deferred save and city selection never persist a backup-less version 1", async () => {
	const raw = structuredClone(LEGACY_SHANGHAI_RAW);
	const { plugin } = await createPlugin(raw);
	const firstStarted = deferred<void>();
	const firstRelease = deferred<void>();
	const writes: PluginSettings[] = [];
	let calls = 0;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		calls++;
		if (calls === 1) {
			firstStarted.resolve();
			await firstRelease.promise;
		}
		writes.push(structuredClone(data) as PluginSettings);
	};

	plugin.settings.dateKey = "日期";
	const settingsSave = plugin.saveSettings();
	const citySave = plugin.saveCityChoice(SELECTED_BEIJING, false);
	await firstStarted.promise;
	firstRelease.resolve();

	assert.deepEqual(await Promise.all([settingsSave, citySave]), [true, true]);
	assert.equal(writes.length, 2);
	for (const snapshot of writes) {
		assert.equal(snapshot.cityCacheVersion, 1);
		assert.ok(
			snapshot.cityCacheBackup,
			"every version-1 snapshot must carry the pre-migration backup",
		);
		assert.deepEqual(
			snapshot.cityCacheBackup?.savedLocations,
			raw.savedLocations,
		);
		assert.ok("上海" in snapshot.cityAliases);
	}
	assert.ok(plugin.settings.cityCacheBackup);
	assert.deepEqual(plugin.settings.cityCacheBackup?.savedLocations, raw.savedLocations);
	assert.ok("上海" in plugin.settings.cityAliases);
	assert.ok("北京" in plugin.settings.cityAliases);
});

test("a queued settings save picks up a concurrent deferred migration and city write", async () => {
	const raw = structuredClone(LEGACY_SHANGHAI_RAW);
	const { plugin } = await createPlugin(raw);
	const firstStarted = deferred<void>();
	const firstRelease = deferred<void>();
	const writes: PluginSettings[] = [];
	let calls = 0;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		calls++;
		if (calls === 1) {
			firstStarted.resolve();
			await firstRelease.promise;
		}
		writes.push(structuredClone(data) as PluginSettings);
	};

	plugin.settings.dateKey = "日期";
	const citySave = plugin.saveCityChoice(SELECTED_BEIJING, false);
	await firstStarted.promise;
	const settingsSave = plugin.saveSettings();
	firstRelease.resolve();

	assert.deepEqual(await Promise.all([citySave, settingsSave]), [true, true]);
	assert.equal(writes.length, 2);
	for (const snapshot of writes) {
		assert.equal(snapshot.cityCacheVersion, 1);
		assert.ok(snapshot.cityCacheBackup);
		assert.deepEqual(snapshot.cityCacheBackup?.savedLocations, raw.savedLocations);
		assert.ok("上海" in snapshot.cityAliases);
	}
	const last = writes[1];
	assert.ok("北京" in last.cityAliases, "the queued save must not drop the city write");
	assert.ok("北京" in last.savedLocations);
	assert.ok("北京" in plugin.settings.cityAliases);
	assert.ok(plugin.settings.cityCacheBackup);
});
