import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { parse, stringify } from "yaml";
import { fillNote } from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import {
	assertValidSettings,
	validateSettings,
} from "../src/core/settingsValidation";
import type { PluginSettings } from "../src/settings";
import { cityIdentityKey } from "../src/core/cityCache";
import { sha256HexPure } from "../src/core/provenanceHash";
import {
	ownershipOf,
	readProvenance,
} from "../src/core/provenance";
import type { FieldProvenance } from "../src/types";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestHandler } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

interface FillView {
	status?: string;
	updated?: string[];
	notices?: string[];
	fields?: Record<string, { outcome?: string; reason?: string }>;
}

interface Harness {
	clock: FakeClock;
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	path: string;
	settings: PluginSettings;
	version: { value: number };
	deps: FillDeps;
	now: number;
}

interface SetupOptions {
	frontmatter?: Record<string, unknown>;
	settings?: Record<string, unknown>;
	clock?: number;
	path?: string;
	respond?: TestRequestHandler;
	version?: number;
}

const DEFAULT_CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DEFAULT_FRONTMATTER = { 日期: "2024-01-01", 地点: "上海" };

function startDateOf(url: string): string {
	return new URL(url).searchParams.get("start_date") ?? "";
}

function locationPayload(
	timezone: string,
	latitude: number,
	longitude: number,
	offsetSeconds: number,
) {
	return {
		latitude,
		longitude,
		timezone,
		utc_offset_seconds: offsetSeconds,
	};
}

function weatherResponseAt(
	payload: ReturnType<typeof locationPayload>,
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
	payload: ReturnType<typeof locationPayload>,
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

function defaultRespond(): TestRequestHandler {
	return async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return { json: weatherResponse(date) };
	};
}

function setup(options: SetupOptions = {}): Harness {
	const now = options.clock ?? DEFAULT_CLOCK;
	const clock = new FakeClock(now);
	installWindow(clock);

	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const path = options.path ?? "2024-01-01.md";
	const file = vault.createFile(
		path,
		options.frontmatter ?? DEFAULT_FRONTMATTER,
		"正文",
	);
	const settings = testSettings(
		(options.settings ?? {}) as Partial<PluginSettings>,
	);
	const version = { value: options.version ?? 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) =>
			location as never,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;

	requests.handler = options.respond ?? defaultRespond();

	return { clock, requests, vault, file, path, settings, version, deps, now };
}

function view(result: unknown): FillView {
	return result as FillView;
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

function setField(h: Harness, key: string, value: unknown): void {
	h.vault.setFrontmatter(h.path, {
		...h.vault.frontmatter(h.path),
		[key]: value,
	});
}

function editMeta(h: Harness, edit: (meta: Record<string, unknown>) => void): void {
	const fm = h.vault.frontmatter(h.path);
	const meta = structuredClone(
		fm["diary_weather_meta"] as Record<string, unknown>,
	);
	edit(meta);
	fm["diary_weather_meta"] = meta;
	h.vault.setFrontmatter(h.path, fm);
}

function fill(h: Harness, force = false): Promise<unknown> {
	return fillNote(h.deps, h.file, force);
}

function deferWeather(h: Harness) {
	const weather = deferred<{ json: unknown }>();
	const base = h.requests.handler;
	h.requests.handler = async (url) =>
		url.includes("air-quality") ? base(url) : weather.promise;
	return weather;
}

async function startFill(
	h: Harness,
	force = false,
): Promise<{ pending: Promise<unknown> }> {
	const pending = fill(h, force);
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(h.requests.weatherCalls().length, 1);
	return { pending };
}

function expectRecord(
	record: FieldProvenance | undefined,
): FieldProvenance {
	assert.ok(record, "expected a provenance record");
	return record;
}

// ---------------------------------------------------------------- A: 格式

test("A1: provenance disabled keeps the exact baseline note shape", async () => {
	const h = setup();
	const result = view(await fill(h));

	assert.equal(result.status, "success");
	const fm = h.vault.frontmatter(h.path);
	assert.deepEqual(Object.keys(fm).sort(), ["AQI", "日期", "地点", "天气"].sort());
	assert.equal(fm["diary_weather_meta"], undefined);
});

test("A2: enabled provenance records exact values and honest source facts", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	const result = view(await fill(h));
	assert.equal(result.status, "success");

	const fm = h.vault.frontmatter(h.path);
	const meta = metaOf(h);
	assert.ok(meta);
	assert.equal(meta.schemaVersion, 1);
	assert.equal(meta.writer, "diary-weather-china-aqi");

	const weather = expectRecord(weatherRecordOf(h));
	assert.equal(weather.value, fm["天气"]);
	assert.equal(weather.valueSha256, sha256HexPure(fm["天气"] as string));
	assert.equal(weather.fieldKey, "天气");
	assert.equal(weather.provenanceOrigin, "observed");
	assert.equal(weather.state, "provisional");
	assert.equal(weather.stateBasis, "endpoint+plugin-policy");
	assert.equal(weather.source.endpoint, "forecast");
	assert.equal(weather.source.dataset, "weather");
	assert.equal(weather.source.model, null);
	assert.equal(weather.source.sampleType, "daily-model");
	assert.equal(weather.source.measurement, "model");
	assert.equal(weather.standard, null);
	assert.equal(weather.coverage.kind, "weather-daily");
	assert.equal(weather.templateSha256, sha256HexPure("{{condition}}（{{tmin}}~{{tmax}}℃）"));
	assert.match(weather.location.identity, /^[0-9a-f]{64}$/);
	assert.equal(weather.location.alias, "上海");
	assert.equal(weather.location.resolvedFrom, "note");
	assert.equal(weather.location.provider, "legacy-cache");
	assert.equal(weather.location.providerId, 0);

	const aqi = expectRecord(aqiRecordOf(h));
	assert.equal(aqi.value, fm["AQI"]);
	assert.equal(aqi.fieldKey, "AQI");
	assert.equal(aqi.standard, "HJ 633-2012");
	assert.equal(aqi.source.endpoint, "air-quality");
	assert.equal(aqi.source.dataset, "cams");
	assert.equal(aqi.source.model, null);
	assert.equal(aqi.source.sampleType, "instantaneous-model");
	assert.equal(aqi.state, "historical-model");
	assert.equal(aqi.stateBasis, "plugin-policy");

	const serialized = JSON.stringify(meta);
	assert.ok(!serialized.includes("31.22222"));
	assert.ok(!serialized.includes("121.45806"));
	assert.ok(!serialized.includes("ERA5"));
});

test("A3: custom field keys and templates are reflected in provenance", async () => {
	const h = setup({
		settings: {
			provenanceEnabled: true,
			weatherKey: "w",
			aqiKey: "a",
			locationKey: "loc",
			weatherTemplate: "{{condition}}|{{tmax}}",
			aqiTemplate: "{{aqi}}/{{category}}",
		},
		frontmatter: { 日期: "2024-01-01", loc: "上海" },
	});
	await fill(h);
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["w"], "晴|10");
	assert.equal(fm["a"], "50/优");
	const weather = expectRecord(weatherRecordOf(h));
	const aqi = expectRecord(aqiRecordOf(h));
	assert.equal(weather.fieldKey, "w");
	assert.equal(aqi.fieldKey, "a");
	assert.equal(weather.templateSha256, sha256HexPure("{{condition}}|{{tmax}}"));
	assert.equal(aqi.templateSha256, sha256HexPure("{{aqi}}/{{category}}"));
	assert.equal(weather.value, fm["w"]);
});

test("A4: unknown template placeholders stay literal and match provenance", async () => {
	const h = setup({
		settings: {
			provenanceEnabled: true,
			weatherTemplate: "{{condition}} {{unknown}}",
		},
	});
	await fill(h);
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], "晴 {{unknown}}");
	assert.equal(expectRecord(weatherRecordOf(h)).value, "晴 {{unknown}}");
});

test("A5: provenance survives a YAML round-trip and Date normalization", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	await fill(h);
	const markdown = `---\n${stringify(h.vault.frontmatter(h.path))}---\n正文`;
	const yaml = /^---\n([\s\S]*?)\n---\n/.exec(markdown)?.[1] ?? "";
	const fields = parse(yaml) as Record<string, unknown>;
	const read = readProvenance(fields, "diary_weather_meta");
	assert.equal(read.kind, "plugin");
	if (read.kind !== "plugin") {
		return;
	}
	const weather = read.namespace.weather as FieldProvenance;
	assert.equal(ownershipOf(weather, fields["天气"], "天气").kind, "plugin");

	// 模拟某些解析器把 ISO/日期读成 Date。
	const asDates = structuredClone(fields) as Record<string, unknown>;
	const meta = asDates["diary_weather_meta"] as Record<string, unknown>;
	const record = meta.weather as Record<string, unknown>;
	record.date = new Date("2024-01-01T00:00:00Z");
	record.fetchedAt = new Date("2024-01-02T04:00:00Z");
	assert.equal(readProvenance(asDates, "diary_weather_meta").kind, "plugin");
	assert.equal(
		ownershipOf(record as unknown as FieldProvenance, fields["天气"], "天气")
			.kind,
		"plugin",
	);
});

test("A6/A7: provenance stays strongly hashed without WebCrypto and leaks no coordinates", async () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	Object.defineProperty(globalThis, "crypto", {
		value: undefined,
		configurable: true,
		writable: true,
	});
	try {
		const h = setup({ settings: { provenanceEnabled: true } });
		await fill(h);
		const record = expectRecord(weatherRecordOf(h));
		assert.match(record.location.identity, /^[0-9a-f]{64}$/);
		assert.match(record.templateSha256, /^[0-9a-f]{64}$/);
		assert.equal(record.valueSha256, sha256HexPure(record.value));
		const serialized = JSON.stringify(h.vault.frontmatter(h.path));
		assert.ok(!serialized.includes("31.22222"));
		assert.ok(!serialized.includes("121.45806"));
		assert.ok(!serialized.includes("legacy-cache|"));
	} finally {
		if (descriptor) {
			Object.defineProperty(globalThis, "crypto", descriptor);
		}
	}
});

// ---------------------------------------------------------- B: 来源与生命周期

test("B1-B3: weather state follows the actual route and local day boundary", async () => {
	const cases: Array<{
		date: string;
		state: string;
		archive: boolean;
	}> = [
		{ date: "2024-01-03", state: "forecast", archive: false },
		{ date: "2024-01-02", state: "provisional", archive: false },
		{ date: "2023-12-28", state: "provisional", archive: false },
		{ date: "2023-12-27", state: "historical-model", archive: true },
	];
	for (const entry of cases) {
		const h = setup({
			frontmatter: { 日期: entry.date, 地点: "上海" },
			settings: { provenanceEnabled: true },
		});
		await fill(h);
		const record = expectRecord(weatherRecordOf(h));
		assert.equal(record.state, entry.state, entry.date);
		assert.equal(
			record.source.endpoint,
			entry.archive ? "archive" : "forecast",
			entry.date,
		);
		assert.equal(record.source.model, null);
		const weatherCall = h.requests.weatherCalls()[0];
		assert.equal(weatherCall.includes("archive-api"), entry.archive, entry.date);
	}
});

test("B4: AQI states classify future/today/past without claiming final observations", async () => {
	for (const [date, expected] of [
		["2024-01-03", "forecast"],
		["2024-01-02", "provisional"],
		["2024-01-01", "historical-model"],
	] as const) {
		const h = setup({
			frontmatter: { 日期: date, 地点: "上海" },
			settings: { provenanceEnabled: true },
		});
		await fill(h);
		const record = expectRecord(aqiRecordOf(h));
		assert.equal(record.state, expected);
		assert.equal(record.source.dataset, "cams");
		assert.equal(record.source.model, null);
		assert.equal(record.source.sampleType, "instantaneous-model");
	}
});

test("B5: AQI standard boundary matches the computed standard", async () => {
	for (const [date, expected] of [
		["2026-02-28", "HJ 633-2012"],
		["2026-03-01", "HJ 633-2026"],
	] as const) {
		const h = setup({
			clock: Date.UTC(2026, 2, 1, 4, 0, 0),
			frontmatter: { 日期: date, 地点: "上海" },
			settings: { provenanceEnabled: true },
		});
		await fill(h);
		assert.equal(expectRecord(aqiRecordOf(h)).standard, expected);
	}
});

test("B6: fetchedAt is UTC and state uses the location timezone, not the device", async () => {
	const shanghai = locationPayload("Asia/Shanghai", 31.25, 121.5, 28_800);
	const losAngeles = locationPayload(
		"America/Los_Angeles",
		34.05,
		-118.24,
		-28_800,
	);
	const clock = Date.UTC(2024, 0, 2, 20, 0, 0);
	const target = { 日期: "2023-12-28" };

	const sh = setup({
		clock,
		frontmatter: { ...target, 地点: "上海" },
		settings: { provenanceEnabled: true },
		respond: async (url) => {
			const date = startDateOf(url);
			return {
				json: url.includes("air-quality")
					? airQualityResponseAt(shanghai, date)
					: weatherResponseAt(shanghai, date),
			};
		},
	});
	await fill(sh);
	const shanghaiRecord = expectRecord(weatherRecordOf(sh));

	const la = setup({
		clock,
		frontmatter: { ...target, 地点: "洛杉矶" },
		settings: {
			provenanceEnabled: true,
			savedLocations: {
				洛杉矶: {
					name: "洛杉矶",
					lat: 34.05,
					lon: -118.24,
					timezone: "America/Los_Angeles",
				},
			},
		},
		respond: async (url) => {
			const date = startDateOf(url);
			return {
				json: url.includes("air-quality")
					? airQualityResponseAt(losAngeles, date)
					: weatherResponseAt(losAngeles, date),
			};
		},
	});
	await fill(la);
	const laRecord = expectRecord(weatherRecordOf(la));

	// 上海当地已是 1/3，目标 12/28 达到 T-6 归档；洛杉矶当地仍是 1/2，只到 T-5。
	assert.equal(shanghaiRecord.state, "historical-model");
	assert.equal(shanghaiRecord.source.endpoint, "archive");
	assert.equal(laRecord.state, "provisional");
	assert.equal(laRecord.source.endpoint, "forecast");
	assert.equal(shanghaiRecord.fetchedAt, "2024-01-02T20:00:00.000Z");
	assert.equal(laRecord.fetchedAt, "2024-01-02T20:00:00.000Z");
});

test("B7: legacy, manual and default-city resolutions keep stable identities", async () => {
	const legacy = setup({ settings: { provenanceEnabled: true } });
	await fill(legacy);
	const legacyLocation = expectRecord(weatherRecordOf(legacy)).location;
	assert.equal(legacyLocation.provider, "legacy-cache");
	assert.equal(legacyLocation.providerId, 0);
	assert.equal(legacyLocation.resolvedFrom, "note");

	const manualRecord = {
		provider: "manual",
		providerId: 0,
		name: "上海",
		lat: 31.22222,
		lon: 121.45806,
		timezone: "Asia/Shanghai",
	};
	const manual = setup({
		settings: {
			provenanceEnabled: true,
			cityCacheVersion: 1,
			savedLocations: { 上海: { ...SHANGHAI } },
			cityRecords: { [cityIdentityKey(manualRecord)]: manualRecord },
			cityAliases: { 上海: cityIdentityKey(manualRecord) },
		},
	});
	await fill(manual);
	const manualLocation = expectRecord(weatherRecordOf(manual)).location;
	assert.equal(manualLocation.provider, "manual");
	assert.equal(manualLocation.providerId, 0);

	const withDefault = setup({
		frontmatter: { 日期: "2024-01-01" },
		settings: { provenanceEnabled: true, defaultCity: "上海" },
	});
	await fill(withDefault);
	const defaultLocation = expectRecord(weatherRecordOf(withDefault)).location;
	assert.equal(defaultLocation.alias, "上海");
	assert.equal(defaultLocation.resolvedFrom, "default");
	assert.equal(withDefault.vault.frontmatter(withDefault.path)["地点"], "上海");

	assert.match(legacyLocation.identity, /^[0-9a-f]{64}$/);
	assert.match(manualLocation.identity, /^[0-9a-f]{64}$/);
});

test("B8: coverage is copied from the real result without invented values", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	await fill(h);
	const weather = expectRecord(weatherRecordOf(h));
	assert.equal(weather.coverage.kind, "weather-daily");
	if (weather.coverage.kind === "weather-daily") {
		assert.equal(weather.coverage.expectedDays, 1);
		assert.equal(weather.coverage.validDays, 1);
		assert.deepEqual([...weather.coverage.fields].sort(), [
			"temperature_2m_max",
			"temperature_2m_min",
			"weather_code",
		]);
	}

	const aqi = expectRecord(aqiRecordOf(h));
	assert.equal(aqi.coverage.kind, "aqi-daily");
	if (aqi.coverage.kind === "aqi-daily") {
		assert.equal(aqi.coverage.expectedHours, 24);
		assert.deepEqual(aqi.coverage.missing, []);
		assert.equal(aqi.coverage.perPollutant["PM2.5"]?.validHours, 24);
		assert.equal(aqi.coverage.perPollutant["PM2.5"]?.status, "valid");
		assert.equal(typeof aqi.coverage.o3ExpectedWindows, "number");
	}
});

// --------------------------------------------------------- D: 碰撞与命名空间

for (const [label, value] of [
	["array", [1, 2]],
	["number", 7],
	["string", "user data"],
] as const) {
	test(`D2: ${label} namespace is a collision and blocks every write`, async () => {
		const h = setup({
			frontmatter: {
				日期: "2024-01-01",
				地点: "上海",
				diary_weather_meta: value,
			},
			settings: { provenanceEnabled: true },
		});
		const result = view(await fill(h));
		assert.equal(result.status, "conflict");
		assert.deepEqual(result.updated, []);
		const fm = h.vault.frontmatter(h.path);
		assert.deepEqual(fm["diary_weather_meta"], value);
		assert.equal(fm["天气"], undefined);
		assert.equal(fm["AQI"], undefined);
	});
}

test("D3: a foreign writer namespace blocks writes", async () => {
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			diary_weather_meta: { schemaVersion: 1, weather: {} },
		},
		settings: { provenanceEnabled: true },
	});
	const result = view(await fill(h));
	assert.equal(result.status, "conflict");
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
});

test("D4: damaged namespace or invalid schemaVersion blocks writes", async () => {
	for (const meta of [
		{ schemaVersion: "1", writer: "diary-weather-china-aqi" },
		{ schemaVersion: 1.2, writer: "diary-weather-china-aqi" },
		{ schemaVersion: 0, writer: "diary-weather-china-aqi" },
		{ schemaVersion: 1, writer: "diary-weather-china-aqi", weather: "x" },
		// writer/schemaVersion 合法，但普通对象缺少记录必需字段：同样阻断。
		{ schemaVersion: 1, writer: "diary-weather-china-aqi", weather: {} },
		{
			schemaVersion: 1,
			writer: "diary-weather-china-aqi",
			aqi: { fieldKey: "AQI", value: "50（优）" },
		},
	]) {
		const h = setup({
			frontmatter: { 日期: "2024-01-01", 地点: "上海", diary_weather_meta: meta },
			settings: { provenanceEnabled: true },
		});
		const result = view(await fill(h));
		assert.equal(result.status, "conflict");
		assert.deepEqual(h.vault.frontmatter(h.path), {
			日期: "2024-01-01",
			地点: "上海",
			diary_weather_meta: meta,
		});
	}
});

test("D5: a newer schemaVersion is never downgraded", async () => {
	const meta = {
		schemaVersion: 2,
		writer: "diary-weather-china-aqi",
		future: true,
	};
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海", diary_weather_meta: meta },
		settings: { provenanceEnabled: true },
	});
	const result = view(await fill(h));
	assert.equal(result.status, "conflict");
	assert.deepEqual(h.vault.frontmatter(h.path)["diary_weather_meta"], meta);
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
});

test("D6: unknown namespace and record keys survive updates", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	await fill(h);
	editMeta(h, (meta) => {
		meta.futureTop = { keep: true };
		const weather = meta.weather as Record<string, unknown>;
		weather.futureRecord = "keep-me";
	});

	await fill(h, true);
	const meta = metaOf(h);
	assert.deepEqual(meta?.futureTop, { keep: true });
	assert.equal(
		(meta?.weather as Record<string, unknown>).futureRecord,
		"keep-me",
	);
	assert.equal(expectRecord(weatherRecordOf(h)).value, "晴（1~10℃）");
});

test("D7: provenanceKey may not equal a field key", async () => {
	const h = setup({
		settings: { provenanceEnabled: true, provenanceKey: "日期" },
	});
	await assert.rejects(() => fill(h), /配置有误/);
	assert.equal(h.requests.calls.length, 0);
});

test("D8: invalid provenance keys are rejected and keep the original settings", () => {
	for (const key of [
		"",
		"   ",
		" x",
		"x ",
		"x\n",
		"__proto__",
		"constructor",
		"prototype",
		"x".repeat(129),
	]) {
		const settings = testSettings({ provenanceKey: key });
		const issues = validateSettings(settings);
		assert.ok(
			issues.some((issue) => issue.field === "provenanceKey"),
			`expected issue for ${JSON.stringify(key)}`,
		);
	}
	for (const key of ["天气", "AQI", "日期", "地点"]) {
		const settings = testSettings({ provenanceKey: key });
		assert.ok(
			validateSettings(settings).some(
				(issue) =>
					issue.field === "provenanceKey" &&
					issue.message.includes("重复"),
			),
		);
		assert.throws(() => assertValidSettings(settings), /配置有误/);
	}
	assert.deepEqual(validateSettings(testSettings({ provenanceKey: "meta" })), []);
});

test("D9: provenance disabled leaves an existing namespace completely untouched", async () => {
	const existing = { userOwned: true, schemaVersion: 1 };
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			diary_weather_meta: existing,
		},
	});
	const result = view(await fill(h));
	assert.equal(result.status, "success");
	assert.deepEqual(h.vault.frontmatter(h.path)["diary_weather_meta"], existing);
	assert.equal(h.vault.frontmatter(h.path)["天气"], "晴（1~10℃）");
});

// ------------------------------------------------ F: 同步、冲突与独立性

test("F1: a namespace change during the request aborts every write", async () => {
	const h = setup({
		frontmatter: {
			...DEFAULT_FRONTMATTER,
			diary_weather_meta: {
				schemaVersion: 1,
				writer: "diary-weather-china-aqi",
			},
		},
		settings: { provenanceEnabled: true },
	});
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	editMeta(h, (meta) => {
		meta.futureTop = "changed";
	});
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], undefined);
	assert.equal((fm["diary_weather_meta"] as Record<string, unknown>).futureTop, "changed");
});

test("F2: a failing processFrontMatter commits neither value nor namespace", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	h.deps.app.fileManager.processFrontMatter = async () => {
		throw new Error("mock commit failure");
	};
	await assert.rejects(() => fill(h), /mock commit failure/);
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
	assert.equal(fm["diary_weather_meta"], undefined);
});

test("partial failure records only the field that was actually written", async () => {
	const weatherDown = setup({ settings: { provenanceEnabled: true } });
	weatherDown.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(startDateOf(url)) };
		}
		throw Object.assign(new Error("weather down"), { status: 500 });
	};
	const weatherResult = view(await fill(weatherDown));
	assert.equal(weatherResult.status, "partial");
	assert.equal(weatherDown.vault.frontmatter(weatherDown.path)["天气"], undefined);
	assert.equal(weatherRecordOf(weatherDown), undefined);
	assert.equal(expectRecord(aqiRecordOf(weatherDown)).value, "50（优）");

	const aqiDown = setup({ settings: { provenanceEnabled: true } });
	aqiDown.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			throw Object.assign(new Error("aqi down"), { status: 500 });
		}
		return { json: weatherResponse(startDateOf(url)) };
	};
	const aqiResult = view(await fill(aqiDown));
	assert.equal(aqiResult.status, "partial");
	assert.equal(aqiDown.vault.frontmatter(aqiDown.path)["AQI"], undefined);
	assert.equal(aqiRecordOf(aqiDown), undefined);
	assert.equal(expectRecord(weatherRecordOf(aqiDown)).value, "晴（1~10℃）");
});

test("a whitespace edit during a force refresh is preserved and gets no record", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	const weather = deferWeather(h);
	const { pending } = await startFill(h, true);

	setField(h, "天气", "  用户新值  ");
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "partial");
	assert.equal(h.vault.frontmatter(h.path)["天气"], "  用户新值  ");
	assert.equal(weatherRecordOf(h), undefined);
	assert.equal(expectRecord(aqiRecordOf(h)).value, "50（优）");
});

test("a settings version change during a provenance fill writes nothing", async () => {
	const h = setup({ settings: { provenanceEnabled: true } });
	const weather = deferWeather(h);
	const { pending } = await startFill(h);
	h.version.value++;
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
	assert.equal(h.vault.frontmatter(h.path)["diary_weather_meta"], undefined);
});

test("damaged known provenance fields block normal and force fill without rewriting", async () => {
	const damages: Array<
		[string, (weather: Record<string, unknown>) => void]
	> = [
		["fetchedAt", (weather) => {
			weather.fetchedAt = "not-a-timestamp";
		}],
		["valueSha256", (weather) => {
			weather.valueSha256 = 123;
		}],
		["source", (weather) => {
			weather.source = {
				provider: "open-meteo",
				endpoint: "forecast",
				dataset: "cams",
				model: null,
				sampleType: "instantaneous-model",
				measurement: "model",
			};
		}],
	];

	for (const [label, damage] of damages) {
		const h = setup({ settings: { provenanceEnabled: true } });
		await fill(h);
		editMeta(h, (meta) => damage(meta.weather as Record<string, unknown>));
		const before = structuredClone(h.vault.frontmatter(h.path));
		const weatherCalls = h.requests.weatherCalls().length;
		const airCalls = h.requests.airCalls().length;

		for (const force of [false, true]) {
			const result = view(await fill(h, force));
			assert.equal(result.status, "conflict", `${label} force=${force}`);
			assert.deepEqual(result.updated, [], `${label} force=${force}`);
			assert.deepEqual(
				h.vault.frontmatter(h.path),
				before,
				`${label} force=${force}`,
			);
		}
		assert.equal(h.requests.weatherCalls().length, weatherCalls, label);
		assert.equal(h.requests.airCalls().length, airCalls, label);
	}
});
