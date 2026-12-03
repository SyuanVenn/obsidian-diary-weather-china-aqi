/**
 * Independent P4.2 acceptance probes. These do NOT import the author's test
 * files; they only reuse the synthetic harness (vault/request/clock) and the
 * implementation under review. All data is synthetic and offline.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { TFile } from "obsidian";
import {
	fillNote,
	autoUpdateWeatherNote,
} from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import {
	cityIdentityDigest,
	isWeatherArchiveEligible,
	readProvenance,
} from "/tmp/diary-p43-qa3/src/core/provenance";
import {
	sha256Hex,
	sha256HexPure,
} from "/tmp/diary-p43-qa3/src/core/provenanceHash";
import { cityIdentityKey } from "/tmp/diary-p43-qa3/src/core/cityCache";
import type { FieldProvenance } from "/tmp/diary-p43-qa3/src/types";
import type { PluginSettings } from "/tmp/diary-p43-qa3/src/settings";
import { FakeClock, installWindow } from "/tmp/diary-p43-qa3/test/harness/clock";
import { deferred } from "/tmp/diary-p43-qa3/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p43-qa3/test/harness/fixtures";
import type { TestRequestHandler } from "/tmp/diary-p43-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p43-qa3/test/harness/syntheticVault";

const DAY_MS = 86_400_000;
const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const SHANGHAI_PAYLOAD = {
	latitude: 31.25,
	longitude: 121.5,
	timezone: "Asia/Shanghai",
	utc_offset_seconds: 28_800,
};
const LA_PAYLOAD = {
	latitude: 34.05,
	longitude: -118.24,
	timezone: "America/Los_Angeles",
	utc_offset_seconds: -28_800,
};

interface Harness {
	clock: FakeClock;
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	path: string;
	settings: PluginSettings;
	version: { value: number };
	deps: FillDeps;
}

interface SetupOptions {
	frontmatter?: Record<string, unknown>;
	settings?: Partial<PluginSettings>;
	clock?: number;
	path?: string;
	respond?: TestRequestHandler;
}

function startDateOf(url: string): string {
	return new URL(url).searchParams.get("start_date") ?? "";
}

function weatherResponseAt(
	payload: typeof SHANGHAI_PAYLOAD | typeof LA_PAYLOAD,
	dateISO: string,
	tmax = 10.4,
	tmin = 1.2,
	code = 0,
): unknown {
	return {
		...payload,
		daily_units: {
			time: "iso8601",
			weather_code: "wmo code",
			temperature_2m_max: "°C",
			temperature_2m_min: "°C",
		},
		daily: {
			time: [dateISO],
			weather_code: [code],
			temperature_2m_max: [tmax],
			temperature_2m_min: [tmin],
		},
	};
}

function airQualityResponseAt(
	payload: typeof SHANGHAI_PAYLOAD | typeof LA_PAYLOAD,
	dateISO: string,
	pm25 = 35,
): unknown {
	const times = Array.from(
		{ length: 24 },
		(_, hour) => `${dateISO}T${String(hour).padStart(2, "0")}:00`,
	);
	const zeros = times.map(() => 0);
	return {
		...payload,
		hourly: {
			time: times,
			pm2_5: times.map(() => pm25),
			pm10: zeros,
			sulphur_dioxide: zeros,
			nitrogen_dioxide: zeros,
			carbon_monoxide: zeros,
			ozone: zeros,
		},
		hourly_units: {
			time: "iso8601",
			pm2_5: "µg/m³",
			pm10: "µg/m³",
			sulphur_dioxide: "µg/m³",
			nitrogen_dioxide: "µg/m³",
			carbon_monoxide: "mg/m³",
			ozone: "µg/m³",
		},
	};
}

function defaultRespond(payload = SHANGHAI_PAYLOAD): TestRequestHandler {
	return async (url) => {
		const date = startDateOf(url);
		return {
			json: url.includes("air-quality")
				? airQualityResponseAt(payload, date)
				: weatherResponseAt(payload, date),
		};
	};
}

function setup(options: SetupOptions = {}): Harness {
	const clock = new FakeClock(options.clock ?? CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const path = options.path ?? `${DATE}.md`;
	const file = vault.createFile(
		path,
		options.frontmatter ?? { 日期: DATE, 地点: "上海" },
		"正文",
	);
	const settings = testSettings(options.settings ?? {});
	const version = { value: 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;
	requests.handler = options.respond ?? defaultRespond();
	return { clock, requests, vault, file, path, settings, version, deps };
}

function metaOf(h: Harness): Record<string, unknown> | undefined {
	return h.vault.frontmatter(h.path)["diary_weather_meta"] as
		| Record<string, unknown>
		| undefined;
}

function weatherRecordOf(h: Harness): FieldProvenance | undefined {
	return metaOf(h)?.weather as FieldProvenance | undefined;
}

function aqiRecordOf(h: Harness): FieldProvenance | undefined {
	return metaOf(h)?.aqi as FieldProvenance | undefined;
}

async function seedEligible(options: SetupOptions = {}): Promise<Harness> {
	const h = setup({
		...options,
		settings: {
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			...options.settings,
		},
	});
	await fillNote(h.deps, h.file, false);
	h.clock.advance(6 * DAY_MS);
	return h;
}

function firstHashDeferred(h: Harness): {
	started: { promise: Promise<void>; resolve: () => void };
	release: { promise: Promise<void>; resolve: () => void };
} {
	const started = deferred<void>();
	const release = deferred<void>();
	let calls = 0;
	h.deps.hash = async (text) => {
		calls++;
		if (calls === 1) {
			started.resolve();
			await release.promise;
		}
		return sha256HexPure(text);
	};
	return { started, release };
}

test("independent SHA-256 vectors match node:crypto and fallback is equivalent", async () => {
	const inputs = [
		"",
		"abc",
		"中文模板：{{condition}}（{{tmin}}~{{tmax}}℃）",
		"𠮷野家 emoji 😀",
		"x".repeat(10_000),
	];
	for (const input of inputs) {
		const expected = createHash("sha256").update(input, "utf8").digest("hex");
		assert.equal(sha256HexPure(input), expected, "pure implementation");
		assert.equal(await sha256Hex(input), expected, "entry implementation");
	}

	const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	Object.defineProperty(globalThis, "crypto", {
		value: undefined,
		configurable: true,
		writable: true,
	});
	try {
		assert.equal(
			await sha256Hex("abc"),
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
	} finally {
		if (descriptor) {
			Object.defineProperty(globalThis, "crypto", descriptor);
		} else {
			Object.defineProperty(globalThis, "crypto", {
				value: undefined,
				configurable: true,
				writable: true,
			});
		}
	}

	const record = {
		provider: "open-meteo-geocoding",
		providerId: 1796236,
		name: "上海",
		lat: 31.22222,
		lon: 121.45806,
		timezone: "Asia/Shanghai",
		admin1: "上海市",
		country: "中国",
	};
	const key = cityIdentityKey(record);
	const sh = await cityIdentityDigest(key, "Asia/Shanghai");
	const seoul = await cityIdentityDigest(key, "Asia/Seoul");
	assert.match(sh, /^[0-9a-f]{64}$/);
	assert.notEqual(sh, seoul);
	assert.ok(!sh.includes("31.22222"));
	assert.ok(!sh.includes(encodeURIComponent(key)));
});

test("enabled fill writes exact values, actual route source and no coordinate plaintext", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");

	const weather = weatherRecordOf(h);
	const aqi = aqiRecordOf(h);
	assert.ok(weather);
	assert.ok(aqi);
	assert.equal(weather.value, fm["天气"]);
	assert.equal(weather.valueSha256, sha256HexPure(fm["天气"] as string));
	assert.equal(weather.fieldKey, "天气");
	assert.equal(weather.source.endpoint, "forecast");
	assert.equal(weather.source.dataset, "weather");
	assert.equal(weather.source.model, null);
	assert.equal(weather.source.sampleType, "daily-model");
	assert.equal(weather.state, "provisional");
	assert.equal(weather.stateBasis, "endpoint+plugin-policy");
	assert.equal(weather.standard, null);
	assert.equal(weather.provenanceOrigin, "observed");
	assert.equal(aqi.fieldKey, "AQI");
	assert.equal(aqi.value, fm["AQI"]);
	assert.equal(aqi.standard, "HJ 633-2012");
	assert.equal(aqi.source.endpoint, "air-quality");
	assert.equal(aqi.source.dataset, "cams");
	assert.equal(aqi.source.sampleType, "instantaneous-model");
	assert.equal(aqi.state, "historical-model");
	const cov = aqi.coverage;
	assert.equal(cov.kind, "aqi-daily");
	if (cov.kind === "aqi-daily") {
		assert.equal(cov.expectedHours, 24);
		assert.deepEqual(cov.missing, []);
		assert.equal(cov.perPollutant["PM2.5"]?.validHours, 24);
	}
	const serialized = JSON.stringify(fm);
	assert.ok(!serialized.includes("31.22222"));
	assert.ok(!serialized.includes("121.45806"));
	assert.ok(!serialized.includes("ERA5"));
});

test("actual weather route and state follow the location-local T-5/T-6 boundary", async () => {
	// 2024-01-02 20:00Z is 2024-01-03 in Shanghai, so 2023-12-28 is T-6.
	const sh = setup({
		clock: Date.UTC(2024, 0, 2, 20, 0, 0),
		frontmatter: { 日期: "2023-12-28", 地点: "上海" },
		settings: { provenanceEnabled: true },
		respond: defaultRespond(SHANGHAI_PAYLOAD),
	});
	await fillNote(sh.deps, sh.file, false);
	const shRecord = weatherRecordOf(sh);
	assert.ok(shRecord);
	assert.equal(shRecord.source.endpoint, "archive");
	assert.equal(shRecord.state, "historical-model");
	assert.ok(sh.requests.weatherCalls()[0]?.includes("archive-api"));

	// Same instant is 2024-01-02 in Los Angeles, so 2023-12-28 is T-5.
	const la = setup({
		clock: Date.UTC(2024, 0, 2, 20, 0, 0),
		frontmatter: { 日期: "2023-12-28", 地点: "洛杉矶" },
		settings: {
			provenanceEnabled: true,
			savedLocations: {
				洛杉矶: {
					name: "洛杉矶",
					lat: LA_PAYLOAD.latitude,
					lon: LA_PAYLOAD.longitude,
					timezone: LA_PAYLOAD.timezone,
				},
			},
		},
		respond: defaultRespond(LA_PAYLOAD),
	});
	await fillNote(la.deps, la.file, false);
	const laRecord = weatherRecordOf(la);
	assert.ok(laRecord);
	assert.equal(laRecord.source.endpoint, "forecast");
	assert.equal(laRecord.state, "provisional");
	assert.ok(!la.requests.weatherCalls()[0]?.includes("archive-api"));
	assert.equal(shRecord.fetchedAt, "2024-01-02T20:00:00.000Z");
	assert.equal(laRecord.fetchedAt, "2024-01-02T20:00:00.000Z");
	assert.equal(isWeatherArchiveEligible("2023-12-28", "2024-01-03"), true);
	assert.equal(isWeatherArchiveEligible("2023-12-28", "2024-01-02"), false);
});

test("AQI standard boundaries and states come from the actual computed result", async () => {
	const cases = [
		{ date: "2026-02-28", clock: Date.UTC(2026, 2, 1, 4), standard: "HJ 633-2012", state: "historical-model" },
		{ date: "2026-03-01", clock: Date.UTC(2026, 2, 1, 4), standard: "HJ 633-2026", state: "provisional" },
		{ date: "2026-03-02", clock: Date.UTC(2026, 2, 1, 4), standard: "HJ 633-2026", state: "forecast" },
	] as const;
	for (const entry of cases) {
		const h = setup({
			clock: entry.clock,
			frontmatter: { 日期: entry.date, 地点: "上海" },
			settings: { provenanceEnabled: true },
		});
		await fillNote(h.deps, h.file, false);
		const aqi = aqiRecordOf(h);
		assert.ok(aqi);
		assert.equal(aqi.standard, entry.standard, entry.date);
		assert.equal(aqi.state, entry.state, entry.date);
		assert.equal(aqi.source.dataset, "cams");
		assert.equal(aqi.source.model, null);
		assert.equal(aqi.source.sampleType, "instantaneous-model");
	}
});

test("legacy and user-edited weather are never auto-claimed", async () => {
	const legacy = setup({
		settings: { provenanceEnabled: true, autoUpdateWeatherArchive: true },
	});
	const legacyFm = legacy.vault.frontmatter(legacy.path);
	legacyFm["天气"] = "手写天气";
	legacy.vault.setFrontmatter(legacy.path, legacyFm);
	legacy.clock.advance(6 * DAY_MS);
	const legacyCalls = legacy.requests.weatherCalls().length;
	const legacyResult = await autoUpdateWeatherNote(legacy.deps, legacy.file);
	assert.equal(legacyResult.status, "skipped");
	assert.equal(legacy.requests.weatherCalls().length, legacyCalls);
	assert.equal(legacy.vault.frontmatter(legacy.path)["天气"], "手写天气");

	const edited = setup({
		settings: { provenanceEnabled: true, autoUpdateWeatherArchive: true },
	});
	await fillNote(edited.deps, edited.file, false);
	edited.clock.advance(6 * DAY_MS);
	const recordBefore = structuredClone(weatherRecordOf(edited));
	const editedFm = edited.vault.frontmatter(edited.path);
	editedFm["天气"] = "用户手写";
	edited.vault.setFrontmatter(edited.path, editedFm);
	const editedCalls = edited.requests.weatherCalls().length;
	const editedResult = await autoUpdateWeatherNote(edited.deps, edited.file);
	assert.equal(editedResult.status, "skipped");
	assert.equal(edited.requests.weatherCalls().length, editedCalls);
	assert.equal(edited.vault.frontmatter(edited.path)["天气"], "用户手写");
	assert.deepEqual(weatherRecordOf(edited), recordBefore);
});

test("archive success writes one-layer previous, clears pending, and is not repeated", async () => {
	const h = setup({
		settings: { provenanceEnabled: true, autoUpdateWeatherArchive: true },
	});
	await fillNote(h.deps, h.file, false);
	const before = structuredClone(weatherRecordOf(h));
	const aqiBefore = structuredClone(aqiRecordOf(h));
	assert.ok(before);

	// 2024-01-02 + 4 days = 2024-01-06, target 2024-01-01 is T-5: not eligible.
	h.clock.advance(4 * DAY_MS);
	let calls = h.requests.weatherCalls().length;
	const early = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(early.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);

	// One more day: T-6, archive succeeds via the default synthetic handler.
	h.clock.advance(DAY_MS);
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "updated");
	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(result.metadataUpdated, true);
	assert.equal(result.pendingRecorded, false);
	const record = weatherRecordOf(h);
	assert.ok(record);
	assert.equal(record.state, "historical-model");
	assert.equal(record.source.endpoint, "archive");
	assert.equal(record.previous?.value, before.value);
	assert.equal(record.previous?.state, before.state);
	assert.equal(record.previous?.previous, undefined);
	assert.equal(record.previous?.pending, undefined);
	assert.equal(record.pending, undefined);
	assert.deepEqual(aqiRecordOf(h), aqiBefore);

	const afterCalls = h.requests.weatherCalls().length;
	const repeat = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(repeat.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, afterCalls);
});

test("namespace collision and damaged plain-object records block before any request", async () => {
	for (const meta of [
		"user string",
		7,
		[1, 2],
		{ schemaVersion: 1, writer: "diary-weather-china-aqi", weather: {} },
		{
			schemaVersion: 1,
			writer: "diary-weather-china-aqi",
			aqi: { fieldKey: "AQI", value: "50（优）" },
		},
	]) {
		const h = setup({
			frontmatter: { 日期: DATE, 地点: "上海", diary_weather_meta: meta },
			settings: { provenanceEnabled: true },
			respond: async () => {
				throw new Error("must not request");
			},
		});
		const result = await fillNote(h.deps, h.file, false);
		assert.equal(result.status, "conflict", JSON.stringify(meta));
		assert.deepEqual(result.updated, []);
		assert.equal(h.requests.calls.length, 0, JSON.stringify(meta));
		assert.deepEqual(h.vault.frontmatter(h.path), {
			日期: DATE,
			地点: "上海",
			diary_weather_meta: meta,
		});
	}
});

test("unknown namespace/record keys and dangerous keys survive without prototype pollution", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	await fillNote(h.deps, h.file, false);
	const fm = h.vault.frontmatter(h.path);
	const meta = fm["diary_weather_meta"] as Record<string, unknown>;
	const weather = meta.weather as Record<string, unknown>;
	meta.futureTop = { keep: true };
	weather.futureRecord = "keep-me";
	Object.defineProperty(meta, "__proto__", {
		value: { polluted: "no" },
		enumerable: true,
		configurable: true,
		writable: true,
	});
	Object.defineProperty(weather, "constructor", {
		value: "still-data",
		enumerable: true,
		configurable: true,
		writable: true,
	});
	h.vault.setFrontmatter(h.path, fm);

	await fillNote(h.deps, h.file, true);
	const after = h.vault.frontmatter(h.path)["diary_weather_meta"] as Record<
		string,
		unknown
	>;
	assert.deepEqual(after.futureTop, { keep: true });
	assert.equal((after.weather as Record<string, unknown>).futureRecord, "keep-me");
	assert.deepEqual(after["__proto__"], { polluted: "no" });
	assert.equal(
		(after.weather as Record<string, unknown>).constructor,
		"still-data",
	);
	assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("in-place nested namespace mutation during the hash window is a conflict", async () => {
	const h = setup({
		frontmatter: {
			日期: DATE,
			地点: "上海",
			diary_weather_meta: {
				schemaVersion: 1,
				writer: "diary-weather-china-aqi",
				futureNest: { keep: true },
			},
		},
		settings: { provenanceEnabled: true },
	});
	const { started, release } = firstHashDeferred(h);
	const pending = fillNote(h.deps, h.file, false);
	await started.promise;
	const meta = h.vault.frontmatter(h.path)["diary_weather_meta"] as Record<
		string,
		unknown
	>;
	(meta.futureNest as Record<string, unknown>).keep = false;
	release.resolve();
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
	assert.deepEqual(
		(fm["diary_weather_meta"] as Record<string, unknown>).futureNest,
		{ keep: false },
	);
});

test("settings version change during the fill hash window writes nothing", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	const { started, release } = firstHashDeferred(h);
	const pending = fillNote(h.deps, h.file, false);
	await started.promise;
	h.version.value++;
	release.resolve();
	const result = await pending;
	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
	assert.equal(h.vault.frontmatter(h.path)["diary_weather_meta"], undefined);
});

test("auto-update snapshots cache identity before the first hash; a same-name cache change is a conflict", async () => {
	const h = await seedEligible();
	const calls = h.requests.weatherCalls().length;
	const { started, release } = firstHashDeferred(h);
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await started.promise;
	// Same alias, different city (coordinates and timezone), plus version bump.
	h.settings.savedLocations = {
		上海: {
			name: "上海",
			lat: 30,
			lon: 120,
			timezone: "Asia/Tokyo",
		},
	};
	h.version.value++;
	release.resolve();
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, false);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(h.vault.frontmatter(h.path)["天气"], "晴（1~10℃）");
	assert.equal(weatherRecordOf(h)?.state, "provisional");
});

test("archive failure writes only sanitized pending and reports metadata-only truthfully", async () => {
	const h = await seedEligible();
	const valueBefore = h.vault.frontmatter(h.path)["天气"];
	const callsBefore = h.requests.weatherCalls().length;
	h.requests.handler = async (url) => {
		if (url.includes("archive-api")) {
			throw Object.assign(new Error("secret 上海 31.2"), { status: 500 });
		}
		return defaultRespond()(url);
	};
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, true);
	assert.equal(result.pendingRecorded, true);
	assert.equal(h.vault.frontmatter(h.path)["天气"], valueBefore);
	const record = weatherRecordOf(h);
	assert.ok(record);
	assert.equal(record.value, valueBefore);
	assert.equal(record.state, "provisional");
	assert.equal(record.pending?.reasonKind, "http");
	assert.ok(!result.notices.join("\n").includes("上海"));
	assert.ok(!result.notices.join("\n").includes("31.2"));
	assert.equal(h.requests.weatherCalls().length, callsBefore + 1);
});

test("AQI auto-update remains inert even when its switch is on", async () => {
	const h = setup({
		settings: {
			provenanceEnabled: true,
			autoUpdateAqiArchive: true,
			autoUpdateWeatherArchive: false,
		},
	});
	await fillNote(h.deps, h.file, false);
	const aqiBefore = structuredClone(aqiRecordOf(h));
	const calls = h.requests.calls.length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.calls.length, calls);
	assert.deepEqual(aqiRecordOf(h), aqiBefore);
	assert.equal(h.vault.frontmatter(h.path)["AQI"], "50（优）");
});
