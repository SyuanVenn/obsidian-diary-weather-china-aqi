/**
 * Independent rework verification for P4.2-QA-B1 / N1 / N2 / N3 / N4.
 *
 * Built by the independent reviewer, not the implementer. It imports only
 * production source and the shared synthetic harness; it does not import any
 * author test file. All data is synthetic and offline.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as YAML from "yaml";
import type { TFile } from "obsidian";
import {
	autoUpdateWeatherNote,
	fillNote,
} from "/tmp/diary-p43-qa2/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p43-qa2/src/core/noteProcessor";
import {
	canonicalProvenanceJson,
	isFieldProvenance,
	mergeProvenanceNamespace,
	ownershipOf,
	planRollback,
	provenanceOriginIsTrusted,
	readProvenance,
} from "/tmp/diary-p43-qa2/src/core/provenance";
import { sha256HexPure } from "/tmp/diary-p43-qa2/src/core/provenanceHash";
import { validateSettings } from "/tmp/diary-p43-qa2/src/core/settingsValidation";
import type { PluginSettings } from "/tmp/diary-p43-qa2/src/settings";
import type {
	FieldProvenance,
	ProvenanceNamespace,
} from "/tmp/diary-p43-qa2/src/types";
import { FakeClock, installWindow } from "/tmp/diary-p43-qa2/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p43-qa2/test/harness/fixtures";
import type { TestRequestHandler } from "/tmp/diary-p43-qa2/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p43-qa2/test/harness/syntheticVault";

const DAY_MS = 86_400_000;
const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const META = "diary_weather_meta";
const WRITER = "diary-weather-china-aqi";
const IDENTITY = "a".repeat(64);

type AnyRecord = Record<string, unknown>;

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

function startDateOf(url: string): string {
	return new URL(url).searchParams.get("start_date") ?? "";
}

function defaultRespond(): TestRequestHandler {
	return async (url) => {
		const date = startDateOf(url);
		return {
			json: url.includes("air-quality")
				? airQualityResponse(date)
				: weatherResponse(date),
		};
	};
}

function setup(
	frontmatter: Record<string, unknown>,
	overrides: Partial<PluginSettings> = {},
): Harness {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const path = `${DATE}.md`;
	const file = vault.createFile(path, frontmatter, "正文");
	const settings = testSettings({
		provenanceEnabled: true,
		...overrides,
	});
	const version = { value: 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;
	requests.handler = defaultRespond();
	return { clock, requests, vault, file, path, settings, version, deps };
}

async function seedEligible(
	overrides: Partial<PluginSettings> = {},
): Promise<Harness> {
	const h = setup({ 日期: DATE, 地点: "上海" }, overrides);
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");
	h.clock.advance(6 * DAY_MS);
	return h;
}

function meta(h: Harness): AnyRecord {
	const fm = h.vault.frontmatter(h.path);
	return fm[META] as AnyRecord;
}

function weatherRecord(h: Harness): FieldProvenance {
	return meta(h).weather as FieldProvenance;
}

function aqiRecord(h: Harness): FieldProvenance {
	return meta(h).aqi as FieldProvenance;
}

function namespace(record: unknown, field: "weather" | "aqi" = "weather") {
	return {
		schemaVersion: 1,
		writer: WRITER,
		[field]: record,
	};
}

function readKind(record: unknown, field: "weather" | "aqi" = "weather"): string {
	return readProvenance({ [META]: namespace(record, field) }, META).kind;
}

function clone<T>(value: T): T {
	return structuredClone(value);
}

/* ------------------------------------------------------------------ */
/* Valid records must remain valid (no false rejection)               */
/* ------------------------------------------------------------------ */

test("actual fill records survive a YAML round-trip and keep plugin ownership", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");

	const fm = h.vault.frontmatter(h.path);
	// Serialize the whole note as YAML, parse it back: this exercises the
	// same Date/string drift that a real YAML round-trip can introduce.
	const reparsed = YAML.parse(YAML.stringify(fm)) as AnyRecord;
	assert.equal(reparsed["天气"], fm["天气"]);
	assert.equal(reparsed["AQI"], fm["AQI"]);

	const read = readProvenance(reparsed, META);
	assert.equal(read.kind, "plugin");
	if (read.kind === "plugin") {
		assert.equal(isFieldProvenance(read.namespace.weather), true);
		assert.equal(isFieldProvenance(read.namespace.aqi), true);
		assert.equal(read.namespace.weather?.value, reparsed["天气"]);
		assert.equal(read.namespace.aqi?.value, reparsed["AQI"]);
		assert.equal(
			ownershipOf(
				read.namespace.weather,
				reparsed["天气"],
				"天气",
			).kind,
			"plugin",
		);
		assert.equal(
			ownershipOf(read.namespace.aqi, reparsed["AQI"], "AQI").kind,
			"plugin",
		);
	}
});

test("a YAML-round-tripped note can still receive an automatic archive update", async () => {
	const seeded = await seedEligible();
	const reparsed = YAML.parse(
		YAML.stringify(seeded.vault.frontmatter(seeded.path)),
	) as AnyRecord;

	const h = setup({}, { autoUpdateWeatherArchive: true });
	// Reuse the seeded clock by constructing the file with the original date.
	h.vault.setFrontmatter(h.path, reparsed);
	h.clock.advance(6 * DAY_MS);

	const callsBefore = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "updated");
	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(h.requests.weatherCalls().length, callsBefore + 1);
	assert.equal(weatherRecord(h).state, "historical-model");
});

test("optional fields may be absent without weakening structural validity or ownership", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const weather = clone(weatherRecord(h)) as AnyRecord;
	assert.equal(typeof weather.valueSha256, "string");
	assert.equal(weather.template, undefined);
	assert.equal(weather.pending, undefined);
	assert.equal(weather.previous, undefined);
	assert.equal(weather.adoptedAt, undefined);
	assert.equal(weather.matchedAgainst, undefined);
	assert.equal(
		(weather.location as AnyRecord).admin1,
		undefined,
	);
	assert.equal(
		(weather.location as AnyRecord).country,
		undefined,
	);

	const withoutHash = clone(weather);
	delete withoutHash.valueSha256;
	assert.equal(isFieldProvenance(withoutHash), true);
	assert.equal(readKind(withoutHash), "plugin");
	assert.equal(
		ownershipOf(
			withoutHash as unknown as FieldProvenance,
			h.vault.frontmatter(h.path)["天气"],
			"天气",
		).kind,
		"plugin",
	);

	const withTemplate = { ...withoutHash, template: "{{condition}}" };
	assert.equal(isFieldProvenance(withTemplate), true);
	assert.equal(readKind(withTemplate), "plugin");
});

test("YAML Date objects and explicit UTC offsets are accepted for known timestamps", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const base = clone(weatherRecord(h)) as AnyRecord;

	const withDates = clone(base);
	withDates.date = new Date(`${DATE}T00:00:00.000Z`);
	withDates.fetchedAt = new Date("2024-01-02T04:00:00.000Z");
	withDates.pending = {
		since: new Date("2024-01-02T04:00:00.000Z"),
		lastAttemptAt: new Date("2024-01-03T04:00:00.000Z"),
		reasonKind: "http",
	};
	const previous = clone(base);
	previous.date = new Date(`${DATE}T00:00:00.000Z`);
	previous.fetchedAt = new Date("2024-01-02T04:00:00.000Z");
	withDates.previous = previous;

	assert.equal(isFieldProvenance(withDates), true);
	assert.equal(readKind(withDates), "plugin");

	const withOffset = clone(base);
	withOffset.fetchedAt = "2024-01-02T12:00:00+08:00";
	withOffset.date = `${DATE}T00:00:00.000Z`;
	assert.equal(isFieldProvenance(withOffset), true);
	assert.equal(readKind(withOffset), "plugin");

	const withMillis = clone(base);
	withMillis.fetchedAt = "2024-01-02T04:00:00.123Z";
	assert.equal(isFieldProvenance(withMillis), true);
});

test("unknown namespace/record/previous keys stay valid and merge without prototype pollution", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const base = clone(weatherRecord(h)) as AnyRecord;
	const previous = clone(base);
	previous.futurePreviousKey = { keep: true };
	const record = {
		...base,
		futureRecordKey: "keep",
		previous,
		pending: {
			since: "2024-01-02T04:00:00.000Z",
			lastAttemptAt: "2024-01-02T04:00:00.000Z",
			reasonKind: "http",
			futurePendingKey: "keep too",
		},
	} as AnyRecord;

	assert.equal(isFieldProvenance(record), true);
	assert.equal(readKind(record), "plugin");

	const existing = {
		schemaVersion: 1,
		writer: WRITER,
		futureTop: { keep: true },
		weather: record,
	} as unknown as ProvenanceNamespace;
	Object.defineProperty(existing, "__proto__", {
		value: { polluted: "no" },
		enumerable: true,
		configurable: true,
		writable: true,
	});

	const merged = mergeProvenanceNamespace(existing, {
		weather: {
			...(record as unknown as FieldProvenance),
		},
	});
	assert.deepEqual((merged as AnyRecord).futureTop, { keep: true });
	assert.equal(
		((merged as AnyRecord).weather as AnyRecord).futureRecordKey,
		"keep",
	);
	assert.deepEqual(
		(((merged as AnyRecord).weather as AnyRecord).previous as AnyRecord)
			.futurePreviousKey,
		{ keep: true },
	);
	assert.deepEqual((merged as AnyRecord)["__proto__"], { polluted: "no" });
	assert.equal(({} as AnyRecord).polluted, undefined);
	assert.equal(canonicalProvenanceJson(existing), canonicalProvenanceJson(existing));
});

test("a real archive update produces a structurally valid one-layer previous", async () => {
	const h = await seedEligible({ autoUpdateWeatherArchive: true });
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "updated");
	const record = weatherRecord(h);
	assert.equal(record.state, "historical-model");
	assert.ok(record.previous);
	assert.equal(record.previous?.previous, undefined);
	assert.equal(record.previous?.pending, undefined);
	assert.equal(isFieldProvenance(record), true);
	assert.equal(readKind(record), "plugin");
	assert.equal(
		ownershipOf(
			record,
			h.vault.frontmatter(h.path)["天气"],
			"天气",
		).kind,
		"plugin",
	);

	// A record with both one-layer previous and a valid pending block is valid.
	const withPending = {
		...clone(record) as AnyRecord,
		pending: {
			since: "2024-01-09T04:00:00.000Z",
			lastAttemptAt: "2024-01-10T04:00:00.000Z",
			reasonKind: "http",
		},
	};
	assert.equal(isFieldProvenance(withPending), true);
});

/* ------------------------------------------------------------------ */
/* Malformed known fields must fail closed (beyond author coverage)   */
/* ------------------------------------------------------------------ */

test("malformed AQI known fields and cross-field incoherence are invalid", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const aqi = clone(aqiRecord(h)) as AnyRecord;
	const cov = aqi.coverage as AnyRecord;
	const per = cov.perPollutant as Record<string, AnyRecord>;
	const firstLabel = Object.keys(per)[0];

	const patches: Array<[string, AnyRecord]> = [
		["aqi stateBasis weather basis", { stateBasis: "endpoint+plugin-policy" }],
		[
			"aqi source endpoint forecast",
			{
				source: {
					provider: "open-meteo",
					endpoint: "forecast",
					dataset: "cams",
					model: null,
					sampleType: "instantaneous-model",
					measurement: "model",
				},
			},
		],
		[
			"aqi source dataset weather",
			{
				source: {
					provider: "open-meteo",
					endpoint: "air-quality",
					dataset: "weather",
					model: null,
					sampleType: "instantaneous-model",
					measurement: "model",
				},
			},
		],
		[
			"aqi source sampleType daily",
			{
				source: {
					provider: "open-meteo",
					endpoint: "air-quality",
					dataset: "cams",
					model: null,
					sampleType: "daily-model",
					measurement: "model",
				},
			},
		],
		["aqi standard unsupported", { standard: "unsupported" }],
		["aqi standard unknown", { standard: "HJ 633-2020" }],
		["aqi coverage negative hours", { coverage: { ...cov, expectedHours: -1 } }],
		["aqi coverage fractional hours", { coverage: { ...cov, expectedHours: 24.5 } }],
		["aqi coverage missing not array", { coverage: { ...cov, missing: "PM2.5" } }],
		[
			"aqi perPollutant string hours",
			{
				coverage: {
					...cov,
					perPollutant: {
						...per,
						[firstLabel]: { ...per[firstLabel], validHours: "24" },
					},
				},
			},
		],
		[
			"aqi perPollutant bad status",
			{
				coverage: {
					...cov,
					perPollutant: {
						...per,
						[firstLabel]: { ...per[firstLabel], status: "ok" },
					},
				},
			},
		],
		["aqi perPollutant array", { coverage: { ...cov, perPollutant: [] } }],
		[
			"aqi coverage kind mismatch",
			{
				coverage: {
					kind: "weather-daily",
					expectedDays: 1,
					validDays: 1,
					fields: [
						"weather_code",
						"temperature_2m_max",
						"temperature_2m_min",
					],
				},
			},
		],
	];

	const observed = patches.map(([label, patch]) => {
		const record = { ...aqi, ...patch };
		return [label, readKind(record, "aqi")] as const;
	});
	assert.deepEqual(
		observed.map(([, kind]) => kind),
		patches.map(() => "invalid"),
		JSON.stringify(observed),
	);
});

test("malformed weather location/coverage/previous/pending/namespace fields are invalid", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const base = clone(weatherRecord(h)) as AnyRecord;
	const cov = base.coverage as AnyRecord;
	const loc = base.location as AnyRecord;
	const source = base.source as AnyRecord;
	const validPending = {
		since: "2024-01-02T04:00:00.000Z",
		lastAttemptAt: "2024-01-02T04:00:00.000Z",
		reasonKind: "http",
	};
	const previous = clone(base);

	const patches: Array<[string, AnyRecord]> = [
		["location providerId fractional", { location: { ...loc, providerId: 1.5 } }],
		["location resolvedFrom unknown", { location: { ...loc, resolvedFrom: "other" } }],
		["location identity not hex", { location: { ...loc, identity: "z".repeat(64) } }],
		["location identity short", { location: { ...loc, identity: "a".repeat(63) } }],
		["weather standard non-null", { standard: "HJ 633-2012" }],
		["coverage expectedDays 2", { coverage: { ...cov, expectedDays: 2 } }],
		[
			"coverage duplicate fields",
			{
				coverage: {
					...cov,
					fields: [
						"weather_code",
						"weather_code",
						"temperature_2m_max",
					],
				},
			},
		],
		["source sampleType mismatch", { source: { ...source, sampleType: "instantaneous-model" } }],
		["source measurement mismatch", { source: { ...source, measurement: "observation" } }],
		["valueSha256 mismatches value", { valueSha256: "f".repeat(64) }],
		["template wrong type", { template: 7 }],
		["pending empty reason", { pending: { ...validPending, reasonKind: "" } }],
		["pending missing lastAttemptAt", { pending: { ...validPending, lastAttemptAt: undefined } }],
		["pending bad since", { pending: { ...validPending, since: "yesterday" } }],
		["previous with pending", { previous: { ...previous, pending: validPending } }],
		["previous with nested previous", { previous: { ...previous, previous } }],
		["matchedAgainst wrong endpoint", {
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "weather",
				fetchedAt: "2024-01-02T04:00:00.000Z",
				date: DATE,
				identity: IDENTITY,
				value: base.value,
			},
		}],
		["date not calendar date", { date: "2024-02-30" }],
		["date malformed", { date: "2024-1-1" }],
		["state unknown", { state: "manual" }],
		["stateBasis unknown", { stateBasis: "api" }],
	];

	const observed = patches.map(([label, patch]) => {
		const record = { ...base, ...patch };
		return [label, readKind(record)] as const;
	});
	assert.deepEqual(
		observed.map(([, kind]) => kind),
		patches.map(() => "invalid"),
		JSON.stringify(observed),
	);

	// Namespace-level known-field type damage.
	for (const [label, ns] of [
		["writerVersion number", { schemaVersion: 1, writer: WRITER, writerVersion: 7 }],
		["weather is array", { schemaVersion: 1, writer: WRITER, weather: [] }],
		["weather empty object", { schemaVersion: 1, writer: WRITER, weather: {} }],
	] as Array<[string, AnyRecord]>) {
		const read = readProvenance({ [META]: ns }, META);
		assert.equal(read.kind, "invalid", label);
	}
});

test("a damaged optional field blocks a normal fill before any request", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	await fillNote(h.deps, h.file, false);
	const fm = h.vault.frontmatter(h.path);
	const damagedMeta = clone(fm[META]) as AnyRecord;
	const weather = damagedMeta.weather as AnyRecord;
	weather.pending = "not-an-object";
	h.vault.setFrontmatter(h.path, {
		...fm,
		天气: "",
		AQI: "",
		[META]: damagedMeta,
	});
	const before = JSON.stringify(h.vault.frontmatter(h.path));
	const callsBefore = h.requests.calls.length;

	for (const force of [false, true]) {
		const result = await fillNote(h.deps, h.file, force);
		assert.equal(result.status, "conflict", `force=${force}`);
		assert.deepEqual(result.updated, []);
		assert.equal(
			JSON.stringify(h.vault.frontmatter(h.path)),
			before,
			`force=${force} must not repair or rewrite`,
		);
	}
	assert.equal(h.requests.calls.length, callsBefore);
});

/* ------------------------------------------------------------------ */
/* Adoption markers must not create owner authority                   */
/* ------------------------------------------------------------------ */

test("adopted-match without markers is valid but never trusted or automatically updated", async () => {
	const h = await seedEligible({ autoUpdateWeatherArchive: true });
	const fm = h.vault.frontmatter(h.path);
	const metaObj = clone(fm[META]) as AnyRecord;
	const weather = clone(metaObj.weather) as AnyRecord;
	weather.provenanceOrigin = "adopted-match";
	delete weather.adoptedAt;
	delete weather.matchedAgainst;
	metaObj.weather = weather;
	h.vault.setFrontmatter(h.path, { ...fm, [META]: metaObj });

	assert.equal(isFieldProvenance(weather), true, "structurally valid");
	assert.equal(
		provenanceOriginIsTrusted(weather as unknown as FieldProvenance),
		false,
	);
	assert.equal(
		ownershipOf(
			weather as unknown as FieldProvenance,
			fm["天气"],
			"天气",
		).kind,
		"user",
	);
	assert.equal(
		planRollback(
			weather as unknown as FieldProvenance,
			fm["天气"],
			"2024-01-09T00:00:00.000Z",
		),
		null,
	);

	const before = JSON.stringify(h.vault.frontmatter(h.path));
	const callsBefore = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(result.metadataUpdated, false);
	assert.equal(result.pendingRecorded, false);
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.weatherCalls().length, callsBefore);
	assert.equal(JSON.stringify(h.vault.frontmatter(h.path)), before);
});

test("adopted-match with explicit markers remains trusted for ownership", async () => {
	const h = await seedEligible();
	const record = clone(weatherRecord(h)) as AnyRecord;
	const trusted = {
		...record,
		provenanceOrigin: "adopted-match",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "forecast",
			fetchedAt: "2024-01-02T04:00:00.000Z",
			date: DATE,
			identity: (record.location as AnyRecord).identity,
			value: record.value,
		},
	};
	assert.equal(isFieldProvenance(trusted), true);
	assert.equal(
		provenanceOriginIsTrusted(trusted as unknown as FieldProvenance),
		true,
	);
	assert.equal(
		ownershipOf(
			trusted as unknown as FieldProvenance,
			record.value,
			"天气",
		).kind,
		"plugin",
	);
});

/* ------------------------------------------------------------------ */
/* N2: 128-char cap only applies to provenanceKey                     */
/* ------------------------------------------------------------------ */

test("N2: long legacy field keys stay valid; only provenanceKey is capped", () => {
	const longKey = "key".repeat(50); // 150 chars
	for (const field of ["dateKey", "locationKey", "weatherKey", "aqiKey"] as const) {
		const issues = validateSettings(testSettings({ [field]: longKey }));
		assert.equal(
			issues.filter((issue) => issue.field === field).length,
			0,
			`${field} length must be accepted: ${JSON.stringify(issues)}`,
		);
	}
	const provenanceIssues = validateSettings(
		testSettings({ provenanceKey: longKey }),
	);
	assert.ok(
		provenanceIssues.some((issue) => issue.field === "provenanceKey"),
		JSON.stringify(provenanceIssues),
	);

	const exactly128 = "p".repeat(128);
	const ok = validateSettings(testSettings({ provenanceKey: exactly128 }));
	assert.deepEqual(ok, []);

	const duplicate = validateSettings(
		testSettings({ provenanceKey: "日期" }),
	);
	assert.ok(duplicate.some((issue) => issue.field === "provenanceKey"));
});

/* ------------------------------------------------------------------ */
/* Matrix spot checks (independent, beyond the original 13 probes)    */
/* ------------------------------------------------------------------ */

test("A1/D9: provenance disabled keeps baseline shape and never touches an existing namespace", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" }, { provenanceEnabled: false });
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");
	assert.equal(fm[META], undefined);

	const seeded = await seedEligible();
	const existing = clone(seeded.vault.frontmatter(seeded.path)[META]);
	const h2 = setup(
		{
			日期: DATE,
			地点: "上海",
			天气: "",
			AQI: "",
			[META]: existing,
		},
		{ provenanceEnabled: false },
	);
	const filled = await fillNote(h2.deps, h2.file, false);
	assert.equal(filled.status, "success");
	const after = h2.vault.frontmatter(h2.path);
	assert.equal(after["天气"], "晴（1~10℃）");
	assert.deepEqual(after[META], existing);
});

test("A3: custom field keys and templates flow into values and records", async () => {
	const h = setup(
		{ 日期: DATE, 地点: "上海" },
		{
			weatherKey: "当日天气",
			aqiKey: "空气质量",
			weatherTemplate: "{{condition}}|{{tmax}}",
			aqiTemplate: "AQI {{aqi}}",
		},
	);
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");
	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["当日天气"], "晴|10");
	assert.equal(fm["空气质量"], "AQI 50");
	const metaObj = fm[META] as AnyRecord;
	const weather = metaObj.weather as FieldProvenance;
	const aqi = metaObj.aqi as FieldProvenance;
	assert.equal(weather.fieldKey, "当日天气");
	assert.equal(aqi.fieldKey, "空气质量");
	assert.equal(weather.value, "晴|10");
	assert.equal(
		weather.templateSha256,
		sha256HexPure("{{condition}}|{{tmax}}"),
	);
	assert.equal(aqi.templateSha256, sha256HexPure("AQI {{aqi}}"));
	assert.equal(readProvenance(fm, META).kind, "plugin");
});

test("a partial AQI result with missing pollutants still produces a valid record", async () => {
	const h = setup({ 日期: DATE, 地点: "上海" });
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			const date = startDateOf(url);
			// PM2.5 IAQI > 100, so AQI remains reportable with O3 missing.
			const response = airQualityResponse(date, 200) as {
				hourly: Record<string, unknown>;
			};
			delete response.hourly.ozone;
			return { json: response };
		}
		return { json: weatherResponse(startDateOf(url)) };
	};
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success", JSON.stringify(result));
	const aqi = aqiRecord(h);
	assert.ok(aqi.coverage.kind === "aqi-daily");
	assert.ok(aqi.coverage.missing.length > 0);
	assert.equal(
		aqi.coverage.perPollutant[aqi.coverage.missing[0]]?.status,
		"missing",
	);
	assert.equal(isFieldProvenance(aqi), true);
	assert.equal(readProvenance(h.vault.frontmatter(h.path), META).kind, "plugin");
	assert.equal(
		ownershipOf(aqi, h.vault.frontmatter(h.path)["AQI"], "AQI").kind,
		"plugin",
	);
});

test("C2: a disabled weather auto-update switch performs no request and leaves records", async () => {
	const h = await seedEligible({ autoUpdateWeatherArchive: false });
	const before = clone(h.vault.frontmatter(h.path));
	const calls = h.requests.calls.length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.calls.length, calls);
	assert.deepEqual(h.vault.frontmatter(h.path), before);
});

test("C5/C6: user weather edits and location changes skip without any request", async () => {
	const edited = await seedEligible({ autoUpdateWeatherArchive: true });
	const fm = edited.vault.frontmatter(edited.path);
	edited.vault.setFrontmatter(edited.path, {
		...fm,
		天气: `${fm["天气"]} `,
	});
	const calls = edited.requests.calls.length;
	const result = await autoUpdateWeatherNote(edited.deps, edited.file);
	assert.equal(result.status, "skipped");
	assert.equal(edited.requests.calls.length, calls);
	assert.equal(edited.vault.frontmatter(edited.path)["天气"], `${fm["天气"]} `);

	const moved = await seedEligible({ autoUpdateWeatherArchive: true });
	const fm2 = moved.vault.frontmatter(moved.path);
	moved.vault.setFrontmatter(moved.path, { ...fm2, 地点: "北京" });
	const calls2 = moved.requests.calls.length;
	const result2 = await autoUpdateWeatherNote(moved.deps, moved.file);
	assert.equal(result2.status, "skipped");
	assert.equal(moved.requests.calls.length, calls2);
	assert.equal(moved.vault.frontmatter(moved.path)["地点"], "北京");
});

/* ------------------------------------------------------------------ */
/* N4: whitespace location follows blank/default-city semantics       */
/* ------------------------------------------------------------------ */

test("N4: whitespace-only location behaves as blank while preserving default-city guards", async () => {
	const h = setup(
		{ 日期: DATE },
		{
			defaultCity: "上海",
			autoUpdateWeatherArchive: true,
		},
	);
	const filled = await fillNote(h.deps, h.file, false);
	assert.equal(filled.status, "success");
	assert.equal(h.vault.frontmatter(h.path)["地点"], "上海");
	const record = weatherRecord(h);
	assert.equal(record.location.resolvedFrom, "default");
	assert.equal(record.location.alias, "上海");

	h.clock.advance(6 * DAY_MS);
	// User clears the location to whitespace; defaultCity is still 上海.
	const fm = h.vault.frontmatter(h.path);
	h.vault.setFrontmatter(h.path, { ...fm, 地点: "   " });
	const updated = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(updated.status, "updated", JSON.stringify(updated));
	assert.deepEqual(updated.updated, ["天气"]);
	assert.equal(weatherRecord(h).state, "historical-model");

	// Same whitespace state but a changed default city must skip before fetch.
	const h2 = setup(
		{ 日期: DATE },
		{
			defaultCity: "上海",
			autoUpdateWeatherArchive: true,
		},
	);
	await fillNote(h2.deps, h2.file, false);
	h2.clock.advance(6 * DAY_MS);
	const fm2 = h2.vault.frontmatter(h2.path);
	h2.vault.setFrontmatter(h2.path, { ...fm2, 地点: "" });
	h2.settings.defaultCity = "北京";
	const callsBefore = h2.requests.weatherCalls().length;
	const skipped = await autoUpdateWeatherNote(h2.deps, h2.file);
	assert.equal(skipped.status, "skipped");
	assert.equal(h2.requests.weatherCalls().length, callsBefore);
	assert.equal(weatherRecord(h2).state, "provisional");
});
