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
import type { CityRecord, GeoCandidate } from "../src/types";
import { CitySearchModal } from "../src/ui/citySearchModal";
import { FakeClock, installWindow } from "./harness/clock";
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
