/**
 * Independent QA reproduction for P3.3 candidate d8a5ee0.
 * Bundled outside the repo; imports the candidate sources read-only.
 */
import * as assert from "node:assert/strict";
import { Notice, TFile } from "obsidian";
import { geocodeCity } from "/tmp/diary-p33-qa.TTREHp/src/api/openMeteo";
import {
	CITY_PROVIDER,
	LEGACY_PROVIDER,
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
	rollbackCityCache,
	withCitySelection,
} from "/tmp/diary-p33-qa.TTREHp/src/core/cityCache";
import { fillNote } from "/tmp/diary-p33-qa.TTREHp/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p33-qa.TTREHp/src/core/noteProcessor";
import { validateSettings } from "/tmp/diary-p33-qa.TTREHp/src/core/settingsValidation";
import DiaryWeatherPlugin from "/tmp/diary-p33-qa.TTREHp/src/main";
import { DEFAULT_SETTINGS } from "/tmp/diary-p33-qa.TTREHp/src/settings";
import type { PluginSettings } from "/tmp/diary-p33-qa.TTREHp/src/settings";
import { CitySearchModal } from "/tmp/diary-p33-qa.TTREHp/src/ui/citySearchModal";
import type { CityRecord, GeoCandidate } from "/tmp/diary-p33-qa.TTREHp/src/types";
import { FakeClock, installWindow } from "/tmp/diary-p33-qa.TTREHp/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p33-qa.TTREHp/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p33-qa.TTREHp/test/harness/syntheticVault";

const results: Array<{ name: string; status: string; detail: string }> = [];

async function run(name: string, fn: () => Promise<string> | string): Promise<void> {
	try {
		const detail = await fn();
		results.push({ name, status: "PASS", detail });
		console.log(`PASS  ${name} :: ${detail}`);
	} catch (error) {
		const detail = error instanceof Error ? `${error.message}` : String(error);
		results.push({ name, status: "FAIL", detail });
		console.log(`FAIL  ${name} :: ${detail}`);
	}
}

function observation(name: string, detail: string): void {
	results.push({ name, status: "OBSERVATION", detail });
	console.log(`OBS   ${name} :: ${detail}`);
}

const BEIJING_CHAOYANG: GeoCandidate = {
	id: 1816670,
	name: "朝阳",
	lat: 39.9219,
	lon: 116.4436,
	timezone: "Asia/Shanghai",
	admin1: "北京市",
	country: "中国",
};

const CHANGCHUN_CHAOYANG: GeoCandidate = {
	id: 2038180,
	name: "朝阳",
	lat: 43.8333,
	lon: 125.2884,
	timezone: "Asia/Shanghai",
	admin1: "吉林省",
	country: "中国",
};

function candidate(overrides: Partial<GeoCandidate> = {}): GeoCandidate {
	return {
		id: 1796236,
		name: "上海",
		lat: 31.22222,
		lon: 121.45806,
		timezone: "Asia/Shanghai",
		...overrides,
	};
}

function legacyShanghai(): PluginSettings["savedLocations"]["上海"] {
	return {
		name: "上海",
		lat: 31.2222,
		lon: 121.4581,
		timezone: "Asia/Shanghai",
	};
}

function legacySettings(
	savedLocations: PluginSettings["savedLocations"],
): PluginSettings {
	return { ...DEFAULT_SETTINGS, savedLocations } as PluginSettings;
}

interface PluginState {
	saved: unknown;
	calls: number;
}

async function createPlugin(
	loaded: unknown,
	failCalls: number[] = [],
): Promise<{ plugin: DiaryWeatherPlugin; vault: SyntheticVault; state: PluginState }> {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const state: PluginState = { saved: null, calls: 0 };
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		structuredClone(loaded);
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData = async (data) => {
		state.calls++;
		if (failCalls.includes(state.calls)) {
			throw new Error(`mock disk failure ${state.calls}`);
		}
		state.saved = structuredClone(data);
	};
	await plugin.onload();
	return { plugin, vault, state };
}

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

function providerPayload(value: GeoCandidate): Record<string, unknown> {
	return {
		id: value.id,
		name: value.name,
		latitude: value.lat,
		longitude: value.lon,
		timezone: value.timezone,
		...(value.admin1 !== undefined ? { admin1: value.admin1 } : {}),
		...(value.country !== undefined ? { country: value.country } : {}),
	};
}

function dataResponse(url: string): { json: unknown } {
	const date = startDateOf(url);
	return {
		json: url.includes("air-quality")
			? airQualityResponse(date)
			: weatherResponse(date),
	};
}

async function main(): Promise<void> {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12, 0, 0)));

	await run("same-name cities with distinct provider IDs stay distinct", async () => {
		let settings = withCitySelection(DEFAULT_SETTINGS, {
			alias: "朝阳",
			location: { ...BEIJING_CHAOYANG, provider: CITY_PROVIDER, providerId: BEIJING_CHAOYANG.id },
			setAsDefault: false,
		});
		settings = withCitySelection(settings, {
			alias: "朝阳",
			location: { ...CHANGCHUN_CHAOYANG, provider: CITY_PROVIDER, providerId: CHANGCHUN_CHAOYANG.id },
			setAsDefault: false,
		});
		const records = Object.values(settings.cityRecords);
		assert.equal(records.length, 2);
		const ids = records.map((record) => record.providerId).sort();
		assert.deepEqual(ids, [1816670, 2038180]);
		const resolved = resolveCachedCity(settings, "朝阳");
		assert.equal(resolved?.lat, CHANGCHUN_CHAOYANG.lat);
		assert.equal(settings.savedLocations["朝阳"].lat, CHANGCHUN_CHAOYANG.lat);
		return `2 records retained (ids ${ids.join(",")}), alias resolves to the re-pointed one`;
	});

	await run("re-pointing an alias keeps the previous provider record", async () => {
		let settings = withCitySelection(DEFAULT_SETTINGS, {
			alias: "朝阳",
			location: { ...BEIJING_CHAOYANG, provider: CITY_PROVIDER, providerId: BEIJING_CHAOYANG.id },
			setAsDefault: false,
		});
		const beijingRecord = settings.cityRecords[
			cityIdentityKey({
				provider: CITY_PROVIDER,
				providerId: BEIJING_CHAOYANG.id,
				name: BEIJING_CHAOYANG.name,
				lat: BEIJING_CHAOYANG.lat,
				lon: BEIJING_CHAOYANG.lon,
				timezone: BEIJING_CHAOYANG.timezone,
				admin1: BEIJING_CHAOYANG.admin1,
				country: BEIJING_CHAOYANG.country,
			})
		];
		assert.ok(beijingRecord, "beijing record must exist before re-pointing");
		settings = withCitySelection(settings, {
			alias: "朝阳",
			location: { ...CHANGCHUN_CHAOYANG, provider: CITY_PROVIDER, providerId: CHANGCHUN_CHAOYANG.id },
			setAsDefault: false,
		});
		const sameRecord = Object.values(settings.cityRecords).find(
			(record) => record.providerId === BEIJING_CHAOYANG.id,
		);
		assert.deepEqual(sameRecord, beijingRecord);
		return "old 北京市 record byte-identical after alias re-point";
	});

	await run("legacy migration is idempotent, snapshots, and leaves old keys readable", async () => {
		const legacy = legacySettings({ 上海: legacyShanghai() });
		const first = planCityMigration(legacy);
		assert.equal(first.applied, true);
		assert.equal(first.next.cityCacheVersion, 1);
		assert.deepEqual(first.next.cityCacheBackup?.savedLocations, legacy.savedLocations);
		const applied = { ...legacy, ...first.next } as PluginSettings;
		assert.deepEqual(validateSettings(applied), []);
		const second = planCityMigration(applied);
		assert.equal(second.applied, false);
		assert.deepEqual(second.next, first.next);
		assert.equal(resolveCachedCity(applied, "上海")?.timezone, "Asia/Shanghai");
		const { plugin, state } = await createPlugin(legacy);
		assert.equal(state.calls, 1);
		const persisted = state.saved as PluginSettings;
		const reload = await createPlugin(persisted);
		assert.equal(reload.state.calls, 0, "migrated data must not be written again");
		assert.deepEqual(
			{ ...reload.plugin.settings.cityRecords },
			{ ...persisted.cityRecords },
		);
		return "two loads after the first migration perform no further writes";
	});

	await run("migration conflicts do not overwrite existing alias or record", async () => {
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
			上海: legacyShanghai(),
			北京: { name: "北京", lat: 39.9042, lon: 116.4074, timezone: "Asia/Shanghai" },
		});
		legacy.cityRecords = { [existingKey]: existing };
		legacy.cityAliases = { 上海: existingKey };
		const plan = planCityMigration(legacy);
		assert.equal(plan.applied, true);
		assert.equal(plan.next.cityAliases["上海"], existingKey);
		assert.deepEqual(plan.next.cityRecords[existingKey], existing);
		assert.ok(plan.conflicts.some((line) => line.includes("上海")));
		assert.ok(plan.next.cityAliases["北京"], "non-conflicting alias still migrates");
		return `conflict reported and existing mapping retained; ${plan.conflicts.length} conflict(s)`;
	});

	await run("failed migration write restores settings to the pre-migration state", async () => {
		const legacy = { defaultCity: "上海", savedLocations: { 上海: legacyShanghai() } };
		const { plugin } = await createPlugin(legacy, [1]);
		const expected: PluginSettings = {
			...DEFAULT_SETTINGS,
			defaultCity: "上海",
			savedLocations: { ...legacy.savedLocations },
		};
		const actual = plugin.settings;
		assert.equal(actual.cityCacheVersion, 0);
		assert.deepEqual({ ...actual.cityRecords }, {});
		assert.deepEqual({ ...actual.cityAliases }, {});
		assert.deepEqual({ ...actual.savedLocations }, { ...expected.savedLocations });
		assert.equal(actual.cityCacheBackup, null);
		assert.ok(plugin.getSettingsIssues().some((issue) => issue.field === "cityCache"));
		return "in-memory settings equal pre-migration snapshot; cityCache issue reported";
	});

	await run("explicit rollback restores the pre-migration snapshot exactly", async () => {
		const legacy = { defaultCity: "上海", savedLocations: { 上海: legacyShanghai() } };
		const { plugin, state } = await createPlugin(legacy);
		assert.equal(plugin.settings.cityCacheVersion, 1);
		assert.equal(await plugin.rollbackCityCacheMigration(), true);
		assert.equal(plugin.settings.cityCacheVersion, 0);
		assert.deepEqual({ ...plugin.settings.cityRecords }, {});
		assert.deepEqual({ ...plugin.settings.cityAliases }, {});
		assert.deepEqual({ ...plugin.settings.savedLocations }, { ...legacy.savedLocations });
		assert.equal(plugin.settings.cityCacheBackup, null);
		const rolled = state.saved as PluginSettings;
		assert.equal(rolled.cityCacheVersion, 0);
		assert.deepEqual(rolled.cityRecords, {});
		const reload = await createPlugin(rolled);
		assert.equal(reload.state.calls, 1, "version 0 after rollback is migratable again");
		return "rollback persists version 0 and a reload re-runs migration";
	});

	await run("migration does not touch note frontmatter or body", async () => {
		const vault = new SyntheticVault();
		const file = vault.createFile(
			"Diary/2024-01-02.md",
			{ 日期: "2024-01-02", 地点: "上海", 正文: "keep" },
			"# body untouched\n",
		);
		const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
		(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
			diaryFolder: "Diary",
			savedLocations: { 上海: legacyShanghai() },
		});
		(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData = async () => {};
		await plugin.onload();
		assert.deepEqual(vault.frontmatter(file.path), {
			日期: "2024-01-02",
			地点: "上海",
			正文: "keep",
		});
		assert.equal(vault.content(file.path), "# body untouched\n");
		return "frontmatter and Markdown body identical after migration";
	});

	await run("background fill skips multiple candidates without silently choosing the first", async () => {
		const settings = testSettings({ savedLocations: {} });
		const h = setupFill({ 日期: "2024-01-01", 地点: "朝阳" }, settings);
		h.requests.handler = async (url) =>
			url.includes("geocoding")
				? { json: { results: [providerPayload(BEIJING_CHAOYANG), providerPayload(CHANGCHUN_CHAOYANG)] } }
				: dataResponse(url);
		const result = await fillNote(h.deps, h.file, false);
		assert.equal(result.status, "skipped");
		assert.deepEqual(result.updated, []);
		assert.equal(h.cacheCalls.value, 0);
		assert.equal(h.requests.weatherCalls().length, 0);
		assert.equal(h.requests.airCalls().length, 0);
		assert.deepEqual(h.vault.frontmatter(h.file.path), {
			日期: "2024-01-01",
			地点: "朝阳",
		});
		assert.ok(result.notices.some((notice) => notice.includes("候选")));
		return `status=skipped, geocode=${h.requests.geoCalls().length}, weather=0, air=0, no field writes`;
	});

	await run("background fill skips zero results and malformed payloads", async () => {
		for (const handler of [
			async () => ({ json: {} }),
			async () => ({ json: { results: [{ ...providerPayload(BEIJING_CHAOYANG), id: "bad" }] } }),
			async () => ({ json: { results: "not-a-list" } }),
		]) {
			const settings = testSettings({ savedLocations: {} });
			const h = setupFill({ 日期: "2024-01-01", 地点: "坏数据市" }, settings);
			h.requests.handler = handler;
			const result = await fillNote(h.deps, h.file, false);
			assert.equal(result.status, "skipped");
			assert.equal(h.requests.weatherCalls().length, 0);
			assert.equal(h.requests.airCalls().length, 0);
			assert.equal(h.cacheCalls.value, 0);
		}
		return "zero-result, bad-id and non-array payloads all skipped with zero fetches";
	});

	await run("geocoding transport errors stay failures instead of silent skips", async () => {
		const settings = testSettings({ savedLocations: {} });
		const h = setupFill({ 日期: "2024-01-01", 地点: "上海" }, settings);
		h.requests.handler = async (url) =>
			url.includes("geocoding")
				? { status: 503, json: {} }
				: dataResponse(url);
		await assert.rejects(
			() => fillNote(h.deps, h.file, false),
			(error: unknown) => String(error).includes("HTTP 503"),
		);
		assert.equal(h.cacheCalls.value, 0);
		assert.equal(h.requests.weatherCalls().length, 0);
		return "HTTP 503 propagates as a failure; no cache, no weather/AQI requests";
	});

	await run("manual selection from multiple candidates works and is used afterwards", async () => {
		const requests = new TestRequests();
		requests.install();
		const vault = new SyntheticVault();
		const file = vault.createFile("Diary/2024-01-02.md", {
			日期: "2024-01-02",
			地点: "朝阳",
		});
		const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
		(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
			diaryFolder: "Diary",
			savedLocations: {},
		});
		(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData = async () => {};
		await plugin.onload();
		requests.handler = async (url) =>
			url.includes("geocoding")
				? { json: { results: [providerPayload(BEIJING_CHAOYANG), providerPayload(CHANGCHUN_CHAOYANG)] } }
				: dataResponse(url);
		const modal = new CitySearchModal(plugin.app, plugin, { setAsDefault: false });
		await (modal as unknown as { choose(value: GeoCandidate): Promise<void> }).choose(
			CHANGCHUN_CHAOYANG,
		);
		const result = await fillNote(
			{
				app: plugin.app,
				settings: plugin.settings,
				cacheLocation: async () => null,
				getSettingsVersion: () => plugin.getSettingsVersion(),
			},
			file,
			false,
		);
		assert.equal(result.status, "success");
		assert.equal(requests.geoCalls().length, 0, "cached manual choice must not geocode again");
		assert.ok(plugin.settings.cityRecords[plugin.settings.cityAliases["朝阳"]]);
		assert.equal(
			plugin.settings.cityRecords[plugin.settings.cityAliases["朝阳"]].providerId,
			CHANGCHUN_CHAOYANG.id,
		);
		const weatherUrl = new URL(requests.weatherCalls()[0]);
		assert.equal(Number(weatherUrl.searchParams.get("latitude")), CHANGCHUN_CHAOYANG.lat);
		return "chosen second candidate persisted and used; no re-geocoding";
	});

	await run("candidates missing provider timezone are discarded", async () => {
		const requests = new TestRequests();
		requests.install();
		const withoutZone = {
			...providerPayload(candidate({ id: 1 })),
			timezone: undefined,
		};
		requests.handler = async () => ({
			json: { results: [withoutZone, providerPayload(candidate({ id: 2, lat: 31.1, lon: 121.1 }))] },
		});
		const candidates = await geocodeCity("上海");
		assert.equal(candidates.length, 1);
		assert.equal(candidates[0].id, 2);

		const settings = testSettings({ savedLocations: {} });
		const h = setupFill({ 日期: "2024-01-01", 地点: "上海" }, settings);
		h.requests.handler = async (url) =>
			url.includes("geocoding")
				? { json: { results: [withoutZone, providerPayload(candidate({ id: 2, lat: 31.1, lon: 121.1 }))] } }
				: dataResponse(url);
		const result = await fillNote(h.deps, h.file, false);
		assert.equal(result.status, "success");
		assert.equal(h.cacheCalls.value, 1);
		const weatherUrl = new URL(h.requests.weatherCalls()[0]);
		assert.equal(Number(weatherUrl.searchParams.get("latitude")), 31.1);

		const onlyMissing = setupFill({ 日期: "2024-01-01", 地点: "上海" }, testSettings({ savedLocations: {} }));
		onlyMissing.requests.handler = async () => ({ json: { results: [withoutZone] } });
		const skipped = await fillNote(onlyMissing.deps, onlyMissing.file, false);
		assert.equal(skipped.status, "skipped");
		assert.equal(onlyMissing.requests.weatherCalls().length, 0);
		return "missing-tz candidate filtered; all-missing yields zero candidates and skip";
	});

	await run("date window uses the location timezone, not the device timezone", async () => {
		// Device TZ is set to America/Los_Angeles for this process; the city is UTC+14.
		const clock = new FakeClock(Date.parse("2024-01-02T00:30:00Z"));
		installWindow(clock);
		const city: CityRecord = {
			provider: CITY_PROVIDER,
			providerId: 4030030,
			name: "圣诞岛",
			lat: 1.87,
			lon: -157.4,
			timezone: "Pacific/Kiritimati",
		};
		const key = cityIdentityKey(city);
		const settings = testSettings({
			// Deliberately stale legacy mirror: the provider record must win.
			savedLocations: { 圣诞岛: { name: city.name, lat: city.lat, lon: city.lon, timezone: "Asia/Shanghai" } },
			cityRecords: { [key]: city },
			cityAliases: { 圣诞岛: key },
			cityCacheVersion: 1,
		});
		const h = setupFill({ 日期: "2024-01-17", 地点: "圣诞岛" }, settings);
		h.requests.handler = async (url) => {
			const parsed = new URL(url);
			assert.equal(parsed.searchParams.get("timezone"), "Pacific/Kiritimati");
			assert.equal(parsed.searchParams.get("start_date"), "2024-01-17");
			return {
				json: {
					latitude: city.lat,
					longitude: city.lon,
					timezone: "Pacific/Kiritimati",
					utc_offset_seconds: 50_400,
					daily_units: {
						time: "iso8601",
						weather_code: "wmo code",
						temperature_2m_max: "°C",
						temperature_2m_min: "°C",
					},
					daily: {
						time: ["2024-01-17"],
						weather_code: [1],
						temperature_2m_max: [30],
						temperature_2m_min: [24],
					},
				},
			};
		};
		const result = await fillNote(h.deps, h.file, false);
		assert.equal(result.status, "partial", `unexpected status ${result.status}: ${result.notices.join("; ")}`);
		assert.equal(result.fields["天气"].outcome, "written");
		assert.ok(!result.notices.some((notice) => notice.includes("天气获取失败")));
		assert.equal(h.requests.weatherCalls().length, 1);
		// AQI has a 7-day window, so the 15th local day is rejected there only.
		assert.equal(result.fields["AQI"].outcome, "failed");
		return "provider record tz (Kiritimati) beat both device Los_Angeles and stale Asia/Shanghai mirror; 2024-01-17 accepted";
	});

	await run("legacy providerId 0 records remain usable and are not confused with provider records", async () => {
		const legacy = legacySettings({ 上海: legacyShanghai() });
		const plan = planCityMigration(legacy);
		const applied = { ...legacy, ...plan.next } as PluginSettings;
		assert.deepEqual(validateSettings(applied), []);
		const record = Object.values(applied.cityRecords)[0];
		assert.equal(record.provider, LEGACY_PROVIDER);
		assert.equal(record.providerId, 0);
		assert.equal(resolveCachedCity(applied, "上海")?.timezone, "Asia/Shanghai");

		const h = setupFill({ 日期: "2024-01-01", 地点: "上海" }, applied);
		h.requests.handler = async (url) => {
			assert.ok(!url.includes("geocoding"), "legacy providerId 0 must not trigger geocoding");
			return dataResponse(url);
		};
		const filled = await fillNote(h.deps, h.file, false);
		assert.equal(filled.status, "success");
		assert.equal(h.cacheCalls.value, 0);

		const repointed = withCitySelection(applied, {
			alias: "上海",
			location: { ...candidate(), provider: CITY_PROVIDER, providerId: 1796236 },
			setAsDefault: false,
		});
		assert.ok(
			Object.values(repointed.cityRecords).some(
				(value) => value.provider === LEGACY_PROVIDER && value.providerId === 0,
			),
			"legacy record must survive re-pointing",
		);
		assert.equal(resolveCachedCity(repointed, "上海")?.lat, candidate().lat);
		return "legacy-cache/0 validates, resolves, fills offline; legacy record survives re-point";
	});

	await run("batch ambiguity is counted as skipped with zero writes", async () => {
		const requests = new TestRequests();
		requests.install();
		const vault = new SyntheticVault();
		const file = vault.createFile("Diary/2024-01-02.md", {
			日期: "2024-01-02",
			地点: "朝阳",
		});
		const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
		(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
			diaryFolder: "Diary",
			dateFormat: "YYYY-MM-DD",
			savedLocations: {},
		});
		(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData = async () => {};
		await plugin.onload();
		Notice.instances.length = 0;
		requests.handler = async (url) =>
			url.includes("geocoding")
				? { json: { results: [providerPayload(BEIJING_CHAOYANG), providerPayload(CHANGCHUN_CHAOYANG)] } }
				: dataResponse(url);
		await (plugin as unknown as { runBatch(): Promise<void> }).runBatch();
		const summary = Notice.instances
			.map((notice) => String(notice.message))
			.find((message) => message.includes("批量补全完成"));
		assert.ok(summary, "batch summary notice missing");
		assert.ok(summary.includes("跳过 1 篇"), `summary was ${summary}`);
		assert.ok(summary.includes("失败 0 篇"), `summary was ${summary}`);
		assert.equal(requests.weatherCalls().length, 0);
		assert.deepEqual(vault.frontmatter(file.path), {
			日期: "2024-01-02",
			地点: "朝阳",
		});
		return summary;
	});

	// Observation case: deferred migration has no retry hook.
	{
		const legacy = {
			dateKey: "",
			savedLocations: { 上海: legacyShanghai() },
		};
		const { plugin, state } = await createPlugin(legacy);
		assert.equal(plugin.settings.cityCacheVersion, 0);
		plugin.settings.dateKey = "日期";
		assert.equal(await plugin.saveSettings(), true);
		await plugin.saveCityChoice(
			{ ...candidate({ name: "北京", id: 1816670, lat: 39.9, lon: 116.4 }) },
			false,
		);
		const street = state.saved as PluginSettings;
		const reload = await createPlugin(street);
		const aliasMigrated = Object.prototype.hasOwnProperty.call(
			reload.plugin.settings.cityAliases,
			"上海",
		);
		const readable = resolveCachedCity(reload.plugin.settings, "上海") !== undefined;
		observation(
			"deferred migration after fixing an invalid setting is never retried",
			aliasMigrated
				? "migration resumed (unexpected)"
				: `alias not migrated; version=${street.cityCacheVersion}, backup=${street.cityCacheBackup}, old key readable=${readable}`,
		);
	}

	const failed = results.filter((entry) => entry.status === "FAIL");
	const observations = results.filter((entry) => entry.status === "OBSERVATION");
	console.log(
		`\nSUMMARY pass=${results.filter((entry) => entry.status === "PASS").length} fail=${failed.length} observations=${observations.length}`,
	);
	if (failed.length > 0) {
		process.exitCode = 1;
	}
}

void main().catch((error) => {
	console.error("REPRO HARNESS CRASH", error);
	process.exitCode = 2;
});
